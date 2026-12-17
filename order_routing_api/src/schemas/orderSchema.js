const { z } = require('zod');

const orderId = z.string().trim().min(1);
const customer = z.string().optional();
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const positiveNumber = z.number().gt(0);
const priority = z.enum(['express', 'standard']);
const booleanDefault = z.boolean().default(false);

const camelCaseOrderSchema = z.object({
  orderId,
  customer,
  pickupLat: latitude,
  pickupLon: longitude,
  dropLat: latitude,
  dropLon: longitude,
  weightKg: positiveNumber,
  volumeM3: positiveNumber,
  temp_controlled: booleanDefault,
  hazmat: booleanDefault,
  priority,
});

const aliases = {
  orderId: 'order_id',
  pickupLat: 'pickup_lat',
  pickupLon: 'pickup_lon',
  dropLat: 'drop_lat',
  dropLon: 'drop_lon',
  weightKg: 'weight_kg',
  volumeM3: 'volume_m3',
};

const orderSchema = z.preprocess((input) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  return Object.fromEntries([
    ...Object.entries(aliases).map(([field, alias]) => [
      field,
      input[field] === undefined ? input[alias] : input[field],
    ]),
    ['customer', input.customer],
    ['temp_controlled', input.temp_controlled],
    ['hazmat', input.hazmat],
    ['priority', input.priority],
  ]);
}, camelCaseOrderSchema);
const batchSchema = z.object({
  orders: z.array(orderSchema).min(1).max(100),
});

module.exports = { orderSchema, batchSchema };
