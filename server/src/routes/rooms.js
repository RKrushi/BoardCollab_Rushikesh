const express = require('express');
const { v4: uuidv4 } = require('uuid');
const Session = require('../models/Session');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// POST /api/rooms - Create a new room
router.post('/', authenticate, async (req, res, next) => {
  try {
    const { name, isPrivate = false } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Room name is required' });
    }

    const roomId = uuidv4().slice(0, 8).toUpperCase(); // Short user-friendly ID

    const session = await Session.create({
      roomId,
      name: name.trim(),
      owner: req.user._id,
      isPrivate,
      users: [{ userId: req.user._id, username: req.user.username, color: req.user.color, joinedAt: new Date() }],
    });

    res.status(201).json({
      success: true,
      room: {
        id: session._id,
        roomId: session.roomId,
        name: session.name,
        isPrivate: session.isPrivate,
        owner: req.user.username,
        elementCount: 0,
        createdAt: session.createdAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/rooms - Get all public rooms
router.get('/', authenticate, async (req, res, next) => {
  try {
    const rooms = await Session.find({ isPrivate: false })
      .select('roomId name owner users lastUpdated createdAt elements')
      .populate('owner', 'username color')
      .sort({ lastUpdated: -1 })
      .limit(50)
      .lean();

    const formatted = rooms.map((r) => ({
      roomId: r.roomId,
      name: r.name,
      owner: r.owner?.username || 'Unknown',
      memberCount: r.users?.length || 0,
      elementCount: r.elements?.length || 0,
      lastUpdated: r.lastUpdated,
      createdAt: r.createdAt,
    }));

    res.json({ success: true, rooms: formatted });
  } catch (err) {
    next(err);
  }
});

// GET /api/rooms/:id - Get room details and canvas state
router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const session = await Session.findOne({ roomId: req.params.id })
      .populate('owner', 'username color')
      .lean();

    if (!session) {
      return res.status(404).json({ success: false, message: 'Room not found' });
    }

    // Filter out soft-deleted elements
    const elements = (session.elements || []).filter((el) => !el.isDeleted);

    res.json({
      success: true,
      room: {
        roomId: session.roomId,
        name: session.name,
        owner: session.owner?.username,
        isPrivate: session.isPrivate,
        elements,
        users: session.users || [],
        serverVersion: session.serverVersion,
        backgroundColor: session.backgroundColor,
        canvasWidth: session.canvasWidth,
        canvasHeight: session.canvasHeight,
        lastUpdated: session.lastUpdated,
      },
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/rooms/:id - Delete a room (owner only)
router.delete('/:id', authenticate, async (req, res, next) => {
  try {
    const session = await Session.findOne({ roomId: req.params.id });

    if (!session) {
      return res.status(404).json({ success: false, message: 'Room not found' });
    }

    if (session.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Only the owner can delete this room' });
    }

    await session.deleteOne();
    res.json({ success: true, message: 'Room deleted' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
