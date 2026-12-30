import React from 'react';
import { LFO_TYPE_OPTIONS, SYNTH_PARAMS } from '../midi/nymphesParams';
import { LfoWavePreview } from './SynthVisualizers';
import { ThemeId } from './ThemeSwatch';
import { VerticalFader } from './VerticalFader';

const LFO1_FADERS = SYNTH_PARAMS.filter(
  (p) => p.section === 'lfo1' && p.control === 'fader'
);
const LFO2_FADERS = SYNTH_PARAMS.filter(
  (p) => p.section === 'lfo2' && p.control === 'fader'
);

interface LfoPanelProps {
  lfo: 1 | 2;
  params: Record<string, number>;
  savedParams?: Record<string, number>;
  hwFlashes: Record<string, number>;
  theme?: ThemeId;
  /** Extra Tailwind class(es) applied to the outer section element */
  className?: string;
  /** Responsive layout mode: 3-col Front Panel row or Mod Matrix header row */
  wideBreakpoint?: 'panel' | 'matrix';
  onParamChange: (paramKey: string, value: number) => void;
}

export const LfoPanel: React.FC<LfoPanelProps> = ({
  lfo,
  params,
  savedParams,
  hwFlashes,
  theme = 'dark',
  className = '',
  wideBreakpoint = 'panel',
  onParamChange,
}) => {
  const isLfo1 = lfo === 1;
  const isNymphes = theme === 'nymphes';

  const faders = isLfo1 ? LFO1_FADERS : LFO2_FADERS;
  const title = isLfo1 ? 'LFO 1 (Poly)' : 'LFO 2 (Global)';
  const ccRange = isLfo1 ? 'CC 18–23' : 'CC 24–29';
  const typeKey = isLfo1 ? 'lfo1_type' : 'lfo2_type';
  const keySyncKey = isLfo1 ? 'lfo1_key_sync' : 'lfo2_key_sync';
  const waveKey = isLfo1 ? 'lfo1_wave' : 'lfo2_wave';
  const keySyncTitle = isLfo1 ? 'LFO 1 Key Sync (CC 23)' : 'LFO 2 Key Sync (CC 29)';
  const typeGroupLabel = isLfo1 ? 'LFO 1 Type (CC 22)' : 'LFO 2 Type (CC 28)';

  const lfoType = params[typeKey] ?? 1;
  const keySync = (params[keySyncKey] ?? 0) >= 1;

  const faderAccent = isNymphes ? 'nymphes' : isLfo1 ? 'teal' : 'amber';
  const curveColor = isLfo1 || isNymphes ? 'var(--th-accent-2)' : 'var(--th-accent)';
  const keySyncActiveClass = isLfo1
    ? 'bg-th-accent-2/15 border-th-accent-2 text-th-accent-2'
    : 'bg-th-accent/15 border-th-accent text-th-accent';
  const typeActiveClass =
    isLfo1 && !isNymphes
      ? 'bg-th-accent-2 text-th-on-accent'
      : 'bg-th-accent text-th-on-accent';

  const bodyLayoutClass =
    wideBreakpoint === 'matrix'
      ? 'mx-auto w-full max-w-[460px] flex flex-col-reverse gap-3 flex-1 min-[480px]:flex-row min-[480px]:items-stretch min-[480px]:gap-4 min-[960px]:mx-0 min-[960px]:max-w-none'
      : 'mx-auto w-fit max-w-full flex flex-col-reverse gap-3 flex-1 min-[1160px]:mx-0 min-[1160px]:w-auto min-[1160px]:flex-row min-[1160px]:items-stretch min-[1160px]:gap-4';

  const sideColClass =
    wideBreakpoint === 'matrix'
      ? 'w-full min-[480px]:w-auto min-[480px]:flex-1 min-[480px]:min-w-[120px] flex flex-col justify-between gap-2.5 min-[480px]:py-1'
      : 'w-full min-[1160px]:w-auto min-[1160px]:flex-1 min-[1160px]:min-w-[120px] flex flex-col justify-between gap-2.5 min-[1160px]:py-1';

  return (
    <section
      className={`bg-th-panel border border-th-border rounded-md p-3.5 flex flex-col ${className}`}
    >
      <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-th-border-sub">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink whitespace-nowrap">
            {title}
          </h2>
          <span className="hidden min-[940px]:inline font-mono text-[10px] text-th-ink-dim tabular-nums whitespace-nowrap">
            {ccRange}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onParamChange(keySyncKey, keySync ? 0 : 1)}
          title={keySyncTitle}
          className={`px-2 py-0.5 text-[10.5px] font-medium rounded-sm border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            keySync
              ? keySyncActiveClass
              : 'bg-th-ctrl border-th-border-ctrl text-th-ink-muted hover:text-th-ink'
          }`}
        >
          Key Sync
        </button>
      </div>

      <div className={bodyLayoutClass}>
        <div className="flex flex-nowrap items-end justify-center gap-1 shrink-0">
          {faders.map((param) => (
            <VerticalFader
              key={param.key}
              label={param.label}
              shortLabel={param.shortLabel}
              cc={param.cc}
              value={params[param.key] ?? param.defaultValue}
              savedValue={savedParams?.[param.key]}
              defaultValue={param.defaultValue}
              shiftedOnHw={param.shiftedOnHw}
              accent={faderAccent}
              formatValue={param.formatValue}
              hwFlashAt={hwFlashes[param.key] || 0}
              heightClass="h-32"
              onChange={(v) => onParamChange(param.key, v)}
            />
          ))}
        </div>

        <div className={sideColClass}>
          <LfoWavePreview wave={params[waveKey] ?? 0} color={curveColor} />

          <div className="flex flex-col gap-1.5">
            <span className="text-[10.5px] text-th-ink-dim">Rate Mode</span>
            <div
              className="grid grid-cols-2 gap-1 bg-th-ctrl border border-th-border-ctrl rounded-sm p-1"
              role="group"
              aria-label={typeGroupLabel}
            >
              {LFO_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onParamChange(typeKey, opt.value)}
                  className={`py-1 text-[11px] font-medium rounded-[2px] transition-colors whitespace-nowrap cursor-pointer ${
                    lfoType === opt.value
                      ? typeActiveClass
                      : 'text-th-ink-muted hover:text-th-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-th-ink-dim border-t border-th-border-sub pt-2">
            {isLfo1 ? (
              <>
                <span>Pitch / Filter</span>
                <span className="font-mono text-th-ink-2 tabular-nums">
                  {params.lfo_pitch ?? 0} / {params.lpf_lfo_depth ?? 0}
                </span>
              </>
            ) : (
              <>
                <span>Routing</span>
                <span className="text-th-ink-2">Mod Matrix</span>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
