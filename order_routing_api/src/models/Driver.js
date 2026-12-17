const mongoose = require('mongoose');

const driverSchema = new mongoose.Schema({
  driverId: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  licenceClass: { type: String, enum: ['LMV', 'HMV'], required: true },
  hazmatCertified: { type: Boolean, required: true },
  depot: { type: String, enum: ['DEL', 'BOM', 'BLR', 'HYD'], required: true },
  hoursDrivenToday: { type: Number, required: true, min: 0, max: 9 },
  onDuty: { type: Boolean, required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  assignedOrderId: { type: String, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Driver', driverSchema);
