const Session = require('../models/Session');
const OTEngine = require('../services/OTEngine');
const batchWriter = require('../services/BatchWriter');
const { getRedisClient } = require('../config/redis');
const logger = require('../config/logger');

/**
 * Per-user undo/redo stack manager using Redis (falls back to in-memory).
 * Key format: undo:{roomId}:{userId}  Value: JSON array of operations
 */
class UndoRedoManager {
  constructor() {
    this.inMemory = new Map(); // Fallback when Redis unavailable
    this.MAX_STACK = 50;
  }

  _key(room, user) { return `undo:${room}:${user}`; }
  _redoKey(room, user) { return `redo:${room}:${user}`; }

  async push(roomId, userId, operation) {
    const redis = getRedisClient();
    const key = this._key(roomId, userId);

    try {
      if (redis) {
        const raw = await redis.get(key);
        const stack = raw ? JSON.parse(raw) : [];
        stack.push(operation);
        if (stack.length > this.MAX_STACK) stack.shift();
        await redis.set(key, JSON.stringify(stack), 'EX', 3600);
        // Clear redo stack on new action
        await redis.del(this._redoKey(roomId, userId));
      } else {
        const stack = this.inMemory.get(key) || [];
        stack.push(operation);
        if (stack.length > this.MAX_STACK) stack.shift();
        this.inMemory.set(key, stack);
        this.inMemory.delete(this._redoKey(roomId, userId));
      }
    } catch (err) {
      logger.error(`UndoRedo push error: ${err.message}`);
    }
  }

  async undo(roomId, userId) {
    const redis = getRedisClient();
    const key = this._key(roomId, userId);
    const redoKey = this._redoKey(roomId, userId);

    try {
      if (redis) {
        const raw = await redis.get(key);
        const stack = raw ? JSON.parse(raw) : [];
        if (!stack.length) return null;
        const op = stack.pop();
        await redis.set(key, JSON.stringify(stack), 'EX', 3600);
        const redoRaw = await redis.get(redoKey);
        const redoStack = redoRaw ? JSON.parse(redoRaw) : [];
        redoStack.push(op);
        await redis.set(redoKey, JSON.stringify(redoStack), 'EX', 3600);
        return op;
      } else {
        const stack = this.inMemory.get(key) || [];
        if (!stack.length) return null;
        const op = stack.pop();
        this.inMemory.set(key, stack);
        const redoStack = this.inMemory.get(redoKey) || [];
        redoStack.push(op);
        this.inMemory.set(redoKey, redoStack);
        return op;
      }
    } catch (err) {
      logger.error(`UndoRedo undo error: ${err.message}`);
      return null;
    }
  }

  async redo(roomId, userId) {
    const redis = getRedisClient();
    const key = this._key(roomId, userId);
    const redoKey = this._redoKey(roomId, userId);

    try {
      if (redis) {
        const redoRaw = await redis.get(redoKey);
        const redoStack = redoRaw ? JSON.parse(redoRaw) : [];
        if (!redoStack.length) return null;
        const op = redoStack.pop();
        await redis.set(redoKey, JSON.stringify(redoStack), 'EX', 3600);
        const raw = await redis.get(key);
        const stack = raw ? JSON.parse(raw) : [];
        stack.push(op);
        await redis.set(key, JSON.stringify(stack), 'EX', 3600);
        return op;
      } else {
        const redoStack = this.inMemory.get(redoKey) || [];
        if (!redoStack.length) return null;
        const op = redoStack.pop();
        this.inMemory.set(redoKey, redoStack);
        const stack = this.inMemory.get(key) || [];
        stack.push(op);
        this.inMemory.set(key, stack);
        return op;
      }
    } catch (err) {
      logger.error(`UndoRedo redo error: ${err.message}`);
      return null;
    }
  }
}

const undoRedo = new UndoRedoManager();

// Track per-room recent server operations for OT transformation
const roomOpsLog = new Map(); // roomId -> [{ op, serverVersion, timestamp }]
const OPS_LOG_TTL = 30 * 1000; // Keep ops for 30s for late-arriving clients

function logServerOp(roomId, op, serverVersion) {
  if (!roomOpsLog.has(roomId)) roomOpsLog.set(roomId, []);
  const log = roomOpsLog.get(roomId);
  log.push({ op, serverVersion, timestamp: Date.now() });
  // Prune old ops
  const cutoff = Date.now() - OPS_LOG_TTL;
  while (log.length > 0 && log[0].timestamp < cutoff) log.shift();
}

function getOpsSince(roomId, clientVersion) {
  const log = roomOpsLog.get(roomId) || [];
  return log.filter((entry) => entry.serverVersion > clientVersion).map((e) => e.op);
}

/**
 * Setup all Socket.IO event handlers for a connected socket.
 */
const setupSocketHandlers = (io, socket) => {
  const user = socket.user;
  logger.info(`Socket connected: ${user.username} (${socket.id})`);

  // ─── join-room ───────────────────────────────────────────────────────────
  socket.on('join-room', async ({ roomId }) => {
    try {
      const session = await Session.findOne({ roomId }).lean();
      if (!session) {
        socket.emit('error', { message: 'Room not found' });
        return;
      }

      // Join socket room
      socket.join(roomId);
      socket.roomId = roomId;

      // Track in Redis or memory
      const redis = getRedisClient();
      const userInfo = {
        socketId: socket.id,
        userId: user._id.toString(),
        username: user.username,
        color: user.color,
        cursor: { x: 0, y: 0 },
      };

      if (redis) {
        await redis.hset(`room:${roomId}:users`, socket.id, JSON.stringify(userInfo));
        await redis.expire(`room:${roomId}:users`, 3600);
      }

      // Emit current canvas state (active elements only)
      const elements = session.elements.filter((el) => !el.isDeleted);
      socket.emit('canvas-state', {
        elements,
        serverVersion: session.serverVersion,
        roomInfo: {
          roomId: session.roomId,
          name: session.name,
          backgroundColor: session.backgroundColor,
        },
      });

      // Notify others
      socket.to(roomId).emit('user-joined', {
        userId: user._id,
        username: user.username,
        color: user.color,
        socketId: socket.id,
      });

      // Send updated user list to the joining user
      const roomSockets = await io.in(roomId).fetchSockets();
      const activeUsers = roomSockets.map((s) => ({
        socketId: s.id,
        userId: s.user?._id,
        username: s.user?.username,
        color: s.user?.color,
      }));
      io.in(roomId).emit('user-list', activeUsers);

      logger.info(`${user.username} joined room ${roomId}`);
    } catch (err) {
      logger.error(`join-room error: ${err.message}`);
      socket.emit('error', { message: 'Failed to join room' });
    }
  });

  // ─── draw-stroke (main drawing event) ────────────────────────────────────
  socket.on('draw-stroke', async (payload) => {
    try {
      const { operation, clientVersion } = payload;
      const roomId = socket.roomId;
      if (!roomId) return;

      if (!OTEngine.validate(operation)) {
        socket.emit('op-rejected', { reason: 'Invalid operation' });
        return;
      }

      // Get session's current server version
      const session = await Session.findOne({ roomId }).select('serverVersion').lean();
      if (!session) return;

      const serverVersion = session.serverVersion;

      // Get concurrent ops the client hasn't seen
      const concurrentOps = getOpsSince(roomId, clientVersion);

      // Transform operation against concurrent server ops
      const transformedOp = OTEngine.transform(operation, concurrentOps);

      if (transformedOp.type === 'noop') {
        socket.emit('op-ack', { elementId: operation.elementId, serverVersion });
        return;
      }

      // Enrich op with user info
      const enrichedOp = {
        ...transformedOp,
        userId: user._id.toString(),
        username: user.username,
        serverVersion: serverVersion + 1,
        timestamp: Date.now(),
      };

      // Log the server op for future OT transforms
      logServerOp(roomId, enrichedOp, serverVersion + 1);

      // Push to undo stack (per user)
      await undoRedo.push(roomId, user._id.toString(), {
        reverse: getReverseOp(transformedOp),
        forward: transformedOp,
      });

      // Broadcast to ALL users in room (including sender for confirmation)
      io.in(roomId).emit('op-broadcast', {
        operation: enrichedOp,
        serverVersion: serverVersion + 1,
      });

      // Batch write to MongoDB
      batchWriter.enqueue(roomId, enrichedOp);
    } catch (err) {
      logger.error(`draw-stroke error: ${err.message}`);
    }
  });

  // ─── undo ─────────────────────────────────────────────────────────────────
  socket.on('undo', async () => {
    const roomId = socket.roomId;
    if (!roomId) return;

    const undoEntry = await undoRedo.undo(roomId, user._id.toString());
    if (!undoEntry) {
      socket.emit('undo-empty');
      return;
    }

    const reverseOp = {
      ...undoEntry.reverse,
      userId: user._id.toString(),
      username: user.username,
      timestamp: Date.now(),
      isUndo: true,
    };

    io.in(roomId).emit('op-broadcast', { operation: reverseOp, isUndo: true });
    batchWriter.enqueue(roomId, reverseOp);
  });

  // ─── redo ─────────────────────────────────────────────────────────────────
  socket.on('redo', async () => {
    const roomId = socket.roomId;
    if (!roomId) return;

    const redoEntry = await undoRedo.redo(roomId, user._id.toString());
    if (!redoEntry) {
      socket.emit('redo-empty');
      return;
    }

    const forwardOp = {
      ...redoEntry.forward,
      userId: user._id.toString(),
      username: user.username,
      timestamp: Date.now(),
      isRedo: true,
    };

    io.in(roomId).emit('op-broadcast', { operation: forwardOp, isRedo: true });
    batchWriter.enqueue(roomId, forwardOp);
  });

  // ─── cursor-move ──────────────────────────────────────────────────────────
  socket.on('cursor-move', ({ x, y }) => {
    const roomId = socket.roomId;
    if (!roomId) return;

    // Broadcast cursor position to others (not sender)
    socket.to(roomId).emit('cursor-update', {
      socketId: socket.id,
      userId: user._id,
      username: user.username,
      color: user.color,
      x,
      y,
    });
  });

  // ─── clear-canvas ─────────────────────────────────────────────────────────
  socket.on('clear-canvas', async () => {
    const roomId = socket.roomId;
    if (!roomId) return;

    const clearOp = {
      type: 'clear',
      userId: user._id.toString(),
      username: user.username,
      timestamp: Date.now(),
    };

    io.in(roomId).emit('canvas-cleared', { by: user.username, timestamp: clearOp.timestamp });
    batchWriter.enqueue(roomId, clearOp);
  });

  // ─── heartbeat / ping-pong ────────────────────────────────────────────────
  socket.on('heartbeat', ({ timestamp }) => {
    socket.emit('heartbeat-ack', {
      timestamp,
      serverTime: Date.now(),
      latency: Date.now() - timestamp,
    });
  });

  // ─── disconnect ───────────────────────────────────────────────────────────
  socket.on('disconnect', async (reason) => {
    const roomId = socket.roomId;
    logger.info(`Socket disconnected: ${user.username} - ${reason}`);

    if (roomId) {
      // Cleanup Redis
      const redis = getRedisClient();
      if (redis) {
        await redis.hdel(`room:${roomId}:users`, socket.id).catch(() => {});
      }

      // Notify room
      socket.to(roomId).emit('user-left', {
        socketId: socket.id,
        userId: user._id,
        username: user.username,
      });

      // Update user list
      const roomSockets = await io.in(roomId).fetchSockets();
      const activeUsers = roomSockets.map((s) => ({
        socketId: s.id,
        userId: s.user?._id,
        username: s.user?.username,
        color: s.user?.color,
      }));
      io.in(roomId).emit('user-list', activeUsers);
    }
  });
};

/**
 * Compute the reverse operation for undo.
 */
function getReverseOp(op) {
  switch (op.type) {
    case 'add':
      return { type: 'delete', elementId: op.elementId };
    case 'delete':
      return { type: 'add', elementId: op.elementId, elementType: op.elementType, data: op.data };
    case 'update':
      return { type: 'update', elementId: op.elementId, data: op.previousData || {} };
    case 'move':
      return {
        type: 'move',
        elementId: op.elementId,
        data: { x: op.previousX, y: op.previousY },
      };
    case 'clear':
      return { type: 'restore-all' }; // handled specially
    default:
      return { type: 'noop' };
  }
}

module.exports = setupSocketHandlers;
