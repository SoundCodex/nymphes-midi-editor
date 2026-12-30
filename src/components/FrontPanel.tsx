import React from 'react';
import {
  PLAY_MODE_OPTIONS,
  SYNTH_PARAMS,
  SynthParamDef,
} from '../midi/nymphesParams';
import { LfoPanel } from './LfoPanel';
import { EnvelopeCurve, FilterCurve, ReverbCube } from './SynthVisualizers';
import { ThemeId } from './ThemeSwatch';
import { VerticalFader } from './VerticalFader';

interface FrontPanelProps {
  params: Record<string, number>;
  savedParams?: Record<string, number>;
  hwFlashes: Record<string, number>;
  theme?: ThemeId;
  onParamChange: (paramKey: string, value: number) => void;
}

const bySection = (section: SynthParamDef['section']) =>
  SYNTH_PARAMS.filter((p) => p.section === section && p.control === 'fader');

const OSC_FADERS = bySection('osc');
const FILTER_FADERS = bySection('filter');
const FEG_FADERS = bySection('feg');
const AEG_FADERS = bySection('aeg');
const REVERB_FADERS = bySection('reverb');

export const FrontPanel: React.FC<FrontPanelProps> = ({
  params,
  savedParams,
  hwFlashes,
  theme = 'dark',
  onParamChange,
}) => {
  const playMode = params.play_mode ?? 0;
  const legato = (params.legato ?? 0) >= 64;
  const isNymphes = theme === 'nymphes';
  const faderAccent = (darkAccent: 'amber' | 'teal' | 'ivory') =>
    isNymphes ? 'nymphes' : darkAccent;
  const accentCurveColor = isNymphes ? 'var(--th-accent-2)' : 'var(--th-accent)';

  return (
    <div className="flex flex-col gap-3">
      {/* Row 1: Classic subtractive signal chain — Oscillator -> Filter -> Filter EG -> Amp EG */}
      <div className="grid grid-cols-1 min-[500px]:grid-cols-2 min-[820px]:grid-cols-[minmax(302px,6fr)_minmax(210px,4fr)_minmax(210px,4fr)] min-[1320px]:grid-cols-[minmax(486px,10fr)_minmax(302px,6fr)_minmax(210px,4fr)_minmax(210px,4fr)] gap-3 items-stretch">
        {/* Oscillator & Voice (10 faders) */}
        <section className="col-span-1 min-[500px]:col-span-2 min-[820px]:col-span-3 min-[1320px]:col-span-1 bg-th-panel border border-th-border rounded-md p-3.5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-3 border-b border-th-border-sub">
            <h2 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink whitespace-nowrap">
              Oscillator
            </h2>

            <div className="flex flex-wrap items-center gap-1.5">
              <div
                className="flex items-center bg-th-ctrl border border-th-border-ctrl rounded-sm p-0.5"
                role="group"
                aria-label="Play Mode (CC 17)"
              >
                {PLAY_MODE_OPTIONS.map((opt) => {
                  const active = playMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onParamChange('play_mode', opt.value)}
                      className={`px-2 py-0.5 text-[10.5px] font-medium rounded-[2px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-th-accent text-th-on-accent'
                          : 'text-th-ink-3 hover:text-th-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onParamChange('legato', legato ? 0 : 127)}
                title="Legato (CC 68)"
                className={`px-2 py-0.5 text-[10.5px] font-medium rounded-sm border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  legato
                    ? 'bg-th-accent/15 border-th-accent text-th-accent'
                    : 'bg-th-ctrl border-th-border-ctrl text-th-ink-3 hover:text-th-ink'
                }`}
              >
                Legato
              </button>
            </div>
          </div>

          <div className="grid grid-cols-5 justify-items-center gap-x-1 gap-y-3 min-[560px]:flex min-[560px]:flex-nowrap min-[560px]:items-end min-[560px]:justify-center min-[560px]:gap-1 flex-1 pt-1">
            {OSC_FADERS.map((param) => (
              <VerticalFader
                key={param.key}
                label={param.label}
                shortLabel={param.shortLabel}
                cc={param.cc}
                value={params[param.key] ?? param.defaultValue}
                savedValue={savedParams?.[param.key]}
                defaultValue={param.defaultValue}
                bipolar={param.bipolar}
                shiftedOnHw={param.shiftedOnHw}
                accent={faderAccent('amber')}
                formatValue={param.formatValue}
                description={param.description}
                hwFlashAt={hwFlashes[param.key] || 0}
                heightClass="h-32 min-[560px]:h-44"
                onChange={(v) => onParamChange(param.key, v)}
              />
            ))}
          </div>
        </section>

        {/* Filter (6 faders + live curve) */}
        <section className="col-span-1 min-[500px]:col-span-2 min-[820px]:col-span-1 bg-th-panel border border-th-border rounded-md p-3.5 flex flex-col">
          <div className="flex items-baseline justify-between gap-2 pb-2.5 mb-3 border-b border-th-border-sub">
            <h2 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink whitespace-nowrap">
              Filter
            </h2>
            <span className="text-[10.5px] text-th-ink-dim whitespace-nowrap">
              24dB LPF · HPF
            </span>
          </div>

          <div className="mx-auto w-fit max-w-full flex flex-col flex-1">
            <div className="w-full mb-2.5">
              <FilterCurve
                lpfCutoff={params.lpf_cutoff ?? 86}
                lpfRes={params.lpf_res ?? 24}
                hpfCutoff={params.hpf_cutoff ?? 8}
              />
            </div>

            <div className="grid grid-cols-3 justify-items-center gap-x-1 gap-y-3 min-[372px]:flex min-[372px]:flex-nowrap min-[372px]:items-end min-[372px]:justify-center min-[372px]:gap-1 flex-1">
              {FILTER_FADERS.map((param) => (
                <VerticalFader
                  key={param.key}
                  label={param.label}
                  shortLabel={param.shortLabel}
                  cc={param.cc}
                  value={params[param.key] ?? param.defaultValue}
                  savedValue={savedParams?.[param.key]}
                  defaultValue={param.defaultValue}
                  shiftedOnHw={param.shiftedOnHw}
                  accent={faderAccent('teal')}
                  description={param.description}
                  hwFlashAt={hwFlashes[param.key] || 0}
                  heightClass="h-32"
                  onChange={(v) => onParamChange(param.key, v)}
                />
              ))}
            </div>
          </div>
        </section>

        {/* Filter Envelope (4 faders + live ADSR curve) */}
        <section className="col-span-1 bg-th-panel border border-th-border rounded-md p-3.5 flex flex-col">
          <div className="flex items-baseline justify-between gap-2 pb-2.5 mb-3 border-b border-th-border-sub">
            <h2 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink whitespace-nowrap">
              Filter EG
            </h2>
            <span className="font-mono text-[10px] text-th-ink-dim tabular-nums whitespace-nowrap">
              79·80·82·83
            </span>
          </div>

          <div className="mx-auto w-fit max-w-full flex flex-col flex-1">
            <div className="w-full mb-2.5">
              <EnvelopeCurve
                attack={params.feg_attack ?? 8}
                decay={params.feg_decay ?? 52}
                sustain={params.feg_sustain ?? 40}
                release={params.feg_release ?? 48}
                color="var(--th-accent-2)"
              />
            </div>

            <div className="flex flex-nowrap items-end justify-center gap-1 flex-1">
              {FEG_FADERS.map((param) => (
                <VerticalFader
                  key={param.key}
                  label={param.label}
                  shortLabel={param.shortLabel}
                  cc={param.cc}
                  value={params[param.key] ?? param.defaultValue}
                  savedValue={savedParams?.[param.key]}
                  defaultValue={param.defaultValue}
                  accent={faderAccent('teal')}
                  hwFlashAt={hwFlashes[param.key] || 0}
                  heightClass="h-32"
                  onChange={(v) => onParamChange(param.key, v)}
                />
              ))}
            </div>
          </div>
        </section>

        {/* Amp Envelope (4 faders + live ADSR curve) */}
        <section className="col-span-1 bg-th-panel border border-th-border rounded-md p-3.5 flex flex-col">
          <div className="flex items-baseline justify-between gap-2 pb-2.5 mb-3 border-b border-th-border-sub">
            <h2 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink whitespace-nowrap">
              Amp EG
            </h2>
            <span className="font-mono text-[10px] text-th-ink-dim tabular-nums whitespace-nowrap">
              73·84·85·72
            </span>
          </div>

          <div className="mx-auto w-fit max-w-full flex flex-col flex-1">
            <div className="w-full mb-2.5">
              <EnvelopeCurve
                attack={params.aeg_attack ?? 6}
                decay={params.aeg_decay ?? 42}
                sustain={params.aeg_sustain ?? 102}
                release={params.aeg_release ?? 42}
                color={accentCurveColor}
              />
            </div>

            <div className="flex flex-nowrap items-end justify-center gap-1 flex-1">
              {AEG_FADERS.map((param) => (
                <VerticalFader
                  key={param.key}
                  label={param.label}
                  shortLabel={param.shortLabel}
                  cc={param.cc}
                  value={params[param.key] ?? param.defaultValue}
                  savedValue={savedParams?.[param.key]}
                  defaultValue={param.defaultValue}
                  accent={faderAccent('amber')}
                  hwFlashAt={hwFlashes[param.key] || 0}
                  heightClass="h-32"
                  onChange={(v) => onParamChange(param.key, v)}
                />
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Row 2: Modulation & Effects filling 100% evenly — LFO 1 (Poly) · LFO 2 (Global) · Reverb */}
      <div className="grid grid-cols-1 min-[720px]:grid-cols-3 gap-3 items-stretch">
        {/* LFO 1 (Poly) */}
        <LfoPanel
          lfo={1}
          params={params}
          savedParams={savedParams}
          hwFlashes={hwFlashes}
          theme={theme}
          onParamChange={onParamChange}
        />

        {/* LFO 2 (Global) */}
        <LfoPanel
          lfo={2}
          params={params}
          savedParams={savedParams}
          hwFlashes={hwFlashes}
          theme={theme}
          onParamChange={onParamChange}
        />

        {/* Digital Reverb */}
        <section className="bg-th-panel border border-th-border rounded-md p-3.5 flex flex-col">
          <div className="flex items-baseline justify-between gap-2 pb-2.5 mb-3 border-b border-th-border-sub">
            <h2 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink whitespace-nowrap">
              Digital Reverb
            </h2>
            <span className="hidden min-[940px]:inline font-mono text-[10px] text-th-ink-dim tabular-nums whitespace-nowrap">
              CC 75–78
            </span>
          </div>

          <div className="mx-auto w-fit max-w-full flex flex-col-reverse gap-3 flex-1 min-[1160px]:mx-0 min-[1160px]:w-auto min-[1160px]:flex-row min-[1160px]:items-stretch">
            <div className="flex flex-nowrap items-end justify-center gap-1 shrink-0">
              {REVERB_FADERS.map((param) => (
                <VerticalFader
                  key={param.key}
                  label={param.label}
                  shortLabel={param.shortLabel}
                  cc={param.cc}
                  value={params[param.key] ?? param.defaultValue}
                  savedValue={savedParams?.[param.key]}
                  defaultValue={param.defaultValue}
                  shiftedOnHw={param.shiftedOnHw}
                  accent={faderAccent('ivory')}
                  hwFlashAt={hwFlashes[param.key] || 0}
                  heightClass="h-32"
                  onChange={(v) => onParamChange(param.key, v)}
                />
              ))}
            </div>
            <div className="w-full flex-1 flex min-h-[144px] max-h-[192px] min-[1160px]:w-auto min-[1160px]:min-h-0 min-[1160px]:max-h-none">
              <ReverbCube
                size={params.reverb_size ?? 44}
                decay={params.reverb_decay ?? 48}
                filter={params.reverb_filter ?? 74}
                mix={params.reverb_mix ?? 26}
                theme={theme}
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
