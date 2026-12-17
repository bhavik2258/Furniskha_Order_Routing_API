module.exports = {
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/order-routing',
  port: Number(process.env.PORT || 3000),
};
