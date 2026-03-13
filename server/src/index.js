require('dotenv').config();
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');

const connectDB = require('./config/database');
const { connectRedis, getPubClient, getSubClient } = require('./config/redis');
const logger = require('./config/logger');
const { authenticateSocket } = require('./middleware/auth');
const setupSocketHandlers = require('./socket/handlers');
const errorHandler = require('./middleware/errorHandler');
const batchWriter = require('./services/BatchWriter');

// Routes
const authRoutes = require('./routes/auth');
const roomRoutes = require('./routes/rooms');

const app = express();

// ─── Security & Middleware ─────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));
app.use(compression());
app.use(morgan('combined', { stream: { write: (msg) => logger.info(msg.trim()) } }));

app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200,
  message: { success: false, message: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { success: false, message: 'Too many auth attempts' },
});
app.use('/api/', limiter);
app.use('/api/auth/', authLimiter);

// ─── Routes ────────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomRoutes);

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV,
    version: '1.0.0',
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route ${req.path} not found` });
});

app.use(errorHandler);

// ─── HTTP + Socket.IO Server ───────────────────────────────────────────────
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
    methods: ['GET', 'POST'],
  },
  pingTimeout: 60000,
  pingInterval: 30000, // Heartbeat every 30s
  transports: ['websocket', 'polling'],
  maxHttpBufferSize: 5e6, // 5MB per message
});

// ─── Bootstrap ─────────────────────────────────────────────────────────────
const bootstrap = async () => {
  // Connect MongoDB
  await connectDB();

  // Connect Redis
  const { redisPubClient, redisSubClient } = await connectRedis();

  // Attach Redis adapter for horizontal scaling
  if (redisPubClient && redisSubClient) {
    io.adapter(createAdapter(redisPubClient, redisSubClient));
    logger.info('Socket.IO Redis adapter attached');
  } else {
    logger.warn('Socket.IO running without Redis adapter (single instance)');
  }

  // Socket.IO auth middleware
  io.use(authenticateSocket);

  // Register event handlers
  io.on('connection', (socket) => {
    setupSocketHandlers(io, socket);
  });

  // Start batch writer
  batchWriter.start();

  // Start server
  const PORT = process.env.PORT || 5000;
  server.listen(PORT, () => {
    logger.info(`🚀 BoardCollab server running on port ${PORT}`);
    logger.info(`Environment: ${process.env.NODE_ENV}`);
  });

  // Graceful shutdown
  const shutdown = async (signal) => {
    logger.info(`${signal} received, shutting down gracefully...`);
    await batchWriter.stop();
    server.close(() => {
      logger.info('HTTP server closed');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
};

bootstrap().catch((err) => {
  logger.error(`Bootstrap failed: ${err.message}`);
  process.exit(1);
});

module.exports = { app, server };
