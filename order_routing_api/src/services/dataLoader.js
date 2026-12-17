const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');
const Driver = require('../models/Driver');
const Truck = require('../models/Truck');

const DEPOTS = new Set(['DEL', 'BOM', 'BLR', 'HYD']);
const loadWarnings = [];

function rowEntries(rows) {
  return rows.map((entry, index) => {
    if (entry && entry.row && Number.isInteger(entry.rowNumber)) return entry;
    return { row: entry, rowNumber: index + 2 };
  });
}

function addWarning(warnings, file, row, reason, action) {
  warnings.push({ file, row, reason, action });
}

function duplicateRows(rows, idField, file) {
  const kept = [];
  const warnings = [];
  const firstById = new Map();

  for (const { row, rowNumber } of rowEntries(rows)) {
    const id = String(row[idField] ?? '').trim();
    if (!id) {
      kept.push({ row, rowNumber });
      continue;
    }

    const original = firstById.get(id);
    if (!original) {
      firstById.set(id, { row, rowNumber, content: JSON.stringify(row) });
      kept.push({ row, rowNumber });
      continue;
    }

    const identical = original.content === JSON.stringify(row);
    addWarning(
      warnings,
      file,
      rowNumber,
      `duplicate ${idField} ${id}; first occurrence is row ${original.rowNumber}; ${identical ? 'identical' : 'conflicting'} content`,
      identical ? 'skipped_duplicate' : 'quarantined',
    );
  }

  return { rows: kept, warnings };
}

function parseBoolean(value) {
  const normalized = String(value ?? '').trim();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return null;
}

function parseNumber(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizedDepot(value) {
  const depot = String(value ?? '').trim().toUpperCase();
  return DEPOTS.has(depot) ? depot : null;
}

function cleanDriverRows(sourceRows) {
  const file = 'drivers.csv';
  const deduplicated = duplicateRows(sourceRows, 'driver_id', file);
  const warnings = [...deduplicated.warnings];
  const cleaned = [];

  for (const { row, rowNumber } of deduplicated.rows) {
    const quarantineReasons = [];
    const defaults = [];
    const driverId = String(row.driver_id ?? '').trim();
    const name = String(row.name ?? '').trim();
    const depot = normalizedDepot(row.depot);

    if (!driverId) quarantineReasons.push('driver_id is blank');
    if (!name) quarantineReasons.push('name is blank');
    if (!depot) quarantineReasons.push('depot is missing or unknown');

    const rawLicence = String(row.licence_class ?? '').trim();
    const licenceClass = ['LMV', 'HMV'].includes(rawLicence) ? rawLicence : 'HMV';
    if (licenceClass !== rawLicence) defaults.push(`licence_class ${JSON.stringify(row.licence_class)} defaulted to HMV`);

    const hazmatCertifiedValue = parseBoolean(row.hazmat_certified);
    const hazmatCertified = hazmatCertifiedValue === true;
    if (hazmatCertifiedValue === null) defaults.push('hazmat_certified defaulted to false');

    const onDutyValue = parseBoolean(row.on_duty);
    const onDuty = onDutyValue === true;
    if (onDutyValue === null) defaults.push('on_duty defaulted to false');

    const rating = parseNumber(row.rating);
    if (rating === null || rating < 1 || rating > 5) {
      quarantineReasons.push(`rating must be numeric and within 1 to 5 (found ${JSON.stringify(row.rating)})`);
    }

    const hoursDrivenToday = parseNumber(row.hours_driven_today);
    if (hoursDrivenToday === null || hoursDrivenToday < 0 || hoursDrivenToday > 9) {
      quarantineReasons.push(`hours_driven_today must be numeric and within 0 to 9 (found ${JSON.stringify(row.hours_driven_today)})`);
    }

    if (defaults.length) addWarning(warnings, file, rowNumber, defaults.join('; '), 'defaulted');
    if (quarantineReasons.length) {
      addWarning(warnings, file, rowNumber, quarantineReasons.join('; '), 'quarantined');
      continue;
    }

    cleaned.push({
      driverId,
      name,
      licenceClass,
      hazmatCertified,
      depot,
      hoursDrivenToday,
      onDuty,
      rating,
      assignedOrderId: null,
    });
  }

  return { rows: cleaned, warnings };
}

function cleanTruckRows(sourceRows) {
  const file = 'trucks.csv';
  const deduplicated = duplicateRows(sourceRows, 'truck_id', file);
  const warnings = [...deduplicated.warnings];
  const cleaned = [];

  for (const { row, rowNumber } of deduplicated.rows) {
    const quarantineReasons = [];
    const defaults = [];
    const truckId = String(row.truck_id ?? '').trim();
    const type = String(row.type ?? '').trim();
    const depot = normalizedDepot(row.depot);

    if (!truckId) quarantineReasons.push('truck_id is blank');
    if (!type) quarantineReasons.push('type is blank');
    if (!depot) quarantineReasons.push('depot is missing or unknown');

    const capacityKg = parseNumber(row.capacity_kg);
    const capacityM3 = parseNumber(row.capacity_m3);
    if (capacityKg === null || capacityKg <= 0) {
      quarantineReasons.push(`capacity_kg must be numeric and positive (found ${JSON.stringify(row.capacity_kg)})`);
    }
    if (capacityM3 === null || capacityM3 <= 0) {
      quarantineReasons.push(`capacity_m3 must be numeric and positive (found ${JSON.stringify(row.capacity_m3)})`);
    }

    const gvwValue = parseNumber(row.gvw_kg);
    const gvwKg = gvwValue !== null && gvwValue > 0 ? gvwValue : null;
    if (gvwKg === null) defaults.push(`gvw_kg ${JSON.stringify(row.gvw_kg)} treated as unknown; HMV required`);

    const refrigeratedValue = parseBoolean(row.refrigerated);
    const refrigerated = refrigeratedValue === true;
    if (refrigeratedValue === null) defaults.push('refrigerated defaulted to false');

    const hazmatApprovedValue = parseBoolean(row.hazmat_approved);
    const hazmatApproved = hazmatApprovedValue === true;
    if (hazmatApprovedValue === null) defaults.push('hazmat_approved defaulted to false');

    const rawStatus = String(row.status ?? '').trim();
    const status = ['available', 'maintenance'].includes(rawStatus) ? rawStatus : 'maintenance';
    if (status !== rawStatus) defaults.push(`status ${JSON.stringify(row.status)} defaulted to maintenance`);

    if (defaults.length) addWarning(warnings, file, rowNumber, defaults.join('; '), 'defaulted');
    if (quarantineReasons.length) {
      addWarning(warnings, file, rowNumber, quarantineReasons.join('; '), 'excluded');
      continue;
    }

    cleaned.push({
      truckId,
      type,
      capacityKg,
      capacityM3,
      gvwKg,
      refrigerated,
      hazmatApproved,
      depot,
      status,
      assignedOrderId: null,
    });
  }

  return { rows: cleaned, warnings };
}

function inspectOrderRows(sourceRows) {
  const file = 'orders.csv';
  const deduplicated = duplicateRows(sourceRows, 'order_id', file);
  const warnings = [...deduplicated.warnings];

  for (const { row, rowNumber } of deduplicated.rows) {
    const invalidBooleans = ['temp_controlled', 'hazmat']
      .filter((field) => parseBoolean(row[field]) === null);
    if (invalidBooleans.length) {
      addWarning(
        warnings,
        file,
        rowNumber,
        `boolean fields must be exactly true or false: ${invalidBooleans.join(', ')}`,
        'quarantined',
      );
    }
  }

  return { rows: deduplicated.rows, warnings };
}

function readCsv(fileName, dataDirectory = path.resolve(__dirname, '../../data')) {
  const filePath = path.join(dataDirectory, fileName);
  return parse(fs.readFileSync(filePath, 'utf8'), {
    columns: true,
    skip_empty_lines: true,
    bom: true,
    info: true,
  }).map(({ record, info }) => ({ row: record, rowNumber: info.lines }));
}

function loadCsvData(dataDirectory = path.resolve(__dirname, '../../data')) {
  const driverResult = cleanDriverRows(readCsv('drivers.csv', dataDirectory));
  const truckResult = cleanTruckRows(readCsv('trucks.csv', dataDirectory));
  const orderResult = inspectOrderRows(readCsv('orders.csv', dataDirectory));
  const warnings = [
    ...driverResult.warnings,
    ...truckResult.warnings,
    ...orderResult.warnings,
  ];

  loadWarnings.splice(0, loadWarnings.length, ...warnings);
  return {
    drivers: driverResult.rows,
    trucks: truckResult.rows,
    warnings: [...loadWarnings],
  };
}

async function seedDatabase() {
  const data = loadCsvData();
  if (await Driver.countDocuments() === 0 && data.drivers.length) {
    await Driver.insertMany(data.drivers);
  }
  if (await Truck.countDocuments() === 0 && data.trucks.length) {
    await Truck.insertMany(data.trucks);
  }

  return {
    drivers: await Driver.countDocuments(),
    trucks: await Truck.countDocuments(),
    loadWarnings: [...loadWarnings],
  };
}

module.exports = {
  loadWarnings,
  cleanDriverRows,
  cleanTruckRows,
  inspectOrderRows,
  loadCsvData,
  seedDatabase,
};
