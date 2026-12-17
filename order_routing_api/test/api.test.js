const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../src/app');
const Driver = require('../src/models/Driver');
const Truck = require('../src/models/Truck');
const Assignment = require('../src/models/Assignment');
const {
  MONGO_BINARY_VERSION,
  connectMemoryMongo,
  makeDriver,
  makeTruck,
  makeOrder,
  seedFleet,
} = require('./helpers/fixtures');

jest.setTimeout(60000);

let mongo;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create({
    binary: { version: MONGO_BINARY_VERSION },
  });
  await connectMemoryMongo(mongo, 'api-tests');
  await Promise.all([Driver.init(), Truck.init(), Assignment.syncIndexes()]);
});

beforeEach(async () => {
  await seedFleet();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

async function postOrder(order = makeOrder()) {
  return request(app).post('/orders/route').send(order);
}

async function expectUnroutable(order, rule) {
  const response = await postOrder(order);
  expect(response.status).toBe(200);
  expect(response.body.status).toBe('unroutable');
  expect(response.body.blockingRules).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule }),
  ]));
  return response;
}

test('maintenance trucks are rejected by the API', async () => {
  await seedFleet({ trucks: [makeTruck({ status: 'maintenance' })] });
  await expectUnroutable(makeOrder(), 'truckAvailable');
});

test('off-duty drivers are rejected by the API', async () => {
  await seedFleet({ drivers: [makeDriver({ onDuty: false })] });
  await expectUnroutable(makeOrder(), 'driverOnDuty');
});

test('already assigned resources are rejected by the API', async () => {
  await seedFleet({ drivers: [makeDriver({ assignedOrderId: 'OTHER-ORDER' })] });
  await expectUnroutable(makeOrder(), 'notAlreadyAssigned');
});

test('weight capacity failures are reported through the API', async () => {
  await seedFleet({ trucks: [makeTruck({ capacityKg: 99 })] });
  const response = await expectUnroutable(makeOrder(), 'capacity');
  expect(response.body.blockingRules.find(({ rule }) => rule === 'capacity').example)
    .toContain('capacityKg');
});

test('volume capacity failures are reported through the API', async () => {
  await seedFleet({ trucks: [makeTruck({ capacityM3: 0.5 })] });
  const response = await expectUnroutable(makeOrder(), 'capacity');
  expect(response.body.blockingRules.find(({ rule }) => rule === 'capacity').example)
    .toContain('capacityM3');
});

test('temperature-controlled orders require refrigeration', async () => {
  await expectUnroutable(makeOrder({ temp_controlled: true }), 'tempControl');
});

test('hazmat orders require an approved truck', async () => {
  await seedFleet({
    drivers: [makeDriver({ hazmatCertified: true })],
    trucks: [makeTruck({ hazmatApproved: false })],
  });
  const response = await expectUnroutable(makeOrder({ hazmat: true }), 'hazmat');
  expect(response.body.blockingRules.find(({ rule }) => rule === 'hazmat').example)
    .toContain('not hazmat-approved');
});

test('hazmat orders require a certified driver', async () => {
  await seedFleet({
    drivers: [makeDriver({ hazmatCertified: false })],
    trucks: [makeTruck({ hazmatApproved: true })],
  });
  const response = await expectUnroutable(makeOrder({ hazmat: true }), 'hazmat');
  expect(response.body.blockingRules.find(({ rule }) => rule === 'hazmat').example)
    .toContain('not hazmat-certified');
});

test('heavy trucks require an HMV driver', async () => {
  await seedFleet({ trucks: [makeTruck({ gvwKg: 7501 })] });
  await expectUnroutable(makeOrder(), 'hmvLicence');
});

test('drivers and trucks at different depots cannot be paired', async () => {
  await seedFleet({ trucks: [makeTruck({ depot: 'BOM' })] });
  await expectUnroutable(makeOrder(), 'sameDepot');
});

test('drivers cannot exceed the 9-hour daily limit', async () => {
  await seedFleet({ drivers: [makeDriver({ hoursDrivenToday: 8.51 })] });
  await expectUnroutable(makeOrder(), 'hoursLimit');
});

test('pickups beyond 100 km from the depot are rejected', async () => {
  await expectUnroutable(makeOrder({
    pickupLat: 29.6,
    dropLat: 29.6,
  }), 'pickupRadius');
});

test('successful route response includes every dispatch detail', async () => {
  const response = await postOrder();

  expect(response.status).toBe(201);
  expect(response.body.assignment).toEqual(expect.objectContaining({
    driver: 'D001',
    truck: 'T001',
    estimatedHours: expect.any(Number),
    distanceKm: expect.any(Number),
    reason: expect.any(String),
  }));
});

test('standard scoring prefers the smallest valid truck', async () => {
  await seedFleet({
    trucks: [
      makeTruck({ truckId: 'T-SMALL', capacityKg: 200, capacityM3: 2 }),
      makeTruck({ truckId: 'T-LARGE', capacityKg: 1000, capacityM3: 10 }),
    ],
  });

  const response = await postOrder();

  expect(response.status).toBe(201);
  expect(response.body.assignment.truck).toBe('T-SMALL');
});

test('express scoring prefers the higher-rated driver', async () => {
  await seedFleet({
    drivers: [
      makeDriver({ driverId: 'D-LOW', rating: 3.2 }),
      makeDriver({ driverId: 'D-HIGH', rating: 4.9 }),
    ],
  });

  const response = await postOrder(makeOrder({ priority: 'express' }));

  expect(response.status).toBe(201);
  expect(response.body.assignment.driver).toBe('D-HIGH');
});

test('retry returns the existing assignment and marks the replay', async () => {
  const order = makeOrder();
  const first = await postOrder(order);
  const retry = await postOrder(order);

  expect(first.status).toBe(201);
  expect(retry.status).toBe(200);
  expect(retry.body.idempotentReplay).toBe(true);
  expect(retry.body.assignment._id).toBe(first.body.assignment._id);
  expect(await Assignment.countDocuments({ orderId: order.orderId, status: 'active' })).toBe(1);
});

test('changed payload for an existing order returns 409', async () => {
  const order = makeOrder();
  await postOrder(order);

  const response = await postOrder({ ...order, weightKg: 101 });

  expect(response.status).toBe(409);
});

test('cancellation frees resources so the same order can be routed again', async () => {
  const order = makeOrder();
  const first = await postOrder(order);
  const cancelled = await request(app).delete(`/assignments/${order.orderId}`);
  const rerouted = await postOrder(order);

  expect(cancelled.status).toBe(200);
  expect(cancelled.body.assignment.status).toBe('cancelled');
  expect(rerouted.status).toBe(201);
  expect(rerouted.body.assignment.driver).toBe(first.body.assignment.driver);
  expect(rerouted.body.assignment.truck).toBe(first.body.assignment.truck);
  expect(await Assignment.countDocuments({ orderId: order.orderId })).toBe(2);
});

test('completion adds the estimated hours to the assigned driver', async () => {
  const routed = await postOrder();
  const driverBefore = await Driver.findOne({ driverId: routed.body.assignment.driver });

  const completed = await request(app).post('/assignments/ORDER-1/complete');
  const driverAfter = await Driver.findOne({ driverId: routed.body.assignment.driver });

  expect(completed.status).toBe(200);
  expect(completed.body.assignment.status).toBe('completed');
  expect(driverAfter.hoursDrivenToday).toBeCloseTo(
    driverBefore.hoursDrivenToday + routed.body.assignment.estimatedHours,
  );
});

test('batch routes express orders before standard orders and preserves input order', async () => {
  const orders = [
    makeOrder({ orderId: 'STANDARD', priority: 'standard' }),
    makeOrder({ orderId: 'EXPRESS', priority: 'express' }),
  ];

  const response = await request(app).post('/orders/route-batch').send({ orders });

  expect(response.status).toBe(207);
  expect(response.body.results.map(({ orderId, status }) => ({ orderId, status }))).toEqual([
    { orderId: 'STANDARD', status: 'unroutable' },
    { orderId: 'EXPRESS', status: 'routed' },
  ]);
  expect(response.body.summary).toEqual({ total: 2, routed: 1, unroutable: 1 });
});

const invalidOrders = [
  ['blank order ID', (order) => ({ ...order, orderId: ' ' }), 'orderId'],
  ['missing required field', (order) => {
    const invalid = { ...order };
    delete invalid.pickupLat;
    return invalid;
  }, 'pickupLat'],
  ['latitude outside range', (order) => ({ ...order, pickupLat: 90.1 }), 'pickupLat'],
  ['longitude outside range', (order) => ({ ...order, dropLon: -180.1 }), 'dropLon'],
  ['non-positive weight', (order) => ({ ...order, weightKg: 0 }), 'weightKg'],
  ['non-positive volume', (order) => ({ ...order, volumeM3: -1 }), 'volumeM3'],
  ['unknown priority', (order) => ({ ...order, priority: 'urgent' }), 'priority'],
  ['non-boolean safety flag', (order) => ({ ...order, hazmat: 'false' }), 'hazmat'],
];

test.each(invalidOrders)('%s returns a field-level 422 response', async (label, mutate, field) => {
  const response = await postOrder(mutate(makeOrder()));

  expect(response.status).toBe(422);
  expect(response.body.details).toEqual(expect.arrayContaining([
    expect.objectContaining({ field, message: expect.any(String) }),
  ]));
});

test('unknown assignment reads and transitions return 404', async () => {
  const read = await request(app).get('/assignments/MISSING');
  const cancel = await request(app).delete('/assignments/MISSING');
  const complete = await request(app).post('/assignments/MISSING/complete');

  expect(read.status).toBe(404);
  expect(cancel.status).toBe(404);
  expect(complete.status).toBe(404);
});

test('20 concurrent HTTP routes never reserve a driver or truck twice', async () => {
  await seedFleet({
    drivers: [
      makeDriver({ driverId: 'D001' }),
      makeDriver({ driverId: 'D002', rating: 4.2 }),
    ],
    trucks: [
      makeTruck({ truckId: 'T001' }),
      makeTruck({ truckId: 'T002', capacityKg: 600 }),
    ],
  });

  const responses = await Promise.all(Array.from({ length: 20 }, (_, index) => (
    postOrder(makeOrder({ orderId: `CONCURRENT-${index}` }))
  )));
  const active = await Assignment.find({ status: 'active' });

  expect(responses.filter(({ status }) => status === 201)).toHaveLength(2);
  expect(responses.filter(({ body }) => body.status === 'unroutable')).toHaveLength(18);
  expect(active).toHaveLength(2);
  expect(new Set(active.map(({ driverId }) => driverId)).size).toBe(active.length);
  expect(new Set(active.map(({ truckId }) => truckId)).size).toBe(active.length);
});
