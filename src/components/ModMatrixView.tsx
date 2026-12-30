import React, { useMemo, useState } from 'react';
import {
  MOD_DESTINATIONS,
  MOD_SOURCES,
  ModDestDef,
  ModMatrixState,
  ModSourceId,
} from '../midi/nymphesParams';
import { LfoPanel } from './LfoPanel';
import { ModKnob } from './ModKnob';
import { ThemeId } from './ThemeSwatch';

interface ModMatrixViewProps {
  params: Record<string, number>;
  savedParams?: Record<string, number>;
  modMatrix: ModMatrixState;
  activeSource: ModSourceId;
  hwFlashes: Record<string, number>;
  theme?: ThemeId;
  onSelectSource: (source: ModSourceId) => void;
  onParamChange: (paramKey: string, value: number) => void;
  onModDepthChange: (source: ModSourceId, cc: number, value: number) => void;
  onClearSource: (source: ModSourceId) => void;
}

const GROUPS = [
  'Oscillator',
  'Filter',
  'Filter EG',
  'Amp EG',
  'LFO 1',
  'LFO 2',
  'Reverb',
] as const;

type GroupName = (typeof GROUPS)[number];

function shortKnobLabel(label: string, group: GroupName): string {
  if (group === 'Oscillator') return label.replace(/^OSC\s+/i, '');
  if (group === 'Filter') return label.replace(/^LPF\s+/i, '');
  if (group === 'Filter EG') return label.replace(/^FEG\s+/i, '');
  if (group === 'Amp EG') return label.replace(/^AEG\s+/i, '');
  if (group === 'LFO 1') return label.replace(/^LFO\s*1\s+/i, '');
  if (group === 'LFO 2') return label.replace(/^LFO\s*2\s+/i, '');
  if (group === 'Reverb') return label.replace(/^Reverb\s+/i, '');
  return label;
}

interface ModGroupCardProps {
  group: GroupName;
  items: ModDestDef[];
  activeSource: ModSourceId;
  currentDepths: Record<number, number>;
  hwFlashes: Record<string, number>;
  layoutClass: string;
  compact?: boolean;
  onModDepthChange: (source: ModSourceId, cc: number, value: number) => void;
}

const ModGroupCard: React.FC<ModGroupCardProps> = ({
  group,
  items,
  activeSource,
  currentDepths,
  hwFlashes,
  layoutClass,
  compact = false,
  onModDepthChange,
}) => (
  <div className="bg-th-toolbar/60 border border-th-border-sub rounded-sm p-2.5">
    <h4 className="font-display text-[12px] font-semibold tracking-[0.06em] uppercase text-th-ink-muted mb-2">
      {group}
    </h4>
    <div className={layoutClass}>
      {items.map((dest) => {
        const knob = (
          <ModKnob
            key={dest.cc}
            label={shortKnobLabel(dest.label, group)}
            fullLabel={dest.label}
            cc={dest.cc}
            value={currentDepths[dest.cc] ?? 0}
            hwFlashAt={hwFlashes[`mod:${activeSource}:${dest.cc}`] || 0}
            onChange={(v) => onModDepthChange(activeSource, dest.cc, v)}
          />
        );
        return compact ? (
          <div key={dest.cc} className="w-[78px]">
            {knob}
          </div>
        ) : (
          knob
        );
      })}
    </div>
  </div>
);

export const ModMatrixView: React.FC<ModMatrixViewProps> = ({
  params,
  savedParams,
  modMatrix,
  activeSource,
  hwFlashes,
  theme = 'dark',
  onSelectSource,
  onParamChange,
  onModDepthChange,
  onClearSource,
}) => {
  const [viewMode, setViewMode] = useState<'edit' | 'overview'>('edit');
  const [onlyActive, setOnlyActive] = useState(false);
  const currentDepths = modMatrix[activeSource];

  const activeCounts = useMemo(() => {
    const counts: Record<ModSourceId, number> = {
      lfo2: 0,
      modWheel: 0,
      velocity: 0,
      aftertouch: 0,
    };
    for (const s of MOD_SOURCES) {
      counts[s.id] = Object.values(modMatrix[s.id]).filter((v) => v > 0).length;
    }
    return counts;
  }, [modMatrix]);

  const activeRoutesSummary = useMemo(
    () =>
      MOD_DESTINATIONS.filter((dest) =>
        MOD_SOURCES.some((s) => (modMatrix[s.id][dest.cc] ?? 0) > 0)
      ),
    [modMatrix]
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Top Row: Mod Source selector + LFO 2 Controls */}
      <div className="grid grid-cols-1 min-[960px]:grid-cols-[minmax(0,1fr)_minmax(380px,460px)] xl:grid-cols-[minmax(0,1fr)_480px] gap-4 items-stretch">
        <section className="bg-th-panel border border-th-border rounded-md p-4 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink">
                Modulation Source (CC 30)
              </h2>
              <p className="text-[12px] text-th-ink-muted mt-0.5">
                Each source stores independent depths for all 36 destinations. Switching updates CC 30 on the Nymphes.
              </p>
            </div>
            <div className="flex items-center gap-1 p-0.5 bg-th-ctrl border border-th-border-ctrl rounded-sm">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`px-3 py-1 text-[11px] font-medium rounded-[2px] transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'edit'
                    ? 'bg-th-elevated text-th-ink'
                    : 'text-th-ink-muted hover:text-th-ink'
                }`}
              >
                Edit Source
              </button>
              <button
                type="button"
                onClick={() => setViewMode('overview')}
                className={`px-3 py-1 text-[11px] font-medium rounded-[2px] transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'overview'
                    ? 'bg-th-elevated text-th-ink'
                    : 'text-th-ink-muted hover:text-th-ink'
                }`}
              >
                Overview Table
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 xl:grid-cols-4 gap-2">
            {MOD_SOURCES.map((source) => {
              const selected = activeSource === source.id;
              const count = activeCounts[source.id];
              return (
                <button
                  key={source.id}
                  type="button"
                  onClick={() => onSelectSource(source.id)}
                  className={`flex flex-col items-start px-3 py-2.5 rounded-sm border text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-th-accent/15 border-th-accent text-th-ink'
                      : 'bg-th-ctrl border-th-border-ctrl text-th-ink-3 hover:border-th-border-strong hover:text-th-ink'
                  }`}
                >
                  <div className="flex items-center justify-between w-full gap-2">
                    <span className="font-display text-[15px] font-semibold tracking-[0.04em] uppercase">
                      {source.label}
                    </span>
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        selected ? 'text-th-accent' : 'text-th-ink-dim'
                      }`}
                    >
                      {count} active
                    </span>
                  </div>
                  <span className="text-[11px] text-th-ink-dim mt-0.5 line-clamp-1">
                    {source.description}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* LFO 2 Engine Panel (shared with Front Panel) */}
        <LfoPanel
          lfo={2}
          params={params}
          savedParams={savedParams}
          hwFlashes={hwFlashes}
          theme={theme}
          wideBreakpoint="matrix"
          onParamChange={onParamChange}
        />
      </div>

      {/* Destinations Editor or Overview Table */}
      {viewMode === 'edit' ? (
        <section className="bg-th-panel border border-th-border rounded-md p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-4 border-b border-th-border-sub">
            <div className="flex items-baseline gap-2.5">
              <h3 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink">
                {MOD_SOURCES.find((s) => s.id === activeSource)?.label} Routing Depths
              </h3>
              <span className="text-[11px] text-th-ink-dim tabular-nums">
                {activeCounts[activeSource]} of {MOD_DESTINATIONS.length} assigned
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOnlyActive((prev) => !prev)}
                className={`px-3 py-1 text-[11px] font-medium rounded-sm border transition-colors whitespace-nowrap cursor-pointer ${
                  onlyActive
                    ? 'bg-th-elevated border-th-border-strong text-th-ink'
                    : 'bg-th-ctrl border-th-border-ctrl text-th-ink-muted hover:text-th-ink'
                }`}
              >
                {onlyActive ? 'Showing Active Only' : 'Filter Active Only'}
              </button>
              <button
                type="button"
                onClick={() => onClearSource(activeSource)}
                disabled={activeCounts[activeSource] === 0}
                className="px-3 py-1 text-[11px] font-medium rounded-sm border border-th-border-ctrl bg-th-ctrl text-th-ink-3 hover:text-th-ink hover:border-th-border-strong disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
              >
                Clear Routing
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {onlyActive ? (
              <div className="flex flex-wrap gap-3">
                {GROUPS.map((group) => {
                  const items = MOD_DESTINATIONS.filter(
                    (d) => d.group === group && (currentDepths[d.cc] ?? 0) > 0
                  );
                  if (items.length === 0) return null;
                  return (
                    <ModGroupCard
                      key={group}
                      group={group}
                      items={items}
                      activeSource={activeSource}
                      currentDepths={currentDepths}
                      hwFlashes={hwFlashes}
                      layoutClass="flex flex-wrap gap-1.5"
                      compact
                      onModDepthChange={onModDepthChange}
                    />
                  );
                })}
              </div>
            ) : (
              <>
                <ModGroupCard
                  group="Oscillator"
                  items={MOD_DESTINATIONS.filter((d) => d.group === 'Oscillator')}
                  activeSource={activeSource}
                  currentDepths={currentDepths}
                  hwFlashes={hwFlashes}
                  layoutClass="grid grid-cols-5 md:grid-cols-10 gap-1.5"
                  onModDepthChange={onModDepthChange}
                />

                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,6fr)_minmax(0,4fr)_minmax(0,4fr)] gap-3">
                  {(['Filter', 'Filter EG', 'Amp EG'] as GroupName[]).map((group) => (
                    <ModGroupCard
                      key={group}
                      group={group}
                      items={MOD_DESTINATIONS.filter((d) => d.group === group)}
                      activeSource={activeSource}
                      currentDepths={currentDepths}
                      hwFlashes={hwFlashes}
                      layoutClass={
                        group === 'Filter'
                          ? 'grid grid-cols-3 sm:grid-cols-6 gap-1.5'
                          : 'grid grid-cols-2 sm:grid-cols-4 gap-1.5'
                      }
                      onModDepthChange={onModDepthChange}
                    />
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {(['LFO 1', 'LFO 2', 'Reverb'] as GroupName[]).map((group) => (
                    <ModGroupCard
                      key={group}
                      group={group}
                      items={MOD_DESTINATIONS.filter((d) => d.group === group)}
                      activeSource={activeSource}
                      currentDepths={currentDepths}
                      hwFlashes={hwFlashes}
                      layoutClass="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
                      onModDepthChange={onModDepthChange}
                    />
                  ))}
                </div>
              </>
            )}

            {onlyActive && activeCounts[activeSource] === 0 && (
              <div className="py-10 text-center text-[13px] text-th-ink-muted">
                No destinations are modulated by this source yet. Disable the filter to assign depths.
              </div>
            )}
          </div>
        </section>
      ) : (
        <section className="bg-th-panel border border-th-border rounded-md overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-th-border-sub">
            <h3 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink">
              Active Routes Overview
            </h3>
            <span className="text-[11px] text-th-ink-dim tabular-nums">
              {activeRoutesSummary.length} modulated destinations
            </span>
          </div>
          {activeRoutesSummary.length === 0 ? (
            <div className="px-4 py-12 text-center text-[13px] text-th-ink-muted">
              No modulation routes are active on this patch.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px] border-collapse">
                <thead>
                  <tr className="border-b border-th-border-sub text-th-ink-muted text-left bg-th-toolbar">
                    <th className="py-2.5 px-4 font-medium">Destination</th>
                    <th className="py-2.5 px-3 font-medium">Section</th>
                    <th className="py-2.5 px-3 font-medium font-mono">CC</th>
                    {MOD_SOURCES.map((s) => (
                      <th key={s.id} className="py-2.5 px-3 font-medium text-right">
                        {s.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {activeRoutesSummary.map((dest) => (
                    <tr
                      key={dest.cc}
                      className="border-b border-th-border-sub/70 hover:bg-th-raised transition-colors"
                    >
                      <td className="py-2 px-4 text-th-ink font-medium">
                        {dest.label}
                      </td>
                      <td className="py-2 px-3 text-th-ink-muted">{dest.group}</td>
                      <td className="py-2 px-3 font-mono text-th-ink-dim tabular-nums">
                        {dest.cc}
                      </td>
                      {MOD_SOURCES.map((s) => {
                        const val = modMatrix[s.id][dest.cc] ?? 0;
                        return (
                          <td
                            key={s.id}
                            className={`py-2 px-3 font-mono text-right tabular-nums ${
                              val > 0 ? 'text-th-accent font-medium' : 'text-th-ink-faint'
                            }`}
                          >
                            {val > 0 ? val : '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
