const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Driver = require('../src/models/Driver');
const Truck = require('../src/models/Truck');
const Assignment = require('../src/models/Assignment');
const { MONGO_BINARY_VERSION, connectMemoryMongo } = require('./helpers/fixtures');
const {
  routeOrder,
  routeBatch,
  cancelAssignment,
  completeAssignment,
  ConflictError,
  NotFoundError,
  BatchValidationError,
} = require('../src/services/routerService');

jest.setTimeout(60000);

let mongo;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create({ binary: { version: MONGO_BINARY_VERSION } });
  await connectMemoryMongo(mongo, 'router-service-tests');
  await Assignment.syncIndexes();
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  await Assignment.syncIndexes();
  await Driver.insertMany([
    {
      driverId: 'D001',
      name: 'Driver One',
      licenceClass: 'LMV',
      hazmatCertified: false,
      depot: 'DEL',
      hoursDrivenToday: 1,
      onDuty: true,
      rating: 4.2,
    },
    {
      driverId: 'D002',
      name: 'Driver Two',
      licenceClass: 'LMV',
      hazmatCertified: false,
      depot: 'DEL',
      hoursDrivenToday: 1,
      onDuty: true,
      rating: 4.1,
    },
  ]);
  await Truck.insertMany([
    {
      truckId: 'T001',
      type: 'mini',
      capacityKg: 750,
      capacityM3: 4,
      gvwKg: 1800,
      refrigerated: false,
      hazmatApproved: false,
      depot: 'DEL',
      status: 'available',
    },
    {
      truckId: 'T002',
      type: 'mini',
      capacityKg: 750,
      capacityM3: 4,
      gvwKg: 1800,
      refrigerated: false,
      hazmatApproved: false,
      depot: 'DEL',
      status: 'available',
    },
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

function makeOrder(orderId, overrides = {}) {
  return {
    order_id: orderId,
    pickup_lat: 28.6139,
    pickup_lon: 77.2090,
    drop_lat: 28.62,
    drop_lon: 77.21,
    weight_kg: 300,
    volume_m3: 1,
    temp_controlled: false,
    hazmat: false,
    priority: 'standard',
    ...overrides,
  };
}

test('20 concurrent routes never assign a driver or truck twice', async () => {
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, index) => routeOrder(makeOrder(`CONCURRENT-${index}`))),
  );
  const active = await Assignment.find({ status: 'active' });
  const assignedDrivers = await Driver.find({ assignedOrderId: { $ne: null } });
  const assignedTrucks = await Truck.find({ assignedOrderId: { $ne: null } });

  expect(results.filter((result) => result.status === 'routed')).toHaveLength(2);
  expect(active).toHaveLength(2);
  expect(new Set(active.map((assignment) => assignment.driverId)).size).toBe(active.length);
  expect(new Set(active.map((assignment) => assignment.truckId)).size).toBe(active.length);
  expect(new Set(assignedDrivers.map((driver) => driver.driverId)).size).toBe(assignedDrivers.length);
  expect(new Set(assignedTrucks.map((truck) => truck.truckId)).size).toBe(assignedTrucks.length);
});

test('retry with the same payload reuses its assignment and reservation', async () => {
  const order = makeOrder('RETRY-1');
  const first = await routeOrder(order);
  const retry = await routeOrder({ ...order });

  expect(first.idempotentReplay).toBe(false);
  expect(retry.idempotentReplay).toBe(true);
  expect(String(retry.assignment._id)).toBe(String(first.assignment._id));
  expect(await Assignment.countDocuments({ orderId: 'RETRY-1', status: 'active' })).toBe(1);
  expect(await Driver.countDocuments({ assignedOrderId: 'RETRY-1' })).toBe(1);
  expect(await Truck.countDocuments({ assignedOrderId: 'RETRY-1' })).toBe(1);
});

test('a changed payload for an active order conflicts', async () => {
  const order = makeOrder('RETRY-CONFLICT');
  await routeOrder(order);

  await expect(routeOrder(makeOrder('RETRY-CONFLICT', { weight_kg: 301 })))
    .rejects.toBeInstanceOf(ConflictError);
});

test('cancellation frees resources and permits routing the same order again', async () => {
  const order = makeOrder('CANCEL-1');
  const first = await routeOrder(order);
  const cancelled = await cancelAssignment('CANCEL-1');
  const next = await routeOrder(order);

  expect(cancelled.status).toBe('cancelled');
  expect(next.idempotentReplay).toBe(false);
  expect(String(next.assignment._id)).not.toBe(String(first.assignment._id));
});

test('completion frees resources and applies the estimated hours', async () => {
  const routed = await routeOrder(makeOrder('COMPLETE-1'));
  const before = await Driver.findOne({ driverId: routed.assignment.driverId });
  const completed = await completeAssignment('COMPLETE-1');
  const after = await Driver.findOne({ driverId: routed.assignment.driverId });

  expect(completed.status).toBe('completed');
  expect(after.hoursDrivenToday).toBeCloseTo(before.hoursDrivenToday + routed.assignment.estimatedHours);
  expect(after.assignedOrderId).toBeNull();
  expect((await Truck.findOne({ truckId: routed.assignment.truckId })).assignedOrderId).toBeNull();
});

test('unknown and invalid terminal assignments return the specified errors', async () => {
  await expect(cancelAssignment('MISSING')).rejects.toBeInstanceOf(NotFoundError);
  const routed = await routeOrder(makeOrder('TERMINAL-1'));
  await cancelAssignment('TERMINAL-1');
  await expect(completeAssignment('TERMINAL-1')).rejects.toBeInstanceOf(ConflictError);

  await routeOrder(makeOrder('TERMINAL-2'));
  await completeAssignment('TERMINAL-2');
  await expect(cancelAssignment('TERMINAL-2')).rejects.toBeInstanceOf(ConflictError);
  expect(routed.status).toBe('routed');
});

test('batch duplicate IDs are rejected with all duplicate IDs listed', async () => {
  await expect(routeBatch([
    makeOrder('DUPLICATE'),
    makeOrder('OTHER'),
    makeOrder('DUPLICATE'),
    makeOrder('OTHER'),
  ])).rejects.toMatchObject({
    statusCode: 422,
    duplicateIds: ['DUPLICATE', 'OTHER'],
  });
});

test('batch processes express before standard for a contested driver', async () => {
  await Driver.deleteMany({});
  await Truck.deleteMany({});
  await Driver.create({
    driverId: 'D001',
    name: 'Only Driver',
    licenceClass: 'LMV',
    hazmatCertified: false,
    depot: 'DEL',
    hoursDrivenToday: 1,
    onDuty: true,
    rating: 4.5,
  });
  await Truck.create({
    truckId: 'T001',
    type: 'mini',
    capacityKg: 750,
    capacityM3: 4,
    gvwKg: 1800,
    refrigerated: false,
    hazmatApproved: false,
    depot: 'DEL',
    status: 'available',
  });
  const standard = makeOrder('STANDARD', { priority: 'standard' });
  const express = makeOrder('EXPRESS', { priority: 'express' });
  const result = await routeBatch([standard, express]);

  expect(result.results.map(({ orderId, status }) => ({ orderId, status }))).toEqual([
    { orderId: 'STANDARD', status: 'unroutable' },
    { orderId: 'EXPRESS', status: 'routed' },
  ]);
  expect((await Assignment.findOne({ status: 'active' })).orderId).toBe('EXPRESS');
});
