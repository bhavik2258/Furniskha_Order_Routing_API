

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { parse } = require('csv-parse/sync');
const app = require('../src/app');
const Driver = require('../src/models/Driver');
const Truck = require('../src/models/Truck');
const Assignment = require('../src/models/Assignment');
const { loadWarnings, seedDatabase } = require('../src/services/dataLoader');
const { MONGO_BINARY_VERSION, connectMemoryMongo } = require('./helpers/fixtures');

jest.setTimeout(60000);

let mongo;
let csvOrders;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create({
    binary: { version: MONGO_BINARY_VERSION },
  });
  await connectMemoryMongo(mongo, 'golden-data-tests');
  await Promise.all([Driver.init(), Truck.init(), Assignment.syncIndexes()]);
  csvOrders = parse(
    fs.readFileSync(path.resolve(__dirname, '../data/orders.csv'), 'utf8'),
    { columns: true, skip_empty_lines: true },
  );
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

async function seedCsvFleet() {
  await Promise.all([
    Driver.deleteMany({}),
    Truck.deleteMany({}),
    Assignment.deleteMany({}),
  ]);
  await seedDatabase();
}

function csvOrder(orderId) {
  const source = csvOrders.find((row) => row.order_id === orderId);
  if (!source) throw new Error(`CSV order ${orderId} is missing`);
  return {
    ...source,
    pickup_lat: Number(source.pickup_lat),
    pickup_lon: Number(source.pickup_lon),
    drop_lat: Number(source.drop_lat),
    drop_lon: Number(source.drop_lon),
    weight_kg: Number(source.weight_kg),
    volume_m3: Number(source.volume_m3),
    temp_controlled: source.temp_controlled === 'true',
    hazmat: source.hazmat === 'true',
  };
}

function blockingRule(response, rule) {
  return response.body.blockingRules.find((item) => item.rule === rule);
}

test('real CSV golden cases preserve the documented routing outcomes', async () => {
  await seedCsvFleet();
  const duplicateWarning = loadWarnings.find(
    (warning) => warning.file === 'orders.csv' && warning.reason.includes('duplicate order_id O0001'),
  );
  expect(duplicateWarning).toMatchObject({
    row: 31,
    action: 'quarantined',
  });

  await seedCsvFleet();
  const volumeFailure = await request(app).post('/orders/route').send(csvOrder('O0020'));
  expect(volumeFailure.status).toBe(200);
  expect(volumeFailure.body.status).toBe('unroutable');
  const volumeRule = blockingRule(volumeFailure, 'capacity');
  expect([volumeRule.example, ...(volumeRule.examples || [])].some((message) => (
    message.includes('volumeM3')
  ))).toBe(true);

  await seedCsvFleet();
  const weightFailure = await request(app).post('/orders/route').send(csvOrder('O0026'));
  expect(weightFailure.status).toBe(200);
  expect(weightFailure.body.status).toBe('unroutable');
  const weightRule = blockingRule(weightFailure, 'capacity');
  expect([weightRule.example, ...(weightRule.examples || [])].some((message) => (
    message.includes('weightKg')
  ))).toBe(true);

  await seedCsvFleet();
  const hazmatFailure = await request(app).post('/orders/route').send(csvOrder('O0027'));
  expect(hazmatFailure.status).toBe(200);
  expect(hazmatFailure.body.status).toBe('unroutable');
  const hazmatRule = blockingRule(hazmatFailure, 'hazmat');
  expect([hazmatRule.example, ...(hazmatRule.examples || [])].some((message) => (
    message.includes('not hazmat-certified')
  ))).toBe(true);

  await seedCsvFleet();
  const invalidOrder = await request(app).post('/orders/route').send(csvOrder('O0028'));
  expect(invalidOrder.status).toBe(422);
  expect(invalidOrder.body.details.map(({ field }) => field)).toEqual(
    expect.arrayContaining(['weightKg', 'volumeM3']),
  );

  await seedCsvFleet();
  const hoursFailure = await request(app).post('/orders/route').send(csvOrder('O0029'));
  expect(hoursFailure.status).toBe(200);
  expect(hoursFailure.body.status).toBe('unroutable');
  expect(blockingRule(hoursFailure, 'hoursLimit')).toBeDefined();

  await seedCsvFleet();
  const batch = await request(app).post('/orders/route-batch').send({
    orders: [csvOrder('O0016'), csvOrder('O0023')],
  });
  expect(batch.status).toBe(207);
  expect(batch.body.summary).toEqual({ total: 2, routed: 1, unroutable: 1 });
});
