import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Copy, Download, Pause, Pin, Play, Trash2, X } from 'lucide-react';
import { midiLogStore } from '../midi/midiLogStore';
import { LastSysExCapture } from '../midi/useNymphesMidi';
import { DecodedNymphesPreset, diffDecodedPresets, isValidDecodedPreset } from '../midi/nymphesSysEx';
import { readStorageJson, removeStorageKey, writeStorageJson } from '../utils/storage';

interface MidiLogViewProps {
  paused: boolean;
  sysexEnabled: boolean;
  hasOutput: boolean;
  lastSysEx: LastSysExCapture | null;
  onRequestSysExDump: () => void;
  onClearLastSysEx: () => void;
  onTogglePause: () => void;
  onClear: () => void;
}

const BASELINE_STORAGE_KEY = 'nymphes-sysex-baseline-v1';

function loadSavedBaseline(): DecodedNymphesPreset | null {
  const parsed = readStorageJson<unknown>(BASELINE_STORAGE_KEY);
  return isValidDecodedPreset(parsed) ? parsed : null;
}

export const MidiLogView: React.FC<MidiLogViewProps> = ({
  paused,
  sysexEnabled,
  hasOutput,
  lastSysEx,
  onRequestSysExDump,
  onClearLastSysEx,
  onTogglePause,
  onClear,
}) => {
  const logs = useSyncExternalStore(midiLogStore.subscribe, midiLogStore.getSnapshot);
  const [dirFilter, setDirFilter] = useState<'ALL' | 'RX' | 'TX'>('ALL');
  const [hideNotes, setHideNotes] = useState(false);
  const [copiedHex, setCopiedHex] = useState(false);
  const [copiedDecoded, setCopiedDecoded] = useState(false);
  const [baselinePreset, setBaselinePreset] = useState<DecodedNymphesPreset | null>(() =>
    loadSavedBaseline()
  );
  const hexTimerRef = useRef<number | null>(null);
  const decodedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hexTimerRef.current !== null) window.clearTimeout(hexTimerRef.current);
      if (decodedTimerRef.current !== null) window.clearTimeout(decodedTimerRef.current);
    };
  }, []);

  const updateBaseline = (preset: DecodedNymphesPreset | null) => {
    setBaselinePreset(preset);
    if (preset) {
      writeStorageJson(BASELINE_STORAGE_KEY, preset);
    } else {
      removeStorageKey(BASELINE_STORAGE_KEY);
    }
  };

  const presetDiffs = useMemo(() => {
    if (!baselinePreset || !lastSysEx?.decodedPreset) return null;
    try {
      return diffDecodedPresets(baselinePreset, lastSysEx.decodedPreset);
    } catch {
      return null;
    }
  }, [baselinePreset, lastSysEx?.decodedPreset]);

  const handleCopyHex = async () => {
    if (!lastSysEx) return;
    try {
      await navigator.clipboard.writeText(lastSysEx.hex);
      setCopiedHex(true);
      if (hexTimerRef.current !== null) window.clearTimeout(hexTimerRef.current);
      hexTimerRef.current = window.setTimeout(() => {
        setCopiedHex(false);
        hexTimerRef.current = null;
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyDecoded = async () => {
    if (!lastSysEx?.decodedReport) return;
    try {
      await navigator.clipboard.writeText(lastSysEx.decodedReport);
      setCopiedDecoded(true);
      if (decodedTimerRef.current !== null) window.clearTimeout(decodedTimerRef.current);
      decodedTimerRef.current = window.setTimeout(() => {
        setCopiedDecoded(false);
        decodedTimerRef.current = null;
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const visibleLogs = useMemo(
    () =>
      logs.filter((entry) => {
        if (dirFilter !== 'ALL' && entry.direction !== dirFilter) return false;
        if (hideNotes && (entry.type === 'Note On' || entry.type === 'Note Off')) {
          return false;
        }
        return true;
      }),
    [logs, dirFilter, hideNotes]
  );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Live MIDI Message Inspector */}
      <section className="xl:col-span-8 bg-th-panel border border-th-border rounded-md flex flex-col overflow-hidden min-h-[420px] max-h-[640px]">
        <div className="px-4 py-3 border-b border-th-border-sub flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink">
              MIDI Activity Monitor
            </h2>
            <span className="text-[11px] text-th-ink-dim tabular-nums">
              {visibleLogs.length} messages
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-th-ctrl border border-th-border-ctrl rounded-sm p-0.5">
              {(['ALL', 'RX', 'TX'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setDirFilter(dir)}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded-[2px] cursor-pointer ${
                    dirFilter === dir
                      ? 'bg-th-elevated text-th-ink'
                      : 'text-th-ink-muted hover:text-th-ink'
                  }`}
                >
                  {dir === 'ALL' ? 'All' : dir === 'RX' ? 'RX (HW→UI)' : 'TX (UI→HW)'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setHideNotes((v) => !v)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-sm border cursor-pointer ${
                hideNotes
                  ? 'bg-th-elevated border-th-border-strong text-th-ink'
                  : 'bg-th-ctrl border-th-border-ctrl text-th-ink-muted hover:text-th-ink'
              }`}
            >
              Hide Notes
            </button>

            <button
              type="button"
              onClick={onTogglePause}
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-sm border border-th-border-ctrl bg-th-ctrl text-th-ink-2 hover:border-th-border-strong cursor-pointer"
            >
              {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
              {paused ? 'Resume' : 'Pause'}
            </button>

            <button
              type="button"
              onClick={onRequestSysExDump}
              disabled={!hasOutput || !sysexEnabled}
              title={
                !hasOutput
                  ? 'Connect a MIDI Output port first'
                  : !sysexEnabled
                    ? 'Reconnect MIDI and allow SysEx permission in your browser'
                    : 'Send Nymphes v2.1 SysEx dump request (F0 00 21 35 06 02 F7)'
              }
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-sm border border-th-border-input bg-th-elevated text-th-ink hover:border-th-accent hover:text-th-accent disabled:opacity-45 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3 h-3" />
              Request SysEx
            </button>

            <button
              type="button"
              onClick={onClear}
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-sm border border-th-border-ctrl bg-th-ctrl text-th-ink-2 hover:border-th-border-strong cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
          </div>
        </div>

        {lastSysEx && (
          <div className="px-4 py-2.5 border-b border-th-border-sub bg-th-toolbar flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11.5px]">
                <span className="font-semibold text-th-accent">SysEx Capture</span>
                <span className="text-th-ink">{lastSysEx.summary}</span>
                <span className="font-mono text-th-ink-dim tabular-nums">
                  {lastSysEx.length} B · {lastSysEx.time}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {lastSysEx.decodedPreset && (
                  <button
                    type="button"
                    onClick={() => updateBaseline(lastSysEx.decodedPreset ?? null)}
                    title="Pin this preset capture as baseline to diff the next SysEx capture"
                    className={`flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-medium rounded-sm border cursor-pointer ${
                      baselinePreset
                        ? 'border-th-accent/70 bg-th-accent/15 text-th-accent hover:border-th-accent'
                        : 'border-th-border-input bg-th-elevated text-th-ink hover:border-th-accent hover:text-th-accent'
                    }`}
                  >
                    <Pin className="w-3 h-3" />
                    {baselinePreset ? `Baseline: ${baselinePreset.slotLabel}` : 'Pin Baseline'}
                  </button>
                )}
                {lastSysEx.decodedReport && (
                  <button
                    type="button"
                    onClick={handleCopyDecoded}
                    className="flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-medium rounded-sm border border-th-accent-2/60 bg-th-connected-bg text-th-accent-2-hi hover:border-th-accent-2 hover:text-th-ink cursor-pointer"
                  >
                    {copiedDecoded ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedDecoded ? 'Copied' : 'Copy Decoded'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyHex}
                  className="flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-medium rounded-sm border border-th-border-input bg-th-elevated text-th-ink hover:border-th-accent hover:text-th-accent cursor-pointer"
                >
                  {copiedHex ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedHex ? 'Copied' : 'Copy Hex'}
                </button>
                <button
                  type="button"
                  onClick={onClearLastSysEx}
                  aria-label="Dismiss SysEx capture"
                  className="p-0.5 text-th-ink-dim hover:text-th-ink cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            {lastSysEx.decodedSummary && (
              <div className="font-mono text-[10.5px] text-th-accent-2-hi">
                {lastSysEx.decodedSummary}
              </div>
            )}
            {presetDiffs && (
              <div className="font-mono text-[10.5px] bg-th-accent/10 border border-th-accent/35 rounded-sm px-2.5 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-th-accent font-semibold">
                  Diff vs {baselinePreset?.page} {baselinePreset?.slotLabel}:
                </span>
                {presetDiffs.length === 0 ? (
                  <span className="text-th-ink-muted">identical</span>
                ) : (
                  presetDiffs.slice(0, 40).map((d) => (
                    <span key={d.field} className="text-th-ink tabular-nums">
                      <span className="text-th-accent">{d.field}</span>: {d.before} → {d.after}
                    </span>
                  ))
                )}
                {presetDiffs.length > 40 && (
                  <span className="text-th-ink-muted">+{presetDiffs.length - 40} more</span>
                )}
                <button
                  type="button"
                  onClick={() => updateBaseline(null)}
                  className="ml-auto text-[10px] text-th-ink-muted hover:text-th-ink underline cursor-pointer"
                >
                  Clear baseline
                </button>
              </div>
            )}
            <div className="font-mono text-[10px] text-th-ink-muted bg-th-well border border-th-border-well rounded-sm px-2.5 py-1.5 max-h-16 overflow-auto break-all">
              {lastSysEx.hex.length > 600
                ? `${lastSysEx.hex.slice(0, 600)} … (${lastSysEx.length} B — use Copy Hex for full dump)`
                : lastSysEx.hex}
            </div>
          </div>
        )}

        <div className="overflow-auto flex-1">
          {visibleLogs.length === 0 ? (
            <div className="py-16 px-4 text-center text-[13px] text-th-ink-muted">
              Move a physical slider on the Nymphes or drag a virtual fader to inspect real-time MIDI traffic.
            </div>
          ) : (
            <table className="w-full text-[11.5px] font-mono border-collapse">
              <thead className="sticky top-0 bg-th-toolbar border-b border-th-border-sub text-th-ink-muted text-left">
                <tr>
                  <th className="py-2 px-3 font-medium">Time</th>
                  <th className="py-2 px-2 font-medium">Dir</th>
                  <th className="py-2 px-2 font-medium">Ch</th>
                  <th className="py-2 px-2 font-medium">Type</th>
                  <th className="py-2 px-3 font-medium font-sans">Message</th>
                  <th className="py-2 px-3 font-medium text-right">Value</th>
                  <th className="py-2 px-3 font-medium text-right">Hex</th>
                </tr>
              </thead>
              <tbody>
                {visibleLogs.map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-th-border-sub/60 hover:bg-th-raised"
                  >
                    <td className="py-1.5 px-3 text-th-ink-dim tabular-nums whitespace-nowrap">
                      {entry.time}
                    </td>
                    <td
                      className={`py-1.5 px-2 font-semibold whitespace-nowrap ${
                        entry.direction === 'RX' ? 'text-th-accent' : 'text-th-accent-2'
                      }`}
                    >
                      {entry.direction}
                    </td>
                    <td className="py-1.5 px-2 text-th-ink-muted tabular-nums">
                      {entry.channel}
                    </td>
                    <td className="py-1.5 px-2 text-th-ink-3 whitespace-nowrap">
                      {entry.type}
                    </td>
                    <td className="py-1.5 px-3 text-th-ink font-sans">
                      {entry.summary}
                    </td>
                    <td className="py-1.5 px-3 text-right text-th-ink tabular-nums whitespace-nowrap">
                      {entry.valueText}
                    </td>
                    <td className="py-1.5 px-3 text-right text-th-ink-dim whitespace-nowrap">
                      {entry.hex}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Windows 11 + Nymphes Hardware Sync Checklist */}
      <section className="xl:col-span-4 bg-th-panel border border-th-border rounded-md p-4 flex flex-col gap-4">
        <div className="pb-2.5 border-b border-th-border-sub">
          <h2 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink">
            Hardware Sync Setup
          </h2>
          <p className="text-[12px] text-th-ink-muted mt-0.5">
            Required settings for two-way physical slider sync on Windows 11.
          </p>
        </div>

        <ol className="flex flex-col gap-3 text-[12.5px] text-th-ink-2 leading-relaxed">
          <li className="flex flex-col gap-0.5">
            <span className="font-semibold text-th-ink">1. Connect over USB</span>
            <span className="text-th-ink-muted">
              Use the Nymphes USB port for bidirectional sync. The 5-pin DIN connector is MIDI In only and cannot send slider moves back to Windows 11.
            </span>
          </li>
          <li className="flex flex-col gap-0.5">
            <span className="font-semibold text-th-ink">2. Enable CC In &amp; CC Out</span>
            <span className="text-th-ink-muted">
              Hold Menu on the Nymphes, open Global Settings (Item 7), and set both <span className="text-th-ink">CC In</span> (LFO Rate slider) and <span className="text-th-ink">CC Out</span> (LFO Wave slider) to ON.
            </span>
          </li>
          <li className="flex flex-col gap-0.5">
            <span className="font-semibold text-th-ink">3. Slider Mode: Catch or Jump</span>
            <span className="text-th-ink-muted">
              In Global Settings → Sliders, choose <span className="text-th-ink">Catch</span> to prevent sudden jumps when you grab a physical fader after editing from the app, or <span className="text-th-ink">Jump</span> for instant snapping.
            </span>
          </li>
          <li className="flex flex-col gap-0.5">
            <span className="font-semibold text-th-ink">4. Match Firmware &amp; Channel</span>
            <span className="text-th-ink-muted">
              These CC numbers follow Dreadbox Nymphes Firmware v2.0+. Leave <span className="text-th-ink">Omni RX</span> enabled if you want physical slider movements tracked on any MIDI channel.
            </span>
          </li>
          <li className="flex flex-col gap-0.5">
            <span className="font-semibold text-th-ink">5. Install as a Windows 11 App</span>
            <span className="text-th-ink-muted">
              Open this page in Microsoft Edge or Google Chrome, then click the install icon in the address bar to launch Nymphes MIDI Editor in its own desktop window.
            </span>
          </li>
        </ol>
      </section>
    </div>
  );
};
