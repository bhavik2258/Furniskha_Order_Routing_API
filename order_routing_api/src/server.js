const mongoose = require('mongoose');
const app = require('./app');
const config = require('./config');
const { seedDatabase } = require('./services/dataLoader');

async function start() {
  await mongoose.connect(config.mongoUri);
  await seedDatabase();
  app.listen(config.port, () => {
    console.log(`Order Routing API listening on port ${config.port}`);
  });
}

start().catch((error) => {
  console.error(error);
  process.exit(1);
});
