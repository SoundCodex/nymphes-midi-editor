import { createEmptyModMatrix, ModMatrixState, ModSourceId } from './nymphesParams';

const BANK_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;

export interface DecodedNymphesPreset {
  flag: 'Preview' | 'Save';
  page: 'User' | 'Factory';
  bankNumber: number; // 1..7
  bankLetter: string; // A..G
  presetNumber: number; // 1..7
  slotLabel: string; // e.g. "C2"
  prefixByte: number;
  unpackedLength: number;
  mainParams: number[]; // f1: 28 floats (0..1)
  group2: number[]; // f2: 4 floats (0..1)
  modMatrix: number[][]; // f3..f6: 4 arrays of 28 floats (0..1)
  f7: number[]; // 4 varints
  f8: number;
  f9: number;
  chords: number[][]; // f10..f17: 8 arrays of 6 varints
  f18: number[]; // 8 floats
  f19: number[]; // 4 floats
  f20: number[]; // 4 floats
  f21: number[]; // 4 floats
  f22: number;
}

function readVarint(buf: Uint8Array, pos: number): [number, number] | null {
  let val = 0;
  let shift = 0;
  let i = pos;
  while (i < buf.length && shift <= 28) {
    const byte = buf[i++];
    val |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return [val >>> 0, i];
    }
    shift += 7;
  }
  return null;
}

function readFloatLE(buf: Uint8Array, pos: number): number | null {
  if (pos + 4 > buf.length) return null;
  const view = new DataView(buf.buffer, buf.byteOffset + pos, 4);
  return view.getFloat32(0, true);
}

function parseFloatMessage(buf: Uint8Array, start: number, end: number): number[] {
  const out: number[] = [];
  let pos = start;
  while (pos < end) {
    const tagRes = readVarint(buf, pos);
    if (!tagRes) break;
    const [tag, p1] = tagRes;
    pos = p1;
    const fn = tag >>> 3;
    const wt = tag & 7;
    if (wt === 5) {
      const f = readFloatLE(buf, pos);
      if (f === null) break;
      if (fn >= 1 && fn <= 64) {
        out[fn - 1] = Number.isFinite(f) ? f : 0;
      }
      pos += 4;
    } else if (wt === 0) {
      const vRes = readVarint(buf, pos);
      if (!vRes) break;
      pos = vRes[1];
    } else if (wt === 2) {
      const lRes = readVarint(buf, pos);
      if (!lRes) break;
      if (lRes[1] + lRes[0] > end) break;
      pos = lRes[1] + lRes[0];
    } else {
      break;
    }
  }
  return out;
}

function parseVarintMessage(buf: Uint8Array, start: number, end: number): number[] {
  const out: number[] = [];
  let pos = start;
  while (pos < end) {
    const tagRes = readVarint(buf, pos);
    if (!tagRes) break;
    const [tag, p1] = tagRes;
    pos = p1;
    const fn = tag >>> 3;
    const wt = tag & 7;
    if (wt === 0) {
      const vRes = readVarint(buf, pos);
      if (!vRes) break;
      if (fn >= 1 && fn <= 64) {
        out[fn - 1] = vRes[0];
      }
      pos = vRes[1];
    } else if (wt === 5) {
      pos += 4;
    } else if (wt === 2) {
      const lRes = readVarint(buf, pos);
      if (!lRes) break;
      if (lRes[1] + lRes[0] > end) break;
      pos = lRes[1] + lRes[0];
    } else {
      break;
    }
  }
  return out;
}

export function isValidDecodedPreset(value: unknown): value is DecodedNymphesPreset {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<DecodedNymphesPreset>;
  return (
    Array.isArray(v.mainParams) &&
    Array.isArray(v.group2) &&
    Array.isArray(v.modMatrix) &&
    Array.isArray(v.f7) &&
    Array.isArray(v.f18) &&
    Array.isArray(v.f19) &&
    Array.isArray(v.f20) &&
    Array.isArray(v.f21) &&
    typeof v.slotLabel === 'string' &&
    typeof v.page === 'string'
  );
}

export function isDreadboxPresetSysEx(data: Uint8Array): boolean {
  return (
    data.length >= 12 &&
    data.length <= 16384 &&
    data[0] === 0xf0 &&
    data[1] === 0x00 &&
    data[2] === 0x21 &&
    data[3] === 0x35 &&
    data[4] === 0x00 &&
    data[5] === 0x06 &&
    data[data.length - 1] === 0xf7
  );
}

/**
 * Decodes a Dreadbox Nymphes v2+ SysEx preset message into its raw Protobuf fields.
 * Format: F0 00 21 35 00 06 [flag] [page] [bank 1..7] [preset 1..7] [nibble-packed payload] F7
 */
export function parseNymphesPresetSysEx(data: Uint8Array): DecodedNymphesPreset | null {
  if (!isDreadboxPresetSysEx(data)) return null;

  const flag: 'Preview' | 'Save' = data[6] === 1 ? 'Save' : 'Preview';
  const page: 'User' | 'Factory' = data[7] === 1 ? 'Factory' : 'User';
  const bankNumber = data[8];
  const presetNumber = data[9];
  const bankLetter = BANK_LETTERS[bankNumber - 1] ?? `B${bankNumber}`;
  const slotLabel = `${bankLetter}${presetNumber}`;

  const nibbleLen = data.length - 11;
  if (nibbleLen < 2 || nibbleLen % 2 !== 0) return null;

  const unpacked = new Uint8Array(nibbleLen / 2);
  for (let i = 0; i < unpacked.length; i++) {
    const low = data[10 + i * 2] & 0x0f;
    const high = data[10 + i * 2 + 1] & 0x0f;
    unpacked[i] = low | (high << 4);
  }

  const prefixByte = unpacked[0];
  let mainParams: number[] = [];
  let group2: number[] = [];
  const modMatrix: number[][] = [[], [], [], []];
  let f7: number[] = [];
  let f8 = 0;
  let f9 = 0;
  const chords: number[][] = [];
  let f18: number[] = [];
  let f19: number[] = [];
  let f20: number[] = [];
  let f21: number[] = [];
  let f22 = 0;

  let pos = 1;
  while (pos < unpacked.length) {
    const tagRes = readVarint(unpacked, pos);
    if (!tagRes) return null;
    const [tag, p1] = tagRes;
    pos = p1;
    const fn = tag >>> 3;
    const wt = tag & 7;

    if (wt === 2) {
      const lenRes = readVarint(unpacked, pos);
      if (!lenRes) return null;
      const [len, p2] = lenRes;
      const end = p2 + len;
      if (end > unpacked.length) return null;

      if (fn === 1) mainParams = parseFloatMessage(unpacked, p2, end);
      else if (fn === 2) group2 = parseFloatMessage(unpacked, p2, end);
      else if (fn >= 3 && fn <= 6) modMatrix[fn - 3] = parseFloatMessage(unpacked, p2, end);
      else if (fn === 7) f7 = parseVarintMessage(unpacked, p2, end);
      else if (fn >= 10 && fn <= 17) chords[fn - 10] = parseVarintMessage(unpacked, p2, end);
      else if (fn === 18) f18 = parseFloatMessage(unpacked, p2, end);
      else if (fn === 19) f19 = parseFloatMessage(unpacked, p2, end);
      else if (fn === 20) f20 = parseFloatMessage(unpacked, p2, end);
      else if (fn === 21) f21 = parseFloatMessage(unpacked, p2, end);

      pos = end;
    } else if (wt === 0) {
      const vRes = readVarint(unpacked, pos);
      if (!vRes) return null;
      if (fn === 8) f8 = vRes[0];
      else if (fn === 9) f9 = vRes[0];
      pos = vRes[1];
    } else if (wt === 5) {
      const f = readFloatLE(unpacked, pos);
      if (f === null) return null;
      if (fn === 22) f22 = f;
      pos += 4;
    } else {
      return null;
    }
  }

  return {
    flag,
    page,
    bankNumber,
    bankLetter,
    presetNumber,
    slotLabel,
    prefixByte,
    unpackedLength: unpacked.length,
    mainParams,
    group2,
    modMatrix,
    f7,
    f8,
    f9,
    chords,
    f18,
    f19,
    f20,
    f21,
    f22,
  };
}

function fmtCc(v: number | undefined): string {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 0;
  return `${Math.round(n * 127).toString().padStart(3, ' ')} (${n.toFixed(3)})`;
}

export function formatDecodedPresetReport(preset: DecodedNymphesPreset): string {
  const lines: string[] = [];
  lines.push(
    `Nymphes Preset ${preset.page} ${preset.slotLabel} [${preset.flag}] · prefix=0x${preset.prefixByte
      .toString(16)
      .toUpperCase()
      .padStart(2, '0')} · ${preset.unpackedLength}B unpacked`
  );
  lines.push(`f1 (28 main):`);
  for (let i = 0; i < preset.mainParams.length; i++) {
    lines.push(`  [${String(i + 1).padStart(2, '0')}] ${fmtCc(preset.mainParams[i])}`);
  }
  lines.push(`f2 (4 floats): ${preset.group2.map((v) => `${Math.round((v ?? 0) * 127)}(${(v ?? 0).toFixed(3)})`).join(', ')}`);
  const modLabels = ['f3 (mod0)', 'f4 (mod1)', 'f5 (mod2)', 'f6 (mod3)'];
  preset.modMatrix.forEach((arr, idx) => {
    const nz = arr
      .map((v, i) => (v && Math.abs(v) > 0.0005 ? `[${i + 1}]=${Math.round(v * 127)}(${v.toFixed(3)})` : null))
      .filter(Boolean);
    lines.push(`${modLabels[idx]}: ${nz.length > 0 ? nz.join(', ') : 'all 0'}`);
  });
  lines.push(`f7: [${preset.f7.join(', ')}] · f8: ${preset.f8} · f9: ${preset.f9} · f22: ${preset.f22.toFixed(3)}`);
  lines.push(`f18: ${preset.f18.map((v) => (v ?? 0).toFixed(3)).join(', ')}`);
  lines.push(`f19: ${preset.f19.map((v) => (v ?? 0).toFixed(3)).join(', ')}`);
  lines.push(`f20: ${preset.f20.map((v) => (v ?? 0).toFixed(3)).join(', ')}`);
  lines.push(`f21: ${preset.f21.map((v) => (v ?? 0).toFixed(3)).join(', ')}`);
  return lines.join('\n');
}

/**
 * Hardware-verified mapping of Nymphes v2.1 Protobuf `f1` (28 floats, 0..1)
 * to the editor's synth parameter keys.
 */
const SYSEX_F1_PARAM_KEYS: readonly string[] = [
  'osc_wave',      // f1[01]
  'osc_level',     // f1[02]
  'sub_level',     // f1[03]
  'noise_level',   // f1[04]
  'lfo_pitch',     // f1[05]
  'lpf_cutoff',    // f1[06]
  'lpf_res',       // f1[07]
  'lpf_eg_depth',  // f1[08]
  'feg_attack',    // f1[09]
  'feg_decay',     // f1[10]
  'feg_sustain',   // f1[11]
  'feg_release',   // f1[12]
  'lfo1_rate',     // f1[13]
  'lfo1_wave',     // f1[14]
  'pulse_width',   // f1[15]
  'glide',         // f1[16]
  'detune',        // f1[17]
  'chord',         // f1[18]
  'eg_pitch',      // f1[19]
  'hpf_cutoff',    // f1[20]
  'lpf_tracking',  // f1[21]
  'lpf_lfo_depth', // f1[22]
  'aeg_attack',    // f1[23]
  'aeg_decay',     // f1[24]
  'aeg_sustain',   // f1[25]
  'aeg_release',   // f1[26]
  'lfo1_delay',    // f1[27]
  'lfo1_fade',     // f1[28]
] as const;

/**
 * Hardware-verified mapping of Nymphes v2.1 Protobuf `f2` (4 floats, 0..1)
 * to Digital Reverb parameter keys.
 */
const SYSEX_F2_PARAM_KEYS: readonly string[] = [
  'reverb_size',   // f2[01]
  'reverb_decay',  // f2[02]
  'reverb_filter', // f2[03]
  'reverb_mix',    // f2[04]
] as const;

/**
 * Hardware-verified mapping of `f3..f6` slot indices (0..27) to Mod Matrix destination CC numbers.
 * Mirrors the exact 28-slot layout of `f1`.
 */
const SYSEX_MOD_DEST_CCS: readonly number[] = [
  31, // [01] osc_wave
  32, // [02] osc_level
  33, // [03] sub_level
  34, // [04] noise_level
  35, // [05] lfo_pitch
  42, // [06] lpf_cutoff
  43, // [07] lpf_res
  44, // [08] lpf_eg_depth
  48, // [09] feg_attack
  49, // [10] feg_decay
  50, // [11] feg_sustain
  51, // [12] feg_release
  56, // [13] lfo1_rate
  57, // [14] lfo1_wave
  36, // [15] pulse_width
  37, // [16] glide
  39, // [17] detune
  40, // [18] chord
  41, // [19] eg_pitch
  45, // [20] hpf_cutoff
  46, // [21] lpf_tracking
  47, // [22] lpf_lfo_depth
  52, // [23] aeg_attack
  53, // [24] aeg_decay
  54, // [25] aeg_sustain
  55, // [26] aeg_release
  58, // [27] lfo1_delay
  59, // [28] lfo1_fade
] as const;

const SYSEX_MOD_SOURCES: readonly ModSourceId[] = [
  'lfo2',       // f3 / f18
  'modWheel',   // f4 / f19
  'velocity',   // f5 / f20
  'aftertouch', // f6 / f21
] as const;

// In f3 (LFO 2), the 4 LFO1 slots store LFO 2's own panel parameters instead of LFO1 mod depths
const LFO2_OWN_PARAM_INDICES = new Map<number, string>([
  [12, 'lfo2_rate'],  // f3[13]
  [13, 'lfo2_wave'],  // f3[14]
  [26, 'lfo2_delay'], // f3[27]
  [27, 'lfo2_fade'],  // f3[28]
]);

const F18_LFO2_EXTRA_CCS: readonly number[] = [
  56, 57, 58, 59, // [01..04] LFO 1 Rate, Wave, Delay, Fade
  60, 61, 62, 63, // [05..08] LFO 2 Rate, Wave, Delay, Fade
  86, 87, 88, 89, // [09..12] Reverb Size, Decay, Filter, Mix
] as const;

const F19_TO_F21_EXTRA_CCS: readonly number[] = [
  60, 61, 62, 63, // [01..04] LFO 2 Rate, Wave, Delay, Fade
  86, 87, 88, 89, // [05..08] Reverb Size, Decay, Filter, Mix
] as const;

function floatToCc(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(127, Math.round(n * 127)));
}

function clampInt(value: unknown, min: number, max: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : min;
  return Math.max(min, Math.min(max, n));
}

export interface MappedSysExPreset {
  params: Record<string, number>;
  modMatrix: ModMatrixState;
  bank: 'user' | 'factory';
  slotIndex: number; // 0..48
  slotLabel: string;
  flag: 'Preview' | 'Save';
}

export function mapDecodedPresetToParams(preset: DecodedNymphesPreset): MappedSysExPreset {
  const params: Record<string, number> = {};
  const modMatrix = createEmptyModMatrix();

  // f1: 28 main parameters
  SYSEX_F1_PARAM_KEYS.forEach((key, idx) => {
    params[key] = floatToCc(preset.mainParams[idx]);
  });

  // f2: 4 Digital Reverb parameters
  SYSEX_F2_PARAM_KEYS.forEach((key, idx) => {
    params[key] = floatToCc(preset.group2[idx]);
  });

  // f3..f6: Mod Matrix + LFO 2's own 4 panel parameters inside f3[13,14,27,28]
  SYSEX_MOD_SOURCES.forEach((sourceId, sIdx) => {
    const row = preset.modMatrix[sIdx] ?? [];
    for (let i = 0; i < SYSEX_MOD_DEST_CCS.length; i++) {
      const val = floatToCc(row[i]);
      if (sourceId === 'lfo2') {
        const ownKey = LFO2_OWN_PARAM_INDICES.get(i);
        if (ownKey) {
          params[ownKey] = val;
          continue;
        }
      }
      modMatrix[sourceId][SYSEX_MOD_DEST_CCS[i]] = val;
    }
  });

  // f18: v2 extra mod routes for LFO 2 (LFO 1, LFO 2, Reverb)
  F18_LFO2_EXTRA_CCS.forEach((cc, i) => {
    modMatrix.lfo2[cc] = floatToCc(preset.f18[i]);
  });

  // f19..f21: v2 extra mod routes for Mod Wheel, Velocity, Aftertouch (LFO 2, Reverb)
  const extraRows: Array<[ModSourceId, number[]]> = [
    ['modWheel', preset.f19],
    ['velocity', preset.f20],
    ['aftertouch', preset.f21],
  ];
  for (const [sourceId, arr] of extraRows) {
    F19_TO_F21_EXTRA_CCS.forEach((cc, i) => {
      modMatrix[sourceId][cc] = floatToCc(arr[i]);
    });
  }

  // f7: discrete LFO modes and key sync flags
  params.lfo1_type = clampInt(preset.f7[0], 0, 3);
  params.lfo1_key_sync = preset.f7[1] ? 1 : 0;
  params.lfo2_type = clampInt(preset.f7[2], 0, 3);
  params.lfo2_key_sync = preset.f7[3] ? 1 : 0;

  // f8: Legato, f9: Play Mode
  params.legato = preset.f8 ? 127 : 0;
  params.play_mode = clampInt(preset.f9, 0, 5);

  const slotIndex = Math.max(
    0,
    Math.min(48, (preset.bankNumber - 1) * 7 + (preset.presetNumber - 1))
  );
  return {
    params,
    modMatrix,
    bank: preset.page === 'Factory' ? 'factory' : 'user',
    slotIndex,
    slotLabel: preset.slotLabel,
    flag: preset.flag,
  };
}

export interface PresetFieldDiff {
  field: string;
  before: string;
  after: string;
  delta?: number;
}

export function diffDecodedPresets(
  base: DecodedNymphesPreset,
  next: DecodedNymphesPreset,
  eps = 0.002
): PresetFieldDiff[] {
  if (!isValidDecodedPreset(base) || !isValidDecodedPreset(next)) return [];
  const diffs: PresetFieldDiff[] = [];

  const diffFloatArr = (label: string, a: unknown, b: unknown) => {
    const arrA = Array.isArray(a) ? a : [];
    const arrB = Array.isArray(b) ? b : [];
    const len = Math.min(64, Math.max(arrA.length, arrB.length));
    for (let i = 0; i < len; i++) {
      const rawA = arrA[i];
      const rawB = arrB[i];
      const av = typeof rawA === 'number' && Number.isFinite(rawA) ? rawA : 0;
      const bv = typeof rawB === 'number' && Number.isFinite(rawB) ? rawB : 0;
      if (Math.abs(bv - av) > eps) {
        const ac = Math.round(av * 127);
        const bc = Math.round(bv * 127);
        diffs.push({
          field: `${label}[${String(i + 1).padStart(2, '0')}]`,
          before: `${ac} (${av.toFixed(3)})`,
          after: `${bc} (${bv.toFixed(3)})`,
          delta: bc - ac,
        });
      }
    }
  };

  diffFloatArr('f1', base.mainParams, next.mainParams);
  diffFloatArr('f2', base.group2, next.group2);
  for (let m = 0; m < 4; m++) {
    diffFloatArr(`f${3 + m}`, base.modMatrix[m] ?? [], next.modMatrix[m] ?? []);
  }
  diffFloatArr('f18', base.f18, next.f18);
  diffFloatArr('f19', base.f19, next.f19);
  diffFloatArr('f20', base.f20, next.f20);
  diffFloatArr('f21', base.f21, next.f21);

  if (Math.abs((next.f22 ?? 0) - (base.f22 ?? 0)) > eps) {
    diffs.push({
      field: 'f22',
      before: (base.f22 ?? 0).toFixed(3),
      after: (next.f22 ?? 0).toFixed(3),
    });
  }

  const f7A = Array.isArray(base.f7) ? base.f7 : [];
  const f7B = Array.isArray(next.f7) ? next.f7 : [];
  const f7Len = Math.min(16, Math.max(f7A.length, f7B.length));
  for (let i = 0; i < f7Len; i++) {
    const av = f7A[i] ?? 0;
    const bv = f7B[i] ?? 0;
    if (av !== bv) {
      diffs.push({ field: `f7[${i + 1}]`, before: String(av), after: String(bv), delta: bv - av });
    }
  }
  if (base.f8 !== next.f8) {
    diffs.push({ field: 'f8', before: String(base.f8), after: String(next.f8), delta: next.f8 - base.f8 });
  }
  if (base.f9 !== next.f9) {
    diffs.push({ field: 'f9', before: String(base.f9), after: String(next.f9), delta: next.f9 - base.f9 });
  }

  return diffs;
}
