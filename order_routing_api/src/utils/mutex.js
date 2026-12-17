function createMutex() {
  let queue = Promise.resolve();

  return {
    runExclusive(work) {
      const result = queue.then(work, work);
      queue = result.then(() => undefined, () => undefined);
      return result;
    },
  };
}

module.exports = createMutex();
module.exports.createMutex = createMutex;
