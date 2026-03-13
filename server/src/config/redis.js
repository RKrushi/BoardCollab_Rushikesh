const Redis = require('ioredis');
const logger = require('./logger');

let redisClient = null;
let redisPubClient = null;
let redisSubClient = null;

const createRedisClient = (url) => {
  const client = new Redis(url, {
    retryStrategy: (times) => {
      const delay = Math.min(times * 50, 2000);
      return delay;
    },
    maxRetriesPerRequest: 3,
    lazyConnect: false,
  });

  client.on('error', (err) => {
    logger.warn(`Redis error (non-fatal in dev): ${err.message}`);
  });

  client.on('connect', () => {
    logger.info('Redis connected');
  });

  return client;
};

const connectRedis = async () => {
  try {
    const url = process.env.REDIS_URL || 'redis://localhost:6379';
    redisClient = createRedisClient(url);
    redisPubClient = createRedisClient(url);
    redisSubClient = createRedisClient(url);

    // Test connection
    await redisClient.ping();
    logger.info('Redis connection verified');
    return { redisClient, redisPubClient, redisSubClient };
  } catch (err) {
    logger.warn(`Redis not available: ${err.message}. Running without Redis (single-instance mode).`);
    return { redisClient: null, redisPubClient: null, redisSubClient: null };
  }
};

const getRedisClient = () => redisClient;
const getPubClient = () => redisPubClient;
const getSubClient = () => redisSubClient;

module.exports = { connectRedis, getRedisClient, getPubClient, getSubClient };
