const Session = require('../models/Session');
const logger = require('../config/logger');

/**
 * BatchWriter - Accumulates canvas operations and writes to MongoDB in batches.
 * 
 * Strategy:
 * - Flush every BATCH_WRITE_INTERVAL ms (default 5s)
 * - Flush when queue reaches BATCH_WRITE_THRESHOLD events (default 100)
 * - Uses MongoDB bulk operations to minimize write contention
 */
class BatchWriter {
  constructor() {
    this.queues = new Map(); // roomId -> [operations]
    this.interval = parseInt(process.env.BATCH_WRITE_INTERVAL) || 5000;
    this.threshold = parseInt(process.env.BATCH_WRITE_THRESHOLD) || 100;
    this.timer = null;
    this.running = false;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => this.flushAll(), this.interval);
    logger.info(`BatchWriter started (interval: ${this.interval}ms, threshold: ${this.threshold})`);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    return this.flushAll(); // Final flush
  }

  enqueue(roomId, operation) {
    if (!this.queues.has(roomId)) {
      this.queues.set(roomId, []);
    }

    const queue = this.queues.get(roomId);
    queue.push(operation);

    // Trigger flush if threshold reached
    if (queue.length >= this.threshold) {
      this.flush(roomId);
    }
  }

  async flushAll() {
    const roomIds = [...this.queues.keys()];
    await Promise.allSettled(roomIds.map((id) => this.flush(id)));
  }

  async flush(roomId) {
    const queue = this.queues.get(roomId);
    if (!queue || queue.length === 0) return;

    // Drain the queue atomically
    const ops = queue.splice(0, queue.length);
    if (ops.length === 0) return;

    try {
      await this.applyOperations(roomId, ops);
      logger.info(`BatchWriter: Flushed ${ops.length} ops for room ${roomId}`);
    } catch (err) {
      logger.error(`BatchWriter flush error for room ${roomId}: ${err.message}`);
      // Re-queue failed ops (with backoff in production)
      queue.unshift(...ops);
    }
  }

  async applyOperations(roomId, ops) {
    const session = await Session.findOne({ roomId });
    if (!session) return;

    let modified = false;

    for (const op of ops) {
      switch (op.type) {
        case 'add': {
          // Check element limit
          if (session.elements.length >= 10000) {
            logger.warn(`Room ${roomId} hit element limit (10k)`);
            break;
          }
          // Upsert: add only if not already present
          const exists = session.elements.some((el) => el.id === op.elementId);
          if (!exists) {
            session.elements.push({
              id: op.elementId,
              type: op.elementType || 'stroke',
              data: op.data,
              userId: op.userId,
              username: op.username,
              version: session.serverVersion,
              timestamp: new Date(),
            });
            modified = true;
          }
          break;
        }

        case 'update': {
          const el = session.elements.find((e) => e.id === op.elementId);
          if (el && !el.isDeleted) {
            Object.assign(el.data, op.data || {});
            el.version = session.serverVersion;
            modified = true;
          }
          break;
        }

        case 'delete': {
          const el = session.elements.find((e) => e.id === op.elementId);
          if (el) {
            el.isDeleted = true;
            modified = true;
          }
          break;
        }

        case 'move': {
          const el = session.elements.find((e) => e.id === op.elementId);
          if (el && !el.isDeleted && op.data) {
            if (op.data.x !== undefined) el.data.x = op.data.x;
            if (op.data.y !== undefined) el.data.y = op.data.y;
            el.version = session.serverVersion;
            modified = true;
          }
          break;
        }

        case 'clear': {
          // Soft delete all elements
          session.elements.forEach((el) => { el.isDeleted = true; });
          session.serverVersion += 1;
          modified = true;
          break;
        }

        default:
          break;
      }
    }

    if (modified) {
      session.serverVersion += 1;
      session.lastUpdated = new Date();
      await session.save();
    }
  }
}

// Singleton instance
const batchWriter = new BatchWriter();
module.exports = batchWriter;
