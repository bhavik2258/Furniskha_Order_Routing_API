const { getDepotCoordinates, haversineKm } = require('./geo');

const value = (record, camelName, legacyName) => (
  record[camelName] === undefined ? record[legacyName] : record[camelName]
);

function coordinate(order, prefix) {
  return {
    lat: value(order, `${prefix}Lat`, `${prefix}_lat`),
    lon: value(order, `${prefix}Lon`, `${prefix}_lon`),
  };
}

function tripEstimate(order, depot) {
  const depotPoint = getDepotCoordinates(depot);
  if (!depotPoint) throw new RangeError(`Unknown depot: ${depot}`);

  const depotToPickupKm = haversineKm(depotPoint, coordinate(order, 'pickup'));
  const pickupToDropKm = haversineKm(coordinate(order, 'pickup'), coordinate(order, 'drop'));
  const distanceKm = depotToPickupKm + pickupToDropKm;
  return {
    distanceKm,
    hours: distanceKm / 40 + 0.5,
  };
}

function truckAvailable(truck) {
  if (truck.status === 'available') return null;
  return {
    rule: 'truckAvailable',
    message: `Truck ${value(truck, 'truckId', 'truck_id')} has status "${truck.status}", not "available".`,
  };
}

function driverOnDuty(driver) {
  if (value(driver, 'onDuty', 'on_duty') === true) return null;
  return {
    rule: 'driverOnDuty',
    message: `Driver ${value(driver, 'driverId', 'driver_id')} is not on duty.`,
  };
}

function notAlreadyAssigned(driver, truck) {
  const driverAssignment = driver.assignedOrderId;
  const truckAssignment = truck.assignedOrderId;
  if (driverAssignment === null && truckAssignment === null) return null;

  const assigned = [];
  if (driverAssignment !== null) {
    assigned.push(`driver ${value(driver, 'driverId', 'driver_id')} (order ${driverAssignment ?? 'unknown'})`);
  }
  if (truckAssignment !== null) {
    assigned.push(`truck ${value(truck, 'truckId', 'truck_id')} (order ${truckAssignment ?? 'unknown'})`);
  }
  return {
    rule: 'notAlreadyAssigned',
    message: `Already assigned: ${assigned.join(', ')}.`,
  };
}

function capacity(order, truck) {
  const failures = [];
  const weightKg = value(order, 'weightKg', 'weight_kg');
  const volumeM3 = value(order, 'volumeM3', 'volume_m3');
  if (!(truck.capacityKg >= weightKg)) {
    failures.push(`capacityKg ${truck.capacityKg} kg is below weightKg ${weightKg} kg`);
  }
  if (!(truck.capacityM3 >= volumeM3)) {
    failures.push(`capacityM3 ${truck.capacityM3} m3 is below volumeM3 ${volumeM3} m3`);
  }
  if (failures.length === 0) return null;
  return { rule: 'capacity', message: failures.join('; ') + '.' };
}

function tempControl(order, truck) {
  if (value(order, 'tempControlled', 'temp_controlled') !== true || truck.refrigerated === true) return null;
  return {
    rule: 'tempControl',
    message: `Order requires temperature control, but truck ${value(truck, 'truckId', 'truck_id')} is not refrigerated.`,
  };
}

function hazmat(order, driver, truck) {
  if (value(order, 'hazmat', 'hazmat') !== true) return null;
  const failures = [];
  if (truck.hazmatApproved !== true) {
    failures.push(`truck ${value(truck, 'truckId', 'truck_id')} is not hazmat-approved`);
  }
  if (value(driver, 'hazmatCertified', 'hazmat_certified') !== true) {
    failures.push(`driver ${value(driver, 'driverId', 'driver_id')} is not hazmat-certified`);
  }
  if (failures.length === 0) return null;
  return { rule: 'hazmat', message: `${failures.join('; ')}.` };
}

function hmvLicence(driver, truck) {
  const gvwKg = value(truck, 'gvwKg', 'gvw_kg');
  const licenceClass = value(driver, 'licenceClass', 'licence_class');
  if (gvwKg !== null && gvwKg !== undefined && gvwKg <= 7500) return null;
  if (licenceClass === 'HMV') return null;
  return {
    rule: 'hmvLicence',
    message: `Truck GVW is ${gvwKg ?? 'unknown'} kg, so driver ${value(driver, 'driverId', 'driver_id')} needs an HMV licence (has ${licenceClass}).`,
  };
}

function sameDepot(driver, truck) {
  if (driver.depot && driver.depot === truck.depot) return null;
  return {
    rule: 'sameDepot',
    message: `Driver depot ${driver.depot} does not match truck depot ${truck.depot}.`,
  };
}

function hoursLimit(order, driver, truck) {
  if (!getDepotCoordinates(truck.depot)) {
    return {
      rule: 'hoursLimit',
      message: `Truck depot ${truck.depot} is unknown; trip hours cannot be estimated.`,
    };
  }
  const estimate = tripEstimate(order, truck.depot);
  const hoursDrivenToday = value(driver, 'hoursDrivenToday', 'hours_driven_today');
  if (!Number.isFinite(hoursDrivenToday)) {
    return {
      rule: 'hoursLimit',
      message: `Driver hoursDrivenToday is unknown; the 9 hour limit cannot be verified.`,
    };
  }
  const totalHours = hoursDrivenToday + estimate.hours;
  if (totalHours <= 9 + 1e-9) return null;
  return {
    rule: 'hoursLimit',
    message: `Driver has driven ${hoursDrivenToday} hours; estimated trip is ${estimate.hours.toFixed(6)} hours, totaling ${totalHours.toFixed(6)} hours (limit 9).`,
  };
}

function pickupRadius(order, truck) {
  const depot = getDepotCoordinates(truck.depot);
  if (!depot) {
    return {
      rule: 'pickupRadius',
      message: `Truck depot ${truck.depot} is unknown; pickup distance cannot be checked against the 100 km radius.`,
    };
  }
  const distanceKm = haversineKm(depot, coordinate(order, 'pickup'));
  if (distanceKm <= 100 + 1e-9) return null;
  return {
    rule: 'pickupRadius',
    message: `Pickup is ${distanceKm.toFixed(6)} km from depot ${truck.depot}; maximum is 100 km.`,
  };
}

function evaluatePair(order, driver, truck) {
  return [
    truckAvailable(truck),
    driverOnDuty(driver),
    notAlreadyAssigned(driver, truck),
    capacity(order, truck),
    tempControl(order, truck),
    hazmat(order, driver, truck),
    hmvLicence(driver, truck),
    sameDepot(driver, truck),
    hoursLimit(order, driver, truck),
    pickupRadius(order, truck),
  ].filter(Boolean);
}

module.exports = {
  truckAvailable,
  driverOnDuty,
  notAlreadyAssigned,
  capacity,
  tempControl,
  hazmat,
  hmvLicence,
  sameDepot,
  hoursLimit,
  pickupRadius,
  evaluatePair,
  tripEstimate,
};
