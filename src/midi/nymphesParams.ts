export type SynthSectionId =
  | 'osc'
  | 'filter'
  | 'feg'
  | 'aeg'
  | 'lfo1'
  | 'reverb'
  | 'lfo2';

export type ModSourceId = 'lfo2' | 'modWheel' | 'velocity' | 'aftertouch';

export interface ModSourceDef {
  id: ModSourceId;
  value: number; // CC 30 value
  label: string;
  shortLabel: string;
  description: string;
}

export const MOD_SOURCES: ModSourceDef[] = [
  {
    id: 'lfo2',
    value: 0,
    label: 'LFO 2',
    shortLabel: 'LFO 2',
    description: 'Global monophonic LFO modulation depths',
  },
  {
    id: 'modWheel',
    value: 1,
    label: 'Mod Wheel',
    shortLabel: 'MOD W',
    description: 'MIDI CC 1 modulation wheel routing depths',
  },
  {
    id: 'velocity',
    value: 2,
    label: 'Velocity',
    shortLabel: 'VEL',
    description: 'Per-note key velocity response depths',
  },
  {
    id: 'aftertouch',
    value: 3,
    label: 'Aftertouch',
    shortLabel: 'AT',
    description: 'Channel pressure / poly aftertouch depths',
  },
];

export interface ParamOption {
  value: number;
  label: string;
}

export interface SynthParamDef {
  key: string;
  cc: number;
  label: string;
  shortLabel: string;
  section: SynthSectionId;
  defaultValue: number;
  min?: number;
  max?: number;
  bipolar?: boolean;
  shiftedOnHw?: boolean;
  control?: 'fader' | 'select' | 'toggle';
  options?: ParamOption[];
  formatValue?: (val: number) => string;
  description?: string;
}

export const PLAY_MODE_OPTIONS: ParamOption[] = [
  { value: 0, label: 'Poly' },
  { value: 1, label: 'Uni-A' },
  { value: 2, label: 'Uni-B' },
  { value: 3, label: 'Tri' },
  { value: 4, label: 'Duo' },
  { value: 5, label: 'Mono' },
];

export const LFO_TYPE_OPTIONS: ParamOption[] = [
  { value: 0, label: 'BPM' },
  { value: 1, label: 'Low' },
  { value: 2, label: 'High' },
  { value: 3, label: 'Track' },
];

const LFO_WAVE_NAMES = ['Tri', 'Saw Dn', 'Saw Up', 'Square', 'Rand'] as const;

export function formatLfoWave(val: number): string {
  const idx = Math.min(4, Math.floor((val / 128) * 5));
  return LFO_WAVE_NAMES[idx];
}

export function formatOscWave(val: number): string {
  if (val < 18) return 'Saw';
  if (val < 52) return 'Saw/Pls';
  if (val < 78) return 'Pulse';
  if (val < 108) return 'Pls/Tri';
  return 'Tri';
}

export function formatChordName(val: number): string {
  const slot = Math.min(6, Math.floor((val / 128) * 7));
  return `C${slot + 1}`;
}

export const SYNTH_PARAMS: SynthParamDef[] = [
  // Oscillator
  {
    key: 'osc_wave',
    cc: 70,
    label: 'Wave',
    shortLabel: 'WAVE',
    section: 'osc',
    defaultValue: 0,
    control: 'fader',
    formatValue: formatOscWave,
    description: 'Morphs Sawtooth → Pulse → Triangle',
  },
  {
    key: 'osc_level',
    cc: 9,
    label: 'Osc Lvl',
    shortLabel: 'LVL',
    section: 'osc',
    defaultValue: 127,
    shiftedOnHw: true,
    control: 'fader',
    description: 'Main oscillator mixer level',
  },
  {
    key: 'sub_level',
    cc: 10,
    label: 'Sub',
    shortLabel: 'SUB',
    section: 'osc',
    defaultValue: 0,
    control: 'fader',
    description: 'Sub-oscillator level (-1 octave)',
  },
  {
    key: 'noise_level',
    cc: 11,
    label: 'Noise',
    shortLabel: 'NOISE',
    section: 'osc',
    defaultValue: 0,
    control: 'fader',
    description: 'White noise generator level',
  },
  {
    key: 'pulse_width',
    cc: 12,
    label: 'PW',
    shortLabel: 'PW',
    section: 'osc',
    defaultValue: 64,
    bipolar: true,
    shiftedOnHw: true,
    control: 'fader',
    description: 'Pulse width symmetry',
  },
  {
    key: 'lfo_pitch',
    cc: 13,
    label: 'LFO → P',
    shortLabel: 'LFO',
    section: 'osc',
    defaultValue: 0,
    control: 'fader',
    description: 'LFO 1 to oscillator pitch depth',
  },
  {
    key: 'eg_pitch',
    cc: 14,
    label: 'EG → P',
    shortLabel: 'EG',
    section: 'osc',
    defaultValue: 0,
    control: 'fader',
    description: 'Filter envelope to oscillator pitch depth',
  },
  {
    key: 'glide',
    cc: 5,
    label: 'Glide',
    shortLabel: 'GLIDE',
    section: 'osc',
    defaultValue: 0,
    shiftedOnHw: true,
    control: 'fader',
    description: 'Portamento time between notes',
  },
  {
    key: 'detune',
    cc: 15,
    label: 'Detune',
    shortLabel: 'DET',
    section: 'osc',
    defaultValue: 0,
    shiftedOnHw: true,
    control: 'fader',
    description: 'Voice detuning / unison spread',
  },
  {
    key: 'chord',
    cc: 16,
    label: 'Chord',
    shortLabel: 'CHRD',
    section: 'osc',
    defaultValue: 0,
    shiftedOnHw: true,
    control: 'fader',
    formatValue: formatChordName,
    description: 'Selects chord memory slot 1–7',
  },
  {
    key: 'play_mode',
    cc: 17,
    label: 'Play Mode',
    shortLabel: 'MODE',
    section: 'osc',
    defaultValue: 0,
    min: 0,
    max: 5,
    control: 'select',
    options: PLAY_MODE_OPTIONS,
    description: 'Voice allocation mode',
  },
  {
    key: 'legato',
    cc: 68,
    label: 'Legato',
    shortLabel: 'LEG',
    section: 'osc',
    defaultValue: 0,
    control: 'toggle',
    description: 'Legato mode (glide only on overlapping notes)',
  },

  // Filter
  {
    key: 'lpf_cutoff',
    cc: 74,
    label: 'Cutoff',
    shortLabel: 'CUT',
    section: 'filter',
    defaultValue: 127,
    control: 'fader',
    description: '24dB/oct Low-Pass Filter cutoff frequency',
  },
  {
    key: 'lpf_res',
    cc: 71,
    label: 'Res',
    shortLabel: 'RES',
    section: 'filter',
    defaultValue: 0,
    control: 'fader',
    description: 'Low-Pass Filter resonance',
  },
  {
    key: 'hpf_cutoff',
    cc: 81,
    label: 'HPF',
    shortLabel: 'HPF',
    section: 'filter',
    defaultValue: 0,
    shiftedOnHw: true,
    control: 'fader',
    description: 'High-Pass Filter cutoff frequency',
  },
  {
    key: 'lpf_eg_depth',
    cc: 3,
    label: 'EG Depth',
    shortLabel: 'EG',
    section: 'filter',
    defaultValue: 0,
    shiftedOnHw: true,
    control: 'fader',
    description: 'Filter envelope depth to LPF cutoff',
  },
  {
    key: 'lpf_tracking',
    cc: 4,
    label: 'Key Trk',
    shortLabel: 'TRK',
    section: 'filter',
    defaultValue: 0,
    control: 'fader',
    description: 'Keyboard pitch tracking to LPF cutoff',
  },
  {
    key: 'lpf_lfo_depth',
    cc: 8,
    label: 'LFO Depth',
    shortLabel: 'LFO',
    section: 'filter',
    defaultValue: 0,
    shiftedOnHw: true,
    control: 'fader',
    description: 'LFO 1 depth to LPF cutoff',
  },

  // Filter Envelope
  {
    key: 'feg_attack',
    cc: 79,
    label: 'Attack',
    shortLabel: 'A',
    section: 'feg',
    defaultValue: 0,
    control: 'fader',
  },
  {
    key: 'feg_decay',
    cc: 80,
    label: 'Decay',
    shortLabel: 'D',
    section: 'feg',
    defaultValue: 0,
    control: 'fader',
  },
  {
    key: 'feg_sustain',
    cc: 82,
    label: 'Sustain',
    shortLabel: 'S',
    section: 'feg',
    defaultValue: 0,
    control: 'fader',
  },
  {
    key: 'feg_release',
    cc: 83,
    label: 'Release',
    shortLabel: 'R',
    section: 'feg',
    defaultValue: 0,
    control: 'fader',
  },

  // Amp Envelope
  {
    key: 'aeg_attack',
    cc: 73,
    label: 'Attack',
    shortLabel: 'A',
    section: 'aeg',
    defaultValue: 6,
    control: 'fader',
  },
  {
    key: 'aeg_decay',
    cc: 84,
    label: 'Decay',
    shortLabel: 'D',
    section: 'aeg',
    defaultValue: 127,
    control: 'fader',
  },
  {
    key: 'aeg_sustain',
    cc: 85,
    label: 'Sustain',
    shortLabel: 'S',
    section: 'aeg',
    defaultValue: 127,
    control: 'fader',
  },
  {
    key: 'aeg_release',
    cc: 72,
    label: 'Release',
    shortLabel: 'R',
    section: 'aeg',
    defaultValue: 0,
    control: 'fader',
  },

  // LFO 1 (Polyphonic)
  {
    key: 'lfo1_rate',
    cc: 18,
    label: 'Rate',
    shortLabel: 'RATE',
    section: 'lfo1',
    defaultValue: 48,
    control: 'fader',
  },
  {
    key: 'lfo1_wave',
    cc: 19,
    label: 'Wave',
    shortLabel: 'WAVE',
    section: 'lfo1',
    defaultValue: 0,
    control: 'fader',
    formatValue: formatLfoWave,
  },
  {
    key: 'lfo1_delay',
    cc: 20,
    label: 'Delay',
    shortLabel: 'DLY',
    section: 'lfo1',
    defaultValue: 0,
    shiftedOnHw: true,
    control: 'fader',
  },
  {
    key: 'lfo1_fade',
    cc: 21,
    label: 'Fade',
    shortLabel: 'FADE',
    section: 'lfo1',
    defaultValue: 0,
    shiftedOnHw: true,
    control: 'fader',
  },
  {
    key: 'lfo1_type',
    cc: 22,
    label: 'Type',
    shortLabel: 'TYPE',
    section: 'lfo1',
    defaultValue: 1,
    min: 0,
    max: 3,
    control: 'select',
    options: LFO_TYPE_OPTIONS,
  },
  {
    key: 'lfo1_key_sync',
    cc: 23,
    label: 'Key Sync',
    shortLabel: 'SYNC',
    section: 'lfo1',
    defaultValue: 0,
    min: 0,
    max: 1,
    control: 'toggle',
  },

  // Reverb
  {
    key: 'reverb_size',
    cc: 75,
    label: 'Size',
    shortLabel: 'SIZE',
    section: 'reverb',
    defaultValue: 64,
    shiftedOnHw: true,
    control: 'fader',
  },
  {
    key: 'reverb_decay',
    cc: 76,
    label: 'Decay',
    shortLabel: 'DEC',
    section: 'reverb',
    defaultValue: 64,
    shiftedOnHw: true,
    control: 'fader',
  },
  {
    key: 'reverb_filter',
    cc: 77,
    label: 'Filter',
    shortLabel: 'FILT',
    section: 'reverb',
    defaultValue: 127,
    shiftedOnHw: true,
    control: 'fader',
  },
  {
    key: 'reverb_mix',
    cc: 78,
    label: 'Mix',
    shortLabel: 'MIX',
    section: 'reverb',
    defaultValue: 0,
    shiftedOnHw: true,
    control: 'fader',
  },

  // LFO 2 (Global)
  {
    key: 'lfo2_rate',
    cc: 24,
    label: 'Rate',
    shortLabel: 'RATE',
    section: 'lfo2',
    defaultValue: 40,
    control: 'fader',
  },
  {
    key: 'lfo2_wave',
    cc: 25,
    label: 'Wave',
    shortLabel: 'WAVE',
    section: 'lfo2',
    defaultValue: 0,
    control: 'fader',
    formatValue: formatLfoWave,
  },
  {
    key: 'lfo2_delay',
    cc: 26,
    label: 'Delay',
    shortLabel: 'DLY',
    section: 'lfo2',
    defaultValue: 0,
    control: 'fader',
  },
  {
    key: 'lfo2_fade',
    cc: 27,
    label: 'Fade',
    shortLabel: 'FADE',
    section: 'lfo2',
    defaultValue: 0,
    control: 'fader',
  },
  {
    key: 'lfo2_type',
    cc: 28,
    label: 'Type',
    shortLabel: 'TYPE',
    section: 'lfo2',
    defaultValue: 1,
    min: 0,
    max: 3,
    control: 'select',
    options: LFO_TYPE_OPTIONS,
  },
  {
    key: 'lfo2_key_sync',
    cc: 29,
    label: 'Key Sync',
    shortLabel: 'SYNC',
    section: 'lfo2',
    defaultValue: 0,
    min: 0,
    max: 1,
    control: 'toggle',
  },
];

export interface ModDestDef {
  cc: number;
  label: string;
  group: 'Oscillator' | 'Filter' | 'Filter EG' | 'Amp EG' | 'LFO 1' | 'LFO 2' | 'Reverb';
}

export const MOD_DESTINATIONS: ModDestDef[] = [
  // Oscillator
  { cc: 31, label: 'OSC Wave', group: 'Oscillator' },
  { cc: 32, label: 'OSC Level', group: 'Oscillator' },
  { cc: 33, label: 'Sub Level', group: 'Oscillator' },
  { cc: 34, label: 'Noise Level', group: 'Oscillator' },
  { cc: 35, label: 'LFO → Pitch', group: 'Oscillator' },
  { cc: 36, label: 'Pulse Width', group: 'Oscillator' },
  { cc: 37, label: 'Glide', group: 'Oscillator' },
  { cc: 39, label: 'Detune', group: 'Oscillator' },
  { cc: 40, label: 'Chord Select', group: 'Oscillator' },
  { cc: 41, label: 'EG → Pitch', group: 'Oscillator' },

  // Filter
  { cc: 42, label: 'LPF Cutoff', group: 'Filter' },
  { cc: 43, label: 'Resonance', group: 'Filter' },
  { cc: 44, label: 'LPF EG Depth', group: 'Filter' },
  { cc: 45, label: 'HPF Cutoff', group: 'Filter' },
  { cc: 46, label: 'LPF Key Track', group: 'Filter' },
  { cc: 47, label: 'LPF LFO Depth', group: 'Filter' },

  // Filter EG
  { cc: 48, label: 'FEG Attack', group: 'Filter EG' },
  { cc: 49, label: 'FEG Decay', group: 'Filter EG' },
  { cc: 50, label: 'FEG Sustain', group: 'Filter EG' },
  { cc: 51, label: 'FEG Release', group: 'Filter EG' },

  // Amp EG
  { cc: 52, label: 'AEG Attack', group: 'Amp EG' },
  { cc: 53, label: 'AEG Decay', group: 'Amp EG' },
  { cc: 54, label: 'AEG Sustain', group: 'Amp EG' },
  { cc: 55, label: 'AEG Release', group: 'Amp EG' },

  // LFO 1
  { cc: 56, label: 'LFO 1 Rate', group: 'LFO 1' },
  { cc: 57, label: 'LFO 1 Wave', group: 'LFO 1' },
  { cc: 58, label: 'LFO 1 Delay', group: 'LFO 1' },
  { cc: 59, label: 'LFO 1 Fade', group: 'LFO 1' },

  // LFO 2
  { cc: 60, label: 'LFO 2 Rate', group: 'LFO 2' },
  { cc: 61, label: 'LFO 2 Wave', group: 'LFO 2' },
  { cc: 62, label: 'LFO 2 Delay', group: 'LFO 2' },
  { cc: 63, label: 'LFO 2 Fade', group: 'LFO 2' },

  // Reverb
  { cc: 86, label: 'Reverb Size', group: 'Reverb' },
  { cc: 87, label: 'Reverb Decay', group: 'Reverb' },
  { cc: 88, label: 'Reverb Filter', group: 'Reverb' },
  { cc: 89, label: 'Reverb Mix', group: 'Reverb' },
];

export const CC_TO_PARAM: Record<number, SynthParamDef> = Object.fromEntries(
  SYNTH_PARAMS.map((p) => [p.cc, p])
);

export const PARAM_BY_KEY: Record<string, SynthParamDef> = Object.fromEntries(
  SYNTH_PARAMS.map((p) => [p.key, p])
);

export const CC_TO_MOD_DEST: Record<number, ModDestDef> = Object.fromEntries(
  MOD_DESTINATIONS.map((d) => [d.cc, d])
);

export const MOD_SOURCE_BY_VALUE: Record<number, ModSourceId> = {
  0: 'lfo2',
  1: 'modWheel',
  2: 'velocity',
  3: 'aftertouch',
};

export const MOD_SOURCE_BY_ID: Record<ModSourceId, ModSourceDef> = Object.fromEntries(
  MOD_SOURCES.map((s) => [s.id, s])
) as Record<ModSourceId, ModSourceDef>;

export const UTILITY_CC = {
  bankSelect: 0,
  modWheel: 1,
  modSourceSelect: 30,
  sustain: 64,
  allSoundsOff: 120,
  allNotesOff: 123,
} as const;

export function getCcLabel(cc: number): string {
  if (cc === 0) return 'Bank Select';
  if (cc === 1) return 'Mod Wheel';
  if (cc === 30) return 'Mod Source';
  if (cc === 64) return 'Sustain';
  if (cc === 120) return 'All Sounds Off';
  if (cc === 123) return 'All Notes Off';
  const param = CC_TO_PARAM[cc];
  if (param) {
    const sectionPrefix =
      param.section === 'feg'
        ? 'FEG '
        : param.section === 'aeg'
          ? 'AEG '
          : param.section === 'lfo1'
            ? 'LFO 1 '
            : param.section === 'lfo2'
              ? 'LFO 2 '
              : param.section === 'reverb'
                ? 'Reverb '
                : '';
    return `${sectionPrefix}${param.label}`;
  }
  const modDest = CC_TO_MOD_DEST[cc];
  if (modDest) return `MS ${modDest.label}`;
  return `CC ${cc}`;
}

export type ModMatrixState = Record<ModSourceId, Record<number, number>>;

export interface NymphesPatchState {
  params: Record<string, number>;
  modMatrix: ModMatrixState;
}

export interface StoredPatch {
  id: string;
  name: string;
  bank: 'user' | 'factory';
  slotIndex?: number; // 0..48 (A1..G7)
  category: string;
  updatedAt: string;
  state: NymphesPatchState;
}

export function createEmptyModMatrix(): ModMatrixState {
  const emptySource = () =>
    Object.fromEntries(MOD_DESTINATIONS.map((d) => [d.cc, 0])) as Record<number, number>;
  return {
    lfo2: emptySource(),
    modWheel: emptySource(),
    velocity: emptySource(),
    aftertouch: emptySource(),
  };
}

export function createDefaultParams(): Record<string, number> {
  return Object.fromEntries(SYNTH_PARAMS.map((p) => [p.key, p.defaultValue]));
}

export function createInitPatchState(): NymphesPatchState {
  return {
    params: createDefaultParams(),
    modMatrix: createEmptyModMatrix(),
  };
}

const SLOT_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;

export function formatSlotCode(index: number): string {
  const clamped = Math.max(0, Math.min(48, index));
  const row = Math.floor(clamped / 7);
  const col = (clamped % 7) + 1;
  return `${SLOT_LETTERS[row]}${col}`;
}
