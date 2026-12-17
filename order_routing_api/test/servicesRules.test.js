const {
  DEPOT_COORDINATES,
  haversineKm,
} = require('../src/services/geo');
const {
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
} = require('../src/services/rules');

function makeDriver(overrides = {}) {
  return {
    driverId: 'D001',
    licenceClass: 'HMV',
    hazmatCertified: true,
    depot: 'DEL',
    hoursDrivenToday: 0,
    onDuty: true,
    assignedOrderId: null,
    ...overrides,
  };
}

function makeTruck(overrides = {}) {
  return {
    truckId: 'T001',
    capacityKg: 1000,
    capacityM3: 10,
    gvwKg: 5000,
    refrigerated: true,
    hazmatApproved: true,
    depot: 'DEL',
    status: 'available',
    assignedOrderId: null,
    ...overrides,
  };
}

function makeOrder(overrides = {}) {
  return {
    orderId: 'O001',
    weightKg: 500,
    volumeM3: 5,
    tempControlled: false,
    hazmat: false,
    pickupLat: DEPOT_COORDINATES.DEL.lat,
    pickupLon: DEPOT_COORDINATES.DEL.lon,
    dropLat: DEPOT_COORDINATES.DEL.lat,
    dropLon: DEPOT_COORDINATES.DEL.lon,
    ...overrides,
  };
}

function pointAtDistanceFromDepot(distanceKm) {
  const depot = DEPOT_COORDINATES.DEL;
  return {
    lat: depot.lat + (distanceKm / 6371) * (180 / Math.PI),
    lon: depot.lon,
  };
}

describe('pure routing rules', () => {
  test('truckAvailable passes for available and fails otherwise', () => {
    expect(truckAvailable(makeTruck())).toBeNull();
    expect(truckAvailable(makeTruck({ status: 'maintenance' }))).toMatchObject({
      rule: 'truckAvailable',
      message: expect.stringContaining('maintenance'),
    });
  });

  test('driverOnDuty passes for on-duty and fails otherwise', () => {
    expect(driverOnDuty(makeDriver())).toBeNull();
    expect(driverOnDuty(makeDriver({ onDuty: false }))).toMatchObject({
      rule: 'driverOnDuty',
      message: expect.stringContaining('D001'),
    });
  });

  test('notAlreadyAssigned passes only when both resources have null assignments', () => {
    expect(notAlreadyAssigned(makeDriver(), makeTruck())).toBeNull();
    expect(notAlreadyAssigned(
      makeDriver({ assignedOrderId: 'O9' }),
      makeTruck(),
    )).toMatchObject({
      rule: 'notAlreadyAssigned',
      message: expect.stringContaining('O9'),
    });
  });

  test('capacity passes at exact limits and reports each failed capacity', () => {
    expect(capacity(
      makeOrder({ weightKg: 1000, volumeM3: 10 }),
      makeTruck(),
    )).toBeNull();
    const failure = capacity(
      makeOrder({ weightKg: 1001, volumeM3: 11 }),
      makeTruck(),
    );
    expect(failure).toMatchObject({
      rule: 'capacity',
      message: expect.stringContaining('capacityKg 1000 kg is below weightKg 1001 kg'),
    });
    expect(failure.message).toContain('capacityM3 10 m3 is below volumeM3 11 m3');
  });

  test('tempControl passes when not needed or refrigerated and fails otherwise', () => {
    expect(tempControl(makeOrder(), makeTruck({ refrigerated: false }))).toBeNull();
    expect(tempControl(
      makeOrder({ tempControlled: true }),
      makeTruck({ refrigerated: true }),
    )).toBeNull();
    expect(tempControl(
      makeOrder({ tempControlled: true }),
      makeTruck({ refrigerated: false }),
    )).toMatchObject({ rule: 'tempControl' });
  });

  test('hazmat passes only with both approvals and reports missing approvals', () => {
    expect(hazmat(
      makeOrder({ hazmat: true }),
      makeDriver({ hazmatCertified: true }),
      makeTruck({ hazmatApproved: true }),
    )).toBeNull();
    expect(hazmat(
      makeOrder({ hazmat: true }),
      makeDriver({ hazmatCertified: false }),
      makeTruck({ hazmatApproved: false }),
    )).toMatchObject({
      rule: 'hazmat',
      message: expect.stringContaining('not hazmat-approved'),
    });
    const failure = hazmat(
      makeOrder({ hazmat: true }),
      makeDriver({ hazmatCertified: false }),
      makeTruck({ hazmatApproved: false }),
    );
    expect(failure.message).toContain('not hazmat-certified');
  });

  test('hmvLicence allows exactly 7500 GVW and requires HMV above it', () => {
    expect(hmvLicence(makeDriver({ licenceClass: 'LMV' }), makeTruck({ gvwKg: 7500 }))).toBeNull();
    expect(hmvLicence(makeDriver({ licenceClass: 'LMV' }), makeTruck({ gvwKg: 7500.01 }))).toMatchObject({
      rule: 'hmvLicence',
      message: expect.stringContaining('7500.01 kg'),
    });
    expect(hmvLicence(makeDriver({ licenceClass: 'HMV' }), makeTruck({ gvwKg: 8000 }))).toBeNull();
  });

  test('sameDepot passes for matching depots and fails otherwise', () => {
    expect(sameDepot(makeDriver(), makeTruck())).toBeNull();
    expect(sameDepot(makeDriver(), makeTruck({ depot: 'BOM' }))).toMatchObject({
      rule: 'sameDepot',
      message: expect.stringContaining('DEL'),
    });
  });

  test('hoursLimit accepts exactly 9.0 hours with tolerance and rejects excess', () => {
    const destination = pointAtDistanceFromDepot(340);
    const order = makeOrder({
      dropLat: destination.lat,
      dropLon: destination.lon,
    });
    const estimate = tripEstimate(order, 'DEL');
    expect(estimate.hours).toBeCloseTo(9, 8);
    expect(hoursLimit(order, makeDriver(), makeTruck())).toBeNull();
    expect(hoursLimit(order, makeDriver({ hoursDrivenToday: 0.000000002 }), makeTruck())).toMatchObject({
      rule: 'hoursLimit',
      message: expect.stringContaining('limit 9'),
    });
  });

  test('pickupRadius accepts exactly 100 km and rejects a farther pickup', () => {
    const pickupAt100Km = pointAtDistanceFromDepot(100);
    const orderAt100Km = makeOrder({
      pickupLat: pickupAt100Km.lat,
      pickupLon: pickupAt100Km.lon,
    });
    expect(haversineKm(DEPOT_COORDINATES.DEL, pickupAt100Km)).toBeCloseTo(100, 8);
    expect(pickupRadius(orderAt100Km, makeTruck())).toBeNull();

    const pickupAt100Point001Km = pointAtDistanceFromDepot(100.001);
    expect(pickupRadius(makeOrder({
      pickupLat: pickupAt100Point001Km.lat,
      pickupLon: pickupAt100Point001Km.lon,
    }), makeTruck())).toMatchObject({ rule: 'pickupRadius' });
  });

  test('tripEstimate returns total distance and includes handling time', () => {
    const estimate = tripEstimate(makeOrder(), 'DEL');

    expect(estimate).toEqual({ distanceKm: 0, hours: 0.5 });
  });

  test('evaluatePair returns no violations for a valid pair and all failing rules otherwise', () => {
    expect(evaluatePair(makeOrder(), makeDriver(), makeTruck())).toEqual([]);

    const violations = evaluatePair(
      makeOrder({ weightKg: 1100, tempControlled: true, hazmat: true }),
      makeDriver({ onDuty: false, hazmatCertified: false, licenceClass: 'LMV', depot: 'BOM' }),
      makeTruck({
        status: 'maintenance',
        capacityKg: 1000,
        refrigerated: false,
        hazmatApproved: false,
        gvwKg: 8000,
        depot: 'DEL',
      }),
    );
    expect(violations.map(({ rule }) => rule)).toEqual(expect.arrayContaining([
      'truckAvailable',
      'driverOnDuty',
      'capacity',
      'tempControl',
      'hazmat',
      'hmvLicence',
      'sameDepot',
    ]));
  });
});
