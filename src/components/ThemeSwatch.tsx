import React from 'react';

export type ThemeId = 'dark' | 'nymphes';

const SWATCH_COLORS: Record<ThemeId, { primary: string; accent: string; stroke: string }> = {
  dark: {
    primary: '#141518',
    accent: '#e8823a',
    stroke: 'rgba(255,255,255,0.32)',
  },
  nymphes: {
    primary: '#2D4A7D',
    accent: '#C996C0',
    stroke: 'rgba(255,255,255,0.35)',
  },
};

export const ThemeSwatch: React.FC<{ theme: ThemeId }> = ({ theme }) => {
  const { primary, accent, stroke } = SWATCH_COLORS[theme];
  const clipId = `swatch-${theme}-clip`;
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      className="w-3 h-3 shrink-0 block"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="6" cy="6" r="5" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect width="12" height="12" fill={primary} />
        <polygon points="12,0 12,12 0,12" fill={accent} />
      </g>
      <circle cx="6" cy="6" r="5.1" fill="none" stroke={stroke} strokeWidth="0.8" />
    </svg>
  );
};
