import React, { useRef, useState } from 'react';
import { useGlobalDrag } from '../hooks/useGlobalDrag';

interface VerticalFaderProps {
  label: string;
  shortLabel?: string;
  cc: number;
  value: number;
  savedValue?: number;
  defaultValue?: number;
  min?: number;
  max?: number;
  bipolar?: boolean;
  shiftedOnHw?: boolean;
  accent?: 'amber' | 'teal' | 'ivory' | 'nymphes';
  formatValue?: (value: number) => string;
  description?: string;
  hwFlashAt?: number;
  heightClass?: string;
  onChange: (value: number) => void;
}

const ACCENT_FILL: Record<'amber' | 'teal' | 'ivory' | 'nymphes', string> = {
  amber: 'bg-th-accent',
  teal: 'bg-th-accent-2',
  ivory: 'bg-th-ivory',
  nymphes: 'bg-th-accent',
};

const ACCENT_CAP_LINE: Record<'amber' | 'teal' | 'ivory' | 'nymphes', string> = {
  amber: 'bg-th-accent',
  teal: 'bg-th-accent-2',
  ivory: 'bg-th-cap-line-ivory',
  nymphes: 'bg-th-accent-2',
};

export const VerticalFader: React.FC<VerticalFaderProps> = ({
  label,
  shortLabel,
  cc,
  value,
  savedValue,
  defaultValue = 0,
  min = 0,
  max = 127,
  bipolar = false,
  shiftedOnHw = false,
  accent = 'amber',
  formatValue,
  description,
  hwFlashAt = 0,
  heightClass = 'h-40',
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<{
    startY: number;
    startVal: number;
    trackHeight: number;
    lastEmitted: number;
  } | null>(null);
  const lastDownRef = useRef<{ time: number; x: number; y: number }>({
    time: 0,
    x: 0,
    y: 0,
  });

  // Keep latest callbacks & bounds in refs so window drag listeners never read stale closures
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const boundsRef = useRef({ min, max });
  boundsRef.current = { min, max };

  const [isDragging, setIsDragging] = useState(false);

  const clampWith = (v: number, lo: number, hi: number) =>
    Math.max(lo, Math.min(hi, Math.round(v)));
  const clamp = (v: number) => clampWith(v, min, max);
  const resetValue = clamp(bipolar ? 64 : 0);
  const range = max - min || 1;
  const pct = ((value - min) / range) * 100;
  const savedPct =
    typeof savedValue === 'number' ? ((savedValue - min) / range) * 100 : null;
  const isModifiedFromSaved = typeof savedValue === 'number' && savedValue !== value;
  const isHwFlashing = hwFlashAt > 0;

  const globalDrag = useGlobalDrag({
    onMove: (e) => {
      const drag = draggingRef.current;
      if (!drag) return;
      const { min: lo, max: hi } = boundsRef.current;
      const span = hi - lo || 1;
      const deltaY = drag.startY - e.clientY;
      const divisor = e.shiftKey ? drag.trackHeight * 3 : drag.trackHeight;
      const next = clampWith(drag.startVal + (deltaY / (divisor || 1)) * span, lo, hi);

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

  const resetToZero = () => {
    globalDrag.stop();
    if (resetValue !== value) onChangeRef.current(resetValue);
  };

  const handleContainerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const now = performance.now();
    const prev = lastDownRef.current;
    const isDouble =
      e.detail === 2 ||
      (now - prev.time < 320 &&
        Math.abs(e.clientX - prev.x) < 12 &&
        Math.abs(e.clientY - prev.y) < 12);

    if (isDouble) {
      e.preventDefault();
      lastDownRef.current = { time: 0, x: 0, y: 0 };
      resetToZero();
      return;
    }

    lastDownRef.current = { time: now, x: e.clientX, y: e.clientY };
  };

  const handleHandlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    trackRef.current?.focus();

    const now = performance.now();
    const prev = lastDownRef.current;
    const isDouble =
      e.detail === 2 ||
      (now - prev.time < 320 &&
        Math.abs(e.clientX - prev.x) < 12 &&
        Math.abs(e.clientY - prev.y) < 12);

    if (isDouble) {
      lastDownRef.current = { time: 0, x: 0, y: 0 };
      resetToZero();
      return;
    }

    lastDownRef.current = { time: now, x: e.clientX, y: e.clientY };
    const rect = trackRef.current?.getBoundingClientRect();
    const trackHeight = rect && rect.height > 16 ? rect.height - 16 : 124;

    // Start global window drag — works smoothly at any speed & anywhere on screen
    draggingRef.current = {
      startY: e.clientY,
      startVal: value,
      trackHeight,
      lastEmitted: value,
    };
    setIsDragging(true);
    globalDrag.start('ns-resize');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 1;
    let next: number | null = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = clamp(value + step);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = clamp(value - step);
    else if (e.key === 'PageUp') next = clamp(value + 16);
    else if (e.key === 'PageDown') next = clamp(value - 16);
    else if (e.key === 'Home') next = min;
    else if (e.key === 'End') next = max;
    else if (e.key === 'Backspace' || e.key === 'Delete') next = resetValue;

    if (next !== null) {
      e.preventDefault();
      if (next !== value) onChange(next);
    }
  };

  void defaultValue;

  const fillStyle: React.CSSProperties = bipolar
    ? pct >= 50
      ? { bottom: '50%', height: `${pct - 50}%` }
      : { bottom: `${pct}%`, height: `${50 - pct}%` }
    : { bottom: '0%', height: `${pct}%` };

  const secondaryText = formatValue ? formatValue(value) : null;

  return (
    <div
      onPointerDown={handleContainerPointerDown}
      onDoubleClick={resetToZero}
      className="flex flex-col items-center select-none min-w-[40px] w-[42px]"
      title={
        description
          ? `${label} (CC ${cc}) — ${description}. Drag handle to adjust; double-click to set to ${resetValue}.`
          : `${label} (CC ${cc}). Drag handle to adjust; double-click to set to ${resetValue}.`
      }
    >
      {/* Top label */}
      <div className="flex flex-col items-center mb-2 h-7 justify-end">
        <span
          className={`font-fader text-[12px] tracking-[0.06em] font-semibold uppercase leading-none whitespace-nowrap transition-colors ${
            isHwFlashing
              ? 'text-th-accent'
              : shiftedOnHw
                ? 'text-th-ink-3'
                : 'text-th-ink'
          }`}
        >
          {shortLabel || label}
        </span>
        <span className="font-mono text-[10px] text-th-ink-dim leading-tight mt-0.5 tabular-nums">
          {cc}
        </span>
      </div>

      {/* Slotted Track & Cap */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={`${label} (CC ${cc})`}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={secondaryText ? `${value} (${secondaryText})` : `${value}`}
        onKeyDown={handleKeyDown}
        className={`relative w-10 ${heightClass} flex items-center justify-center cursor-default rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-th-accent touch-none`}
      >
        {/* Shared travel frame: 0% aligns with bottom tick & handle center, 100% with top tick & handle center */}
        <div className="absolute inset-y-2 inset-x-0 pointer-events-none">
          {/* Recessed vertical slot ending cleanly at the first and last tick */}
          <div className="absolute -inset-y-px left-1/2 -translate-x-1/2 w-1.5 rounded-full bg-th-slot border border-th-border-well" />

          {/* Calibrated horizontal scale ticks */}
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((tick) => {
            const isMajor = tick === 0 || tick === 4 || tick === 8;
            return (
              <div
                key={tick}
                style={{ top: `${tick * 12.5}%` }}
                className="absolute inset-x-1.5 -translate-y-1/2 flex justify-between items-center"
              >
                <span
                  className={`h-px ${
                    isMajor ? 'w-2 bg-th-tick-major' : 'w-1 bg-th-tick-minor'
                  }`}
                />
                <span
                  className={`h-px ${
                    isMajor ? 'w-2 bg-th-tick-major' : 'w-1 bg-th-tick-minor'
                  }`}
                />
              </div>
            );
          })}

          {/* Active fill aligned with exact handle travel */}
          <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-1 overflow-hidden rounded-full">
            <div
              style={fillStyle}
              className={`absolute inset-x-0 ${ACCENT_FILL[accent]} ${
                isDragging ? 'opacity-100' : 'opacity-85'
              }`}
            />
          </div>

          {/* Ghost marker for saved patch baseline */}
          {savedPct !== null && isModifiedFromSaved && (
            <div
              aria-hidden="true"
              style={{ bottom: `calc(${savedPct}% - 1px)` }}
              className="absolute left-1.5 right-1.5 h-[2px] bg-th-ghost/70"
            />
          )}

          {/* Fader handle */}
          <div
            onPointerDown={handleHandlePointerDown}
            style={{ bottom: `calc(${pct}% - 8px)`, boxShadow: 'var(--th-cap-shadow)' }}
            className={`absolute left-1/2 -translate-x-1/2 w-7 h-4 rounded-[2px] border flex items-center justify-center touch-none pointer-events-auto transition-[border-color,background-color] duration-100 ${
              isDragging
                ? 'cursor-grabbing bg-th-cap-drag border-th-accent'
                : isHwFlashing
                  ? 'cursor-grab hw-flash bg-th-cap-hover border-th-accent'
                  : 'cursor-grab bg-th-cap border-th-cap-border hover:bg-th-cap-hover'
            }`}
          >
            <div
              className={`w-4 h-[2px] rounded-full pointer-events-none ${
                isHwFlashing ? 'bg-th-accent' : ACCENT_CAP_LINE[accent]
              }`}
            />
          </div>
        </div>
      </div>

      {/* Numeric value readout */}
      <div className="flex flex-col items-center mt-2 h-8 justify-start">
        <span
          className={`font-mono text-[11px] font-medium tabular-nums leading-none ${
            isHwFlashing
              ? 'text-th-accent'
              : isModifiedFromSaved
                ? 'text-th-ink'
                : 'text-th-ink-3'
          }`}
        >
          {value}
        </span>
        {secondaryText ? (
          <span className="font-mono text-[9.5px] text-th-ink-dim leading-tight mt-0.5 whitespace-nowrap">
            {secondaryText}
          </span>
        ) : (
          <span className="font-sans text-[9.5px] text-th-ink-faint leading-tight mt-0.5 whitespace-nowrap">
            {shortLabel ? label : ''}
          </span>
        )}
      </div>
    </div>
  );
};
