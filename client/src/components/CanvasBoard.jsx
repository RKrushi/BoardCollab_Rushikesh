import React, { useRef, useState, useCallback, useEffect, useMemo } from 'react';
import { Stage, Layer, Line, Rect, Circle, Text, Arrow, Transformer } from 'react-konva';
import { useDispatch, useSelector } from 'react-redux';
import { v4 as uuidv4 } from 'uuid';
import { useSocket } from '../hooks/useSocket';
import { applyOperation } from '../store/canvasSlice';

const CANVAS_WIDTH = 3000;
const CANVAS_HEIGHT = 2000;

// Cursor overlay for remote users
const RemoteCursor = ({ cursor }) => (
  <div
    className="remote-cursor"
    style={{
      position: 'absolute',
      left: cursor.x,
      top: cursor.y,
      pointerEvents: 'none',
      zIndex: 1000,
      transform: 'translate(-2px, -2px)',
    }}
  >
    <svg width="20" height="20" viewBox="0 0 24 24">
      <path d="M0 0L0 20L6 14L11 24L13 23L8 13L16 13Z" fill={cursor.color || '#FF6B6B'} />
    </svg>
    <span
      style={{
        background: cursor.color || '#FF6B6B',
        color: '#fff',
        fontSize: '11px',
        padding: '2px 5px',
        borderRadius: '3px',
        whiteSpace: 'nowrap',
        marginLeft: '4px',
        fontFamily: 'Inter, sans-serif',
      }}
    >
      {cursor.username}
    </span>
  </div>
);

// Memoized element renderer to avoid unnecessary re-renders
const CanvasElement = React.memo(({ element, isSelected, onSelect, onDragEnd, onTransformEnd }) => {
  const { id, type, data } = element;
  const commonProps = {
    key: id,
    id,
    draggable: true,
    onClick: () => onSelect(id),
    onDragEnd: (e) => onDragEnd(id, e.target.x(), e.target.y()),
    onTransformEnd: (e) => onTransformEnd(id, e),
    opacity: data.opacity ?? 1,
  };

  switch (type) {
    case 'stroke':
      return (
        <Line
          {...commonProps}
          points={data.points || []}
          stroke={data.stroke || '#fff'}
          strokeWidth={data.strokeWidth || 3}
          tension={0.5}
          lineCap="round"
          lineJoin="round"
          globalCompositeOperation={data.eraser ? 'destination-out' : 'source-over'}
        />
      );

    case 'rect':
      return (
        <Rect
          {...commonProps}
          x={data.x} y={data.y}
          width={data.width} height={data.height}
          fill={data.fill || 'transparent'}
          stroke={data.stroke || '#06D6A0'}
          strokeWidth={data.strokeWidth || 2}
          cornerRadius={data.cornerRadius || 0}
        />
      );

    case 'circle':
      return (
        <Circle
          {...commonProps}
          x={data.x} y={data.y}
          radius={data.radius || 50}
          fill={data.fill || 'transparent'}
          stroke={data.stroke || '#FFD166'}
          strokeWidth={data.strokeWidth || 2}
        />
      );

    case 'text':
      return (
        <Text
          {...commonProps}
          x={data.x} y={data.y}
          text={data.text || 'Text'}
          fontSize={data.fontSize || 18}
          fill={data.fill || '#ffffff'}
          fontFamily="Inter, sans-serif"
          fontStyle={data.bold ? 'bold' : 'normal'}
        />
      );

    case 'arrow':
      return (
        <Arrow
          {...commonProps}
          points={data.points || [0, 0, 100, 100]}
          stroke={data.stroke || '#EF476F'}
          strokeWidth={data.strokeWidth || 2}
          fill={data.stroke || '#EF476F'}
        />
      );

    default:
      return null;
  }
});

const CanvasBoard = ({ roomId }) => {
  const dispatch = useDispatch();
  const { elements, tool, color, strokeWidth, fontSize, cursors, roomInfo } = useSelector((s) => s.canvas);
  const { emitOperation, emitCursorMove, emitUndo, emitRedo, emitClearCanvas } = useSocket(roomId);

  const stageRef = useRef(null);
  const layerRef = useRef(null);
  const transformerRef = useRef(null);
  const containerRef = useRef(null);

  const [isDrawing, setIsDrawing] = useState(false);
  const [currentStroke, setCurrentStroke] = useState(null);
  const [startPos, setStartPos] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [stageSize, setStageSize] = useState({ width: 800, height: 600 });
  const [stageScale, setStageScale] = useState(1);
  const [stagePos, setStagePos] = useState({ x: 0, y: 0 });
  const [textInput, setTextInput] = useState(null); // { x, y }
  const [textValue, setTextValue] = useState('');

  // Viewport - virtualize by only rendering elements in view
  const visibleElements = useMemo(() => {
    if (elements.length < 500) return elements; // No virtualization needed below 500
    // Simple viewport clipping
    const vpLeft = -stagePos.x / stageScale;
    const vpTop = -stagePos.y / stageScale;
    const vpRight = vpLeft + stageSize.width / stageScale + 200;
    const vpBottom = vpTop + stageSize.height / stageScale + 200;

    return elements.filter((el) => {
      if (!el.data) return true;
      const { x = 0, y = 0, width = 200, height = 200, radius = 50 } = el.data;
      if (el.type === 'stroke') return true; // strokes are complex, always show
      return x < vpRight && y < vpBottom && (x + (width || radius * 2)) > vpLeft && (y + (height || radius * 2)) > vpTop;
    });
  }, [elements, stagePos, stageScale, stageSize]);

  // Responsive stage size
  useEffect(() => {
    const update = () => {
      if (containerRef.current) {
        setStageSize({
          width: containerRef.current.offsetWidth,
          height: containerRef.current.offsetHeight,
        });
      }
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) { e.preventDefault(); emitUndo(); }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); emitRedo(); }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedId) handleDeleteSelected();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedId, emitUndo, emitRedo]);

  // Sync transformer with selection
  useEffect(() => {
    if (selectedId && transformerRef.current && layerRef.current) {
      const node = layerRef.current.findOne(`#${selectedId}`);
      if (node) {
        transformerRef.current.nodes([node]);
        transformerRef.current.getLayer().batchDraw();
      }
    } else if (transformerRef.current) {
      transformerRef.current.nodes([]);
    }
  }, [selectedId]);

  const getPointerPos = useCallback(() => {
    const stage = stageRef.current;
    const pos = stage.getPointerPosition();
    return {
      x: (pos.x - stage.x()) / stageScale,
      y: (pos.y - stage.y()) / stageScale,
    };
  }, [stageScale]);

  // ── Mouse/touch event handlers ─────────────────────────────────────────
  const handleMouseDown = useCallback((e) => {
    if (e.target === stageRef.current && tool !== 'select') {
      setSelectedId(null);
    }

    const pos = getPointerPos();

    if (tool === 'pen' || tool === 'eraser') {
      const id = uuidv4();
      setCurrentStroke({ id, points: [pos.x, pos.y] });
      setIsDrawing(true);
    } else if (tool === 'rect' || tool === 'circle' || tool === 'arrow') {
      setStartPos(pos);
      setIsDrawing(true);
    } else if (tool === 'text') {
      setTextInput(pos);
      setTextValue('');
    }
  }, [tool, getPointerPos]);

  const handleMouseMove = useCallback((e) => {
    const pos = getPointerPos();
    emitCursorMove(pos.x, pos.y);

    if (!isDrawing) return;

    if (tool === 'pen' || tool === 'eraser') {
      setCurrentStroke((prev) => ({
        ...prev,
        points: [...prev.points, pos.x, pos.y],
      }));
    }
  }, [isDrawing, tool, getPointerPos, emitCursorMove]);

  const handleMouseUp = useCallback(() => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const pos = getPointerPos();

    if ((tool === 'pen' || tool === 'eraser') && currentStroke) {
      const op = {
        type: 'add',
        elementId: currentStroke.id,
        elementType: 'stroke',
        data: {
          points: currentStroke.points,
          stroke: tool === 'eraser' ? '#1a1a2e' : color,
          strokeWidth: tool === 'eraser' ? strokeWidth * 3 : strokeWidth,
          eraser: tool === 'eraser',
          opacity: 1,
        },
      };
      emitOperation(op);
      setCurrentStroke(null);
    } else if (tool === 'rect' && startPos) {
      const id = uuidv4();
      const op = {
        type: 'add',
        elementId: id,
        elementType: 'rect',
        data: {
          x: Math.min(startPos.x, pos.x),
          y: Math.min(startPos.y, pos.y),
          width: Math.abs(pos.x - startPos.x) || 10,
          height: Math.abs(pos.y - startPos.y) || 10,
          fill: 'transparent',
          stroke: color,
          strokeWidth,
        },
      };
      emitOperation(op);
      setStartPos(null);
    } else if (tool === 'circle' && startPos) {
      const id = uuidv4();
      const dx = pos.x - startPos.x;
      const dy = pos.y - startPos.y;
      const radius = Math.max(Math.sqrt(dx * dx + dy * dy), 5);
      const op = {
        type: 'add',
        elementId: id,
        elementType: 'circle',
        data: {
          x: startPos.x,
          y: startPos.y,
          radius,
          fill: 'transparent',
          stroke: color,
          strokeWidth,
        },
      };
      emitOperation(op);
      setStartPos(null);
    } else if (tool === 'arrow' && startPos) {
      const id = uuidv4();
      const op = {
        type: 'add',
        elementId: id,
        elementType: 'arrow',
        data: {
          points: [startPos.x, startPos.y, pos.x, pos.y],
          stroke: color,
          strokeWidth,
        },
      };
      emitOperation(op);
      setStartPos(null);
    }
  }, [isDrawing, tool, currentStroke, startPos, color, strokeWidth, getPointerPos, emitOperation]);

  const handleSelect = useCallback((id) => {
    if (tool === 'select') setSelectedId(id);
  }, [tool]);

  const handleDragEnd = useCallback((id, x, y) => {
    const element = elements.find((e) => e.id === id);
    const op = {
      type: 'move',
      elementId: id,
      data: { x, y },
      previousX: element?.data?.x,
      previousY: element?.data?.y,
    };
    emitOperation(op);
  }, [elements, emitOperation]);

  const handleTransformEnd = useCallback((id, e) => {
    const node = e.target;
    const op = {
      type: 'update',
      elementId: id,
      data: {
        x: node.x(),
        y: node.y(),
        width: node.width() * node.scaleX(),
        height: node.height() * node.scaleY(),
        scaleX: 1,
        scaleY: 1,
        rotation: node.rotation(),
      },
    };
    node.scaleX(1);
    node.scaleY(1);
    emitOperation(op);
  }, [emitOperation]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedId) return;
    const op = { type: 'delete', elementId: selectedId };
    emitOperation(op);
    setSelectedId(null);
  }, [selectedId, emitOperation]);

  // Text input submit
  const handleTextSubmit = useCallback(() => {
    if (!textValue.trim() || !textInput) return;
    const id = uuidv4();
    const op = {
      type: 'add',
      elementId: id,
      elementType: 'text',
      data: {
        x: textInput.x,
        y: textInput.y,
        text: textValue,
        fontSize,
        fill: color,
      },
    };
    emitOperation(op);
    setTextInput(null);
    setTextValue('');
  }, [textValue, textInput, fontSize, color, emitOperation]);

  // Zoom with mousewheel
  const handleWheel = useCallback((e) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    const oldScale = stageScale;
    const pointer = stage.getPointerPosition();
    const scaleBy = 1.05;
    const newScale = e.evt.deltaY < 0
      ? Math.min(oldScale * scaleBy, 5)
      : Math.max(oldScale / scaleBy, 0.1);

    const mousePointTo = {
      x: (pointer.x - stage.x()) / oldScale,
      y: (pointer.y - stage.y()) / oldScale,
    };

    setStageScale(newScale);
    setStagePos({
      x: pointer.x - mousePointTo.x * newScale,
      y: pointer.y - mousePointTo.y * newScale,
    });
  }, [stageScale]);

  // Export canvas as PNG
  const exportPNG = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const uri = stage.toDataURL({ pixelRatio: 2 });
    const link = document.createElement('a');
    link.download = `boardcollab-${roomId || 'canvas'}-${Date.now()}.png`;
    link.href = uri;
    link.click();
  }, [roomId]);

  // Render preview shape while drawing
  const renderPreview = () => {
    if (!isDrawing) return null;
    const stage = stageRef.current;
    if (!stage) return null;
    const pos = stage.getPointerPosition();
    if (!pos) return null;
    const curPos = {
      x: (pos.x - stage.x()) / stageScale,
      y: (pos.y - stage.y()) / stageScale,
    };

    if (tool === 'rect' && startPos) {
      return (
        <Rect
          x={Math.min(startPos.x, curPos.x)}
          y={Math.min(startPos.y, curPos.y)}
          width={Math.abs(curPos.x - startPos.x)}
          height={Math.abs(curPos.y - startPos.y)}
          fill="transparent"
          stroke={color}
          strokeWidth={strokeWidth}
          dash={[5, 5]}
          opacity={0.7}
        />
      );
    }
    if (tool === 'circle' && startPos) {
      const dx = curPos.x - startPos.x;
      const dy = curPos.y - startPos.y;
      const radius = Math.sqrt(dx * dx + dy * dy);
      return (
        <Circle
          x={startPos.x} y={startPos.y}
          radius={radius}
          fill="transparent"
          stroke={color}
          strokeWidth={strokeWidth}
          dash={[5, 5]}
          opacity={0.7}
        />
      );
    }
    if (tool === 'arrow' && startPos) {
      return (
        <Arrow
          points={[startPos.x, startPos.y, curPos.x, curPos.y]}
          stroke={color}
          strokeWidth={strokeWidth}
          fill={color}
          dash={[5, 5]}
          opacity={0.7}
        />
      );
    }
    return null;
  };

  const bgColor = roomInfo?.backgroundColor || '#1a1a2e';

  return (
    <div ref={containerRef} className="canvas-container" style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: bgColor }}>
      {/* Remote cursors overlay */}
      {Object.entries(cursors).map(([sid, cursor]) => (
        <RemoteCursor key={sid} cursor={cursor} />
      ))}

      {/* Text input overlay */}
      {textInput && (
        <div style={{
          position: 'absolute',
          left: (textInput.x * stageScale + stagePos.x),
          top: (textInput.y * stageScale + stagePos.y),
          zIndex: 500,
        }}>
          <input
            autoFocus
            value={textValue}
            onChange={(e) => setTextValue(e.target.value)}
            onBlur={handleTextSubmit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleTextSubmit();
              if (e.key === 'Escape') { setTextInput(null); setTextValue(''); }
            }}
            style={{
              background: 'transparent',
              border: '1px dashed ' + color,
              color: color,
              fontSize: fontSize * stageScale + 'px',
              fontFamily: 'Inter, sans-serif',
              outline: 'none',
              minWidth: '100px',
              padding: '2px',
            }}
            placeholder="Type here…"
          />
        </div>
      )}

      <Stage
        ref={stageRef}
        width={stageSize.width}
        height={stageSize.height}
        x={stagePos.x}
        y={stagePos.y}
        scaleX={stageScale}
        scaleY={stageScale}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onTouchStart={handleMouseDown}
        onTouchMove={handleMouseMove}
        onTouchEnd={handleMouseUp}
        onWheel={handleWheel}
        style={{ cursor: tool === 'pen' ? 'crosshair' : tool === 'eraser' ? 'cell' : tool === 'text' ? 'text' : 'default' }}
      >
        <Layer ref={layerRef}>
          {/* Render persisted elements */}
          {visibleElements.map((el) => (
            <CanvasElement
              key={el.id}
              element={el}
              isSelected={selectedId === el.id}
              onSelect={handleSelect}
              onDragEnd={handleDragEnd}
              onTransformEnd={handleTransformEnd}
            />
          ))}

          {/* Current in-progress stroke */}
          {currentStroke && (
            <Line
              points={currentStroke.points}
              stroke={tool === 'eraser' ? '#1a1a2e' : color}
              strokeWidth={tool === 'eraser' ? strokeWidth * 3 : strokeWidth}
              tension={0.5}
              lineCap="round"
              lineJoin="round"
              globalCompositeOperation={tool === 'eraser' ? 'destination-out' : 'source-over'}
            />
          )}

          {/* Shape preview while dragging */}
          {renderPreview()}

          {/* Transformer for selected shapes */}
          <Transformer
            ref={transformerRef}
            boundBoxFunc={(oldBox, newBox) => {
              if (newBox.width < 5 || newBox.height < 5) return oldBox;
              return newBox;
            }}
            borderStroke="#06D6A0"
            anchorStroke="#06D6A0"
            anchorFill="#fff"
          />
        </Layer>
      </Stage>

      {/* Export button exposed via window for Toolbar */}
      <div style={{ display: 'none' }} id="canvas-export-fn" data-export={JSON.stringify({ fn: 'exportPNG' })} />
    </div>
  );
};

// Expose export & clear functions
export { CanvasBoard as default };
