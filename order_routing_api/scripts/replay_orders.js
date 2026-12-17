const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');

const API_BASE_URL = (process.env.API_BASE_URL || `http://localhost:${process.env.PORT || 3000}`)
  .replace(/\/+$/, '');
const ORDER_FILE = path.resolve(__dirname, '../data/orders.csv');

function csvNumber(value) {
  if (typeof value !== 'string' || value.trim() === '') return value;
  const number = Number(value);
  return Number.isFinite(number) ? number : value;
}

function csvBoolean(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

function readOrders() {
  const csv = fs.readFileSync(ORDER_FILE, 'utf8');
  const rows = parse(csv, {
    columns: true,
    skip_empty_lines: true,
    bom: true,
    trim: true,
    relax_column_count: true,
  });

  return rows.map((row) => ({
    orderId: row.order_id,
    customer: row.customer,
    pickupLat: csvNumber(row.pickup_lat),
    pickupLon: csvNumber(row.pickup_lon),
    dropLat: csvNumber(row.drop_lat),
    dropLon: csvNumber(row.drop_lon),
    weightKg: csvNumber(row.weight_kg),
    volumeM3: csvNumber(row.volume_m3),
    temp_controlled: csvBoolean(row.temp_controlled),
    hazmat: csvBoolean(row.hazmat),
    priority: row.priority,
  }));
}

async function requestJson(url, { body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data;

  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`API returned non-JSON response (${response.status}): ${text}`);
  }

  return { response, data };
}

function duplicateRows(orders) {
  const indexesById = new Map();
  orders.forEach((order, index) => {
    if (typeof order.orderId !== 'string' || order.orderId.trim() === '') return;
    const indexes = indexesById.get(order.orderId) || [];
    indexes.push(index);
    indexesById.set(order.orderId, indexes);
  });

  const errors = new Map();
  for (const [orderId, indexes] of indexesById) {
    if (indexes.length < 2) continue;
    for (const index of indexes) {
      const otherRows = indexes
        .filter((otherIndex) => otherIndex !== index)
        .map((otherIndex) => otherIndex + 2);
      errors.set(index, [`duplicate order_id ${orderId}; also on CSV row(s) ${otherRows.join(', ')}`]);
    }
  }
  return errors;
}

function validationReport(orders, data) {
  const errorsByIndex = duplicateRows(orders);
  const globalErrors = [];

  for (const detail of data.details || []) {
    const match = /^orders\.(\d+)(?:\.(.+))?$/.exec(detail.field || '');
    if (!match) {
      globalErrors.push(detail.message);
      continue;
    }
    const index = Number(match[1]);
    const errors = errorsByIndex.get(index) || [];
    errors.push(`${match[2] || 'order'}: ${detail.message}`);
    errorsByIndex.set(index, errors);
  }

  const duplicateIds = new Set(data.duplicateIds || []);
  orders.forEach((order, index) => {
    if (duplicateIds.has(order.orderId)) {
      const errors = errorsByIndex.get(index) || [];
      errors.push(`duplicate order_id ${order.orderId}`);
      errorsByIndex.set(index, errors);
    }
  });

  return orders.map((order, index) => {
    const errors = errorsByIndex.get(index) || [];
    return {
      order_id: order.orderId || '',
      status: errors.length ? 'error' : 'not processed',
      driver: '',
      truck: '',
      hours: '',
      reason: errors.length
        ? errors.join('; ')
        : `Batch rejected: ${[...globalErrors, data.error].filter(Boolean).join('; ') || 'validation failed'}`,
    };
  });
}

function resultTable(orders, results) {
  return orders.map((order, index) => {
    const result = results[index];
    const assignment = result?.assignment;
    const reason = assignment
      ? assignment.reason
      : (result?.blockingRules || [])
        .map((item) => `${item.rule}: ${item.example || item.message || 'blocked'}`)
        .join('; ');

    return {
      order_id: result?.orderId || order.orderId || '',
      status: result?.status === 'routed' && result.idempotentReplay
        ? 'routed (replay)'
        : result?.status || 'error',
      driver: assignment?.driverId || assignment?.driver || '',
      truck: assignment?.truckId || assignment?.truck || '',
      hours: Number.isFinite(assignment?.estimatedHours)
        ? assignment.estimatedHours.toFixed(2)
        : '',
      reason: reason || (result?.status === 'routed' ? '' : 'No blocking rule supplied'),
    };
  });
}

async function main() {
  const orders = readOrders();
  const { response, data } = await requestJson(`${API_BASE_URL}/orders/route-batch`, {
    body: { orders },
  });

  console.log(`Submitted ${orders.length} CSV rows to ${API_BASE_URL}/orders/route-batch.`);
  if (response.status === 422) {
    console.table(validationReport(orders, data));
    process.exitCode = 1;
    return;
  }
  if (!response.ok) {
    throw new Error(`Batch request failed (${response.status}): ${data.error || 'unknown API error'}`);
  }
  if (!Array.isArray(data.results) || data.results.length !== orders.length) {
    throw new Error('API returned an unexpected batch response; no per-order results were available.');
  }

  console.table(resultTable(orders, data.results));
}

main().catch((error) => {
  console.error(`Replay failed: ${error.message}`);
  process.exitCode = 1;
});
