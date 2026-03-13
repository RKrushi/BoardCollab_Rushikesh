const mongoose = require('mongoose');

// Element sub-document schema (strokes, shapes, text)
const ElementSchema = new mongoose.Schema(
  {
    id: { type: String, required: true }, // Client-generated UUID
    type: {
      type: String,
      enum: ['stroke', 'rect', 'circle', 'text', 'arrow', 'image'],
      required: true,
    },
    data: {
      // Flexible: stores tool-specific data (points, x/y/w/h, text content, etc.)
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    username: { type: String },
    layerIndex: { type: Number, default: 0 }, // For ordering
    version: { type: Number, default: 0 },    // OT version vector
    timestamp: { type: Date, default: Date.now },
    isDeleted: { type: Boolean, default: false }, // Soft delete for undo/redo
  },
  { _id: false }
);

const SessionSchema = new mongoose.Schema(
  {
    roomId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: [100, 'Room name cannot exceed 100 characters'],
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    isPrivate: { type: Boolean, default: false },
    password: { type: String, default: null, select: false },
    elements: {
      type: [ElementSchema],
      default: [],
      validate: [
        {
          validator: (arr) => arr.length <= 10000,
          message: 'Canvas cannot exceed 10,000 elements',
        },
      ],
    },
    users: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        username: String,
        color: String,
        joinedAt: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    activeUsers: [
      {
        userId: String,
        username: String,
        color: String,
        cursor: { x: Number, y: Number },
        _id: false,
      },
    ],
    serverVersion: { type: Number, default: 0 }, // Global OT version counter
    lastUpdated: { type: Date, default: Date.now },
    canvasWidth: { type: Number, default: 3000 },
    canvasHeight: { type: Number, default: 2000 },
    backgroundColor: { type: String, default: '#1a1a2e' },
  },
  {
    timestamps: true,
    // Sharding key hint (for prod with sharded cluster)
    // shardKey: { roomId: 1 }
  }
);

// Indexes for performance (roomId already indexed via unique:true)
SessionSchema.index({ owner: 1 });
SessionSchema.index({ createdAt: -1 });
SessionSchema.index({ lastUpdated: -1 });

// Update lastUpdated on save
SessionSchema.pre('save', function (next) {
  this.lastUpdated = new Date();
  next();
});

module.exports = mongoose.model('Session', SessionSchema);
