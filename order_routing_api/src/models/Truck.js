const mongoose = require('mongoose');

const truckSchema = new mongoose.Schema({
  truckId: { type: String, required: true, unique: true },
  type: { type: String, required: true },
  capacityKg: { type: Number, required: true, min: 0 },
  capacityM3: { type: Number, required: true, min: 0 },
  gvwKg: { type: Number, default: null, min: 0 },
  refrigerated: { type: Boolean, required: true },
  hazmatApproved: { type: Boolean, required: true },
  depot: { type: String, enum: ['DEL', 'BOM', 'BLR', 'HYD'], required: true },
  status: { type: String, enum: ['available', 'maintenance'], required: true },
  assignedOrderId: { type: String, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Truck', truckSchema);
