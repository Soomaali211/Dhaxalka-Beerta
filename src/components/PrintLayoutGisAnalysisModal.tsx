import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Compass,
  Download,
  FilePlus,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers,
  Mountain,
  Palette,
  PieChart,
  Route,
  Ruler,
  Scan,
  Shapes,
  ShieldCheck,
  Sparkles,
  Table2,
  X,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import { AssetQualityTier, SavedInheritanceCase } from '../types/inheritance';
import { LandSubdivisionState, SubdivisionComputationResult } from '../types/landSubdivision';
import { LayoutElement, PrintLayoutDocument } from '../types/printLayout';
import { buildDemSamplerForSubdivision, DemSampler } from '../utils/demAndRoadTierEngine';
import {
  buildGisAnalysisCsvReport,
  buildGisAnalysisPlainTextReport,
  GIS_ANALYSIS_CATEGORIES,
  GisAnalysisCategoryId,
  GisAnalysisParameters,
  GisAnalysisRunResult,
  runGisAnalysisTool,
} from '../utils/gisAnalysisEngine';
import {
  createImageElement,
  createTableElement,
  createTextElement,
  getPageDimensionsMm,
} from '../utils/printLayoutStorage';

interface PrintLayoutGisAnalysisModalProps {
  isOpen: boolean;
  doc: PrintLayoutDocument;
  activePageId: string;
  savedCase: SavedInheritanceCase | null;
  subdivisionState: LandSubdivisionState;
  subdivisionResult: SubdivisionComputationResult | null;
  onClose: () => void;
  onInsertElement: (el: LayoutElement) => void;
  onInsertReportElements: (elements: LayoutElement[], addNewPageFirst: boolean) => void;
  onNotify: (title: string, message: string) => void;
}

const CATEGORY_ICONS: Record<GisAnalysisCategoryId, React.ReactNode> = {
  distance: <Ruler className="w-3.5 h-3.5" />,
  buffer: <Compass className="w-3.5 h-3.5" />,
  overlay: <Layers className="w-3.5 h-3.5" />,
  area: <Scan className="w-3.5 h-3.5" />,
  coverage: <PieChart className="w-3.5 h-3.5" />,
  count_statistics: <Activity className="w-3.5 h-3.5" />,
  geometry: <Shapes className="w-3.5 h-3.5" />,
  selection: <Filter className="w-3.5 h-3.5" />,
  validation: <ShieldCheck className="w-3.5 h-3.5" />,
  network_analysis: <Route className="w-3.5 h-3.5" />,
  raster_terrain: <Mountain className="w-3.5 h-3.5" />,
  charts: <BarChart3 className="w-3.5 h-3.5" />,
  thematic_maps: <Palette className="w-3.5 h-3.5" />,
  report_generator: <FileText className="w-3.5 h-3.5" />,
};

function triggerTextDownload(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 3500);
}

export const PrintLayoutGisAnalysisModal: React.FC<PrintLayoutGisAnalysisModalProps> = ({
  isOpen,
  doc,
  activePageId,
  savedCase,
  subdivisionState,
  subdivisionResult,
  onClose,
  onInsertElement,
  onInsertReportElements,
  onNotify,
}) => {
  const [activeCategory, setActiveCategory] = useState<GisAnalysisCategoryId>('distance');
  const [params, setParams] = useState<GisAnalysisParameters>({
    bufferTarget: 'wadis',
    bufferRadiusM: 90,
    overlayOp: 'intersect',
    overlayLayerB: 'special_areas',
    simplifyToleranceM: 0.5,
    selectionBlockId: 'all',
    selectionTier: 'all',
    selectionKind: 'all',
    chartKind: 'tier_bar',
    thematicField: 'tier',
    thematicMethod: 'categorical',
  });
  const [demSampler, setDemSampler] = useState<DemSampler | null>(null);
  const [isLoadingDem, setIsLoadingDem] = useState(false);

  const blockOptions = useMemo(() => {
    const raw = (subdivisionResult?.blocks || [])
      .filter((b) => b.id !== '__IMPORTED_PLOTS__')
      .map((b) => b.id);
    return raw;
  }, [subdivisionResult]);

  useEffect(() => {
    if (blockOptions.length >= 2 && !params.distanceFromId) {
      setParams((prev) => ({
        ...prev,
        distanceFromId: prev.distanceFromId || blockOptions[0],
        distanceToId: prev.distanceToId || blockOptions[blockOptions.length - 1],
        networkOriginBlockId: prev.networkOriginBlockId || blockOptions[0],
        networkDestBlockId: prev.networkDestBlockId || blockOptions[blockOptions.length - 1],
      }));
    }
  }, [blockOptions, params.distanceFromId]);

  const analysisResult: GisAnalysisRunResult = useMemo(() => {
    return runGisAnalysisTool(
      activeCategory,
      {
        savedCase,
        state: subdivisionState,
        result: subdivisionResult,
      },
      {
        ...params,
        demSampler,
      }
    );
  }, [activeCategory, savedCase, subdivisionState, subdivisionResult, params, demSampler]);

  if (!isOpen) return null;

  const dims = getPageDimensionsMm(doc.pageConfig);

  const handleFetchOnlineDem = async () => {
    if (!subdivisionResult) {
      onNotify('Xog Ma Jirto', 'Fadlan marka hore fur ama soo geli xuduudka beerta.');
      return;
    }
    setIsLoadingDem(true);
    try {
      const sampler = await buildDemSamplerForSubdivision(subdivisionResult);
      setDemSampler(sampler);
      onNotify('DEM Waa Diyaar', `Isha joogga: ${sampler.sourceLabel}`);
    } catch {
      onNotify('DEM Offline', 'Lama heli karin xogta joogga online; waxaa la adeegsanayaa xogta gudaha.');
    } finally {
      setIsLoadingDem(false);
    }
  };

  const handleInsertTableOntoPage = () => {
    const tbl = createTableElement({
      pageId: activePageId,
      existingElements: doc.elements,
      subdivisionResult: null,
    });
    const maxW = Math.max(85, Math.min(145, dims.widthMm - 24));
    const rows = analysisResult.table.rows.slice(0, 12);
    const estH = Math.min(dims.heightMm - 32, Math.max(26, 16 + rows.length * 5.6));
    onInsertElement({
      ...tbl,
      name: analysisResult.table.title,
      title: analysisResult.table.title,
      sourceMode: 'manual',
      headers: analysisResult.table.headers,
      rows,
      xMm: 14,
      yMm: Math.max(16, dims.heightMm - estH - 16),
      widthMm: maxW,
      heightMm: estH,
    });
    onNotify('Jadwal Lagu Daray', `"${analysisResult.table.title}" waxaa lagu daray bogga hadda.`);
    onClose();
  };

  const handleInsertChartOntoPage = () => {
    if (!analysisResult.chartSvgDataUrl) return;
    const imgW = Math.min(125, dims.widthMm - 28);
    const imgH = Math.round((imgW * 230) / 420);
    const imgEl = createImageElement({
      pageId: activePageId,
      existingElements: doc.elements,
      srcDataUrl: analysisResult.chartSvgDataUrl,
      alt: analysisResult.title,
    });
    onInsertElement({
      ...imgEl,
      name: analysisResult.title,
      xMm: 16,
      yMm: Math.max(24, dims.heightMm - imgH - 22),
      widthMm: imgW,
      heightMm: imgH,
      borderColor: '#CBD5E1',
      borderWidthMm: 0.3,
      backgroundColor: '#FFFFFF',
    });
    onNotify('Jaantus Lagu Daray', `"${analysisResult.title}" si nadiif ah ayaa loo geliyey bogga.`);
    onClose();
  };

  const handleInsertFullReport = (addNewPage: boolean) => {
    const targetPage = activePageId;
    const contentW = Math.max(100, dims.widthMm - 28);

    const titleEl = createTextElement({
      pageId: targetPage,
      existingElements: doc.elements,
      text: `${analysisResult.title} — ${savedCase?.caseName || 'Mashruuca Beerta'}`,
    });
    const styledTitle = {
      ...titleEl,
      name: 'Cinwaanka Warbixinta GIS',
      xMm: 14,
      yMm: 14,
      widthMm: contentW,
      heightMm: 11,
      fontSizePt: 13,
      fontWeight: 'extrabold' as const,
      textColor: '#0F172A',
    };

    const summaryLines = [
      analysisResult.summaryText,
      '',
      ...analysisResult.metrics.map((m) => `• ${m.label}: ${m.value}${m.hint ? ` (${m.hint})` : ''}`),
      ...(analysisResult.reportSections || []).flatMap((sec) => [
        '',
        sec.heading,
        ...sec.bullets.map((b) => `  - ${b}`),
      ]),
    ].join('\n');

    const summaryEl = createTextElement({
      pageId: targetPage,
      existingElements: [...doc.elements, styledTitle],
      text: summaryLines,
    });
    const summaryH = analysisResult.reportSections ? 78 : 38;
    const styledSummary = {
      ...summaryEl,
      name: 'Nuxurka Falanqaynta GIS',
      xMm: 14,
      yMm: 27,
      widthMm: contentW,
      heightMm: summaryH,
      fontSizePt: 8.5,
      fontWeight: 'normal' as const,
      backgroundColor: '#F8FAFC',
      borderColor: '#CBD5E1',
      borderWidthMm: 0.25,
      textColor: '#1E293B',
    };

    const rows = analysisResult.table.rows.slice(0, 12);
    const tblBase = createTableElement({
      pageId: targetPage,
      existingElements: [...doc.elements, styledTitle, styledSummary],
      subdivisionResult: null,
    });
    const tblY = 27 + summaryH + 6;
    const availH = Math.max(30, dims.heightMm - tblY - 16);
    const tblEl = {
      ...tblBase,
      name: analysisResult.table.title,
      title: analysisResult.table.title,
      sourceMode: 'manual' as const,
      headers: analysisResult.table.headers,
      rows,
      xMm: 14,
      yMm: tblY,
      widthMm: contentW,
      heightMm: Math.min(availH, Math.max(32, 16 + rows.length * 6.2)),
    };

    const items: LayoutElement[] = [styledTitle, styledSummary, tblEl];

    if (analysisResult.chartSvgDataUrl) {
      const chartY = tblY + tblEl.heightMm + 5;
      if (chartY + 38 <= dims.heightMm - 10) {
        const chartEl = createImageElement({
          pageId: targetPage,
          existingElements: [...doc.elements, ...items],
          srcDataUrl: analysisResult.chartSvgDataUrl,
          alt: analysisResult.title,
        });
        items.push({
          ...chartEl,
          xMm: 14,
          yMm: chartY,
          widthMm: Math.min(contentW, 120),
          heightMm: Math.min(62, dims.heightMm - chartY - 12),
          borderColor: '#CBD5E1',
          borderWidthMm: 0.25,
          backgroundColor: '#FFFFFF',
        });
      }
    }

    onInsertReportElements(items, addNewPage);
    onNotify(
      'Warbixinta GIS waa la Geliyey',
      addNewPage
        ? `Bog cusub oo warbixin GIS ah (${items.length} qaybood) ayaa lagu daray Layout-ka.`
        : `Warbixinta GIS (${items.length} qaybood) waxaa lagu daray bogga hadda.`
    );
    onClose();
  };

  const safeSlug = (savedCase?.caseName || 'GIS_Analysis').replace(/[^a-zA-Z0-9_-]+/g, '_');

  return (
    <div
      data-testid="gis-analysis-modal"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl h-[90dvh] sm:h-[84dvh] bg-[#0a1220] border border-[#223250] rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden text-[#e8eef7] shadow-2xl"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#223250] flex items-center justify-between gap-2 shrink-0 bg-[#0d1729]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#38bdf8] shrink-0" />
              <h2 className="text-sm font-black truncate">
                GIS Analysis Studio · 14 Qalab oo Falanqayn ah
              </h2>
            </div>
            <p className="text-[11px] text-[#a9b8d0] truncate">
              {savedCase?.caseName || 'Mashruuca Firfircoon'} · Xogta dhabta ah ee GIS Engine-ka
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Xir GIS Analysis"
            className="p-2 rounded-xl bg-[#111b2e] hover:bg-[#1a2742] text-[#a9b8d0] hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Main Body: Category List + Interactive Analysis Workspace */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Categories Rail (Horizontal scroll on mobile, Left Sidebar on desktop) */}
          <div
            data-testid="gis-analysis-category-list"
            className="md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-[#223250] bg-[#080f1c] p-2 flex md:flex-col gap-1.5 overflow-x-auto md:overflow-y-auto no-scrollbar"
          >
            {GIS_ANALYSIS_CATEGORIES.map((cat) => {
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  data-testid={`gis-cat-${cat.id}`}
                  onClick={() => setActiveCategory(cat.id)}
                  className={`shrink-0 md:w-full text-left px-2.5 py-2 rounded-xl border transition-colors flex items-center gap-2 cursor-pointer ${
                    active
                      ? 'bg-[#38bdf8]/15 border-[#38bdf8] text-[#e8eef7]'
                      : 'bg-[#111b2e]/70 border-[#223250]/80 text-[#a9b8d0] hover:bg-[#16233b] hover:text-white'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                      active ? 'bg-[#38bdf8] text-[#060d18]' : 'bg-[#17243c] text-[#38bdf8]'
                    }`}
                  >
                    {CATEGORY_ICONS[cat.id]}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11px] font-extrabold whitespace-nowrap md:whitespace-normal truncate">
                      {cat.title}
                    </div>
                    <div className="hidden md:block text-[10px] text-[#8fa3c2] truncate">
                      {cat.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Workspace */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-4 space-y-3.5">
            {/* Context-specific Controls */}
            {activeCategory === 'distance' && blockOptions.length >= 2 && (
              <div className="grid grid-cols-2 gap-2 p-2.5 rounded-2xl bg-[#111b2e] border border-[#223250]">
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">
                    Block-ka 1aad (Ka Bilow)
                  </label>
                  <select
                    value={params.distanceFromId || ''}
                    onChange={(e) => setParams((p) => ({ ...p, distanceFromId: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#0a1220] border border-[#223250] text-xs font-bold text-white"
                  >
                    {blockOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">
                    Block-ka 2aad (Ku Xidho)
                  </label>
                  <select
                    value={params.distanceToId || ''}
                    onChange={(e) => setParams((p) => ({ ...p, distanceToId: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#0a1220] border border-[#223250] text-xs font-bold text-white"
                  >
                    {blockOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {activeCategory === 'buffer' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-2.5 rounded-2xl bg-[#111b2e] border border-[#223250]">
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">
                    Bartilmaameedka Buffer-ka
                  </label>
                  <select
                    value={params.bufferTarget || 'wadis'}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        bufferTarget: e.target.value as GisAnalysisParameters['bufferTarget'],
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#0a1220] border border-[#223250] text-xs font-bold text-white"
                  >
                    <option value="wadis">Dooxyada (Wadis)</option>
                    <option value="boundary">Xuduudka Beerta (Setback)</option>
                    <option value="roads">Waddooyinka (Roads)</option>
                    <option value="extra_layers">Lakabyada Dibadda (Extra GIS)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">
                    Gacanka Buffer (Mitir): {params.bufferRadiusM || 90} m
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[30, 50, 90, 150, 250].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setParams((p) => ({ ...p, bufferRadiusM: r }))}
                        className={`flex-1 py-1.5 rounded-xl text-[11px] font-extrabold cursor-pointer ${
                          (params.bufferRadiusM || 90) === r
                            ? 'bg-[#38bdf8] text-[#060d18]'
                            : 'bg-[#0a1220] text-[#cbd5e1] border border-[#223250]'
                        }`}
                      >
                        {r}m
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeCategory === 'overlay' && (
              <div className="grid grid-cols-2 gap-2 p-2.5 rounded-2xl bg-[#111b2e] border border-[#223250]">
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">
                    Habka Overlay
                  </label>
                  <select
                    value={params.overlayOp || 'intersect'}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        overlayOp: e.target.value as GisAnalysisParameters['overlayOp'],
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#0a1220] border border-[#223250] text-xs font-bold text-white"
                  >
                    <option value="intersect">Intersect (Is-goyska)</option>
                    <option value="difference">Difference (Kala-saar)</option>
                    <option value="union">Union (Isku-darka)</option>
                    <option value="spatial_join">Spatial Join</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">
                    Lakabka B (Layer B)
                  </label>
                  <select
                    value={params.overlayLayerB || 'special_areas'}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        overlayLayerB: e.target.value as GisAnalysisParameters['overlayLayerB'],
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#0a1220] border border-[#223250] text-xs font-bold text-white"
                  >
                    <option value="special_areas">Aagagga Gaarka ah (Special Areas)</option>
                    <option value="wadis">Dooxyada vs Plots</option>
                    <option value="extra_layers">Lakabyada Dibadda (Imported/Drawn)</option>
                  </select>
                </div>
              </div>
            )}

            {activeCategory === 'geometry' && (
              <div className="p-2.5 rounded-2xl bg-[#111b2e] border border-[#223250] flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#a9b8d0]">
                  Dulqaadka Fududaynta (Douglas-Peucker Simplify):
                </span>
                <div className="flex items-center gap-1.5">
                  {[0.5, 1, 2, 5].map((tol) => (
                    <button
                      key={tol}
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, simplifyToleranceM: tol }))}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold cursor-pointer ${
                        (params.simplifyToleranceM ?? 0.5) === tol
                          ? 'bg-[#38bdf8] text-[#060d18]'
                          : 'bg-[#0a1220] text-[#cbd5e1] border border-[#223250]'
                      }`}
                    >
                      {tol}m
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeCategory === 'selection' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-2xl bg-[#111b2e] border border-[#223250]">
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">Block</label>
                  <select
                    value={params.selectionBlockId || 'all'}
                    onChange={(e) => setParams((p) => ({ ...p, selectionBlockId: e.target.value }))}
                    className="w-full px-2 py-1.5 rounded-xl bg-[#0a1220] border border-[#223250] text-xs font-bold text-white"
                  >
                    <option value="all">Dhammaan</option>
                    {blockOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">Heerka</label>
                  <select
                    value={params.selectionTier || 'all'}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        selectionTier: e.target.value as 'all' | AssetQualityTier,
                      }))
                    }
                    className="w-full px-2 py-1.5 rounded-xl bg-[#0a1220] border border-[#223250] text-xs font-bold text-white"
                  >
                    <option value="all">Dhammaan</option>
                    <option value="tier_1_prime">Heerka 1aad</option>
                    <option value="tier_2_standard">Heerka 2aad</option>
                    <option value="tier_3_basic">Heerka 3aad</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">Nooca</label>
                  <select
                    value={params.selectionKind || 'all'}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        selectionKind: e.target.value as GisAnalysisParameters['selectionKind'],
                      }))
                    }
                    className="w-full px-2 py-1.5 rounded-xl bg-[#0a1220] border border-[#223250] text-xs font-bold text-white"
                  >
                    <option value="all">Dhammaan</option>
                    <option value="full">Plots Buuxa</option>
                    <option value="valid_half">Half Buuxa</option>
                    <option value="other_half">Half Kale</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">
                    Min Bedka (m²)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    placeholder="0"
                    value={params.selectionMinAreaM2 ?? ''}
                    onChange={(e) =>
                      setParams((p) => ({
                        ...p,
                        selectionMinAreaM2: e.target.value ? Number(e.target.value) : undefined,
                      }))
                    }
                    className="w-full px-2 py-1.5 rounded-xl bg-[#0a1220] border border-[#223250] text-xs font-bold text-white"
                  />
                </div>
              </div>
            )}

            {activeCategory === 'network_analysis' && blockOptions.length >= 2 && (
              <div className="grid grid-cols-2 gap-2 p-2.5 rounded-2xl bg-[#111b2e] border border-[#223250]">
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">
                    Barta Bilowga (Origin)
                  </label>
                  <select
                    value={params.networkOriginBlockId || ''}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, networkOriginBlockId: e.target.value }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#0a1220] border border-[#223250] text-xs font-bold text-white"
                  >
                    {blockOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#a9b8d0] mb-1">
                    Barta Dhammaadka (Destination)
                  </label>
                  <select
                    value={params.networkDestBlockId || ''}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, networkDestBlockId: e.target.value }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#0a1220] border border-[#223250] text-xs font-bold text-white"
                  >
                    {blockOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {activeCategory === 'raster_terrain' && (
              <div className="p-2.5 rounded-2xl bg-[#111b2e] border border-[#223250] flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#a9b8d0]">
                  {demSampler?.hasRealElevation
                    ? `Xogta DEM ee firfircoon: ${demSampler.sourceLabel}`
                    : 'Waxaad soo qaadan kartaa xogta joogga dhabta ah (AWS DEM Tiles) haddii internet jiro.'}
                </span>
                <button
                  type="button"
                  disabled={isLoadingDem || !subdivisionResult}
                  onClick={handleFetchOnlineDem}
                  className="px-3 py-1.5 rounded-xl bg-[#38bdf8] hover:bg-[#0ea5e9] text-[#060d18] text-[11px] font-black cursor-pointer disabled:opacity-50"
                >
                  {isLoadingDem ? 'Waa la soo qaadayaa...' : 'Soo Qaad DEM Online'}
                </button>
              </div>
            )}

            {activeCategory === 'charts' && (
              <div className="flex flex-wrap gap-1.5 p-2.5 rounded-2xl bg-[#111b2e] border border-[#223250]">
                {(
                  [
                    { id: 'tier_bar', label: 'Bar: Heerarka' },
                    { id: 'coverage_donut', label: 'Donut: Coverage %' },
                    { id: 'block_histogram', label: 'Histogram: Blocks' },
                    { id: 'elevation_profile', label: 'Profile: Terrain' },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setParams((p) => ({ ...p, chartKind: c.id }))}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold cursor-pointer ${
                      (params.chartKind || 'tier_bar') === c.id
                        ? 'bg-[#38bdf8] text-[#060d18]'
                        : 'bg-[#0a1220] text-[#cbd5e1] border border-[#223250]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}

            {activeCategory === 'thematic_maps' && (
              <div className="flex flex-wrap gap-1.5 p-2.5 rounded-2xl bg-[#111b2e] border border-[#223250]">
                {(
                  [
                    { id: 'tier', label: 'Heerka Tayada (Tier 1/2/3)' },
                    { id: 'area', label: 'Bedka Plots-ka (m²)' },
                    { id: 'wadi_dist', label: 'Fogaanta Dooxa (Khatar)' },
                  ] as const
                ).map((tf) => (
                  <button
                    key={tf.id}
                    type="button"
                    onClick={() => setParams((p) => ({ ...p, thematicField: tf.id }))}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold cursor-pointer ${
                      (params.thematicField || 'tier') === tf.id
                        ? 'bg-[#38bdf8] text-[#060d18]'
                        : 'bg-[#0a1220] text-[#cbd5e1] border border-[#223250]'
                    }`}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
            )}

            {/* Analysis Title & Summary */}
            <div className="p-3 rounded-2xl bg-[#111b2e] border border-[#223250]">
              <h3 className="text-sm font-black text-[#e8eef7]">{analysisResult.title}</h3>
              <p className="text-xs text-[#cbd5e1] mt-1 leading-relaxed">
                {analysisResult.summaryText}
              </p>
              {analysisResult.warnings.length > 0 && (
                <div className="mt-2 space-y-1">
                  {analysisResult.warnings.map((w, i) => (
                    <div
                      key={i}
                      className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1"
                    >
                      {w}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Metric Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {analysisResult.metrics.map((m, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-2xl bg-[#111b2e] border border-[#223250] flex flex-col justify-between"
                >
                  <div className="text-[10px] font-bold text-[#a9b8d0] truncate">{m.label}</div>
                  <div className="text-sm font-black font-mono-numbers text-[#22c55e] mt-1 truncate">
                    {m.value}
                  </div>
                  {m.hint && (
                    <div className="text-[10px] text-[#8fa3c2] truncate mt-0.5">{m.hint}</div>
                  )}
                </div>
              ))}
            </div>

            {/* Chart SVG Preview */}
            {analysisResult.chartSvgDataUrl && (
              <div className="p-3 rounded-2xl bg-white border border-[#223250] flex flex-col items-center">
                <img
                  src={analysisResult.chartSvgDataUrl}
                  alt={analysisResult.title}
                  className="w-full max-w-md h-auto rounded-lg"
                />
              </div>
            )}

            {/* Validation Checklist */}
            {analysisResult.validationChecks && (
              <div className="space-y-1.5">
                {analysisResult.validationChecks.map((vc, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl bg-[#111b2e] border border-[#223250] flex items-start gap-2.5"
                  >
                    {vc.status === 'pass' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#22c55e] shrink-0 mt-0.5" />
                    ) : vc.status === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-[#e8eef7]">{vc.name}</div>
                      <div className="text-[11px] text-[#a9b8d0]">{vc.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Thematic Color Classes */}
            {analysisResult.thematicClasses && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {analysisResult.thematicClasses.map((tc, i) => (
                  <div
                    key={i}
                    className="p-2.5 rounded-xl bg-[#111b2e] border border-[#223250] flex items-center gap-2.5"
                  >
                    <span
                      className="w-5 h-5 rounded-md border border-white/20 shrink-0"
                      style={{ backgroundColor: tc.colorHex }}
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-extrabold text-white truncate">
                        {tc.label}
                      </div>
                      <div className="text-[10px] text-[#a9b8d0] font-mono-numbers">
                        {tc.count} · {tc.pct}% · {Math.round(tc.areaSqM).toLocaleString()} m²
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Report Sections */}
            {analysisResult.reportSections && (
              <div className="space-y-2">
                {analysisResult.reportSections.map((sec, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-2xl bg-[#111b2e] border border-[#223250] space-y-1"
                  >
                    <div className="text-xs font-black text-[#38bdf8]">{sec.heading}</div>
                    {sec.bullets.map((b, bi) => (
                      <div key={bi} className="text-[11px] text-[#cbd5e1]">
                        • {b}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}

            {/* Structured Result Table */}
            <div className="rounded-2xl border border-[#223250] overflow-hidden bg-[#0c1526]">
              <div className="px-3 py-2 bg-[#111b2e] border-b border-[#223250] flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#e8eef7]">
                  {analysisResult.table.title}
                </span>
                <span className="text-[10px] text-[#a9b8d0] font-mono-numbers">
                  {analysisResult.table.rows.length} saf
                </span>
              </div>
              <div className="overflow-x-auto max-h-56">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-[#152238] text-[#a9b8d0] sticky top-0">
                    <tr>
                      {analysisResult.table.headers.map((h, i) => (
                        <th key={i} className="px-2.5 py-1.5 font-extrabold border-b border-[#223250]">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {analysisResult.table.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="border-b border-[#1b2944] hover:bg-[#132036]">
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="px-2.5 py-1.5 text-[#e8eef7] font-mono-numbers whitespace-nowrap"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Action Bar */}
        <div className="px-3 py-2.5 border-t border-[#223250] bg-[#0d1729] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                triggerTextDownload(
                  buildGisAnalysisPlainTextReport(analysisResult),
                  `${safeSlug}_${activeCategory}.txt`,
                  'text/plain'
                )
              }
              className="px-2.5 py-1.5 rounded-xl bg-[#111b2e] hover:bg-[#1a2742] border border-[#223250] text-[11px] font-bold text-[#e8eef7] flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>TXT</span>
            </button>
            <button
              type="button"
              onClick={() =>
                triggerTextDownload(
                  buildGisAnalysisCsvReport(analysisResult),
                  `${safeSlug}_${activeCategory}.csv`,
                  'text/csv'
                )
              }
              className="px-2.5 py-1.5 rounded-xl bg-[#111b2e] hover:bg-[#1a2742] border border-[#223250] text-[11px] font-bold text-[#e8eef7] flex items-center gap-1 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#22c55e]" />
              <span>CSV</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {analysisResult.chartSvgDataUrl && (
              <button
                type="button"
                data-testid="gis-insert-chart-btn"
                onClick={handleInsertChartOntoPage}
                className="px-3 py-1.5 rounded-xl bg-[#38bdf8]/20 hover:bg-[#38bdf8]/30 border border-[#38bdf8]/60 text-[11px] font-extrabold text-[#38bdf8] flex items-center gap-1 cursor-pointer"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Ku dar Jaantus</span>
              </button>
            )}
            <button
              type="button"
              data-testid="gis-insert-table-btn"
              onClick={handleInsertTableOntoPage}
              className="px-3 py-1.5 rounded-xl bg-[#111b2e] hover:bg-[#1a2742] border border-[#22c55e]/60 text-[11px] font-extrabold text-[#22c55e] flex items-center gap-1 cursor-pointer"
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>Ku dar Jadwalka</span>
            </button>
            <button
              type="button"
              data-testid="gis-insert-report-newpage-btn"
              onClick={() => handleInsertFullReport(true)}
              className="px-3 py-1.5 rounded-xl bg-[#22c55e] hover:bg-[#16a34a] text-[#060d18] text-[11px] font-black flex items-center gap-1 cursor-pointer"
            >
              <FilePlus className="w-3.5 h-3.5" />
              <span>+ Bog Warbixin</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
