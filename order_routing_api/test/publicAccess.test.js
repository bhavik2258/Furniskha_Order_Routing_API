const request = require('supertest');
const app = require('../src/app');

test('API routes are accessible without credentials', async () => {
  const [health, dataQuality] = await Promise.all([
    request(app).get('/health'),
    request(app).get('/data-quality'),
  ]);

  expect(health.status).toBe(200);
  expect(dataQuality.status).toBe(200);
});

test('login endpoint is not exposed', async () => {
  const response = await request(app).post('/auth/login');

  expect(response.status).toBe(404);
});
