const request = require('supertest');
const app = require('../src/app');

function order(orderId) {
  return {
    order_id: orderId,
    pickup_lat: 28.61,
    pickup_lon: 77.21,
    drop_lat: 28.62,
    drop_lon: 77.22,
    weight_kg: 100,
    volume_m3: 1,
    temp_controlled: false,
    hazmat: false,
    priority: 'standard',
  };
}

test('batch endpoint returns 422 and lists duplicate order IDs', async () => {
  const response = await request(app)
    .post('/orders/route-batch')
    .send({ orders: [order('DUP'), order('OTHER'), order('DUP')] });

  expect(response.status).toBe(422);
  expect(response.body.duplicateIds).toEqual(['DUP']);
});
