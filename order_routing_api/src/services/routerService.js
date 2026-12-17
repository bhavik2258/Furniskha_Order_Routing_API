const { createHash } = require('crypto');
const Driver = require('../models/Driver');
const Truck = require('../models/Truck');
const Assignment = require('../models/Assignment');
const mutex = require('../utils/mutex');
const { evaluatePair, tripEstimate } = require('./rules');
const { scorePair, buildReason, comparePairs } = require('./scoring');
const { ValidationError, NotFoundError, ConflictError } = require('../errors');

class BatchValidationError extends ValidationError {
  constructor(duplicateIds) {
    const message = `Batch contains duplicate order IDs: ${duplicateIds.join(', ')}.`;
    super([{ field: 'orders', message }]);
    this.name = 'BatchValidationError';
    this.duplicateIds = duplicateIds;
  }
}

function normalizeValue(value) {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, normalizeValue(value[key])]),
    );
  }
  return value;
}

function normalizeOrder(order) {
  return normalizeValue(order);
}

function getOrderId(order) {
  const orderId = order.orderId ?? order.order_id;
  if (typeof orderId !== 'string' || orderId.trim() === '') {
    throw new TypeError('orderId is required');
  }
  return orderId.trim();
}

function payloadHash(order) {
  return createHash('sha256')
    .update(JSON.stringify(normalizeOrder(order)))
    .digest('hex');
}

function buildBlockingRules(evaluations) {
  if (evaluations.length === 0) {
    return [{
      rule: 'noAvailableResources',
      pairsBlocked: 0,
      example: 'No free on-duty drivers and available trucks were found.',
      eliminatedAll: true,
    }];
  }

  const counts = new Map();
  for (const { violations } of evaluations) {
    for (const violation of violations) {
      const current = counts.get(violation.rule) || { pairsBlocked: 0, examples: [] };
      current.pairsBlocked += 1;
      const exampleKey = violation.message.replace(
        /\b(Driver|Truck|driver|truck) [A-Z0-9]+\b/g,
        '$1 <id>',
      );
      if (!current.examples.some(({ key }) => key === exampleKey) && current.examples.length < 4) {
        current.examples.push({ key: exampleKey, message: violation.message });
      }
      counts.set(violation.rule, current);
    }
  }

  return [...counts.entries()].map(([rule, details]) => {
    const blockingRule = {
      rule,
      pairsBlocked: details.pairsBlocked,
      example: details.examples[0].message,
      eliminatedAll: details.pairsBlocked === evaluations.length,
    };
    if (details.examples.length > 1) {
      blockingRule.examples = details.examples.map(({ message }) => message);
    }
    return blockingRule;
  });
}

async function releaseDriver(driverId, orderId) {
  await Driver.updateOne(
    { driverId, assignedOrderId: orderId },
    { $set: { assignedOrderId: null } },
  );
}

async function releasePair(orderId, driverId, truckId) {
  await Promise.all([
    releaseDriver(driverId, orderId),
    Truck.updateOne(
      { truckId, assignedOrderId: orderId },
      { $set: { assignedOrderId: null } },
    ),
  ]);
}

async function routeOrder(order) {
  return mutex.runExclusive(async () => {
    const normalizedOrder = normalizeOrder(order);
    const orderId = getOrderId(normalizedOrder);
    const hash = payloadHash(normalizedOrder);
    const activeAssignment = await Assignment.findOne({ orderId, status: 'active' });
    if (activeAssignment) {
      if (activeAssignment.payloadHash !== hash) {
        throw new ConflictError(`Order ${orderId} is already active with a different payload.`);
      }
      return { status: 'routed', assignment: activeAssignment, idempotentReplay: true };
    }

    const latestAssignment = await Assignment.findOne({ orderId }).sort({ createdAt: -1 });
    if (latestAssignment?.status === 'completed') {
      throw new ConflictError(`Order ${orderId} has already been completed.`);
    }

    const [drivers, trucks] = await Promise.all([
      Driver.find({}),
      Truck.find({}),
    ]);

    const evaluations = [];
    for (const driver of drivers) {
      for (const truck of trucks) {
        const violations = evaluatePair(normalizedOrder, driver, truck);
        const trip = violations.length === 0 ? tripEstimate(normalizedOrder, truck.depot) : null;
        evaluations.push({ driver, truck, violations, trip });
      }
    }

    const validPairs = evaluations
      .filter(({ violations }) => violations.length === 0)
      .map(({ driver, truck, trip }) => ({
        driver,
        truck,
        trip,
        scoring: scorePair(normalizedOrder, driver, truck, trip),
      }));

    if (validPairs.length === 0) {
      return {
        status: 'unroutable',
        blockingRules: buildBlockingRules(evaluations),
      };
    }

    validPairs.sort((left, right) => comparePairs(normalizedOrder, left, right));
    for (const pair of validPairs) {
      const claimedDriver = await Driver.findOneAndUpdate(
        { _id: pair.driver._id, assignedOrderId: null },
        { $set: { assignedOrderId: orderId } },
        { new: true },
      );
      if (!claimedDriver) continue;

      const claimedTruck = await Truck.findOneAndUpdate(
        { _id: pair.truck._id, assignedOrderId: null },
        { $set: { assignedOrderId: orderId } },
        { new: true },
      );
      if (!claimedTruck) {
        await releaseDriver(claimedDriver.driverId, orderId);
        continue;
      }

      try {
        const assignment = await Assignment.create({
          orderId,
          orderPayload: normalizedOrder,
          payloadHash: hash,
          driverId: claimedDriver.driverId,
          truckId: claimedTruck.truckId,
          estimatedHours: pair.trip.hours,
          distanceKm: pair.trip.distanceKm,
          score: pair.scoring.score,
          reason: buildReason(pair.scoring.breakdown, normalizedOrder, claimedDriver, claimedTruck),
          status: 'active',
        });
        return { status: 'routed', assignment, idempotentReplay: false };
      } catch (error) {
        await releasePair(orderId, claimedDriver.driverId, claimedTruck.truckId);
        if (error && error.code === 11000) {
          const concurrentAssignment = await Assignment.findOne({ orderId, status: 'active' });
          if (concurrentAssignment) {
            if (concurrentAssignment.payloadHash !== hash) {
              throw new ConflictError(`Order ${orderId} is already active with a different payload.`);
            }
            return { status: 'routed', assignment: concurrentAssignment, idempotentReplay: true };
          }
        }
        throw error;
      }
    }

    return {
      status: 'unroutable',
      blockingRules: [{
        rule: 'resourcesReserved',
        pairsBlocked: validPairs.length,
        example: 'A resource was reserved by another request before it could be claimed.',
        eliminatedAll: true,
      }],
    };
  });
}

async function routeBatch(orders) {
  if (!Array.isArray(orders)) throw new TypeError('orders must be an array');

  const normalizedOrders = orders.map((order, index) => {
    const normalized = normalizeOrder(order);
    return { order: normalized, index, orderId: getOrderId(normalized) };
  });
  const idCounts = new Map();
  for (const item of normalizedOrders) {
    idCounts.set(item.orderId, (idCounts.get(item.orderId) || 0) + 1);
  }
  const duplicateIds = [...idCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([orderId]) => orderId);
  if (duplicateIds.length) throw new BatchValidationError(duplicateIds);

  const [drivers, trucks] = await Promise.all([
    Driver.find({}),
    Truck.find({}),
  ]);
  for (const item of normalizedOrders) {
    item.validPairCount = 0;
    for (const driver of drivers) {
      for (const truck of trucks) {
        if (evaluatePair(item.order, driver, truck).length === 0) item.validPairCount += 1;
      }
    }
  }

  // Priority and fewest options go first so scarce resources reach the orders most likely to go unrouted.
  normalizedOrders.sort((left, right) => {
    const leftPriority = left.order.priority === 'express' ? 0 : 1;
    const rightPriority = right.order.priority === 'express' ? 0 : 1;
    if (leftPriority !== rightPriority) return leftPriority - rightPriority;
    if (left.validPairCount !== right.validPairCount) return left.validPairCount - right.validPairCount;

    const leftWeight = left.order.weightKg ?? left.order.weight_kg;
    const rightWeight = right.order.weightKg ?? right.order.weight_kg;
    if (leftWeight !== rightWeight) return rightWeight - leftWeight;
    return left.orderId < right.orderId ? -1 : left.orderId > right.orderId ? 1 : 0;
  });

  const results = new Array(orders.length);
  for (const item of normalizedOrders) {
    const result = await routeOrder(item.order);
    results[item.index] = result.status === 'routed'
      ? {
        orderId: item.orderId,
        status: 'routed',
        assignment: result.assignment,
        idempotentReplay: result.idempotentReplay,
      }
      : {
        orderId: item.orderId,
        status: 'unroutable',
        blockingRules: result.blockingRules,
      };
  }

  const routed = results.filter((result) => result.status === 'routed').length;
  return {
    results,
    summary: {
      total: results.length,
      routed,
      unroutable: results.length - routed,
    },
  };
}

async function latestAssignment(orderId) {
  return Assignment.findOne({ orderId }).sort({ createdAt: -1 });
}

async function cancelAssignment(orderId) {
  return mutex.runExclusive(async () => {
    const assignment = await Assignment.findOne({ orderId, status: 'active' });
    if (!assignment) {
      const latest = await latestAssignment(orderId);
      if (!latest) throw new NotFoundError(`Assignment for order ${orderId} was not found.`);
      if (latest.status === 'completed') {
        throw new ConflictError(`Completed assignment for order ${orderId} cannot be cancelled.`);
      }
      return latest;
    }

    await Assignment.updateOne(
      { _id: assignment._id, status: 'active' },
      { $set: { status: 'cancelled' } },
    );
    await releasePair(orderId, assignment.driverId, assignment.truckId);
    return Assignment.findById(assignment._id);
  });
}

async function completeAssignment(orderId) {
  return mutex.runExclusive(async () => {
    const assignment = await Assignment.findOne({ orderId, status: 'active' });
    if (!assignment) {
      const latest = await latestAssignment(orderId);
      if (!latest) throw new NotFoundError(`Assignment for order ${orderId} was not found.`);
      if (latest.status === 'cancelled') {
        throw new ConflictError(`Cancelled assignment for order ${orderId} cannot be completed.`);
      }
      return latest;
    }

    await Assignment.updateOne(
      { _id: assignment._id, status: 'active' },
      { $set: { status: 'completed' } },
    );
    await Promise.all([
      Driver.updateOne(
        { driverId: assignment.driverId, assignedOrderId: orderId },
        {
          $inc: { hoursDrivenToday: assignment.estimatedHours },
          $set: { assignedOrderId: null },
        },
      ),
      Truck.updateOne(
        { truckId: assignment.truckId, assignedOrderId: orderId },
        { $set: { assignedOrderId: null } },
      ),
    ]);
    return Assignment.findById(assignment._id);
  });
}

module.exports = {
  routeOrder,
  routeBatch,
  cancelAssignment,
  completeAssignment,
  ConflictError,
  NotFoundError,
  BatchValidationError,
  normalizeOrder,
  payloadHash,
};
