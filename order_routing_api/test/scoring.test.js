const {
  scorePair,
  buildReason,
  comparePairs,
} = require('../src/services/scoring');

function makeOrder(overrides = {}) {
  return {
    weightKg: 500,
    volumeM3: 5,
    hazmat: false,
    tempControlled: false,
    priority: 'standard',
    ...overrides,
  };
}

function makeDriver(overrides = {}) {
  return {
    driverId: 'D001',
    hazmatCertified: false,
    licenceClass: 'LMV',
    rating: 4,
    ...overrides,
  };
}

function makeTruck(overrides = {}) {
  return {
    truckId: 'T001',
    capacityKg: 1000,
    capacityM3: 10,
    gvwKg: 5000,
    refrigerated: false,
    ...overrides,
  };
}

function candidate(driver, truck, distanceKm = 20) {
  return { driver, truck, estimate: { distanceKm } };
}

function winner(order, pairs) {
  return [...pairs].sort((a, b) => comparePairs(order, a, b))[0];
}

describe('routing score preferences', () => {
  test('prefers the better-utilized smaller truck', () => {
    const order = makeOrder();
    const driver = makeDriver();
    const pair = winner(order, [
      candidate(driver, makeTruck({ truckId: 'T002', capacityKg: 2000, capacityM3: 20 })),
      candidate(driver, makeTruck({ truckId: 'T001' })),
    ]);

    expect(pair.truck.truckId).toBe('T001');
  });

  test('keeps hazmat-certified drivers free for non-hazmat orders', () => {
    const order = makeOrder();
    const truck = makeTruck();
    const pair = winner(order, [
      candidate(makeDriver({ driverId: 'D001', hazmatCertified: true }), truck),
      candidate(makeDriver({ driverId: 'D002', hazmatCertified: false }), truck),
    ]);

    expect(pair.driver.driverId).toBe('D002');
  });

  test('keeps refrigerated trucks free for orders without temperature control', () => {
    const order = makeOrder();
    const driver = makeDriver();
    const pair = winner(order, [
      candidate(driver, makeTruck({ truckId: 'T001', refrigerated: true })),
      candidate(driver, makeTruck({ truckId: 'T002', refrigerated: false })),
    ]);

    expect(pair.truck.truckId).toBe('T002');
  });

  test('keeps HMV drivers available when the truck does not require HMV', () => {
    const order = makeOrder();
    const truck = makeTruck();
    const pair = winner(order, [
      candidate(makeDriver({ driverId: 'D001', licenceClass: 'HMV' }), truck),
      candidate(makeDriver({ driverId: 'D002', licenceClass: 'LMV' }), truck),
    ]);

    expect(pair.driver.driverId).toBe('D002');
  });

  test('prefers the shorter trip', () => {
    const order = makeOrder();
    const truck = makeTruck();
    const pair = winner(order, [
      candidate(makeDriver({ driverId: 'D001' }), truck, 100),
      candidate(makeDriver({ driverId: 'D002' }), truck, 20),
    ]);

    expect(pair.driver.driverId).toBe('D002');
  });

  test('assigns higher-rated drivers to express and preserves them for standard', () => {
    const truck = makeTruck();
    const lowerRated = makeDriver({ driverId: 'D001', rating: 3.5 });
    const higherRated = makeDriver({ driverId: 'D002', rating: 4.8 });

    expect(winner(makeOrder({ priority: 'express' }), [
      candidate(lowerRated, truck),
      candidate(higherRated, truck),
    ]).driver.driverId).toBe('D002');

    expect(winner(makeOrder({ priority: 'standard' }), [
      candidate(lowerRated, truck),
      candidate(higherRated, truck),
    ]).driver.driverId).toBe('D001');
  });

  test('breaks exact score ties by driverId then truckId', () => {
    const order = makeOrder();
    const sameDriver = makeDriver({ driverId: 'D001' });
    const pair = winner(order, [
      candidate(makeDriver({ driverId: 'D002' }), makeTruck({ truckId: 'T001' })),
      candidate(sameDriver, makeTruck({ truckId: 'T002' })),
      candidate(sameDriver, makeTruck({ truckId: 'T001' })),
    ]);

    expect(pair.driver.driverId).toBe('D001');
    expect(pair.truck.truckId).toBe('T001');
  });

  test('returns a score breakdown and readable selection reason', () => {
    const order = makeOrder({ priority: 'express' });
    const driver = makeDriver({ rating: 4.6 });
    const truck = makeTruck();
    const result = scorePair(order, driver, truck, { distanceKm: 20 });
    const reason = buildReason(result.breakdown, order, driver, truck);

    expect(result.score).toBe(
      result.breakdown.truckWaste
      + result.breakdown.hazmatWaste
      + result.breakdown.reeferWaste
      + result.breakdown.hmvWaste
      + result.breakdown.distance
      + result.breakdown.rating,
    );
    expect(reason).toContain('Smallest valid truck (50% utilised)');
    expect(reason).toContain('non-hazmat driver kept free');
    expect(reason).toContain('rating 4.6 for express order');
  });
});
