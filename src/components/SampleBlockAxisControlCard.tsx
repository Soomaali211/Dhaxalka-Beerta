import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Compass,
  Lock,
  Maximize2,
  Navigation,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { SampleBlockAlignmentInfo } from '../types/landSubdivision';
import { SampleBlockAxisAlignOptions } from '../utils/nashqadWorkflowEngine';

interface SampleBlockAxisControlCardProps {
  alignment: SampleBlockAlignmentInfo;
  onAlign: (options: SampleBlockAxisAlignOptions) => void;
  onDismiss?: () => void;
  isPaperMode?: boolean;
  compactBanner?: boolean;
  onOpenManualDraw?: () => void;
  onOpenGpsTracking?: () => void;
}

function wrapDeg180(val: number): number {
  const n = ((val % 180) + 180) % 180;
  return +n.toFixed(1);
}

export const SampleBlockAxisControlCard: React.FC<SampleBlockAxisControlCardProps> = ({
  alignment,
  onAlign,
  onDismiss,
  isPaperMode = false,
  compactBanner = false,
  onOpenManualDraw,
  onOpenGpsTracking,
}) => {
  // Default manual bearing target to Ballaca ('width') whenever Dherer is already aligned or Ballac has mismatch
  const defaultTargetAxis: 'width' | 'length' =
    alignment.hasLengthMismatch && !alignment.hasWidthMismatch ? 'length' : 'width';

  const [manualAxis, setManualAxis] = useState<'width' | 'length'>(defaultTargetAxis);
  const [manualDegText, setManualDegText] = useState<string>(() =>
    String(
      defaultTargetAxis === 'width'
        ? alignment.appliedWidthBearingDeg
        : alignment.appliedLengthBearingDeg
    )
  );
  const [syncAxisDimension, setSyncAxisDimension] = useState<boolean>(true);
  const [showManualPanel, setShowManualPanel] = useState<boolean>(
    () => !compactBanner || (alignment.isLengthAligned && alignment.hasWidthMismatch)
  );

  const [alignmentMode, setAlignmentMode] = useState<'fixed_rotate' | 'free_rotate'>('fixed_rotate');
  const [rotationDeg, setRotationDeg] = useState<number>(0);
  const [lengthM, setLengthM] = useState<number>(() => alignment.appliedLengthM || alignment.sampleLengthM || 90);
  const [widthM, setWidthM] = useState<number>(() => alignment.appliedWidthM || alignment.sampleWidthM || 48);

  const [savedSnapshot, setSavedSnapshot] = useState({
    mode: 'fixed_rotate' as 'fixed_rotate' | 'free_rotate',
    rotationDeg: 0,
    lengthM: alignment.appliedLengthM || alignment.sampleLengthM || 90,
    widthM: alignment.appliedWidthM || alignment.sampleWidthM || 48,
  });

  const triggerLivePreview = (rot: number, len: number, wid: number, mode: 'fixed_rotate' | 'free_rotate') => {
    const fixedL = alignment.sampleLengthM || 90;
    const fixedW = alignment.sampleWidthM || 48;
    const curL = mode === 'fixed_rotate' ? fixedL : len;
    const curW = mode === 'fixed_rotate' ? fixedW : wid;

    const baseW = alignment.sampleWidthBearingDeg || 0;
    const baseL = alignment.sampleLengthBearingDeg || 90;

    onAlign({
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
    triggerLivePreview(val, lengthM, widthM, alignmentMode);
  };

  const handleLengthInput = (val: number) => {
    if (!Number.isFinite(val) || val <= 0) return;
    setLengthM(val);
    if (alignmentMode === 'free_rotate') {
      triggerLivePreview(rotationDeg, val, widthM, alignmentMode);
    }
  };

  const handleWidthInput = (val: number) => {
    if (!Number.isFinite(val) || val <= 0) return;
    setWidthM(val);
    if (alignmentMode === 'free_rotate') {
      triggerLivePreview(rotationDeg, lengthM, val, alignmentMode);
    }
  };

  const handleApplyChanges = () => {
    setSavedSnapshot({
      mode: alignmentMode,
      rotationDeg,
      lengthM,
      widthM,
    });
  };

  const handleCancelChanges = () => {
    setAlignmentMode(savedSnapshot.mode);
    setRotationDeg(savedSnapshot.rotationDeg);
    setLengthM(savedSnapshot.lengthM);
    setWidthM(savedSnapshot.widthM);
    triggerLivePreview(savedSnapshot.rotationDeg, savedSnapshot.lengthM, savedSnapshot.widthM, savedSnapshot.mode);
  };

  const handleResetChanges = () => {
    setAlignmentMode('fixed_rotate');
    setRotationDeg(0);
    setLengthM(alignment.sampleLengthM || 90);
    setWidthM(alignment.sampleWidthM || 48);
    setSavedSnapshot({
      mode: 'fixed_rotate',
      rotationDeg: 0,
      lengthM: alignment.sampleLengthM || 90,
      widthM: alignment.sampleWidthM || 48,
    });
    triggerLivePreview(0, alignment.sampleLengthM || 90, alignment.sampleWidthM || 48, 'fixed_rotate');
  };

  // Sync manual degree input when applied bearings or selected axis change
  useEffect(() => {
    setManualDegText(
      String(
        manualAxis === 'width'
          ? alignment.appliedWidthBearingDeg
          : alignment.appliedLengthBearingDeg
      )
    );
  }, [manualAxis, alignment.appliedWidthBearingDeg, alignment.appliedLengthBearingDeg]);

  // Auto-open manual bearing controls if Dherer matches sample block while Ballac does not
  useEffect(() => {
    if (alignment.isLengthAligned && alignment.hasWidthMismatch) {
      setManualAxis('width');
      setShowManualPanel(true);
    }
  }, [alignment.isLengthAligned, alignment.hasWidthMismatch]);

  const applyManualBearingValue = (nextDegRaw: number) => {
    if (!Number.isFinite(nextDegRaw)) return;
    const wrapped = wrapDeg180(nextDegRaw);
    setManualDegText(String(wrapped));
    if (manualAxis === 'width') {
      onAlign({
        mode: 'manual_bearing',
        manualWidthBearingDeg: wrapped,
        manualLengthBearingDeg: alignment.appliedLengthBearingDeg,
        manualWidthM: syncAxisDimension ? alignment.sampleWidthM : alignment.appliedWidthM,
        manualLengthM: alignment.appliedLengthM,
      });
    } else {
      onAlign({
        mode: 'manual_bearing',
        manualLengthBearingDeg: wrapped,
        manualWidthBearingDeg: alignment.appliedWidthBearingDeg,
        manualLengthM: syncAxisDimension ? alignment.sampleLengthM : alignment.appliedLengthM,
        manualWidthM: alignment.appliedWidthM,
      });
    }
  };

  const handleNudgeManualDeg = (delta: number) => {
    const base = parseFloat(manualDegText);
    const current = Number.isFinite(base)
      ? base
      : manualAxis === 'width'
      ? alignment.appliedWidthBearingDeg
      : alignment.appliedLengthBearingDeg;
    applyManualBearingValue(current + delta);
  };

  const headerTitle = !alignment.hasMismatch
    ? 'Blocks & Block Tusaale Waa Is-waafaqsan Yihiin'
    : alignment.isLengthAligned && alignment.hasWidthMismatch
    ? 'Dhererku Waa Sax — Fadhiisi Ballaca (°)'
    : alignment.isWidthAligned && alignment.hasLengthMismatch
    ? 'Ballacu Waa Sax — Fadhiisi Dhererka (°)'
    : "Is-waafaqid La'aan: Block Tusaale";

  return (
    <div
      className={`rounded-xl border p-2.5 space-y-2 text-[11px] tabular-nums ${
        isPaperMode
          ? alignment.hasMismatch
            ? 'bg-white/96 border-amber-500/75 text-slate-900 shadow-lg'
            : 'bg-white/96 border-emerald-500/60 text-slate-900 shadow-md'
          : alignment.hasMismatch
          ? 'bg-[#0a1220]/95 border-amber-500/55 text-[#F8FAFC] backdrop-blur-md shadow-xl'
          : 'bg-[#0F1B2D]/95 border-[#22C55E]/40 text-[#F8FAFC] shadow-md'
      }`}
    >
      {/* Header Row */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div
            className={`font-extrabold flex items-center gap-1.5 ${
              alignment.hasMismatch
                ? isPaperMode
                  ? 'text-amber-700'
                  : 'text-amber-300'
                : isPaperMode
                ? 'text-emerald-700'
                : 'text-[#22C55E]'
            }`}
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{headerTitle}</span>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Qari daaqadda waafajinta Block Tusaale"
            className="w-6 h-6 rounded-lg inline-flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Independent Axis 1: DHERERKA */}
      <div
        className={`rounded-lg border px-2 py-1.5 space-y-1 ${
          isPaperMode
            ? 'bg-slate-50 border-slate-200'
            : 'bg-[#060d18]/85 border-[#223250]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10.5px]">
              <strong className="font-extrabold">1. Dherer:</strong>
              <span
                className={
                  alignment.isLengthAligned
                    ? isPaperMode
                      ? 'text-emerald-700 font-bold'
                      : 'text-[#22C55E] font-bold'
                    : isPaperMode
                    ? 'text-amber-700 font-bold'
                    : 'text-amber-300 font-bold'
                }
              >
                {alignment.isLengthAligned ? 'Waafaqsan' : 'Is-khilaafsan'}
              </span>
            </div>
            <div className="text-[10px] opacity-85 truncate">
              Tusaale: <strong>{alignment.sampleLengthM}m</strong> ·{' '}
              <strong>{alignment.sampleLengthBearingDeg}°</strong>
              {' · '}
              Hadda: <strong>{alignment.appliedLengthM}m</strong> ·{' '}
              <strong>{alignment.appliedLengthBearingDeg}°</strong>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onAlign({ mode: 'length_only' })}
            className={`min-h-[28px] px-2 py-0.5 rounded-lg text-[10px] font-extrabold shrink-0 transition-colors cursor-pointer ${
              alignment.hasLengthMismatch
                ? 'bg-[#22C55E] hover:bg-[#16A34A] text-[#05130B]'
                : isPaperMode
                ? 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                : 'bg-[#111b2e] hover:bg-[#192842] border border-[#243449] text-[#E2E8F0]'
            }`}
          >
            Fadhiisi Dherer
          </button>
        </div>
      </div>

      {/* Independent Axis 2: BALLACA */}
      <div
        className={`rounded-lg border px-2 py-1.5 space-y-1 ${
          isPaperMode
            ? 'bg-slate-50 border-slate-200'
            : 'bg-[#060d18]/85 border-[#223250]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10.5px]">
              <strong className="font-extrabold">2. Ballac:</strong>
              <span
                className={
                  alignment.isWidthAligned
                    ? isPaperMode
                      ? 'text-emerald-700 font-bold'
                      : 'text-[#22C55E] font-bold'
                    : isPaperMode
                    ? 'text-amber-700 font-bold'
                    : 'text-amber-300 font-bold'
                }
              >
                {alignment.isWidthAligned ? 'Waafaqsan' : 'Is-khilaafsan'}
              </span>
            </div>
            <div className="text-[10px] opacity-85 truncate">
              Tusaale: <strong>{alignment.sampleWidthM}m</strong> ·{' '}
              <strong>{alignment.sampleWidthBearingDeg}°</strong>
              {' · '}
              Hadda: <strong>{alignment.appliedWidthM}m</strong> ·{' '}
              <strong>{alignment.appliedWidthBearingDeg}°</strong>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onAlign({ mode: 'width_only' })}
            className={`min-h-[28px] px-2 py-0.5 rounded-lg text-[10px] font-extrabold shrink-0 transition-colors cursor-pointer ${
              alignment.hasWidthMismatch
                ? 'bg-[#22C55E] hover:bg-[#16A34A] text-[#05130B]'
                : isPaperMode
                ? 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                : 'bg-[#111b2e] hover:bg-[#192842] border border-[#243449] text-[#E2E8F0]'
            }`}
          >
            Fadhiisi Ballac
          </button>
        </div>
      </div>

      {/* TWO-MODE BLOCK ALIGNMENT SYSTEM (Fixed vs Free Dimensions + Rotation with Live Preview) */}
      <div className={`rounded-lg border p-2.5 space-y-2.5 ${isPaperMode ? 'bg-sky-50/70 border-sky-300/80' : 'bg-[#0F1B2D]/95 border-[#243449]'}`}>
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 font-extrabold text-sky-300 text-xs">
            <Compass className="w-4 h-4 shrink-0 text-[#22C55E]" />
            <span>Labada Hab ee Waafajinta Block (Two-Mode Alignment)</span>
          </div>
        </div>

        {/* Mode Selector Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#07101E] border border-[#243449]">
          <button
            type="button"
            onClick={() => {
              setAlignmentMode('fixed_rotate');
              triggerLivePreview(rotationDeg, lengthM, widthM, 'fixed_rotate');
            }}
            className={`min-h-[34px] px-2 rounded-lg text-[10.5px] font-extrabold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
              alignmentMode === 'fixed_rotate'
                ? 'bg-[#22C55E] text-[#05130B]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <Lock className="w-3 h-3 shrink-0" />
            <span>1. Fixed + Rotate</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAlignmentMode('free_rotate');
              triggerLivePreview(rotationDeg, lengthM, widthM, 'free_rotate');
            }}
            className={`min-h-[34px] px-2 rounded-lg text-[10.5px] font-extrabold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
              alignmentMode === 'free_rotate'
                ? 'bg-[#22C55E] text-[#05130B]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3 shrink-0" />
            <span>2. Free + Rotate</span>
          </button>
        </div>

        {/* Mode Description & Inputs */}
        <div className="space-y-2 pt-1 border-t border-current/10">
          {alignmentMode === 'fixed_rotate' ? (
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between text-[#94A3B8]">
                <span>Cabbirka Rasmiga ah (Locked):</span>
                <strong className="text-emerald-400 font-mono">
                  {alignment.sampleLengthM || 90}m × {alignment.sampleWidthM || 48}m
                </strong>
              </div>
              <p className="text-[10px] opacity-75">
                Dhererka iyo Ballacu waa xidhan yihiin. Waxaad beddeli kartaa oo keliya xagasha wareejinta (Rotation Angle).
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-[#94A3B8] mb-0.5">Dherer L (m)</label>
                <input
                  type="number"
                  min={5}
                  step="any"
                  value={lengthM}
                  onChange={(e) => handleLengthInput(parseFloat(e.target.value) || 90)}
                  className="w-full min-h-[32px] rounded-lg bg-[#07101E] border border-[#243449] px-2 text-xs font-bold text-white tabular-nums focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#94A3B8] mb-0.5">Ballac W (m)</label>
                <input
                  type="number"
                  min={5}
                  step="any"
                  value={widthM}
                  onChange={(e) => handleWidthInput(parseFloat(e.target.value) || 48)}
                  className="w-full min-h-[32px] rounded-lg bg-[#07101E] border border-[#243449] px-2 text-xs font-bold text-white tabular-nums focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          )}

          {/* Rotation Angle Slider & Numeric Input */}
          <div className="space-y-1 pt-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-[#CBD5E1]">Xagasha Wareejinta (Rotation):</span>
              <span className="font-black text-amber-300 tabular-nums">{rotationDeg}°</span>
            </div>

            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={rotationDeg}
              onChange={(e) => handleRotationInput(parseFloat(e.target.value) || 0)}
              aria-label="Block rotation angle slider"
              className="w-full h-1.5 bg-[#1B2A4A] rounded-lg appearance-none cursor-pointer accent-[#22C55E]"
            />

            <div className="flex items-center gap-1 pt-0.5">
              <button
                type="button"
                onClick={() => handleRotationInput(rotationDeg - 5)}
                className="px-2 py-1 rounded bg-[#07101E] border border-[#243449] text-[10px] font-bold text-white hover:bg-[#16263D] cursor-pointer"
              >
                −5°
              </button>
              <button
                type="button"
                onClick={() => handleRotationInput(rotationDeg - 1)}
                className="px-2 py-1 rounded bg-[#07101E] border border-[#243449] text-[10px] font-bold text-white hover:bg-[#16263D] cursor-pointer"
              >
                −1°
              </button>
              <input
                type="number"
                min={-360}
                max={360}
                step={0.5}
                value={rotationDeg}
                onChange={(e) => handleRotationInput(parseFloat(e.target.value) || 0)}
                aria-label="Block rotation angle numeric input"
                className="w-20 px-2 py-1 rounded bg-[#07101E] border border-sky-400/50 text-center text-xs font-black text-white tabular-nums focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleRotationInput(rotationDeg + 1)}
                className="px-2 py-1 rounded bg-[#07101E] border border-[#243449] text-[10px] font-bold text-white hover:bg-[#16263D] cursor-pointer"
              >
                +1°
              </button>
              <button
                type="button"
                onClick={() => handleRotationInput(rotationDeg + 5)}
                className="px-2 py-1 rounded bg-[#07101E] border border-[#243449] text-[10px] font-bold text-white hover:bg-[#16263D] cursor-pointer"
              >
                +5°
              </button>
            </div>
          </div>

          {/* Action Footer: Reset, Cancel, Apply (Commit Live Preview) */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-current/10">
            <button
              type="button"
              onClick={handleResetChanges}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-bold cursor-pointer"
            >
              Reset
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCancelChanges}
                className="px-3 py-1.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-300 text-[11px] font-bold cursor-pointer"
              >
                Jooji (Cancel)
              </button>
              <button
                type="button"
                onClick={handleApplyChanges}
                className="px-3.5 py-1.5 rounded-lg bg-[#22C55E] hover:bg-emerald-600 text-[#05130B] text-[11px] font-black cursor-pointer shadow-md inline-flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Fadhiisi (Apply)</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Toggle / Section for Manual Bearing Degree Seating (`Gacanta ku fadhiisi Bearing °`) */}
      {compactBanner && !showManualPanel ? (
        <button
          type="button"
          onClick={() => setShowManualPanel(true)}
          className={`w-full min-h-[28px] rounded-lg border px-2 py-1 text-[10px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            isPaperMode
              ? 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
              : 'bg-[#0F1B2D] border-[#243449] text-[#CBD5E1] hover:border-amber-400 hover:text-white'
          }`}
        >
          <SlidersHorizontal className="w-3 h-3 shrink-0" />
          <span>Gacanta ku fadhiisi Bearing (°)</span>
        </button>
      ) : (
        <div
          className={`rounded-lg border p-2 space-y-1.5 ${
            isPaperMode
              ? 'bg-amber-50/70 border-amber-300/80'
              : 'bg-[#060d18]/90 border-[#243449]'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-extrabold opacity-90">
              Bearing Gacanta (°):
            </span>
            <div
              className={`inline-flex rounded-md p-0.5 border ${
                isPaperMode
                  ? 'bg-white border-slate-300'
                  : 'bg-[#0F1B2D] border-[#223250]'
              }`}
            >
              <button
                type="button"
                onClick={() => setManualAxis('width')}
                className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                  manualAxis === 'width'
                    ? 'bg-[#22C55E] text-[#05130B]'
                    : 'opacity-75 hover:opacity-100'
                }`}
              >
                Ballaca (°)
              </button>
              <button
                type="button"
                onClick={() => setManualAxis('length')}
                className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                  manualAxis === 'length'
                    ? 'bg-[#22C55E] text-[#05130B]'
                    : 'opacity-75 hover:opacity-100'
                }`}
              >
                Dhererka (°)
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1 text-[9.5px] opacity-80">
            <Lock className="w-2.5 h-2.5 shrink-0 text-[#22C55E]" />
            <span className="truncate">
              {manualAxis === 'width'
                ? `Dhererku wuu xidhan yahay (${alignment.appliedLengthM}m · ${alignment.appliedLengthBearingDeg}°)`
                : `Ballacu wuu xidhan yahay (${alignment.appliedWidthM}m · ${alignment.appliedWidthBearingDeg}°)`}
            </span>
          </div>

          {/* Live Nudge + Direct Degree Input */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleNudgeManualDeg(-1)}
              title="Yaree 1°"
              className={`min-h-[30px] px-1.5 rounded-md border text-[10px] font-extrabold cursor-pointer ${
                isPaperMode
                  ? 'bg-white border-slate-300 hover:bg-slate-100'
                  : 'bg-[#0F1B2D] border-[#243449] hover:border-[#22C55E]'
              }`}
            >
              −1°
            </button>
            <button
              type="button"
              onClick={() => handleNudgeManualDeg(-0.1)}
              title="Yaree 0.1°"
              className={`min-h-[30px] px-1.5 rounded-md border text-[10px] font-extrabold cursor-pointer ${
                isPaperMode
                  ? 'bg-white border-slate-300 hover:bg-slate-100'
                  : 'bg-[#0F1B2D] border-[#243449] hover:border-[#22C55E]'
              }`}
            >
              −.1
            </button>
            <input
              type="number"
              step={0.1}
              min={0}
              max={360}
              value={manualDegText}
              onChange={(e) => setManualDegText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyManualBearingValue(parseFloat(manualDegText));
                }
              }}
              aria-label="Bearing degree gacanta"
              className={`w-16 min-h-[30px] flex-1 rounded-md border px-1.5 py-0.5 text-center text-[11px] font-extrabold tabular-nums focus:outline-none ${
                isPaperMode
                  ? 'bg-white border-slate-300 text-slate-900 focus:border-emerald-600'
                  : 'bg-[#0B1220] border-[#243449] text-[#F8FAFC] focus:border-[#22C55E]'
              }`}
            />
            <button
              type="button"
              onClick={() => handleNudgeManualDeg(0.1)}
              title="Kordhi 0.1°"
              className={`min-h-[30px] px-1.5 rounded-md border text-[10px] font-extrabold cursor-pointer ${
                isPaperMode
                  ? 'bg-white border-slate-300 hover:bg-slate-100'
                  : 'bg-[#0F1B2D] border-[#243449] hover:border-[#22C55E]'
              }`}
            >
              +.1
            </button>
            <button
              type="button"
              onClick={() => handleNudgeManualDeg(1)}
              title="Kordhi 1°"
              className={`min-h-[30px] px-1.5 rounded-md border text-[10px] font-extrabold cursor-pointer ${
                isPaperMode
                  ? 'bg-white border-slate-300 hover:bg-slate-100'
                  : 'bg-[#0F1B2D] border-[#243449] hover:border-[#22C55E]'
              }`}
            >
              +1°
            </button>
            <button
              type="button"
              onClick={() => applyManualBearingValue(parseFloat(manualDegText))}
              className="min-h-[30px] px-2 rounded-md bg-[#22C55E] hover:bg-[#16A34A] text-[#05130B] text-[10px] font-black cursor-pointer shrink-0"
            >
              OK
            </button>
          </div>

          <label className="flex items-center justify-between gap-2 text-[10px] opacity-85 cursor-pointer select-none pt-0.5">
            <span className="truncate">
              {manualAxis === 'width'
                ? `Ballaca ku fadhiisi ${alignment.sampleWidthM} m`
                : `Dhererka ku fadhiisi ${alignment.sampleLengthM} m`}
            </span>
            <input
              type="checkbox"
              checked={syncAxisDimension}
              onChange={(e) => setSyncAxisDimension(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-[#22C55E] cursor-pointer shrink-0"
            />
          </label>
        </div>
      )}

      {/* Manual Draw & GPS Tracking Options for Block Tusaale */}
      {(onOpenManualDraw || onOpenGpsTracking) && (
        <div className="grid grid-cols-2 gap-1.5">
          {onOpenManualDraw && (
            <button
              type="button"
              onClick={onOpenManualDraw}
              className={`min-h-[28px] rounded-lg border px-2 py-1 text-[10px] font-extrabold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                isPaperMode
                  ? 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
                  : 'bg-[#0F1B2D] border-[#243449] text-[#E2E8F0] hover:border-emerald-500'
              }`}
            >
              <Maximize2 className="w-3 h-3 shrink-0 text-[#22C55E]" />
              <span>Sawir Gacanta</span>
            </button>
          )}
          {onOpenGpsTracking && (
            <button
              type="button"
              onClick={onOpenGpsTracking}
              className={`min-h-[28px] rounded-lg border px-2 py-1 text-[10px] font-extrabold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                isPaperMode
                  ? 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
                  : 'bg-[#0F1B2D] border-[#243449] text-[#E2E8F0] hover:border-sky-400'
              }`}
            >
              <Navigation className="w-3 h-3 shrink-0 text-sky-400" />
              <span>GPS Tracking</span>
            </button>
          )}
        </div>
      )}

      {/* Bottom Action Row: Align Both + 90° Swap + Canonical 48×90m + 15m Standard */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              onAlign({ mode: 'both', exactDimensions: true, swapAxes: false })
            }
            className="flex-1 min-h-[31px] rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#05130B] px-2.5 py-1 text-[10.5px] font-black inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
          >
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Waafaji Labadaba</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onAlign({
                mode: 'both',
                exactDimensions: true,
                swapAxes: !alignment.axesSwapped,
              })
            }
            title="Wareeji 90° (Dherer ↔ Ballac)"
            className={`min-h-[31px] rounded-lg border px-2 py-1 text-[10.5px] font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 ${
              isPaperMode
                ? 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
                : 'bg-[#0F1B2D] border-[#243449] text-[#E2E8F0] hover:border-amber-400'
            }`}
          >
            <ArrowLeftRight className="w-3 h-3 shrink-0" />
            <span>90°</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() =>
            onAlign({ mode: 'standard_90x48_15m', swapAxes: alignment.axesSwapped })
          }
          className={`w-full min-h-[30px] rounded-lg border px-2.5 py-1 text-[10px] font-extrabold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
            isPaperMode
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
              : 'bg-[#0F1B2D] border-[#22C55E]/45 text-[#22C55E] hover:bg-[#16263D]'
          }`}
        >
          <span>Halbeegga: Ballac 48m × Dherer 90m · Waddo 15m</span>
        </button>
      </div>
    </div>
  );
};
