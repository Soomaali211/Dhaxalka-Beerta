import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Edit3,
  Grid,
  Layers,
  Plus,
  Route,
  ShieldCheck,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { SampleBlockAxisControlCard } from './SampleBlockAxisControlCard';
import { SampleBlockAxisAlignOptions } from '../utils/nashqadWorkflowEngine';
import {
  LandSubdivisionState,
  SpecialRoadDefinition,
  SpecialRoadDirection,
  SubdivisionComputationResult,
} from '../types/landSubdivision';
import {
  createAuditEntry,
  normalizeSpecialRoadDefinitions,
} from '../utils/landSubdivisionEngine';

interface SpecialRoadsManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  subdivisionState: LandSubdivisionState;
  subdivisionResult?: SubdivisionComputationResult | null;
  onUpdateSubdivisionState: (
    updater: (prev: LandSubdivisionState) => LandSubdivisionState
  ) => void;
  onUndo?: () => void;
  canUndo?: boolean;
  onNotify: (title: string, message: string) => void;
  activeSampleAlignment?: any;
  onAlignToSampleBlock?: (options: SampleBlockAxisAlignOptions) => void;
  onOpenManualDraw?: () => void;
  onOpenGpsTracking?: () => void;
}

export const SpecialRoadsManagerModal: React.FC<SpecialRoadsManagerModalProps> = ({
  isOpen,
  onClose,
  subdivisionState,
  subdivisionResult = null,
  onUpdateSubdivisionState,
  onUndo,
  canUndo = false,
  onNotify,
  activeSampleAlignment,
  onAlignToSampleBlock,
  onOpenManualDraw,
  onOpenGpsTracking,
}) => {
  const [activeModalTab, setActiveModalTab] = useState<'roads' | 'block'>('roads');
  const rawSpecialRoads =
    subdivisionState.specialRoads || subdivisionState.params?.specialRoads || [];
  const normalizedRoads = useMemo(
    () => normalizeSpecialRoadDefinitions(rawSpecialRoads),
    [rawSpecialRoads]
  );

  // Extract sorted column & row indices from live blocks
  const { colNumbers, rowNumbers, sampleC, sampleR } = useMemo(() => {
    const blocks = subdivisionResult?.blocks || [];
    const cols = Array.from(
      new Set(blocks.map((b) => b.C).filter((n) => Number.isFinite(n) && n > 0))
    ).sort((a, b) => a - b);
    const rows = Array.from(
      new Set(blocks.map((b) => b.R).filter((n) => Number.isFinite(n) && n > 0))
    ).sort((a, b) => a - b);
    const sampleBlk = blocks.find((b) => b.isSample) || blocks[0];
    return {
      colNumbers: cols.length >= 2 ? cols : [1, 2, 3, 4],
      rowNumbers: rows.length >= 2 ? rows : [1, 2, 3, 4],
      sampleC: sampleBlk?.C || 1,
      sampleR: sampleBlk?.R || 1,
    };
  }, [subdivisionResult?.blocks]);

  const [direction, setDirection] = useState<SpecialRoadDirection>('between_columns');
  const [firstIndex, setFirstIndex] = useState<number>(1);
  const [secondIndex, setSecondIndex] = useState<number>(2);
  const [name, setName] = useState<string>('Waddo Gaar ah');
  const [widthM, setWidthM] = useState<string>('25');

  const [selectedRoadId, setSelectedRoadId] = useState<string | null>(null);
  const [editingRoadId, setEditingRoadId] = useState<string | null>(null);
  const [editWidthM, setEditWidthM] = useState<string>('20');
  const [editName, setEditName] = useState<string>('');

  // Anchor Sample Block dimension quick-editor
  const [sampleLenInput, setSampleLenInput] = useState<string>(
    String(subdivisionState.params?.L || 90)
  );
  const [sampleWidInput, setSampleWidInput] = useState<string>(
    String(subdivisionState.params?.W || 48)
  );

  useEffect(() => {
    setSampleLenInput(String(subdivisionState.params?.L || 90));
    setSampleWidInput(String(subdivisionState.params?.W || 48));
  }, [subdivisionState.params?.L, subdivisionState.params?.W]);

  const activeAxisNumbers = direction === 'between_columns' ? colNumbers : rowNumbers;

  useEffect(() => {
    const maxFirst = Math.max(1, activeAxisNumbers[activeAxisNumbers.length - 1] - 1);
    if (firstIndex > maxFirst) {
      setFirstIndex(1);
      setSecondIndex(2);
    } else if (Math.abs(secondIndex - firstIndex) !== 1) {
      setSecondIndex(firstIndex + 1);
    }
  }, [direction, activeAxisNumbers, firstIndex, secondIndex]);

  useEffect(() => {
    if (normalizedRoads.length > 0 && !normalizedRoads.some((r) => r.id === selectedRoadId)) {
      setSelectedRoadId(normalizedRoads[0].id);
    } else if (normalizedRoads.length === 0) {
      setSelectedRoadId(null);
    }
  }, [normalizedRoads, selectedRoadId]);

  if (!isOpen) return null;

  const prefix = direction === 'between_columns' ? 'C' : 'R';

  const handleChangeFirst = (val: number) => {
    setFirstIndex(val);
    setSecondIndex(val + 1);
  };

  const handleChangeSecond = (val: number) => {
    setSecondIndex(val);
    if (val > 1 && Math.abs(val - firstIndex) !== 1) {
      setFirstIndex(val - 1);
    }
  };

  const applyRoadsUpdate = (
    nextRoads: SpecialRoadDefinition[],
    auditMessage: string
  ) => {
    onUpdateSubdivisionState((prev) => {
      // If generated via Samee Nashqad prebuilt snapshot, clear static snapshot so live displacement runs
      const shouldUnlockLiveGrid = prev.nashqadSummary?.mode === 'samee_nashqad';
      return {
        ...prev,
        prebuiltSubdivision: shouldUnlockLiveGrid ? null : prev.prebuiltSubdivision,
        specialRoads: nextRoads,
        params: {
          ...prev.params,
          specialRoads: nextRoads,
        },
        approvalStatus:
          prev.approvalStatus === 'approved' ? 'under_review' : prev.approvalStatus,
        auditHistory: [
          createAuditEntry('metadata_update', auditMessage),
          ...(prev.auditHistory || []).slice(0, 49),
        ],
      };
    });
  };

  const handleAddSpecialRoad = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedW = parseFloat(widthM);
    if (!Number.isFinite(parsedW) || parsedW <= 0 || parsedW > 250) {
      onNotify('Ballac Khalad ah', 'Fadlan geli ballac sax ah (1 ilaa 250 mitir).');
      return;
    }

    const low = Math.min(firstIndex, secondIndex);
    const high = Math.max(firstIndex, secondIndex);
    if (high - low !== 1) {
      onNotify(
        'Doorasho Khaldan',
        'Fadlan dooro laba saf ama laba kolonno oo isku xiga (tusaale: C1 iyo C2).'
      );
      return;
    }

    const cleanName =
      name.trim() || `Waddo ${prefix}${low}–${prefix}${high}`;
    const existingDup = normalizedRoads.find(
      (r) =>
        r.direction === direction &&
        Math.min(r.firstIndex ?? r.index, r.secondIndex ?? r.index + 1) === low
    );

    if (existingDup) {
      const updated = normalizedRoads.map((r) =>
        r.id === existingDup.id
          ? {
              ...r,
              name: cleanName,
              widthM: parsedW,
              direction,
              firstIndex: low,
              secondIndex: high,
              axis: direction === 'between_columns' ? ('column' as const) : ('row' as const),
              index: low,
            }
          : r
      );
      applyRoadsUpdate(
        updated,
        `Waddada "${cleanName}" (${prefix}${low}–${prefix}${high}) ballaceeda waxaa loo beddelay ${parsedW}m.`
      );
      setSelectedRoadId(existingDup.id);
      onNotify(
        'Waddadii Waa La Cusboonaysiiyey',
        `${prefix}${low}–${prefix}${high} waxaa loo dejiyay ${parsedW}m ballac.`
      );
      return;
    }

    const newRoad: SpecialRoadDefinition = {
      id: `SR-${Date.now().toString().slice(-6)}`,
      direction,
      firstIndex: low,
      secondIndex: high,
      axis: direction === 'between_columns' ? 'column' : 'row',
      index: low,
      name: cleanName,
      widthM: parsedW,
    };

    applyRoadsUpdate(
      [...normalizedRoads, newRoad],
      `Waddo gaar ah "${cleanName}" (${prefix}${low}–${prefix}${high}, ${parsedW}m) ayaa lagu daray.`
    );
    setSelectedRoadId(newRoad.id);
    onNotify(
      'Waddadii Waa La Daray',
      `Waxaa la abuuray "${cleanName}" (${prefix}${low}–${prefix}${high} · ${parsedW}m).`
    );
    setName('Waddo Gaar ah');
  };

  const handleSaveEditRoad = (road: SpecialRoadDefinition) => {
    const parsedW = parseFloat(editWidthM);
    if (!Number.isFinite(parsedW) || parsedW <= 0 || parsedW > 250) {
      onNotify('Ballac Khalad ah', 'Fadlan geli ballac sax ah (1 ilaa 250 mitir).');
      return;
    }
    const cleanName = editName.trim() || road.name;
    const nextRoads = normalizedRoads.map((r) =>
      r.id === road.id ? { ...r, name: cleanName, widthM: parsedW } : r
    );
    applyRoadsUpdate(
      nextRoads,
      `Waddada "${cleanName}" ballaceeda waxaa laga beddelay ${road.widthM}m -> ${parsedW}m.`
    );
    setEditingRoadId(null);
    onNotify(
      'Ballaca Waddada Waa La Beddelay',
      `"${cleanName}" hadda waa ${parsedW}m — blocks-ka ka dambeeya si toos ah ayey u durkeen.`
    );
  };

  const handleDeleteSpecialRoad = (road: SpecialRoadDefinition) => {
    const nextRoads = normalizedRoads.filter((r) => r.id !== road.id);
    applyRoadsUpdate(
      nextRoads,
      `Waddada gaarka ah "${road.name}" waa la tirtiray (waxay ku noqotay ballaca caadiga ah).`
    );
    if (editingRoadId === road.id) setEditingRoadId(null);
    onNotify('Waddada Waa La Tirtiray', `"${road.name}" waa la tirtiray.`);
  };

  const handleApplySampleBlockResize = () => {
    const nextL = parseFloat(sampleLenInput);
    const nextW = parseFloat(sampleWidInput);
    if (!Number.isFinite(nextL) || nextL < 5 || !Number.isFinite(nextW) || nextW < 5) {
      onNotify('Cabbir Khalad ah', 'Dhererka iyo ballaca Block Tusaale waa inay ka weyn yihiin 5m.');
      return;
    }
    onUpdateSubdivisionState((prev) => {
      const shouldUnlockLiveGrid = prev.nashqadSummary?.mode === 'samee_nashqad';
      const oldPw = prev.params.pw > 0 ? prev.params.pw : 18;
      const oldPd = prev.params.pd > 0 ? prev.params.pd : 24;
      const nC = Math.max(1, Math.round(nextL / oldPw));
      const nR = Math.max(1, Math.round(nextW / oldPd));
      return {
        ...prev,
        prebuiltSubdivision: shouldUnlockLiveGrid ? null : prev.prebuiltSubdivision,
        params: {
          ...prev.params,
          L: +nextL.toFixed(2),
          W: +nextW.toFixed(2),
          pw: +(nextL / nC).toFixed(3),
          pd: +(nextW / nR).toFixed(3),
        },
        approvalStatus:
          prev.approvalStatus === 'approved' ? 'under_review' : prev.approvalStatus,
        auditHistory: [
          createAuditEntry(
            'metadata_update',
            `Cabbirka Block Tusaale (Anchor) waxaa loo beddelay ${nextL}×${nextW}m.`
          ),
          ...(prev.auditHistory || []).slice(0, 49),
        ],
      };
    });
    onNotify(
      'Block Tusaale Waa La Cusboonaysiiyey',
      `Blocks-ka ku xidhan waxay qaateen ${nextL}×${nextW}m.`
    );
  };

  // Compute affected beyond-blocks & anchor-fixed blocks for the currently selected road (or preview)
  const inspectedRoad =
    normalizedRoads.find((r) => r.id === selectedRoadId) || normalizedRoads[0] || null;

  const displacementDetails = useMemo(() => {
    if (!inspectedRoad || !subdivisionResult) return null;
    const low = Math.min(
      inspectedRoad.firstIndex ?? inspectedRoad.index,
      inspectedRoad.secondIndex ?? inspectedRoad.index + 1
    );
    const high = Math.max(
      inspectedRoad.firstIndex ?? inspectedRoad.index,
      inspectedRoad.secondIndex ?? inspectedRoad.index + 1
    );
    const isCol = inspectedRoad.direction === 'between_columns';
    const sampleAxisVal = isCol ? sampleC : sampleR;
    const defaultW = isCol ? subdivisionState.params.rU : subdivisionState.params.rV;
    const deltaM = +(inspectedRoad.widthM - defaultW).toFixed(2);

    const shiftedBlocks = subdivisionResult.blocks.filter((b) => {
      const axisVal = isCol ? b.C : b.R;
      return sampleAxisVal <= low ? axisVal >= high : axisVal <= low;
    });
    const fixedAnchorSideBlocks = subdivisionResult.blocks.filter((b) => {
      const axisVal = isCol ? b.C : b.R;
      return sampleAxisVal <= low ? axisVal <= low : axisVal >= high;
    });

    return {
      gapLabel: `${isCol ? 'C' : 'R'}${low}–${isCol ? 'C' : 'R'}${high}`,
      deltaM,
      shiftedBlockIds: shiftedBlocks.map((b) => b.id),
      fixedCount: fixedAnchorSideBlocks.length,
    };
  }, [inspectedRoad, subdivisionResult, sampleC, sampleR, subdivisionState.params.rU, subdivisionState.params.rV]);

  const integrity = subdivisionResult?.integrityReport;

  return (
    <div
      className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[540px] max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-2xl bg-[#0B1220] border border-[#243449] shadow-2xl text-[#F8FAFC] overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#243449] flex items-center justify-between gap-2 shrink-0 bg-[#0F1B2D]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center justify-center shrink-0">
              <Route className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold tracking-tight truncate">
                Waddooyinka Gaarka ah &amp; Block Tusaale
              </h2>
              <p className="text-[11px] text-[#94A3B8] truncate">
                Dooro Kolonnooyinka ama Safafka · Block Tusaale wuxuu ahaanayaa meesha asalka ah
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onUndo && (
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                title="Dib u celi isbeddelkii u dambeeyey (Undo)"
                className="min-h-[34px] px-2.5 rounded-xl bg-[#0B1220] hover:bg-[#16263D] disabled:opacity-40 border border-[#243449] text-xs font-bold text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5 text-sky-400" />
                <span>Undo</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Xidh"
              className="h-8 w-8 rounded-lg hover:bg-[#16263D] text-[#94A3B8] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-4 space-y-3.5 text-xs">
          {/* Prominent Two-Option Segmented Tab Selector */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#07101E] border border-[#243449] shrink-0">
            <button
              type="button"
              role="tab"
              aria-selected={activeModalTab === 'roads'}
              onClick={() => setActiveModalTab('roads')}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                activeModalTab === 'roads'
                  ? 'bg-[#22C55E] text-[#05130B]'
                  : 'bg-[#0F1B2D] text-[#94A3B8] hover:text-white border border-[#243449]'
              }`}
            >
              <Route className="w-4 h-4 shrink-0" />
              <span>WADDO GAAR AH</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeModalTab === 'block'}
              onClick={() => setActiveModalTab('block')}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                activeModalTab === 'block'
                  ? 'bg-[#22C55E] text-[#05130B]'
                  : 'bg-[#0F1B2D] text-[#94A3B8] hover:text-white border border-[#243449]'
              }`}
            >
              <Grid className="w-4 h-4 shrink-0" />
              <span>SIXID BLOCK</span>
            </button>
          </div>

          {activeModalTab === 'roads' ? (
            <div className="space-y-3.5">
              {/* Integrity Status Banner */}
              {integrity && (
                <div
                  className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-[11px] ${
                    integrity.isValid
                      ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200'
                      : 'bg-rose-950/45 border-rose-500/50 text-rose-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {integrity.isValid ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                    <span className="font-bold truncate">
                      {integrity.isValid
                        ? 'Hubinta Geometry: 0 Is-dulsaaran · Dhammaan Blocks & Waddooyinku waa sax'
                        : integrity.warnings[0] || 'Waxaa la helay cillad geometry ah'}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] opacity-85 tabular-nums">
                    {subdivisionResult?.blocks.length || 0} Blk · {subdivisionResult?.roads?.length || 0} Jid
                  </span>
                </div>
              )}

              {/* Add Custom Road Form (Direction + First + Second Adjacent + Width) */}
              <form
                onSubmit={handleAddSpecialRoad}
                className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-3 space-y-3"
              >
                <div className="text-xs font-extrabold text-amber-400 flex items-center gap-1.5">
                  <Plus className="w-4 h-4" />
                  <span>Ku Dar Waddo Gaar ah (Between Columns / Between Rows)</span>
                </div>

                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#07101E] border border-[#243449]">
                  <button
                    type="button"
                    onClick={() => setDirection('between_columns')}
                    className={`min-h-[38px] rounded-lg px-2 py-1 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      direction === 'between_columns'
                        ? 'bg-[#22C55E] text-[#05130B]'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                    <span>Between Columns (C)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirection('between_rows')}
                    className={`min-h-[38px] rounded-lg px-2 py-1 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      direction === 'between_rows'
                        ? 'bg-[#22C55E] text-[#05130B]'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span>Between Rows (R)</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10.5px] font-bold text-[#94A3B8] mb-1">
                      {direction === 'between_columns' ? 'Kolonka 1aad' : 'Safka 1aad'}
                    </label>
                    <select
                      value={firstIndex}
                      onChange={(e) => handleChangeFirst(Number(e.target.value))}
                      aria-label="Kolonka ama safka 1aad"
                      className="w-full min-h-[40px] rounded-lg bg-[#07101E] border border-[#243449] px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                    >
                      {activeAxisNumbers.slice(0, -1).map((n) => (
                        <option key={n} value={n}>
                          {prefix}
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-bold text-[#94A3B8] mb-1">
                      {direction === 'between_columns'
                        ? 'Kolonka 2aad (Isku xiga)'
                        : 'Safka 2aad (Isku xiga)'}
                    </label>
                    <select
                      value={secondIndex}
                      onChange={(e) => handleChangeSecond(Number(e.target.value))}
                      aria-label="Kolonka ama safka 2aad"
                      className="w-full min-h-[40px] rounded-lg bg-[#07101E] border border-[#243449] px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                    >
                      {activeAxisNumbers.slice(1).map((n) => (
                        <option key={n} value={n}>
                          {prefix}
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10.5px] font-bold text-[#94A3B8] mb-1">
                      Magaca Waddada
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={`Tusaale: Waddo ${prefix}${firstIndex}–${prefix}${secondIndex}`}
                      className="w-full min-h-[40px] rounded-lg bg-[#07101E] border border-[#243449] px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-bold text-[#94A3B8] mb-1">
                      Ballaca Waddada (mitir)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={250}
                      step="any"
                      value={widthM}
                      onChange={(e) => setWidthM(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg bg-[#07101E] border border-[#243449] px-2.5 py-1.5 text-xs font-extrabold text-amber-300 tabular-nums focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full min-h-[42px] rounded-xl bg-[#22C55E] hover:bg-emerald-600 text-[#05130B] text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-md"
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>
                    Ku Dar Waddo ({prefix}
                    {Math.min(firstIndex, secondIndex)}–{prefix}
                    {Math.max(firstIndex, secondIndex)} · {widthM || 0}m)
                  </span>
                </button>
              </form>

              {/* List of Custom Roads with Edit Width / Delete */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-extrabold text-[#94A3B8] uppercase tracking-wider">
                  <span>Waddooyinka Gaarka ah ({normalizedRoads.length})</span>
                  <span className="font-mono text-[10px]">
                    Anchor: Block Tusaale (C{sampleC}-R{sampleR})
                  </span>
                </div>

                {normalizedRoads.length === 0 ? (
                  <div className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-3.5 text-center text-xs text-[#94A3B8]">
                    Weli laguma darin waddo gaar ah. Ballaca caadiga ah hadda waa{' '}
                    <strong className="text-white">
                      {subdivisionState.params.rU}m × {subdivisionState.params.rV}m
                    </strong>
                    .
                  </div>
                ) : (
                  <div className="space-y-2">
                    {normalizedRoads.map((sr) => {
                      const low = Math.min(sr.firstIndex ?? sr.index, sr.secondIndex ?? sr.index + 1);
                      const high = Math.max(
                        sr.firstIndex ?? sr.index,
                        sr.secondIndex ?? sr.index + 1
                      );
                      const pfx = sr.direction === 'between_columns' ? 'C' : 'R';
                      const isEditing = editingRoadId === sr.id;
                      const isSelected = selectedRoadId === sr.id;

                      return (
                        <div
                          key={sr.id}
                          onClick={() => setSelectedRoadId(sr.id)}
                          className={`rounded-xl border p-3 transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#112036] border-amber-400/70'
                              : 'bg-[#0F1B2D] border-[#243449] hover:border-[#38BDF8]/50'
                          }`}
                        >
                          {isEditing ? (
                            <div
                              className="space-y-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="grid grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  value={editName}
                                  onChange={(e) => setEditName(e.target.value)}
                                  className="min-h-[36px] rounded-lg bg-[#07101E] border border-[#243449] px-2.5 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                                  aria-label="Magaca waddada la beddelayo"
                                />
                                <input
                                  type="number"
                                  min={1}
                                  max={250}
                                  step="any"
                                  value={editWidthM}
                                  onChange={(e) => setEditWidthM(e.target.value)}
                                  className="min-h-[36px] rounded-lg bg-[#07101E] border border-amber-400/60 px-2.5 text-xs font-extrabold text-amber-300 tabular-nums focus:outline-none"
                                  aria-label="Ballaca waddada la beddelayo"
                                />
                              </div>
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingRoadId(null)}
                                  className="min-h-[32px] px-3 rounded-lg bg-[#07101E] border border-[#243449] text-[11px] font-bold text-[#94A3B8] cursor-pointer"
                                >
                                  Jooji
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveEditRoad(sr)}
                                  className="min-h-[32px] px-3 rounded-lg bg-[#22C55E] text-[#05130B] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Keydi Ballaca</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold text-[#F8FAFC] truncate flex items-center gap-1.5">
                                  <span>{sr.name}</span>
                                  {isSelected && (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                  )}
                                </div>
                                <div className="text-[11px] text-[#94A3B8] space-x-2 mt-0.5 tabular-nums">
                                  <span className="font-bold text-sky-300">
                                    {sr.direction === 'between_columns'
                                      ? 'Kolonnooyinka'
                                      : 'Safafka'}{' '}
                                    {pfx}
                                    {low}–{pfx}
                                    {high}
                                  </span>
                                  <span>·</span>
                                  <strong className="text-amber-300 font-extrabold">
                                    {sr.widthM} m Ballac
                                  </strong>
                                </div>
                              </div>

                              <div
                                className="flex items-center gap-1.5 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRoadId(sr.id);
                                    setEditName(sr.name);
                                    setEditWidthM(String(sr.widthM));
                                  }}
                                  title="Beddel ballaca ama magaca waddada"
                                  className="min-h-[34px] px-2.5 rounded-lg bg-[#07101E] border border-[#243449] hover:border-amber-400 text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Beddel</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSpecialRoad(sr)}
                                  title="Tirtir waddada"
                                  className="min-h-[34px] min-w-[34px] rounded-lg bg-rose-950/40 border border-rose-500/40 text-rose-300 hover:bg-rose-900/60 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Selected Road Displacement Breakdown (Affected Beyond-Blocks vs Anchor) */}
              {inspectedRoad && displacementDetails && (
                <div className="rounded-xl bg-[#07101E] border border-amber-500/35 p-3 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2 font-extrabold text-amber-300">
                    <span>
                      Saamaynta Waddada: {inspectedRoad.name} ({displacementDetails.gapLabel})
                    </span>
                    <span className="tabular-nums">
                      {displacementDetails.deltaM >= 0
                        ? `+${displacementDetails.deltaM}m`
                        : `${displacementDetails.deltaM}m`}
                    </span>
                  </div>
                  <p className="text-[#94A3B8] leading-snug">
                    • Blocks-ka dhinaca Block Tusaale (<strong>{displacementDetails.fixedCount}</strong>{' '}
                    block) booskoodu isma beddelo.
                  </p>
                  <p className="text-[#CBD5E1] leading-snug">
                    • Blocks-ka ka dambeeya waddadan ({displacementDetails.shiftedBlockIds.length}):{' '}
                    <span className="font-mono text-emerald-300">
                      {displacementDetails.shiftedBlockIds.length > 0
                        ? displacementDetails.shiftedBlockIds.slice(0, 12).join(', ') +
                          (displacementDetails.shiftedBlockIds.length > 12 ? '…' : '')
                        : 'Ma jiraan'}
                    </span>
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* Block Alignment & Block Tusaale Axis Control Panel (Relocated from Map Layers) */}
              {activeSampleAlignment && onAlignToSampleBlock && (
                <div className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-3 space-y-2">
                  <div className="text-xs font-extrabold text-sky-300">
                    Waafajinta &amp; Sixitaanka Block Tusaale (Axis &amp; Bearing Alignment)
                  </div>
                  <SampleBlockAxisControlCard
                    alignment={activeSampleAlignment}
                    onAlign={onAlignToSampleBlock}
                    isPaperMode={false}
                    onOpenManualDraw={onOpenManualDraw}
                    onOpenGpsTracking={onOpenGpsTracking}
                  />
                </div>
              )}

              {/* Sample Block Anchor Dimension Sync (L × W) */}
              <div className="rounded-xl bg-[#0F1B2D]/80 border border-[#243449] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-sky-300">
                    Cabbirka Block Tusaale (Anchor Block L × W)
                  </span>
                  <span className="text-[10px] text-[#94A3B8]">
                    Isbeddelku wuxuu cusboonaysiiyaa blocks &amp; plots
                  </span>
                </div>
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <label className="block text-[10px] text-[#94A3B8] mb-0.5">
                      Dherer L (m)
                    </label>
                    <input
                      type="number"
                      min={5}
                      step="any"
                      value={sampleLenInput}
                      onChange={(e) => setSampleLenInput(e.target.value)}
                      className="w-full min-h-[36px] rounded-lg bg-[#07101E] border border-[#243449] px-2.5 text-xs font-bold text-white tabular-nums"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="block text-[10px] text-[#94A3B8] mb-0.5">
                      Ballac W (m)
                    </label>
                    <input
                      type="number"
                      min={5}
                      step="any"
                      value={sampleWidInput}
                      onChange={(e) => setSampleWidInput(e.target.value)}
                      className="w-full min-h-[36px] rounded-lg bg-[#07101E] border border-[#243449] px-2.5 text-xs font-bold text-white tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleApplySampleBlockResize}
                    className="min-h-[36px] px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#04111D] text-xs font-extrabold shrink-0 cursor-pointer"
                  >
                    Cusboonaysii
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[#243449] flex justify-end shrink-0 bg-[#0B1220]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-xl bg-[#0F1B2D] hover:bg-[#16263D] border border-[#243449] text-xs font-extrabold cursor-pointer"
          >
            Xidh
          </button>
        </div>
      </div>
    </div>
  );
};
