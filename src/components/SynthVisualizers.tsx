import React, { useId, useMemo } from 'react';
import { ThemeId } from './ThemeSwatch';

interface EnvelopeCurveProps {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  color: string;
}

export const EnvelopeCurve: React.FC<EnvelopeCurveProps> = ({
  attack,
  decay,
  sustain,
  release,
  color,
}) => {
  const path = useMemo(() => {
    const w = 180;
    const h = 48;
    const padX = 6;
    const topPad = 6;
    const bottomY = h;
    const innerW = w - padX * 2;
    const innerH = bottomY - topPad;

    const aSeg = Math.max(4, (attack / 127) * (innerW * 0.28));
    const dSeg = Math.max(4, (decay / 127) * (innerW * 0.28));
    const rSeg = Math.max(4, (release / 127) * (innerW * 0.28));
    const sY = topPad + (1 - sustain / 127) * innerH;

    const x0 = padX;
    const y0 = bottomY;
    const x1 = x0 + aSeg;
    const y1 = topPad;
    const x2 = x1 + dSeg;
    const y2 = sY;
    const x3 = Math.max(x2 + 10, w - padX - rSeg);
    const y3 = sY;
    const x4 = w - padX;
    const y4 = bottomY;

    const line = `M ${x0} ${y0} L ${x1} ${y1} Q ${x1 + dSeg * 0.3} ${y2} ${x2} ${y2} L ${x3} ${y3} Q ${x3 + rSeg * 0.35} ${y4} ${x4} ${y4}`;
    const fill = `${line} L ${x0} ${y0} Z`;
    return { line, fill, points: [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
      { x: x3, y: y3 },
    ]};
  }, [attack, decay, sustain, release]);

  return (
    <svg
      viewBox="0 0 180 48"
      className="block w-full h-12 rounded-sm bg-th-well border border-th-border-well"
      aria-hidden="true"
    >
      <line x1="0" y1="24" x2="180" y2="24" stroke="var(--th-grid-line)" strokeWidth="1" />
      <path d={path.fill} fill={color} fillOpacity="0.12" />
      <path
        d={path.line}
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {path.points.map((pt, idx) => (
        <circle key={idx} cx={pt.x} cy={pt.y} r="2" fill={color} />
      ))}
    </svg>
  );
};

interface FilterCurveProps {
  lpfCutoff: number;
  lpfRes: number;
  hpfCutoff: number;
}

export const FilterCurve: React.FC<FilterCurveProps> = ({
  lpfCutoff,
  lpfRes,
  hpfCutoff,
}) => {
  const { line, fill, zeroDbY, gridXs } = useMemo(() => {
    const w = 272;
    const h = 48;
    const topPad = 3;
    const bottomPad = 2;
    const usableH = h - topPad - bottomPad;
    const samples = 180;

    // Logarithmic frequency axis: 20 Hz .. 20 kHz (3 decades)
    const fMin = 20;
    const fMax = 20000;
    const logRatio = Math.log(fMax / fMin);
    const freqAt = (t: number) => fMin * Math.exp(t * logRatio);
    const xForFreq = (f: number) => (Math.log(f / fMin) / logRatio) * w;

    // dB vertical scale: -36 dB .. +18 dB (0 dB reference line cleanly positioned)
    const dbMin = -36;
    const dbMax = 18;
    const dbSpan = dbMax - dbMin;
    const yForDb = (db: number) => {
      const clampedDb = Math.max(dbMin, Math.min(dbMax, db));
      return topPad + ((dbMax - clampedDb) / dbSpan) * usableH;
    };

    // Map MIDI 0..127 cutoffs logarithmically to real synth frequencies
    const lpfFreq = 35 * Math.pow(18000 / 35, lpfCutoff / 127);
    const hpfFreq = 18 * Math.pow(4000 / 18, hpfCutoff / 127);

    // 4-pole resonant ladder feedback k (0..3.25; k=4 is self-oscillation)
    // Peak at k=3.25 is (1+3.25)/(4-3.25) = 5.67x ≈ +15.1 dB (cleanly below +18 dB top)
    const qNorm = Math.max(0, Math.min(1, lpfRes / 127));
    const k = Math.pow(qNorm, 0.72) * 3.25;

    const coords: Array<[number, number]> = [];
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const f = freqAt(t);

      // True 4-pole (24 dB/oct) resonant ladder LPF: H(jr) = (1+k) / ((1+jr)^4 + k)
      const r = f / lpfFreq;
      const r2 = r * r;
      const r3 = r2 * r;
      const r4 = r2 * r2;
      const real = 1 + k - 6 * r2 + r4;
      const imag = 4 * r - 4 * r3;
      const lpfMag = (1 + k) / Math.sqrt(real * real + imag * imag);

      // True 1-pole (6 dB/oct) HPF: |H(jr)| = 1 / sqrt(1 + (fc / f)^2)
      let hpfMag = 1;
      if (hpfCutoff > 1) {
        const rh = hpfFreq / f;
        hpfMag = 1 / Math.sqrt(1 + rh * rh);
      }

      const totalMag = Math.max(1e-4, lpfMag * hpfMag);
      const db = 20 * Math.log10(totalMag);
      coords.push([t * w, yForDb(db)]);
    }

    const linePath = coords
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`)
      .join(' ');
    const fillPath = `${linePath} L ${w} ${h} L 0 ${h} Z`;
    return {
      line: linePath,
      fill: fillPath,
      zeroDbY: yForDb(0),
      gridXs: [100, 1000, 10000].map(xForFreq),
    };
  }, [lpfCutoff, lpfRes, hpfCutoff]);

  return (
    <svg
      viewBox="0 0 272 48"
      className="block w-full h-12 rounded-sm bg-th-well border border-th-border-well"
      aria-hidden="true"
    >
      <line x1="0" y1={zeroDbY} x2="272" y2={zeroDbY} stroke="var(--th-grid-zero)" strokeWidth="1" />
      {gridXs.map((gx, i) => (
        <line key={i} x1={gx} y1="0" x2={gx} y2="48" stroke="var(--th-grid-freq)" strokeWidth="1" />
      ))}
      <path d={fill} fill="var(--th-accent-2)" fillOpacity="0.14" />
      <path d={line} fill="none" stroke="var(--th-accent-2)" strokeWidth="1.75" strokeLinejoin="round" />
    </svg>
  );
};

interface LfoWavePreviewProps {
  wave: number;
  color?: string;
}

export const LfoWavePreview: React.FC<LfoWavePreviewProps> = ({
  wave,
  color = '#4ba3a6',
}) => {
  const path = useMemo(() => {
    const idx = Math.min(4, Math.floor((wave / 128) * 5));
    // 2 cycles inside 140x36
    if (idx === 0) return 'M 4 28 L 21 8 L 38 28 L 55 8 L 72 28 L 89 8 L 106 28 L 123 8 L 136 23';
    if (idx === 1) return 'M 4 8 L 36 28 L 36 8 L 68 28 L 68 8 L 100 28 L 100 8 L 136 28';
    if (idx === 2) return 'M 4 28 L 36 8 L 36 28 L 68 8 L 68 28 L 100 8 L 100 28 L 136 8';
    if (idx === 3) return 'M 4 28 L 4 8 L 26 8 L 26 28 L 48 28 L 48 8 L 70 8 L 70 28 L 92 28 L 92 8 L 114 8 L 114 28 L 136 28 L 136 8';
    // Random / Sample & Hold
    return 'M 4 22 L 18 22 L 18 10 L 34 10 L 34 26 L 52 26 L 52 14 L 70 14 L 70 8 L 88 8 L 88 24 L 108 24 L 108 16 L 124 16 L 124 27 L 136 27';
  }, [wave]);

  return (
    <svg
      viewBox="0 0 140 36"
      className="w-full h-9 rounded-sm bg-th-well border border-th-border-well"
      aria-hidden="true"
    >
      <line x1="0" y1="18" x2="140" y2="18" stroke="var(--th-grid-line)" strokeWidth="1" />
      <path d={path} fill="none" stroke={color} strokeWidth="1.65" strokeLinejoin="round" />
    </svg>
  );
};

interface ReverbCubeProps {
  size: number;   // 0..127
  decay: number;  // 0..127
  filter: number; // 0..127
  mix: number;    // 0..127
  theme?: ThemeId;
}

type Vec3 = [number, number, number];
type Vec2 = [number, number];

const CUBE_VERTICES: Vec3[] = [
  [-1, -1, -1],
  [1, -1, -1],
  [1, 1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
  [1, -1, 1],
  [1, 1, 1],
  [-1, 1, 1],
];

const CUBE_EDGES: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 0], // back face
  [4, 5], [5, 6], [6, 7], [7, 4], // front face
  [0, 4], [1, 5], [2, 6], [3, 7], // depth edges
];

const CUBE_FACES: Array<[number, number, number, number]> = [
  [0, 1, 2, 3], // back
  [0, 3, 7, 4], // left
  [3, 2, 6, 7], // bottom
  [4, 5, 6, 7], // front
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(c1: [number, number, number], c2: [number, number, number], t: number): string {
  const r = Math.round(lerp(c1[0], c2[0], t));
  const g = Math.round(lerp(c1[1], c2[1], t));
  const b = Math.round(lerp(c1[2], c2[2], t));
  return `rgb(${r}, ${g}, ${b})`;
}

function projectCube(scale: number, cx: number, cy: number, halfSpan: number): {
  pts: Vec2[];
  depths: number[];
} {
  const yaw = -0.62;
  const pitch = 0.4;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const fov = 3.8;

  const pts: Vec2[] = [];
  const depths: number[] = [];

  for (const [vx, vy, vz] of CUBE_VERTICES) {
    const x = vx * scale;
    const y = vy * scale;
    const z = vz * scale;

    // Rotate around Y axis then X axis
    const x1 = x * cosY - z * sinY;
    const z1 = x * sinY + z * cosY;
    const y2 = y * cosP - z1 * sinP;
    const z2 = y * sinP + z1 * cosP;

    const persp = fov / (fov + z2 + 0.6);
    pts.push([cx + x1 * halfSpan * persp, cy + y2 * halfSpan * persp]);
    depths.push(z2);
  }

  return { pts, depths };
}

export const ReverbCube: React.FC<ReverbCubeProps> = ({
  size,
  decay,
  filter,
  mix,
  theme = 'dark',
}) => {
  const filterId = `rev-blur-${useId().replace(/:/g, '')}`;
  const w = 180;
  const h = 180;
  const cx = w / 2;
  const cy = h / 2;
  const halfSpan = 56;

  const sizeNorm = Math.max(0, Math.min(1, size / 127));
  const decayNorm = Math.max(0, Math.min(1, decay / 127));
  const filterNorm = Math.max(0, Math.min(1, filter / 127));
  const mixNorm = Math.max(0, Math.min(1, mix / 127));

  // Size -> overall 3D cube scale
  const mainScale = lerp(0.28, 0.98, sizeNorm);
  // Mix -> overall opacity (0% = completely hidden, 100% = fully opaque 1.0)
  const masterOpacity = mixNorm;
  // Filter -> color temperature / brightness
  const strokeColor = useMemo(() => {
    if (theme === 'nymphes') {
      const darkMauve: [number, number, number] = [132, 118, 168];
      const midMauve: [number, number, number] = [192, 147, 183]; // exact Nymphes #C093B7
      const pureWhite: [number, number, number] = [254, 254, 254]; // exact Nymphes #FEFEFE
      if (filterNorm < 0.5) return lerpColor(darkMauve, midMauve, filterNorm * 2);
      return lerpColor(midMauve, pureWhite, (filterNorm - 0.5) * 2);
    }
    const darkTeal: [number, number, number] = [44, 92, 96];
    const midTeal: [number, number, number] = [75, 163, 166]; // exact FilterCurve #4ba3a6
    const brightTeal: [number, number, number] = [132, 218, 222];
    if (filterNorm < 0.5) return lerpColor(darkTeal, midTeal, filterNorm * 2);
    return lerpColor(midTeal, brightTeal, (filterNorm - 0.5) * 2);
  }, [filterNorm, theme]);

  // Subtle acoustic damping blur when Filter is low
  const blurStd = (1 - filterNorm) * 1.45;

  // Main cube projection
  const mainCube = useMemo(() => projectCube(mainScale, cx, cy, halfSpan), [mainScale]);

  // Decay -> up to 5 concentric fading echo wireframe shells inside the main cube
  const echoCubes = useMemo(() => {
    const maxEchoes = 5;
    const shells: Array<{ pts: Vec2[]; opacity: number; strokeWidth: number }> = [];
    for (let i = 1; i <= maxEchoes; i++) {
      const threshold = (i - 1) / maxEchoes;
      const visibility = Math.max(0, Math.min(1, (decayNorm - threshold) * maxEchoes));
      if (visibility <= 0.01) continue;
      const scaleFactor = 1 - i * (0.145 - decayNorm * 0.02);
      const echoScale = Math.max(0.06, mainScale * scaleFactor);
      const { pts } = projectCube(echoScale, cx, cy, halfSpan);
      shells.push({
        pts,
        opacity: visibility * Math.pow(0.76, i),
        strokeWidth: Math.max(0.65, 1.25 - i * 0.12),
      });
    }
    return shells;
  }, [mainScale, decayNorm]);

  return (
    <div className="relative flex-1 min-w-[140px] rounded-sm bg-th-well border border-th-border-well overflow-hidden flex items-center justify-center">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-full max-h-[192px]"
        aria-label={`Reverb 3D room visualizer: size ${size}, decay ${decay}, filter ${filter}, mix ${mix}`}
      >
        <defs>
          <filter id={filterId} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation={blurStd.toFixed(2)} />
          </filter>
        </defs>

        {/* Subtle reference grid matching FilterCurve */}
        <line x1="0" y1={cy} x2={w} y2={cy} stroke="var(--th-grid-zero)" strokeWidth="1" />
        <line x1={cx} y1="0" x2={cx} y2={h} stroke="var(--th-grid-freq)" strokeWidth="1" />
        <line x1="0" y1={cy * 0.5} x2={w} y2={cy * 0.5} stroke="var(--th-grid-freq)" strokeWidth="1" />
        <line x1="0" y1={cy * 1.5} x2={w} y2={cy * 1.5} stroke="var(--th-grid-freq)" strokeWidth="1" />

        <g
          opacity={masterOpacity}
          filter={blurStd > 0.08 ? `url(#${filterId})` : undefined}
        >
          {/* Translucent filled faces (matches FilterCurve fillOpacity="0.14" at 100% Mix) */}
          {CUBE_FACES.map((face, idx) => {
            const d = face
              .map((vi, j) => `${j === 0 ? 'M' : 'L'} ${mainCube.pts[vi][0].toFixed(1)} ${mainCube.pts[vi][1].toFixed(1)}`)
              .join(' ') + ' Z';
            return (
              <path
                key={idx}
                d={d}
                fill={strokeColor}
                fillOpacity={idx === 3 ? 0.05 : 0.04}
              />
            );
          })}

          {/* Decay nested fading echo shells */}
          {echoCubes.map((shell, si) => (
            <g key={si} opacity={shell.opacity}>
              {CUBE_EDGES.map(([a, b], ei) => (
                <line
                  key={ei}
                  x1={shell.pts[a][0]}
                  y1={shell.pts[a][1]}
                  x2={shell.pts[b][0]}
                  y2={shell.pts[b][1]}
                  stroke={strokeColor}
                  strokeWidth={shell.strokeWidth}
                  strokeLinecap="round"
                />
              ))}
            </g>
          ))}

          {/* Main 3D wireframe cube edges (back edges slightly softer for depth) */}
          {CUBE_EDGES.map(([a, b], i) => {
            const avgDepth = (mainCube.depths[a] + mainCube.depths[b]) / 2;
            const depthAlpha = avgDepth > 0 ? 0.5 : 1;
            return (
              <line
                key={i}
                x1={mainCube.pts[a][0]}
                y1={mainCube.pts[a][1]}
                x2={mainCube.pts[b][0]}
                y2={mainCube.pts[b][1]}
                stroke={strokeColor}
                strokeOpacity={depthAlpha}
                strokeWidth={avgDepth > 0 ? 1.2 : 1.75}
                strokeLinecap="round"
              />
            );
          })}

          {/* Outer corner vertex dots matching EnvelopeCurve */}
          {mainCube.pts.map(([x, y], i) => (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={mainCube.depths[i] > 0 ? 1.4 : 2}
              fill={strokeColor}
              fillOpacity={mainCube.depths[i] > 0 ? 0.55 : 1}
            />
          ))}
        </g>
      </svg>
    </div>
  );
};
