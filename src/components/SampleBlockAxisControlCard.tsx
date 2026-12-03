import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Compass,
  Lock,
  Maximize2,
  Navigation,
  SlidersHorizontal,
  Unlock,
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

type AlignMode = 'fixed_rotate' | 'free_rotate';

interface Baseline {
  wBear: number;
  lBear: number;
  lenM: number;
  widM: number;
}

function wrapDeg180(val: number): number {
  const n = ((val % 180) + 180) % 180;
  return +n.toFixed(1);
}

function readBaseline(a: SampleBlockAlignmentInfo): Baseline {
  return {
    wBear: a.appliedWidthBearingDeg,
    lBear: a.appliedLengthBearingDeg,
    lenM: a.appliedLengthM || a.sampleLengthM || 90,
    widM: a.appliedWidthM || a.sampleWidthM || 48,
  };
}

const fmt = (n: number) => String(+n.toFixed(2));

/** Pure-SVG preview: dashed = block as it was when editing started; solid = preview. */
const BlockPreview: React.FC<{
  baseL: number;
  baseW: number;
  curL: number;
  curW: number;
  rot: number;
}> = ({ baseL, baseW, curL, curW, rot }) => {
  const vw = 280;
  const vh = 128;
  const cx = vw / 2;
  const cy = vh / 2;
  const d = Math.hypot(Math.max(baseL, curL), Math.max(baseW, curW)) || 1;
  const s = (vh - 28) / d;
  return (
    <svg
      viewBox={`0 0 ${vw} ${vh}`}
      width="100%"
      role="img"
      aria-label={`Preview: ${fmt(curL)} × ${fmt(curW)} m, xagal ${fmt(rot)}°`}
    >
      <rect
        x={cx - (baseL * s) / 2}
        y={cy - (baseW * s) / 2}
        width={baseL * s}
        height={baseW * s}
        fill="none"
        strokeWidth={1.2}
        strokeDasharray="5 4"
        style={{ stroke: 'var(--md-outline)' }}
      />
      <g transform={`rotate(${rot} ${cx} ${cy})`}>
        <rect
          x={cx - (curL * s) / 2}
          y={cy - (curW * s) / 2}
          width={curL * s}
          height={curW * s}
          strokeWidth={2}
          style={{ fill: 'var(--md-primary-container)', stroke: 'var(--md-primary)', fillOpacity: 0.7 }}
        />
      </g>
      <text x={8} y={16} fontSize={12} style={{ fill: 'var(--md-on-surface-variant)' }}>
        {fmt(curL)} × {fmt(curW)} m
      </text>
      <text x={vw - 8} y={16} fontSize={12} textAnchor="end" style={{ fill: 'var(--md-primary)' }}>
        {fmt(rot)}°
      </text>
    </svg>
  );
};

export const SampleBlockAxisControlCard: React.FC<SampleBlockAxisControlCardProps> = ({
  alignment,
  onAlign,
  onDismiss,
  isPaperMode = false,
  compactBanner = false,
  onOpenManualDraw,
  onOpenGpsTracking,
}) => {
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
  // Default OFF: a bearing nudge must not silently overwrite the applied dimension.
  const [syncAxisDimension, setSyncAxisDimension] = useState<boolean>(false);
  const [showManualPanel, setShowManualPanel] = useState<boolean>(
    () => !compactBanner || (alignment.isLengthAligned && alignment.hasWidthMismatch)
  );

  // ---- Preview / commit model --------------------------------------------
  // `baseline` = the REAL applied block when editing started. Rotation is relative to it
  // (no jump on first move) and Cancel restores it exactly (not "sample 0°").
  const baselineRef = useRef<Baseline>(readBaseline(alignment));
  const [previewing, setPreviewing] = useState<boolean>(false);
  const [alignmentMode, setAlignmentMode] = useState<AlignMode>('fixed_rotate');
  const [rotationDeg, setRotationDeg] = useState<number>(0);
  const [lengthM, setLengthM] = useState<number>(baselineRef.current.lenM);
  const [widthM, setWidthM] = useState<number>(baselineRef.current.widM);
  const [lockL, setLockL] = useState<boolean>(false);
  const [lockW, setLockW] = useState<boolean>(false);

  // When not previewing, follow the real applied alignment (also after direct actions below).
  useEffect(() => {
    if (!previewing) {
      const b = readBaseline(alignment);
      baselineRef.current = b;
      setRotationDeg(0);
      setLengthM(b.lenM);
      setWidthM(b.widM);
    }
  }, [
    previewing,
    alignment.appliedWidthBearingDeg,
    alignment.appliedLengthBearingDeg,
    alignment.appliedLengthM,
    alignment.appliedWidthM,
  ]);

  const base = baselineRef.current;
  const curL = alignmentMode === 'fixed_rotate' ? base.lenM : lengthM;
  const curW = alignmentMode === 'fixed_rotate' ? base.widM : widthM;
  const changed =
    Math.abs(rotationDeg) > 1e-9 ||
    Math.abs(curL - base.lenM) > 1e-9 ||
    Math.abs(curW - base.widM) > 1e-9;

  const triggerLivePreview = (rot: number, len: number, wid: number, mode: AlignMode) => {
    const b = baselineRef.current;
    const useL = mode === 'fixed_rotate' ? b.lenM : len;
    const useW = mode === 'fixed_rotate' ? b.widM : wid;
    setPreviewing(true);
    onAlign({
      mode: 'manual_bearing',
      manualWidthBearingDeg: wrapDeg180(b.wBear + rot),
      manualLengthBearingDeg: wrapDeg180(b.lBear + rot),
      manualWidthM: useW,
      manualLengthM: useL,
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
    if (alignmentMode === 'free_rotate') triggerLivePreview(rotationDeg, val, widthM, alignmentMode);
  };

  const handleWidthInput = (val: number) => {
    if (!Number.isFinite(val) || val <= 0) return;
    setWidthM(val);
    if (alignmentMode === 'free_rotate') triggerLivePreview(rotationDeg, lengthM, val, alignmentMode);
  };

  const switchMode = (mode: AlignMode) => {
    setAlignmentMode(mode);
    triggerLivePreview(rotationDeg, lengthM, widthM, mode);
  };

  // APPLY: the preview becomes the new baseline.
  const handleApplyChanges = () => {
    setPreviewing(false);
  };

  // CANCEL: restore exactly what the block was when editing started.
  const handleCancelChanges = () => {
    const b = baselineRef.current;
    onAlign({
      mode: 'manual_bearing',
      manualWidthBearingDeg: b.wBear,
      manualLengthBearingDeg: b.lBear,
      manualWidthM: b.widM,
      manualLengthM: b.lenM,
    });
    setAlignmentMode('fixed_rotate');
    setRotationDeg(0);
    setLengthM(b.lenM);
    setWidthM(b.widM);
    setPreviewing(false);
  };

  // Immediate (non-preview) actions: they commit straight away.
  const direct = (options: SampleBlockAxisAlignOptions) => {
    setPreviewing(false);
    onAlign(options);
  };

  useEffect(() => {
    setManualDegText(
      String(
        manualAxis === 'width' ? alignment.appliedWidthBearingDeg : alignment.appliedLengthBearingDeg
      )
    );
  }, [manualAxis, alignment.appliedWidthBearingDeg, alignment.appliedLengthBearingDeg]);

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
      direct({
        mode: 'manual_bearing',
        manualWidthBearingDeg: wrapped,
        manualLengthBearingDeg: alignment.appliedLengthBearingDeg,
        manualWidthM: syncAxisDimension ? alignment.sampleWidthM : alignment.appliedWidthM,
        manualLengthM: alignment.appliedLengthM,
      });
    } else {
      direct({
        mode: 'manual_bearing',
        manualLengthBearingDeg: wrapped,
        manualWidthBearingDeg: alignment.appliedWidthBearingDeg,
        manualLengthM: syncAxisDimension ? alignment.sampleLengthM : alignment.appliedLengthM,
        manualWidthM: alignment.appliedWidthM,
      });
    }
  };

  const handleNudgeManualDeg = (delta: number) => {
    const parsed = parseFloat(manualDegText);
    const current = Number.isFinite(parsed)
      ? parsed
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

  const axisRow = (
    label: string,
    aligned: boolean,
    sampleM: number,
    sampleBear: number,
    appliedM: number,
    appliedBear: number,
    mismatch: boolean,
    btnLabel: string,
    mode: 'length_only' | 'width_only'
  ) => (
    <div className="md-subcard px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs">
            <strong className="font-medium">{label}</strong>
            <span className={`md-chip ${aligned ? 'md-chip-tonal' : 'md-chip-warn'}`}>
              {aligned ? 'Waafaqsan' : 'Is-khilaafsan'}
            </span>
          </div>
          <div className="text-xs md-muted truncate mt-1">
            Tusaale: <strong>{sampleM}m</strong> · <strong>{sampleBear}°</strong> · Hadda:{' '}
            <strong>{appliedM}m</strong> · <strong>{appliedBear}°</strong>
          </div>
        </div>
        <button
          type="button"
          onClick={() => direct({ mode })}
          className={`md-btn md-btn-sm shrink-0 ${mismatch ? 'md-btn-filled' : 'md-btn-tonal'}`}
        >
          {btnLabel}
        </button>
      </div>
    </div>
  );

  return (
    <div
      className={`md-card ${isPaperMode ? 'md-paper ' : ''}p-3 space-y-3 text-xs tabular-nums`}
      style={{ border: '1px solid var(--md-outline-variant)' }}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 text-sm font-medium">
          <Compass className="w-4 h-4 shrink-0" style={{ color: 'var(--md-primary)' }} />
          <span className="truncate">{headerTitle}</span>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Qari daaqadda waafajinta Block Tusaale"
            className="md-iconbtn w-8 h-8 inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {axisRow(
        '1. Dherer',
        alignment.isLengthAligned,
        alignment.sampleLengthM,
        alignment.sampleLengthBearingDeg,
        alignment.appliedLengthM,
        alignment.appliedLengthBearingDeg,
        alignment.hasLengthMismatch,
        'Fadhiisi Dherer',
        'length_only'
      )}
      {axisRow(
        '2. Ballac',
        alignment.isWidthAligned,
        alignment.sampleWidthM,
        alignment.sampleWidthBearingDeg,
        alignment.appliedWidthM,
        alignment.appliedWidthBearingDeg,
        alignment.hasWidthMismatch,
        'Fadhiisi Ballac',
        'width_only'
      )}

      {/* ---- Correction mode with live preview ---- */}
      <div className="md-subcard p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium">
            <SlidersHorizontal className="w-4 h-4" style={{ color: 'var(--md-primary)' }} />
            <span>Sixidda Block (Preview)</span>
          </div>
          <span className={`md-chip ${previewing ? 'md-chip-warn' : 'md-chip-tonal'}`}>
            {previewing ? (changed ? 'Preview · ma kaydsana' : 'Isbeddel ma jiro') : 'Hadda'}
          </span>
        </div>

        <BlockPreview baseL={base.lenM} baseW={base.widM} curL={curL} curW={curW} rot={rotationDeg} />
        <div className="text-xs md-muted">
          Xariiq jajab = block-ga marka la bilaabay · buuxa = preview. Isbeddel kasta waa live laakiin ma
          kaydsana ilaa aad riixdo Fadhiisi.
        </div>

        <div className="md-seg" role="group" aria-label="Habka sixidda">
          <button type="button" aria-pressed={alignmentMode === 'fixed_rotate'} onClick={() => switchMode('fixed_rotate')}>
            <Lock className="w-3.5 h-3.5" />
            <span>Fixed + Rotate</span>
          </button>
          <button type="button" aria-pressed={alignmentMode === 'free_rotate'} onClick={() => switchMode('free_rotate')}>
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Free + Rotate</span>
          </button>
        </div>

        {alignmentMode === 'fixed_rotate' ? (
          <div className="flex items-center justify-between text-xs md-muted">
            <span className="inline-flex items-center gap-1">
              <Lock className="w-3.5 h-3.5" /> Cabbirka waa xidhan yahay
            </span>
            <strong style={{ color: 'var(--md-on-surface)' }}>
              {fmt(base.lenM)} m × {fmt(base.widM)} m
            </strong>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="sbac-len" className="text-xs md-muted">Dherer L (m)</label>
                <button
                  type="button"
                  onClick={() => setLockL((p) => !p)}
                  aria-pressed={lockL}
                  aria-label={lockL ? 'Fur dhererka' : 'Xir dhererka'}
                  className="md-iconbtn w-7 h-7 inline-flex items-center justify-center cursor-pointer"
                >
                  {lockL ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                </button>
              </div>
              <input
                id="sbac-len"
                type="number"
                min={5}
                step="any"
                value={lengthM}
                disabled={lockL}
                onChange={(e) => handleLengthInput(parseFloat(e.target.value))}
                className="md-field tabular-nums"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="sbac-wid" className="text-xs md-muted">Ballac W (m)</label>
                <button
                  type="button"
                  onClick={() => setLockW((p) => !p)}
                  aria-pressed={lockW}
                  aria-label={lockW ? 'Fur ballaca' : 'Xir ballaca'}
                  className="md-iconbtn w-7 h-7 inline-flex items-center justify-center cursor-pointer"
                >
                  {lockW ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                </button>
              </div>
              <input
                id="sbac-wid"
                type="number"
                min={5}
                step="any"
                value={widthM}
                disabled={lockW}
                onChange={(e) => handleWidthInput(parseFloat(e.target.value))}
                className="md-field tabular-nums"
              />
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">Xagasha (Rotation)</span>
            <span className="font-medium" style={{ color: 'var(--md-primary)' }}>{fmt(rotationDeg)}°</span>
          </div>
          <input
            type="range"
            min={-180}
            max={180}
            step={1}
            value={rotationDeg}
            onChange={(e) => handleRotationInput(parseFloat(e.target.value))}
            aria-label="Block rotation angle slider"
            className="md-slider"
          />
          <div className="flex items-center gap-1.5">
            {[-5, -1].map((dlt) => (
              <button key={dlt} type="button" onClick={() => handleRotationInput(rotationDeg + dlt)} className="md-btn md-btn-outlined md-btn-sm">
                {dlt}°
              </button>
            ))}
            <input
              type="number"
              min={-360}
              max={360}
              step={0.5}
              value={rotationDeg}
              onChange={(e) => handleRotationInput(parseFloat(e.target.value))}
              aria-label="Block rotation angle numeric input"
              className="md-field text-center tabular-nums flex-1 min-w-0"
            />
            {[1, 5].map((dlt) => (
              <button key={dlt} type="button" onClick={() => handleRotationInput(rotationDeg + dlt)} className="md-btn md-btn-outlined md-btn-sm">
                +{dlt}°
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={handleCancelChanges} disabled={!previewing} className="md-btn md-btn-text">
            Jooji (Cancel)
          </button>
          <button type="button" onClick={handleApplyChanges} disabled={!previewing} className="md-btn md-btn-filled">
            <Check className="w-4 h-4" />
            <span>Fadhiisi (Apply)</span>
          </button>
        </div>
      </div>

      {/* Manual bearing */}
      {compactBanner && !showManualPanel ? (
        <button type="button" onClick={() => setShowManualPanel(true)} className="md-btn md-btn-outlined md-btn-sm w-full">
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Gacanta ku fadhiisi Bearing (°)</span>
        </button>
      ) : (
        <div className="md-subcard p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">Bearing Gacanta (°)</span>
            <div className="md-seg" role="group" aria-label="Dooro dhinaca">
              <button type="button" aria-pressed={manualAxis === 'width'} onClick={() => setManualAxis('width')}>Ballac</button>
              <button type="button" aria-pressed={manualAxis === 'length'} onClick={() => setManualAxis('length')}>Dherer</button>
            </div>
          </div>
          <div className="flex items-center gap-1 text-xs md-muted">
            <Lock className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {manualAxis === 'width'
                ? `Dhererku wuu xidhan yahay (${alignment.appliedLengthM}m · ${alignment.appliedLengthBearingDeg}°)`
                : `Ballacu wuu xidhan yahay (${alignment.appliedWidthM}m · ${alignment.appliedWidthBearingDeg}°)`}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => handleNudgeManualDeg(-1)} title="Yaree 1°" className="md-btn md-btn-outlined md-btn-sm">−1°</button>
            <button type="button" onClick={() => handleNudgeManualDeg(-0.1)} title="Yaree 0.1°" className="md-btn md-btn-outlined md-btn-sm">−.1</button>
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
              className="md-field text-center tabular-nums flex-1 min-w-0"
            />
            <button type="button" onClick={() => handleNudgeManualDeg(0.1)} title="Kordhi 0.1°" className="md-btn md-btn-outlined md-btn-sm">+.1</button>
            <button type="button" onClick={() => handleNudgeManualDeg(1)} title="Kordhi 1°" className="md-btn md-btn-outlined md-btn-sm">+1°</button>
            <button type="button" onClick={() => applyManualBearingValue(parseFloat(manualDegText))} className="md-btn md-btn-tonal md-btn-sm">OK</button>
          </div>
          <label className="flex items-center justify-between gap-2 text-xs md-muted cursor-pointer select-none">
            <span className="truncate">
              {manualAxis === 'width'
                ? `Ballaca ku fadhiisi ${alignment.sampleWidthM} m`
                : `Dhererka ku fadhiisi ${alignment.sampleLengthM} m`}
            </span>
            <input
              type="checkbox"
              checked={syncAxisDimension}
              onChange={(e) => setSyncAxisDimension(e.target.checked)}
              className="w-4 h-4 shrink-0 cursor-pointer"
              style={{ accentColor: 'var(--md-primary)' }}
            />
          </label>
        </div>
      )}

      {(onOpenManualDraw || onOpenGpsTracking) && (
        <div className="grid grid-cols-2 gap-2">
          {onOpenManualDraw && (
            <button type="button" onClick={onOpenManualDraw} className="md-btn md-btn-outlined md-btn-sm">
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Sawir Gacanta</span>
            </button>
          )}
          {onOpenGpsTracking && (
            <button type="button" onClick={onOpenGpsTracking} className="md-btn md-btn-outlined md-btn-sm">
              <Navigation className="w-3.5 h-3.5" />
              <span>GPS Tracking</span>
            </button>
          )}
        </div>
      )}

      {/* Bottom actions */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => direct({ mode: 'both', exactDimensions: true, swapAxes: false })}
            className="md-btn md-btn-filled flex-1"
          >
            <Check className="w-4 h-4" />
            <span>Waafaji Labadaba</span>
          </button>
          <button
            type="button"
            onClick={() =>
              direct({ mode: 'both', exactDimensions: true, swapAxes: !alignment.axesSwapped })
            }
            title="Wareeji 90° (Dherer ↔ Ballac)"
            className="md-btn md-btn-outlined shrink-0"
          >
            <ArrowLeftRight className="w-4 h-4" />
            <span>90°</span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => direct({ mode: 'standard_90x48_15m', swapAxes: alignment.axesSwapped })}
          className="md-btn md-btn-tonal w-full"
        >
          <span>Halbeegga: Ballac 48m × Dherer 90m · Waddo 15m</span>
        </button>
      </div>
    </div>
  );
};
