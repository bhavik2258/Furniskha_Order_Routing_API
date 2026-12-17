const express = require('express');
const healthRoutes = require('./routes/healthRoutes');
const systemRoutes = require('./routes/systemRoutes');
const resourceRoutes = require('./routes/resourceRoutes');
const orderRoutes = require('./routes/orderRoutes');
const assignmentRoutes = require('./routes/assignmentRoutes');
const { errorHandler } = require('./middleware/errorHandler');

const app = express();
app.use(express.json());
app.use(healthRoutes);
app.use(systemRoutes);
app.use(resourceRoutes);
app.use(orderRoutes);
app.use(assignmentRoutes);
app.use(errorHandler);

module.exports = app;
