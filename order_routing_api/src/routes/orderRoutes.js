const express = require('express');
const { validate } = require('../middleware/validate');
const { orderSchema, batchSchema } = require('../schemas/orderSchema');
const { asyncHandler } = require('../middleware/asyncHandler');
const { routeOrder, routeBatch } = require('../services/routerService');

const router = express.Router();

router.post('/orders/route', validate(orderSchema), asyncHandler(async (req, res) => {
  const result = await routeOrder(req.validatedBody);
  if (result.idempotentReplay) {
    return res.status(200).json({
      assignment: result.assignment,
      repeated: true,
      idempotentReplay: true,
    });
  }
  if (result.status === 'unroutable') {
    return res.status(200).json({
      status: 'unroutable',
      blockingRules: result.blockingRules,
    });
  }
  return res.status(201).json({
    assignment: result.assignment,
    idempotentReplay: false,
  });
}));

router.post('/orders/route-batch', validate(batchSchema), asyncHandler(async (req, res) => {
  const result = await routeBatch(req.validatedBody.orders);
  res.status(207).json(result);
}));

module.exports = router;
