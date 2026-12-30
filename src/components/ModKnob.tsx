import React, { useRef, useState } from 'react';
import { useGlobalDrag } from '../hooks/useGlobalDrag';

interface ModKnobProps {
  label: string;
  fullLabel?: string;
  cc: number;
  value: number;
  hwFlashAt?: number;
  onChange: (value: number) => void;
}

const SIZE = 48;
const CX = SIZE / 2;
const CY = SIZE / 2;
const TRACK_R = 19;
const START_DEG = 135; // bottom-left
const SWEEP_DEG = 270; // ends at 405 (bottom-right)

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const sweep = endDeg - startDeg;
  if (sweep <= 0.1) return '';
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = sweep > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

const FULL_TRACK_PATH = describeArc(CX, CY, TRACK_R, START_DEG, START_DEG + SWEEP_DEG);

export const ModKnob: React.FC<ModKnobProps> = ({
  label,
  fullLabel,
  cc,
  value,
  hwFlashAt = 0,
  onChange,
}) => {
  const draggingRef = useRef<{
    startY: number;
    startVal: number;
    lastEmitted: number;
  } | null>(null);
  const lastDownRef = useRef<{ time: number; x: number; y: number }>({
    time: 0,
    x: 0,
    y: 0,
  });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [isDragging, setIsDragging] = useState(false);

  const isActive = value > 0;
  const isHwFlashing = hwFlashAt > 0;
  const norm = Math.max(0, Math.min(1, value / 127));
  const valueAngle = START_DEG + norm * SWEEP_DEG;
  const activeArcPath =
    norm > 0.004 ? describeArc(CX, CY, TRACK_R, START_DEG, valueAngle) : '';

  const pointerInner = polarToCartesian(CX, CY, 5.5, valueAngle);
  const pointerOuter = polarToCartesian(CX, CY, 12.2, valueAngle);

  const resetToZero = () => {
    if (value !== 0) onChange(0);
  };

  const globalDrag = useGlobalDrag({
    onMove: (e) => {
      const drag = draggingRef.current;
      if (!drag) return;
      const deltaY = drag.startY - e.clientY;
      const pixelsPerStep = e.shiftKey ? 4.2 : 1.35;
      const next = Math.max(0, Math.min(127, Math.round(drag.startVal + deltaY / pixelsPerStep)));
      if (next !== drag.lastEmitted) {
        drag.lastEmitted = next;
        onChangeRef.current(next);
      }
    },
    onStop: () => {
      if (!draggingRef.current) return;
      draggingRef.current = null;
      setIsDragging(false);
    },
  });

  const handleKnobPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();

    const now = performance.now();
    const prev = lastDownRef.current;
    if (now - prev.time < 340 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 10) {
      lastDownRef.current = { time: 0, x: 0, y: 0 };
      resetToZero();
      return;
    }
    lastDownRef.current = { time: now, x: e.clientX, y: e.clientY };

    e.currentTarget.focus();

    draggingRef.current = {
      startY: e.clientY,
      startVal: value,
      lastEmitted: value,
    };
    setIsDragging(true);
    globalDrag.start('ns-resize');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 1;
    let next: number | null = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = Math.min(127, value + step);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = Math.max(0, value - step);
    else if (e.key === 'Home' || e.key === 'Delete' || e.key === 'Backspace') next = 0;
    else if (e.key === 'End') next = 127;
    if (next !== null) {
      e.preventDefault();
      if (next !== value) onChange(next);
    }
  };

  const displayName = fullLabel ?? label;

  return (
    <div
      title={`${displayName} (CC ${cc}) — Drag vertically, Shift for fine tune, double-click to reset`}
      className={`flex flex-col items-center gap-0.5 px-1.5 py-2 rounded-sm border select-none transition-colors ${
        isHwFlashing
          ? 'hw-flash border-th-accent bg-th-raised'
          : isActive
            ? 'border-th-border-strong/55 bg-th-chrome'
            : 'border-th-border-sub/80 bg-th-ctrl/65 hover:border-th-border'
      }`}
    >
      <span
        className={`w-full text-center text-[10.5px] font-medium leading-tight truncate ${
          isHwFlashing ? 'text-th-accent' : isActive ? 'text-th-ink' : 'text-th-ink-3'
        }`}
      >
        {label}
      </span>

      <div
        role="slider"
        tabIndex={0}
        aria-label={`${displayName} modulation depth (CC ${cc})`}
        aria-valuemin={0}
        aria-valuemax={127}
        aria-valuenow={value}
        onPointerDown={handleKnobPointerDown}
        onKeyDown={handleKeyDown}
        className={`relative w-12 h-12 rounded-full outline-none focus-visible:ring-1 focus-visible:ring-th-accent touch-none ${
          isDragging ? 'cursor-ns-resize' : 'cursor-grab'
        }`}
      >
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="w-full h-full block" aria-hidden="true">
          {/* Background track arc */}
          <path
            d={FULL_TRACK_PATH}
            fill="none"
            stroke="var(--th-slot)"
            strokeWidth="3.2"
            strokeLinecap="round"
          />

          {/* Active modulation depth arc */}
          {activeArcPath && (
            <path
              d={activeArcPath}
              fill="none"
              stroke="var(--th-accent)"
              strokeWidth="3.2"
              strokeLinecap="round"
              opacity={isDragging || isHwFlashing ? 1 : 0.9}
            />
          )}

          {/* Tactile dial cap */}
          <circle
            cx={CX}
            cy={CY}
            r="13.5"
            fill={isDragging ? 'var(--th-raised)' : 'var(--th-elevated)'}
            stroke={
              isDragging || isHwFlashing
                ? 'var(--th-accent)'
                : isActive
                  ? 'var(--th-border-strong)'
                  : 'var(--th-border)'
            }
            strokeWidth="1.1"
          />

          {/* Position indicator notch */}
          <line
            x1={pointerInner.x}
            y1={pointerInner.y}
            x2={pointerOuter.x}
            y2={pointerOuter.y}
            stroke={
              isDragging || isHwFlashing
                ? 'var(--th-accent)'
                : isActive
                  ? 'var(--th-ink)'
                  : 'var(--th-ink-muted)'
            }
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <div className="flex items-center justify-center gap-1.5 leading-none">
        <button
          type="button"
          onClick={resetToZero}
          title="Click to reset depth to 0"
          className={`font-mono text-[10.5px] tabular-nums cursor-pointer hover:text-th-accent transition-colors ${
            isHwFlashing
              ? 'text-th-accent font-semibold'
              : isActive
                ? 'text-th-ink font-medium'
                : 'text-th-ink-dim'
          }`}
        >
          {value}
        </button>
        <span className="font-mono text-[8.5px] text-th-ink-faint tabular-nums">
          {cc}
        </span>
      </div>
    </div>
  );
};
