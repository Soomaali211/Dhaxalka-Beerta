import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Compass,
  FilePlus,
  Hand,
  Image as ImageIcon,
  Layers,
  List,
  MapPin,
  Maximize2,
  MoreHorizontal,
  MousePointer2,
  Printer,
  Redo2,
  Ruler,
  Save,
  Shapes,
  SlidersHorizontal,
  Table as TableIcon,
  Tag,
  Trash2,
  Type,
  Undo2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { SavedInheritanceCase } from '../types/inheritance';
import { LandSubdivisionState, SubdivisionComputationResult } from '../types/landSubdivision';
import {
  GisStatKey,
  LayoutElement,
  MapFrameElement,
  PrintExportFormat,
  PrintLayoutDocument,
  PrintPageConfig,
  ShapeKind,
} from '../types/printLayout';
import {
  buildAutomaticPrintLayoutElements,
  clonePrintLayoutDocument,
  computeInitialMapExtentForFrame,
  createBlankPrintLayoutDocument,
  createImageElement,
  createLayoutHistory,
  createLegendElement,
  createMapFrameElement,
  createMetadataElement,
  createNorthArrowElement,
  createScaleBarElement,
  createShapeElement,
  createStatsElement,
  createTableElement,
  createTextElement,
  deletePrintLayout,
  duplicatePrintLayout,
  getLayoutsForProject,
  getPageDimensionsMm,
  PrintLayoutHistory,
  pushLayoutHistory,
  redoLayoutHistory,
  renamePrintLayout,
  saveAsPrintLayout,
  undoLayoutHistory,
  upsertPrintLayout,
  zoomMapExtent,
} from '../utils/printLayoutStorage';
import {
  exportPrintLayoutPdf,
  exportPrintLayoutRaster,
  exportPrintLayoutSvg,
  preloadBasemapTilesForDocument,
  PrintLayoutRenderContext,
  resolveProjectGisData,
} from '../utils/printLayoutSvgEngine';
import { LayoutCanvasTool, PrintLayoutPageView } from './PrintLayoutPageView';
import {
  LeftPanelTab,
  PrintLayoutExportModal,
  PrintLayoutLeftDrawerContent,
  PrintLayoutMoreModal,
  PrintLayoutRightDrawerContent,
  RightPanelTab,
} from './PrintLayoutSidePanels';

interface PrintLayoutDesignerViewProps {
  activeCaseId: string;
  savedCases: SavedInheritanceCase[];
  liveSubdivisionState: LandSubdivisionState;
  liveSubdivisionResult: SubdivisionComputationResult | null;
  allPrintLayouts: PrintLayoutDocument[];
  initialLayoutIdToOpen?: string | null;
  onUpdateAllPrintLayouts: (nextLayouts: PrintLayoutDocument[]) => void;
  onNotify: (title: string, message: string) => void;
  isApkMobileMode?: boolean;
}

export const PrintLayoutDesignerView: React.FC<PrintLayoutDesignerViewProps> = ({
  activeCaseId,
  savedCases,
  liveSubdivisionState,
  liveSubdivisionResult,
  allPrintLayouts,
  initialLayoutIdToOpen,
  onUpdateAllPrintLayouts,
  onNotify,
  isApkMobileMode = false,
}) => {
  const projectLayouts = useMemo(
    () => getLayoutsForProject(allPrintLayouts, activeCaseId),
    [allPrintLayouts, activeCaseId]
  );

  // Initialize blank A4 Portrait document by default OR load explicitly requested layout
  const [history, setHistory] = useState<PrintLayoutHistory>(() => {
    const requested = initialLayoutIdToOpen
      ? allPrintLayouts.find((l) => l.id === initialLayoutIdToOpen)
      : null;
    if (requested) {
      return createLayoutHistory(clonePrintLayoutDocument(requested));
    }
    return createLayoutHistory(
      createBlankPrintLayoutDocument(
        activeCaseId,
        `Daabacaad · ${savedCases.find((c) => c.id === activeCaseId)?.caseName || 'Mashruuc'}`
      )
    );
  });

  // Live preview doc during pointer dragging so history isn't polluted on every mousemove pixel
  const [previewDoc, setPreviewDoc] = useState<PrintLayoutDocument | null>(null);
  const doc = previewDoc || history.present;

  // Sync if user navigates explicitly to open a specific layout ID from KAYD
  useEffect(() => {
    if (!initialLayoutIdToOpen) return;
    const target = allPrintLayouts.find((l) => l.id === initialLayoutIdToOpen);
    if (target && target.id !== history.present.id) {
      setPreviewDoc(null);
      setHistory(createLayoutHistory(clonePrintLayoutDocument(target)));
      setActivePageId(target.pages[0]?.id || '');
      setSelectedElementId(null);
    }
  }, [initialLayoutIdToOpen, allPrintLayouts, history.present.id]);

  // If project changes and current blank doc has zero edits, re-bind projectId cleanly
  useEffect(() => {
    if (
      !initialLayoutIdToOpen &&
      history.present.projectId !== activeCaseId &&
      history.present.elements.length === 0 &&
      history.past.length === 0
    ) {
      const blank = createBlankPrintLayoutDocument(
        activeCaseId,
        `Daabacaad · ${savedCases.find((c) => c.id === activeCaseId)?.caseName || 'Mashruuc'}`
      );
      setPreviewDoc(null);
      setHistory(createLayoutHistory(blank));
      setActivePageId(blank.pages[0].id);
    }
  }, [activeCaseId, initialLayoutIdToOpen, history.present.projectId, history.present.elements.length, history.past.length, savedCases]);

  const [activePageId, setActivePageId] = useState<string>(
    () => history.present.pages[0]?.id || ''
  );
  const resolvedPageId = doc.pages.some((p) => p.id === activePageId)
    ? activePageId
    : doc.pages[0]?.id || '';

  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<LayoutCanvasTool>('select');
  const [openLeftTab, setOpenLeftTab] = useState<LeftPanelTab | null>(null);
  const [openRightTab, setOpenRightTab] = useState<RightPanelTab | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [isZoomStripOpen, setIsZoomStripOpen] = useState<boolean>(false);
  const [isMoreModalOpen, setIsMoreModalOpen] = useState<boolean>(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const canvasViewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportWidthPx, setViewportWidthPx] = useState<number>(360);

  useEffect(() => {
    const el = canvasViewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      const w = el.clientWidth;
      if (w > 120) {
        // Leave comfortable breathing room for left & right icon rails on mobile
        const fitWidth = Math.max(210, Math.min(720, w - (isApkMobileMode || w < 640 ? 96 : 160)));
        setViewportWidthPx(fitWidth);
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isApkMobileMode]);

  const commitDoc = (nextDoc: PrintLayoutDocument) => {
    setPreviewDoc(null);
    setHistory((prev) => pushLayoutHistory(prev, nextDoc));
  };

  const [preloadedTileCache, setPreloadedTileCache] = useState<Record<string, string>>({});

  const baseRenderContext: PrintLayoutRenderContext = useMemo(
    () => ({
      savedCases,
      activeCaseId,
      liveSubdivisionState,
      liveSubdivisionResult,
    }),
    [savedCases, activeCaseId, liveSubdivisionState, liveSubdivisionResult]
  );

  // Warm IndexedDB offline tile store whenever visible MapFrames select an online basemap
  const activeRasterMapsKey = useMemo(
    () =>
      doc.elements
        .filter(
          (el): el is MapFrameElement =>
            el.type === 'map' &&
            el.visible &&
            el.basemap !== 'none' &&
            el.basemap !== 'offline_vector'
        )
        .map((m) => `${m.id}:${m.projectId}:${m.basemap}:${JSON.stringify(m.extent || null)}`)
        .join('|'),
    [doc.elements]
  );

  useEffect(() => {
    if (!activeRasterMapsKey) return;
    let cancelled = false;
    preloadBasemapTilesForDocument(doc, {
      ...baseRenderContext,
      tileDataUrlCache: preloadedTileCache,
    })
      .then((nextCache) => {
        if (!cancelled && Object.keys(nextCache).length > Object.keys(preloadedTileCache).length) {
          setPreloadedTileCache(nextCache);
        }
      })
      .catch(() => {
        // Silent fallback — vector layers remain unaffected offline
      });
    return () => {
      cancelled = true;
    };
  }, [activeRasterMapsKey, baseRenderContext]);

  const renderContext: PrintLayoutRenderContext = useMemo(
    () => ({
      ...baseRenderContext,
      tileDataUrlCache: preloadedTileCache,
    }),
    [baseRenderContext, preloadedTileCache]
  );

  const pageElements = useMemo(
    () => doc.elements.filter((el) => el.pageId === resolvedPageId),
    [doc.elements, resolvedPageId]
  );

  const selectedElement = useMemo(
    () => pageElements.find((el) => el.id === selectedElementId) || null,
    [pageElements, selectedElementId]
  );

  const activeMapFrame = useMemo(() => {
    if (selectedElement?.type === 'map') return selectedElement as MapFrameElement;
    return (pageElements.find((el) => el.type === 'map') as MapFrameElement | undefined) || null;
  }, [selectedElement, pageElements]);

  const toggleLeftPanel = (tab: LeftPanelTab) => {
    setOpenRightTab(null);
    setOpenLeftTab((prev) => (prev === tab ? null : tab));
  };

  const toggleRightPanel = (tab: RightPanelTab) => {
    setOpenLeftTab(null);
    setOpenRightTab((prev) => (prev === tab ? null : tab));
  };

  const handleUpdateElement = (
    elementId: string,
    updater: (el: LayoutElement) => LayoutElement
  ) => {
    const base = previewDoc || history.present;
    const next: PrintLayoutDocument = {
      ...base,
      elements: base.elements.map((el) => (el.id === elementId ? updater(el) : el)),
    };
    commitDoc(next);
  };

  const handlePreviewUpdateElement = (
    elementId: string,
    updater: (el: LayoutElement) => LayoutElement
  ) => {
    setPreviewDoc((prev) => {
      const base = prev || history.present;
      return {
        ...base,
        elements: base.elements.map((el) => (el.id === elementId ? updater(el) : el)),
      };
    });
  };

  const handleCreateMapFrameRect = (rectMm: {
    xMm: number;
    yMm: number;
    widthMm: number;
    heightMm: number;
  }) => {
    const proj = resolveProjectGisData(activeCaseId, renderContext);
    const created = createMapFrameElement({
      pageId: resolvedPageId,
      projectId: activeCaseId,
      xMm: rectMm.xMm,
      yMm: rectMm.yMm,
      widthMm: rectMm.widthMm,
      heightMm: rectMm.heightMm,
      subdivisionResult: proj.result,
      existingElements: doc.elements,
    });
    commitDoc({ ...doc, elements: [...doc.elements, created] });
    setSelectedElementId(created.id);
    setActiveTool('select');
  };

  const handleInsertElement = (el: LayoutElement) => {
    commitDoc({ ...doc, elements: [...doc.elements, el] });
    setSelectedElementId(el.id);
    setActiveTool('select');
  };

  const handleDeleteSelected = (targetId?: string) => {
    const id = targetId || selectedElementId;
    if (!id) return;
    commitDoc({
      ...doc,
      elements: doc.elements.filter((el) => el.id !== id),
    });
    if (selectedElementId === id) setSelectedElementId(null);
  };

  const handleReorderZIndex = (elementId: string, dir: 'front' | 'back') => {
    const onPage = doc.elements.filter((e) => e.pageId === resolvedPageId);
    const maxZ = onPage.reduce((m, e) => Math.max(m, e.zIndex || 1), 1);
    const minZ = onPage.reduce((m, e) => Math.min(m, e.zIndex || 1), 1);
    handleUpdateElement(elementId, (el) => ({
      ...el,
      zIndex: dir === 'front' ? maxZ + 1 : Math.max(0, minZ - 1),
    }));
  };

  const handleZoomMapExtent = (mapId: string, factor: number) => {
    handleUpdateElement(mapId, (el) => {
      if (el.type !== 'map') return el;
      const proj = resolveProjectGisData(el.projectId, renderContext);
      const curExtent =
        el.extent || computeInitialMapExtentForFrame(proj.result, el.widthMm, el.heightMm);
      if (!curExtent) return el;
      return {
        ...el,
        extent: zoomMapExtent(curExtent, factor, el.widthMm, el.heightMm),
      };
    });
  };

  const handleResetMapExtent = (mapId: string) => {
    handleUpdateElement(mapId, (el) => {
      if (el.type !== 'map') return el;
      const proj = resolveProjectGisData(el.projectId, renderContext);
      return {
        ...el,
        extent: computeInitialMapExtentForFrame(proj.result, el.widthMm, el.heightMm),
      };
    });
  };

  const handleAutoGenerateMapLayout = () => {
    const proj = resolveProjectGisData(activeCaseId, renderContext);
    const built = buildAutomaticPrintLayoutElements({
      doc,
      pageId: resolvedPageId,
      projectId: activeCaseId,
      savedCase: proj.savedCase,
      subdivisionState: proj.state,
      subdivisionResult: proj.result,
    });
    const otherPagesElements = doc.elements.filter((el) => el.pageId !== resolvedPageId);
    commitDoc({
      ...doc,
      elements: [...otherPagesElements, ...built.elements],
    });
    setSelectedElementId(built.mapFrameId);
    setActiveTool('select');
    setOpenLeftTab(null);
    setOpenRightTab(null);
    onNotify(
      'Automatic Generator Map',
      `Khariidadda iyo xogta GIS (${built.elements.length} qaybood: Khariidad, Fure, Waqooyi, Miisaan, Tirakoob, Jadwal & Cinwaan) si toos ah ayaa loo diyaariyey.`
    );
  };

  const handleAddPage = () => {
    const nextIdx = doc.pages.length + 1;
    const newPage = {
      id: `page_${Date.now().toString(36)}_${nextIdx}`,
      name: `Bogga ${nextIdx}`,
    };
    commitDoc({ ...doc, pages: [...doc.pages, newPage] });
    setActivePageId(newPage.id);
    setSelectedElementId(null);
  };

  const handleSaveLayout = () => {
    const nextAll = upsertPrintLayout(allPrintLayouts, doc);
    onUpdateAllPrintLayouts(nextAll);
    onNotify('Waa la Kaydiyey', `Layout-ka "${doc.name}" waxaa lagu kaydiyey Kaydka Layouts-ka.`);
  };

  const handleExportFormat = async (format: PrintExportFormat) => {
    setIsExporting(true);
    try {
      let filename = '';
      if (format === 'pdf') {
        filename = await exportPrintLayoutPdf(doc, renderContext);
      } else if (format === 'svg') {
        filename = await exportPrintLayoutSvg(doc, renderContext, resolvedPageId);
      } else {
        filename = await exportPrintLayoutRaster(doc, renderContext, format, resolvedPageId);
      }
      setIsExportModalOpen(false);
      onNotify('Soo-saaristu waa Guul', `Faylka "${filename}" si sax ah ayaa loo diyaariyey.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Khalad baa ka dhacay soo-saarista.';
      onNotify('Khalad Soo-saaris', msg);
    } finally {
      setIsExporting(false);
    }
  };

  const dimsMm = getPageDimensionsMm(doc.pageConfig);

  const LEFT_RAIL_BUTTONS: { id: LeftPanelTab; label: string; icon: typeof Layers }[] = [
    { id: 'layers', label: 'Lakabyada', icon: Layers },
    { id: 'labels', label: 'Sumadaha', icon: Tag },
    { id: 'legend', label: 'Legend', icon: List },
    { id: 'north_arrow', label: 'Waqooyi', icon: Compass },
    { id: 'scale_bar', label: 'Miisaanka', icon: Ruler },
    { id: 'map_info', label: 'Xog GIS', icon: BarChart3 },
    { id: 'image', label: 'Sawir', icon: ImageIcon },
  ];

  return (
    <div className="relative flex flex-col w-full h-[calc(100dvh-3.5rem-4rem)] lg:h-[calc(100dvh-3.5rem)] bg-[#060d18] overflow-hidden select-none">
      {/* Top Status Strip inside Print Layout Canvas */}
      <div className="h-10 px-3 bg-[#0a1220] border-b border-[#223250] flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-extrabold text-[#e8eef7] truncate max-w-[140px] sm:max-w-[240px]">
            {doc.name}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-[#111b2e] border border-[#223250] text-[10px] font-mono-numbers text-[#a9b8d0] shrink-0">
            {doc.pageConfig.sizePreset} {doc.pageConfig.orientation === 'portrait' ? 'P' : 'L'} ·{' '}
            {Math.round(dimsMm.widthMm)}×{Math.round(dimsMm.heightMm)}mm
          </span>
        </div>

        {/* Multi-page switcher & Automatic Generator Map button */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            data-testid="auto-generator-map-btn"
            onClick={handleAutoGenerateMapLayout}
            title="Si toos ah ugu samee khariidadda, furaha, miisaanka, waqooyiga, xogta GIS & jadwalka"
            className="px-2.5 py-1 rounded-xl bg-[#22c55e] hover:bg-[#16a34a] text-[#060d18] text-[10px] font-black whitespace-nowrap flex items-center gap-1 shadow-sm cursor-pointer shrink-0"
          >
            <Wand2 className="w-3.5 h-3.5 stroke-[2.3]" />
            <span>Automatic Generator Map</span>
          </button>
          {doc.pages.map((pg, idx) => (
            <button
              key={pg.id}
              type="button"
              onClick={() => {
                setActivePageId(pg.id);
                setSelectedElementId(null);
              }}
              className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold whitespace-nowrap cursor-pointer ${
                pg.id === resolvedPageId
                  ? 'bg-[#22c55e]/20 text-[#22c55e] border border-[#22c55e]/50'
                  : 'bg-[#111b2e] text-[#a9b8d0] hover:text-white'
              }`}
            >
              Bog {idx + 1}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Workspace Area (Canvas + Left/Right Floating Rails + Slide-Out Panels) */}
      <div className="relative flex-1 min-h-0 flex items-stretch overflow-hidden">
        {/* Scrollable / Pan-friendly Page Canvas */}
        <div
          ref={canvasViewportRef}
          onClick={() => {
            if (openLeftTab) setOpenLeftTab(null);
            if (openRightTab) setOpenRightTab(null);
          }}
          className="flex-1 overflow-auto bg-[#0b1322] flex items-start justify-center p-12 sm:p-16"
        >
          <div className="relative flex flex-col items-center">
            {activeTool === 'add_map' && (
              <div className="mb-2 px-3 py-1 rounded-full bg-[#22c55e] text-[#060d18] text-[11px] font-black shadow-lg">
                Jiid ama taabo bogga si aad ugu darto Khariidad (Map Frame)
              </div>
            )}

            {pageElements.length === 0 && activeTool !== 'add_map' && (
              <div className="mb-3 flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-2xl bg-[#111b2e] border border-[#223250] text-[11px] text-[#a9b8d0] shadow-lg">
                <span>Bog madhan ·</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAutoGenerateMapLayout();
                  }}
                  className="px-2.5 py-1 rounded-xl bg-[#22c55e] hover:bg-[#16a34a] text-[#060d18] font-black flex items-center gap-1 cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Automatic Generator Map</span>
                </button>
                <span>ama</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveTool('add_map');
                  }}
                  className="text-[#22c55e] font-extrabold underline cursor-pointer"
                >
                  + Khariidad
                </button>
              </div>
            )}

            <PrintLayoutPageView
              doc={doc}
              pageId={resolvedPageId}
              renderContext={renderContext}
              activeTool={activeTool}
              selectedElementId={selectedElementId}
              zoom={zoom}
              pagePxWidth={viewportWidthPx}
              onSelectElement={(id) => setSelectedElementId(id)}
              onPreviewUpdateElement={handlePreviewUpdateElement}
              onCommitElementChange={(id, updater) => handleUpdateElement(id, updater)}
              onCreateMapFrameRect={handleCreateMapFrameRect}
            />
          </div>
        </div>

        {/* Floating LEFT Icon Rail */}
        <div className="absolute left-1.5 top-2 z-30 flex flex-col gap-1 bg-[#0a1220]/92 backdrop-blur-md border border-[#223250] rounded-2xl p-1 shadow-xl">
          {LEFT_RAIL_BUTTONS.map((btn) => {
            const Icon = btn.icon;
            const active = openLeftTab === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                title={btn.label}
                aria-label={btn.label}
                onClick={() => toggleLeftPanel(btn.id)}
                className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#22c55e] text-[#060d18]'
                    : 'text-[#cbd5e1] hover:bg-[#162238] hover:text-[#22c55e]'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        {/* Floating RIGHT Icon Rail */}
        <div className="absolute right-1.5 top-2 z-30 flex flex-col gap-1 bg-[#0a1220]/92 backdrop-blur-md border border-[#223250] rounded-2xl p-1 shadow-xl">
          <button
            type="button"
            title="Dooro / Dhaqaaji (Select)"
            aria-label="Select"
            onClick={() => setActiveTool('select')}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              activeTool === 'select'
                ? 'bg-[#22c55e] text-[#060d18]'
                : 'text-[#cbd5e1] hover:bg-[#162238]'
            }`}
          >
            <MousePointer2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Dhaqaaji Khariidadda Gudaheeda (Pan Extent)"
            aria-label="Move Map Extent"
            onClick={() =>
              setActiveTool((prev) => (prev === 'move_extent' ? 'select' : 'move_extent'))
            }
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              activeTool === 'move_extent'
                ? 'bg-amber-400 text-[#060d18]'
                : 'text-[#cbd5e1] hover:bg-[#162238]'
            }`}
          >
            <Hand className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Ku dar Khariidad (Add Map)"
            aria-label="Add Map"
            onClick={() => {
              setOpenLeftTab(null);
              setOpenRightTab(null);
              setActiveTool((prev) => (prev === 'add_map' ? 'select' : 'add_map'));
            }}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              activeTool === 'add_map'
                ? 'bg-[#22c55e] text-[#060d18]'
                : 'text-[#22c55e] hover:bg-[#162238]'
            }`}
          >
            <MapPin className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Qoraal (Text)"
            aria-label="Text"
            onClick={() => toggleRightPanel('text')}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              openRightTab === 'text'
                ? 'bg-[#22c55e] text-[#060d18]'
                : 'text-[#cbd5e1] hover:bg-[#162238]'
            }`}
          >
            <Type className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Qaab (Shape)"
            aria-label="Shape"
            onClick={() => toggleRightPanel('shape')}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              openRightTab === 'shape'
                ? 'bg-[#22c55e] text-[#060d18]'
                : 'text-[#cbd5e1] hover:bg-[#162238]'
            }`}
          >
            <Shapes className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Jadwal (Table)"
            aria-label="Table"
            onClick={() => toggleRightPanel('table')}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              openRightTab === 'table'
                ? 'bg-[#22c55e] text-[#060d18]'
                : 'text-[#cbd5e1] hover:bg-[#162238]'
            }`}
          >
            <TableIcon className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Tirtir Shayga la Doortay (Delete)"
            aria-label="Delete"
            disabled={!selectedElementId}
            onClick={() => handleDeleteSelected()}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${
              selectedElementId
                ? 'text-rose-400 hover:bg-rose-500/20 cursor-pointer'
                : 'text-[#64748B]/40 cursor-not-allowed'
            }`}
          >
            <Trash2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Sifooyinka (Properties)"
            aria-label="Properties"
            onClick={() => toggleRightPanel('properties')}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              openRightTab === 'properties'
                ? 'bg-[#22c55e] text-[#060d18]'
                : 'text-[#cbd5e1] hover:bg-[#162238]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* Left Slide-Out Panel (Single active panel rule) */}
        {openLeftTab && (
          <aside className="absolute left-14 top-2 bottom-2 w-[265px] max-w-[calc(100vw-4.5rem)] z-40 rounded-2xl bg-[#0a1220]/96 backdrop-blur-md border border-[#223250] shadow-2xl overflow-hidden">
            <PrintLayoutLeftDrawerContent
              tab={openLeftTab}
              doc={doc}
              activePageId={resolvedPageId}
              selectedElement={selectedElement}
              activeMapFrame={activeMapFrame}
              savedCases={savedCases}
              onClose={() => setOpenLeftTab(null)}
              onSelectElement={(id) => setSelectedElementId(id)}
              onUpdateElement={handleUpdateElement}
              onInsertLegend={() =>
                handleInsertElement(
                  createLegendElement({
                    pageId: resolvedPageId,
                    linkedMapFrame: activeMapFrame,
                    existingElements: doc.elements,
                  })
                )
              }
              onInsertNorthArrow={() =>
                handleInsertElement(
                  createNorthArrowElement({
                    pageId: resolvedPageId,
                    linkedMapFrame: activeMapFrame,
                    existingElements: doc.elements,
                  })
                )
              }
              onInsertScaleBar={() =>
                handleInsertElement(
                  createScaleBarElement({
                    pageId: resolvedPageId,
                    linkedMapFrame: activeMapFrame,
                    existingElements: doc.elements,
                  })
                )
              }
              onInsertStats={(keys) =>
                handleInsertElement(
                  createStatsElement({
                    pageId: resolvedPageId,
                    linkedMapFrame: activeMapFrame,
                    existingElements: doc.elements,
                    selectedStatKeys: keys,
                  })
                )
              }
              onInsertMetadata={(kind) => {
                const activeProject = savedCases.find((c) => c.id === activeCaseId);
                const defText =
                  kind === 'page_title'
                    ? activeProject?.caseName || 'Khariidadda Beerta'
                    : kind === 'footer'
                    ? `Tixraac: ${activeProject?.referenceNumber || 'GIS-01'}`
                    : kind === 'date'
                    ? new Date().toISOString().slice(0, 10)
                    : activeProject?.linkedGeometrySourceLabel || 'Goobta Mashruuca';
                handleInsertElement(
                  createMetadataElement({
                    pageId: resolvedPageId,
                    existingElements: doc.elements,
                    metaKind: kind,
                    defaultText: defText,
                  })
                );
              }}
              onInsertImage={(srcDataUrl, alt, isLogo) =>
                handleInsertElement(
                  createImageElement({
                    pageId: resolvedPageId,
                    existingElements: doc.elements,
                    srcDataUrl,
                    alt,
                    isLogo,
                  })
                )
              }
              onZoomMapExtent={handleZoomMapExtent}
              onResetMapExtent={handleResetMapExtent}
              onStartAddMapTool={() => setActiveTool('add_map')}
            />
          </aside>
        )}

        {/* Right Slide-Out Panel (Single active panel rule) */}
        {openRightTab && (
          <aside className="absolute right-14 top-2 bottom-2 w-[265px] max-w-[calc(100vw-4.5rem)] z-40 rounded-2xl bg-[#0a1220]/96 backdrop-blur-md border border-[#223250] shadow-2xl overflow-hidden">
            <PrintLayoutRightDrawerContent
              tab={openRightTab}
              doc={doc}
              activePageId={resolvedPageId}
              selectedElement={selectedElement}
              onClose={() => setOpenRightTab(null)}
              onSelectElement={(id) => setSelectedElementId(id)}
              onUpdateElement={handleUpdateElement}
              onDeleteElement={(id) => handleDeleteSelected(id)}
              onInsertText={() =>
                handleInsertElement(createTextElement({ pageId: resolvedPageId, existingElements: doc.elements }))
              }
              onInsertShape={(kind: ShapeKind) =>
                handleInsertElement(
                  createShapeElement({
                    pageId: resolvedPageId,
                    existingElements: doc.elements,
                    shapeKind: kind,
                  })
                )
              }
              onInsertTable={(mode) => {
                const proj = resolveProjectGisData(activeCaseId, renderContext);
                const tbl = createTableElement({
                  pageId: resolvedPageId,
                  existingElements: doc.elements,
                  subdivisionResult: mode === 'manual' ? null : proj.result,
                });
                handleInsertElement(tbl);
              }}
              onReorderZIndex={handleReorderZIndex}
            />
          </aside>
        )}

        {/* Compact Zoom Strip Popover */}
        {isZoomStripOpen && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-[#0a1220] border border-[#223250] shadow-2xl">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}
              className="p-2 rounded-xl hover:bg-[#162238] text-[#e8eef7] cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="text-xs font-mono-numbers font-bold px-2 text-[#22c55e]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.15).toFixed(2)))}
              className="p-2 rounded-xl hover:bg-[#162238] text-[#e8eef7] cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setIsZoomStripOpen(false);
              }}
              className="px-2.5 py-1 rounded-xl bg-[#111b2e] border border-[#223250] text-[11px] font-bold text-[#e8eef7] flex items-center gap-1 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3 text-[#22c55e]" />
              <span>Fit</span>
            </button>
          </div>
        )}
      </div>

      {/* Bottom Action Bar (Undo, Redo, Zoom, Add Page, More, Save, Export PDF) */}
      <div className="h-14 px-2 bg-[#0a1220] border-t border-[#223250] flex items-center justify-between gap-1 shrink-0 z-30">
        <button
          type="button"
          disabled={history.past.length === 0}
          onClick={() => {
            setPreviewDoc(null);
            setHistory((prev) => undoLayoutHistory(prev));
          }}
          className={`min-h-[44px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${
            history.past.length > 0
              ? 'text-[#e8eef7] hover:bg-[#111b2e] cursor-pointer'
              : 'text-[#64748B]/40 cursor-not-allowed'
          }`}
        >
          <Undo2 className="w-4 h-4" />
          <span>Dib</span>
        </button>

        <button
          type="button"
          disabled={history.future.length === 0}
          onClick={() => {
            setPreviewDoc(null);
            setHistory((prev) => redoLayoutHistory(prev));
          }}
          className={`min-h-[44px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${
            history.future.length > 0
              ? 'text-[#e8eef7] hover:bg-[#111b2e] cursor-pointer'
              : 'text-[#64748B]/40 cursor-not-allowed'
          }`}
        >
          <Redo2 className="w-4 h-4" />
          <span>Hore</span>
        </button>

        <button
          type="button"
          onClick={() => setIsZoomStripOpen((v) => !v)}
          className={`min-h-[44px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer ${
            isZoomStripOpen
              ? 'bg-[#22c55e]/20 text-[#22c55e]'
              : 'text-[#e8eef7] hover:bg-[#111b2e]'
          }`}
        >
          <ZoomIn className="w-4 h-4" />
          <span>{Math.round(zoom * 100)}%</span>
        </button>

        <button
          type="button"
          onClick={handleAddPage}
          className="min-h-[44px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-[#e8eef7] hover:bg-[#111b2e] cursor-pointer"
        >
          <FilePlus className="w-4 h-4" />
          <span>Bog +</span>
        </button>

        <button
          type="button"
          onClick={() => setIsMoreModalOpen(true)}
          className="min-h-[44px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-[#e8eef7] hover:bg-[#111b2e] cursor-pointer"
        >
          <MoreHorizontal className="w-4 h-4" />
          <span>Dheeraad</span>
        </button>

        <button
          type="button"
          onClick={handleSaveLayout}
          className="min-h-[44px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-[#22c55e] hover:bg-[#111b2e] cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>Kaydi</span>
        </button>

        <button
          type="button"
          onClick={() => setIsExportModalOpen(true)}
          className="min-h-[44px] px-3 rounded-xl bg-[#22c55e] hover:bg-[#16a34a] text-[#060d18] flex flex-col items-center justify-center gap-0.5 text-[10px] font-black cursor-pointer shrink-0"
        >
          <Printer className="w-4 h-4 stroke-[2.4]" />
          <span>Export</span>
        </button>
      </div>

      {/* Page Setup + Saved Layouts Modal */}
      <PrintLayoutMoreModal
        isOpen={isMoreModalOpen}
        doc={doc}
        projectLayouts={projectLayouts}
        onClose={() => setIsMoreModalOpen(false)}
        onUpdatePageConfig={(cfg: PrintPageConfig) => commitDoc({ ...doc, pageConfig: cfg })}
        onRenameCurrentLayout={(newName) => {
          const clean = newName.trim();
          if (!clean) return;
          const next = { ...doc, name: clean };
          commitDoc(next);
          onUpdateAllPrintLayouts(renamePrintLayout(allPrintLayouts, doc.id, clean));
        }}
        onCreateNewBlankLayout={() => {
          const blank = createBlankPrintLayoutDocument(
            activeCaseId,
            `Daabacaad · ${new Date().toISOString().slice(0, 10)}`
          );
          setPreviewDoc(null);
          setHistory(createLayoutHistory(blank));
          setActivePageId(blank.pages[0].id);
          setSelectedElementId(null);
        }}
        onSaveAsNewLayout={(newName) => {
          const res = saveAsPrintLayout(allPrintLayouts, doc, newName, activeCaseId);
          onUpdateAllPrintLayouts(res.nextLayouts);
          setPreviewDoc(null);
          setHistory(createLayoutHistory(clonePrintLayoutDocument(res.created)));
          onNotify('Layout Cusub', `"${res.created.name}" si madax-bannaan ayaa loo kaydiyey.`);
        }}
        onSwitchLayout={(layoutId) => {
          const target = allPrintLayouts.find((l) => l.id === layoutId);
          if (!target) return;
          setPreviewDoc(null);
          setHistory(createLayoutHistory(clonePrintLayoutDocument(target)));
          setActivePageId(target.pages[0]?.id || '');
          setSelectedElementId(null);
        }}
        onDuplicateLayout={(layoutId) => {
          const res = duplicatePrintLayout(allPrintLayouts, layoutId);
          if (res) {
            onUpdateAllPrintLayouts(res.nextLayouts);
            onNotify('Nuqul la Sameeyey', `"${res.duplicated.name}" waa diyaar.`);
          }
        }}
        onDeleteLayout={(layoutId) => {
          const next = deletePrintLayout(allPrintLayouts, layoutId);
          onUpdateAllPrintLayouts(next);
          if (layoutId === doc.id) {
            const blank = createBlankPrintLayoutDocument(activeCaseId);
            setPreviewDoc(null);
            setHistory(createLayoutHistory(blank));
            setActivePageId(blank.pages[0].id);
            setSelectedElementId(null);
          }
        }}
      />

      {/* Export Formats Modal (PDF, PNG, JPG, SVG) */}
      <PrintLayoutExportModal
        isOpen={isExportModalOpen}
        isExporting={isExporting}
        doc={doc}
        onClose={() => setIsExportModalOpen(false)}
        onExportFormat={handleExportFormat}
      />
    </div>
  );
};
