

const request = require('supertest');
const Driver = require('../src/models/Driver');
const Truck = require('../src/models/Truck');
const Assignment = require('../src/models/Assignment');
const app = require('../src/app');
const {
  cleanDriverRows,
  cleanTruckRows,
  inspectOrderRows,
  loadCsvData,
  loadWarnings,
} = require('../src/services/dataLoader');

function driverRow(overrides = {}) {
  return {
    driver_id: 'D001',
    name: 'Test Driver',
    licence_class: 'LMV',
    hazmat_certified: 'true',
    depot: 'DEL',
    hours_driven_today: '2',
    on_duty: 'true',
    rating: '4.5',
    ...overrides,
  };
}

function truckRow(overrides = {}) {
  return {
    truck_id: 'T001',
    type: 'mini',
    capacity_kg: '750',
    capacity_m3: '4',
    gvw_kg: '1800',
    refrigerated: 'false',
    hazmat_approved: 'false',
    depot: 'DEL',
    status: 'available',
    ...overrides,
  };
}

describe('dataLoader cleaning rules', () => {
  test('normalizes depot codes after trimming and uppercasing', () => {
    const result = cleanDriverRows([driverRow({ depot: ' del ' })]);

    expect(result.rows[0].depot).toBe('DEL');
    expect(result.warnings).toHaveLength(0);
  });

  test('uses restrictive driver defaults for unknown licence and booleans', () => {
    const result = cleanDriverRows([driverRow({
      licence_class: 'UNKNOWN',
      hazmat_certified: 'TRUE',
      on_duty: '',
    })]);

    expect(result.rows[0]).toMatchObject({
      licenceClass: 'HMV',
      hazmatCertified: false,
      onDuty: false,
    });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      file: 'drivers.csv',
      row: 2,
      action: 'defaulted',
    });
  });

  test('keeps the first conflicting duplicate and quarantines later rows', () => {
    const first = driverRow();
    const changed = driverRow({ name: 'Different Driver' });
    const result = cleanDriverRows([first, changed]);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].name).toBe('Test Driver');
    expect(result.warnings).toContainEqual(expect.objectContaining({
      file: 'drivers.csv',
      row: 3,
      reason: expect.stringContaining('conflicting content'),
      action: 'quarantined',
    }));
  });

  test('skips identical duplicate rows', () => {
    const duplicate = driverRow();
    const result = cleanDriverRows([duplicate, { ...duplicate }]);

    expect(result.rows).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      row: 3,
      reason: expect.stringContaining('identical content'),
      action: 'skipped_duplicate',
    });
  });

  test('quarantines drivers with rating outside 1 to 5', () => {
    const result = cleanDriverRows([driverRow({ rating: '5.1' })]);

    expect(result.rows).toHaveLength(0);
    expect(result.warnings).toContainEqual(expect.objectContaining({
      action: 'quarantined',
      reason: expect.stringContaining('rating'),
    }));
  });

  test('quarantines drivers with hours outside 0 to 9', () => {
    const result = cleanDriverRows([driverRow({ hours_driven_today: '9.1' })]);

    expect(result.rows).toHaveLength(0);
    expect(result.warnings).toContainEqual(expect.objectContaining({
      action: 'quarantined',
      reason: expect.stringContaining('hours_driven_today'),
    }));
  });

  test('quarantines a driver with an unknown depot', () => {
    const result = cleanDriverRows([driverRow({ depot: '???' })]);

    expect(result.rows).toHaveLength(0);
    expect(result.warnings[0]).toMatchObject({
      action: 'quarantined',
      reason: expect.stringContaining('depot'),
    });
  });

  test('excludes trucks with non-positive or non-numeric capacity', () => {
    const result = cleanTruckRows([
      truckRow({ capacity_kg: '0' }),
      truckRow({ truck_id: 'T002', capacity_m3: 'large' }),
    ]);

    expect(result.rows).toHaveLength(0);
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings.every((warning) => warning.action === 'excluded')).toBe(true);
  });

  test('quarantines orders with non-literal boolean values', () => {
    const result = inspectOrderRows([{
      order_id: 'O1',
      temp_controlled: 'TRUE',
      hazmat: 'false',
    }]);

    expect(result.warnings).toContainEqual(expect.objectContaining({
      file: 'orders.csv',
      row: 2,
      action: 'quarantined',
      reason: expect.stringContaining('temp_controlled'),
    }));
  });

  test('defaults unknown truck safety values restrictively', () => {
    const result = cleanTruckRows([truckRow({
      gvw_kg: 'unknown',
      refrigerated: 'yes',
      hazmat_approved: '',
      status: 'broken',
    })]);

    expect(result.rows[0]).toMatchObject({
      gvwKg: null,
      refrigerated: false,
      hazmatApproved: false,
      status: 'maintenance',
    });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      file: 'trucks.csv',
      row: 2,
      action: 'defaulted',
    });
  });

  test('models expose requested fields and the active-only assignment index', () => {
    expect(Driver.schema.path('driverId')).toBeDefined();
    expect(Truck.schema.path('capacityKg')).toBeDefined();
    expect(Assignment.schema.path('payloadHash')).toBeDefined();
    const activeOrderIndex = Assignment.schema.indexes().find(([keys]) => keys.orderId === 1);
    expect(activeOrderIndex[1]).toMatchObject({
      unique: true,
      partialFilterExpression: { status: 'active' },
    });
  });

  test('CSV loading reports duplicate order rows and data-quality endpoint exposes warnings', async () => {
    loadCsvData();
    const warning = loadWarnings.find((item) => item.file === 'orders.csv');
    const response = await request(app).get('/data-quality');

    expect(warning).toMatchObject({
      row: 31,
      action: 'quarantined',
    });
    expect(response.status).toBe(200);
    expect(response.body.loadWarnings).toContainEqual(warning);
  });
});
