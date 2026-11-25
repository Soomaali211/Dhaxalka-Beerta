import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FilePlus2,
  FolderOpen,
  Layers,
  MapPin,
  Navigation,
  PenTool,
  Plus,
  Square,
  Upload,
  X,
} from 'lucide-react';
import {
  LandSubdivisionState,
  NashqadFileRecognitionItem,
  NashqadFileRole,
  NashqadWorkflowSummary,
  ParsedGeoItem,
  Point2D,
} from '../types/landSubdivision';
import {
  GisLayerGeometrySelection,
  InspectedNashqadFile,
  SampleBlockAxisAlignOptions,
  buildExtraOverlayLayerFromFiles,
  buildNashqadBeerState,
  buildPlotsGeoJsonClipboardText,
  copyTextSafelyToClipboard,
  formatCompassDirectionSomali,
  inspectAndClassifyNashqadBeerFiles,
  inspectSampleBlockMetricsFromGeoJson,
  parseGeoJsonPolygonsStrict,
  runSameeNashqadWorkflow,
} from '../utils/nashqadWorkflowEngine';
import { createEmptyLandSubdivisionState } from '../utils/caseManagementEngine';
import { createAuditEntry } from './../utils/landSubdivisionEngine';
import { SampleBlockAxisControlCard } from './SampleBlockAxisControlCard';
import {
  ANDROID_SAFE_GIS_ACCEPT,
  readAndNormalizeGisFiles,
} from '../utils/kmlAndGeoJsonParser';

interface NashqadFabAndModalsProps {
  subdivisionState: LandSubdivisionState;
  hidden?: boolean;
  externalMenuNonce?: number;
  onApplyNashqadState: (
    nextState: LandSubdivisionState,
    summary?: NashqadWorkflowSummary
  ) => void;
  onStartOfficialCreate: (
    target: 'boundary' | 'sample_block',
    mode: 'manual' | 'gps'
  ) => void;
  onStartLayerDraw?: (params: {
    geometryType: 'point' | 'line' | 'polygon';
    layerName: string;
    colorHex: string;
  }) => void;
  onNotify: (title: string, message: string) => void;
}

function roleLabelSomali(role: NashqadFileRecognitionItem['role']): string {
  switch (role) {
    case 'boundary':
      return 'Xuduud';
    case 'blocks':
      return 'Blocks';
    case 'plots':
      return 'Plots';
    case 'wadis':
      return 'Dooxyada';
    case 'roads':
      return 'Waddooyin';
    case 'special_area':
      return 'Aag gaar ah';
    case 'extra_layer':
      return 'Lakab kale';
  }
}

function ringToGeoJsonFeatureCollectionText(
  ringLonLat: Point2D[],
  name = 'Geometry'
): string {
  const closed =
    ringLonLat.length >= 3 &&
    (ringLonLat[0][0] !== ringLonLat[ringLonLat.length - 1][0] ||
      ringLonLat[0][1] !== ringLonLat[ringLonLat.length - 1][1])
      ? [...ringLonLat, ringLonLat[0]]
      : ringLonLat;
  return JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name },
        geometry: { type: 'Polygon', coordinates: [closed] },
      },
    ],
  });
}

export const NashqadSummaryCard: React.FC<{
  summary: NashqadWorkflowSummary;
  subdivisionState: LandSubdivisionState;
  onNotify: (title: string, message: string) => void;
  onAlignToSampleBlock?: (options?: SampleBlockAxisAlignOptions) => void;
  onClose?: () => void;
}> = ({ summary, subdivisionState, onNotify, onAlignToSampleBlock, onClose }) => {
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);
  const sampleAlign =
    subdivisionState.prebuiltSubdivision?.sampleBlockAlignment ||
    summary.sampleBlockAlignment ||
    null;

  const handleCopyGeoJson = async () => {
    const txt = buildPlotsGeoJsonClipboardText(subdivisionState);
    if (!txt) {
      onNotify('Xog Lama Helin', 'Ma jirto xog GeoJSON oo la koobiyeyn karo.');
      return;
    }
    const ok = await copyTextSafelyToClipboard(txt);
    if (ok) {
      setCopied(true);
      onNotify('Waa La Koobiyeeyey', 'Qoraalka GeoJSON ee nashqadda waa la koobiyeeyey.');
      window.setTimeout(() => setCopied(false), 2200);
    } else {
      onNotify('Koobiyeyntu Ma Shaqayn', 'Fadlan mar kale isku day koobiyeynta qoraalka.');
    }
  };

  return (
    <div className="rounded-2xl bg-[#0B1220] border border-[#243449] shadow-2xl text-[#F8FAFC] w-full max-w-[360px] max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden">
      <div className="px-3.5 py-2.5 bg-[#0F1B2D] border-b border-[#243449] flex items-center justify-between gap-2 shrink-0">
        <span className="text-xs font-extrabold truncate">
          {summary.mode === 'samee_nashqad'
            ? 'Warbixinta Nashqadda Cusub'
            : `Warbixinta Nashqadda (${summary.recognizedFiles.length} fayl)`}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopyGeoJson}
            title="Koobiyee qoraalka GeoJSON"
            className="min-h-[28px] px-2 py-0.5 rounded-lg bg-[#0B1220] hover:bg-[#16263D] border border-[#243449] text-[10.5px] font-bold text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-[#22C55E]" />
                <span>La koobiyeeyey</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3 text-[#22C55E]" />
                <span>Koobiyee</span>
              </>
            )}
          </button>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Xidh warbixinta nashqadda"
              className="min-h-[28px] min-w-[28px] rounded-lg hover:bg-[#0B1220] flex items-center justify-center text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed((p) => !p)}
              aria-label={collapsed ? 'Fur kaarka tirooyinka' : 'Yaree kaarka tirooyinka'}
              className="min-h-[28px] min-w-[28px] rounded-lg hover:bg-[#0B1220] flex items-center justify-center text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
            >
              {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-2 tabular-nums">
            <div className="rounded-xl bg-[#111b2e] border border-[#223250] px-2.5 py-2">
              <div className="text-[10.5px] text-[#a9b8d0]">Blocks</div>
              <div className="text-sm font-extrabold text-[#38bdf8] mt-0.5">
                {summary.blocksCount.toLocaleString()}
              </div>
            </div>

            <div className="rounded-xl bg-[#111b2e] border border-[#223250] px-2.5 py-2">
              <div className="text-[10.5px] text-[#a9b8d0] flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#22c55e] shrink-0" />
                <span>Plots Buuxa</span>
              </div>
              <div className="text-sm font-extrabold text-[#22c55e] mt-0.5">
                {summary.fullPlotsCount.toLocaleString()}
              </div>
            </div>

            <div className="rounded-xl bg-[#111b2e] border border-[#223250] px-2.5 py-2">
              <div className="text-[10.5px] text-[#a9b8d0] flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#facc15] shrink-0" />
                <span>Plots Nus ah (Half)</span>
              </div>
              <div className="text-sm font-extrabold text-[#facc15] mt-0.5">
                {summary.halfPlotsCount.toLocaleString()}
              </div>
            </div>

            <div className="rounded-xl bg-[#111b2e] border border-[#223250] px-2.5 py-2">
              <div className="text-[10.5px] text-[#a9b8d0]">Wadarta Bedka Plots-ka</div>
              <div className="text-sm font-extrabold text-[#e8eef7] mt-0.5">
                {Math.round(summary.totalPlotsAreaSqM).toLocaleString()} m²
              </div>
            </div>
          </div>

          {summary.boundaryAreaSqM > 0 && (
            <div className="rounded-xl bg-[#111b2e]/90 border border-[#223250] px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] tabular-nums">
              <span className="text-[#a9b8d0]">Bedka Xuduudka Beerta:</span>
              <strong className="text-[#e8eef7]">
                {Math.round(summary.boundaryAreaSqM).toLocaleString()} m² (
                {(summary.boundaryAreaSqM / 10000).toFixed(2)} ha)
              </strong>
            </div>
          )}

          {summary.widthBearingDeg !== undefined && (
            <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-[#94A3B8] tabular-nums">
              <span>Jihada Ballaca Block-ga:</span>
              <strong className="text-[#22C55E]">
                {summary.widthBearingDeg}° · {formatCompassDirectionSomali(summary.widthBearingDeg)}
              </strong>
            </div>
          )}

          {sampleAlign && onAlignToSampleBlock && (
            <SampleBlockAxisControlCard
              alignment={sampleAlign}
              onAlign={(opts) => onAlignToSampleBlock(opts)}
            />
          )}

          {summary.conflictSummarySomali && (
            <div className="rounded-xl bg-sky-950/40 border border-sky-500/40 px-2.5 py-1.5 text-[11px] text-sky-200 font-semibold">
              {summary.conflictSummarySomali}
            </div>
          )}

          {summary.recognizedFiles.length > 0 && (
            <div className="rounded-xl bg-[#0F1B2D]/75 border border-[#243449]/80 px-2.5 py-2 space-y-1">
              <div className="text-[10.5px] font-bold text-[#94A3B8]">
                Faylasha la aqoonsaday ({summary.recognizedFiles.length}):
              </div>
              <div className="max-h-28 overflow-y-auto pr-1 space-y-1">
                {summary.recognizedFiles.map((rf, idx) => (
                  <div
                    key={`${rf.fileName}-${idx}`}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="truncate text-[#F8FAFC] font-medium">{rf.fileName}</span>
                    <span className="shrink-0 text-[#94A3B8] tabular-nums">
                      {roleLabelSomali(rf.role)} ({rf.featureCount})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {summary.missingFileMessages.length > 0 && (
            <div className="rounded-xl bg-amber-950/45 border border-amber-500/40 px-2.5 py-1.5 space-y-0.5 text-[11px] text-amber-200 font-semibold">
              {summary.missingFileMessages.map((msg, i) => (
                <div key={i}>{msg}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const NashqadFabAndModals: React.FC<NashqadFabAndModalsProps> = ({
  subdivisionState,
  hidden = false,
  externalMenuNonce = 0,
  onApplyNashqadState,
  onStartOfficialCreate,
  onStartLayerDraw,
  onNotify,
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [activeModal, setActiveModal] = useState<
    'none' | 'samee_nashqad' | 'soo_geli_nashqad' | 'import_layer' | 'manual_drawing'
  >('none');

  // External open trigger (syncs top-left Import button with the exact same unified Import menu)
  const lastExternalNonceRef = useRef(0);
  useEffect(() => {
    if (externalMenuNonce > 0 && externalMenuNonce !== lastExternalNonceRef.current) {
      lastExternalNonceRef.current = externalMenuNonce;
      setIsMenuOpen(true);
    }
  }, [externalMenuNonce]);

  useEffect(() => {
    if (hidden) {
      setIsMenuOpen(false);
    }
  }, [hidden]);

  // --- Confirmation & State for Samee Nashqad ---
  const [pendingCreateConfirm, setPendingCreateConfirm] = useState<{
    target: 'boundary' | 'sample_block';
    mode: 'manual' | 'gps';
  } | null>(null);

  // --- File inputs & Confirmation State for Soo Geli Nashqad (3 options) ---
  const boundaryUploadRef = useRef<HTMLInputElement | null>(null);
  const sampleUploadRef = useRef<HTMLInputElement | null>(null);
  const fullMapUploadRef = useRef<HTMLInputElement | null>(null);
  const singleGisLayerUploadRef = useRef<HTMLInputElement | null>(null);

  // --- State for Import Layer (Point / Line / Polygon) & Manual Drawing ---
  const [importLayerGeom, setImportLayerGeom] = useState<GisLayerGeometrySelection>('all');
  const [importLayerName, setImportLayerName] = useState('');
  const [importLayerColor, setImportLayerColor] = useState('#A855F7');
  const [importLayerError, setImportLayerError] = useState<string | null>(null);
  const [importLayerNotes, setImportLayerNotes] = useState<string[]>([]);

  const [manualLayerName, setManualLayerName] = useState('');
  const [manualLayerColor, setManualLayerColor] = useState('#22C55E');

  const [isReadingFiles, setIsReadingFiles] = useState(false);
  const [sooGeliError, setSooGeliError] = useState<string | null>(null);
  const [importNotes, setImportNotes] = useState<string[]>([]);

  const [pendingReplaceConfirm, setPendingReplaceConfirm] = useState<{
    kind: 'boundary' | 'sample_block';
    fileName: string;
    fileText: string;
    warnings: string[];
  } | null>(null);

  const [inspectedFiles, setInspectedFiles] = useState<InspectedNashqadFile[]>([]);
  const [pendingFullMapConfirm, setPendingFullMapConfirm] = useState(false);

  const hasOfficialBoundary = (subdivisionState.boundaryItems?.length || 0) > 0;
  const hasOfficialSample = (subdivisionState.sampleCandidates?.length || 0) > 0;
  const hasExistingMapData =
    hasOfficialBoundary ||
    hasOfficialSample ||
    Boolean(subdivisionState.prebuiltSubdivision?.plots?.length);

  // Close menu or modal on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeModal !== 'none') {
          setActiveModal('none');
        } else if (isMenuOpen) {
          setIsMenuOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMenuOpen, activeModal]);

  const handleOpenSameeNashqad = () => {
    setIsMenuOpen(false);
    setPendingCreateConfirm(null);
    setActiveModal('samee_nashqad');
  };

  const handleOpenSooGeliNashqad = () => {
    setIsMenuOpen(false);
    setSooGeliError(null);
    setImportNotes([]);
    setPendingReplaceConfirm(null);
    setInspectedFiles([]);
    setPendingFullMapConfirm(false);
    setActiveModal('soo_geli_nashqad');
  };

  const handleOpenImportLayerModal = () => {
    setIsMenuOpen(false);
    setImportLayerError(null);
    setImportLayerNotes([]);
    setImportLayerName('');
    setActiveModal('import_layer');
  };

  const handleOpenManualDrawingModal = () => {
    setIsMenuOpen(false);
    setManualLayerName('');
    setActiveModal('manual_drawing');
  };

  const handleUploadGisLayerFiles = async (files: File[]) => {
    if (!files || files.length === 0) return;
    setImportLayerError(null);
    setImportLayerNotes([]);
    setIsReadingFiles(true);
    try {
      const normalized = await readAndNormalizeGisFiles(files);
      if (!normalized.ok) {
        setImportLayerError(normalized.errorSomali);
        return;
      }
      if (normalized.warnings.length > 0) {
        setImportLayerNotes(normalized.warnings);
      }
      const res = buildExtraOverlayLayerFromFiles({
        fileEntries: normalized.layers.map((l) => ({ fileName: l.fileName, fileText: l.fileText })),
        preferredGeometry: importLayerGeom,
        customName: importLayerName,
        colorHex: importLayerColor,
        previousState: subdivisionState,
      });
      if (!res.ok) {
        setImportLayerError(res.errorSomali);
        return;
      }
      onApplyNashqadState(res.nextState);
      setActiveModal('none');
      onNotify('Import Layer — Guul', res.summaryMessage);
    } catch (err) {
      setImportLayerError(
        err instanceof Error ? err.message : 'Faylka GIS Layer waa la akhrin kari waayey.'
      );
    } finally {
      setIsReadingFiles(false);
    }
  };

  const handleSelectManualLayerDraw = (geometryType: 'point' | 'line' | 'polygon') => {
    setActiveModal('none');
    if (onStartLayerDraw) {
      onStartLayerDraw({
        geometryType,
        layerName: manualLayerName.trim(),
        colorHex: manualLayerColor,
      });
    } else {
      onStartOfficialCreate(geometryType === 'polygon' ? 'boundary' : 'sample_block', 'manual');
    }
  };

  // --- Samee Nashqad target + mode click handler ---
  const handleSelectOfficialCreate = (
    target: 'boundary' | 'sample_block',
    mode: 'manual' | 'gps'
  ) => {
    const alreadyExists =
      target === 'boundary' ? hasOfficialBoundary : hasOfficialSample;
    if (alreadyExists) {
      setPendingCreateConfirm({ target, mode });
      return;
    }
    setActiveModal('none');
    onStartOfficialCreate(target, mode);
  };

  const confirmAndLaunchCreate = () => {
    if (!pendingCreateConfirm) return;
    const req = pendingCreateConfirm;
    setPendingCreateConfirm(null);
    setActiveModal('none');
    onStartOfficialCreate(req.target, req.mode);
  };

  // --- Option 1: Apply Uploaded Boundary ONLY ---
  const applyBoundaryUpload = (
    fileName: string,
    fileText: string,
    warnings: string[]
  ) => {
    const check = parseGeoJsonPolygonsStrict(fileText, fileName);
    if (!check.ok) {
      setSooGeliError(check.errorSomali);
      return;
    }

    const existingSample =
      subdivisionState.sampleCandidates?.[subdivisionState.selectedSampleIndex] ||
      subdivisionState.sampleCandidates?.[0] ||
      null;

    // If an official Sample Block already exists, recalculate full grid (C1-R1, plots, roads) immediately!
    if (existingSample && existingSample.ring.length >= 3) {
      const sampleText = ringToGeoJsonFeatureCollectionText(
        existingSample.ring,
        existingSample.label
      );
      const res = runSameeNashqadWorkflow({
        boundaryFileName: fileName,
        boundaryFileText: fileText,
        sampleBlockMode: 'file',
        sampleBlockFileName: existingSample.label,
        sampleBlockFileText: sampleText,
        matchExactSampleBlock: true,
        previousState: subdivisionState,
      });
      if (res.ok) {
        onApplyNashqadState(res.nextState, res.summary);
        setActiveModal('none');
        onNotify(
          'Xuduudka Beerta Waa La Soo Geliyey',
          `${res.summary.blocksCount} Block & ${res.summary.fullPlotsCount} Plot waa la xisaabiyey${warnings.length ? ` (${warnings[0]})` : ''}.`
        );
        return;
      }
    }

    // Store official boundary polygon (waiting for Sample Block)
    const largestPoly = check.polygons.slice().sort((a, b) => b.ringRaw.length - a.ringRaw.length)[0];
    const boundaryItem: ParsedGeoItem = {
      name: fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Xuduudka Beerta',
      type: 'Polygon',
      coords: largestPoly.ringRaw,
    };

    const nextState: LandSubdivisionState = {
      ...subdivisionState,
      boundaryItems: [boundaryItem],
      boundaryFileName: fileName,
      selectedBoundaryIndex: 0,
      prebuiltSubdivision: null,
      nashqadSummary: null,
      auditHistory: [
        createAuditEntry(
          'geojson_import',
          `Xuduudka Beerta (${fileName}) waa la soo geliyey (${check.polygons.length} Polygon).`
        ),
        ...(subdivisionState.auditHistory || []).slice(0, 49),
      ],
    };

    onApplyNashqadState(nextState);
    setActiveModal('none');
    onNotify(
      'Xuduudka Beerta Waa La Soo Geliyey',
      `Faylka "${fileName}" (${check.polygons.length} Polygon) si guul leh ayaa loo keydiyey.`
    );
  };

  // --- Option 2: Apply Uploaded Sample Block ONLY ---
  const applySampleBlockUpload = (
    fileName: string,
    fileText: string,
    warnings: string[]
  ) => {
    const check = parseGeoJsonPolygonsStrict(fileText, fileName);
    if (!check.ok) {
      setSooGeliError(check.errorSomali);
      return;
    }

    const metrics = inspectSampleBlockMetricsFromGeoJson(fileText, fileName);
    const existingBoundary =
      subdivisionState.boundaryItems?.[subdivisionState.selectedBoundaryIndex] ||
      subdivisionState.boundaryItems?.[0] ||
      null;

    // If official Boundary exists, recalculate entire subdivision anchored to new Sample Block!
    if (existingBoundary && existingBoundary.coords.length >= 3) {
      const boundaryText = ringToGeoJsonFeatureCollectionText(
        existingBoundary.coords,
        existingBoundary.name
      );
      const res = runSameeNashqadWorkflow({
        boundaryFileName: subdivisionState.boundaryFileName || existingBoundary.name,
        boundaryFileText: boundaryText,
        sampleBlockMode: 'file',
        sampleBlockFileName: fileName,
        sampleBlockFileText: fileText,
        matchExactSampleBlock: true,
        previousState: subdivisionState,
      });
      if (res.ok) {
        onApplyNashqadState(res.nextState, res.summary);
        setActiveModal('none');
        onNotify(
          'Block Tusaale Waa La Soo Geliyey',
          `Blocks-ka oo dhan (${res.summary.blocksCount} Block) waxaa lagu cabbiray Block Tusaale (${metrics ? `${metrics.lengthM}×${metrics.widthM}m` : fileName})${warnings.length ? ` · ${warnings[0]}` : ''}.`
        );
        return;
      }
    }

    // Store Sample Block ready for upcoming boundary
    const sampleRing = check.polygons[0].ringRaw;
    const nextL = metrics?.lengthM || subdivisionState.params.L || 90;
    const nextW = metrics?.widthM || subdivisionState.params.W || 48;
    const nextState: LandSubdivisionState = {
      ...subdivisionState,
      sampleCustom: true,
      sampleCandidates: [
        {
          label: `${fileName} (${nextL.toFixed(1)}×${nextW.toFixed(1)}m)`,
          ring: sampleRing,
        },
      ],
      selectedSampleIndex: 0,
      sampleFileName: fileName,
      prebuiltSubdivision: null,
      params: {
        ...subdivisionState.params,
        L: nextL,
        W: nextW,
      },
      auditHistory: [
        createAuditEntry(
          'geojson_import',
          `Block Tusaale (${fileName}, ${nextL.toFixed(1)}×${nextW.toFixed(1)}m) waa la soo geliyey.`
        ),
        ...(subdivisionState.auditHistory || []).slice(0, 49),
      ],
    };

    onApplyNashqadState(nextState);
    setActiveModal('none');
    onNotify(
      'Block Tusaale Waa La Soo Geliyey',
      `"${fileName}" (${nextL.toFixed(1)}×${nextW.toFixed(1)}m) waa la keydiyey — hadda soo geli ama samee Xuduudka Beerta.`
    );
  };

  // --- Shared Handler for Boundary & Sample Block File Pickers ---
  const handleSingleSlotUpload = async (
    files: File[],
    kind: 'boundary' | 'sample_block'
  ) => {
    if (files.length === 0) return;
    setSooGeliError(null);
    setImportNotes([]);
    setPendingReplaceConfirm(null);
    setIsReadingFiles(true);
    try {
      const normalized = await readAndNormalizeGisFiles(files);
      if (!normalized.ok) {
        setSooGeliError(normalized.errorSomali);
        return;
      }
      if (normalized.warnings.length > 0) {
        setImportNotes(normalized.warnings);
      }

      // Merge multiple layers if a zip had multiple files for this single slot
      const firstLayer = normalized.layers[0];
      const check = parseGeoJsonPolygonsStrict(firstLayer.fileText, firstLayer.fileName);
      if (!check.ok) {
        setSooGeliError(check.errorSomali);
        return;
      }

      const willOverwrite =
        kind === 'boundary' ? hasOfficialBoundary : hasOfficialSample;

      if (willOverwrite) {
        setPendingReplaceConfirm({
          kind,
          fileName: firstLayer.fileName,
          fileText: firstLayer.fileText,
          warnings: normalized.warnings,
        });
        return;
      }

      if (kind === 'boundary') {
        applyBoundaryUpload(firstLayer.fileName, firstLayer.fileText, normalized.warnings);
      } else {
        applySampleBlockUpload(firstLayer.fileName, firstLayer.fileText, normalized.warnings);
      }
    } catch (err) {
      setSooGeliError(
        err instanceof Error ? err.message : 'Faylka GIS lama akhrin karin.'
      );
    } finally {
      setIsReadingFiles(false);
    }
  };

  // --- Option 3: Complete Farm Map Multi-File Picker ---
  const handleSelectCompleteFarmFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    const files = fileList ? Array.from(fileList) : [];
    e.target.value = '';
    if (files.length === 0) return;

    setSooGeliError(null);
    setImportNotes([]);
    setPendingReplaceConfirm(null);
    setIsReadingFiles(true);

    try {
      const normalized = await readAndNormalizeGisFiles(files);
      if (!normalized.ok) {
        setSooGeliError(normalized.errorSomali);
        setInspectedFiles([]);
        return;
      }
      if (normalized.warnings.length > 0) {
        setImportNotes(normalized.warnings);
      }

      const inspection = inspectAndClassifyNashqadBeerFiles(
        normalized.layers.map((l) => ({ fileName: l.fileName, fileText: l.fileText }))
      );
      if (!inspection.ok) {
        setSooGeliError(inspection.errorSomali);
        setInspectedFiles([]);
        return;
      }

      // If workspace already has official map data OR any file is unrecognized -> prompt confirmation review
      if (hasExistingMapData || inspection.needsManualSelection) {
        setInspectedFiles(inspection.files);
        setPendingFullMapConfirm(true);
        return;
      }

      const built = buildNashqadBeerState(inspection.files, subdivisionState);
      if (!built.ok) {
        setSooGeliError(built.errorSomali);
        setInspectedFiles(inspection.files);
        setPendingFullMapConfirm(true);
        return;
      }

      onApplyNashqadState(built.nextState, built.summary);
      setActiveModal('none');
      setInspectedFiles([]);
      setPendingFullMapConfirm(false);
      onNotify(
        `Khariidad Dhamaystiran (${built.summary.recognizedFiles.length} Lakab)`,
        `${built.summary.blocksCount} Block · ${built.summary.fullPlotsCount} Plot buuxa · ${built.summary.halfPlotsCount} Half plot.`
      );
    } catch (err) {
      setSooGeliError(
        err instanceof Error ? err.message : 'Faylasha GIS waa la akhrin kari waayey.'
      );
    } finally {
      setIsReadingFiles(false);
    }
  };

  const handleChangeManualRole = (fileId: string, role: NashqadFileRole) => {
    setInspectedFiles((prev) =>
      prev.map((f) =>
        f.id === fileId
          ? {
              ...f,
              detectedRole: role,
              recognizedBy: 'manual',
            }
          : f
      )
    );
  };

  const handleConfirmCompleteFarmImport = () => {
    setSooGeliError(null);
    const hasUnassigned = inspectedFiles.some((f) => f.detectedRole === 'unknown');
    if (hasUnassigned) {
      setSooGeliError('Fadlan fayl kasta oo aan la aqoonsan u dooro noociisa liiska hoose.');
      return;
    }

    const built = buildNashqadBeerState(inspectedFiles, subdivisionState);
    if (!built.ok) {
      setSooGeliError(built.errorSomali);
      return;
    }

    onApplyNashqadState(built.nextState, built.summary);
    setActiveModal('none');
    setInspectedFiles([]);
    setPendingFullMapConfirm(false);
    const dupNote = built.summary.conflictSummarySomali
      ? ` · ${built.summary.conflictSummarySomali}`
      : '';
    onNotify(
      `Khariidad Dhamaystiran (${built.summary.recognizedFiles.length} Lakab)`,
      `${built.summary.blocksCount} Block · ${built.summary.fullPlotsCount} Plot · ${built.summary.halfPlotsCount} Half plot${dupNote}`
    );
  };

  return (
    <>
      {!hidden && isMenuOpen && (
        <div
          className="fixed inset-0 z-[1040] bg-black/35"
          onClick={() => setIsMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* SOLE IMPORT FLOATING ACTION BUTTON & UNIFIED 2-OPTION MENU */}
      {!hidden && (
        <div className="fixed bottom-[84px] lg:bottom-6 left-3.5 z-[1050] flex flex-col items-start">
          {isMenuOpen && (
            <div
              role="menu"
              aria-label="Xulashooyinka Import"
              className="mb-3 w-76 sm:w-80 rounded-2xl bg-[#0a1220] border border-[#223250] shadow-2xl p-2.5 space-y-2 text-[#e8eef7]"
            >
              <div className="px-2 pb-1.5 border-b border-[#223250] flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#22c55e]">
                  Import / Nashqadeyn
                </span>
                <button
                  type="button"
                  onClick={() => setIsMenuOpen(false)}
                  aria-label="Xidh"
                  className="p-1 rounded-lg hover:bg-[#111b2e] text-[#94A3B8] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* OPTION 1: Samee Nashqad */}
              <button
                type="button"
                role="menuitem"
                onClick={handleOpenSameeNashqad}
                className="w-full min-h-[60px] px-3.5 py-2.5 rounded-xl bg-[#111b2e] hover:bg-[#16243d] border border-[#223250] hover:border-[#22c55e]/70 flex items-center gap-3 text-left transition-colors cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl bg-[#22c55e]/15 border border-[#22c55e]/35 text-[#22c55e] flex items-center justify-center shrink-0">
                  <PenTool className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold text-[#e8eef7]">
                    Samee Nashqad
                  </span>
                  <span className="block text-[11px] text-[#a9b8d0] leading-snug mt-0.5">
                    Abuur Xuduudka Beerta ama Block Tusaale (Manual / GPS)
                  </span>
                </span>
              </button>

              {/* OPTION 2: Soo Geli Nashqad */}
              <button
                type="button"
                role="menuitem"
                onClick={handleOpenSooGeliNashqad}
                className="w-full min-h-[56px] px-3.5 py-2 rounded-xl bg-[#111b2e] hover:bg-[#16243d] border border-[#223250] hover:border-[#38bdf8]/70 flex items-center gap-3 text-left transition-colors cursor-pointer"
              >
                <span className="w-9 h-9 rounded-xl bg-[#38bdf8]/15 border border-[#38bdf8]/35 text-[#38bdf8] flex items-center justify-center shrink-0">
                  <Upload className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold text-[#e8eef7]">
                    Soo Geli Nashqad
                  </span>
                  <span className="block text-[10.5px] text-[#a9b8d0] leading-snug mt-0.5">
                    GeoJSON, KML, KMZ, Shapefile (.shp/.zip) &amp; Khariirad dhan
                  </span>
                </span>
              </button>

              {/* OPTION 3: Import Layer (Point / Line / Polygon) */}
              <button
                type="button"
                role="menuitem"
                data-testid="import-layer-menu-item"
                onClick={handleOpenImportLayerModal}
                className="w-full min-h-[56px] px-3.5 py-2 rounded-xl bg-[#111b2e] hover:bg-[#16243d] border border-[#223250] hover:border-[#A855F7]/70 flex items-center gap-3 text-left transition-colors cursor-pointer"
              >
                <span className="w-9 h-9 rounded-xl bg-[#A855F7]/15 border border-[#A855F7]/35 text-[#C084FC] flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold text-[#e8eef7]">
                    Import Layer
                  </span>
                  <span className="block text-[10.5px] text-[#a9b8d0] leading-snug mt-0.5">
                    Soo geli GIS Layer (Point, Line, Polygon)
                  </span>
                </span>
              </button>

              {/* OPTION 4: Manual Drawing (Point / Line / Polygon Drawing) */}
              <button
                type="button"
                role="menuitem"
                data-testid="manual-drawing-menu-item"
                onClick={handleOpenManualDrawingModal}
                className="w-full min-h-[56px] px-3.5 py-2 rounded-xl bg-[#111b2e] hover:bg-[#16243d] border border-[#223250] hover:border-[#F59E0B]/70 flex items-center gap-3 text-left transition-colors cursor-pointer"
              >
                <span className="w-9 h-9 rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-[#FBBF24] flex items-center justify-center shrink-0">
                  <PenTool className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold text-[#e8eef7]">
                    Manual Drawing
                  </span>
                  <span className="block text-[10.5px] text-[#a9b8d0] leading-snug mt-0.5">
                    Ku sawir khariidadda: Point, Line &amp; Polygon Drawing
                  </span>
                </span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsMenuOpen((prev) => !prev)}
            aria-expanded={isMenuOpen}
            aria-label={isMenuOpen ? 'Xidh liiska Import' : 'Fur Import'}
            className="w-14 h-14 rounded-full bg-[#22c55e] hover:bg-[#16a34a] text-[#060d18] shadow-2xl border-2 border-[#0a1220] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Plus
              className={`w-7 h-7 stroke-[2.75] transition-transform duration-200 ${
                isMenuOpen ? 'rotate-45' : 'rotate-0'
              }`}
            />
          </button>
        </div>
      )}

      {/* ========================================================================== */}
      {/* MODAL 1: "Samee Nashqad" — ONLY Xuduudka Beerta & Block Tusaale (Manual/GPS)*/}
      {/* ========================================================================== */}
      {activeModal === 'samee_nashqad' && (
        <div
          className="fixed inset-0 z-[1100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
          onClick={() => setActiveModal('none')}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#0B1220] border border-[#243449] shadow-2xl text-[#F8FAFC] overflow-hidden max-h-[calc(100dvh-1.5rem)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-[#0F1B2D] border-b border-[#243449] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#22C55E]/15 border border-[#22C55E]/35 text-[#22C55E] flex items-center justify-center shrink-0">
                  <PenTool className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold text-[#F8FAFC] truncate">
                    Samee Nashqad
                  </h2>
                  <p className="text-[11px] text-[#94A3B8] truncate">
                    Dooro Xuduudka Beerta ama Block Tusaale — Manual ama GPS
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                aria-label="Xidh"
                className="h-8 w-8 rounded-xl hover:bg-[#0B1220] text-[#94A3B8] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5 text-xs">
              {/* Target 1: Xuduudka Beerta */}
              <div className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-[#F8FAFC]">
                    <Square className="w-4 h-4 text-[#E31A1C]" />
                    <span>Xuduudka Beerta</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                      hasOfficialBoundary
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {hasOfficialBoundary ? 'Wuu jiraa' : 'Weli lama samayn'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectOfficialCreate('boundary', 'manual')}
                    className="min-h-[46px] rounded-xl bg-[#07101E] hover:bg-[#16263D] border border-[#243449] hover:border-[#22C55E] px-3 py-2 font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <PenTool className="w-4 h-4 text-[#22C55E]" />
                    <span>Manual Drawing</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectOfficialCreate('boundary', 'gps')}
                    className="min-h-[46px] rounded-xl bg-[#07101E] hover:bg-[#16263D] border border-[#243449] hover:border-sky-400 px-3 py-2 font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Navigation className="w-4 h-4 text-sky-400" />
                    <span>GPS Survey</span>
                  </button>
                </div>
              </div>

              {/* Target 2: Block Tusaale */}
              <div className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-[#F8FAFC]">
                    <Layers className="w-4 h-4 text-[#38BDF8]" />
                    <span>Block Tusaale</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                      hasOfficialSample
                        ? 'bg-sky-500/15 text-sky-300 border border-sky-500/35'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {hasOfficialSample ? 'Wuu jiraa' : 'Weli lama samayn'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectOfficialCreate('sample_block', 'manual')}
                    className="min-h-[46px] rounded-xl bg-[#07101E] hover:bg-[#16263D] border border-[#243449] hover:border-[#22C55E] px-3 py-2 font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <PenTool className="w-4 h-4 text-[#22C55E]" />
                    <span>Manual Drawing</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectOfficialCreate('sample_block', 'gps')}
                    className="min-h-[46px] rounded-xl bg-[#07101E] hover:bg-[#16263D] border border-[#243449] hover:border-sky-400 px-3 py-2 font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Navigation className="w-4 h-4 text-sky-400" />
                    <span>GPS Survey</span>
                  </button>
                </div>
              </div>

              {/* Overwrite Confirmation Prompt */}
              {pendingCreateConfirm && (
                <div className="rounded-xl bg-amber-950/50 border border-amber-500/50 p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2 text-amber-200 font-bold leading-snug">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      {pendingCreateConfirm.target === 'boundary'
                        ? 'Xuduudka Beerta ee rasmiga ahi hadda wuu jiraa. Ma hubtaa inaad ku beddesho mid cusub?'
                        : 'Block Tusaale-ga rasmiga ahi hadda wuu jiraa. Ma hubtaa inaad ku beddesho mid cusub?'}
                    </span>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingCreateConfirm(null)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#07101E] border border-[#243449] text-xs font-bold text-[#CBD5E1] cursor-pointer"
                    >
                      Jooji
                    </button>
                    <button
                      type="button"
                      onClick={confirmAndLaunchCreate}
                      className="min-h-[36px] px-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#05130B] text-xs font-extrabold cursor-pointer"
                    >
                      Haa, Beddel oo Bilow
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="px-4 py-3 border-t border-[#243449] flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F1B2D] border border-[#243449] hover:border-[#94A3B8] font-bold text-[#F8FAFC] cursor-pointer"
              >
                Xidh
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================== */}
      {/* MODAL 2: "Soo Geli Nashqad" — EXACTLY 3 UPLOAD OPTIONS                     */}
      {/* ========================================================================== */}
      {activeModal === 'soo_geli_nashqad' && (
        <div
          className="fixed inset-0 z-[1100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
          onClick={() => setActiveModal('none')}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#0B1220] border border-[#243449] shadow-2xl text-[#F8FAFC] overflow-hidden max-h-[calc(100dvh-1.5rem)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-[#0F1B2D] border-b border-[#243449] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#38BDF8]/15 border border-[#38BDF8]/35 text-[#38BDF8] flex items-center justify-center shrink-0">
                  <Upload className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold text-[#F8FAFC] truncate">
                    Soo Geli Nashqad
                  </h2>
                  <p className="text-[11px] text-[#94A3B8] truncate">
                    GeoJSON · JSON GeoJSON · KML · KMZ · Shapefile (.shp/.dbf/.prj/.zip)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                aria-label="Xidh"
                className="h-8 w-8 rounded-xl hover:bg-[#0B1220] text-[#94A3B8] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-xs">
              {/* Hidden file pickers for the 3 options */}
              <input
                ref={boundaryUploadRef}
                type="file"
                multiple
                accept={ANDROID_SAFE_GIS_ACCEPT}
                className="hidden"
                onClick={(e) => {
                  e.currentTarget.value = '';
                }}
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = '';
                  void handleSingleSlotUpload(files, 'boundary');
                }}
              />
              <input
                ref={sampleUploadRef}
                type="file"
                multiple
                accept={ANDROID_SAFE_GIS_ACCEPT}
                className="hidden"
                onClick={(e) => {
                  e.currentTarget.value = '';
                }}
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = '';
                  void handleSingleSlotUpload(files, 'sample_block');
                }}
              />
              <input
                ref={fullMapUploadRef}
                type="file"
                multiple
                accept={ANDROID_SAFE_GIS_ACCEPT}
                className="hidden"
                onClick={(e) => {
                  e.currentTarget.value = '';
                }}
                onChange={handleSelectCompleteFarmFiles}
              />

              {/* OPTION 1: Soo Geli Xuduudka */}
              <button
                type="button"
                disabled={isReadingFiles}
                onClick={() => boundaryUploadRef.current?.click()}
                className="w-full min-h-[58px] rounded-xl bg-[#0F1B2D] hover:bg-[#16263D] border border-[#243449] hover:border-[#E31A1C]/70 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-lg bg-[#E31A1C]/15 border border-[#E31A1C]/35 text-[#F87171] flex items-center justify-center shrink-0">
                    <MapPin className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-extrabold text-[#F8FAFC]">
                      Soo Geli Xuduudka
                    </div>
                    <div className="text-[11px] text-[#94A3B8] truncate">
                      Xuduudka Beerta oo keliya (GeoJSON, KML, KMZ, Shapefile)
                    </div>
                  </div>
                </div>
                {hasOfficialBoundary && (
                  <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                )}
              </button>

              {/* OPTION 2: Soo Geli Block Tusaale */}
              <button
                type="button"
                disabled={isReadingFiles}
                onClick={() => sampleUploadRef.current?.click()}
                className="w-full min-h-[58px] rounded-xl bg-[#0F1B2D] hover:bg-[#16263D] border border-[#243449] hover:border-[#38BDF8]/70 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-lg bg-[#38BDF8]/15 border border-[#38BDF8]/35 text-[#38BDF8] flex items-center justify-center shrink-0">
                    <FilePlus2 className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-extrabold text-[#F8FAFC]">
                      Soo Geli Block Tusaale
                    </div>
                    <div className="text-[11px] text-[#94A3B8] truncate">
                      Block-ga tusaalaha oo keliya (GeoJSON, KML, KMZ, Shapefile)
                    </div>
                  </div>
                </div>
                {hasOfficialSample && (
                  <CheckCircle2 className="w-4 h-4 text-[#38BDF8] shrink-0" />
                )}
              </button>

              {/* OPTION 3: Soo Geli Khariirad Dhamaystiran */}
              <button
                type="button"
                disabled={isReadingFiles}
                onClick={() => fullMapUploadRef.current?.click()}
                className="w-full min-h-[62px] rounded-xl bg-[#0F1B2D] hover:bg-[#16263D] border-2 border-dashed border-[#22C55E]/65 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/35 text-[#22C55E] flex items-center justify-center shrink-0">
                    <FolderOpen className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-extrabold text-[#F8FAFC]">
                      {isReadingFiles
                        ? 'Waa la akhrinayaa faylasha...'
                        : 'Soo Geli Khariirad Dhamaystiran'}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] truncate">
                      Hal mar wada dooro Xuduud + Blocks + Plots + Waddooyin + Dooxyo
                    </div>
                  </div>
                </div>
                <span className="px-2 py-1 rounded-lg bg-[#22C55E]/15 text-[#22C55E] font-extrabold shrink-0">
                  Dooro
                </span>
              </button>

              {/* Single-file Overwrite Confirmation Prompt */}
              {pendingReplaceConfirm && (
                <div className="rounded-xl bg-amber-950/50 border border-amber-500/50 p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2 text-amber-200 font-bold leading-snug">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      {pendingReplaceConfirm.kind === 'boundary'
                        ? `Xuduud hore ayaa jira. Ma beddelaa faylka "${pendingReplaceConfirm.fileName}"?`
                        : `Block Tusaale hore ayaa jira. Ma beddelaa faylka "${pendingReplaceConfirm.fileName}"?`}
                    </span>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingReplaceConfirm(null)}
                      className="min-h-[34px] px-3 rounded-lg bg-[#07101E] border border-[#243449] font-bold text-[#CBD5E1] cursor-pointer"
                    >
                      Jooji
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const p = pendingReplaceConfirm;
                        setPendingReplaceConfirm(null);
                        if (p.kind === 'boundary') {
                          applyBoundaryUpload(p.fileName, p.fileText, p.warnings);
                        } else {
                          applySampleBlockUpload(p.fileName, p.fileText, p.warnings);
                        }
                      }}
                      className="min-h-[34px] px-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#05130B] font-extrabold cursor-pointer"
                    >
                      Haa, Beddel Xogta
                    </button>
                  </div>
                </div>
              )}

              {/* Full Map Inspection & Confirmation Card */}
              {pendingFullMapConfirm && inspectedFiles.length > 0 && (
                <div className="rounded-xl bg-[#0F1B2D] border border-[#243449] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-[#F8FAFC]">
                      Hubinta Khariidadda ({inspectedFiles.length} lakab)
                    </span>
                    <span className="text-[11px] text-[#94A3B8] tabular-nums">
                      {inspectedFiles.filter((f) => f.detectedRole !== 'unknown').length}/
                      {inspectedFiles.length} la aqoonsaday
                    </span>
                  </div>

                  {hasExistingMapData && (
                    <div className="rounded-lg bg-amber-950/45 border border-amber-500/40 px-2.5 py-2 text-[11px] text-amber-200 font-semibold flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        Mashruucan hore ayuu xog u leeyahay. Lakabyada cusub waxaa lagu biirinayaa mashruuca hadda furan iyadoon xogtii hore la tirtirin.
                      </span>
                    </div>
                  )}

                  <div className="max-h-52 overflow-y-auto pr-1 space-y-2">
                    {inspectedFiles.map((f) => (
                      <div
                        key={f.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-[#0B1220] border border-[#243449] p-2.5"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#F8FAFC] truncate">{f.fileName}</div>
                          <div className="text-[11px] text-[#94A3B8] tabular-nums">
                            {f.featureCount} feature
                          </div>
                        </div>

                        <select
                          value={f.detectedRole}
                          onChange={(e) =>
                            handleChangeManualRole(f.id, e.target.value as NashqadFileRole)
                          }
                          aria-label={`Nooca faylka ${f.fileName}`}
                          className="min-h-[36px] rounded-lg bg-[#0F1B2D] border border-[#243449] focus:border-[#22C55E] px-2.5 py-1 text-xs font-bold text-[#F8FAFC] focus:outline-none cursor-pointer shrink-0"
                        >
                          <option value="unknown">-- Dooro nooca --</option>
                          <option value="boundary">Xuduudka beerta</option>
                          <option value="blocks">Blocks</option>
                          <option value="plots">Plots / Half Plots</option>
                          <option value="wadis">Dooxyada / Togagga</option>
                          <option value="roads">Waddooyinka / Jidadka</option>
                          <option value="special_area">Aag gaar ah (Danguud / Masjid)</option>
                          <option value="extra_layer">Lakab dheeraad ah</option>
                          <option value="ignore">Iska dhaaf faylkan</option>
                        </select>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setInspectedFiles([]);
                        setPendingFullMapConfirm(false);
                      }}
                      className="min-h-[38px] px-3 rounded-xl bg-[#07101E] border border-[#243449] font-bold text-[#CBD5E1] cursor-pointer"
                    >
                      Jooji
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmCompleteFarmImport}
                      className="min-h-[38px] px-4 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#030712] font-extrabold cursor-pointer"
                    >
                      Xaqiiji &amp; Soo Geli Khariiradda
                    </button>
                  </div>
                </div>
              )}

              {/* CRS / Projection / Shapefile Notes */}
              {importNotes.length > 0 && (
                <div className="rounded-xl bg-sky-950/45 border border-sky-500/40 px-3 py-2 space-y-1 text-[11px] text-sky-200">
                  {importNotes.map((w, i) => (
                    <div key={i}>{w}</div>
                  ))}
                </div>
              )}

              {sooGeliError && (
                <div className="rounded-xl bg-rose-950/50 border border-rose-500/45 px-3.5 py-2.5 text-xs font-medium text-rose-200">
                  {sooGeliError}
                </div>
              )}
            </div>

            <div className="px-4 py-3 border-t border-[#243449] flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F1B2D] border border-[#243449] hover:border-[#94A3B8] font-bold text-[#F8FAFC] cursor-pointer"
              >
                Xidh
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================== */}
      {/* MODAL 3: "Import Layer" — Point, Line & Polygon GIS Layer Upload           */}
      {/* ========================================================================== */}
      {activeModal === 'import_layer' && (
        <div
          className="fixed inset-0 z-[1100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
          onClick={() => setActiveModal('none')}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#0B1220] border border-[#243449] shadow-2xl text-[#F8FAFC] overflow-hidden max-h-[calc(100dvh-1.5rem)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-[#0F1B2D] border-b border-[#243449] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#A855F7]/15 border border-[#A855F7]/35 text-[#C084FC] flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold text-[#F8FAFC] truncate">
                    Import Layer (GIS)
                  </h2>
                  <p className="text-[11px] text-[#94A3B8] truncate">
                    Point · Line · Polygon (GeoJSON, KML, KMZ, Shapefile)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                aria-label="Xidh"
                className="h-8 w-8 rounded-xl hover:bg-[#0B1220] text-[#94A3B8] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-xs">
              <input
                ref={singleGisLayerUploadRef}
                type="file"
                multiple
                accept={ANDROID_SAFE_GIS_ACCEPT}
                className="hidden"
                onClick={(e) => {
                  e.currentTarget.value = '';
                }}
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = '';
                  void handleUploadGisLayerFiles(files);
                }}
              />

              <div>
                <label className="block font-bold text-[#94A3B8] mb-1.5">
                  Nooca Geometry-ga (Layer Type)
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'point', label: 'Point' },
                      { id: 'line', label: 'Line' },
                      { id: 'polygon', label: 'Polygon' },
                    ] as const
                  ).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setImportLayerGeom(g.id)}
                      className={`min-h-[38px] rounded-xl font-extrabold border transition-colors cursor-pointer ${
                        importLayerGeom === g.id
                          ? 'bg-[#A855F7]/20 border-[#A855F7] text-[#E9D5FF]'
                          : 'bg-[#0F1B2D] border-[#243449] text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
                <div>
                  <label className="block font-bold text-[#94A3B8] mb-1">
                    Magaca Lakabka (Ikhtiyaari)
                  </label>
                  <input
                    type="text"
                    value={importLayerName}
                    onChange={(e) => setImportLayerName(e.target.value)}
                    placeholder="Tusaale: Ceelasha, Xadka Cusub..."
                    className="w-full min-h-[38px] rounded-xl bg-[#0F1B2D] border border-[#243449] px-3 text-xs text-white focus:border-[#A855F7] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#94A3B8] mb-1">Midab</label>
                  <input
                    type="color"
                    value={importLayerColor}
                    onChange={(e) => setImportLayerColor(e.target.value)}
                    className="h-[38px] w-12 rounded-xl bg-[#0F1B2D] border border-[#243449] p-1 cursor-pointer"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={isReadingFiles}
                onClick={() => singleGisLayerUploadRef.current?.click()}
                className="w-full min-h-[64px] rounded-xl bg-[#0F1B2D] hover:bg-[#16263D] border-2 border-dashed border-[#A855F7]/65 px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#A855F7]/15 border border-[#A855F7]/35 text-[#C084FC] flex items-center justify-center shrink-0">
                    <Upload className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-extrabold text-[#F8FAFC]">
                      {isReadingFiles
                        ? 'Waa la akhrinayaa faylka...'
                        : 'Dooro Faylka GIS Layer-ka'}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] truncate">
                      Waxaa toos loogu darayaa mashruuca hadda furan
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-[#A855F7]/20 text-[#E9D5FF] font-extrabold shrink-0">
                  Upload
                </span>
              </button>

              {importLayerNotes.length > 0 && (
                <div className="rounded-xl bg-sky-950/45 border border-sky-500/40 px-3 py-2 space-y-1 text-[11px] text-sky-200">
                  {importLayerNotes.map((w, i) => (
                    <div key={i}>{w}</div>
                  ))}
                </div>
              )}

              {importLayerError && (
                <div className="rounded-xl bg-rose-950/50 border border-rose-500/45 px-3.5 py-2.5 text-xs font-medium text-rose-200">
                  {importLayerError}
                </div>
              )}
            </div>

            <div className="px-4 py-3 border-t border-[#243449] flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F1B2D] border border-[#243449] hover:border-[#94A3B8] font-bold text-[#F8FAFC] cursor-pointer"
              >
                Xidh
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================== */}
      {/* MODAL 4: "Manual Drawing" — Point, Line & Polygon Drawing on Map           */}
      {/* ========================================================================== */}
      {activeModal === 'manual_drawing' && (
        <div
          className="fixed inset-0 z-[1100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
          onClick={() => setActiveModal('none')}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#0B1220] border border-[#243449] shadow-2xl text-[#F8FAFC] overflow-hidden max-h-[calc(100dvh-1.5rem)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-[#0F1B2D] border-b border-[#243449] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-[#FBBF24] flex items-center justify-center shrink-0">
                  <PenTool className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold text-[#F8FAFC] truncate">
                    Manual Drawing
                  </h2>
                  <p className="text-[11px] text-[#94A3B8] truncate">
                    Ku sawir khariidadda: Point, Line ama Polygon Drawing
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                aria-label="Xidh"
                className="h-8 w-8 rounded-xl hover:bg-[#0B1220] text-[#94A3B8] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-xs">
              <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
                <div>
                  <label className="block font-bold text-[#94A3B8] mb-1">
                    Magaca Lakabka Cusub (Ikhtiyaari)
                  </label>
                  <input
                    type="text"
                    value={manualLayerName}
                    onChange={(e) => setManualLayerName(e.target.value)}
                    placeholder="Tusaale: Ceel Cusub, Jid Gaar ah, Aag..."
                    className="w-full min-h-[38px] rounded-xl bg-[#0F1B2D] border border-[#243449] px-3 text-xs text-white focus:border-[#F59E0B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#94A3B8] mb-1">Midab</label>
                  <input
                    type="color"
                    value={manualLayerColor}
                    onChange={(e) => setManualLayerColor(e.target.value)}
                    className="h-[38px] w-12 rounded-xl bg-[#0F1B2D] border border-[#243449] p-1 cursor-pointer"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  data-testid="manual-draw-point-btn"
                  onClick={() => handleSelectManualLayerDraw('point')}
                  className="w-full min-h-[56px] rounded-xl bg-[#0F1B2D] hover:bg-[#16263D] border border-[#243449] hover:border-[#F59E0B] px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer"
                >
                  <span className="w-9 h-9 rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-[#FBBF24] flex items-center justify-center shrink-0">
                    <MapPin className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="font-extrabold text-[#F8FAFC]">Point Drawing</div>
                    <div className="text-[11px] text-[#94A3B8]">
                      Ku calaamadee hal dhibic ama dhibco khariidadda dushiisa
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="manual-draw-line-btn"
                  onClick={() => handleSelectManualLayerDraw('line')}
                  className="w-full min-h-[56px] rounded-xl bg-[#0F1B2D] hover:bg-[#16263D] border border-[#243449] hover:border-[#38BDF8] px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer"
                >
                  <span className="w-9 h-9 rounded-lg bg-[#38BDF8]/15 border border-[#38BDF8]/35 text-[#38BDF8] flex items-center justify-center shrink-0">
                    <Navigation className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="font-extrabold text-[#F8FAFC]">Line Drawing</div>
                    <div className="text-[11px] text-[#94A3B8]">
                      Ku sawir xariiq waddo, kanaal ama xuduud toos ah
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="manual-draw-polygon-btn"
                  onClick={() => handleSelectManualLayerDraw('polygon')}
                  className="w-full min-h-[56px] rounded-xl bg-[#0F1B2D] hover:bg-[#16263D] border border-[#243449] hover:border-[#22C55E] px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer"
                >
                  <span className="w-9 h-9 rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/35 text-[#22C55E] flex items-center justify-center shrink-0">
                    <Square className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="font-extrabold text-[#F8FAFC]">Polygon Drawing</div>
                    <div className="text-[11px] text-[#94A3B8]">
                      Ku sawir aag xidhan (Polygon) iyadoo bedkiisa la xisaabinayo
                    </div>
                  </div>
                </button>
              </div>
            </div>

            <div className="px-4 py-3 border-t border-[#243449] flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F1B2D] border border-[#243449] hover:border-[#94A3B8] font-bold text-[#F8FAFC] cursor-pointer"
              >
                Xidh
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
