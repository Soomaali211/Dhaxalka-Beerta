import {
  GisStatKey,
  ImageElement,
  LayoutElement,
  LegendElement,
  LegendEntryConfig,
  MapFrameBoundaryClippingConfig,
  MapFrameElement,
  MapFrameExtent,
  MapFrameLayerConfig,
  MetadataElement,
  MetadataKind,
  NorthArrowElement,
  PageOrientation,
  PageSizePreset,
  PageUnit,
  PrintLayoutDocument,
  PrintPageConfig,
  ScaleBarElement,
  ScaleBarUnit,
  ShapeElement,
  ShapeKind,
  StatsElement,
  TableElement,
  TextElement,
} from '../types/printLayout';
import { SavedInheritanceCase } from '../types/inheritance';
import { LandSubdivisionState, SubdivisionComputationResult } from '../types/landSubdivision';
import { safePersistJsonToLocalStorage } from './androidApkBridge';
import { computeUnifiedFarmMetrics } from './unifiedMetrics';

export const PRINT_LAYOUTS_STORAGE_KEY = 'beeraha_print_layouts_v1';

export const ISO_PAGE_MM: Record<Exclude<PageSizePreset, 'custom'>, { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  A3: { w: 297, h: 420 },
  A2: { w: 420, h: 594 },
  A1: { w: 594, h: 841 },
};

export function createDefaultPageConfig(): PrintPageConfig {
  return {
    sizePreset: 'A4',
    orientation: 'portrait',
    unit: 'mm',
    customWidthMm: 210,
    customHeightMm: 297,
    marginsMm: {
      top: 10,
      right: 10,
      bottom: 10,
      left: 10,
    },
    showGrid: false,
    gridSpacingMm: 10,
    showAlignmentGuides: true,
    backgroundColor: '#FFFFFF',
  };
}

export function getPageDimensionsMm(config: PrintPageConfig): { widthMm: number; heightMm: number } {
  let w = config.customWidthMm;
  let h = config.customHeightMm;
  if (config.sizePreset !== 'custom') {
    const preset = ISO_PAGE_MM[config.sizePreset] || ISO_PAGE_MM.A4;
    w = preset.w;
    h = preset.h;
  }
  const safeW = Math.max(40, Number.isFinite(w) ? w : 210);
  const safeH = Math.max(40, Number.isFinite(h) ? h : 297);
  if (config.sizePreset !== 'custom') {
    if (config.orientation === 'landscape') {
      return { widthMm: Math.max(safeW, safeH), heightMm: Math.min(safeW, safeH) };
    }
    return { widthMm: Math.min(safeW, safeH), heightMm: Math.max(safeW, safeH) };
  }
  if (config.orientation === 'landscape' && safeW < safeH) {
    return { widthMm: safeH, heightMm: safeW };
  }
  if (config.orientation === 'portrait' && safeW > safeH) {
    return { widthMm: safeH, heightMm: safeW };
  }
  return { widthMm: safeW, heightMm: safeH };
}

export function mmToUnit(mm: number, unit: PageUnit): number {
  if (unit === 'cm') return +(mm / 10).toFixed(2);
  if (unit === 'in') return +(mm / 25.4).toFixed(3);
  return +mm.toFixed(1);
}

export function unitToMm(val: number, unit: PageUnit): number {
  if (!Number.isFinite(val)) return 0;
  if (unit === 'cm') return val * 10;
  if (unit === 'in') return val * 25.4;
  return val;
}

export function clonePrintLayoutDocument(doc: PrintLayoutDocument): PrintLayoutDocument {
  return JSON.parse(JSON.stringify(doc)) as PrintLayoutDocument;
}

/**
 * Section 3.1: Blank default Print Layout document (A4 Portrait, white background, NO auto-inserted items).
 */
export function createBlankPrintLayoutDocument(
  projectId: string,
  name = 'Nashqad Daabacaad Cusub'
): PrintLayoutDocument {
  const now = new Date().toISOString();
  const pageId = `page_${Date.now().toString(36)}_1`;
  return {
    id: `layout_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    projectId,
    name: name.trim() || 'Nashqad Daabacaad Cusub',
    description: '',
    createdAt: now,
    updatedAt: now,
    pageConfig: createDefaultPageConfig(),
    pages: [{ id: pageId, name: 'Bogga 1' }],
    elements: [],
  };
}

export function createDefaultMapLayers(): MapFrameLayerConfig[] {
  return [
    {
      id: 'boundaries',
      label: 'Xuduudka Beerta',
      visible: true,
      opacity: 1,
      order: 1,
      strokeColor: '#B91C1C',
      fillColor: '#E2E8F0',
      strokeWidth: 0.55,
    },
    {
      id: 'roads',
      label: 'Waddooyinka & Jidadka',
      visible: true,
      opacity: 0.95,
      order: 2,
      strokeColor: '#CBD5E1',
      fillColor: '#E2E8F0',
      strokeWidth: 0.25,
    },
    {
      id: 'blocks',
      label: 'Blocks',
      visible: true,
      opacity: 1,
      order: 3,
      strokeColor: '#1D4ED8',
      fillColor: 'transparent',
      strokeWidth: 0.42,
    },
    {
      id: 'plots',
      label: 'Plots Buuxa',
      visible: true,
      opacity: 0.98,
      order: 4,
      strokeColor: '#475569',
      fillColor: '#FFFFFF',
      strokeWidth: 0.22,
    },
    {
      id: 'half_plots_other',
      label: 'Half Plot Kale (Qayb / Aan Buuxin)',
      visible: true,
      opacity: 0.92,
      order: 5,
      strokeColor: '#DC2626',
      fillColor: '#FECACA',
      strokeWidth: 0.26,
    },
    {
      id: 'half_plots_valid',
      label: 'Half Plot Buuxa (Gudaha Xuduudka)',
      visible: true,
      opacity: 0.96,
      order: 6,
      strokeColor: '#0F766E',
      fillColor: '#CCFBF1',
      strokeWidth: 0.3,
    },
    {
      id: 'special_plots',
      label: 'Aagagga & Plots Gaarka ah',
      visible: true,
      opacity: 0.92,
      order: 7,
      strokeColor: '#7C3AED',
      fillColor: '#C4B5FD',
      strokeWidth: 0.35,
    },
    {
      id: 'wadis',
      label: 'Dooxyada (Wadis)',
      visible: true,
      opacity: 0.95,
      order: 8,
      strokeColor: '#0284C7',
      fillColor: 'transparent',
      strokeWidth: 0.6,
    },
    {
      id: 'extra_layers',
      label: 'Lakabyada Dheeraadka ah',
      visible: true,
      opacity: 0.85,
      order: 9,
      strokeColor: '#F59E0B',
      fillColor: '#FDE68A',
      strokeWidth: 0.35,
    },
  ];
}

/**
 * Ensures older saved MapFrame layers smoothly gain separated `half_plots_valid` & `half_plots_other` layers
 * without losing user visibility/opacity/color/order preferences.
 */
export function normalizeMapLayers(
  layers?: MapFrameLayerConfig[] | null
): MapFrameLayerConfig[] {
  const defaults = createDefaultMapLayers();
  if (!Array.isArray(layers) || layers.length === 0) return defaults;

  const byId = new Map<string, MapFrameLayerConfig>();
  layers.forEach((l) => {
    if (l && typeof l.id === 'string') {
      byId.set(l.id, { ...l });
    }
  });

  const plotsLayer = byId.get('plots');
  const upgraded: MapFrameLayerConfig[] = [...layers]
    .filter((l): l is MapFrameLayerConfig => Boolean(l && typeof l.id === 'string'))
    .map((l) =>
      l.id === 'plots' && l.label === 'Plots & Half-Plots'
        ? { ...l, label: 'Plots Buuxa' }
        : { ...l }
    );

  const missingDefaults = defaults.filter((d) => !byId.has(d.id));
  if (missingDefaults.length === 0) {
    return upgraded;
  }

  // Insert newly introduced half-plot layers right after `plots` if present, inheriting `plots` visibility
  const result: MapFrameLayerConfig[] = [];
  let insertedHalves = false;
  for (const item of upgraded.sort((a, b) => a.order - b.order)) {
    result.push(item);
    if (item.id === 'plots' && !insertedHalves) {
      insertedHalves = true;
      for (const m of missingDefaults) {
        if (m.id === 'half_plots_other' || m.id === 'half_plots_valid') {
          result.push({
            ...m,
            visible: plotsLayer ? plotsLayer.visible : m.visible,
          });
        }
      }
    }
  }
  for (const m of missingDefaults) {
    if (!result.some((r) => r.id === m.id)) {
      result.push({ ...m });
    }
  }
  return result.map((l, idx) => ({ ...l, order: idx + 1 }));
}

export function computeInitialMapExtentForFrame(
  subdivisionResult: SubdivisionComputationResult | null,
  frameWidthMm: number,
  frameHeightMm: number
): MapFrameExtent | null {
  if (!subdivisionResult) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const visit = (pt: [number, number]) => {
    if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return;
    if (pt[0] < minX) minX = pt[0];
    if (pt[1] < minY) minY = pt[1];
    if (pt[0] > maxX) maxX = pt[0];
    if (pt[1] > maxY) maxY = pt[1];
  };

  subdivisionResult.bring.forEach(visit);
  subdivisionResult.blocks.forEach((b) => b.rect.forEach(visit));
  subdivisionResult.plots.forEach((p) => p.rect.forEach(visit));

  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) {
    return null;
  }

  const rawW = Math.max(10, maxX - minX);
  const rawH = Math.max(10, maxY - minY);
  const padFactor = 1.08;
  const paddedW = rawW * padFactor;
  const paddedH = rawH * padFactor;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const frameAspect = Math.max(0.1, frameWidthMm / Math.max(1, frameHeightMm));
  const dataAspect = paddedW / paddedH;

  let finalW = paddedW;
  let finalH = paddedH;
  if (dataAspect > frameAspect) {
    finalH = paddedW / frameAspect;
  } else {
    finalW = paddedH * frameAspect;
  }

  return {
    minX: cx - finalW / 2,
    maxX: cx + finalW / 2,
    minY: cy - finalH / 2,
    maxY: cy + finalH / 2,
  };
}

/**
 * Adjusts map extent when frame aspect changes or user zooms/pans inside a MapFrame.
 */
export function fitExtentAspectToFrame(
  extent: MapFrameExtent,
  frameWidthMm: number,
  frameHeightMm: number
): MapFrameExtent {
  const cx = (extent.minX + extent.maxX) / 2;
  const cy = (extent.minY + extent.maxY) / 2;
  const spanX = Math.max(5, extent.maxX - extent.minX);
  const spanY = Math.max(5, extent.maxY - extent.minY);
  const aspect = Math.max(0.1, frameWidthMm / Math.max(1, frameHeightMm));
  const curAspect = spanX / spanY;
  let nextW = spanX;
  let nextH = spanY;
  if (Math.abs(curAspect - aspect) > 0.005) {
    if (curAspect > aspect) {
      nextH = spanX / aspect;
    } else {
      nextW = spanY * aspect;
    }
  }
  return {
    minX: cx - nextW / 2,
    maxX: cx + nextW / 2,
    minY: cy - nextH / 2,
    maxY: cy + nextH / 2,
  };
}

export function zoomMapExtent(
  extent: MapFrameExtent,
  factor: number,
  frameWidthMm: number,
  frameHeightMm: number
): MapFrameExtent {
  const cx = (extent.minX + extent.maxX) / 2;
  const cy = (extent.minY + extent.maxY) / 2;
  const curW = Math.max(5, extent.maxX - extent.minX);
  const nextW = Math.max(8, Math.min(500000, curW / Math.max(0.1, factor)));
  const aspect = Math.max(0.1, frameWidthMm / Math.max(1, frameHeightMm));
  const nextH = nextW / aspect;
  return {
    minX: cx - nextW / 2,
    maxX: cx + nextW / 2,
    minY: cy - nextH / 2,
    maxY: cy + nextH / 2,
  };
}

export function panMapExtentByMmDelta(
  extent: MapFrameExtent,
  deltaMmX: number,
  deltaMmY: number,
  frameWidthMm: number,
  frameHeightMm: number
): MapFrameExtent {
  const metersPerMmX = (extent.maxX - extent.minX) / Math.max(1, frameWidthMm);
  const metersPerMmY = (extent.maxY - extent.minY) / Math.max(1, frameHeightMm);
  const shiftX = -deltaMmX * metersPerMmX;
  const shiftY = deltaMmY * metersPerMmY;
  return {
    minX: extent.minX + shiftX,
    maxX: extent.maxX + shiftX,
    minY: extent.minY + shiftY,
    maxY: extent.maxY + shiftY,
  };
}

export function computeMapScaleDenominator(mapFrame: MapFrameElement): number {
  if (!mapFrame.extent || mapFrame.widthMm <= 0) return 1000;
  const spanMeters = Math.max(1, mapFrame.extent.maxX - mapFrame.extent.minX);
  const frameWidthMeters = mapFrame.widthMm / 1000;
  return Math.max(1, Math.round(spanMeters / frameWidthMeters));
}

export interface ComputedScaleBarResult {
  segmentCount: number;
  segmentLengthUnits: number;
  segmentWidthMm: number;
  totalWidthMm: number;
  unitLabel: string;
  scaleDenominator: number;
  labels: string[];
}

export function computeScaleBarMetrics(
  scaleBar: ScaleBarElement,
  linkedMapFrame: MapFrameElement | null
): ComputedScaleBarResult {
  const segCount = Math.max(2, Math.min(6, Math.round(scaleBar.segmentCount || 4)));
  const unitFactorFromMeters =
    scaleBar.units === 'km' ? 0.001 : scaleBar.units === 'ft' ? 3.28084 : 1;
  const unitLabel = scaleBar.units;

  let metersPerMm = 1; // fallback 1:1000
  let scaleDenominator = 1000;
  if (linkedMapFrame && linkedMapFrame.extent && linkedMapFrame.widthMm > 0) {
    const spanMeters = Math.max(1, linkedMapFrame.extent.maxX - linkedMapFrame.extent.minX);
    metersPerMm = spanMeters / linkedMapFrame.widthMm;
    scaleDenominator = Math.max(1, Math.round((spanMeters * 1000) / linkedMapFrame.widthMm));
  }

  const maxBarWidthMm = Math.max(15, scaleBar.widthMm - 10);
  let segmentLengthUnits = Math.max(0.01, scaleBar.manualSegmentLengthUnits || 25);

  if (scaleBar.autoSyncScale) {
    const targetSegWidthMm = maxBarWidthMm / segCount;
    const rawMetersPerSeg = targetSegWidthMm * metersPerMm;
    const rawUnitsPerSeg = rawMetersPerSeg * unitFactorFromMeters;
    const exp = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, rawUnitsPerSeg))));
    const norm = rawUnitsPerSeg / exp;
    const niceNorm = norm >= 5 ? 5 : norm >= 2 ? 2 : 1;
    segmentLengthUnits = +(niceNorm * exp).toFixed(4);
  }

  const metersPerSeg = segmentLengthUnits / unitFactorFromMeters;
  let segmentWidthMm = metersPerSeg / Math.max(1e-6, metersPerMm);
  if (segmentWidthMm * segCount > maxBarWidthMm && scaleBar.autoSyncScale) {
    // Drop to smaller nice step if rounding pushed slightly wider than element box
    segmentLengthUnits = +(segmentLengthUnits / 2).toFixed(4);
    segmentWidthMm = (segmentLengthUnits / unitFactorFromMeters) / Math.max(1e-6, metersPerMm);
  }
  segmentWidthMm = Math.max(3, Math.min(maxBarWidthMm / segCount, segmentWidthMm));

  const labels: string[] = [];
  for (let i = 0; i <= segCount; i++) {
    const v = +(i * segmentLengthUnits).toFixed(scaleBar.units === 'km' ? 2 : 0);
    labels.push(i === segCount ? `${v} ${unitLabel}` : `${v}`);
  }

  return {
    segmentCount: segCount,
    segmentLengthUnits,
    segmentWidthMm,
    totalWidthMm: segmentWidthMm * segCount,
    unitLabel,
    scaleDenominator,
    labels,
  };
}

export function syncLegendEntriesWithMap(
  mapFrame: MapFrameElement | null,
  existingEntries: LegendEntryConfig[]
): LegendEntryConfig[] {
  if (!mapFrame) return existingEntries;
  const visibleLayers = normalizeMapLayers(mapFrame.layers)
    .filter((l) => l.visible)
    .sort((a, b) => a.order - b.order);

  const byKey = new globalThis.Map<string, LegendEntryConfig>(
    existingEntries.map((e) => [e.layerKey, e])
  );

  return visibleLayers.map((layer) => {
    const prev = byKey.get(layer.id);
    const symbolType =
      layer.id === 'wadis' || layer.id === 'roads'
        ? 'line'
        : layer.id === 'half_plots_other'
        ? 'hatch'
        : 'polygon';
    return {
      id: prev?.id || `leg_${layer.id}`,
      layerKey: layer.id,
      label: prev?.label || layer.label,
      color: layer.fillColor && layer.fillColor !== 'transparent' ? layer.fillColor : layer.strokeColor || '#22C55E',
      strokeColor: layer.strokeColor || '#0F172A',
      symbolType,
      visible: prev ? prev.visible : true,
      count: prev?.count,
    };
  });
}

function nextZIndex(elements: LayoutElement[], pageId: string): number {
  const onPage = elements.filter((el) => el.pageId === pageId);
  if (onPage.length === 0) return 1;
  return Math.max(...onPage.map((e) => e.zIndex || 1)) + 1;
}

export function createDefaultMapBoundaryClipping(): MapFrameBoundaryClippingConfig {
  return {
    blocks: false,
    plots: false,
    halfPlots: false,
    roads: false,
  };
}

export function normalizeMapBoundaryClipping(
  raw?: Partial<MapFrameBoundaryClippingConfig> | null
): MapFrameBoundaryClippingConfig {
  return {
    blocks: Boolean(raw?.blocks),
    plots: Boolean(raw?.plots),
    halfPlots: Boolean(raw?.halfPlots),
    roads: Boolean(raw?.roads),
  };
}

export function createMapFrameElement(params: {
  pageId: string;
  projectId: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  subdivisionResult: SubdivisionComputationResult | null;
  existingElements: LayoutElement[];
  name?: string;
}): MapFrameElement {
  const mapCount = params.existingElements.filter((e) => e.type === 'map').length + 1;
  const w = Math.max(25, +params.widthMm.toFixed(1));
  const h = Math.max(25, +params.heightMm.toFixed(1));
  return {
    id: `el_map_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    pageId: params.pageId,
    type: 'map',
    name: params.name || `Khariidad ${mapCount}`,
    xMm: +params.xMm.toFixed(1),
    yMm: +params.yMm.toFixed(1),
    widthMm: w,
    heightMm: h,
    rotationDeg: 0,
    zIndex: nextZIndex(params.existingElements, params.pageId),
    visible: true,
    opacity: 1,
    backgroundColor: '#FFFFFF',
    borderColor: '#0F172A',
    borderWidthMm: 0.4,
    projectId: params.projectId,
    basemap: 'none', // Section 3.4: Optional background map; do not force satellite imagery
    layers: createDefaultMapLayers(),
    labels: {
      showBlockIds: true,
      showPlotIds: true,
      showOtherLabels: true,
      fontFamily: 'Plus Jakarta Sans',
      blockFontSizePx: 8,
      plotFontSizePx: 5.5,
      textColor: '#0F172A',
      haloColor: '#FFFFFF',
      textAlign: 'center',
      placement: 'centroid',
    },
    extent: computeInitialMapExtentForFrame(params.subdivisionResult, w, h),
    mapRotationDeg: 0,
    showNeatlineCoords: false,
    coordFormat: 'utm',
    gridIntervalM: 100,
    showMapGrid: false,
    boundaryClipping: createDefaultMapBoundaryClipping(),
  };
}

export function createLegendElement(params: {
  pageId: string;
  linkedMapFrame: MapFrameElement | null;
  existingElements: LayoutElement[];
}): LegendElement {
  const entries = syncLegendEntriesWithMap(params.linkedMapFrame, []);
  return {
    id: `el_legend_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    pageId: params.pageId,
    type: 'legend',
    name: 'Legend',
    xMm: 140,
    yMm: 205,
    widthMm: 56,
    heightMm: Math.max(36, 16 + entries.length * 7),
    rotationDeg: 0,
    zIndex: nextZIndex(params.existingElements, params.pageId),
    visible: true,
    opacity: 1,
    backgroundColor: '#FFFFFF',
    borderColor: '#0F172A',
    borderWidthMm: 0.35,
    linkedMapFrameId: params.linkedMapFrame?.id || null,
    autoSyncWithMap: true,
    title: 'Fure (Legend)',
    titleFontSizePt: 10,
    itemFontSizePt: 8,
    fontFamily: 'Plus Jakarta Sans',
    textColor: '#0F172A',
    columns: 1,
    showCounts: true,
    entries,
  };
}

export function createNorthArrowElement(params: {
  pageId: string;
  linkedMapFrame: MapFrameElement | null;
  existingElements: LayoutElement[];
}): NorthArrowElement {
  return {
    id: `el_north_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    pageId: params.pageId,
    type: 'north_arrow',
    name: 'Waqooyi (North)',
    xMm: 176,
    yMm: 18,
    widthMm: 18,
    heightMm: 24,
    rotationDeg: params.linkedMapFrame?.mapRotationDeg || 0,
    zIndex: nextZIndex(params.existingElements, params.pageId),
    visible: true,
    opacity: 1,
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    borderWidthMm: 0,
    style: 'classic',
    color: '#0F172A',
    secondaryColor: '#FFFFFF',
    linkedMapFrameId: params.linkedMapFrame?.id || null,
  };
}

export function createScaleBarElement(params: {
  pageId: string;
  linkedMapFrame: MapFrameElement | null;
  existingElements: LayoutElement[];
}): ScaleBarElement {
  return {
    id: `el_scale_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    pageId: params.pageId,
    type: 'scale_bar',
    name: 'Scale Bar',
    xMm: 16,
    yMm: 266,
    widthMm: 70,
    heightMm: 16,
    rotationDeg: 0,
    zIndex: nextZIndex(params.existingElements, params.pageId),
    visible: true,
    opacity: 1,
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderColor: '#CBD5E1',
    borderWidthMm: 0.2,
    linkedMapFrameId: params.linkedMapFrame?.id || null,
    autoSyncScale: true,
    units: 'm' as ScaleBarUnit,
    segmentCount: 4,
    manualSegmentLengthUnits: 25,
    barStyle: 'alternating',
    fontSizePt: 7.5,
    color: '#0F172A',
    showRatioLabel: true,
  };
}

export function createStatsElement(params: {
  pageId: string;
  linkedMapFrame: MapFrameElement | null;
  existingElements: LayoutElement[];
  selectedStatKeys?: GisStatKey[];
}): StatsElement {
  return {
    id: `el_stats_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    pageId: params.pageId,
    type: 'stats',
    name: 'Xogta Beerta',
    xMm: 16,
    yMm: 205,
    widthMm: 78,
    heightMm: 52,
    rotationDeg: 0,
    zIndex: nextZIndex(params.existingElements, params.pageId),
    visible: true,
    opacity: 1,
    backgroundColor: '#FFFFFF',
    borderColor: '#0F172A',
    borderWidthMm: 0.35,
    title: 'Xogta & Tirakoobka GIS',
    linkedMapFrameId: params.linkedMapFrame?.id || null,
    selectedStatKeys: params.selectedStatKeys || [
      'total_blocks',
      'total_plots',
      'half_plots',
      'boundary_area',
      'plots_area',
    ],
    fontSizePt: 8,
    fontFamily: 'Plus Jakarta Sans',
    textColor: '#0F172A',
  };
}

export function createTextElement(params: {
  pageId: string;
  existingElements: LayoutElement[];
  text?: string;
}): TextElement {
  return {
    id: `el_text_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    pageId: params.pageId,
    type: 'text',
    name: 'Qoraal',
    xMm: 20,
    yMm: 20,
    widthMm: 80,
    heightMm: 14,
    rotationDeg: 0,
    zIndex: nextZIndex(params.existingElements, params.pageId),
    visible: true,
    opacity: 1,
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    borderWidthMm: 0,
    text: params.text || 'Qoraal Cusub',
    fontSizePt: 11,
    fontFamily: 'Plus Jakarta Sans',
    fontWeight: 'bold',
    fontStyle: 'normal',
    textColor: '#0F172A',
    textAlign: 'left',
  };
}

export function createMetadataElement(params: {
  pageId: string;
  existingElements: LayoutElement[];
  metaKind: MetadataKind;
  defaultText: string;
}): MetadataElement {
  const isTitle = params.metaKind === 'page_title';
  const isFooter = params.metaKind === 'footer';
  return {
    id: `el_meta_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    pageId: params.pageId,
    type: 'metadata',
    name:
      params.metaKind === 'page_title'
        ? 'Cinwaanka Bogga'
        : params.metaKind === 'footer'
        ? 'Hoosta (Footer)'
        : params.metaKind === 'date'
        ? 'Taariikhda'
        : 'Goobta (Location)',
    xMm: isTitle ? 15 : 15,
    yMm: isTitle ? 12 : isFooter ? 278 : params.metaKind === 'date' ? 24 : 32,
    widthMm: isTitle || isFooter ? 180 : 75,
    heightMm: isTitle ? 14 : 10,
    rotationDeg: 0,
    zIndex: nextZIndex(params.existingElements, params.pageId),
    visible: true,
    opacity: 1,
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    borderWidthMm: 0,
    metaKind: params.metaKind,
    text: params.defaultText,
    autoValue: params.metaKind === 'date',
    fontSizePt: isTitle ? 16 : 9,
    fontFamily: 'Plus Jakarta Sans',
    textColor: '#0F172A',
    textAlign: isTitle ? 'center' : 'left',
  };
}

export function createImageElement(params: {
  pageId: string;
  existingElements: LayoutElement[];
  srcDataUrl: string;
  alt: string;
  isLogo?: boolean;
}): ImageElement {
  return {
    id: `el_img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    pageId: params.pageId,
    type: 'image',
    name: params.isLogo ? 'Logo' : params.alt || 'Sawir',
    xMm: 16,
    yMm: 16,
    widthMm: params.isLogo ? 28 : 48,
    heightMm: params.isLogo ? 28 : 36,
    rotationDeg: 0,
    zIndex: nextZIndex(params.existingElements, params.pageId),
    visible: true,
    opacity: 1,
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    borderWidthMm: 0,
    srcDataUrl: params.srcDataUrl,
    alt: params.alt || 'Sawir',
    objectFit: 'contain',
    isLogo: params.isLogo,
  };
}

export function createShapeElement(params: {
  pageId: string;
  existingElements: LayoutElement[];
  shapeKind: ShapeKind;
}): ShapeElement {
  return {
    id: `el_shape_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    pageId: params.pageId,
    type: 'shape',
    name:
      params.shapeKind === 'circle'
        ? 'Goobo'
        : params.shapeKind === 'line'
        ? 'Xariiq'
        : 'Afar-gees',
    xMm: 25,
    yMm: 25,
    widthMm: params.shapeKind === 'line' ? 80 : 45,
    heightMm: params.shapeKind === 'line' ? 6 : 30,
    rotationDeg: 0,
    zIndex: nextZIndex(params.existingElements, params.pageId),
    visible: true,
    opacity: 1,
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    borderWidthMm: 0,
    shapeKind: params.shapeKind,
    fillColor: params.shapeKind === 'line' ? 'transparent' : 'rgba(34, 197, 94, 0.12)',
    strokeColor: '#0F172A',
    strokeWidthMm: 0.6,
    cornerRadiusMm: 0,
  };
}

export function createTableElement(params: {
  pageId: string;
  existingElements: LayoutElement[];
  subdivisionResult: SubdivisionComputationResult | null;
}): TableElement {
  const subRes = params.subdivisionResult;
  const hasBlocks = Boolean(subRes && subRes.blocks.length > 0);
  const headers = hasBlocks
    ? ['Block', 'Plots Buuxa', 'Bedka (m²)']
    : ['Shay', 'Qayb', 'Cabbir'];
  const rows = hasBlocks && subRes
    ? subRes.blocks.slice(0, 8).map((b) => [
        b.id,
        String(b.nf),
        String(Math.round(b.insideBlockAreaSqM ?? b.calculatedAreaSqM ?? 0)),
      ])
    : [
        ['1', 'Xog 1', '—'],
        ['2', 'Xog 2', '—'],
      ];

  return {
    id: `el_table_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    pageId: params.pageId,
    type: 'table',
    name: hasBlocks ? 'Jadwalka Blocks' : 'Jadwal',
    xMm: 16,
    yMm: 205,
    widthMm: 105,
    heightMm: Math.min(72, 14 + rows.length * 6),
    rotationDeg: 0,
    zIndex: nextZIndex(params.existingElements, params.pageId),
    visible: true,
    opacity: 1,
    backgroundColor: '#FFFFFF',
    borderColor: '#0F172A',
    borderWidthMm: 0.35,
    title: hasBlocks ? 'Jadwalka Blocks-ka' : 'Jadwal',
    sourceMode: hasBlocks ? 'gis_blocks' : 'manual',
    headers,
    rows,
    headerBgColor: '#0F172A',
    headerTextColor: '#FFFFFF',
    cellTextColor: '#0F172A',
    gridColor: '#CBD5E1',
    fontSizePt: 7.5,
  };
}

/* ============================================================================
 * Persistence CRUD for Print Layouts (Separated from Geographic Projects!)
 * ============================================================================ */

export function hydratePrintLayoutDocument(raw: unknown): PrintLayoutDocument | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || typeof obj.projectId !== 'string') return null;
  const defPageCfg = createDefaultPageConfig();
  const rawCfg = (obj.pageConfig || {}) as Partial<PrintPageConfig>;
  const pages = Array.isArray(obj.pages) && obj.pages.length > 0
    ? obj.pages
        .filter((p): p is { id: string; name: string } => Boolean(p && typeof p === 'object' && typeof (p as { id?: unknown }).id === 'string'))
        .map((p, idx) => ({ id: p.id, name: p.name || `Bogga ${idx + 1}` }))
    : [{ id: `page_${obj.id}_1`, name: 'Bogga 1' }];

  return {
    id: obj.id,
    projectId: obj.projectId,
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : 'Layout',
    description: typeof obj.description === 'string' ? obj.description : '',
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    pageConfig: {
      ...defPageCfg,
      ...rawCfg,
      marginsMm: {
        ...defPageCfg.marginsMm,
        ...(rawCfg.marginsMm || {}),
      },
    },
    pages,
    elements: Array.isArray(obj.elements)
      ? (obj.elements as LayoutElement[]).map((el) =>
          el && el.type === 'map'
            ? {
                ...el,
                layers: normalizeMapLayers((el as MapFrameElement).layers),
                boundaryClipping: normalizeMapBoundaryClipping(
                  (el as MapFrameElement).boundaryClipping
                ),
              }
            : el
        )
      : [],
  };
}

export interface AutomaticMapLayoutBuildParams {
  doc: PrintLayoutDocument;
  pageId: string;
  projectId: string;
  savedCase: SavedInheritanceCase | null;
  subdivisionState: LandSubdivisionState;
  subdivisionResult: SubdivisionComputationResult | null;
}

export interface AutomaticMapLayoutBuildResult {
  elements: LayoutElement[];
  mapFrameId: string;
}

function chooseNiceGridIntervalM(extent: MapFrameExtent | null): number {
  if (!extent) return 100;
  const maxSpan = Math.max(extent.maxX - extent.minX, extent.maxY - extent.minY);
  if (maxSpan <= 160) return 25;
  if (maxSpan <= 360) return 50;
  if (maxSpan <= 900) return 100;
  if (maxSpan <= 2200) return 250;
  return 500;
}

/**
 * Automatically builds a complete, balanced, non-overlapping cartographic layout for the active page
 * with Map Frame (neatline coords + UTM grid + separated valid vs other half plots), Title, Date/Location,
 * North Arrow, Scale Bar, Auto-synced Legend with counts, GIS Summary Stats, Blocks Table, and Footer.
 */
export function buildAutomaticPrintLayoutElements(
  params: AutomaticMapLayoutBuildParams
): AutomaticMapLayoutBuildResult {
  const { doc, pageId, projectId, savedCase, subdivisionState, subdivisionResult } = params;
  const { widthMm: pageW, heightMm: pageH } = getPageDimensionsMm(doc.pageConfig);
  const m = doc.pageConfig.marginsMm;
  const innerX = Math.max(2, m.left);
  const innerY = Math.max(2, m.top);
  const innerW = Math.max(60, pageW - innerX - Math.max(2, m.right));
  const innerH = Math.max(80, pageH - innerY - Math.max(2, m.bottom));
  const isLandscape = innerW > innerH;

  const round1 = (v: number) => +v.toFixed(1);
  const metrics = computeUnifiedFarmMetrics(
    subdivisionState,
    subdivisionResult,
    Boolean(subdivisionResult)
  );
  const hasBlocks = Boolean(
    subdivisionResult &&
      subdivisionResult.blocks.some((b) => b.id !== '__IMPORTED_PLOTS__' && b.rect.length >= 3)
  );

  const scalePt = Math.max(0.85, Math.min(1.25, Math.min(pageW, pageH) / 210));
  const titleH = round1(8.5 * scalePt);
  const metaRowH = round1(5.8 * scalePt);
  const footerH = round1(6.2 * scalePt);
  const footerY = round1(innerY + innerH - footerH);

  // Header metadata elements
  const titleText =
    savedCase?.caseName?.trim() || doc.name?.trim() || 'Khariidadda Qaybinta Beerta (GIS Map)';
  const refNum = savedCase?.referenceNumber ? ` · Tixraac: ${savedCase.referenceNumber}` : '';

  const titleEl: MetadataElement = {
    ...createMetadataElement({
      pageId,
      existingElements: [],
      metaKind: 'page_title',
      defaultText: titleText,
    }),
    xMm: round1(innerX),
    yMm: round1(innerY),
    widthMm: round1(innerW),
    heightMm: titleH,
    zIndex: 1,
    fontSizePt: round1(14 * scalePt),
    textAlign: 'center',
    autoValue: false,
  };

  let locationDefault =
    savedCase?.linkedGeometrySourceLabel ||
    subdivisionState.boundaryItems?.[subdivisionState.selectedBoundaryIndex]?.name ||
    'Goobta Mashruuca';
  if (subdivisionResult && subdivisionResult.bring.length > 0) {
    const ll = subdivisionResult.inv(subdivisionResult.bring[0]);
    locationDefault = `${ll[1].toFixed(4)}°N, ${ll[0].toFixed(4)}°E (UTM ${subdivisionResult.zone}${subdivisionResult.south ? 'S' : 'N'})`;
  }

  const metaRowY = round1(innerY + titleH + 0.8);
  const locationEl: MetadataElement = {
    ...createMetadataElement({
      pageId,
      existingElements: [titleEl],
      metaKind: 'location',
      defaultText: locationDefault,
    }),
    xMm: round1(innerX),
    yMm: metaRowY,
    widthMm: round1(innerW * 0.66),
    heightMm: metaRowH,
    zIndex: 2,
    fontSizePt: round1(8 * scalePt),
    textAlign: 'left',
    autoValue: true,
    textColor: '#334155',
  };

  const dateEl: MetadataElement = {
    ...createMetadataElement({
      pageId,
      existingElements: [titleEl, locationEl],
      metaKind: 'date',
      defaultText: new Date().toISOString().slice(0, 10),
    }),
    xMm: round1(innerX + innerW * 0.68),
    yMm: metaRowY,
    widthMm: round1(innerW * 0.32),
    heightMm: metaRowH,
    zIndex: 3,
    fontSizePt: round1(8 * scalePt),
    textAlign: 'right',
    autoValue: true,
    textColor: '#334155',
  };

  const bodyTop = round1(metaRowY + metaRowH + 1.5);
  const bodyBottom = round1(footerY - 1.5);
  const bodyH = Math.max(45, bodyBottom - bodyTop);

  // Reserve neatline tick label space outside the map frame so ticks never overlap neighboring panels
  const neatLeftPad = 11.5;
  const neatTopPad = 5.2;
  const neatBottomPad = 5.8;
  const neatRightPad = 1.5;

  let mapX = 0;
  let mapY = 0;
  let mapW = 0;
  let mapH = 0;
  let scaleX = 0;
  let scaleY = 0;
  let scaleW = 0;
  let scaleH = 0;
  let crsNoteX = 0;
  let crsNoteY = 0;
  let crsNoteW = 0;
  let crsNoteH = 0;
  let legendX = 0;
  let legendY = 0;
  let legendW = 0;
  let legendH = 0;
  let statsX = 0;
  let statsY = 0;
  let statsW = 0;
  let statsH = 0;
  let tableX = 0;
  let tableY = 0;
  let tableW = 0;
  let tableH = 0;

  if (isLandscape) {
    const colGap = 3.5;
    const leftAreaW = round1(innerW * 0.65);
    const rightColX = round1(innerX + leftAreaW + colGap);
    const rightColW = round1(innerW - leftAreaW - colGap);
    const bottomBarH = round1(14 * scalePt);

    mapX = round1(innerX + neatLeftPad);
    mapY = round1(bodyTop + neatTopPad);
    mapW = round1(Math.max(40, leftAreaW - neatLeftPad - neatRightPad));
    mapH = round1(Math.max(40, bodyH - neatTopPad - neatBottomPad - bottomBarH - 2));

    scaleX = round1(innerX);
    scaleY = round1(mapY + mapH + neatBottomPad + 1.5);
    scaleW = round1(Math.min(82, leftAreaW * 0.52));
    scaleH = bottomBarH;

    crsNoteX = round1(scaleX + scaleW + 2.5);
    crsNoteY = scaleY;
    crsNoteW = round1(Math.max(25, leftAreaW - scaleW - 2.5));
    crsNoteH = bottomBarH;

    const stackGap = 2.5;
    if (hasBlocks) {
      legendH = round1(bodyH * 0.38);
      statsH = round1(bodyH * 0.34);
      tableH = round1(Math.max(20, bodyH - legendH - statsH - stackGap * 2));
    } else {
      legendH = round1(bodyH * 0.52);
      statsH = round1(Math.max(22, bodyH - legendH - stackGap));
    }

    legendX = rightColX;
    legendY = round1(bodyTop);
    legendW = rightColW;

    statsX = rightColX;
    statsY = round1(legendY + legendH + stackGap);
    statsW = rightColW;

    tableX = rightColX;
    tableY = round1(statsY + statsH + stackGap);
    tableW = rightColW;
  } else {
    // Portrait layout
    const rowGap = 2.5;
    const scaleStripH = round1(13.5 * scalePt);
    const infoBoxH = round1(Math.max(54, bodyH * 0.34));
    const mapSlotH = round1(Math.max(48, bodyH - infoBoxH - scaleStripH - rowGap * 2));

    mapX = round1(innerX + neatLeftPad);
    mapY = round1(bodyTop + neatTopPad);
    mapW = round1(Math.max(45, innerW - neatLeftPad - neatRightPad));
    mapH = round1(Math.max(38, mapSlotH - neatTopPad - neatBottomPad));

    scaleX = round1(innerX);
    scaleY = round1(mapY + mapH + neatBottomPad + 1.5);
    scaleW = round1(Math.min(86, innerW * 0.50));
    scaleH = scaleStripH;

    crsNoteX = round1(scaleX + scaleW + 2.5);
    crsNoteY = scaleY;
    crsNoteW = round1(Math.max(30, innerW - scaleW - 2.5));
    crsNoteH = scaleStripH;

    const infoY = round1(scaleY + scaleStripH + rowGap);
    const actualInfoH = round1(Math.max(36, bodyBottom - infoY));
    const colGap = 3.0;

    legendX = round1(innerX);
    legendY = infoY;
    legendW = round1(innerW * 0.45);
    legendH = actualInfoH;

    const rightX = round1(legendX + legendW + colGap);
    const rightW = round1(innerW - legendW - colGap);
    if (hasBlocks) {
      statsH = round1(actualInfoH * 0.54);
      tableH = round1(Math.max(18, actualInfoH - statsH - 2.0));
      statsX = rightX;
      statsY = infoY;
      statsW = rightW;
      tableX = rightX;
      tableY = round1(statsY + statsH + 2.0);
      tableW = rightW;
    } else {
      statsX = rightX;
      statsY = infoY;
      statsW = rightW;
      statsH = actualInfoH;
    }
  }

  const baseMap = createMapFrameElement({
    pageId,
    projectId,
    xMm: mapX,
    yMm: mapY,
    widthMm: mapW,
    heightMm: mapH,
    subdivisionResult,
    existingElements: [titleEl, locationEl, dateEl],
    name: savedCase?.caseName ? `Khariidad · ${savedCase.caseName}` : 'Khariidad Toos ah',
  });
  const gridInterval = chooseNiceGridIntervalM(baseMap.extent);
  const mapFrame: MapFrameElement = {
    ...baseMap,
    showNeatlineCoords: true,
    coordFormat: 'utm',
    showMapGrid: true,
    gridIntervalM: gridInterval,
    layers: createDefaultMapLayers(),
    labels: {
      ...baseMap.labels,
      showBlockIds: true,
      showPlotIds: true,
      showOtherLabels: true,
      blockFontSizePx: Math.round(7.5 * scalePt),
      plotFontSizePx: Math.round(5.0 * scalePt),
    },
  };

  // North Arrow tucked neatly inside top-right corner of the Map Frame
  const naW = round1(Math.max(11, Math.min(16, mapW * 0.10)));
  const naH = round1(naW * 1.32);
  const northArrow: NorthArrowElement = {
    ...createNorthArrowElement({
      pageId,
      linkedMapFrame: mapFrame,
      existingElements: [titleEl, locationEl, dateEl, mapFrame],
    }),
    xMm: round1(mapX + mapW - naW - 2.5),
    yMm: round1(mapY + 2.5),
    widthMm: naW,
    heightMm: naH,
    zIndex: mapFrame.zIndex + 2,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderColor: '#CBD5E1',
    borderWidthMm: 0.25,
    style: 'compass',
  };

  const scaleBar: ScaleBarElement = {
    ...createScaleBarElement({
      pageId,
      linkedMapFrame: mapFrame,
      existingElements: [titleEl, locationEl, dateEl, mapFrame, northArrow],
    }),
    xMm: scaleX,
    yMm: scaleY,
    widthMm: scaleW,
    heightMm: scaleH,
    zIndex: mapFrame.zIndex + 3,
    autoSyncScale: true,
    showRatioLabel: true,
    fontSizePt: round1(7.2 * scalePt),
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
    borderWidthMm: 0.25,
  };

  const crsLabel = subdivisionResult
    ? `EPSG:${subdivisionResult.epsg} (UTM ${subdivisionResult.zone}${subdivisionResult.south ? 'S' : 'N'})`
    : 'WGS84 / UTM';
  const summaryNoteText = `${crsLabel} · ${metrics.blocksCount} Block · ${metrics.fullPlotsCount} Plots Buuxa · ${metrics.halfPlotsCount} Half Plot Buuxa`;
  const crsNoteEl: TextElement = {
    ...createTextElement({
      pageId,
      existingElements: [titleEl, locationEl, dateEl, mapFrame, northArrow, scaleBar],
      text: summaryNoteText,
    }),
    name: 'Faahfaahinta CRS & Tirakoob',
    xMm: crsNoteX,
    yMm: crsNoteY,
    widthMm: crsNoteW,
    heightMm: crsNoteH,
    zIndex: mapFrame.zIndex + 4,
    fontSizePt: round1(7.5 * scalePt),
    fontWeight: 'bold',
    textAlign: 'left',
    textColor: '#1E293B',
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
    borderWidthMm: 0.25,
  };

  const legendEl: LegendElement = {
    ...createLegendElement({
      pageId,
      linkedMapFrame: mapFrame,
      existingElements: [titleEl, locationEl, dateEl, mapFrame, northArrow, scaleBar, crsNoteEl],
    }),
    xMm: legendX,
    yMm: legendY,
    widthMm: legendW,
    heightMm: legendH,
    zIndex: mapFrame.zIndex + 5,
    autoSyncWithMap: true,
    showCounts: true,
    columns: legendW >= 92 ? 2 : 1,
    titleFontSizePt: round1(9 * scalePt),
    itemFontSizePt: round1(7.2 * scalePt),
  };

  const allStatsKeys: GisStatKey[] = [
    'total_blocks',
    'total_plots',
    'half_plots',
    'boundary_area',
    'plots_area',
    'divisible_area',
    'plot_dimensions',
    'road_width',
    'excluded_plots',
  ];
  const statsEl: StatsElement = {
    ...createStatsElement({
      pageId,
      linkedMapFrame: mapFrame,
      existingElements: [titleEl, locationEl, dateEl, mapFrame, northArrow, scaleBar, crsNoteEl, legendEl],
      selectedStatKeys: allStatsKeys,
    }),
    xMm: statsX,
    yMm: statsY,
    widthMm: statsW,
    heightMm: statsH,
    zIndex: mapFrame.zIndex + 6,
    fontSizePt: round1(7.2 * scalePt),
  };

  const generated: LayoutElement[] = [
    titleEl,
    locationEl,
    dateEl,
    mapFrame,
    northArrow,
    scaleBar,
    crsNoteEl,
    legendEl,
    statsEl,
  ];

  if (hasBlocks && tableH >= 18) {
    const rawTable = createTableElement({
      pageId,
      existingElements: generated,
      subdivisionResult,
    });
    const tableEl: TableElement = {
      ...rawTable,
      xMm: tableX,
      yMm: tableY,
      widthMm: tableW,
      heightMm: tableH,
      zIndex: mapFrame.zIndex + 7,
      fontSizePt: round1(6.8 * scalePt),
    };
    generated.push(tableEl);
  }

  const footerEl: MetadataElement = {
    ...createMetadataElement({
      pageId,
      existingElements: generated,
      metaKind: 'footer',
      defaultText: `${titleText}${refNum} · Bedka Xuduudka: ${metrics.boundaryAreaSqM.toLocaleString()} m² (${metrics.boundaryAreaHa} ha) · Half Buuxa: ${metrics.halfPlotsCount}`,
    }),
    xMm: round1(innerX),
    yMm: footerY,
    widthMm: round1(innerW),
    heightMm: footerH,
    zIndex: mapFrame.zIndex + 8,
    fontSizePt: round1(7.5 * scalePt),
    textAlign: 'center',
    autoValue: false,
    textColor: '#475569',
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
    borderWidthMm: 0.2,
  };
  generated.push(footerEl);

  return {
    elements: generated,
    mapFrameId: mapFrame.id,
  };
}

export function loadAllPrintLayouts(storage?: Storage): PrintLayoutDocument[] {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return [];
    const raw = store.getItem(PRINT_LAYOUTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(hydratePrintLayoutDocument)
      .filter((d): d is PrintLayoutDocument => d !== null);
  } catch {
    return [];
  }
}

export function saveAllPrintLayouts(layouts: PrintLayoutDocument[]): boolean {
  return safePersistJsonToLocalStorage(PRINT_LAYOUTS_STORAGE_KEY, layouts).saved;
}

export function getLayoutsForProject(
  layouts: PrintLayoutDocument[],
  projectId: string
): PrintLayoutDocument[] {
  return layouts
    .filter((l) => l.projectId === projectId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function upsertPrintLayout(
  layouts: PrintLayoutDocument[],
  doc: PrintLayoutDocument
): PrintLayoutDocument[] {
  const stamped: PrintLayoutDocument = {
    ...clonePrintLayoutDocument(doc),
    updatedAt: new Date().toISOString(),
  };
  const exists = layouts.some((l) => l.id === stamped.id);
  if (!exists) {
    return [stamped, ...layouts];
  }
  return layouts.map((l) => (l.id === stamped.id ? stamped : l));
}

export function saveAsPrintLayout(
  layouts: PrintLayoutDocument[],
  sourceDoc: PrintLayoutDocument,
  newName: string,
  targetProjectId?: string
): { nextLayouts: PrintLayoutDocument[]; created: PrintLayoutDocument } {
  const now = new Date().toISOString();
  const created: PrintLayoutDocument = {
    ...clonePrintLayoutDocument(sourceDoc),
    id: `layout_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    projectId: targetProjectId || sourceDoc.projectId,
    name: newName.trim() || `${sourceDoc.name} (Nuqul)`,
    createdAt: now,
    updatedAt: now,
  };
  return {
    nextLayouts: [created, ...layouts],
    created,
  };
}

export function duplicatePrintLayout(
  layouts: PrintLayoutDocument[],
  layoutId: string
): { nextLayouts: PrintLayoutDocument[]; duplicated: PrintLayoutDocument } | null {
  const src = layouts.find((l) => l.id === layoutId);
  if (!src) return null;
  const res = saveAsPrintLayout(layouts, src, `${src.name} (Nuqul)`);
  return { nextLayouts: res.nextLayouts, duplicated: res.created };
}

export function renamePrintLayout(
  layouts: PrintLayoutDocument[],
  layoutId: string,
  newName: string
): PrintLayoutDocument[] {
  const clean = newName.trim();
  if (!clean) return layouts;
  const now = new Date().toISOString();
  return layouts.map((l) =>
    l.id === layoutId ? { ...l, name: clean, updatedAt: now } : l
  );
}

export function deletePrintLayout(
  layouts: PrintLayoutDocument[],
  layoutId: string
): PrintLayoutDocument[] {
  return layouts.filter((l) => l.id !== layoutId);
}

export function duplicateLayoutElement(
  elements: LayoutElement[],
  elementId: string,
  pageId: string
): LayoutElement | null {
  const src = elements.find((el) => el.id === elementId);
  if (!src) return null;
  const clone = JSON.parse(JSON.stringify(src)) as LayoutElement;
  return {
    ...clone,
    id: `el_${src.type}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    pageId,
    name: `${src.name} (Nuqul)`,
    xMm: +(src.xMm + 6).toFixed(1),
    yMm: +(src.yMm + 6).toFixed(1),
    zIndex: nextZIndex(elements, pageId),
    locked: false,
  };
}

export function deleteLayoutsForProject(
  layouts: PrintLayoutDocument[],
  projectId: string
): PrintLayoutDocument[] {
  return layouts.filter((l) => l.projectId !== projectId);
}

/* ============================================================================
 * Layout Undo / Redo History
 * ============================================================================ */

export interface PrintLayoutHistory {
  past: PrintLayoutDocument[];
  present: PrintLayoutDocument;
  future: PrintLayoutDocument[];
}

export function createLayoutHistory(initial: PrintLayoutDocument): PrintLayoutHistory {
  return {
    past: [],
    present: clonePrintLayoutDocument(initial),
    future: [],
  };
}

export function pushLayoutHistory(
  history: PrintLayoutHistory,
  nextDoc: PrintLayoutDocument,
  maxSteps = 40
): PrintLayoutHistory {
  const prevJson = JSON.stringify(history.present);
  const nextJson = JSON.stringify(nextDoc);
  if (prevJson === nextJson) return history;
  const nextPast = [...history.past, clonePrintLayoutDocument(history.present)].slice(-maxSteps);
  return {
    past: nextPast,
    present: clonePrintLayoutDocument(nextDoc),
    future: [],
  };
}

export function undoLayoutHistory(history: PrintLayoutHistory): PrintLayoutHistory {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  const remainingPast = history.past.slice(0, -1);
  return {
    past: remainingPast,
    present: clonePrintLayoutDocument(previous),
    future: [clonePrintLayoutDocument(history.present), ...history.future].slice(0, 40),
  };
}

export function redoLayoutHistory(history: PrintLayoutHistory): PrintLayoutHistory {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  const remainingFuture = history.future.slice(1);
  return {
    past: [...history.past, clonePrintLayoutDocument(history.present)].slice(-40),
    present: clonePrintLayoutDocument(next),
    future: remainingFuture,
  };
}
