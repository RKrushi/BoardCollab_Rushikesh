import React, { useCallback, useRef, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import CanvasBoard from '../components/CanvasBoard';
import Toolbar from '../components/Toolbar';
import UserList from '../components/UserList';
import { useSocket } from '../hooks/useSocket';
import { Layers, ArrowLeft, Wifi, WifiOff } from 'lucide-react';

const Board = () => {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const { user } = useSelector((s) => s.auth);
  const { isConnected, roomInfo } = useSelector((s) => s.canvas);
  const canvasBoardRef = useRef(null);

  const { emitUndo, emitRedo, emitClearCanvas } = useSocket(roomId);

  // Export PNG by triggering CanvasBoard's method via a ref approach
  const handleExport = useCallback(() => {
    const stage = document.querySelector('.konvajs-content canvas');
    if (!stage) return;
    const link = document.createElement('a');
    link.download = `boardcollab-${roomId}-${Date.now()}.png`;
    link.href = stage.toDataURL('image/png', 1.0);
    link.click();
  }, [roomId]);

  const handleClear = useCallback(() => {
    if (window.confirm('Clear the entire canvas? This affects all collaborators.')) {
      emitClearCanvas();
    }
  }, [emitClearCanvas]);

  if (!user) {
    navigate('/login');
    return null;
  }

  return (
    <div className="board-page">
      {/* Top bar */}
      <header className="board-header">
        <div className="board-header-left">
          <button className="btn-ghost btn-sm" onClick={() => navigate('/dashboard')}>
            <ArrowLeft size={18} />
          </button>
          <Layers size={22} className="brand-icon" />
          <span className="board-room-name">{roomInfo?.name || roomId}</span>
          <span className="board-room-id">#{roomId}</span>
        </div>
        <div className="board-header-right">
          <div className={`conn-indicator ${isConnected ? 'conn-online' : 'conn-offline'}`}>
            {isConnected ? <Wifi size={14} /> : <WifiOff size={14} />}
            <span>{isConnected ? 'Connected' : 'Reconnecting…'}</span>
          </div>
          <UserList />
        </div>
      </header>

      {/* Main layout */}
      <div className="board-layout">
        {/* Left toolbar */}
        <Toolbar
          onUndo={emitUndo}
          onRedo={emitRedo}
          onClear={handleClear}
          onExport={handleExport}
        />

        {/* Canvas */}
        <div className="board-canvas-wrapper">
          <CanvasBoard roomId={roomId} />
        </div>
      </div>
    </div>
  );
};

export default Board;
