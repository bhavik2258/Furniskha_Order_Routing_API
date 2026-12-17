const os = require('os');
const mongoose = require('mongoose');
const Driver = require('../../src/models/Driver');
const Truck = require('../../src/models/Truck');
const Assignment = require('../../src/models/Assignment');

const MONGO_BINARY_VERSION = '8.0.4';

function connectMemoryMongo(mongo, appName) {
  // Jest's VM disables the dynamic import used by the MongoDB driver's runtime metadata.
  return mongoose.connect(mongo.getUri(), {
    appName,
    runtimeAdapters: { os },
  });
}

function makeDriver(overrides = {}) {
  return {
    driverId: 'D001',
    name: 'Fixture Driver',
    licenceClass: 'LMV',
    hazmatCertified: false,
    depot: 'DEL',
    hoursDrivenToday: 1,
    onDuty: true,
    rating: 4.5,
    assignedOrderId: null,
    ...overrides,
  };
}

function makeTruck(overrides = {}) {
  return {
    truckId: 'T001',
    type: 'mini',
    capacityKg: 500,
    capacityM3: 5,
    gvwKg: 3500,
    refrigerated: false,
    hazmatApproved: false,
    depot: 'DEL',
    status: 'available',
    assignedOrderId: null,
    ...overrides,
  };
}

function makeOrder(overrides = {}) {
  return {
    orderId: 'ORDER-1',
    pickupLat: 28.6139,
    pickupLon: 77.2090,
    dropLat: 28.6139,
    dropLon: 77.2090,
    weightKg: 100,
    volumeM3: 1,
    temp_controlled: false,
    hazmat: false,
    priority: 'standard',
    ...overrides,
  };
}

async function seedFleet({
  drivers = [makeDriver()],
  trucks = [makeTruck()],
} = {}) {
  await Promise.all([
    Driver.deleteMany({}),
    Truck.deleteMany({}),
    Assignment.deleteMany({}),
  ]);
  if (drivers.length) await Driver.insertMany(drivers);
  if (trucks.length) await Truck.insertMany(trucks);
}

module.exports = {
  MONGO_BINARY_VERSION,
  connectMemoryMongo,
  makeDriver,
  makeTruck,
  makeOrder,
  seedFleet,
};
