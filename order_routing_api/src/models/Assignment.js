const mongoose = require('mongoose');

const assignmentSchema = new mongoose.Schema({
  orderId: { type: String, required: true },
  orderPayload: { type: mongoose.Schema.Types.Mixed, required: true },
  payloadHash: { type: String, required: true },
  driverId: { type: String, required: true },
  truckId: { type: String, required: true },
  estimatedHours: { type: Number, required: true },
  distanceKm: { type: Number, required: true },
  score: { type: Number, required: true },
  reason: { type: String, required: true },
  status: { type: String, enum: ['active', 'completed', 'cancelled'], default: 'active', required: true },
}, {
  timestamps: true,
  toJSON: {
    virtuals: true,
    transform(document, result) {
      result.driver = result.driverId;
      result.truck = result.truckId;
      result.order_id = result.orderId;
      return result;
    },
  },
});

assignmentSchema.index(
  { orderId: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } },
);

module.exports = mongoose.model('Assignment', assignmentSchema);
