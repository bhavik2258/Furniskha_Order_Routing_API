

jest.mock('../src/models/Driver', () => ({ find: jest.fn() }));
jest.mock('../src/models/Truck', () => ({ find: jest.fn() }));
jest.mock('../src/models/Assignment', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
}));
jest.mock('../src/services/routerService', () => ({
  routeOrder: jest.fn(),
  routeBatch: jest.fn(),
  cancelAssignment: jest.fn(),
  completeAssignment: jest.fn(),
}));

const request = require('supertest');
const app = require('../src/app');
const Driver = require('../src/models/Driver');
const Truck = require('../src/models/Truck');
const Assignment = require('../src/models/Assignment');
const routerService = require('../src/services/routerService');
const { ConflictError } = require('../src/errors');

function makeOrder(overrides = {}) {
  return {
    orderId: 'ORDER-1',
    pickupLat: 28.61,
    pickupLon: 77.21,
    dropLat: 28.62,
    dropLon: 77.22,
    weightKg: 100,
    volumeM3: 1,
    priority: 'standard',
    ...overrides,
  };
}

function sortedQuery(result) {
  return { sort: jest.fn().mockResolvedValue(result) };
}

beforeEach(() => {
  jest.clearAllMocks();
});

test('health endpoint is available without a database connection', async () => {
  const response = await request(app).get('/health');
  expect(response.status).toBe(200);
  expect(response.body.status).toBe('ok');
});

test('availableOnly filters drivers and trucks to unassigned resources', async () => {
  Driver.find.mockReturnValue(sortedQuery([]));
  Truck.find.mockReturnValue(sortedQuery([]));

  expect((await request(app).get('/drivers?availableOnly=true')).status).toBe(200);
  expect((await request(app).get('/trucks?availableOnly=true')).status).toBe(200);

  expect(Driver.find).toHaveBeenCalledWith({ onDuty: true, assignedOrderId: null });
  expect(Truck.find).toHaveBeenCalledWith({ status: 'available', assignedOrderId: null });
});

test('new camelCase orders default safety flags and return 201', async () => {
  const assignment = { _id: 'assignment-1' };
  routerService.routeOrder.mockResolvedValue({
    status: 'routed',
    assignment,
    idempotentReplay: false,
  });

  const response = await request(app).post('/orders/route').send(makeOrder());

  expect(response.status).toBe(201);
  expect(response.body).toEqual({ assignment, idempotentReplay: false });
  expect(routerService.routeOrder).toHaveBeenCalledWith(expect.objectContaining({
    orderId: 'ORDER-1',
    temp_controlled: false,
    hazmat: false,
  }));
});

test('legacy snake_case orders are normalized before routing', async () => {
  routerService.routeOrder.mockResolvedValue({
    status: 'routed',
    assignment: { _id: 'assignment-1' },
    idempotentReplay: false,
  });
  const legacyOrder = {
    order_id: 'ORDER-LEGACY',
    pickup_lat: 28.61,
    pickup_lon: 77.21,
    drop_lat: 28.62,
    drop_lon: 77.22,
    weight_kg: 100,
    volume_m3: 1,
    priority: 'standard',
  };

  const response = await request(app).post('/orders/route').send(legacyOrder);

  expect(response.status).toBe(201);
  expect(routerService.routeOrder).toHaveBeenCalledWith(expect.objectContaining({
    orderId: 'ORDER-LEGACY',
    weightKg: 100,
    temp_controlled: false,
    hazmat: false,
  }));
});

test('replays return 200 and identify idempotent replay', async () => {
  const assignment = { _id: 'assignment-1' };
  routerService.routeOrder.mockResolvedValue({ assignment, idempotentReplay: true });

  const response = await request(app).post('/orders/route').send(makeOrder());

  expect(response.status).toBe(200);
  expect(response.body.idempotentReplay).toBe(true);
});

test('unroutable orders return a successful business response', async () => {
  const blockingRules = [{ rule: 'capacity', message: 'Not enough capacity.' }];
  routerService.routeOrder.mockResolvedValue({ status: 'unroutable', blockingRules });

  const response = await request(app).post('/orders/route').send(makeOrder());

  expect(response.status).toBe(200);
  expect(response.body).toEqual({ status: 'unroutable', blockingRules });
});

test('batch endpoint delegates valid orders and returns batch results', async () => {
  const result = { results: [], summary: { total: 0, routed: 0, unroutable: 0 } };
  routerService.routeBatch.mockResolvedValue(result);

  const response = await request(app).post('/orders/route-batch').send({
    orders: [makeOrder()],
  });

  expect(response.status).toBe(207);
  expect(response.body).toEqual(result);
  expect(routerService.routeBatch).toHaveBeenCalledWith([
    expect.objectContaining({ orderId: 'ORDER-1', temp_controlled: false, hazmat: false }),
  ]);
});

test('invalid input returns 422 field-level messages', async () => {
  const response = await request(app).post('/orders/route').send(makeOrder({
    pickupLat: 91,
    weightKg: 0,
    priority: 'urgent',
  }));

  expect(response.status).toBe(422);
  expect(response.body.details.map(({ field }) => field)).toEqual(
    expect.arrayContaining(['pickupLat', 'weightKg', 'priority']),
  );
  expect(routerService.routeOrder).not.toHaveBeenCalled();
});

test('malformed JSON returns 400', async () => {
  const response = await request(app)
    .post('/orders/route')
    .set('Content-Type', 'application/json')
    .send('{"orderId":');

  expect(response.status).toBe(400);
  expect(response.body).toEqual({ error: 'Malformed JSON' });
});

test('assignment lookups return 404 when the order is unknown', async () => {
  Assignment.findOne.mockReturnValue(sortedQuery(null));

  const response = await request(app).get('/assignments/UNKNOWN');

  expect(response.status).toBe(404);
  expect(response.body.error).toMatch(/UNKNOWN/);
});

test('assignment list and lookup return 200', async () => {
  const assignments = [{ orderId: 'ORDER-1' }];
  Assignment.find.mockReturnValue(sortedQuery(assignments));
  Assignment.findOne.mockReturnValue(sortedQuery(assignments[0]));

  const list = await request(app).get('/assignments');
  const detail = await request(app).get('/assignments/ORDER-1');

  expect(list.status).toBe(200);
  expect(list.body.assignments).toEqual(assignments);
  expect(detail.status).toBe(200);
  expect(detail.body.assignment).toEqual(assignments[0]);
});

test('cancellation and completion return 200 for successful transitions', async () => {
  const assignment = { orderId: 'ORDER-1' };
  routerService.cancelAssignment.mockResolvedValue(assignment);
  routerService.completeAssignment.mockResolvedValue(assignment);

  const cancelled = await request(app).delete('/assignments/ORDER-1');
  const completed = await request(app).post('/assignments/ORDER-1/complete');

  expect(cancelled.status).toBe(200);
  expect(completed.status).toBe(200);
  expect(cancelled.body.assignment).toEqual(assignment);
  expect(completed.body.assignment).toEqual(assignment);
});

test.each([
  ['changed route payload', () => routerService.routeOrder],
  ['cancelling completed assignment', () => routerService.cancelAssignment],
  ['completing cancelled assignment', () => routerService.completeAssignment],
])('%s returns 409', async (description, serviceMethod) => {
  serviceMethod().mockRejectedValue(new ConflictError('Assignment conflict.'));
  const response = description === 'changed route payload'
    ? await request(app).post('/orders/route').send(makeOrder())
    : description === 'cancelling completed assignment'
      ? await request(app).delete('/assignments/ORDER-1')
      : await request(app).post('/assignments/ORDER-1/complete');

  expect(response.status).toBe(409);
  expect(response.body.error).toBe('Assignment conflict.');
});

test('unknown errors return a generic 500 response without details', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  routerService.routeOrder.mockRejectedValue(new Error('internal stack detail'));

  const response = await request(app).post('/orders/route').send(makeOrder());

  expect(response.status).toBe(500);
  expect(response.body).toEqual({ error: 'Internal server error' });
  expect(JSON.stringify(response.body)).not.toContain('internal stack detail');
  log.mockRestore();
});
