import React from 'react';
import { useSelector } from 'react-redux';
import { Users, Wifi, WifiOff } from 'lucide-react';

const UserList = () => {
  const { activeUsers, isConnected } = useSelector((s) => s.canvas);
  const { user: currentUser } = useSelector((s) => s.auth);

  return (
    <div className="user-list-panel">
      {/* Connection status */}
      <div className={`connection-status ${isConnected ? 'online' : 'offline'}`}>
        {isConnected ? <Wifi size={14} /> : <WifiOff size={14} />}
        <span>{isConnected ? 'Connected' : 'Offline'}</span>
      </div>

      {/* Collaborators */}
      <div className="user-list-header">
        <Users size={14} />
        <span>{activeUsers.length} online</span>
      </div>

      <div className="user-list">
        {activeUsers.map((u) => (
          <div key={u.socketId || u.userId} className="user-pill">
            <div
              className="user-avatar"
              style={{ background: u.color || '#888' }}
            >
              {(u.username || 'U')[0].toUpperCase()}
            </div>
            <span className="user-name">
              {u.username}
              {u.userId?.toString() === currentUser?.id && ' (you)'}
            </span>
            <div className="user-online-dot" />
          </div>
        ))}
        {activeUsers.length === 0 && (
          <div className="user-empty">No collaborators</div>
        )}
      </div>
    </div>
  );
};

export default UserList;
