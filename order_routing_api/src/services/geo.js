const DEPOT_COORDINATES = Object.freeze({
  DEL: Object.freeze({ lat: 28.6139, lon: 77.2090 }),
  BOM: Object.freeze({ lat: 19.0760, lon: 72.8777 }),
  BLR: Object.freeze({ lat: 12.9716, lon: 77.5946 }),
  HYD: Object.freeze({ lat: 17.3850, lon: 78.4867 }),
});

function haversineKm(from, to) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const latDistance = radians(to.lat - from.lat);
  const lonDistance = radians(to.lon - from.lon);
  const a = Math.sin(latDistance / 2) ** 2
    + Math.cos(radians(from.lat)) * Math.cos(radians(to.lat))
    * Math.sin(lonDistance / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

function getDepotCoordinates(depot) {
  return DEPOT_COORDINATES[depot] || null;
}

module.exports = {
  DEPOT_COORDINATES,
  getDepotCoordinates,
  haversineKm,
};
