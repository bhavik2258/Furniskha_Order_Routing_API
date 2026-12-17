// Penalizes unused payload capacity so smaller valid trucks rank higher.
const TRUCK_WASTE_WEIGHT = 40;
// Discourages assigning hazmat-certified drivers to ordinary orders.
const HAZMAT_WASTE_PENALTY = 25;
// Keeps refrigerated trucks available for temperature-controlled freight.
const REEFER_WASTE_PENALTY = 20;
// Reserves heavy-vehicle drivers for trucks that require their licence.
const HMV_WASTE_PENALTY = 15;
// Scales route distance into the same range as other score components.
const DISTANCE_WEIGHT = 5;
// Normalizes the distance component to units of one hundred kilometres.
const DISTANCE_REFERENCE_KM = 100;
// Gives higher-rated drivers preference on express orders.
const EXPRESS_RATING_WEIGHT = 4;
// Reduces standard-driver ratings so stronger drivers remain available for express work.
const STANDARD_RATING_WEIGHT = 2;

function field(record, currentName, legacyName = currentName) {
  return record[currentName] === undefined ? record[legacyName] : record[currentName];
}

function requiredNumber(value, name) {
  if (!Number.isFinite(value)) throw new TypeError(`${name} must be a finite number`);
  return value;
}

function scorePair(order, driver, truck, trip) {
  const weightKg = requiredNumber(field(order, 'weightKg', 'weight_kg'), 'order weightKg');
  const volumeM3 = requiredNumber(field(order, 'volumeM3', 'volume_m3'), 'order volumeM3');
  const capacityKg = requiredNumber(field(truck, 'capacityKg', 'capacity_kg'), 'truck capacityKg');
  const capacityM3 = requiredNumber(field(truck, 'capacityM3', 'capacity_m3'), 'truck capacityM3');
  const distanceKm = requiredNumber(trip.distanceKm ?? trip.totalKm, 'trip distanceKm');
  const rating = requiredNumber(driver.rating, 'driver rating');
  if (capacityKg <= 0 || capacityM3 <= 0 || distanceKm < 0) {
    throw new RangeError('Truck capacities must be positive and trip distance cannot be negative');
  }

  const utilization = Math.max(weightKg / capacityKg, volumeM3 / capacityM3);
  const hazmat = field(order, 'hazmat', 'hazmat') === true;
  const tempControlled = field(order, 'tempControlled', 'temp_controlled') === true;
  const hazmatWaste = field(driver, 'hazmatCertified', 'hazmat_certified') === true && !hazmat
    ? HAZMAT_WASTE_PENALTY
    : 0;
  const reeferWaste = truck.refrigerated === true && !tempControlled
    ? REEFER_WASTE_PENALTY
    : 0;
  const gvwKg = field(truck, 'gvwKg', 'gvw_kg');
  const hmvWaste = field(driver, 'licenceClass', 'licence_class') === 'HMV'
    && gvwKg !== null
    && gvwKg !== undefined
    && gvwKg <= 7500
    ? HMV_WASTE_PENALTY
    : 0;
  const priority = field(order, 'priority', 'priority');
  const ratingScore = priority === 'express'
    ? -(rating * EXPRESS_RATING_WEIGHT)
    : rating * STANDARD_RATING_WEIGHT;
  const breakdown = {
    truckUtilization: utilization,
    truckWaste: (1 - utilization) * TRUCK_WASTE_WEIGHT,
    hazmatWaste,
    reeferWaste,
    hmvWaste,
    distance: distanceKm / DISTANCE_REFERENCE_KM * DISTANCE_WEIGHT,
    rating: ratingScore,
  };
  const score = breakdown.truckWaste
    + breakdown.hazmatWaste
    + breakdown.reeferWaste
    + breakdown.hmvWaste
    + breakdown.distance
    + breakdown.rating;

  return { score, breakdown };
}

function buildReason(breakdown, order, driver, truck) {
  const reasons = [
    `Smallest valid truck (${Math.round(breakdown.truckUtilization * 100)}% utilised)`,
  ];

  const hazmatOrder = field(order, 'hazmat', 'hazmat') === true;
  const hazmatCertified = field(driver, 'hazmatCertified', 'hazmat_certified') === true;
  if (!hazmatOrder && !hazmatCertified) {
    reasons.push('non-hazmat driver kept free');
  } else if (hazmatOrder) {
    reasons.push('hazmat-certified driver assigned');
  } else if (breakdown.hazmatWaste > 0) {
    reasons.push('hazmat-certified driver used for non-hazmat cargo');
  }

  const tempControlled = field(order, 'tempControlled', 'temp_controlled') === true;
  if (tempControlled) {
    reasons.push('refrigerated truck assigned');
  } else if (truck.refrigerated !== true) {
    reasons.push('refrigerated truck kept available');
  } else if (breakdown.reeferWaste > 0) {
    reasons.push('refrigerated truck used for non-temperature-controlled cargo');
  }

  const gvwKg = field(truck, 'gvwKg', 'gvw_kg');
  if (breakdown.hmvWaste > 0) {
    reasons.push('HMV driver used for a light truck');
  } else if (
    field(driver, 'licenceClass', 'licence_class') !== 'HMV'
    && gvwKg !== null
    && gvwKg !== undefined
    && gvwKg <= 7500
  ) {
    reasons.push('HMV driver kept for heavy trucks');
  }

  if (field(order, 'priority', 'priority') === 'express') {
    reasons.push(`rating ${driver.rating} for express order`);
  } else {
    reasons.push(`rating ${driver.rating}, preserving top-rated drivers for express`);
  }

  const distanceKm = breakdown.distance / DISTANCE_WEIGHT * DISTANCE_REFERENCE_KM;
  reasons.push(`${distanceKm.toFixed(1)} km trip`);
  return `${reasons.join(', ')}.`;
}

function comparePairs(order, left, right) {
  const leftScore = scorePair(order, left.driver, left.truck, left.trip || left.estimate).score;
  const rightScore = scorePair(order, right.driver, right.truck, right.trip || right.estimate).score;
  if (leftScore !== rightScore) return leftScore - rightScore;

  const leftDriverId = String(field(left.driver, 'driverId', 'driver_id'));
  const rightDriverId = String(field(right.driver, 'driverId', 'driver_id'));
  const driverOrder = leftDriverId < rightDriverId ? -1 : leftDriverId > rightDriverId ? 1 : 0;
  if (driverOrder !== 0) return driverOrder;
  const leftTruckId = String(field(left.truck, 'truckId', 'truck_id'));
  const rightTruckId = String(field(right.truck, 'truckId', 'truck_id'));
  return leftTruckId < rightTruckId ? -1 : leftTruckId > rightTruckId ? 1 : 0;
}

module.exports = {
  scorePair,
  buildReason,
  comparePairs,
};
