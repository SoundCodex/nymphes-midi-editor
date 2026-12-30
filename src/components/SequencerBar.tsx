import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Dices,
  OctagonX,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import { ModWheel, PitchWheel } from './ModWheel';
import { useGlobalDrag } from '../hooks/useGlobalDrag';
import { createSequencerClockWorker } from '../midi/sequencerClockWorker';
import { readStorageJson, writeStorageJson } from '../utils/storage';

interface SequencerBarProps {
  modWheel: number;
  pitchBend: number;
  sustain: boolean;
  hasOutput: boolean;
  onNoteOn: (note: number, velocity: number) => void;
  onNoteOff: (note: number) => void;
  onModWheelChange: (value: number) => void;
  onPitchBendChange: (value: number) => void;
  onSustainChange: (down: boolean) => void;
  onPanic: () => void;
}

export interface PianoRollNote {
  id: string;
  pitch: number; // MIDI note 24..84
  start: number; // step index 0..15
  length: number; // duration in 1/16 steps (1..16 - start)
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

const SCALES: Record<string, number[]> = {
  Minor: [0, 2, 3, 5, 7, 8, 10],
  Major: [0, 2, 4, 5, 7, 9, 11],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Pentatonic: [0, 3, 5, 7, 10],
};

function formatMidiNote(note: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(note)));
  const name = NOTE_NAMES[clamped % 12];
  const octave = Math.floor(clamped / 12) - 1;
  return `${name}${octave}`;
}

let noteUidCounter = 1;
function makeNoteId(): string {
  return `n-${Date.now()}-${noteUidCounter++}`;
}

const STORAGE_KEY = 'nymphes-pianoroll-v2';
const DEFAULT_BASE_OCTAVE = 3;

interface SavedPianoRoll {
  bpm: number;
  loopStart: number;
  loopEnd: number;
  loopRange?: [number, number];
  velocity: number;
  scale: string;
  transpose: -12 | 0 | 12;
  notes: PianoRollNote[];
}

const MIN_MIDI_NOTE = 21; // A0 (full 88-key piano low end)
const MAX_MIDI_NOTE = 108; // C8 (full 88-key piano high end)
const FIXED_GATE_PCT = 95;
const ROW_HEIGHT = 18;
const VISIBLE_ROW_COUNT = 13; // ~1 octave visible at a time
const ALL_PIANO_ROWS = Array.from(
  { length: MAX_MIDI_NOTE - MIN_MIDI_NOTE + 1 },
  (_, i) => MAX_MIDI_NOTE - i
);

const clampMidi = (n: number) =>
  Math.max(MIN_MIDI_NOTE, Math.min(MAX_MIDI_NOTE, Math.round(n)));

function createDefaultNotes(): PianoRollNote[] {
  // Musical C minor progression with sustained chords & rhythmic notes inside C3–C4
  return [
    { id: 'def-1', pitch: 48, start: 0, length: 4 }, // C3 quarter
    { id: 'def-2', pitch: 55, start: 0, length: 2 }, // G3
    { id: 'def-3', pitch: 51, start: 2, length: 2 }, // D#3
    { id: 'def-4', pitch: 48, start: 4, length: 4 }, // C3 quarter
    { id: 'def-5', pitch: 58, start: 4, length: 2 }, // A#3
    { id: 'def-6', pitch: 55, start: 6, length: 2 }, // G3
    { id: 'def-7', pitch: 53, start: 8, length: 4 }, // F3 quarter
    { id: 'def-8', pitch: 60, start: 8, length: 2 }, // C4
    { id: 'def-9', pitch: 56, start: 10, length: 2 }, // G#3
    { id: 'def-10', pitch: 55, start: 12, length: 4 }, // G3 quarter
    { id: 'def-11', pitch: 58, start: 14, length: 2 }, // A#3
  ];
}

function loadSavedPianoRoll(): SavedPianoRoll {
  const parsed = readStorageJson<Partial<SavedPianoRoll>>(STORAGE_KEY);
  if (parsed && Array.isArray(parsed.notes)) {
    const hasLoopRange =
      Array.isArray(parsed.loopRange) &&
      parsed.loopRange.length === 2 &&
      typeof parsed.loopRange[0] === 'number' &&
      typeof parsed.loopRange[1] === 'number';
    const loopStart = hasLoopRange
      ? Math.max(0, Math.min(15, Math.round(parsed.loopRange![0])))
      : 0;
    const loopEnd = hasLoopRange
      ? Math.max(loopStart + 1, Math.min(16, Math.round(parsed.loopRange![1])))
      : 16;

    return {
      bpm: typeof parsed.bpm === 'number' ? Math.max(40, Math.min(240, parsed.bpm)) : 112,
      loopStart,
      loopEnd,
      velocity:
        typeof parsed.velocity === 'number'
          ? Math.max(1, Math.min(127, parsed.velocity))
          : 100,
      scale:
        typeof parsed.scale === 'string' && parsed.scale in SCALES
          ? parsed.scale
          : 'Minor',
      transpose:
        parsed.transpose === -12 || parsed.transpose === 12 ? parsed.transpose : 0,
      notes: parsed.notes
        .filter(
          (n) =>
            n &&
            typeof n.pitch === 'number' &&
            typeof n.start === 'number' &&
            typeof n.length === 'number'
        )
        .map((n) => {
          const start = Math.max(0, Math.min(15, Math.round(n.start)));
          return {
            id: typeof n.id === 'string' ? n.id : makeNoteId(),
            pitch: clampMidi(n.pitch),
            start,
            length: Math.max(1, Math.min(16 - start, Math.round(n.length))),
          };
        }),
    };
  }

  return {
    bpm: 112,
    loopStart: 0,
    loopEnd: 16,
    velocity: 100,
    scale: 'Minor',
    transpose: 0,
    notes: createDefaultNotes(),
  };
}

export const SequencerBar: React.FC<SequencerBarProps> = ({
  modWheel,
  pitchBend,
  sustain,
  hasOutput,
  onNoteOn,
  onNoteOff,
  onModWheelChange,
  onPitchBendChange,
  onSustainChange,
  onPanic,
}) => {
  const initial = useRef<SavedPianoRoll>(loadSavedPianoRoll()).current;

  const [notes, setNotes] = useState<PianoRollNote[]>(initial.notes);
  const [bpm, setBpm] = useState<number>(initial.bpm);
  const [bpmInput, setBpmInput] = useState<string>(String(initial.bpm));
  const [isEditingBpm, setIsEditingBpm] = useState(false);
  const bpmEscapeRef = useRef(false);
  const [loopStart, setLoopStart] = useState<number>(initial.loopStart);
  const [loopEnd, setLoopEnd] = useState<number>(initial.loopEnd);
  const [velocity, setVelocity] = useState<number>(initial.velocity);
  const [scale, setScale] = useState<string>(initial.scale);
  const [transpose, setTranspose] = useState<-12 | 0 | 12>(initial.transpose);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentStep, setCurrentStep] = useState<number>(-1);
  const [previewNote, setPreviewNote] = useState<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Refs for accurate playback callbacks without stale closures
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;
  const loopStartRef = useRef(loopStart);
  loopStartRef.current = loopStart;
  const loopEndRef = useRef(loopEnd);
  loopEndRef.current = loopEnd;
  const velocityRef = useRef(velocity);
  velocityRef.current = velocity;
  const transposeRef = useRef(transpose);
  transposeRef.current = transpose;
  const onNoteOnRef = useRef(onNoteOn);
  onNoteOnRef.current = onNoteOn;
  const onNoteOffRef = useRef(onNoteOff);
  onNoteOffRef.current = onNoteOff;

  const stepIndexRef = useRef(0);
  const workerRef = useRef<Worker | null>(null);
  const activePitchesRef = useRef<Set<number>>(new Set());
  // Fallback main-thread timers (used only if Web Worker is unavailable)
  const stepTimerRef = useRef<number | null>(null);
  const soundingTimersRef = useRef<Map<number, number>>(new Map());

  // Global drag state for drawing or resizing sustained notes across columns
  const gridBodyRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const noteDragRef = useRef<{
    noteId: string;
    pitch: number;
    anchorStart: number;
    gridLeft: number;
    gridWidth: number;
    isResize: boolean;
  } | null>(null);

  const noteGlobalDrag = useGlobalDrag({
    onMove: (e) => {
      const drag = noteDragRef.current;
      if (!drag) return;

      const colWidth = drag.gridWidth / 16 || 1;
      const hoveredStep = Math.max(
        0,
        Math.min(15, Math.floor((e.clientX - drag.gridLeft) / colWidth))
      );
      const desiredEnd = Math.max(drag.anchorStart, hoveredStep);
      const desiredLength = Math.max(
        1,
        Math.min(16 - drag.anchorStart, desiredEnd - drag.anchorStart + 1)
      );

      setNotes((prev) => {
        const idx = prev.findIndex((n) => n.id === drag.noteId);
        if (idx === -1) return prev;
        const target = prev[idx];
        if (target.length === desiredLength) return prev;

        // Trim or avoid overlapping another note starting later on the same pitch
        let cappedLength = desiredLength;
        for (const other of prev) {
          if (other.id === target.id || other.pitch !== target.pitch) continue;
          if (other.start > target.start) {
            cappedLength = Math.min(cappedLength, other.start - target.start);
          }
        }
        cappedLength = Math.max(1, cappedLength);
        if (cappedLength === target.length) return prev;

        const next = [...prev];
        next[idx] = { ...target, length: cappedLength };
        return next;
      });
    },
    onStop: () => {
      noteDragRef.current = null;
    },
  });

  // Global drag state for loop region handles & moving the active loop bracket
  const loopRailRef = useRef<HTMLDivElement | null>(null);
  const loopDragRef = useRef<{
    mode: 'start' | 'end' | 'move';
    gridLeft: number;
    gridWidth: number;
    startX: number;
    origStart: number;
    origEnd: number;
  } | null>(null);

  const loopGlobalDrag = useGlobalDrag({
    onMove: (e) => {
      const drag = loopDragRef.current;
      if (!drag) return;

      const colWidth = drag.gridWidth / 16 || 1;
      if (drag.mode === 'start') {
        const snapped = Math.round((e.clientX - drag.gridLeft) / colWidth);
        const nextStart = Math.max(0, Math.min(drag.origEnd - 1, snapped));
        setLoopStart(nextStart);
      } else if (drag.mode === 'end') {
        const snapped = Math.round((e.clientX - drag.gridLeft) / colWidth);
        const nextEnd = Math.max(drag.origStart + 1, Math.min(16, snapped));
        setLoopEnd(nextEnd);
      } else {
        const span = drag.origEnd - drag.origStart;
        const deltaSteps = Math.round((e.clientX - drag.startX) / colWidth);
        const nextStart = Math.max(0, Math.min(16 - span, drag.origStart + deltaSteps));
        setLoopStart(nextStart);
        setLoopEnd(nextStart + span);
      }
    },
    onStop: () => {
      loopDragRef.current = null;
    },
  });

  const startLoopDrag = (
    e: React.PointerEvent,
    mode: 'start' | 'end' | 'move'
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const railEl = loopRailRef.current;
    if (!railEl) return;
    const rect = railEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    loopDragRef.current = {
      mode,
      gridLeft: rect.left,
      gridWidth: rect.width,
      startX: e.clientX,
      origStart: loopStart,
      origEnd: loopEnd,
    };
    loopGlobalDrag.start(mode === 'move' ? 'grabbing' : 'ew-resize');
  };

  // Scroll to the default octave (e.g. C3–C4) on initial mount
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const initialTopMidi = clampMidi((DEFAULT_BASE_OCTAVE + 2) * 12 + transpose); // e.g. C4 = 60
    const rowIndex = MAX_MIDI_NOTE - initialTopMidi;
    el.scrollTop = Math.max(0, rowIndex * ROW_HEIGHT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Index notes by their displayed pitch so rendering all 88 rows stays O(n)
  const notesByDisplayPitch = useMemo(() => {
    const map = new Map<number, PianoRollNote[]>();
    for (const note of notes) {
      const displayPitch = clampMidi(note.pitch + transpose);
      let bucket = map.get(displayPitch);
      if (!bucket) {
        bucket = [];
        map.set(displayPitch, bucket);
      }
      bucket.push(note);
    }
    return map;
  }, [notes, transpose]);

  // Persist sequence to localStorage
  useEffect(() => {
    const payload: SavedPianoRoll = {
      bpm,
      loopStart,
      loopEnd,
      loopRange: [loopStart, loopEnd],
      velocity,
      scale,
      transpose,
      notes,
    };
    writeStorageJson(STORAGE_KEY, payload);
  }, [bpm, loopStart, loopEnd, velocity, scale, transpose, notes]);

  const stopAllSoundingNotes = useCallback(() => {
    workerRef.current?.postMessage({ type: 'clearAllNoteOffs' });
    soundingTimersRef.current.forEach((timerId) => {
      window.clearTimeout(timerId);
    });
    soundingTimersRef.current.clear();
    activePitchesRef.current.forEach((pitch) => {
      onNoteOffRef.current(pitch);
    });
    activePitchesRef.current.clear();
  }, []);

  const stopPlayback = useCallback(() => {
    workerRef.current?.postMessage({ type: 'stop' });
    if (stepTimerRef.current !== null) {
      window.clearTimeout(stepTimerRef.current);
      stepTimerRef.current = null;
    }
    stopAllSoundingNotes();
    setIsPlaying(false);
    setCurrentStep(-1);
    stepIndexRef.current = loopStartRef.current;
  }, [stopAllSoundingNotes]);

  const runTick = useCallback((scheduleFallbackNext: boolean) => {
    const start = loopStartRef.current;
    const end = loopEndRef.current;
    let idx = stepIndexRef.current;
    if (idx < start || idx >= end) idx = start;
    const stepMs = 60_000 / Math.max(40, bpmRef.current) / 4; // 16th notes

    setCurrentStep(idx);

    const startingNotes = notesRef.current.filter((n) => n.start === idx);
    for (const note of startingNotes) {
      const playedPitch = clampMidi(note.pitch + transposeRef.current);
      // If same pitch is already sounding, release cleanly before retriggering
      if (activePitchesRef.current.has(playedPitch)) {
        workerRef.current?.postMessage({ type: 'cancelNoteOff', pitch: playedPitch });
        const prevTimer = soundingTimersRef.current.get(playedPitch);
        if (prevTimer !== undefined) {
          window.clearTimeout(prevTimer);
          soundingTimersRef.current.delete(playedPitch);
        }
        onNoteOffRef.current(playedPitch);
        activePitchesRef.current.delete(playedPitch);
      }

      // Clamp effective playback duration so notes don't spill awkwardly past loop end
      const maxStepsInLoop = Math.max(1, end - note.start);
      const effectiveSteps = Math.min(note.length, maxStepsInLoop);
      // Full steps sustain cleanly across internal boundaries, gate scales the release step
      const holdMs = Math.max(
        25,
        stepMs * (effectiveSteps - 1 + FIXED_GATE_PCT / 100)
      );

      onNoteOnRef.current(playedPitch, velocityRef.current);
      activePitchesRef.current.add(playedPitch);

      if (workerRef.current) {
        workerRef.current.postMessage({
          type: 'scheduleNoteOff',
          pitch: playedPitch,
          delayMs: holdMs,
        });
      } else {
        const timerId = window.setTimeout(() => {
          soundingTimersRef.current.delete(playedPitch);
          activePitchesRef.current.delete(playedPitch);
          onNoteOffRef.current(playedPitch);
        }, holdMs);
        soundingTimersRef.current.set(playedPitch, timerId);
      }
    }

    stepIndexRef.current = idx + 1 >= end ? start : idx + 1;
    if (scheduleFallbackNext) {
      stepTimerRef.current = window.setTimeout(() => runTick(true), stepMs);
    }
  }, []);

  const runTickRef = useRef(runTick);
  runTickRef.current = runTick;

  // Dedicated Web Worker clock keeps playback tight when minimized or behind other apps
  useEffect(() => {
    const created = createSequencerClockWorker();
    if (!created) return;
    const { worker, revoke } = created;
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<{ type: string; pitch?: number }>) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'tick') {
        runTickRef.current(false);
      } else if (msg.type === 'noteOff' && typeof msg.pitch === 'number') {
        activePitchesRef.current.delete(msg.pitch);
        onNoteOffRef.current(msg.pitch);
      }
    };

    return () => {
      worker.postMessage({ type: 'stop' });
      worker.terminate();
      revoke();
      workerRef.current = null;
    };
  }, []);

  // Push live BPM changes to the running Web Worker
  useEffect(() => {
    if (!isPlaying || !workerRef.current) return;
    const stepMs = 60_000 / Math.max(40, bpm) / 4;
    workerRef.current.postMessage({ type: 'interval', intervalMs: stepMs });
  }, [bpm, isPlaying]);

  const togglePlayback = useCallback(() => {
    if (isPlaying) {
      stopPlayback();
    } else {
      stepIndexRef.current = loopStartRef.current;
      setIsPlaying(true);
      if (workerRef.current) {
        const stepMs = 60_000 / Math.max(40, bpmRef.current) / 4;
        workerRef.current.postMessage({ type: 'start', intervalMs: stepMs });
      } else {
        runTick(true);
      }
    }
  }, [isPlaying, stopPlayback, runTick]);

  // Cleanup fallback timers and release all notes on unmount
  useEffect(() => {
    return () => {
      if (stepTimerRef.current !== null) window.clearTimeout(stepTimerRef.current);
      soundingTimersRef.current.forEach((timerId) => {
        window.clearTimeout(timerId);
      });
      soundingTimersRef.current.clear();
      activePitchesRef.current.forEach((pitch) => {
        onNoteOffRef.current(pitch);
      });
      activePitchesRef.current.clear();
    };
  }, []);

  // Spacebar shortcut for Play / Stop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'BUTTON')
      ) {
        return;
      }
      e.preventDefault();
      togglePlayback();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlayback]);

  const auditionBrief = useCallback(
    (note: number) => {
      if (isPlaying) return;
      onNoteOnRef.current(note, velocityRef.current);
      window.setTimeout(() => onNoteOffRef.current(note), 170);
    },
    [isPlaying]
  );

  const startGlobalNoteDrag = (
    noteId: string,
    pitch: number,
    anchorStart: number,
    isResize: boolean
  ) => {
    const rowEl = gridBodyRefs.current.get(pitch);
    if (!rowEl) return;
    const rect = rowEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    noteDragRef.current = {
      noteId,
      pitch,
      anchorStart,
      gridLeft: rect.left,
      gridWidth: rect.width,
      isResize,
    };
    noteGlobalDrag.start('ew-resize');
  };

  const handleEmptyRowPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    displayPitch: number
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const rowEl = e.currentTarget;
    const rect = rowEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const startStep = Math.max(
      0,
      Math.min(15, Math.floor(((e.clientX - rect.left) / rect.width) * 16))
    );

    // If clicked directly inside an existing note range (safety check), do not duplicate
    const existing = notes.find(
      (n) =>
        clampMidi(n.pitch + transpose) === displayPitch &&
        startStep >= n.start &&
        startStep < n.start + n.length
    );
    if (existing) {
      setNotes((prev) => prev.filter((n) => n.id !== existing.id));
      return;
    }

    const basePitch = clampMidi(displayPitch - transpose);
    const newNote: PianoRollNote = {
      id: makeNoteId(),
      pitch: basePitch,
      start: startStep,
      length: 1,
    };
    setNotes((prev) => [...prev, newNote]);
    auditionBrief(displayPitch);
    startGlobalNoteDrag(newNote.id, displayPitch, startStep, false);
  };

  const handleNoteBlockPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    note: PianoRollNote
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    // Clicking the note body removes it
    setNotes((prev) => prev.filter((n) => n.id !== note.id));
  };

  const handleResizeHandlePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    note: PianoRollNote
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    startGlobalNoteDrag(note.id, clampMidi(note.pitch + transpose), note.start, true);
  };

  const handleClear = () => {
    stopAllSoundingNotes();
    setNotes([]);
  };

  const handleRandomize = () => {
    const intervals = SCALES[scale] ?? SCALES.Minor;
    // Generate notes inside the octave currently visible in the scroll viewport
    const el = scrollContainerRef.current;
    const scrollTop = el ? el.scrollTop : (MAX_MIDI_NOTE - (DEFAULT_BASE_OCTAVE + 2) * 12) * ROW_HEIGHT;
    const bottomRowIdx = Math.min(
      ALL_PIANO_ROWS.length - 1,
      Math.floor(scrollTop / ROW_HEIGHT) + VISIBLE_ROW_COUNT - 1
    );
    const bottomMidi = MAX_MIDI_NOTE - bottomRowIdx;
    const rootMidi = Math.max(
      MIN_MIDI_NOTE,
      Math.min(MAX_MIDI_NOTE - 12, Math.floor(bottomMidi / 12) * 12)
    );
    const topMidi = Math.min(MAX_MIDI_NOTE, rootMidi + 12);

    const generated: PianoRollNote[] = [];
    let step = loopStart;
    while (step < loopEnd) {
      const isDownbeat = (step - loopStart) % 4 === 0 || step % 4 === 0;
      const shouldPlay = isDownbeat ? Math.random() < 0.9 : Math.random() < 0.55;
      if (shouldPlay) {
        const deg = intervals[Math.floor(Math.random() * intervals.length)];
        const displayedPitch = clampMidi(rootMidi + deg);
        const pitch = clampMidi(displayedPitch - transpose);
        const maxLen = Math.min(4, loopEnd - step);
        const noteLen =
          isDownbeat && Math.random() < 0.55
            ? Math.min(maxLen, [2, 3, 4][Math.floor(Math.random() * 3)])
            : Math.min(maxLen, Math.random() < 0.3 ? 2 : 1);

        generated.push({ id: makeNoteId(), pitch, start: step, length: noteLen });

        // Occasional harmony chord note on downbeats
        if (isDownbeat && Math.random() < 0.4) {
          const degIdx = intervals.indexOf(deg);
          const third = intervals[(degIdx + 2) % intervals.length];
          const displayedHarmony = Math.min(
            topMidi,
            rootMidi + third + (third < deg ? 12 : 0)
          );
          const harmonyPitch = clampMidi(displayedHarmony - transpose);
          if (harmonyPitch !== pitch) {
            generated.push({
              id: makeNoteId(),
              pitch: harmonyPitch,
              start: step,
              length: Math.min(maxLen, noteLen),
            });
          }
        }
        step += Math.random() < 0.65 ? noteLen : 1;
      } else {
        step += 1;
      }
    }
    setNotes((prev) => [
      ...prev.filter((n) => n.start + n.length <= loopStart || n.start >= loopEnd),
      ...generated,
    ]);
  };

  const handleTranspose = (delta: -12 | 12) => {
    stopAllSoundingNotes();
    const next: -12 | 0 | 12 = transpose === delta ? 0 : delta;
    const shiftSemitones = next - transpose;
    setTranspose(next);
    const el = scrollContainerRef.current;
    if (el && shiftSemitones !== 0) {
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      el.scrollTop = Math.max(0, Math.min(maxScroll, el.scrollTop - shiftSemitones * ROW_HEIGHT));
    }
  };

  return (
    <div className="w-full max-w-[1600px] mx-auto px-5 pb-4">
      <section className="bg-th-panel border border-th-border rounded-md p-3.5 flex flex-col gap-2.5">
      {/* Transport & Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={togglePlayback}
            title="Play or stop piano roll (Spacebar)"
            className={`flex items-center gap-1.5 px-3 py-1 text-[12px] font-medium rounded-sm border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isPlaying
                ? 'bg-th-accent border-th-accent text-th-on-accent hover:bg-th-accent-hover'
                : 'bg-th-ctrl border-th-border-input text-th-ink hover:border-th-accent hover:text-th-accent'
            }`}
          >
            {isPlaying ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                Stop
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" />
                Play
              </>
            )}
          </button>

          <label className="flex items-center gap-1.5 text-[11px] text-th-ink-muted">
            <span>BPM</span>
            <input
              type="number"
              inputMode="numeric"
              min={40}
              max={240}
              value={isEditingBpm ? bpmInput : bpm}
              onFocus={(e) => {
                bpmEscapeRef.current = false;
                setIsEditingBpm(true);
                setBpmInput(String(bpm));
                e.currentTarget.select();
              }}
              onChange={(e) => {
                const raw = e.target.value;
                setBpmInput(raw);
                if (raw.trim() === '') return;
                const parsed = Number(raw);
                if (!Number.isNaN(parsed) && parsed >= 40 && parsed <= 240) {
                  setBpm(Math.round(parsed));
                }
              }}
              onBlur={() => {
                if (bpmEscapeRef.current) {
                  bpmEscapeRef.current = false;
                  setBpmInput(String(bpm));
                  setIsEditingBpm(false);
                  return;
                }
                const trimmed = bpmInput.trim();
                const parsed = Number(trimmed);
                const next =
                  trimmed !== '' && !Number.isNaN(parsed)
                    ? Math.max(40, Math.min(240, Math.round(parsed)))
                    : bpm;
                setBpm(next);
                setBpmInput(String(next));
                setIsEditingBpm(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  bpmEscapeRef.current = true;
                  e.currentTarget.blur();
                }
              }}
              className="w-14 px-1.5 py-0.5 text-[11.5px] font-mono tabular-nums bg-th-well border border-th-border-input rounded-sm text-th-ink outline-none focus:border-th-accent"
            />
          </label>

          <label className="flex items-center gap-1.5 text-[11px] text-th-ink-muted">
            <span>Vel</span>
            <input
              type="range"
              min={1}
              max={127}
              value={velocity}
              onChange={(e) => setVelocity(Number(e.target.value))}
              className="w-14 accent-[var(--th-accent)] cursor-pointer"
            />
            <span className="font-mono text-[10.5px] text-th-ink-2 w-6 tabular-nums">
              {velocity}
            </span>
          </label>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-pressed={transpose === -12}
              onClick={() => handleTranspose(-12)}
              title="Transpose notes down one octave (-12 semitones); click again to reset"
              className={`px-1.5 py-0.5 text-[10.5px] font-mono rounded-sm border transition-colors cursor-pointer ${
                transpose === -12
                  ? 'bg-th-accent/20 border-th-accent text-th-accent font-semibold'
                  : 'border-th-border-input bg-th-ctrl text-th-ink-muted hover:text-th-ink hover:border-th-border-strong'
              }`}
            >
              -12
            </button>
            <button
              type="button"
              aria-pressed={transpose === 12}
              onClick={() => handleTranspose(12)}
              title="Transpose notes up one octave (+12 semitones); click again to reset"
              className={`px-1.5 py-0.5 text-[10.5px] font-mono rounded-sm border transition-colors cursor-pointer ${
                transpose === 12
                  ? 'bg-th-accent/20 border-th-accent text-th-accent font-semibold'
                  : 'border-th-border-input bg-th-ctrl text-th-ink-muted hover:text-th-ink hover:border-th-border-strong'
              }`}
            >
              +12
            </button>
            <select
              aria-label="Randomize scale"
              value={scale}
              onChange={(e) => setScale(e.target.value)}
              className="ml-1.5 px-2 py-0.5 text-[11px] bg-th-well border border-th-border-input rounded-sm text-th-ink-2 outline-none focus:border-th-accent"
            >
              {Object.keys(SCALES).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleRandomize}
              title="Generate a random melody/chord pattern with sustained notes"
              className="flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-sm border border-th-border-input bg-th-ctrl text-th-ink-3 hover:text-th-ink hover:border-th-border-strong whitespace-nowrap cursor-pointer"
            >
              <Dices className="w-3 h-3" />
              Random
            </button>
            <button
              type="button"
              onClick={handleClear}
              title="Clear all notes from piano roll"
              className="flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-sm border border-th-border-input bg-th-ctrl text-th-ink-3 hover:text-th-ink hover:border-th-border-strong whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
          </div>
        </div>

        {/* Right: Sustain, Panic */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onSustainChange(!sustain)}
            className={`px-2 py-0.5 text-[11px] font-medium rounded-sm border transition-colors whitespace-nowrap cursor-pointer ${
              sustain
                ? 'bg-th-accent-2/20 border-th-accent-2 text-th-accent-2'
                : 'bg-th-ctrl border-th-border-ctrl text-th-ink-muted hover:text-th-ink'
            }`}
          >
            Sustain
          </button>

          <button
            type="button"
            onClick={() => {
              stopPlayback();
              onPanic();
            }}
            title="Stop playback and send All Notes Off (CC 123) + All Sounds Off (CC 120)"
            className="flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-sm border border-th-danger-border bg-th-danger-bg text-th-danger-ink hover:bg-th-danger-bg-hover hover:border-th-danger-border-hover transition-colors whitespace-nowrap cursor-pointer"
          >
            <OctagonX className="w-3.5 h-3.5" />
            Panic
          </button>
        </div>
      </div>

      {/* Pitch Bend + Mod Wheel + Piano Roll Grid (vertically scrollable across full 88-key range A0–C8) */}
      <div className="flex items-stretch gap-2.5">
        <PitchWheel value={pitchBend} onChange={onPitchBendChange} />
        <ModWheel value={modWheel} onChange={onModWheelChange} />
        <div
          ref={scrollContainerRef}
          className="flex-1 min-w-0 piano-scroll rounded-sm border border-th-border bg-th-well overflow-x-hidden overflow-y-scroll h-[270px] select-none"
          aria-label={
            hasOutput
              ? 'Full 88-key MIDI piano roll (scroll vertically to change octave, click and drag right to draw sustained notes)'
              : 'Full 88-key MIDI piano roll (connect MIDI output to hear audio)'
          }
        >
        <div className="w-full">
          {/* Sticky Header: Loop Region Brace Rail + Step Ruler */}
          <div className="sticky top-0 z-20">
          {/* Loop Region Brace Rail (drag handles to resize, drag bar to shift, double-click to reset) */}
          <div className="grid grid-cols-[54px_1fr] border-b border-th-border-sub bg-th-chrome h-[16px]">
            <div
              title="Active loop range (double-click bar to reset to 1–16)"
              className="px-1 text-[8.5px] font-mono tabular-nums text-th-accent border-r border-th-border-sub flex items-center justify-center whitespace-nowrap"
            >
              {loopStart + 1}–{loopEnd}
            </div>
            <div
              ref={loopRailRef}
              onDoubleClick={() => {
                setLoopStart(0);
                setLoopEnd(16);
              }}
              onPointerDown={(e) => {
                if (e.button !== 0 || e.target !== e.currentTarget) return;
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width <= 0) return;
                const clickedStep = Math.max(
                  0,
                  Math.min(15, Math.floor(((e.clientX - rect.left) / rect.width) * 16))
                );
                if (clickedStep < loopStart) {
                  setLoopStart(clickedStep);
                } else if (clickedStep >= loopEnd) {
                  setLoopEnd(clickedStep + 1);
                }
              }}
              className="relative h-full cursor-pointer touch-none"
            >
              {/* Subtle beat ticks on the loop rail */}
              <div className="absolute inset-0 grid grid-cols-16 pointer-events-none">
                {Array.from({ length: 16 }, (_, stepIdx) => (
                  <div
                    key={stepIdx}
                    className={`h-full border-l ${
                      stepIdx % 4 === 0 ? 'border-th-border' : 'border-th-border-sub/50'
                    }`}
                  />
                ))}
              </div>

              {/* Active loop bracket bar */}
              <div
                style={{
                  left: `${(loopStart / 16) * 100}%`,
                  width: `${((loopEnd - loopStart) / 16) * 100}%`,
                }}
                onPointerDown={(e) => startLoopDrag(e, 'move')}
                title={`Loop steps ${loopStart + 1}–${loopEnd} (${loopEnd - loopStart} steps) — drag bar to shift, drag edges to resize, double-click to reset`}
                className="absolute top-[2px] bottom-[2px] z-10 flex items-center justify-between bg-th-accent/30 border-y border-th-accent rounded-[2px] cursor-grab active:cursor-grabbing hover:bg-th-accent/40 transition-colors"
              >
                {/* Left loop start handle */}
                <div
                  role="slider"
                  aria-label="Loop start step"
                  aria-valuemin={1}
                  aria-valuemax={loopEnd}
                  aria-valuenow={loopStart + 1}
                  tabIndex={0}
                  onPointerDown={(e) => startLoopDrag(e, 'start')}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') setLoopStart((s) => Math.max(0, s - 1));
                    if (e.key === 'ArrowRight') setLoopStart((s) => Math.min(loopEnd - 1, s + 1));
                  }}
                  title="Drag to set loop start"
                  className="w-2.5 h-full bg-th-accent hover:bg-th-accent-hover rounded-l-[2px] cursor-ew-resize flex items-center justify-center shrink-0"
                >
                  <span className="w-[1px] h-2 bg-th-on-accent/70" />
                </div>

                {/* Right loop end handle */}
                <div
                  role="slider"
                  aria-label="Loop end step"
                  aria-valuemin={loopStart + 1}
                  aria-valuemax={16}
                  aria-valuenow={loopEnd}
                  tabIndex={0}
                  onPointerDown={(e) => startLoopDrag(e, 'end')}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') setLoopEnd((end) => Math.max(loopStart + 1, end - 1));
                    if (e.key === 'ArrowRight') setLoopEnd((end) => Math.min(16, end + 1));
                  }}
                  title="Drag to set loop end"
                  className="w-2.5 h-full bg-th-accent hover:bg-th-accent-hover rounded-r-[2px] cursor-ew-resize flex items-center justify-center shrink-0"
                >
                  <span className="w-[1px] h-2 bg-th-on-accent/70" />
                </div>
              </div>
            </div>
          </div>

          {/* Step ruler header */}
          <div className="grid grid-cols-[54px_1fr] border-b border-th-border-sub bg-th-toolbar">
            <div className="px-1.5 py-0.5 text-[9.5px] font-mono text-th-ink-dim border-r border-th-border-sub flex items-center justify-center">
              Note
            </div>
            <div className="grid grid-cols-16 relative">
              {Array.from({ length: 16 }, (_, stepIdx) => {
                const isCurrent = currentStep === stepIdx;
                const isBeat = stepIdx % 4 === 0;
                const outOfRange = stepIdx < loopStart || stepIdx >= loopEnd;
                return (
                  <div
                    key={stepIdx}
                    className={`py-0.5 text-[9.5px] font-mono text-center tabular-nums border-l ${
                      stepIdx === loopStart && loopStart > 0
                        ? 'border-l-th-accent/70'
                        : stepIdx === loopEnd && loopEnd < 16
                          ? 'border-l-th-accent/70'
                          : isBeat
                            ? 'border-th-border'
                            : 'border-th-border-sub/50'
                    } ${
                      isCurrent
                        ? 'bg-th-accent/25 text-th-accent font-semibold'
                        : outOfRange
                          ? 'bg-th-well text-th-ink-faint/50'
                          : isBeat
                            ? 'text-th-ink-2'
                            : 'text-th-ink-dim'
                    }`}
                  >
                    {stepIdx + 1}
                  </div>
                );
              })}
            </div>
          </div>
          </div>

          {/* 88 Pitch Rows (C8 down to A0) with shared continuous column overlays */}
          <div className="relative">
            {/* Continuous vertical grid, loop dimming, loop boundaries & playhead overlay */}
            <div className="absolute inset-0 grid grid-cols-[54px_1fr] pointer-events-none z-[5]">
              <div />
              <div className="relative h-full">
                {/* Step & beat lines */}
                <div className="absolute inset-0 grid grid-cols-16">
                  {Array.from({ length: 16 }, (_, stepIdx) => {
                    const isBeat = stepIdx % 4 === 0;
                    const isLoopEdge =
                      (stepIdx === loopStart && loopStart > 0) ||
                      (stepIdx === loopEnd && loopEnd < 16);
                    return (
                      <div
                        key={stepIdx}
                        className={`h-full border-l ${
                          isLoopEdge
                            ? 'border-l-th-accent/65'
                            : isBeat
                              ? 'border-th-border/80'
                              : 'border-th-border-sub/35'
                        }`}
                      />
                    );
                  })}
                </div>
                {/* Dimmed regions outside active loop */}
                {loopStart > 0 && (
                  <div
                    style={{ left: 0, width: `${(loopStart / 16) * 100}%` }}
                    className="absolute top-0 bottom-0 bg-th-dim-overlay"
                  />
                )}
                {loopEnd < 16 && (
                  <div
                    style={{
                      left: `${(loopEnd / 16) * 100}%`,
                      width: `${((16 - loopEnd) / 16) * 100}%`,
                    }}
                    className="absolute top-0 bottom-0 bg-th-dim-overlay"
                  />
                )}
                {/* Active playhead column */}
                {currentStep >= loopStart && currentStep < loopEnd && (
                  <div
                    style={{
                      left: `${(currentStep / 16) * 100}%`,
                      width: `${(1 / 16) * 100}%`,
                    }}
                    className="absolute top-0 bottom-0 bg-th-accent/15"
                  />
                )}
              </div>
            </div>

            {ALL_PIANO_ROWS.map((midiNote) => {
              const semitone = midiNote % 12;
              const isBlack = BLACK_SEMITONES.has(semitone);
              const isRoot = semitone === 0;
              const isPreviewing = previewNote === midiNote;
              const rowNotes = notesByDisplayPitch.get(midiNote) ?? [];

              return (
                <div
                  key={midiNote}
                  className={`grid grid-cols-[54px_1fr] h-[18px] border-b last:border-b-0 ${
                    isRoot ? 'border-th-border' : 'border-th-border-sub/40'
                  }`}
                >
                  {/* Clickable Piano Key */}
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setPreviewNote(midiNote);
                      onNoteOnRef.current(midiNote, velocityRef.current);
                    }}
                    onPointerUp={() => {
                      if (previewNote === midiNote) {
                        setPreviewNote(null);
                        onNoteOffRef.current(midiNote);
                      }
                    }}
                    onPointerLeave={() => {
                      if (previewNote === midiNote) {
                        setPreviewNote(null);
                        onNoteOffRef.current(midiNote);
                      }
                    }}
                    className={`px-1.5 font-mono text-[9.5px] leading-none flex items-center justify-end border-r border-th-border cursor-pointer transition-colors ${
                      isPreviewing
                        ? 'bg-th-accent text-th-on-accent font-semibold'
                        : isBlack
                          ? 'bg-th-key-black text-th-key-black-ink hover:bg-th-key-black-hover'
                          : isRoot
                            ? 'bg-[#cfd4de] text-[#141518] font-semibold hover:bg-[#eceef1]'
                            : 'bg-[#bcc2ce] text-[#1c1f26] hover:bg-[#dce0e8]'
                    }`}
                  >
                    {formatMidiNote(midiNote)}
                  </button>

                  {/* Row timeline with overlaid continuous note bars */}
                  <div
                    ref={(el) => {
                      if (el) gridBodyRefs.current.set(midiNote, el);
                      else gridBodyRefs.current.delete(midiNote);
                    }}
                    onPointerDown={(e) => handleEmptyRowPointerDown(e, midiNote)}
                    className={`relative h-full cursor-crosshair touch-none ${
                      isBlack ? 'bg-th-well' : 'bg-th-ctrl'
                    }`}
                  >
                    {/* Continuous sustained note blocks */}
                    {rowNotes.map((note) => {
                      const isNotePlaying =
                        currentStep >= loopStart &&
                        currentStep < loopEnd &&
                        currentStep >= note.start &&
                        currentStep < note.start + note.length;
                      const outOfRange =
                        note.start >= loopEnd || note.start + note.length <= loopStart;
                      return (
                        <div
                          key={note.id}
                          style={{
                            left: `calc(${(note.start / 16) * 100}% + 1px)`,
                            width: `calc(${(note.length / 16) * 100}% - 2px)`,
                          }}
                          onPointerDown={(e) => handleNoteBlockPointerDown(e, note)}
                          title={`${formatMidiNote(midiNote)} · Step ${note.start + 1} · Length ${note.length}/16 — click to delete, drag right edge to resize`}
                          className={`absolute top-[1px] bottom-[1px] z-10 rounded-[2px] flex items-center justify-between overflow-hidden cursor-pointer border transition-colors ${
                            outOfRange
                              ? 'opacity-35 bg-th-accent/50 border-th-accent/40'
                              : isNotePlaying
                                ? 'bg-th-ink border-th-accent'
                                : 'bg-th-accent border-th-accent/70 hover:bg-th-accent-hover'
                          }`}
                        >
                          <span className="text-[8.5px] font-mono font-semibold text-th-on-accent/80 px-1 truncate pointer-events-none">
                            {note.length > 1 ? `${note.length}/16` : ''}
                          </span>
                          {/* Right-edge resize handle */}
                          <div
                            onPointerDown={(e) => handleResizeHandlePointerDown(e, note)}
                            title="Drag to resize note length"
                            className="w-2 h-full cursor-ew-resize shrink-0 hover:bg-th-on-accent/25"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      </div>
      </section>
    </div>
  );
};
