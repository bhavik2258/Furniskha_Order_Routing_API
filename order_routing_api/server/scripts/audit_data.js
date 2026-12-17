const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');

const DEPOT_COORDINATES = {
  DEL: { lat: 28.6139, lon: 77.2090 },
  BOM: { lat: 19.0760, lon: 72.8777 },
  BLR: { lat: 12.9716, lon: 77.5946 },
  HYD: { lat: 17.3850, lon: 78.4867 },
};

function readCsv(fileName) {
  const filePath = path.resolve(__dirname, '../../data', fileName);
  return {
    filePath,
    rows: parse(fs.readFileSync(filePath, 'utf8'), {
      columns: true,
      skip_empty_lines: true,
      bom: true,
      relax_column_count: true,
    }),
  };
}

function haversineKm(from, to) {
  const toRadians = (degrees) => degrees * Math.PI / 180;
  const latDistance = toRadians(to.lat - from.lat);
  const lonDistance = toRadians(to.lon - from.lon);
  const a = Math.sin(latDistance / 2) ** 2
    + Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat))
    * Math.sin(lonDistance / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

function numeric(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function blankValue(row) {
  return Object.entries(row).filter(([, value]) => String(value ?? '').trim() === '').map(([key]) => key);
}

function auditDuplicates(rows, idColumn, issues) {
  const seen = new Map();

  rows.forEach((row, index) => {
    const id = String(row[idColumn] ?? '').trim();
    if (!id) return;

    const rowNumber = index + 2;
    const content = JSON.stringify(row);
    if (!seen.has(id)) {
      seen.set(id, { rowNumber, content });
      return;
    }

    const original = seen.get(id);
    const state = original.content === content ? 'identical' : 'conflicting';
    issues.push({
      row: rowNumber,
      message: `duplicate ${idColumn} ${id} (first seen on row ${original.rowNumber}; ${state} content)`,
    });
  });
}

function checkAllowedSet(row, rowNumber, field, allowed, issues) {
  const raw = String(row[field] ?? '').trim();
  if (!raw) return;
  if (!allowed.includes(raw)) {
    issues.push({ row: rowNumber, message: `${field} has outside allowed set value ${JSON.stringify(row[field])}` });
  }
}

function checkNormalizedDepot(row, rowNumber, issues) {
  const raw = String(row.depot ?? '').trim();
  if (!raw) return;
  if (!['DEL', 'BOM', 'BLR', 'HYD'].includes(raw.toUpperCase())) {
    issues.push({ row: rowNumber, message: `depot has outside allowed set value ${JSON.stringify(row.depot)}` });
  }
}

function checkNumericPositive(row, rowNumber, field, issues) {
  const value = numeric(row[field]);
  if (value === null) {
    issues.push({ row: rowNumber, message: `${field} is not numeric` });
  } else if (value <= 0) {
    issues.push({ row: rowNumber, message: `${field} must be positive (found ${value})` });
  }
}

function checkRange(row, rowNumber, field, min, max, issues) {
  const value = numeric(row[field]);
  if (value === null) {
    issues.push({ row: rowNumber, message: `${field} is not numeric` });
  } else if (value < min || value > max) {
    issues.push({ row: rowNumber, message: `${field} outside ${min}-${max} (found ${value})` });
  }
}

function checkBoolean(row, rowNumber, field, issues) {
  const raw = String(row[field] ?? '').trim().toLowerCase();
  if (raw && raw !== 'true' && raw !== 'false') {
    issues.push({ row: rowNumber, message: `${field} must be true or false (found ${JSON.stringify(row[field])})` });
  }
}

function auditDrivers(rows) {
  const issues = [];
  auditDuplicates(rows, 'driver_id', issues);

  rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const blanks = blankValue(row);
    if (blanks.length) issues.push({ row: rowNumber, message: `blank values: ${blanks.join(', ')}` });

    checkAllowedSet(row, rowNumber, 'licence_class', ['LMV', 'HMV'], issues);
    checkNormalizedDepot(row, rowNumber, issues);
    checkBoolean(row, rowNumber, 'hazmat_certified', issues);
    checkBoolean(row, rowNumber, 'on_duty', issues);
    checkRange(row, rowNumber, 'rating', 1, 5, issues);
    checkRange(row, rowNumber, 'hours_driven_today', 0, 9, issues);
  });

  return issues;
}

function auditTrucks(rows) {
  const issues = [];
  auditDuplicates(rows, 'truck_id', issues);

  rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const blanks = blankValue(row);
    if (blanks.length) issues.push({ row: rowNumber, message: `blank values: ${blanks.join(', ')}` });

    checkAllowedSet(row, rowNumber, 'type', ['mini', 'lcv', '14ft', '20ft', 'reefer', 'reefer_hv'], issues);
    checkAllowedSet(row, rowNumber, 'status', ['available', 'maintenance'], issues);
    checkNormalizedDepot(row, rowNumber, issues);
    checkBoolean(row, rowNumber, 'refrigerated', issues);
    checkBoolean(row, rowNumber, 'hazmat_approved', issues);
    checkNumericPositive(row, rowNumber, 'capacity_kg', issues);
    checkNumericPositive(row, rowNumber, 'capacity_m3', issues);
    checkNumericPositive(row, rowNumber, 'gvw_kg', issues);
  });

  return issues;
}

function auditOrders(rows, trucks) {
  const issues = [];
  auditDuplicates(rows, 'order_id', issues);

  const maxCapacityKg = trucks.reduce((maximum, row) => {
    const value = numeric(row.capacity_kg);
    return value === null ? maximum : Math.max(maximum, value);
  }, 0);
  const maxCapacityM3 = trucks.reduce((maximum, row) => {
    const value = numeric(row.capacity_m3);
    return value === null ? maximum : Math.max(maximum, value);
  }, 0);
  const hasRefrigeratedTruck = trucks.some((row) => String(row.refrigerated).trim().toLowerCase() === 'true');
  const hasHazmatTruck = trucks.some((row) => String(row.hazmat_approved).trim().toLowerCase() === 'true');

  rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const blanks = blankValue(row);
    if (blanks.length) issues.push({ row: rowNumber, message: `blank values: ${blanks.join(', ')}` });

    checkAllowedSet(row, rowNumber, 'priority', ['express', 'standard'], issues);
    checkBoolean(row, rowNumber, 'temp_controlled', issues);
    checkBoolean(row, rowNumber, 'hazmat', issues);
    checkNumericPositive(row, rowNumber, 'weight_kg', issues);
    checkNumericPositive(row, rowNumber, 'volume_m3', issues);
    checkRange(row, rowNumber, 'pickup_lat', -90, 90, issues);
    checkRange(row, rowNumber, 'pickup_lon', -180, 180, issues);
    checkRange(row, rowNumber, 'drop_lat', -90, 90, issues);
    checkRange(row, rowNumber, 'drop_lon', -180, 180, issues);

    const weight = numeric(row.weight_kg);
    if (weight !== null && weight > maxCapacityKg) {
      issues.push({ row: rowNumber, message: `weight_kg ${weight} exceeds every truck's capacity (maximum ${maxCapacityKg} kg)` });
    }

    const volume = numeric(row.volume_m3);
    if (volume !== null && volume > maxCapacityM3) {
      issues.push({ row: rowNumber, message: `volume_m3 ${volume} exceeds every truck's capacity (maximum ${maxCapacityM3} m3)` });
    }

    if (String(row.temp_controlled).trim().toLowerCase() === 'true' && !hasRefrigeratedTruck) {
      issues.push({ row: rowNumber, message: 'temp_controlled order has no refrigerated truck available in fleet data' });
    }
    if (String(row.hazmat).trim().toLowerCase() === 'true' && !hasHazmatTruck) {
      issues.push({ row: rowNumber, message: 'hazmat order has no hazmat-approved truck in fleet data' });
    }

    const pickupLat = numeric(row.pickup_lat);
    const pickupLon = numeric(row.pickup_lon);
    if (pickupLat !== null && pickupLon !== null && pickupLat >= -90 && pickupLat <= 90 && pickupLon >= -180 && pickupLon <= 180) {
      const distances = Object.entries(DEPOT_COORDINATES).map(([depot, coordinates]) => ({
        depot,
        km: haversineKm(coordinates, { lat: pickupLat, lon: pickupLon }),
      }));
      if (distances.every(({ km }) => km > 100)) {
        const closest = distances.sort((a, b) => a.km - b.km)[0];
        issues.push({
          row: rowNumber,
          message: `pickup is more than 100 km from every depot (closest ${closest.depot}: ${closest.km.toFixed(1)} km)`,
        });
      }
    }
  });

  return issues;
}

function printFileAudit(fileName, issues) {
  console.log(`\n${fileName}`);
  if (issues.length === 0) {
    console.log('  No issues found.');
    return;
  }

  for (const issue of issues) {
    console.log(`  row ${issue.row}: ${issue.message}`);
  }
  console.log(`  ${issues.length} issue(s)`);
}

const driverData = readCsv('drivers.csv');
const truckData = readCsv('trucks.csv');
const orderData = readCsv('orders.csv');

const driverIssues = auditDrivers(driverData.rows);
const truckIssues = auditTrucks(truckData.rows);
const orderIssues = auditOrders(orderData.rows, truckData.rows);

printFileAudit('drivers.csv', driverIssues);
printFileAudit('trucks.csv', truckIssues);
printFileAudit('orders.csv', orderIssues);

const total = driverIssues.length + truckIssues.length + orderIssues.length;
console.log(`\nSummary: ${total} issue(s) - drivers.csv ${driverIssues.length}, trucks.csv ${truckIssues.length}, orders.csv ${orderIssues.length}.`);
