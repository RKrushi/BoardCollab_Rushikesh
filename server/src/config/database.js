const mongoose = require('mongoose');
const logger = require('./logger');

const connectDB = async () => {
  let conn;
  try {
    conn = await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 3000 // fail fast if no local db
    });

    logger.info(`MongoDB Connected: ${conn.connection.host}`);
  } catch (err) {
    logger.warn(`Local MongoDB connection failed: ${err.message}. Starting in-memory fallback...`);
    try {
      const { MongoMemoryServer } = require('mongodb-memory-server');
      const mongoServer = await MongoMemoryServer.create();
      const uri = mongoServer.getUri();
      conn = await mongoose.connect(uri);
      logger.info(`Mock MongoDB (Memory) Connected: ${conn.connection.host}`);
    } catch (memErr) {
      logger.error(`Memory MongoDB failed: ${memErr.message}`);
      process.exit(1);
    }
  }

  // Handle connection events
  mongoose.connection.on('error', (err) => {
    logger.error(`MongoDB error: ${err.message}`);
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected. Attempting reconnect...');
  });

  return conn;
};

module.exports = connectDB;
