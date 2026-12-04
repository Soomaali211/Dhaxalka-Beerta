import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  FilePlus,
  FolderOpen,
  Hand,
  Layers,
  Lock,
  MapPin,
  Maximize2,
  MousePointer2,
  Plus,
  Printer,
  Redo2,
  Save,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { SavedInheritanceCase } from '../types/inheritance';
import { LandSubdivisionState, SubdivisionComputationResult } from '../types/landSubdivision';
import {
  LayoutElement,
  MapFrameElement,
  MapFrameGisAnalysisOverlay,
  PdfExportQualityOptions,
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
  duplicateLayoutElement,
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
import { PrintLayoutGisAnalysisModal } from './PrintLayoutGisAnalysisModal';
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
  activeCaseIds?: string[];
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
  activeCaseIds,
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
  }, [
    activeCaseId,
    initialLayoutIdToOpen,
    history.present.projectId,
    history.present.elements.length,
    history.past.length,
    savedCases,
  ]);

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
  const [moreModalTab, setMoreModalTab] = useState<'page' | 'layouts'>('page');
  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isGisAnalysisOpen, setIsGisAnalysisOpen] = useState<boolean>(false);
  const [selectedPdfOptions, setSelectedPdfOptions] = useState<PdfExportQualityOptions>({
    mode: 'vector',
    dpi: 300,
  });

  const canvasViewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportWidthPx, setViewportWidthPx] = useState<number>(360);

  useEffect(() => {
    const el = canvasViewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      const w = el.clientWidth;
      if (w > 120) {
        // Leave comfortable breathing room for compact left & right icon rails on mobile
        const fitWidth = Math.max(
          210,
          Math.min(720, w - (isApkMobileMode || w < 640 ? 96 : 160))
        );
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
        if (
          !cancelled &&
          Object.keys(nextCache).length > Object.keys(preloadedTileCache).length
        ) {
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
    return (
      (pageElements.find((el) => el.type === 'map') as MapFrameElement | undefined) || null
    );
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

  const handleDuplicateElement = (targetId: string) => {
    const duplicated = duplicateLayoutElement(doc.elements, targetId, resolvedPageId);
    if (!duplicated) return;
    commitDoc({ ...doc, elements: [...doc.elements, duplicated] });
    setSelectedElementId(duplicated.id);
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

  const handleRenamePage = (pageId: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    commitDoc({
      ...doc,
      pages: doc.pages.map((p) => (p.id === pageId ? { ...p, name: clean } : p)),
    });
  };

  const handleDeletePage = (pageId: string) => {
    if (doc.pages.length <= 1) return;
    const nextPages = doc.pages.filter((p) => p.id !== pageId);
    const nextElements = doc.elements.filter((el) => el.pageId !== pageId);
    commitDoc({ ...doc, pages: nextPages, elements: nextElements });
    if (resolvedPageId === pageId) {
      setActivePageId(nextPages[0]?.id || '');
      setSelectedElementId(null);
    }
  };

  const handleSaveLayout = () => {
    const nextAll = upsertPrintLayout(allPrintLayouts, doc);
    onUpdateAllPrintLayouts(nextAll);
    onNotify('Waa la Kaydiyey', `Layout-ka "${doc.name}" waxaa lagu kaydiyey Kaydka Layouts-ka.`);
  };

  const handleInsertReportElements = (
    elements: LayoutElement[],
    addNewPageFirst: boolean
  ) => {
    if (addNewPageFirst) {
      const nextIdx = doc.pages.length + 1;
      const newPage = {
        id: `page_${Date.now().toString(36)}_${nextIdx}`,
        name: `GIS Warbixin ${nextIdx}`,
      };
      const rebound = elements.map((el) => ({ ...el, pageId: newPage.id }));
      commitDoc({
        ...doc,
        pages: [...doc.pages, newPage],
        elements: [...doc.elements, ...rebound],
      });
      setActivePageId(newPage.id);
      setSelectedElementId(rebound[0]?.id || null);
      return;
    }
    const rebound = elements.map((el) => ({ ...el, pageId: resolvedPageId }));
    commitDoc({
      ...doc,
      elements: [...doc.elements, ...rebound],
    });
    setSelectedElementId(rebound[0]?.id || null);
  };

  const handleApplyOverlayToMap = (overlay: MapFrameGisAnalysisOverlay) => {
    const base = previewDoc || history.present;
    if (activeMapFrame) {
      commitDoc({
        ...base,
        elements: base.elements.map((el) =>
          el.id === activeMapFrame.id && el.type === 'map'
            ? { ...el, gisAnalysisOverlay: overlay }
            : el
        ),
      });
      setSelectedElementId(activeMapFrame.id);
      return;
    }

    // If current page has no MapFrame yet, automatically create one filling page margins with the overlay attached
    const dims = getPageDimensionsMm(base.pageConfig);
    const m = base.pageConfig.marginsMm;
    const xMm = Math.max(4, m.left);
    const yMm = Math.max(4, m.top);
    const widthMm = Math.max(50, dims.widthMm - xMm - Math.max(4, m.right));
    const heightMm = Math.max(50, dims.heightMm - yMm - Math.max(4, m.bottom));
    const proj = resolveProjectGisData(activeCaseId, renderContext);
    const created = createMapFrameElement({
      pageId: resolvedPageId,
      projectId: activeCaseId,
      xMm,
      yMm,
      widthMm,
      heightMm,
      subdivisionResult: proj.result,
      existingElements: base.elements,
    });
    const withOverlay: MapFrameElement = {
      ...created,
      gisAnalysisOverlay: overlay,
    };
    commitDoc({
      ...base,
      elements: [...base.elements, withOverlay],
    });
    setSelectedElementId(withOverlay.id);
    setActiveTool('select');
  };

  const handleClearOverlayFromMap = () => {
    if (!activeMapFrame) return;
    handleUpdateElement(activeMapFrame.id, (el) =>
      el.type === 'map' ? { ...el, gisAnalysisOverlay: null } : el
    );
  };

  const handleExportFormat = async (
    format: PrintExportFormat,
    pdfOptions?: PdfExportQualityOptions
  ) => {
    setIsExporting(true);
    try {
      let filename = '';
      if (format === 'pdf') {
        filename = await exportPrintLayoutPdf(
          doc,
          renderContext,
          pdfOptions || selectedPdfOptions
        );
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

  const insertLegend = () =>
    handleInsertElement(
      createLegendElement({
        pageId: resolvedPageId,
        linkedMapFrame: activeMapFrame,
        existingElements: doc.elements,
      })
    );

  const insertNorthArrow = () =>
    handleInsertElement(
      createNorthArrowElement({
        pageId: resolvedPageId,
        linkedMapFrame: activeMapFrame,
        existingElements: doc.elements,
      })
    );

  const insertScaleBar = () =>
    handleInsertElement(
      createScaleBarElement({
        pageId: resolvedPageId,
        linkedMapFrame: activeMapFrame,
        existingElements: doc.elements,
      })
    );

  const insertStats = (keys?: Parameters<typeof createStatsElement>[0]['selectedStatKeys']) =>
    handleInsertElement(
      createStatsElement({
        pageId: resolvedPageId,
        linkedMapFrame: activeMapFrame,
        existingElements: doc.elements,
        selectedStatKeys: keys,
      })
    );

  const insertMetadata = (kind: 'page_title' | 'footer' | 'date' | 'location') => {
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
  };

  const insertImage = (srcDataUrl: string, alt: string, isLogo?: boolean) =>
    handleInsertElement(
      createImageElement({
        pageId: resolvedPageId,
        existingElements: doc.elements,
        srcDataUrl,
        alt,
        isLogo,
      })
    );

  const dimsMm = getPageDimensionsMm(doc.pageConfig);

  return (
    <div className="relative flex flex-col w-full h-[calc(100dvh-3.5rem-4rem)] lg:h-[calc(100dvh-3.5rem)] bg-[#060d18] overflow-hidden select-none">
      {/* Top Status & Page Navigation Strip */}
      <div className="h-10 px-2.5 bg-[#0a1220] border-b border-[#223250] flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-extrabold text-[#e8eef7] truncate max-w-[120px] sm:max-w-[220px]">
            {doc.name}
          </span>
          <button
            type="button"
            data-testid="print-page-setup-badge"
            onClick={() => {
              setMoreModalTab('page');
              setIsMoreModalOpen(true);
            }}
            title="Dejinta Bogga (Page Setup)"
            className="px-2 py-0.5 rounded-lg bg-[#111b2e] hover:bg-[#162238] border border-[#223250] hover:border-[#22c55e]/60 text-[10px] font-mono-numbers text-[#a9b8d0] flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Settings2 className="w-3 h-3 text-[#22c55e]" />
            <span>
              {doc.pageConfig.sizePreset} {doc.pageConfig.orientation === 'portrait' ? 'P' : 'L'} ·{' '}
              {Math.round(dimsMm.widthMm)}×{Math.round(dimsMm.heightMm)}mm
            </span>
          </button>
        </div>

        {/* Multi-page switcher (+ Bog), Automatic Generator Map & GIS Analysis buttons */}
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
          <button
            type="button"
            data-testid="gis-analysis-btn"
            onClick={() => setIsGisAnalysisOpen(true)}
            title="14 Qalab oo Falanqayn GIS ah (Distance, Buffer, Overlay, Area, Coverage, Statistics, Validation, Network, Terrain, Charts, Thematic & Report)"
            className="px-2.5 py-1 rounded-xl bg-[#38bdf8] hover:bg-[#0ea5e9] text-[#060d18] text-[10px] font-black whitespace-nowrap flex items-center gap-1 shadow-sm cursor-pointer shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 stroke-[2.3]" />
            <span>GIS Analysis</span>
          </button>
          {activeMapFrame?.gisAnalysisOverlay?.enabled && (
            <button
              type="button"
              data-testid="clear-active-map-analysis-btn"
              onClick={handleClearOverlayFromMap}
              title="Ka nadiifi falanqaynta GIS ee saaran khariidadda"
              className="px-2 py-1 rounded-xl bg-amber-500/20 hover:bg-rose-500/25 border border-amber-400/50 text-amber-200 hover:text-rose-200 text-[10px] font-extrabold whitespace-nowrap flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>
                {activeMapFrame.gisAnalysisOverlay.matchedCount ?? 0} Natiijo ×
              </span>
            </button>
          )}
          <div className="flex items-center gap-1 shrink-0">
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
            <button
              type="button"
              onClick={handleAddPage}
              title="Ku dar Bog Cusub"
              className="px-2 py-0.5 rounded-lg bg-[#111b2e] border border-[#223250] hover:border-[#22c55e] text-[10px] font-extrabold text-[#22c55e] flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
            >
              <FilePlus className="w-3 h-3" />
              <span>+ Bog</span>
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Workspace Area (Canvas + Compact Left/Right Floating Rails + Slide-Out Panels) */}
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

        {/* Contextual Selection Quick-Action Bar (visible only when an element is selected) */}
        {selectedElement && !openLeftTab && !openRightTab && (
          <div
            data-testid="print-selection-action-bar"
            className="absolute top-2 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100%-7.5rem)] overflow-x-auto no-scrollbar flex items-center gap-1 px-2 py-1 rounded-2xl bg-[#0a1220]/95 backdrop-blur-md border border-[#223250] shadow-2xl"
          >
            <span className="px-2 text-[11px] font-extrabold text-[#22c55e] truncate max-w-[110px]">
              {selectedElement.name}
            </span>
            <button
              type="button"
              onClick={() => toggleRightPanel('properties')}
              title="Sifooyinka (Properties)"
              className="px-2 py-1 rounded-xl bg-[#111b2e] hover:bg-[#162238] text-[10px] font-bold text-[#e8eef7] flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3 text-[#22c55e]" />
              <span className="hidden sm:inline">Sifooyin</span>
            </button>
            <button
              type="button"
              onClick={() => handleDuplicateElement(selectedElement.id)}
              title="Nuqul ka samee (Duplicate)"
              className="p-1.5 rounded-xl hover:bg-[#162238] text-[#e8eef7] shrink-0 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleReorderZIndex(selectedElement.id, 'front')}
              title="Hore u soo qaad (Bring to Front)"
              className="p-1.5 rounded-xl hover:bg-[#162238] text-[#e8eef7] shrink-0 cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleReorderZIndex(selectedElement.id, 'back')}
              title="Gadaal u celi (Send to Back)"
              className="p-1.5 rounded-xl hover:bg-[#162238] text-[#e8eef7] shrink-0 cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                handleUpdateElement(selectedElement.id, (cur) => ({
                  ...cur,
                  locked: !cur.locked,
                }))
              }
              title={selectedElement.locked ? 'Fur (Unlock)' : 'Quful (Lock)'}
              className="p-1.5 rounded-xl hover:bg-[#162238] text-[#e8eef7] shrink-0 cursor-pointer"
            >
              {selectedElement.locked ? (
                <Lock className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Unlock className="w-3.5 h-3.5" />
              )}
            </button>
            {selectedElement.type === 'map' && (
              <>
                <button
                  type="button"
                  onClick={() => handleZoomMapExtent(selectedElement.id, 1.25)}
                  title="Zoom In Map"
                  className="p-1.5 rounded-xl hover:bg-[#162238] text-[#e8eef7] shrink-0 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleZoomMapExtent(selectedElement.id, 0.8)}
                  title="Zoom Out Map"
                  className="p-1.5 rounded-xl hover:bg-[#162238] text-[#e8eef7] shrink-0 cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleResetMapExtent(selectedElement.id)}
                  title="Buuxso Xuduudka (Fit)"
                  className="p-1.5 rounded-xl hover:bg-[#162238] text-[#22c55e] shrink-0 cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleLeftPanel('map_studio')}
                  title="Lakabyada, Sumadaha & Clip"
                  className="p-1.5 rounded-xl hover:bg-[#162238] text-[#22c55e] shrink-0 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => handleDeleteSelected(selectedElement.id)}
              title="Ka tirtir (Delete)"
              className="p-1.5 rounded-xl hover:bg-rose-500/20 text-rose-400 shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Compact Floating LEFT Tool Rail (Canvas Navigation & Map Studio) */}
        <div
          data-testid="print-left-rail"
          className="absolute left-1.5 top-2 z-30 flex flex-col gap-1 bg-[#0a1220]/92 backdrop-blur-md border border-[#223250] rounded-2xl p-1 shadow-xl"
        >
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
            data-testid="print-map-studio-btn"
            title="Dejinta Khariidadda (Lakabyada, Sumadaha & Clip)"
            aria-label="Dejinta Khariidadda"
            onClick={() => toggleLeftPanel('map_studio')}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              openLeftTab === 'map_studio' ||
              openLeftTab === 'layers' ||
              openLeftTab === 'labels' ||
              openLeftTab === 'clipping'
                ? 'bg-[#22c55e] text-[#060d18]'
                : 'text-[#cbd5e1] hover:bg-[#162238] hover:text-[#22c55e]'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>
        </div>

        {/* Compact Floating RIGHT Rail (Insert Elements, Properties Inspector, Delete) */}
        <div
          data-testid="print-right-rail"
          className="absolute right-1.5 top-2 z-30 flex flex-col gap-1 bg-[#0a1220]/92 backdrop-blur-md border border-[#223250] rounded-2xl p-1 shadow-xl"
        >
          <button
            type="button"
            data-testid="print-insert-elements-btn"
            title="Ku dar Shay (Legend, Waqooyi, Miisaan, Qoraal, Qaab, Jadwal, Sawir)"
            aria-label="Ku dar Shay"
            onClick={() => toggleRightPanel('insert')}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              openRightTab === 'insert'
                ? 'bg-[#22c55e] text-[#060d18]'
                : 'text-[#22c55e] hover:bg-[#162238]'
            }`}
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
          </button>

          <button
            type="button"
            data-testid="print-properties-btn"
            title="Sifooyinka & Shayada Bogga (Inspector)"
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
        </div>

        {/* Left Slide-Out Panel (Single active panel rule) */}
        {openLeftTab && (
          <aside className="absolute left-14 top-2 bottom-2 w-[275px] max-w-[calc(100vw-4.5rem)] z-40 rounded-2xl bg-[#0a1220]/96 backdrop-blur-md border border-[#223250] shadow-2xl overflow-hidden">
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
              onInsertLegend={insertLegend}
              onInsertNorthArrow={insertNorthArrow}
              onInsertScaleBar={insertScaleBar}
              onInsertStats={insertStats}
              onInsertMetadata={insertMetadata}
              onInsertImage={insertImage}
              onZoomMapExtent={handleZoomMapExtent}
              onResetMapExtent={handleResetMapExtent}
              onStartAddMapTool={() => setActiveTool('add_map')}
            />
          </aside>
        )}

        {/* Right Slide-Out Panel (Single active panel rule) */}
        {openRightTab && (
          <aside className="absolute right-14 top-2 bottom-2 w-[275px] max-w-[calc(100vw-4.5rem)] z-40 rounded-2xl bg-[#0a1220]/96 backdrop-blur-md border border-[#223250] shadow-2xl overflow-hidden">
            <PrintLayoutRightDrawerContent
              tab={openRightTab}
              doc={doc}
              activePageId={resolvedPageId}
              selectedElement={selectedElement}
              activeMapFrame={activeMapFrame}
              savedCases={savedCases}
              activeCaseIds={activeCaseIds}
              onClose={() => setOpenRightTab(null)}
              onSelectElement={(id) => setSelectedElementId(id)}
              onUpdateElement={handleUpdateElement}
              onDeleteElement={(id) => handleDeleteSelected(id)}
              onDuplicateElement={handleDuplicateElement}
              onOpenMapStudio={(sub) => {
                setOpenRightTab(null);
                setOpenLeftTab(sub || 'map_studio');
              }}
              onZoomMapExtent={handleZoomMapExtent}
              onResetMapExtent={handleResetMapExtent}
              onInsertLegend={insertLegend}
              onInsertNorthArrow={insertNorthArrow}
              onInsertScaleBar={insertScaleBar}
              onInsertStats={insertStats}
              onInsertMetadata={insertMetadata}
              onInsertImage={insertImage}
              onInsertText={() =>
                handleInsertElement(
                  createTextElement({ pageId: resolvedPageId, existingElements: doc.elements })
                )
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

      {/* Bottom Action Bar (Undo, Redo, Zoom, Layouts, Save, Export) */}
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
          data-testid="print-layouts-manager-btn"
          onClick={() => {
            setMoreModalTab('layouts');
            setIsMoreModalOpen(true);
          }}
          className="min-h-[44px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-[#e8eef7] hover:bg-[#111b2e] cursor-pointer"
        >
          <FolderOpen className="w-4 h-4" />
          <span>Layouts</span>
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
        initialTab={moreModalTab}
        doc={doc}
        activePageId={resolvedPageId}
        projectLayouts={projectLayouts}
        onClose={() => setIsMoreModalOpen(false)}
        onUpdatePageConfig={(cfg: PrintPageConfig) => commitDoc({ ...doc, pageConfig: cfg })}
        onRenamePage={handleRenamePage}
        onDeletePage={handleDeletePage}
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
        pdfOptions={selectedPdfOptions}
        onChangePdfOptions={setSelectedPdfOptions}
        onClose={() => setIsExportModalOpen(false)}
        onExportFormat={handleExportFormat}
      />

      {/* Standalone GIS Analysis Studio Modal (14 Tools) */}
      {(() => {
        const activeProj = resolveProjectGisData(
          activeMapFrame?.projectId || activeCaseId,
          renderContext
        );
        return (
          <PrintLayoutGisAnalysisModal
            isOpen={isGisAnalysisOpen}
            doc={doc}
            activePageId={resolvedPageId}
            savedCase={activeProj.savedCase}
            subdivisionState={activeProj.state}
            subdivisionResult={activeProj.result}
            activeMapOverlay={activeMapFrame?.gisAnalysisOverlay || null}
            onApplyOverlayToMap={handleApplyOverlayToMap}
            onClearOverlayFromMap={handleClearOverlayFromMap}
            onClose={() => setIsGisAnalysisOpen(false)}
            onInsertElement={handleInsertElement}
            onInsertReportElements={handleInsertReportElements}
            onNotify={onNotify}
          />
        );
      })()}
    </div>
  );
};
