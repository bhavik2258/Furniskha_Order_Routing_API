const express = require('express');
const Driver = require('../models/Driver');
const Truck = require('../models/Truck');
const { asyncHandler } = require('../middleware/asyncHandler');

const router = express.Router();

router.get('/drivers', asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.availableOnly === 'true') {
    filter.onDuty = true;
    filter.assignedOrderId = null;
  }
  const drivers = await Driver.find(filter).sort({ driverId: 1 });
  res.json({ drivers });
}));

router.get('/trucks', asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.availableOnly === 'true') {
    filter.status = 'available';
    filter.assignedOrderId = null;
  }
  const trucks = await Truck.find(filter).sort({ truckId: 1 });
  res.json({ trucks });
}));

module.exports = router;
