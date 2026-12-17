const {
  blockedRules,
  haversineKm,
  estimateTrip,
} = require('../src/rules');

function makeDriver(overrides = {}) {
  return {
    driver_id: 'D1',
    licence_class: 'HMV',
    hazmat_certified: true,
    depot: 'DEL',
    hours_driven_today: 0,
    on_duty: true,
    rating: 4.5,
    assignedOrderId: null,
    ...overrides,
  };
}

function makeTruck(overrides = {}) {
  return {
    truck_id: 'T1',
    type: 'lcv',
    capacity_kg: 4000,
    capacity_m3: 20,
    gvw_kg: 7000,
    refrigerated: false,
    hazmat_approved: true,
    depot: 'DEL',
    status: 'available',
    assignedOrderId: null,
    ...overrides,
  };
}

function makeOrder(overrides = {}) {
  return {
    order_id: 'O1',
    pickup_lat: 28.61,
    pickup_lon: 77.21,
    drop_lat: 28.70,
    drop_lon: 77.10,
    weight_kg: 500,
    volume_m3: 2,
    temp_controlled: false,
    hazmat: false,
    priority: 'standard',
    ...overrides,
  };
}

describe('routing rules', () => {
  test('truck and driver availability', () => {
    const blocked = blockedRules(makeDriver({ on_duty: false }), makeTruck({ status: 'maintenance' }), makeOrder());
    expect(blocked).toEqual(expect.arrayContaining(['truck_not_available', 'driver_not_on_duty']));
  });

  test('truck capacity', () => {
    const blocked = blockedRules(makeDriver(), makeTruck({ capacity_kg: 400, capacity_m3: 1 }), makeOrder());
    expect(blocked).toContain('insufficient_capacity');
  });

  test('temperature control requires refrigeration', () => {
    const blocked = blockedRules(makeDriver(), makeTruck(), makeOrder({ temp_controlled: true }));
    expect(blocked).toContain('refrigeration_required');
  });

  test('hazmat requires approvals', () => {
    const blocked = blockedRules(
      makeDriver({ hazmat_certified: false }),
      makeTruck({ hazmat_approved: false }),
      makeOrder({ hazmat: true }),
    );
    expect(blocked).toContain('hazmat_requirements');
  });

  test('GVW above 7500 requires HMV licence', () => {
    const blocked = blockedRules(makeDriver({ licence_class: 'LMV' }), makeTruck({ gvw_kg: 7501 }), makeOrder());
    expect(blocked).toContain('hmv_license_required');
  });

  test('unknown GVW conservatively requires HMV licence', () => {
    const blocked = blockedRules(makeDriver({ licence_class: 'LMV' }), makeTruck({ gvw_kg: null }), makeOrder());
    expect(blocked).toContain('hmv_license_required');
  });

  test('depot must match', () => {
    const blocked = blockedRules(makeDriver({ depot: 'DEL' }), makeTruck({ depot: 'BOM' }), makeOrder());
    expect(blocked).toContain('depot_mismatch');
  });

  test('estimated trip cannot take driver over nine hours', () => {
    const blocked = blockedRules(makeDriver({ hours_driven_today: 8.5 }), makeTruck(), makeOrder());
    expect(blocked).toContain('driving_hours_exceeded');
  });

  test('pickup must be within 100 km of depot', () => {
    const blocked = blockedRules(makeDriver(), makeTruck(), makeOrder({ pickup_lat: 29.8, pickup_lon: 77.2 }));
    expect(blocked).toContain('pickup_too_far');
  });

  test('haversine distance and trip estimate include handling', () => {
    const distance = haversineKm({ lat: 28.6139, lon: 77.2090 }, { lat: 28.61, lon: 77.21 });
    expect(distance).toBeLessThan(1);
    const estimate = estimateTrip(makeDriver(), makeTruck(), makeOrder());
    expect(estimate.hours).toBeGreaterThan(0.5);
  });
});
