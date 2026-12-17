const {
  DEPOT_COORDINATES,
  haversineKm,
} = require('./services/geo');
const {
  evaluatePair,
  tripEstimate,
} = require('./services/rules');
const {
  scorePair: scoreCandidate,
  comparePairs,
} = require('./services/scoring');

const LEGACY_RULE_NAMES = {
  truckAvailable: 'truck_not_available',
  driverOnDuty: 'driver_not_on_duty',
  notAlreadyAssigned: 'already_assigned',
  capacity: 'insufficient_capacity',
  tempControl: 'refrigeration_required',
  hazmat: 'hazmat_requirements',
  hmvLicence: 'hmv_license_required',
  sameDepot: 'depot_mismatch',
  hoursLimit: 'driving_hours_exceeded',
  pickupRadius: 'pickup_too_far',
};

function getField(record, camelName, legacyName) {
  return record[camelName] === undefined ? record[legacyName] : record[camelName];
}

function estimateTrip(driver, truck, order) {
  const depot = DEPOT_COORDINATES[truck.depot];
  const pickup = {
    lat: getField(order, 'pickupLat', 'pickup_lat'),
    lon: getField(order, 'pickupLon', 'pickup_lon'),
  };
  const drop = {
    lat: getField(order, 'dropLat', 'drop_lat'),
    lon: getField(order, 'dropLon', 'drop_lon'),
  };
  const depotToPickup = haversineKm(depot, pickup);
  const pickupToDrop = haversineKm(pickup, drop);
  const estimate = tripEstimate(order, truck.depot);
  return {
    depotToPickup,
    pickupToDrop,
    totalKm: estimate.distanceKm,
    hours: estimate.hours,
  };
}

function blockedRules(driver, truck, order) {
  return evaluatePair(order, driver, truck).map((violation) => LEGACY_RULE_NAMES[violation.rule]);
}

function findValidPairs(drivers, trucks, order) {
  const pairs = [];
  for (const driver of drivers) {
    for (const truck of trucks) {
      if (blockedRules(driver, truck, order).length === 0) {
        pairs.push({ driver, truck, estimate: estimateTrip(driver, truck, order) });
      }
    }
  }
  return pairs;
}

function scorePair(pair, order) {
  return scoreCandidate(order, pair.driver, pair.truck, pair.estimate).score;
}

function choosePair(drivers, trucks, order) {
  const valid = findValidPairs(drivers, trucks, order);
  if (valid.length === 0) {
    const blockers = new Set();
    for (const driver of drivers) {
      for (const truck of trucks) {
        for (const rule of blockedRules(driver, truck, order)) blockers.add(rule);
      }
    }
    return { pair: null, blockers: [...blockers] };
  }
  valid.sort((a, b) => comparePairs(order, a, b));
  return { pair: valid[0], blockers: [] };
}

module.exports = {
  DEPOT_COORDINATES,
  haversineKm,
  estimateTrip,
  blockedRules,
  findValidPairs,
  choosePair,
  scorePair,
};
