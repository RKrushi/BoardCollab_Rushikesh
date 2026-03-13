import { useEffect, useRef, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { getSocket } from '../services/socket';
import {
  applyOperation, updateServerVersion, loadCanvasState,
  setConnected, setActiveUsers, updateCursor, removeCursor,
  queueOfflineOp, clearOfflineQueue,
} from '../store/canvasSlice';
import { v4 as uuidv4 } from 'uuid';

// Debounce helper
const debounce = (fn, ms) => {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
};

export const useSocket = (roomId) => {
  const dispatch = useDispatch();
  const { token } = useSelector((s) => s.auth);
  const { serverVersion, offlineQueue } = useSelector((s) => s.canvas);
  const serverVersionRef = useRef(serverVersion);
  const heartbeatRef = useRef(null);

  useEffect(() => { serverVersionRef.current = serverVersion; }, [serverVersion]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket || !roomId) return;

    // ── Join room ──
    socket.emit('join-room', { roomId });

    // ── Incoming events ──
    socket.on('canvas-state', (data) => {
      dispatch(loadCanvasState(data));
      dispatch(setConnected(true));
      // Flush offline queue
      if (offlineQueue.length > 0) {
        offlineQueue.forEach((op) => emitOperation(op));
        dispatch(clearOfflineQueue());
      }
    });

    socket.on('op-broadcast', ({ operation, serverVersion: sv }) => {
      dispatch(applyOperation(operation));
      if (sv) dispatch(updateServerVersion(sv));
    });

    socket.on('canvas-cleared', () => {
      dispatch(applyOperation({ type: 'clear' }));
    });

    socket.on('user-list', (users) => {
      dispatch(setActiveUsers(users));
    });

    socket.on('cursor-update', (data) => {
      dispatch(updateCursor(data));
    });

    socket.on('user-left', ({ socketId }) => {
      dispatch(removeCursor(socketId));
    });

    socket.on('connect', () => {
      dispatch(setConnected(true));
      socket.emit('join-room', { roomId });
    });

    socket.on('disconnect', () => {
      dispatch(setConnected(false));
    });

    socket.on('connect_error', () => {
      dispatch(setConnected(false));
    });

    // Heartbeat every 30s
    heartbeatRef.current = setInterval(() => {
      socket.emit('heartbeat', { timestamp: Date.now() });
    }, 30000);

    return () => {
      socket.off('canvas-state');
      socket.off('op-broadcast');
      socket.off('canvas-cleared');
      socket.off('user-list');
      socket.off('cursor-update');
      socket.off('user-left');
      socket.off('connect');
      socket.off('disconnect');
      socket.off('connect_error');
      clearInterval(heartbeatRef.current);
    };
  }, [roomId]);

  const emitOperation = useCallback((operation) => {
    const socket = getSocket();
    if (!socket?.connected) {
      dispatch(queueOfflineOp(operation));
      // Optimistic local apply
      dispatch(applyOperation(operation));
      return;
    }

    // Optimistic local update immediately
    dispatch(applyOperation(operation));

    socket.emit('draw-stroke', {
      operation,
      clientVersion: serverVersionRef.current,
    });
  }, [dispatch]);

  const emitCursorMove = useCallback(
    debounce((x, y) => {
      const socket = getSocket();
      socket?.emit('cursor-move', { x, y });
    }, 50),
    []
  );

  const emitUndo = useCallback(() => {
    const socket = getSocket();
    socket?.emit('undo');
  }, []);

  const emitRedo = useCallback(() => {
    const socket = getSocket();
    socket?.emit('redo');
  }, []);

  const emitClearCanvas = useCallback(() => {
    const socket = getSocket();
    if (socket?.connected) {
      socket.emit('clear-canvas');
    }
  }, []);

  return { emitOperation, emitCursorMove, emitUndo, emitRedo, emitClearCanvas, uuidv4 };
};
