const mongoose = require('mongoose');
const config = require('../src/config');
const { seedDatabase } = require('../src/services/dataLoader');

async function seed() {
  await mongoose.connect(config.mongoUri);
  const counts = await seedDatabase();
  console.log(`Seeded or found ${counts.drivers} drivers and ${counts.trucks} trucks`);
  await mongoose.disconnect();
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
