const express = require('express');
const Assignment = require('../models/Assignment');
const { asyncHandler } = require('../middleware/asyncHandler');
const { NotFoundError } = require('../errors');
const {
  cancelAssignment,
  completeAssignment,
} = require('../services/routerService');

const router = express.Router();

router.get('/assignments', asyncHandler(async (req, res) => {
  const filter = req.query.status ? { status: req.query.status } : {};
  const assignments = await Assignment.find(filter).sort({ createdAt: -1 });
  res.json({ assignments });
}));

router.get('/assignments/:orderId', asyncHandler(async (req, res) => {
  const assignment = await Assignment.findOne({ orderId: req.params.orderId })
    .sort({ createdAt: -1 });
  if (!assignment) {
    throw new NotFoundError(`Assignment for order ${req.params.orderId} was not found.`);
  }
  res.json({ assignment });
}));

router.delete('/assignments/:orderId', asyncHandler(async (req, res) => {
  const assignment = await cancelAssignment(req.params.orderId);
  res.json({ assignment });
}));

router.post('/assignments/:orderId/complete', asyncHandler(async (req, res) => {
  const assignment = await completeAssignment(req.params.orderId);
  res.json({ assignment });
}));

module.exports = router;
