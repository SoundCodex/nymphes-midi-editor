export interface MidiLogEntry {
  id: number;
  time: string;
  direction: 'RX' | 'TX';
  channel: number;
  type: 'CC' | 'PC' | 'Note On' | 'Note Off' | 'Aftertouch' | 'Pitch Bend' | 'SysEx' | 'Other';
  summary: string;
  valueText: string;
  hex: string;
}

const MAX_LOGS = 250;
const MAX_PENDING = 300;

export function formatNowTime(): string {
  const d = new Date();
  const hh = d.getHours().toString().padStart(2, '0');
  const mm = d.getMinutes().toString().padStart(2, '0');
  const ss = d.getSeconds().toString().padStart(2, '0');
  const ms = d.getMilliseconds().toString().padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

let logs: MidiLogEntry[] = [];
let pending: MidiLogEntry[] = [];
let nextId = 1;
let flushRafId: number | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function flush() {
  flushRafId = null;
  if (pending.length === 0) return;
  const batch = pending;
  pending = [];
  // Newest entries first, capped at MAX_LOGS total
  const newestFirst = batch.length > MAX_LOGS ? batch.slice(-MAX_LOGS).reverse() : batch.reverse();
  const merged = newestFirst.concat(logs);
  logs = merged.length > MAX_LOGS ? merged.slice(0, MAX_LOGS) : merged;
  notify();
}

export const midiLogStore = {
  getSnapshot(): MidiLogEntry[] {
    return logs;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  append(entry: Omit<MidiLogEntry, 'id' | 'time'>): void {
    pending.push({
      ...entry,
      id: nextId++,
      time: formatNowTime(),
    });
    if (pending.length > MAX_PENDING) {
      pending = pending.slice(-MAX_LOGS);
    }
    if (flushRafId === null) {
      flushRafId = window.requestAnimationFrame(flush);
    }
  },

  clear(): void {
    pending = [];
    if (flushRafId !== null) {
      window.cancelAnimationFrame(flushRafId);
      flushRafId = null;
    }
    if (logs.length > 0) {
      logs = [];
      notify();
    }
  },

  cancelPendingFlush(): void {
    if (flushRafId !== null) {
      window.cancelAnimationFrame(flushRafId);
      flushRafId = null;
    }
  },
};
