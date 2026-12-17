const express = require('express');
const { loadWarnings } = require('../services/dataLoader');

const router = express.Router();

router.get('/data-quality', (req, res) => {
  res.json({ loadWarnings });
});

module.exports = router;
