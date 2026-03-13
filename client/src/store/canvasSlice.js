import { createSlice } from '@reduxjs/toolkit';

const canvasSlice = createSlice({
  name: 'canvas',
  initialState: {
    elements: [],          // All canvas elements (strokes, shapes, text)
    selectedIds: [],       // Currently selected element IDs
    tool: 'pen',           // Active tool: pen|rect|circle|text|select|eraser
    color: '#06D6A0',      // Stroke/fill color
    strokeWidth: 3,        // Brush size
    fontSize: 18,          // Text size
    serverVersion: 0,      // Last confirmed server version
    isConnected: false,    // Socket connection status
    activeUsers: [],       // Connected collaborators
    cursors: {},           // { socketId: { x, y, username, color } }
    roomInfo: null,        // Current room metadata
    isSyncing: false,      // Pending op ack
    offlineQueue: [],      // Ops queued while offline
  },
  reducers: {
    setTool: (state, action) => { state.tool = action.payload; },
    setColor: (state, action) => { state.color = action.payload; },
    setStrokeWidth: (state, action) => { state.strokeWidth = action.payload; },
    setFontSize: (state, action) => { state.fontSize = action.payload; },

    // Load initial canvas state from server
    loadCanvasState: (state, action) => {
      state.elements = action.payload.elements || [];
      state.serverVersion = action.payload.serverVersion || 0;
      state.roomInfo = action.payload.roomInfo || null;
    },

    // Apply a remote or local operation to elements
    applyOperation: (state, action) => {
      const op = action.payload;

      switch (op.type) {
        case 'add': {
          const exists = state.elements.some((e) => e.id === op.elementId);
          if (!exists) {
            state.elements.push({
              id: op.elementId,
              type: op.elementType,
              data: op.data,
              userId: op.userId,
              username: op.username,
              version: op.serverVersion || 0,
            });
          }
          break;
        }

        case 'update': {
          const idx = state.elements.findIndex((e) => e.id === op.elementId);
          if (idx !== -1) {
            state.elements[idx] = {
              ...state.elements[idx],
              data: { ...state.elements[idx].data, ...op.data },
              version: op.serverVersion || state.elements[idx].version,
            };
          }
          break;
        }

        case 'delete': {
          state.elements = state.elements.filter((e) => e.id !== op.elementId);
          state.selectedIds = state.selectedIds.filter((id) => id !== op.elementId);
          break;
        }

        case 'move': {
          const idx = state.elements.findIndex((e) => e.id === op.elementId);
          if (idx !== -1 && op.data) {
            if (op.data.x !== undefined) state.elements[idx].data.x = op.data.x;
            if (op.data.y !== undefined) state.elements[idx].data.y = op.data.y;
          }
          break;
        }

        case 'clear': {
          state.elements = [];
          state.selectedIds = [];
          break;
        }

        case 'restore-all': {
          // Handled by reloading from server
          break;
        }

        default:
          break;
      }
    },

    updateServerVersion: (state, action) => {
      if (action.payload > state.serverVersion) {
        state.serverVersion = action.payload;
      }
    },

    setConnected: (state, action) => { state.isConnected = action.payload; },

    setActiveUsers: (state, action) => { state.activeUsers = action.payload; },

    updateCursor: (state, action) => {
      const { socketId, x, y, username, color } = action.payload;
      state.cursors[socketId] = { x, y, username, color };
    },

    removeCursor: (state, action) => {
      delete state.cursors[action.payload];
    },

    setSelectedIds: (state, action) => { state.selectedIds = action.payload; },

    setSyncing: (state, action) => { state.isSyncing = action.payload; },

    queueOfflineOp: (state, action) => {
      state.offlineQueue.push(action.payload);
    },

    clearOfflineQueue: (state) => {
      state.offlineQueue = [];
    },
  },
});

export const {
  setTool, setColor, setStrokeWidth, setFontSize,
  loadCanvasState, applyOperation, updateServerVersion,
  setConnected, setActiveUsers, updateCursor, removeCursor,
  setSelectedIds, setSyncing, queueOfflineOp, clearOfflineQueue,
} = canvasSlice.actions;

export default canvasSlice.reducer;
