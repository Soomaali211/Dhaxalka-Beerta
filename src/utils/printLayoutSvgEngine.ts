import { SavedInheritanceCase } from '../types/inheritance';
import {
  GeneratedBlock,
  GeneratedPlot,
  LandSubdivisionState,
  Point2D,
  SubdivisionComputationResult,
} from '../types/landSubdivision';
import {
  GisStatKey,
  ImageElement,
  LayoutElement,
  LegendElement,
  LegendEntryConfig,
  MapFrameBoundaryClippingConfig,
  MapFrameElement,
  MapFrameExtent,
  MetadataElement,
  NorthArrowElement,
  PdfExportQualityOptions,
  PrintLayoutDocument,
  ScaleBarElement,
  ShapeElement,
  StatsElement,
  TableElement,
  TextElement,
} from '../types/printLayout';
import {
  clipPolygonRingToBoundaryUtm,
  clipPolylineToBoundaryUtm,
  findSafeClippedLabelPointUtm,
  OfficialBoundaryClipContext,
  resolveOfficialBoundaryContext,
} from './boundaryDisplayClipper';
import { hydrateCaseSubdivisionSnapshot, isCaseVisibleOnMap } from './caseManagementEngine';
import { computeMapOverlayAnalysisGeometry } from './gisAnalysisEngine';
import { computeLandSubdivision } from './landSubdivisionEngine';
import {
  buildMultiPagePdfBytes,
  buildVectorMultiPagePdfBytes,
  dataUrlToUint8Array,
  PdfRasterPageInput,
  PdfVectorPageInput,
} from './pdfBinaryWriter';
import {
  computeScaleBarMetrics,
  getPageDimensionsMm,
  normalizeMapLayers,
  syncLegendEntriesWithMap,
} from './printLayoutStorage';
import { svgStringToPdfPageData } from './svgToPdfVector';
import { computeUnifiedFarmMetrics } from './unifiedMetrics';

export interface PrintLayoutRenderContext {
  savedCases: SavedInheritanceCase[];
  activeCaseId: string;
  liveSubdivisionState: LandSubdivisionState;
  liveSubdivisionResult: SubdivisionComputationResult | null;
  tileDataUrlCache?: Record<string, string>;
}

export interface PageRenderOptions {
  includeEditorGuides?: boolean;
  /** Inline raw external tile URLs instead of only cached data URLs (safe for live browser preview; false for standalone SVG export) */
  allowDirectTileUrls?: boolean;
}

export interface ResolvedProjectGisData {
  savedCase: SavedInheritanceCase | null;
  state: LandSubdivisionState;
  result: SubdivisionComputationResult | null;
}

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface SvgFontSpec {
  fontSizeMm: number;
  fontFamily?: string;
  fontWeight?: string | number;
  fontStyle?: string;
}

const METRIC_PX_PER_MM = 4;
let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureCanvasContext(): CanvasRenderingContext2D | null {
  if (cachedMeasureCtx !== undefined) return cachedMeasureCtx;
  if (typeof document === 'undefined') {
    cachedMeasureCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    cachedMeasureCtx = canvas.getContext('2d');
  } catch {
    cachedMeasureCtx = null;
  }
  return cachedMeasureCtx;
}

function estimateCharWidthFactor(ch: string, isMonospace: boolean, isBold: boolean): number {
  if (isMonospace) return 0.6;
  let base = 0.54;
  if (ch === ' ') base = 0.28;
  else if ("iIljtfr1.,:;!'`|".includes(ch)) base = 0.31;
  else if ('mwMW@%'.includes(ch)) base = 0.86;
  else if (ch >= 'A' && ch <= 'Z') base = 0.66;
  else if (ch >= '0' && ch <= '9') base = 0.56;
  else if ('-_/+()[]{}'.includes(ch)) base = 0.38;
  return isBold ? base * 1.06 : base;
}

/**
 * Measures rendered text width in SVG millimetres using real Canvas.measureText metrics
 * in browser/WebView runtimes and an accurate glyph-width factor model in headless Node/SSR.
 */
export function measureTextWidthMm(text: string, font: SvgFontSpec): number {
  const str = String(text ?? '');
  if (!str) return 0;
  const sizeMm = Math.max(0.5, font.fontSizeMm);
  const family = font.fontFamily || 'Plus Jakarta Sans';
  const weight = font.fontWeight ?? '400';
  const style = font.fontStyle || 'normal';

  const ctx = getMeasureCanvasContext();
  if (ctx) {
    ctx.font = `${style} ${weight} ${(sizeMm * METRIC_PX_PER_MM).toFixed(2)}px ${family}, sans-serif`;
    const measured = ctx.measureText(str).width / METRIC_PX_PER_MM;
    if (Number.isFinite(measured) && measured > 0) return measured;
  }

  const isMonospace = /mono|courier/i.test(family);
  const wNum = Number(weight);
  const isBold =
    weight === 'bold' || weight === 'extrabold' || (Number.isFinite(wNum) && wNum >= 600);
  let totalUnits = 0;
  for (let i = 0; i < str.length; i++) {
    totalUnits += estimateCharWidthFactor(str[i], isMonospace, isBold);
  }
  return totalUnits * sizeMm;
}

/**
 * Truncates text with an ellipsis so its Canvas.measureText width fits cleanly within maxWidthMm.
 */
export function truncateTextToWidthMm(
  text: string,
  maxWidthMm: number,
  font: SvgFontSpec
): string {
  const clean = String(text ?? '').trim();
  if (!clean) return '';
  const limit = Math.max(3, maxWidthMm);
  if (measureTextWidthMm(clean, font) <= limit) return clean;

  const ellipsis = '…';
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${clean.slice(0, mid)}${ellipsis}`;
    if (measureTextWidthMm(candidate, font) <= limit) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${clean.slice(0, lo)}${ellipsis}` : ellipsis;
}

function splitOversizedToken(token: string, maxWidthMm: number, font: SvgFontSpec): string[] {
  const chunks: string[] = [];
  let remaining = token;
  while (remaining.length > 0) {
    if (measureTextWidthMm(remaining, font) <= maxWidthMm) {
      chunks.push(remaining);
      break;
    }
    let cut = 1;
    while (
      cut < remaining.length &&
      measureTextWidthMm(remaining.slice(0, cut + 1), font) <= maxWidthMm
    ) {
      cut++;
    }
    chunks.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut);
  }
  return chunks;
}

/**
 * Wraps multi-paragraph text into SVG lines based on measured Canvas.measureText widths.
 */
export function wrapTextLinesWithMetrics(
  text: string,
  maxWidthMm: number,
  font: SvgFontSpec
): string[] {
  const clean = String(text ?? '');
  if (!clean) return [''];
  const limit = Math.max(4, maxWidthMm);
  const paragraphs = clean.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }

    let current = '';
    for (const rawWord of words) {
      const candidate = current ? `${current} ${rawWord}` : rawWord;
      if (measureTextWidthMm(candidate, font) <= limit) {
        current = candidate;
        continue;
      }

      if (current) {
        lines.push(current);
        current = '';
      }

      if (measureTextWidthMm(rawWord, font) <= limit) {
        current = rawWord;
      } else {
        const chunks = splitOversizedToken(rawWord, limit, font);
        for (let i = 0; i < chunks.length - 1; i++) {
          lines.push(chunks[i]);
        }
        current = chunks[chunks.length - 1] || '';
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

export function resolveProjectGisData(
  projectId: string,
  context: PrintLayoutRenderContext
): ResolvedProjectGisData {
  const targetId = projectId || context.activeCaseId;
  const matchedCase = context.savedCases.find((c) => c.id === targetId) || null;
  if (!targetId || targetId === context.activeCaseId) {
    return {
      savedCase: matchedCase,
      state: context.liveSubdivisionState,
      result: context.liveSubdivisionResult,
    };
  }

  if (!matchedCase || !matchedCase.hasMapGeometry || !matchedCase.landSubdivisionSnapshot) {
    return {
      savedCase: matchedCase,
      state: matchedCase?.landSubdivisionSnapshot
        ? hydrateCaseSubdivisionSnapshot(matchedCase.landSubdivisionSnapshot, matchedCase.hasMapGeometry)
        : context.liveSubdivisionState,
      result: null,
    };
  }

  const state = hydrateCaseSubdivisionSnapshot(
    matchedCase.landSubdivisionSnapshot,
    matchedCase.hasMapGeometry
  );
  const bItem = state.boundaryItems[state.selectedBoundaryIndex] || null;
  const sCand =
    state.selectedSampleIndex >= 0
      ? state.sampleCandidates[state.selectedSampleIndex] || null
      : null;

  let result: SubdivisionComputationResult | null = null;
  try {
    result = computeLandSubdivision(
      bItem,
      sCand,
      state.params,
      state.prebuiltSubdivision,
      state.specialAreaItems
    );
  } catch {
    result = null;
  }

  return {
    savedCase: matchedCase,
    state,
    result,
  };
}

/* ============================================================================
 * Web Mercator XYZ Tile Projection for Optional MapFrame Basemaps
 * ============================================================================ */

export interface ProjectedBasemapTile {
  url: string;
  proxyUrl: string;
  provider: Exclude<MapFrameElement['basemap'], 'none' | 'offline_vector'>;
  z: number;
  x: number;
  y: number;
  utmRing: [Point2D, Point2D, Point2D, Point2D]; // TL, TR, BR, BL in UTM
}

function lon2tileX(lon: number, zoom: number): number {
  return Math.floor(((lon + 180) / 360) * Math.pow(2, zoom));
}

function lat2tileY(lat: number, zoom: number): number {
  const rad = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
      Math.pow(2, zoom)
  );
}

function tile2lon(x: number, z: number): number {
  return (x / Math.pow(2, z)) * 360 - 180;
}

function tile2lat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function buildBasemapTileUrl(
  basemap: MapFrameElement['basemap'],
  z: number,
  x: number,
  y: number
): string | null {
  if (basemap === 'osm') {
    return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
  }
  if (basemap === 'satellite') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
  }
  if (basemap === 'google_satellite') {
    return `https://mt1.google.com/vt/lyrs=s&x=${x}&y=${y}&z=${z}`;
  }
  if (basemap === 'terrain') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`;
  }
  return null;
}

function buildBasemapTileProxyUrl(
  basemap: Exclude<MapFrameElement['basemap'], 'none' | 'offline_vector'>,
  z: number,
  x: number,
  y: number
): string {
  return `/api/map-tile?provider=${encodeURIComponent(basemap)}&z=${z}&x=${x}&y=${y}`;
}

export function computeBasemapTilesForMapFrame(
  frame: MapFrameElement,
  result: SubdivisionComputationResult | null,
  extent: MapFrameExtent | null
): ProjectedBasemapTile[] {
  if (
    !result ||
    !extent ||
    frame.basemap === 'none' ||
    frame.basemap === 'offline_vector'
  ) {
    return [];
  }

  const provider = frame.basemap;
  const cornersUtm: Point2D[] = [
    [extent.minX, extent.minY],
    [extent.maxX, extent.minY],
    [extent.maxX, extent.maxY],
    [extent.minX, extent.maxY],
  ];
  const cornersLonLat = cornersUtm.map((pt) => result.inv(pt));
  const minLon = Math.min(...cornersLonLat.map((p) => p[0]));
  const maxLon = Math.max(...cornersLonLat.map((p) => p[0]));
  const minLat = Math.min(...cornersLonLat.map((p) => p[1]));
  const maxLat = Math.max(...cornersLonLat.map((p) => p[1]));

  const lonSpan = Math.max(1e-5, maxLon - minLon);
  // Target ~3..5 tiles across frame width for crisp readable resolution
  const approxTilesWidth = Math.max(2, Math.min(6, Math.round(frame.widthMm / 38)));
  let zoom = Math.round(Math.log2((360 * approxTilesWidth) / lonSpan) - 8);
  zoom = Math.max(10, Math.min(18, zoom));

  // Reduce zoom if tile grid exceeds 24 tiles to preserve mobile memory
  let x0 = lon2tileX(minLon, zoom);
  let x1 = lon2tileX(maxLon, zoom);
  let y0 = lat2tileY(maxLat, zoom);
  let y1 = lat2tileY(minLat, zoom);
  while ((x1 - x0 + 1) * (y1 - y0 + 1) > 25 && zoom > 8) {
    zoom--;
    x0 = lon2tileX(minLon, zoom);
    x1 = lon2tileX(maxLon, zoom);
    y0 = lat2tileY(maxLat, zoom);
    y1 = lat2tileY(minLat, zoom);
  }

  const tiles: ProjectedBasemapTile[] = [];
  const maxTileIdx = Math.pow(2, zoom) - 1;
  for (let tx = Math.max(0, x0); tx <= Math.min(maxTileIdx, x1); tx++) {
    for (let ty = Math.max(0, y0); ty <= Math.min(maxTileIdx, y1); ty++) {
      const url = buildBasemapTileUrl(provider, zoom, tx, ty);
      if (!url) continue;
      const west = tile2lon(tx, zoom);
      const east = tile2lon(tx + 1, zoom);
      const north = tile2lat(ty, zoom);
      const south = tile2lat(ty + 1, zoom);
      tiles.push({
        url,
        proxyUrl: buildBasemapTileProxyUrl(provider, zoom, tx, ty),
        provider,
        z: zoom,
        x: tx,
        y: ty,
        utmRing: [
          result.fwd([west, north]),
          result.fwd([east, north]),
          result.fwd([east, south]),
          result.fwd([west, south]),
        ],
      });
    }
  }
  return tiles;
}

const TILE_IDB_NAME = 'beeraha_basemap_tiles_idb';
const TILE_IDB_STORE = 'tiles';
const TILE_IDB_VERSION = 1;
const MEMORY_TILE_DATA_URL_CACHE = new Map<string, string>();
const MAX_MEMORY_TILES = 160;

function rememberMemoryTile(url: string, dataUrl: string): void {
  if (MEMORY_TILE_DATA_URL_CACHE.size >= MAX_MEMORY_TILES) {
    const oldest = MEMORY_TILE_DATA_URL_CACHE.keys().next().value;
    if (oldest) MEMORY_TILE_DATA_URL_CACHE.delete(oldest);
  }
  MEMORY_TILE_DATA_URL_CACHE.set(url, dataUrl);
}

function openTileDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(TILE_IDB_NAME, TILE_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(TILE_IDB_STORE)) {
          db.createObjectStore(TILE_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readOfflineTileDataUrl(tileUrl: string): Promise<string | null> {
  const memHit = MEMORY_TILE_DATA_URL_CACHE.get(tileUrl);
  if (memHit) return memHit;
  const db = await openTileDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TILE_IDB_STORE, 'readonly');
      const store = tx.objectStore(TILE_IDB_STORE);
      const getReq = store.get(tileUrl);
      getReq.onsuccess = () => {
        const val = typeof getReq.result === 'string' ? getReq.result : null;
        if (val) rememberMemoryTile(tileUrl, val);
        db.close();
        resolve(val);
      };
      getReq.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function writeOfflineTileDataUrl(tileUrl: string, dataUrl: string): Promise<void> {
  rememberMemoryTile(tileUrl, dataUrl);
  const db = await openTileDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(TILE_IDB_STORE, 'readwrite');
      const store = tx.objectStore(TILE_IDB_STORE);
      store.put(dataUrl, tileUrl);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

function isHttpWebRuntime(): boolean {
  return typeof window !== 'undefined' && /^https?:$/i.test(window.location?.protocol || '');
}

async function fetchUrlAsDataUrl(url: string, corsMode: RequestMode): Promise<string | null> {
  if (typeof fetch !== 'function' || typeof FileReader === 'undefined') return null;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 4500) : null;
    const res = await fetch(url, {
      mode: corsMode,
      signal: controller ? controller.signal : undefined,
    });
    if (timer) clearTimeout(timer);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.startsWith('image/')) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function preloadBasemapTilesForDocument(
  doc: PrintLayoutDocument,
  context: PrintLayoutRenderContext
): Promise<Record<string, string>> {
  const cache: Record<string, string> = { ...(context.tileDataUrlCache || {}) };
  const tileQueue = new Map<string, ProjectedBasemapTile>();

  doc.elements.forEach((el) => {
    if (el.type !== 'map' || !el.visible) return;
    if (el.basemap === 'none' || el.basemap === 'offline_vector') return;
    const proj = resolveProjectGisData(el.projectId, context);
    const extent = resolveMapExtent(el, proj.result);
    const tiles = computeBasemapTilesForMapFrame(el, proj.result, extent);
    tiles.forEach((t) => {
      if (!cache[t.url] && !tileQueue.has(t.url)) {
        tileQueue.set(t.url, t);
      }
    });
  });

  if (tileQueue.size === 0) return cache;
  const entries = Array.from(tileQueue.values()).slice(0, 32);
  const canUseSameOriginProxy = isHttpWebRuntime();

  await Promise.all(
    entries.map(async (tile) => {
      // 1. Offline IndexedDB / Memory cache first (zero network required)
      const offlineHit = await readOfflineTileDataUrl(tile.url);
      if (offlineHit) {
        cache[tile.url] = offlineHit;
        return;
      }

      // 2. If offline in browser, skip network waits
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }

      // 3. Same-origin CORS-free backend proxy (/api/map-tile) when running on web server
      let fetched: string | null = null;
      if (canUseSameOriginProxy) {
        fetched = await fetchUrlAsDataUrl(tile.proxyUrl, 'same-origin');
      }

      // 4. Direct CORS fetch fallback (Capacitor APK WebView or proxy-bypass)
      if (!fetched) {
        fetched = await fetchUrlAsDataUrl(tile.url, 'cors');
      }

      if (fetched) {
        cache[tile.url] = fetched;
        await writeOfflineTileDataUrl(tile.url, fetched);
      }
    })
  );
  return cache;
}

/* ============================================================================
 * Geometry & Element SVG Builders
 * ============================================================================ */

function resolveMapExtent(
  frame: MapFrameElement,
  result: SubdivisionComputationResult | null
): MapFrameExtent | null {
  if (frame.extent) return frame.extent;
  if (!result) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const visit = (pt: Point2D) => {
    if (pt[0] < minX) minX = pt[0];
    if (pt[1] < minY) minY = pt[1];
    if (pt[0] > maxX) maxX = pt[0];
    if (pt[1] > maxY) maxY = pt[1];
  };
  result.bring.forEach(visit);
  result.blocks.forEach((b) => b.rect.forEach(visit));
  result.plots.forEach((p) => p.rect.forEach(visit));
  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return null;

  const spanX = (maxX - minX) * 1.08;
  const spanY = (maxY - minY) * 1.08;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const frameAspect = Math.max(0.1, frame.widthMm / Math.max(1, frame.heightMm));
  const dataAspect = spanX / spanY;
  const finalW = dataAspect > frameAspect ? spanX : spanY * frameAspect;
  const finalH = dataAspect > frameAspect ? spanX / frameAspect : spanY;
  return {
    minX: cx - finalW / 2,
    maxX: cx + finalW / 2,
    minY: cy - finalH / 2,
    maxY: cy + finalH / 2,
  };
}

function buildPolygonPoints(
  ring: Point2D[],
  toMm: (utm: Point2D) => [number, number]
): string {
  return ring
    .map((pt) => {
      const [x, y] = toMm(pt);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');
}

function buildPolylinePoints(
  pts: Point2D[],
  toMm: (utm: Point2D) => [number, number]
): string {
  return pts
    .map((pt) => {
      const [x, y] = toMm(pt);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');
}

function getLabelPosForRect(
  ring: Point2D[],
  placement: MapFrameElement['labels']['placement']
): Point2D {
  if (ring.length === 0) return [0, 0];
  let cx = 0;
  let cy = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  ring.forEach((pt) => {
    cx += pt[0];
    cy += pt[1];
    if (pt[1] < minY) minY = pt[1];
    if (pt[1] > maxY) maxY = pt[1];
  });
  cx /= ring.length;
  cy /= ring.length;
  if (placement === 'top') {
    return [cx, cy + (maxY - cy) * 0.45];
  }
  if (placement === 'bottom') {
    return [cx, cy - (cy - minY) * 0.45];
  }
  return [cx, cy];
}

function isGeneratedPlotHalfPlot(p: GeneratedPlot): boolean {
  return (
    !p.full &&
    (p.htmlStatus === 'partial' ||
      p.halfPlotValidation?.validationStatus === 'half_plot_valid' ||
      p.halfPlotValidation?.validationStatus === 'half_plot_invalid' ||
      p.halfPlotValidation?.boundaryRelation === 'boundary_clipped')
  );
}

export interface ClassifiedHalfPlotShape {
  id: string;
  label: string;
  plotId: string;
  rect: Point2D[];
  centerUtm: Point2D;
}

export interface ClassifiedPlotLayersResult {
  fullPlots: GeneratedPlot[];
  validHalfPlots: ClassifiedHalfPlotShape[];
  otherHalfPlots: ClassifiedHalfPlotShape[];
}

function ringCentroid(ring: Point2D[]): Point2D {
  if (!ring || ring.length === 0) return [0, 0];
  let sx = 0;
  let sy = 0;
  ring.forEach((pt) => {
    sx += pt[0];
    sy += pt[1];
  });
  return [sx / ring.length, sy / ring.length];
}

/**
 * Splits subdivision plots cleanly into:
 * 1. `fullPlots`: standard full plots (`p.full === true`, non-excluded)
 * 2. `validHalfPlots`: Half Plot Buuxa strictly inside the boundary (`htmlHalvesCounted` / `half_plot_valid` inscribed rect)
 * 3. `otherHalfPlots`: Other/partial/clipped/non-qualifying half plots (uncounted `htmlHalves`, `half_plot_invalid`, `boundary_clipped` fragments)
 */
export function classifyPrintLayoutPlotsAndHalves(
  result: SubdivisionComputationResult,
  state: LandSubdivisionState
): ClassifiedPlotLayersResult {
  const plotsToDraw: GeneratedPlot[] =
    result.allEvaluatedPlots && result.allEvaluatedPlots.length > 0
      ? result.allEvaluatedPlots
      : result.plots;

  const isExcludedPlot = (plotId: string, blockId?: string): boolean => {
    const meta = state.plotMetadata?.[plotId];
    const bMeta = blockId ? state.blockMetadata?.[blockId] : undefined;
    return Boolean(meta?.isExcludedFromDivision || bMeta?.isExcludedFromDivision);
  };

  const fullPlots: GeneratedPlot[] = [];
  const validHalfPlots: ClassifiedHalfPlotShape[] = [];
  const otherHalfPlots: ClassifiedHalfPlotShape[] = [];

  const seenValidIds = new Set<string>();
  const countedHtmlPlotIds = new Set<string>();
  const uncountedHtmlPlotIds = new Set<string>();

  // 1. Explicit counted valid half-plots inside boundary (`htmlHalvesCounted`)
  (result.htmlHalvesCounted || []).forEach((hp) => {
    const parentId = hp.plotId || hp.parent || hp.id;
    if (isExcludedPlot(parentId, hp.block)) return;
    if (!hp.rect || hp.rect.length < 3) return;
    countedHtmlPlotIds.add(parentId);
    if (!seenValidIds.has(hp.id)) {
      seenValidIds.add(hp.id);
      validHalfPlots.push({
        id: hp.id,
        label: hp.id,
        plotId: parentId,
        rect: hp.rect,
        centerUtm: hp.centerUtm || ringCentroid(hp.rect),
      });
    }
  });

  // 2. Non-counted HTML half cells (`htmlHalves` where `!counted` and not completely outside block grid)
  (result.htmlHalves || []).forEach((hp) => {
    const parentId = hp.plotId || hp.parent || hp.id;
    if (isExcludedPlot(parentId, hp.block)) return;
    if (hp.counted || hp.status === 'outside') return;
    if (!hp.rect || hp.rect.length < 3) return;
    uncountedHtmlPlotIds.add(parentId);
    otherHalfPlots.push({
      id: hp.id,
      label: hp.id,
      plotId: parentId,
      rect: hp.rect,
      centerUtm: hp.centerUtm || ringCentroid(hp.rect),
    });
  });

  // 3. Evaluate remaining plots (`allEvaluatedPlots` / `plots`)
  plotsToDraw.forEach((p) => {
    if (!p.rect || p.rect.length < 3) return;
    if (isExcludedPlot(p.id, p.block) || p.specialAreaName) return;

    if (p.full) {
      fullPlots.push(p);
      return;
    }

    const hpVal = p.halfPlotValidation || result.plotValidations?.[p.id];
    const rel = hpVal?.boundaryRelation;
    // Skip empty exterior candidate grid cells generated strictly outside boundary unless prebuilt
    if (!result.isPrebuiltGeometry && rel === 'full_outside' && p.htmlStatus === 'outside') {
      return;
    }

    const isValidHalf =
      hpVal?.validationStatus === 'half_plot_valid' ||
      (result.isPrebuiltGeometry && rel === 'full_inside' && isGeneratedPlotHalfPlot(p));

    const hasInlineCountedHtml = Boolean(p.htmlHalves?.some((h) => h.counted));

    if (isValidHalf) {
      // Avoid duplicating if inline `p.htmlHalves` already emitted the exact counted half-plot cell
      if (!hasInlineCountedHtml) {
        const useInscribed =
          !result.isPrebuiltGeometry &&
          hpVal?.inscribedHalfPlotRectUtm &&
          hpVal.inscribedHalfPlotRectUtm.length >= 3;
        const targetRect = useInscribed ? hpVal!.inscribedHalfPlotRectUtm! : p.rect;
        const targetId = useInscribed ? `${p.id}-HV` : p.id;
        if (!seenValidIds.has(targetId)) {
          seenValidIds.add(targetId);
          validHalfPlots.push({
            id: targetId,
            label: p.no ? `P${p.no}-H` : p.id,
            plotId: p.id,
            rect: targetRect,
            centerUtm: ringCentroid(targetRect),
          });
        }
        // If valid half plot was inscribed inside a larger boundary-clipped parent plot and no uncounted htmlHalves exist, show parent remainder in otherHalfPlots
        if (useInscribed && !uncountedHtmlPlotIds.has(p.id) && rel === 'boundary_clipped') {
          otherHalfPlots.push({
            id: `${p.id}-REM`,
            label: p.no ? `P${p.no}*` : p.id,
            plotId: p.id,
            rect: p.rect,
            centerUtm: p.centerUtm || ringCentroid(p.rect),
          });
        }
      }
      return;
    }

    // All other partial/invalid/clipped half-plots that didn't already get emitted from `htmlHalves`
    if (!uncountedHtmlPlotIds.has(p.id) && !countedHtmlPlotIds.has(p.id) && isGeneratedPlotHalfPlot(p)) {
      otherHalfPlots.push({
        id: p.id,
        label: p.no ? `P${p.no}*` : p.id,
        plotId: p.id,
        rect: p.rect,
        centerUtm: p.centerUtm || ringCentroid(p.rect),
      });
    } else if (!p.full && !uncountedHtmlPlotIds.has(p.id) && !countedHtmlPlotIds.has(p.id) && result.isPrebuiltGeometry) {
      otherHalfPlots.push({
        id: p.id,
        label: p.no ? `P${p.no}*` : p.id,
        plotId: p.id,
        rect: p.rect,
        centerUtm: p.centerUtm || ringCentroid(p.rect),
      });
    }
  });

  return { fullPlots, validHalfPlots, otherHalfPlots };
}

function getClippedPolygonRings(
  ringUtm: Point2D[],
  shouldClip: boolean,
  boundaryCtx: OfficialBoundaryClipContext | null
): Point2D[][] {
  if (!ringUtm || ringUtm.length < 3) return [];
  if (!shouldClip || !boundaryCtx) {
    return [ringUtm];
  }
  return clipPolygonRingToBoundaryUtm(ringUtm, boundaryCtx);
}

function getClippedPolylines(
  lineUtm: Point2D[],
  shouldClip: boolean,
  boundaryCtx: OfficialBoundaryClipContext | null
): Point2D[][] {
  if (!lineUtm || lineUtm.length < 2) return [];
  if (!shouldClip || !boundaryCtx) {
    return [lineUtm];
  }
  return clipPolylineToBoundaryUtm(lineUtm, boundaryCtx);
}

function renderMapFrameSvg(
  frame: MapFrameElement,
  context: PrintLayoutRenderContext,
  options: PageRenderOptions
): string {
  const proj = resolveProjectGisData(frame.projectId, context);
  const { result, state, savedCase } = proj;
  const extent = resolveMapExtent(frame, result);
  const clipId = `clip_${frame.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const x = frame.xMm;
  const y = frame.yMm;
  const w = Math.max(10, frame.widthMm);
  const h = Math.max(10, frame.heightMm);

  const bgFill = frame.backgroundColor || '#FFFFFF';
  const borderCol = frame.borderColor || '#0F172A';
  const borderW = frame.borderWidthMm ?? 0.35;

  const rotWrapStart = frame.rotationDeg
    ? `<g opacity="${frame.opacity ?? 1}" transform="rotate(${frame.rotationDeg} ${(x + w / 2).toFixed(2)} ${(y + h / 2).toFixed(2)})">`
    : `<g opacity="${frame.opacity ?? 1}">`;
  const rotWrapEnd = `</g>`;

  if (!result || !extent) {
    return `${rotWrapStart}
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(bgFill)}" stroke="${escapeXml(borderCol)}" stroke-width="${borderW}" />
      <text x="${(x + w / 2).toFixed(2)}" y="${(y + h / 2 - 2).toFixed(2)}" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="3.6" font-weight="700" fill="#64748B">Khariidad lama xidhin</text>
      <text x="${(x + w / 2).toFixed(2)}" y="${(y + h / 2 + 4).toFixed(2)}" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="2.7" fill="#94A3B8">${escapeXml(savedCase?.caseName || 'Mashruuc Bilaa Khariidad')}</text>
    ${rotWrapEnd}`;
  }

  const spanX = Math.max(1, extent.maxX - extent.minX);
  const spanY = Math.max(1, extent.maxY - extent.minY);
  const scaleX = w / spanX;
  const scaleY = h / spanY;
  const scale = Math.min(scaleX, scaleY);
  const offX = x + (w - spanX * scale) / 2;
  const offY = y + (h - spanY * scale) / 2;

  const toMm = (utm: Point2D): [number, number] => [
    offX + (utm[0] - extent.minX) * scale,
    offY + (extent.maxY - utm[1]) * scale,
  ];

  const parts: string[] = [];
  parts.push(
    `<defs><clipPath id="${clipId}"><rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}"/></clipPath></defs>`
  );
  parts.push(
    `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${escapeXml(bgFill)}"/>`
  );

  // Inner clipped map world
  const mapRotAttr = frame.mapRotationDeg
    ? ` transform="rotate(${frame.mapRotationDeg} ${(x + w / 2).toFixed(2)} ${(y + h / 2).toFixed(2)})"`
    : '';
  parts.push(`<g clip-path="url(#${clipId})"><g${mapRotAttr}>`);

  // 1. Optional Basemap (NEVER renders satellite imagery when basemap === 'none')
  if (frame.basemap === 'offline_vector') {
    const patId = `vecgrid_${frame.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    parts.push(
      `<defs><pattern id="${patId}" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M 8 0 L 0 0 0 8" fill="none" stroke="#E2E8F0" stroke-width="0.18"/></pattern></defs>` +
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#F8FAFC"/>` +
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${patId})"/>`
    );
  } else if (frame.basemap !== 'none') {
    const tiles = computeBasemapTilesForMapFrame(frame, result, extent);
    const useSameOriginProxy = isHttpWebRuntime();
    for (const tile of tiles) {
      const cached = context.tileDataUrlCache?.[tile.url] || MEMORY_TILE_DATA_URL_CACHE.get(tile.url);
      const liveFallback = useSameOriginProxy ? tile.proxyUrl : tile.url;
      const href = cached || (options.allowDirectTileUrls ? liveFallback : null);
      if (!href) continue;
      const [tlx, tly] = toMm(tile.utmRing[0]);
      const [brx, bry] = toMm(tile.utmRing[2]);
      const tw = Math.max(0.1, brx - tlx);
      const th = Math.max(0.1, bry - tly);
      parts.push(
        `<image href="${escapeXml(href)}" x="${tlx.toFixed(2)}" y="${tly.toFixed(2)}" width="${tw.toFixed(2)}" height="${th.toFixed(2)}" preserveAspectRatio="none"/>`
      );
    }
  }

  // 2. Optional metric coordinate grid inside map frame
  if (frame.showMapGrid) {
    const interval = Math.max(20, frame.gridIntervalM || 100);
    const startX = Math.ceil(extent.minX / interval) * interval;
    const startY = Math.ceil(extent.minY / interval) * interval;
    for (let gx = startX; gx <= extent.maxX; gx += interval) {
      const [sx] = toMm([gx, extent.minY]);
      parts.push(
        `<line x1="${sx.toFixed(2)}" y1="${y.toFixed(2)}" x2="${sx.toFixed(2)}" y2="${(y + h).toFixed(2)}" stroke="#94A3B8" stroke-opacity="0.45" stroke-width="0.15" stroke-dasharray="1.2 1.2"/>`
      );
    }
    for (let gy = startY; gy <= extent.maxY; gy += interval) {
      const [, sy] = toMm([extent.minX, gy]);
      parts.push(
        `<line x1="${x.toFixed(2)}" y1="${sy.toFixed(2)}" x2="${(x + w).toFixed(2)}" y2="${sy.toFixed(2)}" stroke="#94A3B8" stroke-opacity="0.45" stroke-width="0.15" stroke-dasharray="1.2 1.2"/>`
      );
    }
  }

  // 3. Sorted Layers inside Map Frame (with optional independent Boundary Clipping per layer)
  const boundaryClipCtx = resolveOfficialBoundaryContext(state, result);
  const clipCfg: MapFrameBoundaryClippingConfig = {
    blocks: Boolean(frame.boundaryClipping?.blocks),
    plots: Boolean(frame.boundaryClipping?.plots),
    halfPlots: Boolean(frame.boundaryClipping?.halfPlots),
    roads: Boolean(frame.boundaryClipping?.roads),
  };

  const normalizedLayers = normalizeMapLayers(frame.layers);
  const sortedLayers = [...normalizedLayers]
    .filter((l) => l.visible)
    .sort((a, b) => a.order - b.order);

  const layerById = Object.fromEntries(sortedLayers.map((l) => [l.id, l]));
  const classifiedPlots = classifyPrintLayoutPlotsAndHalves(result, state);

  const hasRasterBasemap = frame.basemap !== 'none' && frame.basemap !== 'offline_vector';
  const boundaryLayerCfg = layerById['boundaries'];
  const boundaryRingsForDraw =
    boundaryClipCtx && boundaryClipCtx.ringsUtm.length > 1
      ? boundaryClipCtx.ringsUtm
      : [result.bring];

  // Count valid half-plots per block for partial block subtitles
  const validHalfCountByBlock = new Map<string, number>();
  (result.htmlHalvesCounted || []).forEach((hp) => {
    const bKey = hp.block || '';
    if (bKey) validHalfCountByBlock.set(bKey, (validHalfCountByBlock.get(bKey) || 0) + 1);
  });

  for (const layer of sortedLayers) {
    const op = layer.opacity ?? 1;
    if (layer.id === 'boundaries' && result.bring.length >= 3) {
      const effectiveBoundaryFill =
        layer.fillColor && layer.fillColor !== 'transparent'
          ? hasRasterBasemap && layer.fillColor.toUpperCase() === '#E2E8F0'
            ? 'none'
            : layer.fillColor
          : 'none';
      if (effectiveBoundaryFill !== 'none') {
        boundaryRingsForDraw.forEach((bRing) => {
          if (bRing.length < 3) return;
          parts.push(
            `<polygon data-layer="boundary-fill" points="${buildPolygonPoints(bRing, toMm)}" fill="${escapeXml(effectiveBoundaryFill)}" fill-opacity="${(op * 0.92).toFixed(2)}" stroke="none"/>`
          );
        });
      }
    } else if (layer.id === 'roads') {
      parts.push(`<g opacity="${op}">`);
      // Render uploaded road polylines / road polygons
      (state.roadItems || []).forEach((rd) => {
        if (rd.type === 'Polygon' && rd.coords.length >= 3) {
          const utmRing = rd.coords.map((pt) => result.fwd(pt));
          const ringsToDraw = getClippedPolygonRings(utmRing, clipCfg.roads, boundaryClipCtx);
          ringsToDraw.forEach((ring) => {
            if (ring.length < 3) return;
            parts.push(
              `<polygon points="${buildPolygonPoints(ring, toMm)}" fill="${escapeXml(layer.fillColor || '#E2E8F0')}" fill-opacity="0.72" stroke="${escapeXml(layer.strokeColor || '#CBD5E1')}" stroke-width="${Math.max(0.15, layer.strokeWidth ?? 0.25)}"/>`
            );
          });
        } else if (rd.coords.length >= 2) {
          const utmLine = rd.coords.map((pt) => result.fwd(pt));
          const segsToDraw = getClippedPolylines(utmLine, clipCfg.roads, boundaryClipCtx);
          segsToDraw.forEach((seg) => {
            if (seg.length < 2) return;
            parts.push(
              `<polyline points="${buildPolylinePoints(seg, toMm)}" fill="none" stroke="${escapeXml(layer.strokeColor || '#CBD5E1')}" stroke-width="${Math.max(0.4, (layer.strokeWidth ?? 0.25) * 1.8)}" stroke-linecap="round" stroke-linejoin="round"/>`
            );
          });
        }
      });
      // Render true generated GIS road corridor polygons (including Custom / Special Roads)
      if (result.roads && result.roads.length > 0) {
        result.roads.forEach((rd) => {
          if (!rd.ringUtm || rd.ringUtm.length < 3) return;
          const roadFill = rd.isSpecial ? '#FED7AA' : layer.fillColor || '#E2E8F0';
          const roadStroke = rd.isSpecial ? '#F59E0B' : layer.strokeColor || '#CBD5E1';
          const ringsToDraw = getClippedPolygonRings(rd.ringUtm, clipCfg.roads, boundaryClipCtx);
          ringsToDraw.forEach((ring) => {
            if (ring.length < 3) return;
            parts.push(
              `<polygon points="${buildPolygonPoints(ring, toMm)}" fill="${escapeXml(roadFill)}" fill-opacity="${rd.isSpecial ? 0.92 : 0.72}" stroke="${escapeXml(roadStroke)}" stroke-width="${rd.isSpecial ? 0.28 : 0.12}"/>`
            );
          });
        });
      } else if (result.blocks.length > 0 && !result.isPrebuiltGeometry) {
        const blocks = result.blocks;
        const uDir = result.u;
        const vDir = result.v;
        const byCol = new Map<number, GeneratedBlock[]>();
        const byRow = new Map<number, GeneratedBlock[]>();
        blocks.forEach((b) => {
          if (!byCol.has(b.ci)) byCol.set(b.ci, []);
          byCol.get(b.ci)!.push(b);
          if (!byRow.has(b.rj)) byRow.set(b.rj, []);
          byRow.get(b.rj)!.push(b);
        });
        const spRoads = state.specialRoads || state.params?.specialRoads || [];
        byCol.forEach((colBlocks, ci) => {
          const nextCol = byCol.get(ci + 1);
          if (!nextCol || nextCol.length === 0 || colBlocks.length === 0) return;
          const absIdx = colBlocks[0].C || Math.abs(ci) + 1;
          const special = spRoads.find(
            (sr) =>
              (sr.direction === 'between_columns' || sr.axis === 'column') &&
              Math.min(sr.firstIndex ?? sr.index, sr.secondIndex ?? (sr.firstIndex ?? sr.index) + 1) === absIdx
          );
          const refA = colBlocks[0].centerUtm;
          const refB = nextCol[0].centerUtm;
          const mid: Point2D = [(refA[0] + refB[0]) / 2, (refA[1] + refB[1]) / 2];
          const minV = -250;
          const maxV = 250;
          const p1: Point2D = [mid[0] + vDir[0] * minV, mid[1] + vDir[1] * minV];
          const p2: Point2D = [mid[0] + vDir[0] * maxV, mid[1] + vDir[1] * maxV];
          const roadColor = special ? '#FED7AA' : layer.fillColor || '#E2E8F0';
          const strokeW = Math.max(0.45, ((special ? special.widthM : result.params.rU) * scale));
          const segsToDraw = getClippedPolylines([p1, p2], clipCfg.roads, boundaryClipCtx);
          segsToDraw.forEach((seg) => {
            if (seg.length < 2) return;
            parts.push(
              `<polyline points="${buildPolylinePoints(seg, toMm)}" fill="none" stroke="${escapeXml(roadColor)}" stroke-opacity="${special ? 0.9 : 0.72}" stroke-width="${strokeW.toFixed(2)}"/>`
            );
          });
        });
        byRow.forEach((rowBlocks, rj) => {
          const nextRow = byRow.get(rj + 1);
          if (!nextRow || nextRow.length === 0 || rowBlocks.length === 0) return;
          const absIdx = Math.min(rowBlocks[0].R || Math.abs(rj) + 1, nextRow[0].R || Math.abs(rj) + 1);
          const special = spRoads.find(
            (sr) =>
              (sr.direction === 'between_rows' || sr.axis === 'row') &&
              Math.min(sr.firstIndex ?? sr.index, sr.secondIndex ?? (sr.firstIndex ?? sr.index) + 1) === absIdx
          );
          const refA = rowBlocks[0].centerUtm;
          const refB = nextRow[0].centerUtm;
          const mid: Point2D = [(refA[0] + refB[0]) / 2, (refA[1] + refB[1]) / 2];
          const p1: Point2D = [mid[0] - uDir[0] * 250, mid[1] - uDir[1] * 250];
          const p2: Point2D = [mid[0] + uDir[0] * 250, mid[1] + uDir[1] * 250];
          const roadColor = special ? '#FED7AA' : layer.fillColor || '#E2E8F0';
          const strokeW = Math.max(0.45, ((special ? special.widthM : result.params.rV) * scale));
          const segsToDraw = getClippedPolylines([p1, p2], clipCfg.roads, boundaryClipCtx);
          segsToDraw.forEach((seg) => {
            if (seg.length < 2) return;
            parts.push(
              `<polyline points="${buildPolylinePoints(seg, toMm)}" fill="none" stroke="${escapeXml(roadColor)}" stroke-opacity="${special ? 0.9 : 0.72}" stroke-width="${strokeW.toFixed(2)}"/>`
            );
          });
        });
      }
      parts.push(`</g>`);
    } else if (layer.id === 'blocks') {
      parts.push(`<g opacity="${op}">`);
      const useCadPaletteStroke = !layer.strokeColor || layer.strokeColor.toUpperCase() === '#1D4ED8';
      result.blocks.forEach((blk) => {
        if (blk.id === '__IMPORTED_PLOTS__' || blk.rect.length < 3) return;
        const isExcl = Boolean(state.blockMetadata?.[blk.id]?.isExcludedFromDivision);
        const customFill =
          isExcl && state.blockMetadata?.[blk.id]?.excludedColorHex
            ? state.blockMetadata[blk.id].excludedColorHex!
            : layer.fillColor && layer.fillColor !== 'transparent'
            ? layer.fillColor
            : 'none';
        const blkStroke = blk.isSample
          ? '#D97706'
          : !blk.complete && useCadPaletteStroke
          ? '#B91C1C'
          : layer.strokeColor || '#1D4ED8';
        const baseSw = layer.strokeWidth ?? 0.42;
        const blkSw = blk.isSample ? +(baseSw * 1.35).toFixed(2) : baseSw;
        const dashAttr = !blk.complete && !blk.isSample ? ' stroke-dasharray="1.6 1.0"' : '';
        const fillOpacityAttr = customFill === 'none' ? '' : ' fill-opacity="0.35"';
        const ringsToDraw = getClippedPolygonRings(blk.rect, clipCfg.blocks, boundaryClipCtx);
        ringsToDraw.forEach((ring) => {
          if (ring.length < 3) return;
          parts.push(
            `<polygon data-layer="blocks" points="${buildPolygonPoints(ring, toMm)}" fill="${escapeXml(customFill)}"${fillOpacityAttr} stroke="${escapeXml(blkStroke)}" stroke-width="${blkSw}"${dashAttr}/>`
          );
        });
      });
      parts.push(`</g>`);
    } else if (layer.id === 'plots') {
      parts.push(`<g opacity="${op}">`);
      classifiedPlots.fullPlots.forEach((p) => {
        const fill = layer.fillColor || '#FFFFFF';
        const stroke = layer.strokeColor || '#475569';
        const ringsToDraw = getClippedPolygonRings(p.rect, clipCfg.plots, boundaryClipCtx);
        ringsToDraw.forEach((ring) => {
          if (ring.length < 3) return;
          parts.push(
            `<polygon points="${buildPolygonPoints(ring, toMm)}" fill="${escapeXml(fill)}" fill-opacity="0.96" stroke="${escapeXml(stroke)}" stroke-width="${layer.strokeWidth ?? 0.22}"/>`
          );
        });
      });
      parts.push(`</g>`);
    } else if (layer.id === 'half_plots_other') {
      parts.push(`<g opacity="${op}">`);
      const fill = layer.fillColor || '#FECACA';
      const stroke = layer.strokeColor || '#DC2626';
      classifiedPlots.otherHalfPlots.forEach((hp) => {
        const ringsToDraw = getClippedPolygonRings(hp.rect, clipCfg.halfPlots, boundaryClipCtx);
        ringsToDraw.forEach((ring) => {
          if (ring.length < 3) return;
          parts.push(
            `<polygon points="${buildPolygonPoints(ring, toMm)}" fill="${escapeXml(fill)}" fill-opacity="0.88" stroke="${escapeXml(stroke)}" stroke-width="${layer.strokeWidth ?? 0.26}" stroke-dasharray="0.7 0.45"/>`
          );
        });
      });
      parts.push(`</g>`);
    } else if (layer.id === 'half_plots_valid') {
      parts.push(`<g opacity="${op}">`);
      const fill = layer.fillColor || '#CCFBF1';
      const stroke = layer.strokeColor || '#0F766E';
      classifiedPlots.validHalfPlots.forEach((hp) => {
        const ringsToDraw = getClippedPolygonRings(hp.rect, clipCfg.halfPlots, boundaryClipCtx);
        ringsToDraw.forEach((ring) => {
          if (ring.length < 3) return;
          parts.push(
            `<polygon points="${buildPolygonPoints(ring, toMm)}" fill="${escapeXml(fill)}" fill-opacity="0.94" stroke="${escapeXml(stroke)}" stroke-width="${layer.strokeWidth ?? 0.3}"/>`
          );
        });
      });
      parts.push(`</g>`);
    } else if (layer.id === 'special_plots') {
      const plotsToDraw =
        result.allEvaluatedPlots && result.allEvaluatedPlots.length > 0
          ? result.allEvaluatedPlots
          : result.plots;
      parts.push(`<g opacity="${op}">`);
      plotsToDraw.forEach((p) => {
        const meta = state.plotMetadata?.[p.id];
        const blockMeta = state.blockMetadata?.[p.block];
        if (!meta?.isExcludedFromDivision && !blockMeta?.isExcludedFromDivision && !p.specialAreaName) {
          return;
        }
        const isHalf = isGeneratedPlotHalfPlot(p);
        const shouldClipPlot = isHalf ? clipCfg.halfPlots : clipCfg.plots;
        const fill =
          meta?.excludedColorHex ||
          blockMeta?.excludedColorHex ||
          layer.fillColor ||
          '#C4B5FD';
        const ringsToDraw = getClippedPolygonRings(p.rect, shouldClipPlot, boundaryClipCtx);
        ringsToDraw.forEach((ring) => {
          if (ring.length < 3) return;
          parts.push(
            `<polygon points="${buildPolygonPoints(ring, toMm)}" fill="${escapeXml(fill)}" fill-opacity="0.82" stroke="${escapeXml(layer.strokeColor || '#7C3AED')}" stroke-width="${layer.strokeWidth ?? 0.35}"/>`
          );
        });
      });
      (result.specialAreas || []).forEach((sa) => {
        if (sa.ring.length < 3) return;
        parts.push(
          `<polygon points="${buildPolygonPoints(sa.ring, toMm)}" fill="none" stroke="#7C3AED" stroke-width="0.5" stroke-dasharray="1.5 0.8"/>`
        );
      });
      parts.push(`</g>`);
    } else if (layer.id === 'wadis') {
      parts.push(`<g opacity="${op}">`);
      const wadiLines: Point2D[][] = [];
      (state.wadiItems || []).forEach((wItem) => {
        if (wItem.coords.length >= 2) {
          wadiLines.push(wItem.coords.map((pt) => result.fwd(pt)));
        }
      });
      if (wadiLines.length === 0 && state.prebuiltSubdivision?.wadiLinesLonLat) {
        state.prebuiltSubdivision.wadiLinesLonLat.forEach((wl) => {
          if (wl.coords.length >= 2) wadiLines.push(wl.coords.map((pt) => result.fwd(pt)));
        });
      }
      wadiLines.forEach((line) => {
        parts.push(
          `<polyline points="${buildPolylinePoints(line, toMm)}" fill="none" stroke="${escapeXml(layer.strokeColor || '#0284C7')}" stroke-width="${layer.strokeWidth ?? 0.6}" stroke-linecap="round" stroke-linejoin="round"/>`
        );
      });
      parts.push(`</g>`);
    } else if (layer.id === 'extra_layers') {
      parts.push(`<g opacity="${op}">`);
      (state.extraOverlayLayers || []).forEach((extra) => {
        const col = extra.colorHex || layer.strokeColor || '#F59E0B';
        extra.polygonsLonLat.forEach((poly) => {
          const utm = poly.ring.map((pt) => result.fwd(pt));
          parts.push(
            `<polygon points="${buildPolygonPoints(utm, toMm)}" fill="${escapeXml(col)}" fill-opacity="0.28" stroke="${escapeXml(col)}" stroke-width="0.3"/>`
          );
        });
        extra.linesLonLat.forEach((ln) => {
          const utm = ln.coords.map((pt) => result.fwd(pt));
          parts.push(
            `<polyline points="${buildPolylinePoints(utm, toMm)}" fill="none" stroke="${escapeXml(col)}" stroke-width="0.4"/>`
          );
        });
        extra.pointsLonLat.forEach((pt) => {
          const [px, py] = toMm(result.fwd(pt.coord));
          parts.push(`<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="0.9" fill="${escapeXml(col)}"/>`);
        });
      });
      parts.push(`</g>`);
    }
  }

  // Crisp dashed red Farm Boundary outline drawn above ground/roads/blocks so perimeter stays clear
  if (boundaryLayerCfg && result.bring.length >= 3) {
    const bOp = boundaryLayerCfg.opacity ?? 1;
    boundaryRingsForDraw.forEach((bRing) => {
      if (bRing.length < 3) return;
      parts.push(
        `<polygon data-layer="boundary-stroke" points="${buildPolygonPoints(bRing, toMm)}" fill="none" stroke="${escapeXml(boundaryLayerCfg.strokeColor || '#B91C1C')}" stroke-width="${boundaryLayerCfg.strokeWidth ?? 0.55}" stroke-dasharray="1.8 1.2" stroke-opacity="${bOp}"/>`
      );
    });
  }

  // 3b. GIS Spatial Analysis Overlay (Buffer zones & Highlighted Target Features — drawn beneath vector IDs so labels stay crisp)
  const activeAnalysisOverlay = frame.gisAnalysisOverlay?.enabled
    ? frame.gisAnalysisOverlay
    : null;
  const analysisOverlayGeom = activeAnalysisOverlay
    ? computeMapOverlayAnalysisGeometry(activeAnalysisOverlay, {
        savedCase,
        state,
        result,
      })
    : null;

  if (activeAnalysisOverlay && analysisOverlayGeom) {
    if (analysisOverlayGeom.zonePolygonsUtm.length > 0) {
      const zoneFill =
        activeAnalysisOverlay.zoneFillColor ||
        (activeAnalysisOverlay.kind === 'buffer' ? '#0EA5E9' : '#38BDF8');
      parts.push(`<g data-layer="gis-analysis-zones" opacity="0.28">`);
      analysisOverlayGeom.zonePolygonsUtm.forEach((ring) => {
        if (ring.length < 3) return;
        parts.push(
          `<polygon points="${buildPolygonPoints(ring, toMm)}" fill="${escapeXml(zoneFill)}" stroke="none"/>`
        );
      });
      parts.push(`</g>`);
      const zoneStroke = activeAnalysisOverlay.zoneStrokeColor || '#0284C7';
      if (analysisOverlayGeom.zonePolygonsUtm.length <= 24) {
        parts.push(`<g data-layer="gis-analysis-zone-borders">`);
        analysisOverlayGeom.zonePolygonsUtm.forEach((ring) => {
          if (ring.length < 3) return;
          parts.push(
            `<polygon points="${buildPolygonPoints(ring, toMm)}" fill="none" stroke="${escapeXml(zoneStroke)}" stroke-width="0.32" stroke-dasharray="1.2 0.7" stroke-opacity="0.85"/>`
          );
        });
        parts.push(`</g>`);
      }
    }

    if (analysisOverlayGeom.matchedFeatures.length > 0) {
      const isThematic = activeAnalysisOverlay.kind === 'thematic';
      const defaultFill =
        activeAnalysisOverlay.highlightFillColor ||
        (activeAnalysisOverlay.kind === 'buffer' ? '#EF4444' : '#F59E0B');
      const defaultStroke =
        activeAnalysisOverlay.highlightStrokeColor ||
        (activeAnalysisOverlay.kind === 'buffer' ? '#991B1B' : '#B45309');
      parts.push(`<g data-layer="gis-analysis-highlights">`);
      analysisOverlayGeom.matchedFeatures.forEach((feat) => {
        const fFill = feat.fillColorHex || defaultFill;
        const fStroke = feat.strokeColorHex || defaultStroke;
        feat.ringsUtm.forEach((ring) => {
          if (ring.length >= 3) {
            parts.push(
              `<polygon points="${buildPolygonPoints(ring, toMm)}" fill="${escapeXml(fFill)}" fill-opacity="${isThematic ? '0.72' : '0.52'}" stroke="${escapeXml(fStroke)}" stroke-width="${isThematic ? '0.32' : '0.48'}"/>`
            );
          } else if (ring.length >= 2) {
            parts.push(
              `<polyline points="${buildPolylinePoints(ring, toMm)}" fill="none" stroke="${escapeXml(fStroke)}" stroke-width="0.65"/>`
            );
          }
        });
      });
      parts.push(`</g>`);
    }
  }

  // Render other active/visible open projects inside the map frame with identical high-fidelity style
  const secondaryVisibleCases = context.savedCases.filter(
    (c) => c.id !== savedCase?.id && isCaseVisibleOnMap(c, context.activeCaseId)
  );
  if (secondaryVisibleCases.length > 0) {
    parts.push(`<g data-layer="co-visible-open-projects">`);
    secondaryVisibleCases.forEach((sc) => {
      const secProj = resolveProjectGisData(sc.id, context);
      if (!secProj.result) return;
      const secResult = secProj.result;
      const secState = secProj.state;
      const secBoundaryCtx = resolveOfficialBoundaryContext(secState, secResult);

      const secBrings = secBoundaryCtx && secBoundaryCtx.ringsUtm.length > 1 ? secBoundaryCtx.ringsUtm : [secResult.bring];
      secBrings.forEach((bRing) => {
        if (bRing.length < 3) return;
        parts.push(
          `<polygon points="${buildPolygonPoints(bRing, toMm)}" fill="none" stroke="#2563EB" stroke-width="0.55" stroke-dasharray="3 2"/>`
        );
      });

      secResult.plots.forEach((p) => {
        const rings = getClippedPolygonRings(p.rect, clipCfg.plots, secBoundaryCtx);
        rings.forEach((ring) => {
          if (ring.length < 3) return;
          parts.push(
            `<polygon points="${buildPolygonPoints(ring, toMm)}" fill="#FFFFFF" fill-opacity="0.95" stroke="#475569" stroke-width="0.22"/>`
          );
        });
      });
    });
    parts.push(`</g>`);
  }

  // 4. Vector Map Labels (Block IDs, Plot IDs, Other Labels)
  const lbl = frame.labels;
  const anchor =
    lbl.textAlign === 'left' ? 'start' : lbl.textAlign === 'right' ? 'end' : 'middle';
  const blockFontMm = Math.max(1.2, (lbl.blockFontSizePx || 8) * 0.32);
  const plotFontMm = Math.max(0.8, (lbl.plotFontSizePx || 5.5) * 0.25);

  if (lbl.showBlockIds && layerById['blocks']) {
    const customLabelColor =
      lbl.textColor && lbl.textColor.toUpperCase() !== '#0F172A' ? lbl.textColor : null;
    result.blocks.forEach((blk) => {
      if (blk.id === '__IMPORTED_PLOTS__' || blk.rect.length < 3) return;
      const preferredPos =
        lbl.placement === 'centroid'
          ? blk.centerUtm
          : getLabelPosForRect(blk.rect, lbl.placement);
      let posUtm: Point2D | null = preferredPos;
      if (clipCfg.blocks && boundaryClipCtx) {
        const clippedRings = clipPolygonRingToBoundaryUtm(blk.rect, boundaryClipCtx);
        posUtm = findSafeClippedLabelPointUtm(clippedRings, preferredPos, boundaryClipCtx);
      }
      if (!posUtm) return;
      const [lx, ly] = toMm(posUtm);
      const blkTextFill = customLabelColor || (!blk.complete ? '#991B1B' : '#1E3A8A');
      const halfInBlk =
        validHalfCountByBlock.get(blk.id) ?? blk.validHalfPlotsInBlock ?? 0;
      const showPartialSubtitle = !blk.complete && lbl.showOtherLabels;
      const titleY = showPartialSubtitle ? ly - blockFontMm * 0.42 : ly;
      parts.push(
        `<text x="${lx.toFixed(2)}" y="${titleY.toFixed(2)}" text-anchor="${anchor}" dominant-baseline="central" font-family="${escapeXml(lbl.fontFamily)}, sans-serif" font-size="${blockFontMm.toFixed(2)}" font-weight="800" fill="${escapeXml(blkTextFill)}" stroke="${escapeXml(lbl.haloColor)}" stroke-width="0.45" paint-order="stroke">${escapeXml(blk.id)}</text>`
      );
      if (showPartialSubtitle) {
        const subParts = [`${blk.nf} ${blk.nf === 1 ? 'plot' : 'plots'}`];
        if (halfInBlk > 0) subParts.push(`${halfInBlk} half`);
        parts.push(
          `<text x="${lx.toFixed(2)}" y="${(ly + blockFontMm * 0.56).toFixed(2)}" text-anchor="${anchor}" dominant-baseline="central" font-family="${escapeXml(lbl.fontFamily)}, sans-serif" font-size="${(blockFontMm * 0.68).toFixed(2)}" font-weight="600" fill="#B91C1C" stroke="${escapeXml(lbl.haloColor)}" stroke-width="0.32" paint-order="stroke">${escapeXml(subParts.join(' + '))}</text>`
        );
      }
    });
  }

  if (lbl.showPlotIds) {
    if (layerById['plots']) {
      classifiedPlots.fullPlots.forEach((p) => {
        if (p.rect.length < 3) return;
        const preferredPos =
          lbl.placement === 'centroid'
            ? p.centerUtm
            : getLabelPosForRect(p.rect, lbl.placement);
        let posUtm: Point2D | null = preferredPos;
        if (clipCfg.plots && boundaryClipCtx) {
          const clippedRings = clipPolygonRingToBoundaryUtm(p.rect, boundaryClipCtx);
          posUtm = findSafeClippedLabelPointUtm(clippedRings, preferredPos, boundaryClipCtx);
        }
        if (!posUtm) return;
        const [lx, ly] = toMm(posUtm);
        const shortPlotLabel = p.no ? `P${p.no}` : p.id;
        parts.push(
          `<text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" text-anchor="${anchor}" dominant-baseline="central" font-family="${escapeXml(lbl.fontFamily)}, sans-serif" font-size="${plotFontMm.toFixed(2)}" font-weight="600" fill="#1E293B" stroke="${escapeXml(lbl.haloColor)}" stroke-width="0.28" paint-order="stroke">${escapeXml(shortPlotLabel)}</text>`
        );
      });
    }
    if (layerById['half_plots_valid']) {
      classifiedPlots.validHalfPlots.forEach((hp) => {
        if (hp.rect.length < 3) return;
        const preferredPos =
          lbl.placement === 'centroid'
            ? hp.centerUtm
            : getLabelPosForRect(hp.rect, lbl.placement);
        let posUtm: Point2D | null = preferredPos;
        if (clipCfg.halfPlots && boundaryClipCtx) {
          const clippedRings = clipPolygonRingToBoundaryUtm(hp.rect, boundaryClipCtx);
          posUtm = findSafeClippedLabelPointUtm(clippedRings, preferredPos, boundaryClipCtx);
        }
        if (!posUtm) return;
        const [lx, ly] = toMm(posUtm);
        parts.push(
          `<text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" text-anchor="${anchor}" dominant-baseline="central" font-family="${escapeXml(lbl.fontFamily)}, sans-serif" font-size="${(plotFontMm * 0.9).toFixed(2)}" font-weight="700" fill="#0F766E" stroke="${escapeXml(lbl.haloColor)}" stroke-width="0.25" paint-order="stroke">${escapeXml(hp.label)}</text>`
        );
      });
    }
    if (layerById['half_plots_other']) {
      classifiedPlots.otherHalfPlots.forEach((hp) => {
        if (hp.rect.length < 3) return;
        const preferredPos =
          lbl.placement === 'centroid'
            ? hp.centerUtm
            : getLabelPosForRect(hp.rect, lbl.placement);
        let posUtm: Point2D | null = preferredPos;
        if (clipCfg.halfPlots && boundaryClipCtx) {
          const clippedRings = clipPolygonRingToBoundaryUtm(hp.rect, boundaryClipCtx);
          posUtm = findSafeClippedLabelPointUtm(clippedRings, preferredPos, boundaryClipCtx);
        }
        if (!posUtm) return;
        const [lx, ly] = toMm(posUtm);
        parts.push(
          `<text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" text-anchor="${anchor}" dominant-baseline="central" font-family="${escapeXml(lbl.fontFamily)}, sans-serif" font-size="${(plotFontMm * 0.85).toFixed(2)}" font-weight="600" fill="#991B1B" stroke="${escapeXml(lbl.haloColor)}" stroke-width="0.25" paint-order="stroke">${escapeXml(hp.label)}</text>`
        );
      });
    }
  }

  if (lbl.showOtherLabels) {
    (result.specialAreas || []).forEach((sa) => {
      if (sa.ring.length < 3) return;
      const posUtm = getLabelPosForRect(sa.ring, lbl.placement);
      const [lx, ly] = toMm(posUtm);
      parts.push(
        `<text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" text-anchor="${anchor}" dominant-baseline="central" font-family="${escapeXml(lbl.fontFamily)}, sans-serif" font-size="${blockFontMm.toFixed(2)}" font-weight="700" fill="#6D28D9" stroke="#FFFFFF" stroke-width="0.4" paint-order="stroke">${escapeXml(sa.name)}</text>`
      );
    });
  }

  // 4b. GIS Analysis Shortest-Distance Lines & Labels (drawn above map features & plot IDs)
  if (
    activeAnalysisOverlay &&
    analysisOverlayGeom &&
    activeAnalysisOverlay.showDistanceLines !== false &&
    analysisOverlayGeom.distanceSegments.length > 0
  ) {
    const showLbls = activeAnalysisOverlay.showDistanceLabels !== false;
    const lineCol = activeAnalysisOverlay.highlightStrokeColor || '#DC2626';
    parts.push(`<g data-layer="gis-analysis-distance-lines">`);
    analysisOverlayGeom.distanceSegments.slice(0, 50).forEach((seg, idx) => {
      const [x1, y1] = toMm(seg.fromUtm);
      const [x2, y2] = toMm(seg.toUtm);
      const segMmLen = Math.hypot(x2 - x1, y2 - y1);
      if (segMmLen < 0.2) return;
      parts.push(
        `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${escapeXml(lineCol)}" stroke-width="0.36" stroke-dasharray="0.9 0.55"/>` +
          `<circle cx="${x1.toFixed(2)}" cy="${y1.toFixed(2)}" r="0.55" fill="${escapeXml(lineCol)}"/>` +
          `<circle cx="${x2.toFixed(2)}" cy="${y2.toFixed(2)}" r="0.55" fill="#0284C7"/>`
      );
      if (showLbls && idx < 35 && segMmLen >= 2.2) {
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        parts.push(
          `<text x="${mx.toFixed(2)}" y="${my.toFixed(2)}" text-anchor="middle" dominant-baseline="central" font-family="JetBrains Mono, monospace" font-size="1.85" font-weight="800" fill="#991B1B" stroke="#FFFFFF" stroke-width="0.4" paint-order="stroke">${seg.distM.toFixed(1)}m</text>`
        );
      }
    });
    parts.push(`</g>`);
  }

  parts.push(`</g>`);

  // 4c. On-Map GIS Analysis Count & Summary Badge (kept unrotated inside clip path)
  if (
    activeAnalysisOverlay &&
    analysisOverlayGeom &&
    activeAnalysisOverlay.showCountBadge !== false
  ) {
    const badgeFont: SvgFontSpec = {
      fontSizeMm: 2.25,
      fontFamily: 'Plus Jakarta Sans',
      fontWeight: 800,
    };
    const maxBadgeW = Math.max(24, w - 5);
    const measuredW = measureTextWidthMm(analysisOverlayGeom.summaryBadgeText, badgeFont) + 5;
    const badgeW = Math.min(maxBadgeW, Math.max(36, measuredW));
    const badgeText = truncateTextToWidthMm(
      analysisOverlayGeom.summaryBadgeText,
      badgeW - 4.4,
      badgeFont
    );
    const badgeH = 5.8;
    const bx = x + 2.4;
    const by = y + 2.4;
    const accent =
      activeAnalysisOverlay.kind === 'buffer'
        ? '#38BDF8'
        : activeAnalysisOverlay.kind === 'distance'
        ? '#F59E0B'
        : '#22C55E';
    parts.push(
      `<g data-layer="gis-analysis-badge">` +
        `<rect x="${bx.toFixed(2)}" y="${by.toFixed(2)}" width="${badgeW.toFixed(2)}" height="${badgeH.toFixed(2)}" rx="1.4" fill="#0B1220" fill-opacity="0.92" stroke="${accent}" stroke-width="0.32"/>` +
        `<text x="${(bx + 2.2).toFixed(2)}" y="${(by + badgeH / 2 + 0.1).toFixed(2)}" text-anchor="start" dominant-baseline="central" font-family="Plus Jakarta Sans, sans-serif" font-size="2.25" font-weight="800" fill="#F8FAFC">${escapeXml(badgeText)}</text>` +
        `</g>`
    );
  }

  parts.push(`</g>`);

  // Frame border
  if (borderW > 0 && borderCol !== 'transparent') {
    parts.push(
      `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="none" stroke="${escapeXml(borderCol)}" stroke-width="${borderW}"/>`
    );
  }

  // Optional Neatline Coordinate Ticks (UTM or WGS84)
  if (frame.showNeatlineCoords) {
    const xTicks = 3;
    const yTicks = 3;
    for (let i = 0; i <= xTicks; i++) {
      const frac = (i + 0.5) / (xTicks + 1);
      const ux = extent.minX + spanX * frac;
      const tx = x + w * frac;
      const label =
        frame.coordFormat === 'wgs84'
          ? `${result.inv([ux, extent.minY])[0].toFixed(4)}°E`
          : `${Math.round(ux)}E`;
      parts.push(
        `<line x1="${tx.toFixed(2)}" y1="${y.toFixed(2)}" x2="${tx.toFixed(2)}" y2="${(y - 1.5).toFixed(2)}" stroke="#0F172A" stroke-width="0.25"/>` +
          `<text x="${tx.toFixed(2)}" y="${(y - 2.3).toFixed(2)}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="2.1" fill="#334155">${label}</text>` +
          `<line x1="${tx.toFixed(2)}" y1="${(y + h).toFixed(2)}" x2="${tx.toFixed(2)}" y2="${(y + h + 1.5).toFixed(2)}" stroke="#0F172A" stroke-width="0.25"/>` +
          `<text x="${tx.toFixed(2)}" y="${(y + h + 3.8).toFixed(2)}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="2.1" fill="#334155">${label}</text>`
      );
    }
    for (let j = 0; j <= yTicks; j++) {
      const frac = (j + 0.5) / (yTicks + 1);
      const uy = extent.maxY - spanY * frac;
      const ty = y + h * frac;
      const label =
        frame.coordFormat === 'wgs84'
          ? `${result.inv([extent.minX, uy])[1].toFixed(4)}°N`
          : `${Math.round(uy)}N`;
      parts.push(
        `<line x1="${x.toFixed(2)}" y1="${ty.toFixed(2)}" x2="${(x - 1.5).toFixed(2)}" y2="${ty.toFixed(2)}" stroke="#0F172A" stroke-width="0.25"/>` +
          `<text x="${(x - 2.2).toFixed(2)}" y="${ty.toFixed(2)}" text-anchor="end" dominant-baseline="central" font-family="JetBrains Mono, monospace" font-size="2.0" fill="#334155">${label}</text>`
      );
    }
  }

  return `${rotWrapStart}${parts.join('')}${rotWrapEnd}`;
}

function renderLegendSvg(
  el: LegendElement,
  allPageElements: LayoutElement[],
  context: PrintLayoutRenderContext
): string {
  const x = el.xMm;
  const y = el.yMm;
  const w = Math.max(20, el.widthMm);
  const h = Math.max(18, el.heightMm);

  const linkedMap =
    (el.linkedMapFrameId
      ? (allPageElements.find((e) => e.id === el.linkedMapFrameId && e.type === 'map') as MapFrameElement | undefined)
      : (allPageElements.find((e) => e.type === 'map') as MapFrameElement | undefined)) || null;

  let entries: LegendEntryConfig[] = el.entries;
  if (el.autoSyncWithMap && linkedMap) {
    entries = syncLegendEntriesWithMap(linkedMap, el.entries);
  }
  const visibleEntries = entries.filter((e) => e.visible);

  // Compute live feature counts if linkedMap & showCounts
  const countsMap: Record<string, number> = {};
  if (el.showCounts && linkedMap) {
    const proj = resolveProjectGisData(linkedMap.projectId, context);
    if (proj.result) {
      const classified = classifyPrintLayoutPlotsAndHalves(proj.result, proj.state);
      countsMap.boundaries = proj.result.bring.length >= 3 ? 1 : 0;
      countsMap.blocks = proj.result.blocks.filter((b) => b.id !== '__IMPORTED_PLOTS__').length;
      countsMap.plots = classified.fullPlots.length;
      countsMap.half_plots_valid = classified.validHalfPlots.length;
      countsMap.half_plots_other = classified.otherHalfPlots.length;
      countsMap.wadis = (proj.state.wadiItems?.length || 0) + (proj.state.prebuiltSubdivision?.wadiLinesLonLat?.length || 0);
      countsMap.roads = (proj.state.roadItems?.length || 0) + (proj.state.specialRoads?.length || 0) + (proj.result.roads?.length || 0);
      countsMap.special_plots = Object.values(proj.state.plotMetadata || {}).filter((m) => m.isExcludedFromDivision).length;
      countsMap.extra_layers = proj.state.extraOverlayLayers?.length || 0;
    }
  }

  const titleMm = Math.max(2.2, (el.titleFontSizePt || 10) * 0.3527);
  const itemMm = Math.max(1.8, (el.itemFontSizePt || 8) * 0.3527);
  const cols = el.columns === 2 ? 2 : 1;
  const pad = 2.8;
  const innerW = w - pad * 2;
  const colW = innerW / cols;

  const lines: string[] = [];
  lines.push(
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(el.backgroundColor || '#FFFFFF')}" stroke="${escapeXml(el.borderColor || '#0F172A')}" stroke-width="${el.borderWidthMm ?? 0.35}" rx="0.8"/>`
  );
  const titleFont: SvgFontSpec = {
    fontSizeMm: titleMm,
    fontFamily: el.fontFamily,
    fontWeight: '800',
  };
  const safeTitle = truncateTextToWidthMm(el.title || 'Fure', innerW, titleFont);
  lines.push(
    `<text x="${(x + pad).toFixed(2)}" y="${(y + pad + titleMm * 0.85).toFixed(2)}" font-family="${escapeXml(el.fontFamily)}, sans-serif" font-size="${titleMm.toFixed(2)}" font-weight="800" fill="${escapeXml(el.textColor)}">${escapeXml(safeTitle)}</text>`
  );
  lines.push(
    `<line x1="${(x + pad).toFixed(2)}" y1="${(y + pad + titleMm + 1.4).toFixed(2)}" x2="${(x + w - pad).toFixed(2)}" y2="${(y + pad + titleMm + 1.4).toFixed(2)}" stroke="#CBD5E1" stroke-width="0.2"/>`
  );

  const startY = y + pad + titleMm + 3.2;
  const rowH = Math.max(4.4, itemMm + 2.1);
  const itemFont: SvgFontSpec = {
    fontSizeMm: itemMm,
    fontFamily: el.fontFamily,
    fontWeight: '600',
  };
  const maxLabelW = Math.max(8, colW - 8.0);

  visibleEntries.forEach((item, idx) => {
    const colIdx = idx % cols;
    const rowIdx = Math.floor(idx / cols);
    const ix = x + pad + colIdx * colW;
    const iy = startY + rowIdx * rowH;
    if (iy + 3 > y + h - 1) return;

    // Swatch symbol
    if (item.symbolType === 'line') {
      lines.push(
        `<line x1="${ix.toFixed(2)}" y1="${(iy + 1.5).toFixed(2)}" x2="${(ix + 5.2).toFixed(2)}" y2="${(iy + 1.5).toFixed(2)}" stroke="${escapeXml(item.strokeColor || item.color)}" stroke-width="0.8" stroke-linecap="round"/>`
      );
    } else if (item.symbolType === 'point') {
      lines.push(
        `<circle cx="${(ix + 2.6).toFixed(2)}" cy="${(iy + 1.5).toFixed(2)}" r="1.4" fill="${escapeXml(item.color)}" stroke="${escapeXml(item.strokeColor)}" stroke-width="0.25"/>`
      );
    } else if (item.symbolType === 'hatch' || item.layerKey === 'half_plots_other') {
      lines.push(
        `<rect x="${ix.toFixed(2)}" y="${iy.toFixed(2)}" width="5.2" height="3.2" fill="${escapeXml(item.color)}" stroke="${escapeXml(item.strokeColor)}" stroke-width="0.32" stroke-dasharray="1.1 0.65" rx="0.3"/>`
      );
    } else {
      lines.push(
        `<rect x="${ix.toFixed(2)}" y="${iy.toFixed(2)}" width="5.2" height="3.2" fill="${escapeXml(item.color)}" stroke="${escapeXml(item.strokeColor)}" stroke-width="0.28" rx="0.3"/>`
      );
    }

    const cnt = el.showCounts ? (item.count ?? countsMap[item.layerKey]) : undefined;
    const rawLblText = cnt !== undefined && cnt > 0 ? `${item.label} (${cnt})` : item.label;
    const safeLblText = truncateTextToWidthMm(rawLblText, maxLabelW, itemFont);
    lines.push(
      `<text x="${(ix + 6.8).toFixed(2)}" y="${(iy + 2.2).toFixed(2)}" font-family="${escapeXml(el.fontFamily)}, sans-serif" font-size="${itemMm.toFixed(2)}" font-weight="600" fill="${escapeXml(el.textColor)}">${escapeXml(safeLblText)}</text>`
    );
  });

  return `<g opacity="${el.opacity ?? 1}" transform="rotate(${el.rotationDeg || 0} ${(x + w / 2).toFixed(2)} ${(y + h / 2).toFixed(2)})">${lines.join('')}</g>`;
}

function renderNorthArrowSvg(
  el: NorthArrowElement,
  allPageElements: LayoutElement[]
): string {
  const x = el.xMm;
  const y = el.yMm;
  const w = Math.max(8, el.widthMm);
  const h = Math.max(10, el.heightMm);
  const cx = x + w / 2;
  const cy = y + h / 2;

  const linkedMap = el.linkedMapFrameId
    ? (allPageElements.find((e) => e.id === el.linkedMapFrameId && e.type === 'map') as MapFrameElement | undefined)
    : null;
  const rot = (el.rotationDeg || 0) + (linkedMap?.mapRotationDeg || 0);
  const col = el.color || '#0F172A';
  const sec = el.secondaryColor || '#FFFFFF';

  const body: string[] = [];
  if (el.backgroundColor && el.backgroundColor !== 'transparent') {
    body.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(el.backgroundColor)}" stroke="${escapeXml(el.borderColor || 'transparent')}" stroke-width="${el.borderWidthMm || 0}" rx="1"/>`
    );
  }

  const labelY = y + h * 0.22;
  const topY = y + h * 0.3;
  const botY = y + h * 0.9;
  const midY = y + h * 0.72;
  const halfW = w * 0.28;

  body.push(
    `<text x="${cx.toFixed(2)}" y="${labelY.toFixed(2)}" text-anchor="middle" dominant-baseline="central" font-family="Plus Jakarta Sans, sans-serif" font-size="${(h * 0.22).toFixed(2)}" font-weight="900" fill="${escapeXml(col)}">N</text>`
  );

  if (el.style === 'minimal') {
    body.push(
      `<line x1="${cx.toFixed(2)}" y1="${topY.toFixed(2)}" x2="${cx.toFixed(2)}" y2="${botY.toFixed(2)}" stroke="${escapeXml(col)}" stroke-width="0.65" stroke-linecap="round"/>` +
        `<polyline points="${(cx - halfW * 0.7).toFixed(2)},${(topY + h * 0.16).toFixed(2)} ${cx.toFixed(2)},${topY.toFixed(2)} ${(cx + halfW * 0.7).toFixed(2)},${(topY + h * 0.16).toFixed(2)}" fill="none" stroke="${escapeXml(col)}" stroke-width="0.65" stroke-linecap="round" stroke-linejoin="round"/>`
    );
  } else if (el.style === 'compass') {
    const r = Math.min(w, h) * 0.32;
    const ccy = y + h * 0.62;
    body.push(
      `<circle cx="${cx.toFixed(2)}" cy="${ccy.toFixed(2)}" r="${r.toFixed(2)}" fill="${escapeXml(sec)}" stroke="${escapeXml(col)}" stroke-width="0.45"/>` +
        `<polygon points="${cx.toFixed(2)},${(ccy - r).toFixed(2)} ${(cx + r * 0.28).toFixed(2)},${ccy.toFixed(2)} ${cx.toFixed(2)},${ccy.toFixed(2)}" fill="${escapeXml(col)}"/>` +
        `<polygon points="${cx.toFixed(2)},${(ccy - r).toFixed(2)} ${(cx - r * 0.28).toFixed(2)},${ccy.toFixed(2)} ${cx.toFixed(2)},${ccy.toFixed(2)}" fill="${escapeXml(sec)}" stroke="${escapeXml(col)}" stroke-width="0.28"/>` +
        `<polygon points="${cx.toFixed(2)},${(ccy + r).toFixed(2)} ${(cx + r * 0.22).toFixed(2)},${ccy.toFixed(2)} ${(cx - r * 0.22).toFixed(2)},${ccy.toFixed(2)}" fill="none" stroke="${escapeXml(col)}" stroke-width="0.28"/>`
    );
  } else if (el.style === 'modern') {
    body.push(
      `<polygon points="${cx.toFixed(2)},${topY.toFixed(2)} ${(cx + halfW).toFixed(2)},${botY.toFixed(2)} ${cx.toFixed(2)},${midY.toFixed(2)} ${(cx - halfW).toFixed(2)},${botY.toFixed(2)}" fill="${escapeXml(col)}"/>`
    );
  } else {
    // classic split black/white needle
    body.push(
      `<polygon points="${cx.toFixed(2)},${topY.toFixed(2)} ${cx.toFixed(2)},${midY.toFixed(2)} ${(cx - halfW).toFixed(2)},${botY.toFixed(2)}" fill="${escapeXml(col)}" stroke="${escapeXml(col)}" stroke-width="0.3"/>` +
        `<polygon points="${cx.toFixed(2)},${topY.toFixed(2)} ${(cx + halfW).toFixed(2)},${botY.toFixed(2)} ${cx.toFixed(2)},${midY.toFixed(2)}" fill="${escapeXml(sec)}" stroke="${escapeXml(col)}" stroke-width="0.3"/>`
    );
  }

  return `<g opacity="${el.opacity ?? 1}" transform="rotate(${rot.toFixed(2)} ${cx.toFixed(2)} ${cy.toFixed(2)})">${body.join('')}</g>`;
}

function renderScaleBarSvg(
  el: ScaleBarElement,
  allPageElements: LayoutElement[]
): string {
  const x = el.xMm;
  const y = el.yMm;
  const w = Math.max(20, el.widthMm);
  const h = Math.max(8, el.heightMm);

  const linkedMap =
    (el.linkedMapFrameId
      ? (allPageElements.find((e) => e.id === el.linkedMapFrameId && e.type === 'map') as MapFrameElement | undefined)
      : (allPageElements.find((e) => e.type === 'map') as MapFrameElement | undefined)) || null;

  const metrics = computeScaleBarMetrics(el, linkedMap);
  const padX = (w - metrics.totalWidthMm) / 2;
  const barX = x + Math.max(3, padX);
  const barY = y + h * 0.42;
  const barH = 2.4;
  const fontMm = Math.max(1.8, (el.fontSizePt || 7.5) * 0.3527);
  const col = el.color || '#0F172A';

  const parts: string[] = [];
  if (el.backgroundColor && el.backgroundColor !== 'transparent') {
    parts.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(el.backgroundColor)}" stroke="${escapeXml(el.borderColor || 'transparent')}" stroke-width="${el.borderWidthMm ?? 0}" rx="0.6"/>`
    );
  }

  if (el.showRatioLabel) {
    parts.push(
      `<text x="${(x + w / 2).toFixed(2)}" y="${(y + 2.8).toFixed(2)}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="${fontMm.toFixed(2)}" font-weight="700" fill="${escapeXml(col)}">Miisaanka 1:${metrics.scaleDenominator.toLocaleString()}</text>`
    );
  }

  if (el.barStyle === 'line_ticks') {
    parts.push(
      `<line x1="${barX.toFixed(2)}" y1="${(barY + barH).toFixed(2)}" x2="${(barX + metrics.totalWidthMm).toFixed(2)}" y2="${(barY + barH).toFixed(2)}" stroke="${escapeXml(col)}" stroke-width="0.45"/>`
    );
    for (let i = 0; i <= metrics.segmentCount; i++) {
      const tx = barX + i * metrics.segmentWidthMm;
      parts.push(
        `<line x1="${tx.toFixed(2)}" y1="${barY.toFixed(2)}" x2="${tx.toFixed(2)}" y2="${(barY + barH).toFixed(2)}" stroke="${escapeXml(col)}" stroke-width="0.4"/>`
      );
    }
  } else if (el.barStyle === 'double') {
    for (let i = 0; i < metrics.segmentCount; i++) {
      const sx = barX + i * metrics.segmentWidthMm;
      const topDark = i % 2 === 0;
      parts.push(
        `<rect x="${sx.toFixed(2)}" y="${barY.toFixed(2)}" width="${metrics.segmentWidthMm.toFixed(2)}" height="${(barH / 2).toFixed(2)}" fill="${topDark ? escapeXml(col) : '#FFFFFF'}" stroke="${escapeXml(col)}" stroke-width="0.22"/>` +
          `<rect x="${sx.toFixed(2)}" y="${(barY + barH / 2).toFixed(2)}" width="${metrics.segmentWidthMm.toFixed(2)}" height="${(barH / 2).toFixed(2)}" fill="${topDark ? '#FFFFFF' : escapeXml(col)}" stroke="${escapeXml(col)}" stroke-width="0.22"/>`
      );
    }
  } else {
    for (let i = 0; i < metrics.segmentCount; i++) {
      const sx = barX + i * metrics.segmentWidthMm;
      parts.push(
        `<rect x="${sx.toFixed(2)}" y="${barY.toFixed(2)}" width="${metrics.segmentWidthMm.toFixed(2)}" height="${barH.toFixed(2)}" fill="${i % 2 === 0 ? escapeXml(col) : '#FFFFFF'}" stroke="${escapeXml(col)}" stroke-width="0.25"/>`
      );
    }
  }

  for (let i = 0; i <= metrics.segmentCount; i++) {
    const tx = barX + i * metrics.segmentWidthMm;
    parts.push(
      `<text x="${tx.toFixed(2)}" y="${(barY + barH + fontMm + 0.8).toFixed(2)}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="${(fontMm * 0.92).toFixed(2)}" font-weight="600" fill="${escapeXml(col)}">${escapeXml(metrics.labels[i] || '')}</text>`
    );
  }

  return `<g opacity="${el.opacity ?? 1}" transform="rotate(${el.rotationDeg || 0} ${(x + w / 2).toFixed(2)} ${(y + h / 2).toFixed(2)})">${parts.join('')}</g>`;
}

function renderStatsSvg(
  el: StatsElement,
  allPageElements: LayoutElement[],
  context: PrintLayoutRenderContext
): string {
  const x = el.xMm;
  const y = el.yMm;
  const w = Math.max(25, el.widthMm);
  const h = Math.max(18, el.heightMm);

  const linkedMap =
    (el.linkedMapFrameId
      ? (allPageElements.find((e) => e.id === el.linkedMapFrameId && e.type === 'map') as MapFrameElement | undefined)
      : (allPageElements.find((e) => e.type === 'map') as MapFrameElement | undefined)) || null;

  const proj = resolveProjectGisData(linkedMap?.projectId || context.activeCaseId, context);
  const metrics = computeUnifiedFarmMetrics(proj.state, proj.result, Boolean(proj.result));
  const params = proj.result?.params || proj.state.params;
  const classifiedStats = proj.result
    ? classifyPrintLayoutPlotsAndHalves(proj.result, proj.state)
    : null;
  const otherHalfCount = classifiedStats?.otherHalfPlots.length ?? 0;

  const labelsMap: Record<GisStatKey, { label: string; val: string }> = {
    total_blocks: { label: 'Tirada Blocks', val: String(metrics.blocksCount) },
    total_plots: { label: 'Plots Buuxa', val: String(metrics.fullPlotsCount) },
    half_plots: {
      label: 'Half Buuxa (Gudaha)',
      val: otherHalfCount > 0 ? `${metrics.halfPlotsCount} (+${otherHalfCount} kale)` : String(metrics.halfPlotsCount),
    },
    boundary_area: {
      label: 'Bedka Xuduudka',
      val: `${metrics.boundaryAreaSqM.toLocaleString()} m² (${metrics.boundaryAreaHa} ha)`,
    },
    plots_area: { label: 'Bedka Plots-ka', val: `${metrics.allPlotsAreaSqM.toLocaleString()} m²` },
    divisible_area: {
      label: 'Bedka La Qaybin Karo',
      val: `${metrics.divisiblePlotsAreaSqM.toLocaleString()} m²`,
    },
    excluded_plots: { label: 'Plots Gaarka ah', val: String(metrics.excludedPlotsCount) },
    plot_dimensions: { label: 'Cabbirka Plot', val: `${params.pw} × ${params.pd} m` },
    road_width: { label: 'Waddooyinka', val: `${params.rU} m / ${params.rV} m` },
    special_roads: {
      label: 'Waddooyin Gaar ah',
      val: String(proj.state.specialRoads?.length || params.specialRoads?.length || 0),
    },
  };

  const fontMm = Math.max(2.0, (el.fontSizePt || 8) * 0.3527);
  const pad = 2.8;
  const parts: string[] = [];
  parts.push(
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(el.backgroundColor || '#FFFFFF')}" stroke="${escapeXml(el.borderColor || '#0F172A')}" stroke-width="${el.borderWidthMm ?? 0.35}" rx="0.8"/>`
  );
  const statTitleFont: SvgFontSpec = {
    fontSizeMm: fontMm * 1.15,
    fontFamily: el.fontFamily,
    fontWeight: '800',
  };
  const safeStatsTitle = truncateTextToWidthMm(el.title || 'Xogta GIS', w - pad * 2, statTitleFont);
  parts.push(
    `<text x="${(x + pad).toFixed(2)}" y="${(y + pad + fontMm).toFixed(2)}" font-family="${escapeXml(el.fontFamily)}, sans-serif" font-size="${(fontMm * 1.15).toFixed(2)}" font-weight="800" fill="${escapeXml(el.textColor)}">${escapeXml(safeStatsTitle)}</text>`
  );
  parts.push(
    `<line x1="${(x + pad).toFixed(2)}" y1="${(y + pad + fontMm * 1.45).toFixed(2)}" x2="${(x + w - pad).toFixed(2)}" y2="${(y + pad + fontMm * 1.45).toFixed(2)}" stroke="#CBD5E1" stroke-width="0.2"/>`
  );

  const rowStartY = y + pad + fontMm * 2.5;
  const defaultRowStep = Math.max(3.6, fontMm * 1.55);
  const availRowsH = Math.max(8, h - (rowStartY - y) - 1.2);
  const adaptiveStep =
    el.selectedStatKeys.length > 1
      ? Math.min(defaultRowStep, Math.max(3.1, availRowsH / el.selectedStatKeys.length))
      : defaultRowStep;
  const effectiveFontMm = Math.min(fontMm, adaptiveStep * 0.65);
  const statLabelFont: SvgFontSpec = { fontSizeMm: effectiveFontMm, fontFamily: el.fontFamily, fontWeight: '400' };
  const statValFont: SvgFontSpec = { fontSizeMm: effectiveFontMm, fontFamily: 'JetBrains Mono, monospace', fontWeight: '700' };

  el.selectedStatKeys.forEach((key, idx) => {
    const ry = rowStartY + idx * adaptiveStep;
    if (ry + 1.0 > y + h) return;
    const item = labelsMap[key];
    if (!item) return;
    const valW = measureTextWidthMm(item.val, statValFont);
    const labelMaxW = Math.max(8, w - pad * 2 - valW - 2.4);
    const safeLabel = truncateTextToWidthMm(item.label, labelMaxW, statLabelFont);
    parts.push(
      `<text x="${(x + pad).toFixed(2)}" y="${ry.toFixed(2)}" font-family="${escapeXml(el.fontFamily)}, sans-serif" font-size="${effectiveFontMm.toFixed(2)}" fill="#475569">${escapeXml(safeLabel)}</text>` +
        `<text x="${(x + w - pad).toFixed(2)}" y="${ry.toFixed(2)}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="${effectiveFontMm.toFixed(2)}" font-weight="700" fill="${escapeXml(el.textColor)}">${escapeXml(item.val)}</text>`
    );
  });

  return `<g opacity="${el.opacity ?? 1}" transform="rotate(${el.rotationDeg || 0} ${(x + w / 2).toFixed(2)} ${(y + h / 2).toFixed(2)})">${parts.join('')}</g>`;
}

function renderTextOrMetadataSvg(
  el: TextElement | MetadataElement,
  allPageElements: LayoutElement[],
  context: PrintLayoutRenderContext
): string {
  const x = el.xMm;
  const y = el.yMm;
  const w = Math.max(10, el.widthMm);
  const h = Math.max(5, el.heightMm);
  const fontMm = Math.max(2.0, (el.fontSizePt || 10) * 0.3527);
  const fontWeight = el.type === 'text' ? (el.fontWeight === 'extrabold' ? '800' : el.fontWeight) : '700';
  const fontStyle = el.type === 'text' ? el.fontStyle : 'normal';

  let content = el.text || '';
  if (el.type === 'metadata' && el.autoValue) {
    if (el.metaKind === 'date') {
      content = new Date().toISOString().slice(0, 10);
    } else if (el.metaKind === 'location') {
      const mapEl = allPageElements.find((e) => e.type === 'map') as MapFrameElement | undefined;
      const proj = resolveProjectGisData(mapEl?.projectId || context.activeCaseId, context);
      if (proj.result && proj.result.bring.length > 0) {
        const ll = proj.result.inv(proj.result.bring[0]);
        content = `${ll[1].toFixed(4)}°N, ${ll[0].toFixed(4)}°E (UTM ${proj.result.zone}${proj.result.south ? 'S' : 'N'})`;
      }
    }
  }

  const parts: string[] = [];
  if (el.backgroundColor && el.backgroundColor !== 'transparent') {
    parts.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(el.backgroundColor)}" stroke="${escapeXml(el.borderColor || 'transparent')}" stroke-width="${el.borderWidthMm ?? 0}" rx="0.6"/>`
    );
  }

  const padX = 1.5;
  const textFont: SvgFontSpec = {
    fontSizeMm: fontMm,
    fontFamily: el.fontFamily,
    fontWeight,
    fontStyle,
  };
  const wrapped = wrapTextLinesWithMetrics(content, Math.max(5, w - padX * 2), textFont);
  const anchor = el.textAlign === 'center' ? 'middle' : el.textAlign === 'right' ? 'end' : 'start';
  const tx =
    el.textAlign === 'center' ? x + w / 2 : el.textAlign === 'right' ? x + w - padX : x + padX;
  const lineH = fontMm * 1.32;

  wrapped.forEach((line, idx) => {
    const ty = y + fontMm * 1.05 + idx * lineH;
    if (ty > y + h + 1) return;
    parts.push(
      `<text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" text-anchor="${anchor}" font-family="${escapeXml(el.fontFamily)}, sans-serif" font-size="${fontMm.toFixed(2)}" font-weight="${fontWeight}" font-style="${fontStyle}" fill="${escapeXml(el.textColor || '#0F172A')}">${escapeXml(line)}</text>`
    );
  });

  return `<g opacity="${el.opacity ?? 1}" transform="rotate(${el.rotationDeg || 0} ${(x + w / 2).toFixed(2)} ${(y + h / 2).toFixed(2)})">${parts.join('')}</g>`;
}

function renderShapeSvg(el: ShapeElement): string {
  const x = el.xMm;
  const y = el.yMm;
  const w = Math.max(2, el.widthMm);
  const h = Math.max(2, el.heightMm);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const sw = el.strokeWidthMm ?? 0.5;
  let body = '';

  if (el.shapeKind === 'circle') {
    body = `<ellipse cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" rx="${(w / 2).toFixed(2)}" ry="${(h / 2).toFixed(2)}" fill="${escapeXml(el.fillColor)}" stroke="${escapeXml(el.strokeColor)}" stroke-width="${sw}"/>`;
  } else if (el.shapeKind === 'line') {
    body = `<line x1="${x.toFixed(2)}" y1="${cy.toFixed(2)}" x2="${(x + w).toFixed(2)}" y2="${cy.toFixed(2)}" stroke="${escapeXml(el.strokeColor)}" stroke-width="${Math.max(0.3, sw)}" stroke-linecap="round"/>`;
  } else {
    body = `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${el.cornerRadiusMm || 0}" fill="${escapeXml(el.fillColor)}" stroke="${escapeXml(el.strokeColor)}" stroke-width="${sw}"/>`;
  }

  return `<g opacity="${el.opacity ?? 1}" transform="rotate(${el.rotationDeg || 0} ${cx.toFixed(2)} ${cy.toFixed(2)})">${body}</g>`;
}

function renderTableSvg(el: TableElement): string {
  const x = el.xMm;
  const y = el.yMm;
  const w = Math.max(20, el.widthMm);
  const h = Math.max(12, el.heightMm);
  const fontMm = Math.max(1.8, (el.fontSizePt || 7.5) * 0.3527);
  const cols = Math.max(1, el.headers.length);
  const colW = w / cols;

  const parts: string[] = [];
  parts.push(
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(el.backgroundColor || '#FFFFFF')}" stroke="${escapeXml(el.gridColor || '#CBD5E1')}" stroke-width="${el.borderWidthMm ?? 0.3}"/>`
  );

  let curY = y;
  const cellMaxW = Math.max(5, colW - 3.6);
  const headFont: SvgFontSpec = {
    fontSizeMm: fontMm,
    fontFamily: 'Plus Jakarta Sans, sans-serif',
    fontWeight: '700',
  };
  const cellFont: SvgFontSpec = {
    fontSizeMm: fontMm * 0.94,
    fontFamily: 'JetBrains Mono, Plus Jakarta Sans, sans-serif',
    fontWeight: '400',
  };

  if (el.title) {
    const titleH = fontMm * 2.1;
    const safeTableTitle = truncateTextToWidthMm(el.title, Math.max(8, w - 4), {
      fontSizeMm: fontMm * 1.1,
      fontFamily: 'Plus Jakarta Sans, sans-serif',
      fontWeight: '800',
    });
    parts.push(
      `<text x="${(x + 2).toFixed(2)}" y="${(curY + titleH * 0.68).toFixed(2)}" font-family="Plus Jakarta Sans, sans-serif" font-size="${(fontMm * 1.1).toFixed(2)}" font-weight="800" fill="${escapeXml(el.cellTextColor)}">${escapeXml(safeTableTitle)}</text>`
    );
    curY += titleH;
  }

  const headH = Math.max(4.5, fontMm * 2.1);
  parts.push(
    `<rect x="${x}" y="${curY.toFixed(2)}" width="${w}" height="${headH.toFixed(2)}" fill="${escapeXml(el.headerBgColor)}"/>`
  );
  el.headers.forEach((hd, cIdx) => {
    const hx = x + cIdx * colW + 1.8;
    const safeHd = truncateTextToWidthMm(hd, cellMaxW, headFont);
    parts.push(
      `<text x="${hx.toFixed(2)}" y="${(curY + headH * 0.62).toFixed(2)}" font-family="Plus Jakarta Sans, sans-serif" font-size="${fontMm.toFixed(2)}" font-weight="700" fill="${escapeXml(el.headerTextColor)}">${escapeXml(safeHd)}</text>`
    );
  });
  curY += headH;

  const remH = Math.max(4, y + h - curY);
  const rowH = Math.max(4.2, Math.min(7, remH / Math.max(1, el.rows.length)));
  el.rows.forEach((row, rIdx) => {
    const ry = curY + rIdx * rowH;
    if (ry + rowH * 0.5 > y + h) return;
    if (rIdx % 2 === 1) {
      parts.push(
        `<rect x="${x}" y="${ry.toFixed(2)}" width="${w}" height="${rowH.toFixed(2)}" fill="#F8FAFC"/>`
      );
    }
    parts.push(
      `<line x1="${x}" y1="${(ry + rowH).toFixed(2)}" x2="${x + w}" y2="${(ry + rowH).toFixed(2)}" stroke="${escapeXml(el.gridColor)}" stroke-width="0.2"/>`
    );
    row.slice(0, cols).forEach((cell, cIdx) => {
      const cx = x + cIdx * colW + 1.8;
      const safeCell = truncateTextToWidthMm(cell, cellMaxW, cellFont);
      parts.push(
        `<text x="${cx.toFixed(2)}" y="${(ry + rowH * 0.64).toFixed(2)}" font-family="JetBrains Mono, Plus Jakarta Sans, sans-serif" font-size="${(fontMm * 0.94).toFixed(2)}" fill="${escapeXml(el.cellTextColor)}">${escapeXml(safeCell)}</text>`
      );
    });
  });

  // Vertical column dividers
  for (let c = 1; c < cols; c++) {
    const vx = x + c * colW;
    parts.push(
      `<line x1="${vx.toFixed(2)}" y1="${(y + (el.title ? fontMm * 2.1 : 0)).toFixed(2)}" x2="${vx.toFixed(2)}" y2="${(y + h).toFixed(2)}" stroke="${escapeXml(el.gridColor)}" stroke-width="0.2"/>`
    );
  }

  return `<g opacity="${el.opacity ?? 1}" transform="rotate(${el.rotationDeg || 0} ${(x + w / 2).toFixed(2)} ${(y + h / 2).toFixed(2)})">${parts.join('')}</g>`;
}

function renderImageSvg(el: ImageElement): string {
  const x = el.xMm;
  const y = el.yMm;
  const w = Math.max(5, el.widthMm);
  const h = Math.max(5, el.heightMm);
  const ar = el.objectFit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet';
  return `<g opacity="${el.opacity ?? 1}" transform="rotate(${el.rotationDeg || 0} ${(x + w / 2).toFixed(2)} ${(y + h / 2).toFixed(2)})">
    ${el.backgroundColor && el.backgroundColor !== 'transparent' ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(el.backgroundColor)}"/>` : ''}
    <image href="${escapeXml(el.srcDataUrl)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${ar}"/>
    ${el.borderWidthMm ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${escapeXml(el.borderColor || '#0F172A')}" stroke-width="${el.borderWidthMm}"/>` : ''}
  </g>`;
}

/**
 * Pure deterministic WYSIWYG SVG generator shared between live canvas & all exports (PDF/PNG/JPG/SVG).
 * Always passes `includeEditorGuides: false` during export so ZERO app chrome/guides leak into print.
 */
export function buildPageSvgString(
  doc: PrintLayoutDocument,
  pageId: string,
  context: PrintLayoutRenderContext,
  options: PageRenderOptions = {}
): string {
  const { widthMm, heightMm } = getPageDimensionsMm(doc.pageConfig);
  const bgColor = doc.pageConfig.backgroundColor || '#FFFFFF';

  const parts: string[] = [];
  parts.push(
    `<rect x="0" y="0" width="${widthMm}" height="${heightMm}" fill="${escapeXml(bgColor)}"/>`
  );

  // Editor-only margins & snap grid (never included in exported PDF/PNG/JPG/SVG!)
  if (options.includeEditorGuides) {
    if (doc.pageConfig.showGrid) {
      const sp = Math.max(2, doc.pageConfig.gridSpacingMm || 10);
      const gid = `page_grid_${pageId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      parts.push(
        `<defs><pattern id="${gid}" width="${sp}" height="${sp}" patternUnits="userSpaceOnUse"><path d="M ${sp} 0 L 0 0 0 ${sp}" fill="none" stroke="#CBD5E1" stroke-width="0.22"/></pattern></defs>` +
          `<rect x="0" y="0" width="${widthMm}" height="${heightMm}" fill="url(#${gid})"/>`
      );
    }
    const m = doc.pageConfig.marginsMm;
    const mw = Math.max(0, widthMm - m.left - m.right);
    const mh = Math.max(0, heightMm - m.top - m.bottom);
    if (mw > 0 && mh > 0) {
      parts.push(
        `<rect x="${m.left}" y="${m.top}" width="${mw}" height="${mh}" fill="none" stroke="#38BDF8" stroke-opacity="0.5" stroke-width="0.25" stroke-dasharray="1.5 1.2"/>`
      );
    }
  }

  const pageElements = doc.elements
    .filter((el) => el.pageId === pageId && el.visible)
    .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));

  for (const el of pageElements) {
    if (el.type === 'map') {
      parts.push(renderMapFrameSvg(el, context, options));
    } else if (el.type === 'legend') {
      parts.push(renderLegendSvg(el, pageElements, context));
    } else if (el.type === 'north_arrow') {
      parts.push(renderNorthArrowSvg(el, pageElements));
    } else if (el.type === 'scale_bar') {
      parts.push(renderScaleBarSvg(el, pageElements));
    } else if (el.type === 'stats') {
      parts.push(renderStatsSvg(el, pageElements, context));
    } else if (el.type === 'text' || el.type === 'metadata') {
      parts.push(renderTextOrMetadataSvg(el, pageElements, context));
    } else if (el.type === 'shape') {
      parts.push(renderShapeSvg(el));
    } else if (el.type === 'table') {
      parts.push(renderTableSvg(el));
    } else if (el.type === 'image') {
      parts.push(renderImageSvg(el));
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm}mm" viewBox="0 0 ${widthMm} ${heightMm}">${parts.join('')}</svg>`;
}

/* ============================================================================
 * SVG / PNG / JPG / Multi-page Binary PDF Exporters
 * ============================================================================ */

function sanitizeExportFilename(name: string, ext: string): string {
  const base = (name || 'Beerta_Print_Layout')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `${base || 'Beerta_Print_Layout'}.${ext}`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function svgStringToRasterDataUrl(
  svgString: string,
  widthMm: number,
  heightMm: number,
  mimeType: 'image/png' | 'image/jpeg',
  targetDpi = 300,
  maxCanvasPx = 4200,
  jpegQuality = 0.96
): Promise<{ dataUrl: string; pixelWidth: number; pixelHeight: number }> {
  const renderAtLimit = async (capPx: number) => {
    let pixelWidth = Math.round((widthMm / 25.4) * targetDpi);
    let pixelHeight = Math.round((heightMm / 25.4) * targetDpi);
    const maxDim = Math.max(pixelWidth, pixelHeight);
    if (maxDim > capPx) {
      const ratio = capPx / maxDim;
      pixelWidth = Math.round(pixelWidth * ratio);
      pixelHeight = Math.round(pixelHeight * ratio);
    }
    pixelWidth = Math.max(400, pixelWidth);
    pixelHeight = Math.max(400, pixelHeight);

    const canvas = document.createElement('canvas');
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, pixelWidth, pixelHeight);

    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const svgUrl = URL.createObjectURL(svgBlob);

    try {
      await new Promise<void>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, pixelWidth, pixelHeight);
          resolve();
        };
        img.onerror = () => reject(new Error('Failed to rasterize SVG layout.'));
        img.src = svgUrl;
      });
    } finally {
      URL.revokeObjectURL(svgUrl);
    }

    const quality = mimeType === 'image/jpeg' ? jpegQuality : undefined;
    const dataUrl = canvas.toDataURL(mimeType, quality);
    if (!dataUrl || dataUrl === 'data:,') {
      throw new Error('Canvas output exceeded device memory limit.');
    }
    return { dataUrl, pixelWidth, pixelHeight };
  };

  try {
    return await renderAtLimit(maxCanvasPx);
  } catch (err) {
    // Graceful mobile WebView fallback if 600 DPI exceeds device texture budget
    if (maxCanvasPx > 3600) {
      return await renderAtLimit(3600);
    }
    throw err;
  }
}

export async function exportPrintLayoutSvg(
  doc: PrintLayoutDocument,
  context: PrintLayoutRenderContext,
  pageId?: string
): Promise<string> {
  const tileCache = await preloadBasemapTilesForDocument(doc, context);
  const targetPageId = pageId || doc.pages[0]?.id;
  if (!targetPageId) throw new Error('Layout has no pages.');

  const svgStr = buildPageSvgString(
    doc,
    targetPageId,
    { ...context, tileDataUrlCache: tileCache },
    { includeEditorGuides: false, allowDirectTileUrls: false }
  );
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const filename = sanitizeExportFilename(doc.name, 'svg');
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function exportPrintLayoutRaster(
  doc: PrintLayoutDocument,
  context: PrintLayoutRenderContext,
  format: 'png' | 'jpg',
  pageId?: string
): Promise<string> {
  const tileCache = await preloadBasemapTilesForDocument(doc, context);
  const targetPageId = pageId || doc.pages[0]?.id;
  if (!targetPageId) throw new Error('Layout has no pages.');

  const { widthMm, heightMm } = getPageDimensionsMm(doc.pageConfig);
  const svgStr = buildPageSvgString(
    doc,
    targetPageId,
    { ...context, tileDataUrlCache: tileCache },
    { includeEditorGuides: false, allowDirectTileUrls: false }
  );

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const { dataUrl } = await svgStringToRasterDataUrl(svgStr, widthMm, heightMm, mime, 300, 3800, 0.95);

  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const filename = sanitizeExportFilename(doc.name, format);
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function buildPrintLayoutPdfBytes(
  doc: PrintLayoutDocument,
  context: PrintLayoutRenderContext,
  options: PdfExportQualityOptions = { mode: 'vector', dpi: 300 }
): Promise<Uint8Array> {
  const tileCache =
    typeof window !== 'undefined'
      ? await preloadBasemapTilesForDocument(doc, context)
      : context.tileDataUrlCache || {};
  const { widthMm, heightMm } = getPageDimensionsMm(doc.pageConfig);
  const dpi: 300 | 600 = options.dpi === 600 ? 600 : 300;
  const mode = options.mode === 'raster' ? 'raster' : 'vector';

  if (mode === 'vector') {
    const vectorPages: PdfVectorPageInput[] = [];
    for (const page of doc.pages) {
      const svgStr = buildPageSvgString(
        doc,
        page.id,
        { ...context, tileDataUrlCache: tileCache },
        { includeEditorGuides: false, allowDirectTileUrls: false }
      );
      const vectorData = await svgStringToPdfPageData(svgStr, widthMm, heightMm, { dpi });
      vectorPages.push(vectorData);
    }
    return buildVectorMultiPagePdfBytes(vectorPages);
  }

  const maxCap = dpi === 600 ? 7200 : 4200;
  const pagesToEncode: PdfRasterPageInput[] = [];
  for (const page of doc.pages) {
    const svgStr = buildPageSvgString(
      doc,
      page.id,
      { ...context, tileDataUrlCache: tileCache },
      { includeEditorGuides: false, allowDirectTileUrls: false }
    );
    const { dataUrl, pixelWidth, pixelHeight } = await svgStringToRasterDataUrl(
      svgStr,
      widthMm,
      heightMm,
      'image/jpeg',
      dpi,
      maxCap,
      0.96
    );
    pagesToEncode.push({
      widthMm,
      heightMm,
      pixelWidth,
      pixelHeight,
      jpegBytes: dataUrlToUint8Array(dataUrl),
    });
  }

  return buildMultiPagePdfBytes(pagesToEncode);
}

export async function exportPrintLayoutPdf(
  doc: PrintLayoutDocument,
  context: PrintLayoutRenderContext,
  options: PdfExportQualityOptions = { mode: 'vector', dpi: 300 }
): Promise<string> {
  const pdfBytes = await buildPrintLayoutPdfBytes(doc, context, options);
  const pdfBlob = new Blob([pdfBytes.slice().buffer], { type: 'application/pdf' });
  const filename = sanitizeExportFilename(doc.name, 'pdf');
  triggerBlobDownload(pdfBlob, filename);
  return filename;
}
