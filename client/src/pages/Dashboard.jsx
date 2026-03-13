import React, { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { logout } from '../store/authSlice';
import API from '../services/api';
import { disconnectSocket } from '../services/socket';
import {
  Layers, Plus, Users, Clock, LogOut, Globe, Lock,
  ArrowRight, Loader, Search, RefreshCw,
} from 'lucide-react';

const Dashboard = () => {
  const { user } = useSelector((s) => s.auth);
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [newRoom, setNewRoom] = useState({ name: '', isPrivate: false });
  const [joinId, setJoinId] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const fetchRooms = async () => {
    setLoading(true);
    try {
      const data = await API.get('/rooms');
      setRooms(data.rooms || []);
    } catch {
      setError('Failed to load rooms');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchRooms(); }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newRoom.name.trim()) return;
    setCreating(true);
    setError('');
    try {
      const data = await API.post('/rooms', newRoom);
      navigate(`/board/${data.room.roomId}`);
    } catch (err) {
      setError(err.message || 'Failed to create room');
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = (e) => {
    e.preventDefault();
    if (joinId.trim()) navigate(`/board/${joinId.trim().toUpperCase()}`);
  };

  const handleLogout = () => {
    disconnectSocket();
    dispatch(logout());
    navigate('/login');
  };

  const filteredRooms = rooms.filter((r) =>
    r.name.toLowerCase().includes(search.toLowerCase()) ||
    r.roomId.toLowerCase().includes(search.toLowerCase())
  );

  const formatTime = (ts) => {
    const d = new Date(ts);
    const now = new Date();
    const diff = now - d;
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return d.toLocaleDateString();
  };

  return (
    <div className="dashboard-page">
      {/* Header */}
      <header className="dashboard-header">
        <div className="header-brand">
          <Layers size={28} className="brand-icon" />
          <span className="brand-name">BoardCollab</span>
        </div>
        <div className="header-actions">
          <div className="user-badge">
            <div className="user-avatar-sm" style={{ background: user?.color || '#06D6A0' }}>
              {(user?.username || 'U')[0].toUpperCase()}
            </div>
            <span>{user?.username}</span>
          </div>
          <button className="btn-ghost" onClick={handleLogout} title="Logout">
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <main className="dashboard-main">
        {/* Hero */}
        <div className="dashboard-hero">
          <h1>Welcome back, <span className="text-accent">{user?.username}</span>!</h1>
          <p>Create a new board or join an existing collaboration session.</p>
        </div>

        {error && <div className="alert-error">{error}</div>}

        <div className="dashboard-grid">
          {/* Create Room Card */}
          <div className="dash-card create-card">
            <div className="card-header">
              <Plus size={20} />
              <h3>New Board</h3>
            </div>
            {showCreate ? (
              <form onSubmit={handleCreate} className="create-form">
                <input
                  className="form-input"
                  placeholder="Board name…"
                  value={newRoom.name}
                  onChange={(e) => setNewRoom({ ...newRoom, name: e.target.value })}
                  required
                  autoFocus
                />
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={newRoom.isPrivate}
                    onChange={(e) => setNewRoom({ ...newRoom, isPrivate: e.target.checked })}
                  />
                  <Lock size={14} /> Private board
                </label>
                <div className="form-row">
                  <button type="submit" className="btn-primary btn-sm" disabled={creating}>
                    {creating ? <Loader size={14} className="spin" /> : 'Create'}
                  </button>
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setShowCreate(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button className="btn-primary" onClick={() => setShowCreate(true)}>
                <Plus size={16} /> Create Board
              </button>
            )}
          </div>

          {/* Join Room Card */}
          <div className="dash-card join-card">
            <div className="card-header">
              <ArrowRight size={20} />
              <h3>Join Board</h3>
            </div>
            <form onSubmit={handleJoin} className="join-form">
              <input
                className="form-input"
                placeholder="Enter Room ID (e.g. AB12CD34)"
                value={joinId}
                onChange={(e) => setJoinId(e.target.value.toUpperCase())}
              />
              <button type="submit" className="btn-secondary" disabled={!joinId.trim()}>
                Join <ArrowRight size={16} />
              </button>
            </form>
          </div>
        </div>

        {/* Room List */}
        <div className="rooms-section">
          <div className="rooms-header">
            <h2>Public Boards</h2>
            <div className="rooms-controls">
              <div className="search-box">
                <Search size={14} />
                <input
                  placeholder="Search boards…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <button className="btn-ghost btn-sm" onClick={fetchRooms} title="Refresh">
                <RefreshCw size={16} />
              </button>
            </div>
          </div>

          {loading ? (
            <div className="loading-state">
              <Loader size={32} className="spin" />
              <p>Loading boards…</p>
            </div>
          ) : filteredRooms.length === 0 ? (
            <div className="empty-state">
              <Layers size={48} opacity={0.3} />
              <p>No public boards yet. Create the first one!</p>
            </div>
          ) : (
            <div className="rooms-grid">
              {filteredRooms.map((room) => (
                <div
                  key={room.roomId}
                  className="room-card"
                  onClick={() => navigate(`/board/${room.roomId}`)}
                >
                  <div className="room-card-bg" />
                  <div className="room-card-content">
                    <div className="room-card-header">
                      <div className="room-icon">
                        {room.isPrivate ? <Lock size={16} /> : <Globe size={16} />}
                      </div>
                      <span className="room-id-badge">{room.roomId}</span>
                    </div>
                    <h3 className="room-name">{room.name}</h3>
                    <p className="room-owner">by {room.owner}</p>
                    <div className="room-meta">
                      <span><Users size={12} /> {room.memberCount}</span>
                      <span><Clock size={12} /> {formatTime(room.lastUpdated)}</span>
                      <span>{room.elementCount} elements</span>
                    </div>
                  </div>
                  <div className="room-join-hint">
                    Join <ArrowRight size={14} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default Dashboard;
