import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { setTool, setColor, setStrokeWidth, setFontSize } from '../store/canvasSlice';
import {
  Pen, Square, Circle, Type, MousePointer2, Eraser,
  Undo2, Redo2, Trash2, Download, Minus, Plus, ArrowRight,
} from 'lucide-react';

const COLORS = [
  '#06D6A0', '#FFD166', '#EF476F', '#118AB2', '#ffffff',
  '#FF6B6B', '#4ECDC4', '#A8DADC', '#457B9D', '#E63946',
  '#F4A261', '#2A9D8F', '#E9C46A', '#264653', '#aaaaaa',
];

const ToolButton = ({ icon: Icon, label, active, onClick, danger }) => (
  <button
    className={`toolbar-btn ${active ? 'active' : ''} ${danger ? 'danger' : ''}`}
    onClick={onClick}
    title={label}
  >
    <Icon size={18} />
    <span className="sr-only">{label}</span>
  </button>
);

const Toolbar = ({ onUndo, onRedo, onClear, onExport, onExportSVG }) => {
  const dispatch = useDispatch();
  const { tool, color, strokeWidth, fontSize } = useSelector((s) => s.canvas);

  const tools = [
    { id: 'select', icon: MousePointer2, label: 'Select (V)' },
    { id: 'pen', icon: Pen, label: 'Pen (P)' },
    { id: 'eraser', icon: Eraser, label: 'Eraser (E)' },
    { id: 'rect', icon: Square, label: 'Rectangle (R)' },
    { id: 'circle', icon: Circle, label: 'Circle (C)' },
    { id: 'arrow', icon: ArrowRight, label: 'Arrow (A)' },
    { id: 'text', icon: Type, label: 'Text (T)' },
  ];

  return (
    <div className="toolbar">
      {/* Tools */}
      <div className="toolbar-section">
        <span className="toolbar-label">Tools</span>
        {tools.map(({ id, icon, label }) => (
          <ToolButton
            key={id}
            icon={icon}
            label={label}
            active={tool === id}
            onClick={() => dispatch(setTool(id))}
          />
        ))}
      </div>

      <div className="toolbar-divider" />

      {/* Colors */}
      <div className="toolbar-section">
        <span className="toolbar-label">Color</span>
        <div className="color-grid">
          {COLORS.map((c) => (
            <button
              key={c}
              className={`color-swatch ${color === c ? 'color-active' : ''}`}
              style={{ background: c }}
              onClick={() => dispatch(setColor(c))}
              title={c}
            />
          ))}
          <input
            type="color"
            value={color}
            onChange={(e) => dispatch(setColor(e.target.value))}
            className="color-picker-input"
            title="Custom color"
          />
        </div>
      </div>

      <div className="toolbar-divider" />

      {/* Stroke size */}
      <div className="toolbar-section">
        <span className="toolbar-label">Size</span>
        <div className="size-control">
          <button onClick={() => dispatch(setStrokeWidth(Math.max(1, strokeWidth - 1)))} className="size-btn">
            <Minus size={14} />
          </button>
          <span className="size-value">{strokeWidth}px</span>
          <button onClick={() => dispatch(setStrokeWidth(Math.min(50, strokeWidth + 1)))} className="size-btn">
            <Plus size={14} />
          </button>
        </div>
        <input
          type="range"
          min="1" max="50"
          value={strokeWidth}
          onChange={(e) => dispatch(setStrokeWidth(Number(e.target.value)))}
          className="size-slider"
        />
      </div>

      {/* Font size (when text tool active) */}
      {tool === 'text' && (
        <>
          <div className="toolbar-divider" />
          <div className="toolbar-section">
            <span className="toolbar-label">Font</span>
            <div className="size-control">
              <button onClick={() => dispatch(setFontSize(Math.max(8, fontSize - 2)))} className="size-btn">
                <Minus size={14} />
              </button>
              <span className="size-value">{fontSize}px</span>
              <button onClick={() => dispatch(setFontSize(Math.min(120, fontSize + 2)))} className="size-btn">
                <Plus size={14} />
              </button>
            </div>
          </div>
        </>
      )}

      <div className="toolbar-divider" />

      {/* Actions */}
      <div className="toolbar-section">
        <span className="toolbar-label">Actions</span>
        <ToolButton icon={Undo2} label="Undo (Ctrl+Z)" onClick={onUndo} />
        <ToolButton icon={Redo2} label="Redo (Ctrl+Y)" onClick={onRedo} />
        <ToolButton icon={Trash2} label="Clear Canvas" onClick={onClear} danger />
        <ToolButton icon={Download} label="Export PNG" onClick={onExport} />
      </div>
    </div>
  );
};

export default Toolbar;
