import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CC_TO_MOD_DEST,
  CC_TO_PARAM,
  getCcLabel,
  MOD_SOURCE_BY_ID,
  MOD_SOURCE_BY_VALUE,
  MOD_SOURCES,
  ModSourceId,
  NymphesPatchState,
  SYNTH_PARAMS,
  UTILITY_CC,
} from './nymphesParams';
import {
  DecodedNymphesPreset,
  formatDecodedPresetReport,
  parseNymphesPresetSysEx,
} from './nymphesSysEx';
import { readStorageJson, writeStorageJson } from '../utils/storage';
import { formatNowTime, MidiLogEntry, midiLogStore } from './midiLogStore';

export type { MidiLogEntry };

// Minimal ambient types for Web MIDI API to avoid requiring @types/webmidi
export interface MidiPortInfo {
  id: string;
  name: string;
  manufacturer: string;
  state: 'connected' | 'disconnected';
}

interface RawMidiPort {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  state: 'connected' | 'disconnected';
}

interface RawMidiInput extends RawMidiPort {
  onmidimessage: ((event: { data: Uint8Array; timeStamp: number }) => void) | null;
}

interface RawMidiOutput extends RawMidiPort {
  send: (data: number[] | Uint8Array, timestamp?: number) => void;
}

interface RawMidiAccess {
  inputs: Map<string, RawMidiInput>;
  outputs: Map<string, RawMidiOutput>;
  onstatechange: ((event: { port: RawMidiPort }) => void) | null;
}

export interface LastSysExCapture {
  time: string;
  length: number;
  isDreadbox: boolean;
  summary: string;
  hex: string;
  decodedSummary?: string;
  decodedReport?: string;
  decodedPreset?: DecodedNymphesPreset;
}

export type MidiConnectionStatus =
  | 'unsupported'
  | 'idle'
  | 'requesting'
  | 'connected'
  | 'error';

const SETTINGS_STORAGE_KEY = 'nymphes-midi-settings-v1';

interface SavedMidiSettings {
  inputName?: string;
  outputName?: string;
  channel: number; // 0..15
  omniRx: boolean;
}

function loadMidiSettings(): SavedMidiSettings {
  const parsed = readStorageJson<Partial<SavedMidiSettings>>(SETTINGS_STORAGE_KEY);
  if (parsed) {
    return {
      inputName: parsed.inputName,
      outputName: parsed.outputName,
      channel: typeof parsed.channel === 'number' ? Math.max(0, Math.min(15, parsed.channel)) : 0,
      omniRx: typeof parsed.omniRx === 'boolean' ? parsed.omniRx : true,
    };
  }
  return { channel: 0, omniRx: true };
}

function saveMidiSettings(settings: SavedMidiSettings) {
  writeStorageJson(SETTINGS_STORAGE_KEY, settings);
}

function bytesToHex(data: number[] | Uint8Array): string {
  return Array.from(data)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}

export interface UseNymphesMidiCallbacks {
  onParamFromHw: (paramKey: string, value: number, cc: number, channel: number) => void;
  onModDepthFromHw: (cc: number, value: number, channel: number) => void;
  onModSourceFromHw: (sourceId: ModSourceId, channel: number) => void;
  onBankFromHw: (bank: 'user' | 'factory', channel: number) => void;
  onProgramFromHw: (program: number, channel: number) => void;
  onModWheelFromHw: (value: number, channel: number) => void;
  onSustainFromHw: (down: boolean, channel: number) => void;
  onPitchBendFromHw?: (value: number, channel: number) => void;
  onSysExPresetFromHw?: (preset: DecodedNymphesPreset) => void;
}

export function useNymphesMidi(callbacks: UseNymphesMidiCallbacks) {
  const isSupported =
    typeof navigator !== 'undefined' && typeof (navigator as Navigator & { requestMIDIAccess?: unknown }).requestMIDIAccess === 'function';

  const initialSettings = useRef<SavedMidiSettings>(loadMidiSettings());
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const accessRef = useRef<RawMidiAccess | null>(null);
  const activeInputRef = useRef<RawMidiInput | null>(null);
  const activeOutputRef = useRef<RawMidiOutput | null>(null);

  // Echo guard: tracks recent UI-originated CC values so MIDI Thru loops don't trigger fake HW flashes
  const lastUiSentRef = useRef<Map<number, { value: number; ts: number }>>(new Map());
  const logPausedRef = useRef(false);
  const pushTimerRef = useRef<number | null>(null);
  const sysexTimersRef = useRef<number[]>([]);

  const [status, setStatus] = useState<MidiConnectionStatus>(
    isSupported ? 'idle' : 'unsupported'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [inputs, setInputs] = useState<MidiPortInfo[]>([]);
  const [outputs, setOutputs] = useState<MidiPortInfo[]>([]);
  const [selectedInputId, setSelectedInputId] = useState<string>('');
  const [selectedOutputId, setSelectedOutputId] = useState<string>('');
  const [channel, setChannel] = useState<number>(initialSettings.current.channel);
  const [omniRx, setOmniRx] = useState<boolean>(initialSettings.current.omniRx);
  const [logPaused, setLogPaused] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [sysexEnabled, setSysexEnabled] = useState(false);
  const [lastSysEx, setLastSysEx] = useState<LastSysExCapture | null>(null);

  const channelRef = useRef(channel);
  channelRef.current = channel;
  const omniRxRef = useRef(omniRx);
  omniRxRef.current = omniRx;

  useEffect(() => {
    logPausedRef.current = logPaused;
  }, [logPaused]);

  const appendLog = useCallback((entry: Omit<MidiLogEntry, 'id' | 'time'>) => {
    if (logPausedRef.current) return;
    midiLogStore.append(entry);
  }, []);

  const clearLogs = useCallback(() => {
    midiLogStore.clear();
  }, []);

  const syncPortLists = useCallback((access: RawMidiAccess) => {
    const nextInputs: MidiPortInfo[] = [];
    access.inputs.forEach((p) => {
      nextInputs.push({
        id: p.id,
        name: p.name || `MIDI In ${p.id}`,
        manufacturer: p.manufacturer || '',
        state: p.state,
      });
    });

    const nextOutputs: MidiPortInfo[] = [];
    access.outputs.forEach((p) => {
      nextOutputs.push({
        id: p.id,
        name: p.name || `MIDI Out ${p.id}`,
        manufacturer: p.manufacturer || '',
        state: p.state,
      });
    });

    setInputs(nextInputs);
    setOutputs(nextOutputs);

    setSelectedInputId((prev) => {
      if (prev && nextInputs.some((p) => p.id === prev)) return prev;
      const savedName = initialSettings.current.inputName;
      if (savedName) {
        const matchSaved = nextInputs.find((p) => p.name === savedName);
        if (matchSaved) return matchSaved.id;
      }
      const matchNymphes = nextInputs.find((p) =>
        /nymphes|dreadbox/i.test(`${p.name} ${p.manufacturer}`)
      );
      return matchNymphes?.id || nextInputs[0]?.id || '';
    });

    setSelectedOutputId((prev) => {
      if (prev && nextOutputs.some((p) => p.id === prev)) return prev;
      const savedName = initialSettings.current.outputName;
      if (savedName) {
        const matchSaved = nextOutputs.find((p) => p.name === savedName);
        if (matchSaved) return matchSaved.id;
      }
      const matchNymphes = nextOutputs.find((p) =>
        /nymphes|dreadbox/i.test(`${p.name} ${p.manufacturer}`)
      );
      return matchNymphes?.id || nextOutputs[0]?.id || '';
    });
  }, []);

  const handleIncomingMessage = useCallback(
    (event: { data: Uint8Array; timeStamp: number }) => {
      try {
        const data = event.data;
        if (!data || data.length === 0) return;
        const statusByte = data[0];

        // Handle System Exclusive (0xF0 ... 0xF7) for Dreadbox Nymphes v2+ preset dumps.
        // Copy bytes and defer parsing outside the native Web MIDI IPC callback to keep
        // Chromium on Windows 11 responsive and avoid callback deadlocks/crashes.
        if (statusByte === 0xf0) {
          const copy = new Uint8Array(data);
          const timerId = window.setTimeout(() => {
            sysexTimersRef.current = sysexTimersRef.current.filter((id) => id !== timerId);
            try {
              const isDreadbox =
                copy.length >= 4 &&
                copy[1] === 0x00 &&
                copy[2] === 0x21 &&
                copy[3] === 0x35;
              let summary = 'SysEx Message';
              let decodedSummary: string | undefined;
              let decodedReport: string | undefined;
              let decodedPreset: DecodedNymphesPreset | undefined;
              if (isDreadbox) {
                try {
                  const parsed = parseNymphesPresetSysEx(copy);
                  if (parsed) {
                    decodedPreset = parsed;
                    summary = `Nymphes Preset (${parsed.flag} · ${parsed.page} ${parsed.slotLabel})`;
                    const nonZeroMain = parsed.mainParams.filter((v) => v && v > 0.0005).length;
                    const nonZeroMod = parsed.modMatrix.reduce(
                      (acc, row) => acc + row.filter((v) => v && Math.abs(v) > 0.0005).length,
                      0
                    );
                    decodedSummary = `Protobuf OK · f1=${parsed.mainParams.length} (${nonZeroMain} active) · f2=[${parsed.group2
                      .map((v) => Math.round((v ?? 0) * 127))
                      .join(',')}] · mod=${nonZeroMod} active`;
                    decodedReport = formatDecodedPresetReport(parsed);
                    callbacksRef.current.onSysExPresetFromHw?.(parsed);
                  } else if (copy.length >= 10 && copy[4] === 0x00 && copy[5] === 0x06) {
                    const flag = copy[6] === 1 ? 'Save' : 'Preview';
                    const bankPage = copy[7] === 1 ? 'Factory' : 'User';
                    const bankLetter = ['A', 'B', 'C', 'D', 'E', 'F', 'G'][copy[8] - 1] ?? `B${copy[8]}`;
                    summary = `Nymphes Preset (${flag} · ${bankPage} ${bankLetter}${copy[9]})`;
                  } else {
                    summary = 'Dreadbox SysEx';
                  }
                } catch {
                  summary = 'Dreadbox SysEx (unparsed)';
                  decodedPreset = undefined;
                  decodedReport = undefined;
                  decodedSummary = undefined;
                }
              }
              const fullHex =
                copy.length <= 8192
                  ? bytesToHex(copy)
                  : `${bytesToHex(copy.slice(0, 256))} … (${copy.length} B total)`;
              const previewHex =
                copy.length > 16
                  ? `${bytesToHex(copy.slice(0, 16))} …`
                  : fullHex;

              setLastSysEx({
                time: formatNowTime(),
                length: copy.length,
                isDreadbox,
                summary,
                hex: fullHex,
                decodedSummary,
                decodedReport,
                decodedPreset,
              });
              appendLog({
                direction: 'RX',
                channel: 0,
                type: 'SysEx',
                summary,
                valueText: `${copy.length} B`,
                hex: previewHex,
              });
            } catch {
              // Swallow unexpected errors from deferred SysEx handling
            }
          }, 0);
          sysexTimersRef.current.push(timerId);
          return;
        }

        // Ignore other system common and real-time clock/active sensing bytes (0xF1+)
        if (statusByte >= 0xf0 || statusByte < 0x80) return;

        const msgType = statusByte & 0xf0;
        const msgCh = statusByte & 0x0f; // 0..15

        if (!omniRxRef.current && msgCh !== channelRef.current) {
          return;
        }

        // Control Change (0xB0)
        if (msgType === 0xb0 && data.length >= 3) {
          const cc = data[1] & 0x7f;
          const value = data[2] & 0x7f;

          // Suppress exact echo of a message we just sent from the UI
          const recent = lastUiSentRef.current.get(cc);
          if (recent && recent.value === value && performance.now() - recent.ts < 85) {
            return;
          }

          if (!logPausedRef.current) {
            const label = getCcLabel(cc);
            appendLog({
              direction: 'RX',
              channel: msgCh + 1,
              type: 'CC',
              summary: `${label} (CC ${cc})`,
              valueText: `${value}`,
              hex: bytesToHex(data),
            });
          }

          if (cc === UTILITY_CC.bankSelect) {
            callbacksRef.current.onBankFromHw(value === 1 ? 'factory' : 'user', msgCh);
            return;
          }

          if (cc === UTILITY_CC.modWheel) {
            callbacksRef.current.onModWheelFromHw(value, msgCh);
            return;
          }

          if (cc === UTILITY_CC.sustain) {
            callbacksRef.current.onSustainFromHw(value >= 64, msgCh);
            return;
          }

          if (cc === UTILITY_CC.modSourceSelect) {
            const sourceId = MOD_SOURCE_BY_VALUE[Math.min(3, Math.max(0, value))];
            if (sourceId) {
              callbacksRef.current.onModSourceFromHw(sourceId, msgCh);
            }
            return;
          }

          const param = CC_TO_PARAM[cc];
          if (param) {
            callbacksRef.current.onParamFromHw(param.key, value, cc, msgCh);
            return;
          }

          if (CC_TO_MOD_DEST[cc]) {
            callbacksRef.current.onModDepthFromHw(cc, value, msgCh);
          }
          return;
        }

        // Program Change (0xC0)
        if (msgType === 0xc0 && data.length >= 2) {
          const program = data[1] & 0x7f;
          if (!logPausedRef.current) {
            appendLog({
              direction: 'RX',
              channel: msgCh + 1,
              type: 'PC',
              summary: 'Program Change',
              valueText: `${program}`,
              hex: bytesToHex(data),
            });
          }
          callbacksRef.current.onProgramFromHw(program, msgCh);
          return;
        }

        if (logPausedRef.current) return;

        // Note On / Off
        if ((msgType === 0x90 || msgType === 0x80) && data.length >= 3) {
          const note = data[1] & 0x7f;
          const vel = data[2] & 0x7f;
          const isNoteOn = msgType === 0x90 && vel > 0;
          appendLog({
            direction: 'RX',
            channel: msgCh + 1,
            type: isNoteOn ? 'Note On' : 'Note Off',
            summary: `Note ${note}`,
            valueText: isNoteOn ? `vel ${vel}` : 'off',
            hex: bytesToHex(data),
          });
          return;
        }

        // Channel Aftertouch
        if (msgType === 0xd0 && data.length >= 2) {
          appendLog({
            direction: 'RX',
            channel: msgCh + 1,
            type: 'Aftertouch',
            summary: 'Channel Pressure',
            valueText: `${data[1] & 0x7f}`,
            hex: bytesToHex(data),
          });
          return;
        }

        // Pitch Bend
        if (msgType === 0xe0 && data.length >= 3) {
          const raw14 = ((data[2] & 0x7f) << 7) | (data[1] & 0x7f);
          const bend = raw14 - 8192;
          callbacksRef.current.onPitchBendFromHw?.(raw14, msgCh);
          appendLog({
            direction: 'RX',
            channel: msgCh + 1,
            type: 'Pitch Bend',
            summary: 'Pitch Bend',
            valueText: `${bend}`,
            hex: bytesToHex(data),
          });
          return;
        }

        appendLog({
          direction: 'RX',
          channel: msgCh + 1,
          type: 'Other',
          summary: 'MIDI Message',
          valueText: `${data.length} B`,
          hex: bytesToHex(data),
        });
      } catch {
        // Guard Chromium Web MIDI callback from uncaught exceptions
      }
    },
    [appendLog]
  );

  // Attach/detach input listener whenever selectedInputId changes
  useEffect(() => {
    const access = accessRef.current;
    if (activeInputRef.current) {
      activeInputRef.current.onmidimessage = null;
      activeInputRef.current = null;
    }
    if (!access || !selectedInputId) return;
    const port = access.inputs.get(selectedInputId);
    if (port) {
      port.onmidimessage = handleIncomingMessage;
      activeInputRef.current = port;
      const info = { ...initialSettings.current, inputName: port.name || undefined };
      initialSettings.current = info;
      saveMidiSettings({
        inputName: info.inputName,
        outputName: info.outputName,
        channel: channelRef.current,
        omniRx: omniRxRef.current,
      });
    }
    return () => {
      if (activeInputRef.current) {
        activeInputRef.current.onmidimessage = null;
      }
    };
  }, [selectedInputId, status, handleIncomingMessage]);

  // Bind output reference whenever selectedOutputId changes
  useEffect(() => {
    const access = accessRef.current;
    activeOutputRef.current = null;
    if (!access || !selectedOutputId) return;
    const port = access.outputs.get(selectedOutputId);
    if (port) {
      activeOutputRef.current = port;
      const info = { ...initialSettings.current, outputName: port.name || undefined };
      initialSettings.current = info;
      saveMidiSettings({
        inputName: info.inputName,
        outputName: info.outputName,
        channel: channelRef.current,
        omniRx: omniRxRef.current,
      });
    }
  }, [selectedOutputId, status]);

  // Persist channel & omniRx
  useEffect(() => {
    saveMidiSettings({
      inputName: initialSettings.current.inputName,
      outputName: initialSettings.current.outputName,
      channel,
      omniRx,
    });
  }, [channel, omniRx]);

  const connect = useCallback(async () => {
    if (!isSupported) {
      setStatus('unsupported');
      return;
    }
    setStatus('requesting');
    setErrorMessage(null);
    const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error(label)), ms);
        promise.then(
          (val) => {
            window.clearTimeout(timer);
            resolve(val);
          },
          (err) => {
            window.clearTimeout(timer);
            reject(err);
          }
        );
      });

    try {
      const requestMIDIAccess = (
        navigator as Navigator & {
          requestMIDIAccess: (opts?: { sysex?: boolean }) => Promise<RawMidiAccess>;
        }
      ).requestMIDIAccess;
      let access: RawMidiAccess;
      try {
        access = await withTimeout(
          requestMIDIAccess.call(navigator, { sysex: true }),
          8000,
          'SysEx MIDI request timed out.'
        );
        setSysexEnabled(true);
      } catch (sysexErr) {
        const errDetail =
          sysexErr instanceof Error
            ? `${sysexErr.name}: ${sysexErr.message}`
            : String(sysexErr);
        // Fallback to standard MIDI if SysEx permission is denied, blocked, or stalled
        try {
          access = await withTimeout(
            requestMIDIAccess.call(navigator, { sysex: false }),
            6000,
            'MIDI connection timed out. Close background Chrome/Edge processes (Task Manager) or power-cycle the Nymphes.'
          );
          setSysexEnabled(false);
          setErrorMessage(`Connected without SysEx (${errDetail}).`);
        } catch (fallbackErr) {
          throw fallbackErr;
        }
      }
      accessRef.current = access;
      syncPortLists(access);
      access.onstatechange = () => {
        syncPortLists(access);
      };
      setStatus('connected');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'MIDI access was blocked. Allow MIDI device permissions in Chrome or Edge.';
      setErrorMessage(message);
      setStatus('error');
    }
  }, [isSupported, syncPortLists]);

  const refreshPorts = useCallback(() => {
    if (accessRef.current) {
      syncPortLists(accessRef.current);
    } else if (isSupported) {
      void connect();
    }
  }, [syncPortLists, isSupported, connect]);

  // Attempt silent auto-connect on mount in Chromium browsers where permission may already be granted
  useEffect(() => {
    return () => {
      if (pushTimerRef.current !== null) {
        window.clearTimeout(pushTimerRef.current);
      }
      midiLogStore.cancelPendingFlush();
      for (const timerId of sysexTimersRef.current) {
        window.clearTimeout(timerId);
      }
      sysexTimersRef.current = [];
      if (activeInputRef.current) {
        activeInputRef.current.onmidimessage = null;
      }
      if (accessRef.current) {
        accessRef.current.onstatechange = null;
      }
    };
  }, []);

  const sendCC = useCallback(
    (cc: number, value: number, logLabel?: string) => {
      const clampedCc = Math.max(0, Math.min(127, Math.round(cc)));
      const clampedVal = Math.max(0, Math.min(127, Math.round(value)));
      const ch = channelRef.current;
      const bytes = [0xb0 | ch, clampedCc, clampedVal];
      lastUiSentRef.current.set(clampedCc, { value: clampedVal, ts: performance.now() });

      const out = activeOutputRef.current;
      if (out) {
        try {
          out.send(bytes);
        } catch {
          // Port may have disconnected
        }
      }

      if (out) {
        appendLog({
          direction: 'TX',
          channel: ch + 1,
          type: 'CC',
          summary: logLabel ? `${logLabel} (CC ${clampedCc})` : `${getCcLabel(clampedCc)} (CC ${clampedCc})`,
          valueText: `${clampedVal}`,
          hex: bytesToHex(bytes),
        });
      }
    },
    [appendLog]
  );

  const sendProgramChange = useCallback(
    (bank: 'user' | 'factory', slotIndex: number) => {
      const ch = channelRef.current;
      const clampedSlot = Math.max(0, Math.min(48, Math.round(slotIndex)));
      const bankVal = bank === 'factory' ? 1 : 0;
      const out = activeOutputRef.current;
      if (out) {
        try {
          const bankBytes = [0xb0 | ch, UTILITY_CC.bankSelect, bankVal];
          const pcBytes = [0xc0 | ch, clampedSlot];
          lastUiSentRef.current.set(UTILITY_CC.bankSelect, {
            value: bankVal,
            ts: performance.now(),
          });
          out.send(bankBytes);
          out.send(pcBytes);
          appendLog({
            direction: 'TX',
            channel: ch + 1,
            type: 'CC',
            summary: `Bank Select (CC 0)`,
            valueText: bank === 'factory' ? 'Factory (1)' : 'User (0)',
            hex: bytesToHex(bankBytes),
          });
          appendLog({
            direction: 'TX',
            channel: ch + 1,
            type: 'PC',
            summary: `Program Change`,
            valueText: `${clampedSlot}`,
            hex: bytesToHex(pcBytes),
          });
        } catch {
          // ignore send errors
        }
      }
    },
    [appendLog]
  );

  const sendNoteOn = useCallback(
    (note: number, velocity: number) => {
      const out = activeOutputRef.current;
      const ch = channelRef.current;
      const bytes = [0x90 | ch, note & 0x7f, Math.max(1, Math.min(127, Math.round(velocity)))];
      if (out) {
        try {
          out.send(bytes);
        } catch {
          // ignore
        }
        appendLog({
          direction: 'TX',
          channel: ch + 1,
          type: 'Note On',
          summary: `Note ${note}`,
          valueText: `vel ${bytes[2]}`,
          hex: bytesToHex(bytes),
        });
      }
    },
    [appendLog]
  );

  const sendNoteOff = useCallback(
    (note: number) => {
      const out = activeOutputRef.current;
      const ch = channelRef.current;
      const bytes = [0x80 | ch, note & 0x7f, 0];
      if (out) {
        try {
          out.send(bytes);
        } catch {
          // ignore
        }
        appendLog({
          direction: 'TX',
          channel: ch + 1,
          type: 'Note Off',
          summary: `Note ${note}`,
          valueText: 'off',
          hex: bytesToHex(bytes),
        });
      }
    },
    [appendLog]
  );

  const sendPitchBend = useCallback(
    (value: number) => {
      const out = activeOutputRef.current;
      const ch = channelRef.current;
      const clamped = Math.max(0, Math.min(16383, Math.round(value)));
      const lsb = clamped & 0x7f;
      const msb = (clamped >> 7) & 0x7f;
      const bytes = [0xe0 | ch, lsb, msb];
      if (out) {
        try {
          out.send(bytes);
        } catch {
          // ignore
        }
        appendLog({
          direction: 'TX',
          channel: ch + 1,
          type: 'Pitch Bend',
          summary: 'Pitch Bend',
          valueText: `${clamped - 8192}`,
          hex: bytesToHex(bytes),
        });
      }
    },
    [appendLog]
  );

  const requestSysExDump = useCallback(() => {
    const out = activeOutputRef.current;
    if (!out || !sysexEnabled) return false;
    // Dreadbox Nymphes v2.1 preset dump request: F0 00 21 35 06 02 F7
    const bytes = [0xf0, 0x00, 0x21, 0x35, 0x06, 0x02, 0xf7];
    try {
      out.send(bytes);
      appendLog({
        direction: 'TX',
        channel: 0,
        type: 'SysEx',
        summary: 'Nymphes Dump Request (v2.1)',
        valueText: `${bytes.length} B`,
        hex: bytesToHex(bytes),
      });
      return true;
    } catch {
      return false;
    }
  }, [appendLog, sysexEnabled]);

  const clearLastSysEx = useCallback(() => {
    setLastSysEx(null);
  }, []);

  const sendPanic = useCallback(() => {
    sendCC(UTILITY_CC.sustain, 0, 'Sustain');
    sendCC(UTILITY_CC.allNotesOff, 0, 'All Notes Off');
    sendCC(UTILITY_CC.allSoundsOff, 0, 'All Sounds Off');
  }, [sendCC]);

  const sendCCBatch = useCallback(
    (queue: Array<{ cc: number; value: number; label?: string }>) => {
      if (pushTimerRef.current !== null) {
        window.clearTimeout(pushTimerRef.current);
        pushTimerRef.current = null;
      }
      if (queue.length === 0) {
        setIsPushing(false);
        return;
      }

      setIsPushing(true);
      let idx = 0;

      const step = () => {
        // Send small bursts of 3 messages every 8ms
        for (let i = 0; i < 3 && idx < queue.length; i++, idx++) {
          const item = queue[idx];
          sendCC(item.cc, item.value, item.label);
        }
        if (idx < queue.length) {
          pushTimerRef.current = window.setTimeout(step, 8);
        } else {
          pushTimerRef.current = null;
          setIsPushing(false);
        }
      };

      step();
    },
    [sendCC]
  );

  // Paced full patch push (3ms per CC so Windows USB-MIDI buffers stay rock-solid)
  const pushAllState = useCallback(
    (state: NymphesPatchState, activeModSource: ModSourceId) => {
      const queue: Array<{ cc: number; value: number; label: string }> = [];

      for (const param of SYNTH_PARAMS) {
        const val = state.params[param.key];
        if (typeof val === 'number') {
          queue.push({ cc: param.cc, value: val, label: param.label });
        }
      }

      for (const source of MOD_SOURCES) {
        queue.push({
          cc: UTILITY_CC.modSourceSelect,
          value: source.value,
          label: `Mod Source → ${source.label}`,
        });
        const map = state.modMatrix[source.id];
        if (map) {
          for (const [ccStr, depthVal] of Object.entries(map)) {
            queue.push({
              cc: Number(ccStr),
              value: depthVal,
              label: `${source.shortLabel} ${getCcLabel(Number(ccStr))}`,
            });
          }
        }
      }

      // Restore currently selected mod source at the end
      queue.push({
        cc: UTILITY_CC.modSourceSelect,
        value: MOD_SOURCE_BY_ID[activeModSource].value,
        label: `Mod Source → ${MOD_SOURCE_BY_ID[activeModSource].label}`,
      });

      sendCCBatch(queue);
    },
    [sendCCBatch]
  );

  const hasConnectedOutput = status === 'connected' && Boolean(selectedOutputId);
  const hasConnectedInput = status === 'connected' && Boolean(selectedInputId);

  return {
    isSupported,
    status,
    errorMessage,
    inputs,
    outputs,
    selectedInputId,
    selectedOutputId,
    setSelectedInputId,
    setSelectedOutputId,
    hasConnectedInput,
    hasConnectedOutput,
    channel,
    setChannel,
    omniRx,
    setOmniRx,
    connect,
    refreshPorts,
    sendCC,
    sendProgramChange,
    sendNoteOn,
    sendNoteOff,
    sendPitchBend,
    requestSysExDump,
    sendPanic,
    sendCCBatch,
    pushAllState,
    isPushing,
    sysexEnabled,
    lastSysEx,
    clearLastSysEx,
    logPaused,
    setLogPaused,
    clearLogs,
  };
}
