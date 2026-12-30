import React, { useCallback, useEffect, useId, useRef } from 'react';
import { useGlobalDrag } from '../hooks/useGlobalDrag';

interface SynthWheelProps {
  value: number;
  onChange: (value: number) => void;
  label?: string;
  ariaLabel?: string;
  min?: number;
  max?: number;
  defaultValue?: number;
  springReturn?: boolean;
  wheelStep?: number;
  fineWheelStep?: number;
  formatValue?: (value: number) => string;
  formatTitle?: (value: number) => string;
}

const TRACK_PAD_Y = 18; // Top/bottom padding inside the SVG wheel slot
const SVG_W = 36;
const SVG_H = 212;
const WHEEL_CENTER_Y = SVG_H / 2;
const WHEEL_HALF_H = SVG_H / 2 - 8;
// Total rotation sweep from bottom (-maxAngle) to top (+maxAngle) in radians
const MAX_INDICATOR_ANGLE = 1.08; // ~62 degrees each way for convincing 3D curvature
const RIB_COUNT = 22;

const SynthWheel: React.FC<SynthWheelProps> = ({
  value,
  onChange,
  label = 'Mod',
  ariaLabel = 'Modulation Wheel (CC 1)',
  min = 0,
  max = 127,
  defaultValue = 0,
  springReturn = false,
  wheelStep = 4,
  fineWheelStep = 1,
  formatValue = (v) => String(v),
  formatTitle = (v) => `Mod Wheel (CC 1): ${v} — drag vertically, scroll to fine-tune, double-click to reset`,
}) => {
  const uid = useId().replace(/:/g, '');
  const wellId = `${uid}-well`;
  const cylVId = `${uid}-cv`;
  const cylHId = `${uid}-ch`;
  const glowId = `${uid}-glow`;
  const clipId = `${uid}-clip`;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const clamp = useCallback(
    (v: number) => Math.max(min, Math.min(max, Math.round(v))),
    [min, max]
  );

  const updateFromClientY = useCallback(
    (clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.height <= 0) return;
      const scaleY = rect.height / SVG_H;
      const padPx = TRACK_PAD_Y * scaleY;
      const usable = Math.max(1, rect.height - padPx * 2);
      const ratio = 1 - Math.max(0, Math.min(1, (clientY - (rect.top + padPx)) / usable));
      const next = clamp(min + ratio * (max - min));
      if (next !== valueRef.current) {
        valueRef.current = next;
        onChangeRef.current(next);
      }
    },
    [clamp, min, max]
  );

  const globalDrag = useGlobalDrag({
    onMove: (e) => {
      updateFromClientY(e.clientY);
    },
    onStop: () => {
      if (springReturn && valueRef.current !== defaultValue) {
        valueRef.current = defaultValue;
        onChangeRef.current(defaultValue);
      }
    },
  });

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    updateFromClientY(e.clientY);
    globalDrag.start('ns-resize');
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const step = e.shiftKey ? fineWheelStep : wheelStep;
      const dir = e.deltaY < 0 ? 1 : -1;
      const next = clamp(valueRef.current + dir * step);
      if (next !== valueRef.current) {
        valueRef.current = next;
        onChangeRef.current(next);
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, [clamp, wheelStep, fineWheelStep]);

  // Normalized wheel position: 0 (bottom) -> 1 (top)
  const norm = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
  // Angle on cylinder surface: +MAX at bottom (min), -MAX at top (max)
  const indicatorAngle = (0.5 - norm) * 2 * MAX_INDICATOR_ANGLE;
  const indicatorY = WHEEL_CENTER_Y + Math.sin(indicatorAngle) * WHEEL_HALF_H;
  const indicatorDepth = Math.cos(indicatorAngle); // 1 at front center, smaller toward top/bottom

  // Compute rotating knurled ribs across the visible front hemisphere of the wheel
  const ribSpacing = (Math.PI * 1.15) / RIB_COUNT;
  const phase = ((0.5 - norm) * 2 * MAX_INDICATOR_ANGLE) % ribSpacing;
  const ribs: Array<{ y: number; depth: number; key: number }> = [];
  for (let i = -RIB_COUNT; i <= RIB_COUNT; i++) {
    const a = i * ribSpacing + phase;
    if (a < -1.44 || a > 1.44) continue;
    const y = WHEEL_CENTER_Y + Math.sin(a) * WHEEL_HALF_H;
    const depth = Math.cos(a);
    if (depth > 0.12) {
      ribs.push({ y, depth, key: i });
    }
  }

  return (
    <div
      ref={containerRef}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      onDoubleClick={() => {
        valueRef.current = defaultValue;
        onChange(defaultValue);
      }}
      title={formatTitle(value)}
      className="w-[52px] h-[270px] shrink-0 rounded-sm border border-th-border bg-th-ctrl flex flex-col items-center justify-between py-2 select-none"
    >
      <span className="font-fader text-[10px] font-semibold tracking-wider text-th-ink-muted uppercase leading-none">
        {label}
      </span>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        onPointerDown={handlePointerDown}
        className="w-[36px] h-[212px] cursor-ns-resize touch-none"
      >
        <defs>
          {/* Recessed slot background */}
          <linearGradient id={wellId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--th-wheel-well-edge)" />
            <stop offset="50%" stopColor="var(--th-wheel-well-mid)" />
            <stop offset="100%" stopColor="var(--th-wheel-well-edge)" />
          </linearGradient>

          {/* 3D cylindrical rubberized wheel shading */}
          <linearGradient id={cylVId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--th-wheel-cyl-0)" />
            <stop offset="18%" stopColor="var(--th-wheel-cyl-1)" />
            <stop offset="42%" stopColor="var(--th-wheel-cyl-2)" />
            <stop offset="50%" stopColor="var(--th-wheel-cyl-3)" />
            <stop offset="62%" stopColor="var(--th-wheel-cyl-4)" />
            <stop offset="84%" stopColor="var(--th-wheel-cyl-5)" />
            <stop offset="100%" stopColor="var(--th-wheel-cyl-6)" />
          </linearGradient>

          {/* Subtle horizontal curvature shading across wheel width */}
          <linearGradient id={cylHId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--th-wheel-side-shade)" />
            <stop offset="22%" stopColor="rgba(255,255,255,0.06)" />
            <stop offset="50%" stopColor="rgba(255,255,255,0.09)" />
            <stop offset="78%" stopColor="rgba(255,255,255,0.02)" />
            <stop offset="100%" stopColor="var(--th-wheel-side-shade-r)" />
          </linearGradient>

          {/* Accent glow for the recessed indicator notch */}
          <linearGradient id={glowId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--th-accent)" />
            <stop offset="50%" stopColor="var(--th-ink)" />
            <stop offset="100%" stopColor="var(--th-accent)" />
          </linearGradient>

          <clipPath id={clipId}>
            <rect x="7" y="8" width="22" height={SVG_H - 16} rx="3" />
          </clipPath>
        </defs>

        {/* Side reference ticks (0%, 25%, 50%, 75%, 100%) */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = TRACK_PAD_Y + (1 - t) * (SVG_H - TRACK_PAD_Y * 2);
          const isMajor = t === 0 || t === 0.5 || t === 1;
          return (
            <g key={t}>
              <line
                x1={isMajor ? 1 : 2.5}
                x2={4.5}
                y1={y}
                y2={y}
                stroke={isMajor ? 'var(--th-tick-major)' : 'var(--th-tick-minor)'}
                strokeWidth={isMajor ? 1 : 0.75}
              />
              <line
                x1={SVG_W - 4.5}
                x2={isMajor ? SVG_W - 1 : SVG_W - 2.5}
                y1={y}
                y2={y}
                stroke={isMajor ? 'var(--th-tick-major)' : 'var(--th-tick-minor)'}
                strokeWidth={isMajor ? 1 : 0.75}
              />
            </g>
          );
        })}

        {/* Recessed housing slot bezel */}
        <rect
          x="5.5"
          y="6.5"
          width="25"
          height={SVG_H - 13}
          rx="4"
          fill={`url(#${wellId})`}
          stroke="var(--th-border-well)"
          strokeWidth="1"
        />

        {/* Cylindrical synth wheel */}
        <g clipPath={`url(#${clipId})`}>
          <rect
            x="7"
            y="8"
            width="22"
            height={SVG_H - 16}
            rx="3"
            fill={`url(#${cylVId})`}
          />

          {/* Rotating knurled grip ribs */}
          {ribs.map(({ y, depth, key }) => {
            const thickness = 0.6 + depth * 1.1;
            const darkOpacity = 0.25 + depth * 0.45;
            const hiOpacity = 0.03 + depth * 0.14;
            return (
              <g key={key}>
                <line
                  x1="7.5"
                  x2="28.5"
                  y1={y}
                  y2={y}
                  stroke="var(--th-wheel-groove)"
                  strokeOpacity={darkOpacity}
                  strokeWidth={thickness}
                />
                <line
                  x1="8"
                  x2="28"
                  y1={y + thickness * 0.7}
                  y2={y + thickness * 0.7}
                  stroke="var(--th-wheel-hi)"
                  strokeOpacity={hiOpacity}
                  strokeWidth={0.6}
                />
              </g>
            );
          })}

          {/* Horizontal curvature overlay so sides recede cleanly */}
          <rect
            x="7"
            y="8"
            width="22"
            height={SVG_H - 16}
            rx="3"
            fill={`url(#${cylHId})`}
          />

          {/* Rotating accent recessed indicator notch */}
          <g>
            <rect
              x="7.2"
              y={indicatorY - (5.5 + indicatorDepth * 3.5) / 2}
              width="21.6"
              height={5.5 + indicatorDepth * 3.5}
              rx="1.2"
              fill="var(--th-wheel-notch-bg)"
              opacity={0.85}
            />
            <rect
              x="8"
              y={indicatorY - (4 + indicatorDepth * 2.8) / 2}
              width="20"
              height={4 + indicatorDepth * 2.8}
              rx="1"
              fill={`url(#${glowId})`}
              opacity={0.82 + indicatorDepth * 0.18}
            />
            <line
              x1="8.8"
              x2="27.2"
              y1={indicatorY}
              y2={indicatorY}
              stroke="#fff3e3"
              strokeWidth={1}
              strokeOpacity={0.45 + indicatorDepth * 0.45}
            />
          </g>

          {/* Top & bottom inner slot vignette */}
          <rect x="7" y="8" width="22" height="14" fill="var(--th-wheel-vignette)" />
          <rect x="7" y={SVG_H - 22} width="22" height="14" fill="var(--th-wheel-vignette)" />
        </g>

        {/* Crisp inner bevel rim */}
        <rect
          x="7"
          y="8"
          width="22"
          height={SVG_H - 16}
          rx="3"
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="0.75"
        />
      </svg>

      <span className="font-mono text-[10px] font-medium text-th-ink-2 tabular-nums leading-none">
        {formatValue(value)}
      </span>
    </div>
  );
};

interface WheelProps {
  value: number;
  onChange: (value: number) => void;
}

export const ModWheel: React.FC<WheelProps> = ({ value, onChange }) => (
  <SynthWheel value={value} onChange={onChange} />
);

function formatPitchPercent(raw14: number): string {
  const pct = Math.max(-100, Math.min(100, Math.round(((raw14 - 8192) / 8192) * 100)));
  if (pct > 0) return `+${pct}`;
  return `${pct}`;
}

export const PitchWheel: React.FC<WheelProps> = ({ value, onChange }) => (
  <SynthWheel
    value={value}
    onChange={onChange}
    label="Pitch"
    ariaLabel="Pitch Bend Wheel (14-bit MIDI)"
    min={0}
    max={16383}
    defaultValue={8192}
    springReturn
    wheelStep={512}
    fineWheelStep={128}
    formatValue={formatPitchPercent}
    formatTitle={(v) =>
      `Pitch Bend: ${v - 8192} (14-bit: ${v}) — drag to bend (springs back to center), scroll to offset, double-click to center`
    }
  />
);
