import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Dices,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Usb,
} from 'lucide-react';
import { FrontPanel } from './components/FrontPanel';
import { MidiLogView } from './components/MidiLogView';
import { ModMatrixView } from './components/ModMatrixView';
import { PatchesView } from './components/PatchesView';
import { SequencerBar } from './components/SequencerBar';
import { ThemeId, ThemeSwatch } from './components/ThemeSwatch';
import { STARTER_PATCHES } from './midi/defaultPatches';
import {
  CC_TO_MOD_DEST,
  createEmptyModMatrix,
  createInitPatchState,
  formatSlotCode,
  MOD_SOURCE_BY_ID,
  ModSourceId,
  NymphesPatchState,
  PARAM_BY_KEY,
  StoredPatch,
  UTILITY_CC,
} from './midi/nymphesParams';
import { mapDecodedPresetToParams } from './midi/nymphesSysEx';
import { useNymphesMidi } from './midi/useNymphesMidi';
import { readStorageJson, writeStorageJson } from './utils/storage';

type ActiveTab = 'panel' | 'matrix' | 'patches' | 'log';

const PATCHES_STORAGE_KEY = 'nymphes-patch-library-v1';
const THEME_STORAGE_KEY = 'nymphes-theme-v1';

function loadTheme(): ThemeId {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'nymphes';
  } catch {
    return 'nymphes';
  }
}

function loadPatches(): StoredPatch[] {
  const parsed = readStorageJson<StoredPatch[]>(PATCHES_STORAGE_KEY);
  if (Array.isArray(parsed)) {
    return parsed;
  }
  return STARTER_PATCHES;
}

function cloneState(state: NymphesPatchState): NymphesPatchState {
  return {
    params: { ...state.params },
    modMatrix: {
      lfo2: { ...state.modMatrix.lfo2 },
      modWheel: { ...state.modMatrix.modWheel },
      velocity: { ...state.modMatrix.velocity },
      aftertouch: { ...state.modMatrix.aftertouch },
    },
  };
}

export default function App() {
  const [theme, setTheme] = useState<ThemeId>(() => loadTheme());
  const [activeTab, setActiveTab] = useState<ActiveTab>('panel');
  const initialPatchesRef = useRef<StoredPatch[] | null>(null);
  if (initialPatchesRef.current === null) {
    initialPatchesRef.current = loadPatches();
  }
  const initialPatches = initialPatchesRef.current;

  const [patches, setPatches] = useState<StoredPatch[]>(initialPatches);
  const [activePatchId, setActivePatchId] = useState<string | null>(
    () => initialPatches[0]?.id ?? null
  );
  const [patchState, setPatchState] = useState<NymphesPatchState>(() =>
    cloneState(initialPatches[0]?.state ?? createInitPatchState())
  );
  const [baselineParams, setBaselineParams] = useState<Record<string, number>>(() => ({
    ...(initialPatches[0]?.state.params ?? createInitPatchState().params),
  }));
  const [activeModSource, setActiveModSource] = useState<ModSourceId>('lfo2');
  const [hwBank, setHwBank] = useState<'user' | 'factory'>('user');
  const [hwSlotIndex, setHwSlotIndex] = useState<number>(0);
  const [modWheel, setModWheel] = useState<number>(0);
  const [pitchBend, setPitchBend] = useState<number>(8192);
  const [sustain, setSustain] = useState<boolean>(false);
  const [hwFlashes, setHwFlashes] = useState<Record<string, number>>({});
  const [toastText, setToastText] = useState<string | null>(null);

  const activeModSourceRef = useRef<ModSourceId>(activeModSource);
  activeModSourceRef.current = activeModSource;
  const latestParamsRef = useRef<Record<string, number>>(patchState.params);
  latestParamsRef.current = patchState.params;

  const pendingHwRef = useRef<{
    params: Record<string, number>;
    modMatrix: Partial<Record<ModSourceId, Record<number, number>>>;
    modSource?: ModSourceId;
    bank?: 'user' | 'factory';
    program?: number;
    modWheel?: number;
    pitchBend?: number;
    sustain?: boolean;
    flashKeys: Set<string>;
  }>({
    params: {},
    modMatrix: {},
    flashKeys: new Set(),
  });
  const hwFlushRafRef = useRef<number | null>(null);
  const hwPresetDumpUntilRef = useRef<number>(0);
  const flashExpiryRef = useRef<Map<string, number>>(new Map());
  const flashSweepTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastRequestedHwRef = useRef<{
    bank: 'user' | 'factory';
    slotIndex: number;
    ts: number;
  } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastText(null);
      toastTimerRef.current = null;
    }, 2200);
  }, []);

  const scheduleFlashSweep = useCallback(() => {
    if (flashSweepTimerRef.current !== null) return;
    flashSweepTimerRef.current = window.setTimeout(() => {
      flashSweepTimerRef.current = null;
      const now = Date.now();
      let hasExpired = false;
      let hasRemaining = false;
      flashExpiryRef.current.forEach((expiry, key) => {
        if (expiry <= now) {
          flashExpiryRef.current.delete(key);
          hasExpired = true;
        } else {
          hasRemaining = true;
        }
      });
      if (hasExpired) {
        setHwFlashes((prev) => {
          const next = { ...prev };
          Object.keys(next).forEach((k) => {
            if (!flashExpiryRef.current.has(k)) delete next[k];
          });
          return next;
        });
      }
      if (hasRemaining) {
        scheduleFlashSweep();
      }
    }, 200);
  }, []);

  const flushPendingHw = useCallback(() => {
    hwFlushRafRef.current = null;
    const pending = pendingHwRef.current;
    const paramKeys = Object.keys(pending.params);
    const modSources = Object.keys(pending.modMatrix) as ModSourceId[];
    const hasStateChanges = paramKeys.length > 0 || modSources.length > 0;

    const paramsBatch = pending.params;
    const modBatch = pending.modMatrix;
    const nextModSource = pending.modSource;
    const nextBank = pending.bank;
    const nextProgram = pending.program;
    const nextModWheel = pending.modWheel;
    const nextPitchBend = pending.pitchBend;
    const nextSustain = pending.sustain;
    const flashKeys = pending.flashKeys;

    pendingHwRef.current = {
      params: {},
      modMatrix: {},
      flashKeys: new Set(),
    };

    const nowPerf = performance.now();
    const isFreshHwPreset =
      nextProgram !== undefined ||
      nextBank !== undefined ||
      paramKeys.length >= 6 ||
      flashKeys.size > 8;
    const isPresetDump =
      isFreshHwPreset || (paramKeys.length > 0 && nowPerf <= hwPresetDumpUntilRef.current);

    if (isFreshHwPreset) {
      hwPresetDumpUntilRef.current = nowPerf + 450;
    } else if (isPresetDump && paramKeys.length >= 3) {
      hwPresetDumpUntilRef.current = nowPerf + 300;
    }

    if (hasStateChanges) {
      const mergedParams =
        paramKeys.length > 0 ? { ...latestParamsRef.current, ...paramsBatch } : latestParamsRef.current;
      latestParamsRef.current = mergedParams;

      setPatchState((prev) => {
        const nextParams = paramKeys.length > 0 ? { ...prev.params, ...paramsBatch } : prev.params;
        let nextModMatrix = prev.modMatrix;
        if (modSources.length > 0) {
          nextModMatrix = { ...prev.modMatrix };
          for (const src of modSources) {
            const updates = modBatch[src];
            if (updates) {
              nextModMatrix[src] = { ...prev.modMatrix[src], ...updates };
            }
          }
        }
        return { params: nextParams, modMatrix: nextModMatrix };
      });
    }

    if (isFreshHwPreset) {
      setBaselineParams({ ...latestParamsRef.current });
      setActivePatchId(null);
    } else if (isPresetDump && paramKeys.length > 0) {
      setBaselineParams((prev) => ({ ...prev, ...paramsBatch }));
    }

    if (nextModSource !== undefined) setActiveModSource(nextModSource);
    if (nextBank !== undefined) setHwBank(nextBank);
    if (nextProgram !== undefined) setHwSlotIndex(nextProgram);
    if (nextModWheel !== undefined) setModWheel(nextModWheel);
    if (nextPitchBend !== undefined) setPitchBend(nextPitchBend);
    if (nextSustain !== undefined) setSustain(nextSustain);

    // Skip per-slider flash animations during big preset-load CC bursts (> 8 controls at once)
    if (flashKeys.size > 0 && !isPresetDump) {
      const now = Date.now();
      const expiry = now + 650;
      const patch: Record<string, number> = {};
      flashKeys.forEach((key) => {
        flashExpiryRef.current.set(key, expiry);
        patch[key] = now;
      });
      setHwFlashes((prev) => ({ ...prev, ...patch }));
      scheduleFlashSweep();
    }
  }, [scheduleFlashSweep]);

  const scheduleHwFlush = useCallback(() => {
    if (hwFlushRafRef.current === null) {
      hwFlushRafRef.current = window.requestAnimationFrame(flushPendingHw);
    }
  }, [flushPendingHw]);

  useEffect(() => {
    if (theme === 'nymphes') {
      document.documentElement.dataset.theme = 'nymphes';
    } else {
      delete document.documentElement.dataset.theme;
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore quota errors
    }
  }, [theme]);

  useEffect(() => {
    writeStorageJson(PATCHES_STORAGE_KEY, patches);
  }, [patches]);

  useEffect(() => {
    return () => {
      if (hwFlushRafRef.current !== null) window.cancelAnimationFrame(hwFlushRafRef.current);
      if (flashSweepTimerRef.current !== null) window.clearTimeout(flashSweepTimerRef.current);
      flashExpiryRef.current.clear();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const midi = useNymphesMidi({
    onParamFromHw: (paramKey, value) => {
      pendingHwRef.current.params[paramKey] = value;
      pendingHwRef.current.flashKeys.add(paramKey);
      scheduleHwFlush();
    },
    onModDepthFromHw: (cc, value) => {
      const src = activeModSourceRef.current;
      let bucket = pendingHwRef.current.modMatrix[src];
      if (!bucket) {
        bucket = {};
        pendingHwRef.current.modMatrix[src] = bucket;
      }
      bucket[cc] = value;
      pendingHwRef.current.flashKeys.add(`mod:${src}:${cc}`);
      scheduleHwFlush();
    },
    onModSourceFromHw: (sourceId) => {
      // Update ref synchronously so subsequent mod-depth CCs in a preset dump route accurately
      activeModSourceRef.current = sourceId;
      pendingHwRef.current.modSource = sourceId;
      scheduleHwFlush();
    },
    onBankFromHw: (bank) => {
      pendingHwRef.current.bank = bank;
      scheduleHwFlush();
    },
    onProgramFromHw: (program) => {
      if (program >= 0 && program <= 48) {
        pendingHwRef.current.program = program;
        scheduleHwFlush();
      }
    },
    onModWheelFromHw: (value) => {
      pendingHwRef.current.modWheel = value;
      scheduleHwFlush();
    },
    onSustainFromHw: (down) => {
      pendingHwRef.current.sustain = down;
      scheduleHwFlush();
    },
    onPitchBendFromHw: (value) => {
      pendingHwRef.current.pitchBend = value;
      scheduleHwFlush();
    },
    onSysExPresetFromHw: (preset) => {
      const mapped = mapDecodedPresetToParams(preset);
      const merged = { ...latestParamsRef.current, ...mapped.params };
      latestParamsRef.current = merged;
      setPatchState({
        params: mapped.params,
        modMatrix: mapped.modMatrix,
      });
      setBaselineParams(merged);
      setActivePatchId(null);
      const req = lastRequestedHwRef.current;
      const isEmptyUserFallback =
        req !== null &&
        req.bank === 'user' &&
        req.slotIndex === mapped.slotIndex &&
        mapped.bank === 'factory' &&
        performance.now() - req.ts <= 2500;
      if (req && req.slotIndex === mapped.slotIndex) {
        lastRequestedHwRef.current = null;
      }

      setHwBank(mapped.bank);
      setHwSlotIndex(mapped.slotIndex);
      showToast(
        isEmptyUserFallback
          ? `User ${mapped.slotLabel} is empty → loaded Factory ${mapped.slotLabel}`
          : `Synced ${mapped.bank === 'factory' ? 'Factory' : 'User'} ${mapped.slotLabel} from Nymphes (full panel + mod matrix)`
      );
    },
  });

  const activePatch = useMemo(
    () => patches.find((p) => p.id === activePatchId) ?? null,
    [patches, activePatchId]
  );

  const handleParamChange = useCallback(
    (paramKey: string, value: number) => {
      const def = Object.hasOwn(PARAM_BY_KEY, paramKey) ? PARAM_BY_KEY[paramKey] : undefined;
      if (!def) return;
      const clamped = Math.max(def.min ?? 0, Math.min(def.max ?? 127, Math.round(value)));

      setPatchState((prev) => ({
        ...prev,
        params: { ...prev.params, [paramKey]: clamped },
      }));

      midi.sendCC(def.cc, clamped, def.label);
    },
    [midi]
  );

  const handleSelectModSource = useCallback(
    (source: ModSourceId) => {
      activeModSourceRef.current = source;
      setActiveModSource(source);
      const val = MOD_SOURCE_BY_ID[source].value;
      midi.sendCC(UTILITY_CC.modSourceSelect, val, `Mod Source → ${MOD_SOURCE_BY_ID[source].label}`);
    },
    [midi]
  );

  const handleModDepthChange = useCallback(
    (source: ModSourceId, cc: number, value: number) => {
      const clamped = Math.max(0, Math.min(127, Math.round(value)));
      setPatchState((prev) => ({
        ...prev,
        modMatrix: {
          ...prev.modMatrix,
          [source]: {
            ...prev.modMatrix[source],
            [cc]: clamped,
          },
        },
      }));

      // Ensure Nymphes is targeting the matching mod source before sending depth
      if (activeModSourceRef.current !== source) {
        activeModSourceRef.current = source;
        midi.sendCC(UTILITY_CC.modSourceSelect, MOD_SOURCE_BY_ID[source].value);
        setActiveModSource(source);
      }
      const dest = CC_TO_MOD_DEST[cc];
      midi.sendCC(cc, clamped, `${MOD_SOURCE_BY_ID[source].shortLabel} → ${dest?.label ?? `CC ${cc}`}`);
    },
    [midi]
  );

  const handleClearModSource = useCallback(
    (source: ModSourceId) => {
      const empty = createEmptyModMatrix()[source];
      setPatchState((prev) => ({
        ...prev,
        modMatrix: {
          ...prev.modMatrix,
          [source]: empty,
        },
      }));
      const queue: Array<{ cc: number; value: number; label?: string }> = [
        {
          cc: UTILITY_CC.modSourceSelect,
          value: MOD_SOURCE_BY_ID[source].value,
          label: `Mod Source → ${MOD_SOURCE_BY_ID[source].label}`,
        },
        ...Object.keys(empty).map((ccStr) => {
          const cc = Number(ccStr);
          return {
            cc,
            value: 0,
            label: `${MOD_SOURCE_BY_ID[source].shortLabel} → ${CC_TO_MOD_DEST[cc]?.label ?? `CC ${cc}`}`,
          };
        }),
      ];
      midi.sendCCBatch(queue);
      showToast(`Cleared ${MOD_SOURCE_BY_ID[source].label} routes`);
    },
    [midi, showToast]
  );

  const handleInitPatch = useCallback(() => {
    const fresh = createInitPatchState();
    setPatchState(fresh);
    setBaselineParams({ ...fresh.params });
    setActivePatchId(null);
    if (midi.hasConnectedOutput) {
      midi.pushAllState(fresh, activeModSource);
    }
    showToast('Initialized patch');
  }, [midi, activeModSource, showToast]);

  const handleRandomizePatch = useCallback(() => {
    const nextParams: Record<string, number> = { ...patchState.params };
    const rand = (min: number, max: number) =>
      Math.floor(min + Math.random() * (max - min + 1));

    nextParams.osc_wave = rand(0, 127);
    nextParams.osc_level = rand(92, 127);
    nextParams.sub_level = rand(0, 96);
    nextParams.noise_level = Math.random() < 0.45 ? rand(0, 42) : 0;
    nextParams.pulse_width = rand(24, 104);
    nextParams.detune = rand(0, 64);
    nextParams.glide = Math.random() < 0.35 ? rand(0, 56) : 0;
    nextParams.lfo_pitch = Math.random() < 0.4 ? rand(0, 26) : 0;
    nextParams.eg_pitch = Math.random() < 0.25 ? rand(0, 32) : 0;

    nextParams.lpf_cutoff = rand(24, 114);
    nextParams.lpf_res = rand(4, 72);
    nextParams.hpf_cutoff = rand(0, 44);
    nextParams.lpf_eg_depth = rand(18, 112);
    nextParams.lpf_tracking = rand(32, 108);
    nextParams.lpf_lfo_depth = Math.random() < 0.5 ? rand(0, 48) : 0;

    nextParams.feg_attack = rand(0, 74);
    nextParams.feg_decay = rand(16, 102);
    nextParams.feg_sustain = rand(0, 92);
    nextParams.feg_release = rand(16, 98);

    nextParams.aeg_attack = rand(0, 64);
    nextParams.aeg_decay = rand(24, 98);
    nextParams.aeg_sustain = rand(24, 124);
    nextParams.aeg_release = rand(16, 102);

    nextParams.lfo1_rate = rand(12, 92);
    nextParams.lfo1_wave = rand(0, 127);
    nextParams.lfo1_delay = Math.random() < 0.4 ? rand(0, 52) : 0;
    nextParams.lfo1_fade = Math.random() < 0.4 ? rand(0, 56) : 0;

    nextParams.reverb_size = rand(32, 114);
    nextParams.reverb_decay = rand(24, 98);
    nextParams.reverb_filter = rand(42, 112);
    nextParams.reverb_mix = rand(12, 68);

    const nextState: NymphesPatchState = {
      params: nextParams,
      modMatrix: patchState.modMatrix,
    };
    setPatchState(nextState);
    if (midi.hasConnectedOutput) {
      midi.pushAllState(nextState, activeModSource);
    }
    showToast('Randomized panel parameters');
  }, [patchState, midi, activeModSource, showToast]);

  const handleLoadPatch = useCallback(
    (patch: StoredPatch, sendToHw: boolean) => {
      const cloned = cloneState(patch.state);
      setPatchState(cloned);
      setBaselineParams({ ...cloned.params });
      setActivePatchId(patch.id);
      if (sendToHw && midi.hasConnectedOutput) {
        midi.pushAllState(cloned, activeModSource);
        showToast(`Sent "${patch.name}" to Nymphes`);
      } else {
        showToast(`Loaded "${patch.name}"`);
      }
    },
    [midi, activeModSource, showToast]
  );

  const handleSaveAsNew = useCallback(
    (name: string, category: string) => {
      const created: StoredPatch = {
        id: `patch-${Date.now()}`,
        name,
        bank: 'user',
        category,
        updatedAt: new Date().toISOString(),
        state: cloneState(patchState),
      };
      setPatches((prev) => [created, ...prev]);
      setBaselineParams({ ...patchState.params });
      setActivePatchId(created.id);
      showToast(`Saved "${name}"`);
    },
    [patchState, showToast]
  );

  const handleOverwritePatch = useCallback(
    (id: string) => {
      setPatches((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, state: cloneState(patchState), updatedAt: new Date().toISOString() }
            : p
        )
      );
      setBaselineParams({ ...patchState.params });
      showToast('Updated saved patch');
    },
    [patchState, showToast]
  );

  const handleDuplicatePatch = useCallback(
    (patch: StoredPatch) => {
      const copy: StoredPatch = {
        ...patch,
        id: `patch-${Date.now()}`,
        name: `${patch.name} Copy`,
        updatedAt: new Date().toISOString(),
        state: cloneState(patch.state),
      };
      setPatches((prev) => [copy, ...prev]);
      showToast(`Duplicated "${patch.name}"`);
    },
    [showToast]
  );

  const handleDeletePatch = useCallback(
    (id: string) => {
      setPatches((prev) => prev.filter((p) => p.id !== id));
      if (activePatchId === id) {
        setActivePatchId(null);
      }
      showToast('Deleted patch');
    },
    [activePatchId, showToast]
  );

  const handleImportPatches = useCallback(
    (incoming: StoredPatch[]) => {
      const stamped = incoming.map((p, idx) => ({
        ...p,
        id: `imp-${Date.now()}-${idx}`,
        updatedAt: p.updatedAt || new Date().toISOString(),
      }));
      setPatches((prev) => [...stamped, ...prev]);
      showToast(`Imported ${stamped.length} patches`);
    },
    [showToast]
  );

  const handleSendProgramChange = useCallback(
    (bank: 'user' | 'factory', slotIndex: number) => {
      lastRequestedHwRef.current = { bank, slotIndex, ts: performance.now() };
      setHwBank(bank);
      setHwSlotIndex(slotIndex);
      midi.sendProgramChange(bank, slotIndex);
      showToast(`Selected ${bank === 'factory' ? 'Factory' : 'User'} ${formatSlotCode(slotIndex)}`);
    },
    [midi, showToast]
  );

  const handleQuickSave = useCallback(() => {
    if (activePatch) {
      handleOverwritePatch(activePatch.id);
    } else {
      setActiveTab('patches');
    }
  }, [activePatch, handleOverwritePatch]);

  const handlePushAll = useCallback(() => {
    if (!midi.hasConnectedOutput) {
      showToast('Connect a MIDI Output port first');
      return;
    }
    midi.pushAllState(patchState, activeModSource);
    showToast('Sending all parameters to Nymphes');
  }, [midi, patchState, activeModSource, showToast]);

  const handleModWheelChange = useCallback(
    (value: number) => {
      setModWheel(value);
      midi.sendCC(UTILITY_CC.modWheel, value, 'Mod Wheel');
    },
    [midi]
  );

  const handlePitchBendChange = useCallback(
    (value: number) => {
      setPitchBend(value);
      midi.sendPitchBend(value);
    },
    [midi]
  );

  const handleSustainChange = useCallback(
    (down: boolean) => {
      setSustain(down);
      midi.sendCC(UTILITY_CC.sustain, down ? 127 : 0, 'Sustain');
    },
    [midi]
  );

  const handlePanic = useCallback(() => {
    setSustain(false);
    midi.sendPanic();
  }, [midi]);

  return (
    <div className="min-h-screen flex flex-col bg-th-bg text-th-ink">
      <div className="sticky top-0 z-30">
        {/* Clean 3-zone Top Bar */}
        <header className="flex items-center justify-between gap-8 px-5 py-3 bg-th-chrome border-b border-th-border">
        {/* Zone 1: Single-element brand wordmark */}
        <div className="font-display text-[22px] font-bold tracking-normal uppercase text-th-ink whitespace-nowrap shrink-0">
          Nymphes Web Editor
        </div>

        {/* Zone 2: Clean single-line navigation tabs */}
        <nav
          className="flex items-center gap-6 overflow-x-auto"
          aria-label="Workspace sections"
        >
          {(
            [
              { id: 'panel', label: 'Front Panel' },
              { id: 'matrix', label: 'Mod Matrix' },
              { id: 'patches', label: 'Patches' },
              { id: 'log', label: 'MIDI Log' },
            ] as Array<{ id: ActiveTab; label: string }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-1 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-th-accent text-th-ink'
                    : 'border-transparent text-th-ink-muted hover:text-th-ink'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Theme toggle + primary connection action */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div
            className="flex items-center rounded-sm border border-th-border-input bg-th-well p-0.5"
            role="group"
            aria-label="Color theme"
          >
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-pressed={theme === 'dark'}
              title="Dark Studio theme"
              className={`flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded-[2px] transition-colors whitespace-nowrap cursor-pointer ${
                theme === 'dark'
                  ? 'bg-th-elevated text-th-ink'
                  : 'text-th-ink-muted hover:text-th-ink'
              }`}
            >
              <ThemeSwatch theme="dark" />
              Dark
            </button>
            <button
              type="button"
              onClick={() => setTheme('nymphes')}
              aria-pressed={theme === 'nymphes'}
              title="Nymphes Blue front panel theme"
              className={`flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded-[2px] transition-colors whitespace-nowrap cursor-pointer ${
                theme === 'nymphes'
                  ? 'bg-th-elevated text-th-ink'
                  : 'text-th-ink-muted hover:text-th-ink'
              }`}
            >
              <ThemeSwatch theme="nymphes" />
              Nymphes
            </button>
          </div>

          <button
            type="button"
            onClick={midi.status === 'connected' ? midi.refreshPorts : midi.connect}
            disabled={midi.status === 'unsupported' || midi.status === 'requesting'}
            className={`flex items-center gap-2 px-3.5 py-1.5 text-[12px] font-medium rounded-sm border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              midi.status === 'connected'
                ? 'bg-th-connected-bg border-th-accent-2 text-th-accent-2-hi hover:bg-th-connected-bg-hover'
                : 'bg-th-accent border-th-accent text-th-on-accent hover:bg-th-accent-hover'
            }`}
          >
            <Usb className="w-3.5 h-3.5" />
            {midi.status === 'unsupported'
              ? 'Use Chrome / Edge'
              : midi.status === 'requesting'
                ? 'Connecting…'
                : midi.status === 'connected'
                  ? 'MIDI Ready'
                  : 'Connect MIDI'}
          </button>
        </div>
      </header>

      {/* Workspace Hardware Connection & Patch Sync Toolbar */}
      <div
        style={{ boxShadow: 'var(--th-toolbar-shadow)' }}
        className="px-5 py-2.5 bg-th-toolbar border-b border-th-border-sub flex flex-wrap items-center justify-between gap-x-5 gap-y-2"
      >
        {/* Left: MIDI Ports & Channel */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <label htmlFor="midi-in-select" className="text-[11px] text-th-ink-dim whitespace-nowrap">
              In
            </label>
            <select
              id="midi-in-select"
              value={midi.selectedInputId}
              onChange={(e) => midi.setSelectedInputId(e.target.value)}
              disabled={midi.status !== 'connected' || midi.inputs.length === 0}
              className="max-w-[180px] px-2 py-1 text-[11.5px] bg-th-well border border-th-border-input rounded-sm text-th-ink outline-none focus:border-th-accent disabled:text-th-ink-faint"
            >
              {midi.inputs.length === 0 ? (
                <option value="">No MIDI Input</option>
              ) : (
                midi.inputs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="midi-out-select" className="text-[11px] text-th-ink-dim whitespace-nowrap">
              Out
            </label>
            <select
              id="midi-out-select"
              value={midi.selectedOutputId}
              onChange={(e) => midi.setSelectedOutputId(e.target.value)}
              disabled={midi.status !== 'connected' || midi.outputs.length === 0}
              className="max-w-[180px] px-2 py-1 text-[11.5px] bg-th-well border border-th-border-input rounded-sm text-th-ink outline-none focus:border-th-accent disabled:text-th-ink-faint"
            >
              {midi.outputs.length === 0 ? (
                <option value="">No MIDI Output</option>
              ) : (
                midi.outputs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <select
            aria-label="MIDI Channel"
            value={midi.channel}
            onChange={(e) => midi.setChannel(Number(e.target.value))}
            className="px-2 py-1 text-[11.5px] font-mono bg-th-well border border-th-border-input rounded-sm text-th-ink outline-none focus:border-th-accent tabular-nums"
          >
            {Array.from({ length: 16 }, (_, i) => (
              <option key={i} value={i}>
                Ch {i + 1}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => midi.setOmniRx((v) => !v)}
            title="When enabled, physical slider moves update the UI on any MIDI channel"
            className={`px-2 py-1 text-[11px] font-medium rounded-sm border transition-colors whitespace-nowrap cursor-pointer ${
              midi.omniRx
                ? 'bg-th-accent/15 border-th-accent/70 text-th-accent'
                : 'bg-th-well border-th-border-input text-th-ink-muted hover:text-th-ink'
            }`}
          >
            Omni RX
          </button>

          <button
            type="button"
            onClick={midi.refreshPorts}
            aria-label="Refresh MIDI devices"
            title="Rescan USB MIDI ports"
            className="p-1.5 rounded-sm border border-th-border-input bg-th-well text-th-ink-muted hover:text-th-ink hover:border-th-border-strong cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Center / Right: Patch Metadata + Sync Actions */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-[12px] text-th-ink-muted">
            <span className="font-mono text-th-ink tabular-nums">
              {hwBank === 'factory' ? 'Factory' : 'User'} · {formatSlotCode(hwSlotIndex)}
            </span>
            <span aria-hidden="true">/</span>
            <span className="text-th-ink-2 font-medium max-w-[160px] truncate">
              {activePatch ? activePatch.name : 'Unsaved Patch'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 pl-2 border-l border-th-border-sub">
            <button
              type="button"
              onClick={handlePushAll}
              disabled={midi.isPushing}
              title="Send every front-panel parameter and all 4 modulation sources to the Nymphes"
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-sm border border-th-border-input bg-th-elevated text-th-ink hover:border-th-accent hover:text-th-accent disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3 h-3" />
              {midi.isPushing ? 'Sending…' : 'Push All'}
            </button>
            <button
              type="button"
              onClick={handleQuickSave}
              title={
                activePatch
                  ? `Overwrite "${activePatch.name}" in local library`
                  : 'Open Patches tab to save as a new patch'
              }
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-sm border border-th-border-input bg-th-ctrl text-th-ink-2 hover:border-th-border-strong whitespace-nowrap cursor-pointer"
            >
              <Save className="w-3 h-3" />
              Save
            </button>
            <button
              type="button"
              onClick={handleInitPatch}
              title="Reset all parameters to Init Saw"
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-sm border border-th-border-input bg-th-ctrl text-th-ink-3 hover:text-th-ink hover:border-th-border-strong whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Init
            </button>
            <button
              type="button"
              onClick={handleRandomizePatch}
              title="Randomize oscillator, filter, envelopes, LFO, and reverb"
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-sm border border-th-border-input bg-th-ctrl text-th-ink-3 hover:text-th-ink hover:border-th-border-strong whitespace-nowrap cursor-pointer"
            >
              <Dices className="w-3 h-3" />
              Random
            </button>
          </div>
        </div>
        </div>
      </div>

      {/* Inline alerts / feedback */}
      {midi.status === 'unsupported' && (
        <div className="px-5 py-2 bg-[#2a1f1b] border-b border-[#59382a] text-[12px] text-[#f0c0a5]">
          Web MIDI API is not available in this browser. Open this app in Google Chrome or Microsoft Edge on Windows 11 to connect your Dreadbox Nymphes via USB.
        </div>
      )}
      {midi.status === 'error' && midi.errorMessage && (
        <div className="px-5 py-2 bg-[#2a1b1b] border-b border-[#5e3232] text-[12px] text-[#f0b4b4]">
          MIDI connection failed: {midi.errorMessage}
        </div>
      )}
      {midi.status === 'connected' && midi.errorMessage && (
        <div className="px-5 py-2 bg-[#2a1f16] border-b border-[#664526] text-[12px] text-[#f5c798] flex flex-wrap items-center justify-between gap-2">
          <span>{midi.errorMessage}</span>
          <button
            type="button"
            onClick={midi.connect}
            className="px-2.5 py-0.5 text-[11px] font-medium rounded-sm border border-th-accent/70 bg-th-ctrl text-[#f5c798] hover:border-th-accent hover:text-th-ink whitespace-nowrap cursor-pointer"
          >
            Retry SysEx
          </button>
        </div>
      )}
      {toastText && (
        <div className="fixed bottom-20 right-5 z-40 px-3.5 py-2 rounded-sm bg-th-raised border border-th-border-strong text-[12px] text-th-ink shadow-lg pointer-events-none">
          {toastText}
        </div>
      )}

      {/* Main Workspace Viewport */}
      <main className="w-full max-w-[1600px] mx-auto px-5 py-4">
        {activeTab === 'panel' && (
          <FrontPanel
            params={patchState.params}
            savedParams={baselineParams}
            hwFlashes={hwFlashes}
            theme={theme}
            onParamChange={handleParamChange}
          />
        )}

        {activeTab === 'matrix' && (
          <ModMatrixView
            params={patchState.params}
            savedParams={baselineParams}
            modMatrix={patchState.modMatrix}
            activeSource={activeModSource}
            hwFlashes={hwFlashes}
            theme={theme}
            onSelectSource={handleSelectModSource}
            onParamChange={handleParamChange}
            onModDepthChange={handleModDepthChange}
            onClearSource={handleClearModSource}
          />
        )}

        {activeTab === 'patches' && (
          <PatchesView
            patches={patches}
            activePatchId={activePatchId}
            hwBank={hwBank}
            hwSlotIndex={hwSlotIndex}
            hasOutput={midi.hasConnectedOutput}
            onLoadPatch={handleLoadPatch}
            onSaveAsNew={handleSaveAsNew}
            onOverwritePatch={handleOverwritePatch}
            onDuplicatePatch={handleDuplicatePatch}
            onDeletePatch={handleDeletePatch}
            onImportPatches={handleImportPatches}
            onSendProgramChange={handleSendProgramChange}
          />
        )}

        {activeTab === 'log' && (
          <MidiLogView
            paused={midi.logPaused}
            sysexEnabled={midi.sysexEnabled}
            hasOutput={midi.hasConnectedOutput}
            lastSysEx={midi.lastSysEx}
            onRequestSysExDump={() => {
              const ok = midi.requestSysExDump();
              showToast(
                ok
                  ? 'Sent SysEx dump request (F0 00 21 35 06 02 F7)'
                  : 'Connect MIDI Output and allow SysEx permission first'
              );
            }}
            onClearLastSysEx={midi.clearLastSysEx}
            onTogglePause={() => midi.setLogPaused((p) => !p)}
            onClear={midi.clearLogs}
          />
        )}
      </main>

      {/* Bottom 16-Step MIDI Sequencer Bar */}
      <SequencerBar
        modWheel={modWheel}
        pitchBend={pitchBend}
        sustain={sustain}
        hasOutput={midi.hasConnectedOutput}
        onNoteOn={midi.sendNoteOn}
        onNoteOff={midi.sendNoteOff}
        onModWheelChange={handleModWheelChange}
        onPitchBendChange={handlePitchBendChange}
        onSustainChange={handleSustainChange}
        onPanic={handlePanic}
      />

      {/* Page Footer */}
      <footer className="mt-auto w-full border-t border-th-border-sub bg-th-chrome/60">
        <div className="w-full max-w-[1600px] mx-auto px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-th-ink-dim">
          <span>© {new Date().getFullYear()} Umberto Boldarin · Nymphes MIDI Editor</span>
          <span>GPL-3.0 License</span>
        </div>
      </footer>
    </div>
  );
}
