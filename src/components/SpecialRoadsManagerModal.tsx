import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Compass,
  Edit3,
  Grid,
  Layers,
  Lock,
  Plus,
  Route,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { SampleBlockAxisControlCard } from './SampleBlockAxisControlCard';
import { SampleBlockAlignmentInfo } from '../types/landSubdivision';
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
  activeSampleAlignment?: SampleBlockAlignmentInfo | null;
  onAlignToSampleBlock?: (options: SampleBlockAxisAlignOptions) => void;
  onOpenManualDraw?: () => void;
  onOpenGpsTracking?: () => void;
}

function wrapDeg180(val: number): number {
  const n = ((val % 180) + 180) % 180;
  return +n.toFixed(1);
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
  const [activeMainTab, setActiveMainTab] = useState<'roads' | 'block'>('roads');
  const [activeRoadSubTab, setActiveRoadSubTab] = useState<'add_road' | 'list_roads'>('add_road');
  const [activeBlockSubTab, setActiveBlockSubTab] = useState<'two_mode' | 'anchor_dim' | 'manual_bear'>('two_mode');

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

  // Two-Mode live preview state
  const [alignmentMode, setAlignmentMode] = useState<'fixed_rotate' | 'free_rotate'>('fixed_rotate');
  const [rotationDeg, setRotationDeg] = useState<number>(0);
  const [lengthM, setLengthM] = useState<number>(() => activeSampleAlignment?.appliedLengthM || 90);
  const [widthMBlock, setWidthMBlock] = useState<number>(() => activeSampleAlignment?.appliedWidthM || 48);

  const [savedSnapshot, setSavedSnapshot] = useState({
    mode: 'fixed_rotate' as 'fixed_rotate' | 'free_rotate',
    rotationDeg: 0,
    lengthM: 90,
    widthM: 48,
  });

  const triggerLivePreview = (rot: number, len: number, wid: number, mode: 'fixed_rotate' | 'free_rotate') => {
    if (!onAlignToSampleBlock || !activeSampleAlignment) return;
    const fixedL = activeSampleAlignment.sampleLengthM || 90;
    const fixedW = activeSampleAlignment.sampleWidthM || 48;
    const curL = mode === 'fixed_rotate' ? fixedL : len;
    const curW = mode === 'fixed_rotate' ? fixedW : wid;

    const baseW = activeSampleAlignment.sampleWidthBearingDeg || 0;
    const baseL = activeSampleAlignment.sampleLengthBearingDeg || 90;

    onAlignToSampleBlock({
      mode: 'manual_bearing',
      manualWidthBearingDeg: wrapDeg180(baseW + rot),
      manualLengthBearingDeg: wrapDeg180(baseL + rot),
      manualWidthM: curW,
      manualLengthM: curL,
    });
  };

  const handleRotationInput = (val: number) => {
    if (!Number.isFinite(val)) return;
    setRotationDeg(val);
    triggerLivePreview(val, lengthM, widthMBlock, alignmentMode);
  };

  const handleLengthInput = (val: number) => {
    if (!Number.isFinite(val) || val <= 0) return;
    setLengthM(val);
    if (alignmentMode === 'free_rotate') {
      triggerLivePreview(rotationDeg, val, widthMBlock, alignmentMode);
    }
  };

  const handleWidthInput = (val: number) => {
    if (!Number.isFinite(val) || val <= 0) return;
    setWidthMBlock(val);
    if (alignmentMode === 'free_rotate') {
      triggerLivePreview(rotationDeg, lengthM, val, alignmentMode);
    }
  };

  const handleApplyChanges = () => {
    setSavedSnapshot({
      mode: alignmentMode,
      rotationDeg,
      lengthM,
      widthM: widthMBlock,
    });
    onNotify('Isbeddelka Waa La Fadhiisiyey', 'Xagasha iyo cabbirka block-ka waa la ansixiyey.');
  };

  const handleCancelChanges = () => {
    setAlignmentMode(savedSnapshot.mode);
    setRotationDeg(savedSnapshot.rotationDeg);
    setLengthM(savedSnapshot.lengthM);
    setWidthMBlock(savedSnapshot.widthM);
    triggerLivePreview(savedSnapshot.rotationDeg, savedSnapshot.lengthM, savedSnapshot.widthM, savedSnapshot.mode);
    onNotify('Waa la Joojiyey', 'Isbeddelkii hore waxaa lagu soo celiyey xaaladdiisii.');
  };

  const handleResetChanges = () => {
    setAlignmentMode('fixed_rotate');
    setRotationDeg(0);
    const defL = activeSampleAlignment?.sampleLengthM || 90;
    const defW = activeSampleAlignment?.sampleWidthM || 48;
    setLengthM(defL);
    setWidthMBlock(defW);
    setSavedSnapshot({ mode: 'fixed_rotate', rotationDeg: 0, lengthM: defL, widthM: defW });
    triggerLivePreview(0, defL, defW, 'fixed_rotate');
    onNotify('Waa La Nadiifiyey', 'Qaabkii asalka ahaa ee block-ka waa la soo celiyey.');
  };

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
      className="fixed top-16 right-3 sm:right-6 z-[1200] w-full max-w-[420px] max-h-[calc(100dvh-5rem)] flex flex-col rounded-2xl bg-[#0B1220]/95 backdrop-blur-md border border-[#243449] shadow-2xl text-[#F8FAFC] overflow-hidden pointer-events-auto"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-[#243449] flex items-center justify-between gap-2 shrink-0 bg-[#0F1B2D]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-8 w-8 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center justify-center shrink-0">
            <Route className="w-4 h-4 stroke-[2.2]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-extrabold tracking-tight truncate">
              Waddo &amp; Sixid Block (Live)
            </h2>
            <p className="text-[10px] text-[#94A3B8] truncate">
              Isbeddelku wuxuu si live ah uga muuqdaa khariidadda
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onUndo && (
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="Undo"
              className="min-h-[30px] px-2 rounded-lg bg-[#0B1220] hover:bg-[#16263D] disabled:opacity-40 border border-[#243449] text-[11px] font-bold text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
            >
              <Undo2 className="w-3 h-3 text-sky-400" />
              <span>Undo</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Xidh"
            className="h-7 w-7 rounded-lg hover:bg-[#16263D] text-[#94A3B8] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Tab Selector (WADDO GAAR AH vs SIXID BLOCK) */}
      <div className="grid grid-cols-2 gap-1 p-1 bg-[#07101E] border-b border-[#243449] shrink-0">
        <button
          type="button"
          onClick={() => setActiveMainTab('roads')}
          className={`min-h-[36px] px-2.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            activeMainTab === 'roads'
              ? 'bg-[#22C55E] text-[#05130B]'
              : 'bg-[#0F1B2D] text-[#94A3B8] hover:text-white border border-[#243449]'
          }`}
        >
          <Route className="w-3.5 h-3.5 shrink-0" />
          <span>WADDO GAAR AH</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveMainTab('block')}
          className={`min-h-[36px] px-2.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            activeMainTab === 'block'
              ? 'bg-[#22C55E] text-[#05130B]'
              : 'bg-[#0F1B2D] text-[#94A3B8] hover:text-white border border-[#243449]'
          }`}
        >
          <Grid className="w-3.5 h-3.5 shrink-0" />
          <span>SIXID BLOCK</span>
        </button>
      </div>

      {/* Sub-Tabs for each Main Tab */}
      {activeMainTab === 'roads' ? (
        <div className="grid grid-cols-2 gap-1 px-3 py-2 bg-[#08101C] border-b border-[#243449] shrink-0 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setActiveRoadSubTab('add_road')}
            className={`py-1.5 px-2 rounded-md transition-colors cursor-pointer text-center ${
              activeRoadSubTab === 'add_road'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            + Ku Dar Waddo
          </button>
          <button
            type="button"
            onClick={() => setActiveRoadSubTab('list_roads')}
            className={`py-1.5 px-2 rounded-md transition-colors cursor-pointer text-center ${
              activeRoadSubTab === 'list_roads'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Liiska Waddooyinka ({normalizedRoads.length})
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1 px-2.5 py-2 bg-[#08101C] border-b border-[#243449] shrink-0 text-[10.5px] font-bold">
          <button
            type="button"
            onClick={() => setActiveBlockSubTab('two_mode')}
            className={`py-1.5 px-1 rounded-md transition-colors cursor-pointer text-center truncate ${
              activeBlockSubTab === 'two_mode'
                ? 'bg-[#22C55E]/25 text-emerald-300 border border-[#22C55E]/50'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Habka Rotations
          </button>
          <button
            type="button"
            onClick={() => setActiveBlockSubTab('anchor_dim')}
            className={`py-1.5 px-1 rounded-md transition-colors cursor-pointer text-center truncate ${
              activeBlockSubTab === 'anchor_dim'
                ? 'bg-[#22C55E]/25 text-emerald-300 border border-[#22C55E]/50'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Cabbirka L × W
          </button>
          <button
            type="button"
            onClick={() => setActiveBlockSubTab('manual_bear')}
            className={`py-1.5 px-1 rounded-md transition-colors cursor-pointer text-center truncate ${
              activeBlockSubTab === 'manual_bear'
                ? 'bg-[#22C55E]/25 text-emerald-300 border border-[#22C55E]/50'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Axis &amp; Bearing
          </button>
        </div>
      )}

      {/* Content Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-3 text-xs">
        {activeMainTab === 'roads' ? (
          <div>
            {activeRoadSubTab === 'add_road' ? (
              <div className="space-y-3">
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
                        {integrity.isValid ? 'Geometry waa sax' : 'Cillad geometry ah'}
                      </span>
                    </div>
                  </div>
                )}

                <form
                  onSubmit={handleAddSpecialRoad}
                  className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-3 space-y-2.5"
                >
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#07101E] border border-[#243449]">
                    <button
                      type="button"
                      onClick={() => setDirection('between_columns')}
                      className={`min-h-[34px] rounded-lg px-2 py-1 font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                        direction === 'between_columns'
                          ? 'bg-[#22C55E] text-[#05130B]'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      <ArrowLeftRight className="w-3 h-3 shrink-0" />
                      <span>Columns (C)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDirection('between_rows')}
                      className={`min-h-[34px] rounded-lg px-2 py-1 font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                        direction === 'between_rows'
                          ? 'bg-[#22C55E] text-[#05130B]'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      <Layers className="w-3 h-3 shrink-0" />
                      <span>Rows (R)</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-[#94A3B8] mb-0.5">
                        {direction === 'between_columns' ? 'Kolonka 1aad' : 'Safka 1aad'}
                      </label>
                      <select
                        value={firstIndex}
                        onChange={(e) => handleChangeFirst(Number(e.target.value))}
                        aria-label="Kolonka ama safka 1aad"
                        className="w-full min-h-[36px] rounded-lg bg-[#07101E] border border-[#243449] px-2 text-xs font-bold text-white focus:outline-none"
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
                      <label className="block text-[10px] font-bold text-[#94A3B8] mb-0.5">
                        {direction === 'between_columns' ? 'Kolonka 2aad' : 'Safka 2aad'}
                      </label>
                      <select
                        value={secondIndex}
                        onChange={(e) => handleChangeSecond(Number(e.target.value))}
                        aria-label="Kolonka ama safka 2aad"
                        className="w-full min-h-[36px] rounded-lg bg-[#07101E] border border-[#243449] px-2 text-xs font-bold text-white focus:outline-none"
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
                      <label className="block text-[10px] font-bold text-[#94A3B8] mb-0.5">Magaca</label>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={`Waddo ${prefix}${firstIndex}–${prefix}${secondIndex}`}
                        className="w-full min-h-[36px] rounded-lg bg-[#07101E] border border-[#243449] px-2 text-xs font-bold text-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-[#94A3B8] mb-0.5">Ballac (m)</label>
                      <input
                        type="number"
                        min={1}
                        max={250}
                        step="any"
                        value={widthM}
                        onChange={(e) => setWidthM(e.target.value)}
                        className="w-full min-h-[36px] rounded-lg bg-[#07101E] border border-[#243449] px-2 text-xs font-extrabold text-amber-300 tabular-nums focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full min-h-[38px] rounded-xl bg-[#22C55E] hover:bg-emerald-600 text-[#05130B] text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-md"
                  >
                    <Check className="w-4 h-4" />
                    <span>Ku Dar Waddada (Live Update)</span>
                  </button>
                </form>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-extrabold text-[#94A3B8] uppercase">
                  <span>Waddooyinka Gaarka ah ({normalizedRoads.length})</span>
                </div>

                {normalizedRoads.length === 0 ? (
                  <div className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-3 text-center text-xs text-[#94A3B8]">
                    Weli laguma darin waddo gaar ah.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {normalizedRoads.map((sr) => {
                      const low = Math.min(sr.firstIndex ?? sr.index, sr.secondIndex ?? sr.index + 1);
                      const high = Math.max(sr.firstIndex ?? sr.index, sr.secondIndex ?? sr.index + 1);
                      const pfx = sr.direction === 'between_columns' ? 'C' : 'R';
                      const isEditing = editingRoadId === sr.id;

                      return (
                        <div
                          key={sr.id}
                          className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-2.5 space-y-2"
                        >
                          {isEditing ? (
                            <div className="space-y-2">
                              <div className="grid grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  value={editName}
                                  onChange={(e) => setEditName(e.target.value)}
                                  className="min-h-[32px] rounded bg-[#07101E] border px-2 text-xs text-white"
                                  aria-label="Magaca waddada"
                                />
                                <input
                                  type="number"
                                  min={1}
                                  max={250}
                                  value={editWidthM}
                                  onChange={(e) => setEditWidthM(e.target.value)}
                                  className="min-h-[32px] rounded bg-[#07101E] border px-2 text-xs text-amber-300 font-bold"
                                  aria-label="Ballaca waddada"
                                />
                              </div>
                              <div className="flex justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => setEditingRoadId(null)}
                                  className="px-2.5 py-1 text-[11px] text-[#94A3B8] cursor-pointer"
                                >
                                  Jooji
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveEditRoad(sr)}
                                  className="px-2.5 py-1 text-[11px] bg-[#22C55E] text-black font-extrabold rounded cursor-pointer"
                                >
                                  Keydi
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold text-white truncate">
                                  {sr.name}
                                </div>
                                <div className="text-[10.5px] text-[#94A3B8] space-x-1">
                                  <span className="text-sky-300 font-bold">
                                    {pfx}{low}–{pfx}{high}
                                  </span>
                                  <span>·</span>
                                  <strong className="text-amber-300">{sr.widthM}m</strong>
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRoadId(sr.id);
                                    setEditName(sr.name);
                                    setEditWidthM(String(sr.widthM));
                                  }}
                                  className="px-2 py-1 bg-[#07101E] border border-[#243449] text-amber-300 text-[10.5px] font-bold rounded cursor-pointer"
                                >
                                  Beddel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSpecialRoad(sr)}
                                  className="p-1 rounded bg-rose-950/40 text-rose-300 hover:bg-rose-900 cursor-pointer"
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
            )}
          </div>
        ) : (
          <div>
            {activeBlockSubTab === 'two_mode' && (
              <div className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 font-extrabold text-sky-300 text-xs">
                  <Compass className="w-4 h-4 text-[#22C55E]" />
                  <span>Two-Mode Rotation &amp; Live Preview</span>
                </div>

                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#07101E] border border-[#243449]">
                  <button
                    type="button"
                    onClick={() => {
                      setAlignmentMode('fixed_rotate');
                      triggerLivePreview(rotationDeg, lengthM, widthMBlock, 'fixed_rotate');
                    }}
                    className={`min-h-[32px] px-2 rounded-lg text-[10px] font-extrabold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      alignmentMode === 'fixed_rotate'
                        ? 'bg-[#22C55E] text-[#05130B]'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <Lock className="w-3 h-3" />
                    <span>Fixed + Rotate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAlignmentMode('free_rotate');
                      triggerLivePreview(rotationDeg, lengthM, widthMBlock, 'free_rotate');
                    }}
                    className={`min-h-[32px] px-2 rounded-lg text-[10px] font-extrabold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      alignmentMode === 'free_rotate'
                        ? 'bg-[#22C55E] text-[#05130B]'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>Free + Rotate</span>
                  </button>
                </div>

                {alignmentMode === 'free_rotate' && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-0.5">Dherer (m)</label>
                      <input
                        type="number"
                        min={5}
                        value={lengthM}
                        onChange={(e) => handleLengthInput(parseFloat(e.target.value) || 90)}
                        className="w-full min-h-[32px] rounded bg-[#07101E] border px-2 text-xs font-bold text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-0.5">Ballac (m)</label>
                      <input
                        type="number"
                        min={5}
                        value={widthMBlock}
                        onChange={(e) => handleWidthInput(parseFloat(e.target.value) || 48)}
                        className="w-full min-h-[32px] rounded bg-[#07101E] border px-2 text-xs font-bold text-white"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-300">Xagasha (Rotation):</span>
                    <span className="font-black text-amber-300">{rotationDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={rotationDeg}
                    onChange={(e) => handleRotationInput(parseFloat(e.target.value) || 0)}
                    aria-label="Rotation angle slider"
                    className="w-full h-1.5 bg-[#1B2A4A] rounded-lg cursor-pointer accent-[#22C55E]"
                  />
                  <div className="flex items-center justify-between gap-1 pt-1">
                    <button
                      type="button"
                      onClick={() => handleRotationInput(rotationDeg - 5)}
                      className="px-2 py-1 bg-[#07101E] border rounded text-[10px] font-bold text-white"
                    >
                      −5°
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotationInput(rotationDeg - 1)}
                      className="px-2 py-1 bg-[#07101E] border rounded text-[10px] font-bold text-white"
                    >
                      −1°
                    </button>
                    <input
                      type="number"
                      value={rotationDeg}
                      onChange={(e) => handleRotationInput(parseFloat(e.target.value) || 0)}
                      aria-label="Rotation angle numeric input"
                      className="w-16 px-2 py-1 bg-[#07101E] border border-sky-400 text-center text-xs font-black text-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleRotationInput(rotationDeg + 1)}
                      className="px-2 py-1 bg-[#07101E] border rounded text-[10px] font-bold text-white"
                    >
                      +1°
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotationInput(rotationDeg + 5)}
                      className="px-2 py-1 bg-[#07101E] border rounded text-[10px] font-bold text-white"
                    >
                      +5°
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#243449]">
                  <button
                    type="button"
                    onClick={handleResetChanges}
                    className="px-2 py-1 bg-slate-800 text-slate-300 text-[10.5px] font-bold rounded cursor-pointer"
                  >
                    Reset
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleCancelChanges}
                      className="px-2 py-1 bg-rose-950/60 text-rose-300 text-[10.5px] font-bold rounded cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyChanges}
                      className="px-3 py-1 bg-[#22C55E] text-black text-[10.5px] font-black rounded cursor-pointer inline-flex items-center gap-1"
                    >
                      <Check className="w-3 h-3" />
                      <span>Apply</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeBlockSubTab === 'anchor_dim' && (
              <div className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-3 space-y-2.5">
                <div className="text-xs font-extrabold text-sky-300">
                  Cabbirka Rasmiga ah (Anchor Block L × W)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-0.5">Dherer L (m)</label>
                    <input
                      type="number"
                      min={5}
                      value={sampleLenInput}
                      onChange={(e) => setSampleLenInput(e.target.value)}
                      className="w-full min-h-[36px] rounded bg-[#07101E] border px-2 text-xs font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-0.5">Ballac W (m)</label>
                    <input
                      type="number"
                      min={5}
                      value={sampleWidInput}
                      onChange={(e) => setSampleWidInput(e.target.value)}
                      className="w-full min-h-[36px] rounded bg-[#07101E] border px-2 text-xs font-bold text-white"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleApplySampleBlockResize}
                  className="w-full min-h-[36px] rounded-lg bg-sky-500 hover:bg-sky-400 text-[#04111D] text-xs font-extrabold cursor-pointer"
                >
                  Cusboonaysii Cabbirka Block
                </button>
              </div>
            )}

            {activeBlockSubTab === 'manual_bear' && (
              <div className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-3 space-y-2">
                <div className="text-xs font-extrabold text-sky-300">
                  Axis &amp; Bearing Alignment
                </div>
                {activeSampleAlignment && onAlignToSampleBlock ? (
                  <SampleBlockAxisControlCard
                    alignment={activeSampleAlignment}
                    onAlign={onAlignToSampleBlock}
                    isPaperMode={false}
                    compactBanner={true}
                    onOpenManualDraw={onOpenManualDraw}
                    onOpenGpsTracking={onOpenGpsTracking}
                  />
                ) : (
                  <div className="text-xs text-[#94A3B8] text-center py-2">
                    Fadlan soo gali Block Tusaale si aad u habayso Bearings-ka.
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-3.5 py-2.5 border-t border-[#243449] flex justify-between items-center shrink-0 bg-[#0B1220]">
        <span className="text-[10px] text-[#94A3B8]">
          {activeMainTab === 'roads' ? 'Waddooyinka Gaarka ah' : 'Sixid Block & Live Preview'}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[34px] px-4 rounded-xl bg-[#0F1B2D] hover:bg-[#16263D] border border-[#243449] text-xs font-extrabold cursor-pointer text-white"
        >
          Xidh
        </button>
      </div>
    </div>
  );
};
