import React, { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CC_TO_MOD_DEST,
  formatSlotCode,
  PARAM_BY_KEY,
  StoredPatch,
} from '../midi/nymphesParams';

interface PatchesViewProps {
  patches: StoredPatch[];
  activePatchId: string | null;
  hwBank: 'user' | 'factory';
  hwSlotIndex: number;
  hasOutput: boolean;
  onLoadPatch: (patch: StoredPatch, sendToHw: boolean) => void;
  onSaveAsNew: (name: string, category: string) => void;
  onOverwritePatch: (id: string) => void;
  onDuplicatePatch: (patch: StoredPatch) => void;
  onDeletePatch: (id: string) => void;
  onImportPatches: (incoming: StoredPatch[]) => void;
  onSendProgramChange: (bank: 'user' | 'factory', slotIndex: number) => void;
}

const CATEGORIES = ['All', 'Init', 'Pad', 'Bass', 'Brass', 'Keys', 'Lead', 'FX', 'Custom'];
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export const PatchesView: React.FC<PatchesViewProps> = ({
  patches,
  activePatchId,
  hwBank,
  hwSlotIndex,
  hasOutput,
  onLoadPatch,
  onSaveAsNew,
  onOverwritePatch,
  onDuplicatePatch,
  onDeletePatch,
  onImportPatches,
  onSendProgramChange,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Custom');
  const [pcBank, setPcBank] = useState<'user' | 'factory'>(hwBank);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patches.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [patches, search, categoryFilter]);

  const handleSaveNew = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onSaveAsNew(trimmed, newCategory);
    setNewName('');
  };

  const handleExport = () => {
    const payload = JSON.stringify(
      {
        format: 'nymphes-midi-editor-bank',
        version: 1,
        exportedAt: new Date().toISOString(),
        patches,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nymphes-patches-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setImportError('File is too large (max 5 MB).');
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const isPlainObject = (v: unknown): v is Record<string, unknown> =>
        v !== null && typeof v === 'object' && !Array.isArray(v);
      const list = Array.isArray(parsed)
        ? parsed
        : isPlainObject(parsed) && Array.isArray(parsed.patches)
          ? parsed.patches
          : null;
      if (!list || list.length === 0) {
        setImportError('No valid patches found in that JSON file.');
        return;
      }
      const clampRange = (v: number, min = 0, max = 127): number =>
        Math.max(min, Math.min(max, Math.round(v)));

      const valid: StoredPatch[] = [];
      for (const item of list) {
        if (!isPlainObject(item) || !isPlainObject(item.state)) continue;
        const rawName = typeof item.name === 'string' ? item.name.trim() : '';
        if (!rawName) continue;
        const rawParams = item.state.params;
        const rawMatrix = item.state.modMatrix;
        if (!isPlainObject(rawParams) || !isPlainObject(rawMatrix)) continue;

        const safeParams: Record<string, number> = {};
        for (const [key, val] of Object.entries(rawParams)) {
          if (
            Object.hasOwn(PARAM_BY_KEY, key) &&
            typeof val === 'number' &&
            Number.isFinite(val)
          ) {
            const def = PARAM_BY_KEY[key];
            safeParams[key] = clampRange(val, def.min ?? 0, def.max ?? 127);
          }
        }
        const safeSource = (src: unknown): Record<number, number> => {
          const out: Record<number, number> = {};
          if (!isPlainObject(src)) return out;
          for (const [ccStr, val] of Object.entries(src)) {
            const ccNum = Number(ccStr);
            if (
              Number.isInteger(ccNum) &&
              Object.hasOwn(CC_TO_MOD_DEST, ccNum) &&
              typeof val === 'number' &&
              Number.isFinite(val)
            ) {
              out[ccNum] = clampRange(val);
            }
          }
          return out;
        };

        const rawCategory =
          typeof item.category === 'string' ? item.category.trim().slice(0, 40) : '';
        const rawUpdatedAt =
          typeof item.updatedAt === 'string' && !Number.isNaN(Date.parse(item.updatedAt))
            ? item.updatedAt
            : new Date().toISOString();
        const patch: StoredPatch = {
          id: typeof item.id === 'string' ? item.id.trim().slice(0, 80) : '',
          name: rawName.slice(0, 120),
          category: rawCategory || 'Custom',
          bank: item.bank === 'factory' ? 'factory' : 'user',
          updatedAt: rawUpdatedAt,
          state: {
            params: safeParams,
            modMatrix: {
              lfo2: safeSource(rawMatrix.lfo2),
              modWheel: safeSource(rawMatrix.modWheel),
              velocity: safeSource(rawMatrix.velocity),
              aftertouch: safeSource(rawMatrix.aftertouch),
            },
          },
        };
        if (
          typeof item.slotIndex === 'number' &&
          Number.isInteger(item.slotIndex) &&
          item.slotIndex >= 0 &&
          item.slotIndex <= 48
        ) {
          patch.slotIndex = item.slotIndex;
        }
        valid.push(patch);
      }
      if (valid.length === 0) {
        setImportError('File format did not match Nymphes patch data.');
        return;
      }
      onImportPatches(valid);
    } catch {
      setImportError('Could not read JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Left: Local Patch Library */}
      <section className="xl:col-span-8 bg-th-panel border border-th-border rounded-md flex flex-col overflow-hidden">
        <div className="p-4 border-b border-th-border-sub flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h2 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink">
                Patch Library
              </h2>
              <span className="text-[11px] text-th-ink-dim tabular-nums">
                {patches.length} saved locally
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Import patches from a JSON file into your local library"
                className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-sm border border-th-border-ctrl bg-th-ctrl text-th-ink-2 hover:border-th-border-strong whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Import JSON
              </button>
              <button
                type="button"
                onClick={handleExport}
                title="Download all locally saved patches as a JSON backup file"
                className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-sm border border-th-border-ctrl bg-th-ctrl text-th-ink-2 hover:border-th-border-strong whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export JSON
              </button>
            </div>
          </div>

          {importError && (
            <p className="text-[12px] text-[#e58c8c]">{importError}</p>
          )}

          {/* Save Current Form */}
          <form onSubmit={handleSaveNew} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Save current sound as..."
              className="flex-1 min-w-[200px] px-3 py-1.5 text-[12px] bg-th-well border border-th-border-input rounded-sm text-th-ink placeholder-th-ink-faint outline-none focus:border-th-accent"
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="px-2.5 py-1.5 text-[12px] bg-th-well border border-th-border-input rounded-sm text-th-ink outline-none focus:border-th-accent"
            >
              {CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={!newName.trim()}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium rounded-sm bg-th-accent text-th-on-accent hover:bg-th-accent-hover disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Patch
            </button>
          </form>

          {/* Search & Category Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-th-ink-dim absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search patches"
                className="w-full pl-8 pr-3 py-1 text-[12px] bg-th-well border border-th-border-ctrl rounded-sm text-th-ink placeholder-th-ink-faint outline-none focus:border-th-accent-2"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2 py-1 text-[11px] font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-th-elevated text-th-ink'
                      : 'text-th-ink-muted hover:text-th-ink'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Table of patches */}
        <div className="overflow-x-auto flex-1">
          {filtered.length === 0 ? (
            <div className="py-14 px-4 text-center text-[13px] text-th-ink-muted">
              No patches match your filter.
            </div>
          ) : (
            <table className="w-full text-[12px] border-collapse">
              <thead>
                <tr className="border-b border-th-border-sub bg-th-toolbar text-th-ink-muted text-left">
                  <th className="py-2.5 px-4 font-medium">Name</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium">Updated</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((patch) => {
                  const isActive = patch.id === activePatchId;
                  return (
                    <tr
                      key={patch.id}
                      className={`border-b border-th-border-sub/70 transition-colors ${
                        isActive ? 'bg-th-accent/10' : 'hover:bg-th-raised'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <button
                          type="button"
                          onClick={() => onLoadPatch(patch, hasOutput)}
                          className="text-left font-medium text-th-ink hover:text-th-accent transition-colors cursor-pointer"
                        >
                          {patch.name}
                        </button>
                        {isActive && (
                          <span className="ml-2 text-[10px] text-th-accent">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-th-ink-muted">
                        {patch.category}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-th-ink-dim tabular-nums">
                        {new Date(patch.updatedAt).toLocaleDateString()}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onLoadPatch(patch, true)}
                            title="Load into editor and send all CCs to Nymphes"
                            className="flex items-center gap-1 px-2 py-1 text-[11px] rounded-sm border border-th-border-ctrl bg-th-ctrl text-th-ink-2 hover:border-th-accent hover:text-th-accent whitespace-nowrap cursor-pointer"
                          >
                            <Send className="w-3 h-3" />
                            Send
                          </button>
                          {isActive && (
                            <button
                              type="button"
                              onClick={() => onOverwritePatch(patch.id)}
                              className="px-2 py-1 text-[11px] rounded-sm border border-th-border-ctrl bg-th-ctrl text-th-ink-2 hover:border-th-accent-2 hover:text-th-accent-2 whitespace-nowrap cursor-pointer"
                            >
                              Update
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDuplicatePatch(patch)}
                            aria-label={`Duplicate ${patch.name}`}
                            className="p-1.5 rounded-sm text-th-ink-muted hover:text-th-ink hover:bg-th-elevated cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePatch(patch.id)}
                            aria-label={`Delete ${patch.name}`}
                            className="p-1.5 rounded-sm text-th-ink-muted hover:text-[#e58c8c] hover:bg-[#2c1e1e] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Right: Hardware Bank / Program Change Grid (A1–G7) */}
      <section className="xl:col-span-4 bg-th-panel border border-th-border rounded-md p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-th-border-sub">
          <div>
            <h2 className="font-display text-[17px] font-semibold tracking-[0.06em] uppercase text-th-ink">
              Hardware Presets
            </h2>
            <p className="text-[11px] text-th-ink-dim mt-0.5">
              Sends Bank Select (CC 0) + Program Change (0–48)
            </p>
          </div>
          <div className="flex items-center bg-th-ctrl border border-th-border-ctrl rounded-sm p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setPcBank('user')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-[2px] cursor-pointer ${
                pcBank === 'user'
                  ? 'bg-th-accent text-th-on-accent'
                  : 'text-th-ink-muted hover:text-th-ink'
              }`}
            >
              User
            </button>
            <button
              type="button"
              onClick={() => setPcBank('factory')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-[2px] cursor-pointer ${
                pcBank === 'factory'
                  ? 'bg-th-accent-2 text-th-on-accent'
                  : 'text-th-ink-muted hover:text-th-ink'
              }`}
            >
              Factory
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: 49 }, (_, i) => {
            const isCurrent = hwBank === pcBank && hwSlotIndex === i;
            return (
              <button
                key={i}
                type="button"
                onClick={() => onSendProgramChange(pcBank, i)}
                title={`Send ${pcBank === 'factory' ? 'Factory' : 'User'} ${formatSlotCode(i)} (PC ${i})`}
                className={`py-2 font-mono text-[11px] tabular-nums rounded-sm border transition-colors cursor-pointer ${
                  isCurrent
                    ? pcBank === 'factory'
                      ? 'bg-th-accent-2 border-th-accent-2 text-th-on-accent font-semibold'
                      : 'bg-th-accent border-th-accent text-th-on-accent font-semibold'
                    : 'bg-th-ctrl border-th-border-ctrl text-th-ink-3 hover:border-th-border-strong hover:text-th-ink'
                }`}
              >
                {formatSlotCode(i)}
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-th-ink-dim leading-relaxed pt-1 border-t border-th-border-sub">
          Note: Selecting an empty User slot makes the Nymphes fall back to the matching Factory slot. With SysEx enabled (firmware v2+), the editor syncs the loaded preset back from the synth; otherwise click <span className="text-th-ink-2">Push All</span> to align them.
        </p>
      </section>
    </div>
  );
};
