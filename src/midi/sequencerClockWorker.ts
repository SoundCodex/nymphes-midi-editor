// Inline Web Worker clock source to keep MIDI sequencing rock-solid
// even when the browser window is minimized or in the background.
const WORKER_SCRIPT = `
let running = false;
let intervalMs = 125;
let nextTickAt = 0;
let tickTimer = null;
const noteOffTimers = new Map();

function clearTickTimer() {
  if (tickTimer !== null) {
    clearTimeout(tickTimer);
    tickTimer = null;
  }
}

function clearAllNoteOffs() {
  noteOffTimers.forEach((id) => clearTimeout(id));
  noteOffTimers.clear();
}

function scheduleNextTick() {
  clearTickTimer();
  if (!running) return;
  const delay = Math.max(0, nextTickAt - performance.now());
  tickTimer = setTimeout(() => {
    tickTimer = null;
    if (!running) return;
    const now = performance.now();
    // Avoid firing a catch-up burst if the system slept for a long period
    if (now - nextTickAt > 250) {
      nextTickAt = now + intervalMs;
    } else {
      nextTickAt += intervalMs;
    }
    self.postMessage({ type: 'tick' });
    scheduleNextTick();
  }, delay);
}

self.onmessage = (event) => {
  const msg = event.data;
  if (!msg || typeof msg.type !== 'string') return;

  if (msg.type === 'start') {
    intervalMs = Math.max(15, Number(msg.intervalMs) || 125);
    running = true;
    nextTickAt = performance.now() + intervalMs;
    self.postMessage({ type: 'tick' });
    scheduleNextTick();
  } else if (msg.type === 'interval') {
    intervalMs = Math.max(15, Number(msg.intervalMs) || 125);
    if (running) {
      const maxNext = performance.now() + intervalMs;
      if (nextTickAt > maxNext) {
        nextTickAt = maxNext;
        scheduleNextTick();
      }
    }
  } else if (msg.type === 'stop') {
    running = false;
    clearTickTimer();
    clearAllNoteOffs();
  } else if (msg.type === 'scheduleNoteOff') {
    const pitch = msg.pitch;
    const delayMs = Math.max(1, Number(msg.delayMs) || 25);
    const prev = noteOffTimers.get(pitch);
    if (prev !== undefined) clearTimeout(prev);
    const id = setTimeout(() => {
      noteOffTimers.delete(pitch);
      self.postMessage({ type: 'noteOff', pitch });
    }, delayMs);
    noteOffTimers.set(pitch, id);
  } else if (msg.type === 'cancelNoteOff') {
    const prev = noteOffTimers.get(msg.pitch);
    if (prev !== undefined) {
      clearTimeout(prev);
      noteOffTimers.delete(msg.pitch);
    }
  } else if (msg.type === 'clearAllNoteOffs') {
    clearAllNoteOffs();
  }
};
`;

export function createSequencerClockWorker(): { worker: Worker; revoke: () => void } | null {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  try {
    const blob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    return {
      worker,
      revoke: () => URL.revokeObjectURL(url),
    };
  } catch {
    return null;
  }
}
