const request = require('supertest');
const app = require('../src/app');

test('GET /health returns OK', async () => {
  const response = await request(app).get('/health');

  expect(response.status).toBe(200);
  expect(response.text).toBe('OK');
});
