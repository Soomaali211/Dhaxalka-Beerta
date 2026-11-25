import proj4 from 'proj4';
import {
  ExtraGeoJsonOverlayLayer,
  LandSubdivisionState,
  NashqadFileRecognitionItem,
  NashqadFileRole,
  NashqadWorkflowSummary,
  ParsedGeoItem,
  Point2D,
  PrebuiltGeoJsonSubdivision,
  SampleBlockAlignmentInfo,
  SampleBlockCandidate,
  SubdivisionComputationResult,
  SubdivisionParams,
} from '../types/landSubdivision';
import { createEmptyLandSubdivisionState } from './caseManagementEngine';
import {
  intersectPolygonWithTriangulatedBoundary,
  signedRingArea,
  triangulateSimplePolygonCCW,
} from './halfPlotGeometryEngine';
import {
  DEFAULT_SUBDIVISION_PARAMS,
  buildAutoBlockZones,
  buildRowBasedBlockTiers,
  buildSampleBlockAlignmentInfo,
  computeBearingDiffMod180,
  computeLandSubdivision,
  createAuditEntry,
  frameFromRing,
  normalizeCompassBearingMod180,
  parseBlockColumnRowFromId,
  pointInPolygon,
  projectOntoBasisUV,
  segmentsIntersect,
  shoelaceArea,
  unitVectorFromCompassBearing,
} from './landSubdivisionEngine';
import { normalizeGeoJsonCrsToWgs84 } from './pdfCartographyEngine';
import {
  convertKmlTextToGeoJsonObject,
  isLikelyKmlString,
} from './kmlAndGeoJsonParser';

const EXTRA_LAYER_PALETTE = [
  '#A855F7',
  '#EC4899',
  '#14B8A6',
  '#6366F1',
  '#84CC16',
  '#F97316',
  '#06B6D4',
  '#EAB308',
];

function cleanPolygonVertices(ring: Point2D[]): Point2D[] {
  const out: Point2D[] = [];
  for (const pt of ring) {
    if (!Array.isArray(pt) || pt.length < 2 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
      continue;
    }
    if (
      out.length === 0 ||
      Math.hypot(out[out.length - 1][0] - pt[0], out[out.length - 1][1] - pt[1]) > 1e-4
    ) {
      out.push([pt[0], pt[1]]);
    }
  }
  if (
    out.length > 1 &&
    Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 1e-4
  ) {
    out.pop();
  }
  return out;
}

function ensureCCW(ring: Point2D[]): Point2D[] {
  if (ring.length < 3) return ring.slice();
  return signedRingArea(ring) < 0 ? ring.slice().reverse() : ring.slice();
}

function convexHull(pts: Point2D[]): Point2D[] {
  if (pts.length <= 3) return pts.slice();
  const sorted = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

export interface ExtractedPolygonFeature {
  ringRaw: Point2D[];
  properties: Record<string, unknown>;
}

export interface ExtractedLineFeature {
  coordsRaw: Point2D[];
  properties: Record<string, unknown>;
}

export interface ExtractedPointFeature {
  coordRaw: Point2D;
  properties: Record<string, unknown>;
}

export interface InspectedNashqadFile {
  id: string;
  fileName: string;
  rawJson: unknown;
  polygons: ExtractedPolygonFeature[];
  lines: ExtractedLineFeature[];
  points: ExtractedPointFeature[];
  featureCount: number;
  rawAvgArea: number;
  rawMaxArea: number;
  detectedRole: NashqadFileRole;
  recognizedBy: 'filename' | 'geometry' | 'manual';
}

export const STANDARD_BLOCK_WIDTH_M = 48;
export const STANDARD_BLOCK_LENGTH_M = 90;
export const STANDARD_ROAD_WIDTH_M = 15;
export const STANDARD_PLOT_WIDTH_M = 18;
export const STANDARD_PLOT_DEPTH_M = 24;

export interface SampleBlockAxisAlignOptions {
  /**
   * - 'both' (default): align both Dherer & Ballac (dimensions + bearings) to sample block
   * - 'length_only': align ONLY Dherer (L & length bearing) to sample block; keep current Ballac
   * - 'width_only': align ONLY Ballac (W & width bearing) to sample block; keep current Dherer locked
   * - 'manual_bearing': apply manual bearing degree (e.g. Ballac bearing while Dherer stays locked to sample block)
   * - 'standard_90x48_15m': keep sample block's exact bearing while locking every block to Ballaca=48m, Dhererka=90m, Waddo=15m
   */
  mode?: 'both' | 'length_only' | 'width_only' | 'manual_bearing' | 'standard_90x48_15m';
  swapAxes?: boolean;
  exactDimensions?: boolean;
  manualLengthM?: number;
  manualWidthM?: number;
  manualLengthBearingDeg?: number;
  manualWidthBearingDeg?: number;
}

export interface SameeNashqadInput {
  boundaryFileName: string;
  boundaryFileText: string;
  sampleBlockMode: 'file' | 'dimensions';
  sampleBlockFileName?: string;
  sampleBlockFileText?: string;
  blockWidthM?: number;
  blockLengthM?: number;
  /** Compass bearing degree (0°–360° clockwise from North) defining the direction of Block Width (W) */
  widthBearingDeg?: number;
  /** Optional independent compass bearing degree (0°–360° clockwise from North) defining Block Length (L) */
  lengthBearingDeg?: number;
  plotWidthM?: number;
  plotDepthM?: number;
  roadWidthM?: number;
  /** Force all generated blocks to match the uploaded sample block's exact bearing, dherer (L), and ballac (W) */
  matchExactSampleBlock?: boolean;
  /** Force Dherer (L + length bearing) to match sample block while allowing custom/manual Ballac */
  matchSampleLength?: boolean;
  /** Force Ballac (W + width bearing) to match sample block while allowing custom/manual Dherer */
  matchSampleWidth?: boolean;
  /** Rotate/swap Dherer <-> Ballac axes by 90° around the sample block center */
  swapSampleAxes?: boolean;
  previousState?: LandSubdivisionState;
}

export type SameeNashqadResult =
  | {
      ok: true;
      nextState: LandSubdivisionState;
      summary: NashqadWorkflowSummary;
    }
  | {
      ok: false;
      errorSomali: string;
    };

export type InspectNashqadFilesResult =
  | {
      ok: true;
      files: InspectedNashqadFile[];
      needsManualSelection: boolean;
    }
  | {
      ok: false;
      errorSomali: string;
    };

export type BuildNashqadBeerResult =
  | {
      ok: true;
      nextState: LandSubdivisionState;
      summary: NashqadWorkflowSummary;
    }
  | {
      ok: false;
      errorSomali: string;
    };

function stripClosingDuplicate(ring: Point2D[]): Point2D[] {
  if (ring.length > 3) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-8) {
      return ring.slice(0, -1);
    }
  }
  return ring;
}

function parseCoordPair(pt: unknown): Point2D | null {
  if (!Array.isArray(pt) || pt.length < 2) return null;
  const x = Number(pt[0]);
  const y = Number(pt[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [x, y];
}

/**
 * Formats a compass bearing degree (0°–360°) into a readable Somali compass label.
 */
export function formatCompassDirectionSomali(deg: number): string {
  if (!Number.isFinite(deg)) return 'Waqooyi';
  const norm = ((deg % 360) + 360) % 360;
  const dirs = [
    'Waqooyi (N)',
    'Waqooyi-Bari (NE)',
    'Bari (E)',
    'Koonfur-Bari (SE)',
    'Koonfur (S)',
    'Koonfur-Galbeed (SW)',
    'Galbeed (W)',
    'Waqooyi-Galbeed (NW)',
  ];
  const idx = Math.round(norm / 45) % 8;
  return dirs[idx];
}

/**
 * Safely parses JSON text and extracts all Polygon / MultiPolygon outer rings.
 * Returns concise Somali error messages if JSON is invalid or geometry is unsupported.
 */
export function parseGeoJsonPolygonsStrict(
  fileText: string,
  fileName: string
):
  | { ok: true; rawJson: unknown; polygons: ExtractedPolygonFeature[] }
  | { ok: false; errorSomali: string } {
  if (!fileText || !fileText.trim()) {
    return {
      ok: false,
      errorSomali: `Faylka "${fileName}" waa madhan yahay.`,
    };
  }

  let parsed: unknown;
  if (isLikelyKmlString(fileText)) {
    const kmlRes = convertKmlTextToGeoJsonObject(fileText, fileName);
    if (kmlRes.ok === false) {
      return kmlRes;
    }
    parsed = kmlRes.geoJson;
  } else {
    try {
      parsed = JSON.parse(fileText);
    } catch {
      return {
        ok: false,
        errorSomali: `Faylka "${fileName}" ma aha GeoJSON ama KML sax ah. Fadlan hubi qaabka faylka.`,
      };
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      errorSomali: `Faylka "${fileName}" malaha qaab GeoJSON la aqoonsan karo.`,
    };
  }

  const polygons: ExtractedPolygonFeature[] = [];
  let sawUnsupportedGeometry = false;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const collectGeometry = (geom: any, props: Record<string, unknown>) => {
    if (!geom || typeof geom !== 'object') return;
    const gType = String(geom.type || '');

    if (gType === 'Polygon' && Array.isArray(geom.coordinates)) {
      const outer = Array.isArray(geom.coordinates[0]) ? geom.coordinates[0] : [];
      const pts = stripClosingDuplicate(
        outer.map(parseCoordPair).filter((p: Point2D | null): p is Point2D => p !== null)
      );
      if (pts.length >= 3) {
        polygons.push({ ringRaw: pts, properties: { ...props } });
      }
      return;
    }

    if (gType === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      for (const polyCoords of geom.coordinates) {
        const outer = Array.isArray(polyCoords?.[0]) ? polyCoords[0] : [];
        const pts = stripClosingDuplicate(
          outer.map(parseCoordPair).filter((p: Point2D | null): p is Point2D => p !== null)
        );
        if (pts.length >= 3) {
          polygons.push({ ringRaw: pts, properties: { ...props } });
        }
      }
      return;
    }

    if (gType === 'GeometryCollection' && Array.isArray(geom.geometries)) {
      for (const sub of geom.geometries) {
        collectGeometry(sub, props);
      }
      return;
    }

    // Closed LineString perimeter support for farm boundary files exported from CAD/QGIS
    if (gType === 'LineString' && Array.isArray(geom.coordinates)) {
      const rawPts = geom.coordinates
        .map(parseCoordPair)
        .filter((p: Point2D | null): p is Point2D => p !== null);
      if (rawPts.length >= 4) {
        const first = rawPts[0];
        const last = rawPts[rawPts.length - 1];
        if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-3) {
          const pts = stripClosingDuplicate(rawPts);
          if (pts.length >= 3) {
            polygons.push({ ringRaw: pts, properties: { ...props } });
            return;
          }
        }
      }
    }

    if (gType) {
      sawUnsupportedGeometry = true;
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const root = parsed as any;
  if (root.type === 'FeatureCollection' && Array.isArray(root.features)) {
    for (const feat of root.features) {
      if (!feat || typeof feat !== 'object') continue;
      const props =
        feat.properties && typeof feat.properties === 'object'
          ? (feat.properties as Record<string, unknown>)
          : {};
      collectGeometry(feat.geometry, props);
    }
  } else if (root.type === 'Feature') {
    const props =
      root.properties && typeof root.properties === 'object'
        ? (root.properties as Record<string, unknown>)
        : {};
    collectGeometry(root.geometry, props);
  } else if (typeof root.type === 'string') {
    collectGeometry(root, {});
  }

  if (polygons.length === 0) {
    return {
      ok: false,
      errorSomali: sawUnsupportedGeometry
        ? `Faylka "${fileName}" wuxuu leeyahay geometry aan la taageerin. Fadlan isticmaal Polygon GeoJSON.`
        : `Faylka "${fileName}" lagama helin wax Polygon sax ah.`,
    };
  }

  return { ok: true, rawJson: parsed, polygons };
}

/**
 * Flexible multi-geometry GeoJSON parser for "Soo geli nashqad beer" (supports 20+ simultaneous files
 * containing Polygons, MultiPolygons, LineStrings, MultiLineStrings, Points, and MultiPoints).
 */
export function parseGeoJsonMultiGeometry(
  fileText: string,
  fileName: string
):
  | {
      ok: true;
      rawJson: unknown;
      polygons: ExtractedPolygonFeature[];
      lines: ExtractedLineFeature[];
      points: ExtractedPointFeature[];
    }
  | { ok: false; errorSomali: string } {
  if (!fileText || !fileText.trim()) {
    return {
      ok: false,
      errorSomali: `Faylka "${fileName}" waa madhan yahay.`,
    };
  }

  let parsed: unknown;
  if (isLikelyKmlString(fileText)) {
    const kmlRes = convertKmlTextToGeoJsonObject(fileText, fileName);
    if (kmlRes.ok === false) {
      return kmlRes;
    }
    parsed = kmlRes.geoJson;
  } else {
    try {
      parsed = JSON.parse(fileText);
    } catch {
      return {
        ok: false,
        errorSomali: `Faylka "${fileName}" ma aha GeoJSON ama KML sax ah. Fadlan hubi qaabka faylka.`,
      };
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      errorSomali: `Faylka "${fileName}" malaha qaab GeoJSON la aqoonsan karo.`,
    };
  }

  const polygons: ExtractedPolygonFeature[] = [];
  const lines: ExtractedLineFeature[] = [];
  const points: ExtractedPointFeature[] = [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const collectGeometry = (geom: any, props: Record<string, unknown>) => {
    if (!geom || typeof geom !== 'object') return;
    const gType = String(geom.type || '');

    if (gType === 'Polygon' && Array.isArray(geom.coordinates)) {
      const outer = Array.isArray(geom.coordinates[0]) ? geom.coordinates[0] : [];
      const pts = stripClosingDuplicate(
        outer.map(parseCoordPair).filter((p: Point2D | null): p is Point2D => p !== null)
      );
      if (pts.length >= 3) {
        polygons.push({ ringRaw: pts, properties: { ...props } });
      }
      return;
    }

    if (gType === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      for (const polyCoords of geom.coordinates) {
        const outer = Array.isArray(polyCoords?.[0]) ? polyCoords[0] : [];
        const pts = stripClosingDuplicate(
          outer.map(parseCoordPair).filter((p: Point2D | null): p is Point2D => p !== null)
        );
        if (pts.length >= 3) {
          polygons.push({ ringRaw: pts, properties: { ...props } });
        }
      }
      return;
    }

    if (gType === 'LineString' && Array.isArray(geom.coordinates)) {
      const pts = geom.coordinates
        .map(parseCoordPair)
        .filter((p: Point2D | null): p is Point2D => p !== null);
      if (pts.length >= 2) {
        lines.push({ coordsRaw: pts, properties: { ...props } });
      }
      return;
    }

    if (gType === 'MultiLineString' && Array.isArray(geom.coordinates)) {
      for (const lineCoords of geom.coordinates) {
        if (!Array.isArray(lineCoords)) continue;
        const pts = lineCoords
          .map(parseCoordPair)
          .filter((p: Point2D | null): p is Point2D => p !== null);
        if (pts.length >= 2) {
          lines.push({ coordsRaw: pts, properties: { ...props } });
        }
      }
      return;
    }

    if (gType === 'Point' && Array.isArray(geom.coordinates)) {
      const pt = parseCoordPair(geom.coordinates);
      if (pt) {
        points.push({ coordRaw: pt, properties: { ...props } });
      }
      return;
    }

    if (gType === 'MultiPoint' && Array.isArray(geom.coordinates)) {
      for (const c of geom.coordinates) {
        const pt = parseCoordPair(c);
        if (pt) {
          points.push({ coordRaw: pt, properties: { ...props } });
        }
      }
      return;
    }

    if (gType === 'GeometryCollection' && Array.isArray(geom.geometries)) {
      for (const sub of geom.geometries) {
        collectGeometry(sub, props);
      }
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const root = parsed as any;
  if (root.type === 'FeatureCollection' && Array.isArray(root.features)) {
    for (const feat of root.features) {
      if (!feat || typeof feat !== 'object') continue;
      const props =
        feat.properties && typeof feat.properties === 'object'
          ? (feat.properties as Record<string, unknown>)
          : {};
      collectGeometry(feat.geometry, props);
    }
  } else if (root.type === 'Feature') {
    const props =
      root.properties && typeof root.properties === 'object'
        ? (root.properties as Record<string, unknown>)
        : {};
    collectGeometry(root.geometry, props);
  } else if (typeof root.type === 'string') {
    collectGeometry(root, {});
  }

  return { ok: true, rawJson: parsed, polygons, lines, points };
}

/**
 * Unifies coordinate systems across one or multiple GeoJSON files (including 20+ simultaneous files)
 * using their combined bounding box so all Polygons, Lines, and Points share an identical WGS84 reference frame.
 */
function unifyMultiGeoJsonCollectionsToWgs84(
  fileEntries: {
    rawJson: unknown;
    polygons: ExtractedPolygonFeature[];
    lines: ExtractedLineFeature[];
    points: ExtractedPointFeature[];
  }[]
): {
  polygons: ExtractedPolygonFeature[];
  lines: ExtractedLineFeature[];
  points: ExtractedPointFeature[];
}[] {
  if (fileEntries.length === 0) return [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasExplicitCrs = false;
  let explicitCrsTag = '';

  const visitPt = ([x, y]: Point2D) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const entry of fileEntries) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = entry.rawJson as any;
    const crsName = String(r?.crs?.properties?.name || '').trim();
    if (crsName) {
      hasExplicitCrs = true;
      if (!explicitCrsTag) explicitCrsTag = crsName;
    }
    for (const poly of entry.polygons) poly.ringRaw.forEach(visitPt);
    for (const ln of entry.lines) ln.coordsRaw.forEach(visitPt);
    for (const pt of entry.points) visitPt(pt.coordRaw);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return fileEntries.map((e) => ({
      polygons: e.polygons,
      lines: e.lines,
      points: e.points,
    }));
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const maxAbsX = Math.max(Math.abs(minX), Math.abs(maxX));
  const maxAbsY = Math.max(Math.abs(minY), Math.abs(maxY));

  const looksLikeStandardUtm =
    minX >= 100000 && maxX <= 900000 && minY >= -10000000 && maxY <= 10000000 && maxY > 1000;

  const looksLikeWgs84Degrees =
    !hasExplicitCrs && maxAbsX <= 180 && maxAbsY <= 90 && spanX <= 2.5 && spanY <= 2.5;

  // Detect mixed CRS across files (e.g., Xuduudka in WGS84 degrees + Block Tusaale in UTM meters, or vice versa)
  const perEntryKinds = fileEntries.map((entry) => {
    let eMinX = Infinity,
      eMinY = Infinity,
      eMaxX = -Infinity,
      eMaxY = -Infinity;
    const visitE = ([x, y]: Point2D) => {
      if (x < eMinX) eMinX = x;
      if (y < eMinY) eMinY = y;
      if (x > eMaxX) eMaxX = x;
      if (y > eMaxY) eMaxY = y;
    };
    entry.polygons.forEach((p) => p.ringRaw.forEach(visitE));
    entry.lines.forEach((l) => l.coordsRaw.forEach(visitE));
    entry.points.forEach((pt) => visitE(pt.coordRaw));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cTag = String((entry.rawJson as any)?.crs?.properties?.name || '').trim();
    const hasProjTag = Boolean(cTag) && !/4326|crs84/i.test(cTag);
    const eMaxAbsX = Math.max(Math.abs(eMinX), Math.abs(eMaxX));
    const eMaxAbsY = Math.max(Math.abs(eMinY), Math.abs(eMaxY));
    const eSpanX = eMaxX - eMinX;
    const eSpanY = eMaxY - eMinY;
    const isEntryWgs =
      Number.isFinite(eMinX) &&
      !hasProjTag &&
      eMaxAbsX <= 180 &&
      eMaxAbsY <= 90 &&
      eSpanX <= 2.5 &&
      eSpanY <= 2.5;
    const isEntryUtm =
      Number.isFinite(eMinX) &&
      (hasProjTag ||
        (eMinX >= 100000 && eMaxX <= 900000 && eMinY >= -10000000 && eMaxY <= 10000000 && eMaxY > 1000));
    return { isEntryWgs, isEntryUtm, eMinX, eMaxX, eMinY, eMaxY, cTag };
  });

  const hasAnyWgsEntry = perEntryKinds.some((k) => k.isEntryWgs);
  const hasAnyUtmEntry = perEntryKinds.some((k) => k.isEntryUtm);

  if (looksLikeWgs84Degrees) {
    // Check if coordinates are swapped [lat, lon] (unlikely in Somalia/Somaliland since lon ~41..51 > lat ~-1..12,
    // unless x < y and x <= 15 && y >= 40)
    const looksSwappedLatLon = minX >= -2 && maxX <= 15 && minY >= 39 && maxY <= 52;
    const fixPt = (c: Point2D): Point2D => (looksSwappedLatLon ? [c[1], c[0]] : [c[0], c[1]]);

    return fileEntries.map((entry) => ({
      polygons: entry.polygons.map((p) => ({
        ringRaw: p.ringRaw.map(fixPt),
        properties: p.properties,
      })),
      lines: entry.lines.map((l) => ({
        coordsRaw: l.coordsRaw.map(fixPt),
        properties: l.properties,
      })),
      points: entry.points.map((pt) => ({
        coordRaw: fixPt(pt.coordRaw),
        properties: pt.properties,
      })),
    }));
  }

  if (hasExplicitCrs || looksLikeStandardUtm || (hasAnyWgsEntry && hasAnyUtmEntry)) {
    return fileEntries.map((entry, entryIdx) => {
      const ek = perEntryKinds[entryIdx];
      if (ek && ek.isEntryWgs && !ek.isEntryUtm) {
        const swapped = ek.eMinX >= -2 && ek.eMaxX <= 15 && ek.eMinY >= 39 && ek.eMaxY <= 52;
        const fixPt = (c: Point2D): Point2D => (swapped ? [c[1], c[0]] : [c[0], c[1]]);
        return {
          polygons: entry.polygons.map((p) => ({
            ringRaw: p.ringRaw.map(fixPt),
            properties: p.properties,
          })),
          lines: entry.lines.map((l) => ({
            coordsRaw: l.coordsRaw.map(fixPt),
            properties: l.properties,
          })),
          points: entry.points.map((pt) => ({
            coordRaw: fixPt(pt.coordRaw),
            properties: pt.properties,
          })),
        };
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const entryCrs = (entry.rawJson as any)?.crs || (explicitCrsTag
        ? { type: 'name', properties: { name: explicitCrsTag } }
        : undefined);

      const combinedFeatures: unknown[] = [];
      entry.polygons.forEach((p, idx) => {
        combinedFeatures.push({
          type: 'Feature',
          properties: { __kind: 'poly', __idx: idx },
          geometry: { type: 'Polygon', coordinates: [[...p.ringRaw, p.ringRaw[0]]] },
        });
      });
      entry.lines.forEach((l, idx) => {
        combinedFeatures.push({
          type: 'Feature',
          properties: { __kind: 'line', __idx: idx },
          geometry: { type: 'LineString', coordinates: l.coordsRaw },
        });
      });
      entry.points.forEach((pt, idx) => {
        combinedFeatures.push({
          type: 'Feature',
          properties: { __kind: 'point', __idx: idx },
          geometry: { type: 'Point', coordinates: pt.coordRaw },
        });
      });

      if (combinedFeatures.length === 0) {
        return { polygons: [], lines: [], points: [] };
      }

      const fc = {
        type: 'FeatureCollection',
        ...(entryCrs ? { crs: entryCrs } : {}),
        features: combinedFeatures,
      };
      const norm = normalizeGeoJsonCrsToWgs84(fc).normalizedJson as {
        features: {
          properties: { __kind: 'poly' | 'line' | 'point'; __idx: number };
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          geometry: { coordinates: any };
        }[];
      };

      const outPolys = entry.polygons.map((p) => ({ ...p }));
      const outLines = entry.lines.map((l) => ({ ...l }));
      const outPoints = entry.points.map((pt) => ({ ...pt }));

      for (const feat of norm.features || []) {
        const { __kind, __idx } = feat.properties;
        if (__kind === 'poly') {
          const ring = stripClosingDuplicate(feat.geometry?.coordinates?.[0] || []);
          if (ring.length >= 3 && outPolys[__idx]) {
            outPolys[__idx] = { ringRaw: ring, properties: outPolys[__idx].properties };
          }
        } else if (__kind === 'line') {
          const coords = (feat.geometry?.coordinates || []) as Point2D[];
          if (coords.length >= 2 && outLines[__idx]) {
            outLines[__idx] = { coordsRaw: coords, properties: outLines[__idx].properties };
          }
        } else if (__kind === 'point') {
          const c = parseCoordPair(feat.geometry?.coordinates);
          if (c && outPoints[__idx]) {
            outPoints[__idx] = { coordRaw: c, properties: outPoints[__idx].properties };
          }
        }
      }

      return { polygons: outPolys, lines: outLines, points: outPoints };
    });
  }

  // Fallback for local planar meter coordinates (e.g. CAD [0..1000, 0..800]m):
  // Anchor using the COMBINED bbox of all uploaded files so all 20+ layers stay 100% locked together!
  const anchorProj = '+proj=utm +zone=38 +datum=WGS84 +units=m +no_defs';
  const baseEast = 400000;
  const baseNorth = 1056000;
  const toWgsFromPlanar = ([x, y]: Point2D): Point2D => {
    const east = baseEast + (x - minX);
    const north = baseNorth + (y - minY);
    const ll = proj4(anchorProj, 'EPSG:4326', [east, north]);
    return [ll[0], ll[1]];
  };

  return fileEntries.map((entry) => ({
    polygons: entry.polygons.map((p) => ({
      ringRaw: p.ringRaw.map(toWgsFromPlanar),
      properties: p.properties,
    })),
    lines: entry.lines.map((l) => ({
      coordsRaw: l.coordsRaw.map(toWgsFromPlanar),
      properties: l.properties,
    })),
    points: entry.points.map((pt) => ({
      coordRaw: toWgsFromPlanar(pt.coordRaw),
      properties: pt.properties,
    })),
  }));
}

function unifyPolygonCollectionsToWgs84(
  fileEntries: { rawJson: unknown; polygons: ExtractedPolygonFeature[] }[]
): ExtractedPolygonFeature[][] {
  return unifyMultiGeoJsonCollectionsToWgs84(
    fileEntries.map((e) => ({
      rawJson: e.rawJson,
      polygons: e.polygons,
      lines: [],
      points: [],
    }))
  ).map((u) => u.polygons);
}

function buildUtmProjectorsFromLonLat(ptsLonLat: Point2D[]) {
  let cLon = 0;
  let cLat = 0;
  ptsLonLat.forEach(([lon, lat]) => {
    cLon += lon;
    cLat += lat;
  });
  cLon /= ptsLonLat.length || 1;
  cLat /= ptsLonLat.length || 1;

  const zone = Math.max(1, Math.min(60, Math.floor((cLon + 180) / 6) + 1));
  const south = cLat < 0;
  const epsg = 32600 + (south ? 100 : 0) + zone;
  const projDef = `+proj=utm +zone=${zone}${south ? ' +south' : ''} +datum=WGS84 +units=m +no_defs`;

  const fwd = (ll: Point2D): Point2D => {
    const out = proj4('EPSG:4326', projDef, [ll[0], ll[1]]);
    return [out[0], out[1]];
  };
  const inv = (utm: Point2D): Point2D => {
    const out = proj4(projDef, 'EPSG:4326', [utm[0], utm[1]]);
    return [out[0], out[1]];
  };

  return { zone, south, epsg, projDef, fwd, inv };
}

/**
 * Auto-detects the natural compass bearing degree (0°–180°) of the short/width axis
 * from a Polygon GeoJSON file (either sample block or farm boundary) so the UI can pre-fill Bearing (°).
 */
export function detectWidthBearingFromGeoJson(
  fileText: string,
  fileName: string
): number | null {
  const parsed = parseGeoJsonPolygonsStrict(fileText, fileName);
  if (!parsed.ok || parsed.polygons.length === 0) return null;

  const unified = unifyPolygonCollectionsToWgs84([
    { rawJson: parsed.rawJson, polygons: parsed.polygons },
  ]);
  const polysWgs = unified[0];
  if (!polysWgs || polysWgs.length === 0) return null;

  const { fwd } = buildUtmProjectorsFromLonLat(polysWgs.flatMap((p) => p.ringRaw));
  let bestPoly = polysWgs[0].ringRaw;
  let bestArea = 0;
  for (const poly of polysWgs) {
    const a = Math.abs(shoelaceArea(poly.ringRaw.map(fwd)));
    if (a > bestArea) {
      bestArea = a;
      bestPoly = poly.ringRaw;
    }
  }

  const ringUtm = cleanPolygonVertices(bestPoly.map(fwd));
  if (ringUtm.length < 3) return null;

  const fr = frameFromRing(ringUtm);
  const vShort: Point2D = fr.v || [-fr.u[1], fr.u[0]];
  let deg = (Math.atan2(vShort[0], vShort[1]) * 180) / Math.PI;
  deg = ((deg % 180) + 180) % 180;
  return +deg.toFixed(1);
}

/**
 * Extracts exact surveyed Dherer (long side, m), Ballac (short side, m), and Bearing (°)
 * from an uploaded Sample Block GeoJSON/KML file (optionally unified with Boundary file CRS).
 */
export function inspectSampleBlockMetricsFromGeoJson(
  sampleFileText: string,
  sampleFileName: string,
  boundaryFileText?: string,
  boundaryFileName?: string
): {
  lengthM: number;
  widthM: number;
  widthBearingDeg: number;
  lengthBearingDeg: number;
} | null {
  const sp = parseGeoJsonPolygonsStrict(sampleFileText, sampleFileName);
  if (!sp.ok || sp.polygons.length === 0) return null;

  const entries: { rawJson: unknown; polygons: ExtractedPolygonFeature[] }[] = [];
  let sampleIdx = 0;
  if (boundaryFileText && boundaryFileName && boundaryFileText !== sampleFileText) {
    const bp = parseGeoJsonPolygonsStrict(boundaryFileText, boundaryFileName);
    if (bp.ok && bp.polygons.length > 0) {
      entries.push({ rawJson: bp.rawJson, polygons: bp.polygons });
      sampleIdx = 1;
    }
  }
  entries.push({ rawJson: sp.rawJson, polygons: sp.polygons });

  const unified = unifyPolygonCollectionsToWgs84(entries);
  const allPts = unified.flatMap((u) => u.flatMap((p) => p.ringRaw));
  if (allPts.length < 3) return null;
  const { fwd } = buildUtmProjectorsFromLonLat(allPts);

  let targetSampleWgs = unified[sampleIdx]?.[0]?.ringRaw;
  if (sampleIdx === 0 && unified[0].length >= 2) {
    // Combined file containing both boundary & sample block: pick smaller sample block
    const sorted = unified[0]
      .map((p) => ({
        ring: p.ringRaw,
        area: Math.abs(shoelaceArea(extractFirstCleanSampleRingUtm(p.ringRaw.map(fwd)))),
      }))
      .sort((a, b) => b.area - a.area);
    const smaller = sorted.slice(1).find((x) => x.area >= 150 && x.area <= sorted[0].area * 0.45);
    if (smaller) targetSampleWgs = smaller.ring;
  }
  if (!targetSampleWgs) return null;

  const ringUtm = extractFirstCleanSampleRingUtm(targetSampleWgs.map(fwd));
  if (ringUtm.length < 3) return null;
  const fr = frameFromRing(ringUtm);
  const vShort: Point2D = fr.v || [-fr.u[1], fr.u[0]];
  const wDeg = ((((Math.atan2(vShort[0], vShort[1]) * 180) / Math.PI) % 180) + 180) % 180;
  const lDeg = ((((Math.atan2(fr.u[0], fr.u[1]) * 180) / Math.PI) % 180) + 180) % 180;

  return {
    lengthM: +fr.long.toFixed(2),
    widthM: +fr.short.toFixed(2),
    widthBearingDeg: +wDeg.toFixed(1),
    lengthBearingDeg: +lDeg.toFixed(1),
  };
}


function extractFirstCleanSampleRingUtm(rawRingUtm: Point2D[]): Point2D[] {
  const cleaned = cleanPolygonVertices(rawRingUtm);
  if (cleaned.length <= 6) return cleaned;
  // Handle compound CAD/HTML sample rings where multiple sub-rings share a single coordinate array
  for (let j = 3; j < cleaned.length; j++) {
    if (Math.hypot(cleaned[j][0] - cleaned[0][0], cleaned[j][1] - cleaned[0][1]) < 2.5) {
      const firstSub = cleaned.slice(0, j);
      if (firstSub.length >= 4) return firstSub;
      break;
    }
  }
  return cleaned;
}

function classifyRectInsideBoundaryUtm(
  rc: Point2D[],
  rg: Point2D[]
): 'full' | 'partial' | 'outside' {
  const n = rg.length;
  if (n < 3) return 'outside';
  const EPS = 1e-4;
  let cx = 0;
  let cy = 0;
  for (const q of rc) {
    cx += q[0] / rc.length;
    cy += q[1] / rc.length;
  }
  const s: Point2D[] = rc.map((q) => {
    const dx = cx - q[0];
    const dy = cy - q[1];
    const l = Math.hypot(dx, dy) || 1;
    return [q[0] + (dx / l) * EPS, q[1] + (dy / l) * EPS];
  });

  let allIn = true;
  let anyIn = false;
  let crossed = false;
  let vin = false;

  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const q of s) {
    if (q[0] < x0) x0 = q[0];
    if (q[0] > x1) x1 = q[0];
    if (q[1] < y0) y0 = q[1];
    if (q[1] > y1) y1 = q[1];
  }

  for (let i = 0; i < s.length; i++) {
    if (pointInPolygon(s[i], rg)) anyIn = true;
    else allIn = false;
  }

  for (let e = 0; e < n; e++) {
    const a = rg[e];
    const b = rg[(e + 1) % n];
    if (
      Math.max(a[0], b[0]) < x0 ||
      Math.min(a[0], b[0]) > x1 ||
      Math.max(a[1], b[1]) < y0 ||
      Math.min(a[1], b[1]) > y1
    ) {
      continue;
    }
    if (pointInPolygon(a, s)) vin = true;
    for (let i = 0; i < s.length; i++) {
      if (segmentsIntersect(s[i], s[(i + 1) % s.length], a, b)) crossed = true;
    }
  }

  return allIn && !crossed && !vin ? 'full' : anyIn || crossed || vin ? 'partial' : 'outside';
}

/**
 * Inspects 1 or 2 uploaded GeoJSON files to automatically distinguish `Xuduudka Beerta` (larger farm boundary)
 * from `Block Tusaale` (smaller sample block polygon) — or detect if a single combined GeoJSON already contains both!
 */
export function splitPairIntoBoundaryAndSampleBlock(
  rawFiles: { fileName: string; fileText: string }[]
):
  | {
      ok: true;
      boundaryFile: { fileName: string; fileText: string; polygonCount: number };
      sampleBlockFile: { fileName: string; fileText: string; polygonCount: number } | null;
      hasBothReady: boolean;
    }
  | { ok: false; errorSomali: string } {
  if (!rawFiles || rawFiles.length === 0) {
    return { ok: false, errorSomali: 'Fadlan dooro faylka GeoJSON.' };
  }

  if (rawFiles.length === 1) {
    const f = rawFiles[0];
    const p = parseGeoJsonPolygonsStrict(f.fileText, f.fileName);
    if (!p.ok) return p;

    if (p.polygons.length >= 2) {
      const unified = unifyPolygonCollectionsToWgs84([{ rawJson: p.rawJson, polygons: p.polygons }])[0];
      const { fwd } = buildUtmProjectorsFromLonLat(unified.flatMap((u) => u.ringRaw));
      const areas = unified.map((u) => Math.abs(shoelaceArea(u.ringRaw.map(fwd))));
      const maxA = Math.max(...areas);
      const hasEmbeddedSample = areas.some((a) => a >= 200 && a <= maxA * 0.35);
      if (hasEmbeddedSample) {
        return {
          ok: true,
          boundaryFile: { fileName: f.fileName, fileText: f.fileText, polygonCount: p.polygons.length },
          sampleBlockFile: { fileName: f.fileName, fileText: f.fileText, polygonCount: 1 },
          hasBothReady: true,
        };
      }
    }

    return {
      ok: true,
      boundaryFile: { fileName: f.fileName, fileText: f.fileText, polygonCount: p.polygons.length },
      sampleBlockFile: null,
      hasBothReady: false,
    };
  }

  const f0 = rawFiles[0];
  const f1 = rawFiles[1];
  const p0 = parseGeoJsonPolygonsStrict(f0.fileText, f0.fileName);
  if (!p0.ok) return p0;
  const p1 = parseGeoJsonPolygonsStrict(f1.fileText, f1.fileName);
  if (!p1.ok) return p1;

  const unified = unifyPolygonCollectionsToWgs84([
    { rawJson: p0.rawJson, polygons: p0.polygons },
    { rawJson: p1.rawJson, polygons: p1.polygons },
  ]);
  const allPts = [...unified[0].flatMap((x) => x.ringRaw), ...unified[1].flatMap((x) => x.ringRaw)];
  const { fwd } = buildUtmProjectorsFromLonLat(allPts);

  const maxArea0 = Math.max(0, ...unified[0].map((u) => Math.abs(shoelaceArea(u.ringRaw.map(fwd)))));
  const maxArea1 = Math.max(0, ...unified[1].map((u) => Math.abs(shoelaceArea(u.ringRaw.map(fwd)))));

  const f0LooksBnd = /xuduud|boundary|perimeter|soohdin/i.test(f0.fileName);
  const f1LooksBnd = /xuduud|boundary|perimeter|soohdin/i.test(f1.fileName);
  const f0LooksBlk = /block|tusaale|sample|blk/i.test(f0.fileName);
  const f1LooksBlk = /block|tusaale|sample|blk/i.test(f1.fileName);

  let firstIsBoundary = maxArea0 >= maxArea1;
  if (f0LooksBnd && !f1LooksBnd && maxArea0 > maxArea1 * 0.5) firstIsBoundary = true;
  else if (f1LooksBnd && !f0LooksBnd && maxArea1 > maxArea0 * 0.5) firstIsBoundary = false;
  else if (f0LooksBlk && !f1LooksBlk && maxArea1 >= maxArea0) firstIsBoundary = false;
  else if (f1LooksBlk && !f0LooksBlk && maxArea0 >= maxArea1) firstIsBoundary = true;

  const bnd = firstIsBoundary
    ? { fileName: f0.fileName, fileText: f0.fileText, polygonCount: p0.polygons.length }
    : { fileName: f1.fileName, fileText: f1.fileText, polygonCount: p1.polygons.length };
  const smp = firstIsBoundary
    ? { fileName: f1.fileName, fileText: f1.fileText, polygonCount: p1.polygons.length }
    : { fileName: f0.fileName, fileText: f0.fileText, polygonCount: p0.polygons.length };

  return {
    ok: true,
    boundaryFile: bnd,
    sampleBlockFile: smp,
    hasBothReady: true,
  };
}

/**
 * WORKFLOW 1: "Samee nashqad"
 * - When `Xuduudka Beerta` + `Block Tusaale` GeoJSON are provided, NO extra parameters are needed!
 * - If the block is `90 × 48 m` (or `48 × 90 m`), automatically enforces:
 *   1) `15 m` road on ALL 4 SIDES of every block (`rU = 15 m, rV = 15 m`)
 *   2) Full plots = `18 × 24 m` (`432 m²`, 10 positions `1..10` per block)
 *   3) Half plots at positions `1, 5, 6, 10` = `18 × 12 m` (`216 m²`)
 *   4) Half plots at positions `2, 3, 4, 7, 8, 9` = `9 × 24 m` (`216 m²`)
 * - For custom block dimensions/parameters, repeats blocks with `roadWidthM` and clips boundary-crossing plots cleanly.
 */
export function runSameeNashqadWorkflow(input: SameeNashqadInput): SameeNashqadResult {
  const bndParsed = parseGeoJsonPolygonsStrict(input.boundaryFileText, input.boundaryFileName);
  if (!bndParsed.ok) {
    return bndParsed;
  }

  const hasCallerPlotW = input.plotWidthM !== undefined && input.plotWidthM !== null;
  const hasCallerPlotD = input.plotDepthM !== undefined && input.plotDepthM !== null;
  const hasCallerRoad = input.roadWidthM !== undefined && input.roadWidthM !== null;

  const pwInput = hasCallerPlotW ? Number(input.plotWidthM) : 18;
  const pdInput = hasCallerPlotD ? Number(input.plotDepthM) : 24;
  const roadInput = hasCallerRoad ? Number(input.roadWidthM) : 15;

  if (!Number.isFinite(pwInput) || pwInput <= 0 || !Number.isFinite(pdInput) || pdInput <= 0) {
    return {
      ok: false,
      errorSomali: 'Fadlan geli cabbirka plot-ka oo sax ah (ballac iyo dherer ka weyn 0 mitir).',
    };
  }
  if (!Number.isFinite(roadInput) || roadInput < 0) {
    return {
      ok: false,
      errorSomali: 'Ballaca waddada u dhexaysa blocks-ka ma noqon karo tiro taban.',
    };
  }

  const hasExplicitBearing =
    input.widthBearingDeg !== undefined &&
    input.widthBearingDeg !== null &&
    String(input.widthBearingDeg).trim() !== '';

  let parsedBearingDeg = 0;
  if (hasExplicitBearing) {
    const rawB = Number(input.widthBearingDeg);
    if (!Number.isFinite(rawB)) {
      return {
        ok: false,
        errorSomali: 'Fadlan geli Bearing Degree oo tiro sax ah (0° ilaa 360°).',
      };
    }
    parsedBearingDeg = ((rawB % 360) + 360) % 360;
  }

  const hasExplicitLengthBearing =
    input.lengthBearingDeg !== undefined &&
    input.lengthBearingDeg !== null &&
    String(input.lengthBearingDeg).trim() !== '';

  let parsedLengthBearingDeg = 0;
  if (hasExplicitLengthBearing) {
    const rawLB = Number(input.lengthBearingDeg);
    if (!Number.isFinite(rawLB)) {
      return {
        ok: false,
        errorSomali: 'Fadlan geli Bearing-ka Dhererka oo tiro sax ah (0° ilaa 360°).',
      };
    }
    parsedLengthBearingDeg = ((rawLB % 360) + 360) % 360;
  }

  let sampleParsed: { rawJson: unknown; polygons: ExtractedPolygonFeature[] } | null = null;
  if (input.sampleBlockMode === 'file') {
    if (input.sampleBlockFileText && input.sampleBlockFileName) {
      const sp = parseGeoJsonPolygonsStrict(input.sampleBlockFileText, input.sampleBlockFileName);
      if (!sp.ok) return sp;
      sampleParsed = { rawJson: sp.rawJson, polygons: sp.polygons };
    } else if (bndParsed.polygons.length < 2) {
      return {
        ok: false,
        errorSomali: 'Fadlan dooro faylka GeoJSON ee block-ga tusaalaha ah.',
      };
    }
  } else {
    const bw =
      input.blockWidthM !== undefined && input.blockWidthM !== null
        ? Number(input.blockWidthM)
        : STANDARD_BLOCK_WIDTH_M;
    const bl =
      input.blockLengthM !== undefined && input.blockLengthM !== null
        ? Number(input.blockLengthM)
        : STANDARD_BLOCK_LENGTH_M;
    if (!Number.isFinite(bw) || bw <= 0 || !Number.isFinite(bl) || bl <= 0) {
      return {
        ok: false,
        errorSomali: 'Fadlan geli ballaca iyo dhererka block-ga (mitir ka weyn 0).',
      };
    }
    if (bw < Math.min(pwInput, pdInput) * 0.5 || bl < Math.min(pwInput, pdInput) * 0.5) {
      return {
        ok: false,
        errorSomali: 'Cabbirka block-gu waa inuu ka weynaadaa cabbirka hal plot.',
      };
    }
  }

  // Unify boundary (+ optional sample block file) into WGS84 together
  const entriesToUnify = sampleParsed
    ? [{ rawJson: bndParsed.rawJson, polygons: bndParsed.polygons }, sampleParsed]
    : [{ rawJson: bndParsed.rawJson, polygons: bndParsed.polygons }];

  const unified = unifyPolygonCollectionsToWgs84(entriesToUnify);
  const bndPolysWgs = unified[0];
  let samplePolysWgs = sampleParsed ? unified[1] : null;

  // Pick largest polygon in boundary file as farm boundary
  const { fwd, inv, epsg } = buildUtmProjectorsFromLonLat(
    [
      ...bndPolysWgs.flatMap((p) => p.ringRaw),
      ...(samplePolysWgs ? samplePolysWgs.flatMap((p) => p.ringRaw) : []),
    ]
  );

  let bestBoundaryIdx = 0;
  let bestBoundaryWgs = bndPolysWgs[0].ringRaw;
  let bestBoundaryArea = 0;
  bndPolysWgs.forEach((poly, idx) => {
    const utm = poly.ringRaw.map(fwd);
    const a = Math.abs(shoelaceArea(utm));
    if (a > bestBoundaryArea) {
      bestBoundaryArea = a;
      bestBoundaryWgs = poly.ringRaw;
      bestBoundaryIdx = idx;
    }
  });

  // Support embedded sample block inside a combined single GeoJSON file (when boundary & sample block are in 1 file)
  if (input.sampleBlockMode === 'file') {
    const sameSingleFile =
      !samplePolysWgs ||
      (input.sampleBlockFileText === input.boundaryFileText && bndPolysWgs.length >= 2);
    if (sameSingleFile && bndPolysWgs.length >= 2) {
      const otherPolys = bndPolysWgs
        .filter((_, idx) => idx !== bestBoundaryIdx)
        .map((p) => ({
          poly: p,
          area: Math.abs(shoelaceArea(extractFirstCleanSampleRingUtm(p.ringRaw.map(fwd)))),
        }))
        .filter((x) => x.area >= 150 && x.area <= bestBoundaryArea * 0.45)
        .sort((a, b) => Math.abs(a.area - 4320) - Math.abs(b.area - 4320));

      if (otherPolys.length > 0) {
        samplePolysWgs = [otherPolys[0].poly];
      } else if (!samplePolysWgs) {
        return {
          ok: false,
          errorSomali: 'Fadlan dooro faylka GeoJSON ee block-ga tusaalaha ah.',
        };
      }
    }
  }

  const boundaryUtmRaw = cleanPolygonVertices(bestBoundaryWgs.map(fwd));
  if (boundaryUtmRaw.length < 3 || bestBoundaryArea < 10) {
    return {
      ok: false,
      errorSomali: 'Xuduudka beerta cabbirkiisu aad ayuu u yar yahay ama iskuma xidhna.',
    };
  }

  const boundaryCCW = ensureCCW(boundaryUtmRaw);
  const boundaryTriangles = triangulateSimplePolygonCCW(boundaryCCW);
  if (boundaryTriangles.length === 0) {
    return {
      ok: false,
      errorSomali: 'Xuduudka beerta wuxuu leeyahay xariiqo is-goynaya oo aan la jari karin.',
    };
  }

  // Determine block frame:
  // `v` = unit vector along Ballaca Block-ga (W)
  // `u` = unit vector along Dhererka Block-ga (L)
  let u: Point2D;
  let v: Point2D;
  let c0: Point2D;
  let L: number;
  let W: number;
  let appliedBearingDeg: number;
  let naturalSampleFr: { u: Point2D; v?: Point2D; c: Point2D; long: number; short: number } | null =
    null;
  let sampleRingLonLatUsed: Point2D[] | null = null;
  const forceExactSample = Boolean(input.matchExactSampleBlock);
  const matchSampleLength = Boolean(input.matchSampleLength);
  const matchSampleWidth = Boolean(input.matchSampleWidth);
  const swapSampleAxes = Boolean(input.swapSampleAxes);
  const hasIndependentAxisControl =
    hasExplicitLengthBearing ||
    matchSampleLength ||
    matchSampleWidth ||
    (input.blockLengthM !== undefined && input.sampleBlockMode === 'file') ||
    (input.blockWidthM !== undefined && input.sampleBlockMode === 'file');

  if (samplePolysWgs && samplePolysWgs.length > 0) {
    const sampleRingUtm = extractFirstCleanSampleRingUtm(samplePolysWgs[0].ringRaw.map(fwd));
    if (sampleRingUtm.length < 3) {
      return {
        ok: false,
        errorSomali: 'Block-ga tusaalaha ah malaha xaglo Polygon oo ku filan.',
      };
    }
    sampleRingLonLatUsed = sampleRingUtm.map(inv);
    const fr = frameFromRing(sampleRingUtm);
    naturalSampleFr = fr;
    c0 = fr.c;

    if (hasIndependentAxisControl) {
      // Independent Dherer (u, L) and Ballac (v, W) seating!
      if (hasExplicitLengthBearing) {
        u = unitVectorFromCompassBearing(parsedLengthBearingDeg, false);
      } else {
        const baseU: Point2D = swapSampleAxes ? fr.v || [-fr.u[1], fr.u[0]] : fr.u;
        u =
          baseU[0] < 0 || (Math.abs(baseU[0]) < 1e-12 && baseU[1] < 0)
            ? [-baseU[0], -baseU[1]]
            : baseU;
      }

      if (hasExplicitBearing) {
        v = unitVectorFromCompassBearing(parsedBearingDeg, true);
      } else {
        const rawV: Point2D = swapSampleAxes
          ? fr.u
          : fr.v || [-u[1], u[0]];
        v =
          rawV[1] < 0 || (Math.abs(rawV[1]) < 1e-12 && rawV[0] < 0)
            ? [-rawV[0], -rawV[1]]
            : rawV;
      }

      if (Math.abs(u[0] * v[1] - u[1] * v[0]) < 0.17) {
        return {
          ok: false,
          errorSomali:
            'Bearing-ka Ballaca iyo Bearing-ka Dhererka isku xariiq ma noqon karaan (ugu yaraan 10° ha u dhexeeyo).',
        };
      }

      L =
        !matchSampleLength &&
        input.blockLengthM !== undefined &&
        Number(input.blockLengthM) > 0
          ? +Number(input.blockLengthM).toFixed(3)
          : +fr.long.toFixed(3);
      W =
        !matchSampleWidth &&
        input.blockWidthM !== undefined &&
        Number(input.blockWidthM) > 0
          ? +Number(input.blockWidthM).toFixed(3)
          : +fr.short.toFixed(3);

      const rawDeg = (Math.atan2(v[0], v[1]) * 180) / Math.PI;
      appliedBearingDeg = +(((rawDeg % 360) + 360) % 360).toFixed(1);
    } else if (hasExplicitBearing && !forceExactSample) {
      const rad = (parsedBearingDeg * Math.PI) / 180;
      v = [Math.sin(rad), Math.cos(rad)];
      u = [Math.cos(rad), -Math.sin(rad)];
      appliedBearingDeg = parsedBearingDeg;

      let hasAlignedEdge = false;
      for (let i = 0; i < sampleRingUtm.length; i++) {
        const a = sampleRingUtm[i];
        const b = sampleRingUtm[(i + 1) % sampleRingUtm.length];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const len = Math.hypot(dx, dy);
        if (len < 0.5) continue;
        const dotAbs = Math.abs((dx * v[0] + dy * v[1]) / len);
        if (dotAbs >= Math.cos((6 * Math.PI) / 180)) {
          hasAlignedEdge = true;
          break;
        }
      }

      if (hasAlignedEdge) {
        let minSU = Infinity,
          maxSU = -Infinity,
          minSV = Infinity,
          maxSV = -Infinity;
        for (const p of sampleRingUtm) {
          const su = p[0] * u[0] + p[1] * u[1];
          const sv = p[0] * v[0] + p[1] * v[1];
          if (su < minSU) minSU = su;
          if (su > maxSU) maxSU = su;
          if (sv < minSV) minSV = sv;
          if (sv > maxSV) maxSV = sv;
        }
        L = +Math.max(1, maxSU - minSU).toFixed(3);
        W = +Math.max(1, maxSV - minSV).toFixed(3);
      } else {
        L = +fr.long.toFixed(3);
        W = +fr.short.toFixed(3);
      }
    } else {
      let baseU: Point2D = swapSampleAxes ? fr.v || [-fr.u[1], fr.u[0]] : fr.u;
      if (baseU[0] < 0 || (Math.abs(baseU[0]) < 1e-12 && baseU[1] < 0)) {
        baseU = [-baseU[0], -baseU[1]];
      }
      u = baseU;
      const rawV: Point2D = swapSampleAxes
        ? fr.u
        : fr.v || [-u[1], u[0]];
      v =
        rawV[1] < 0 || (Math.abs(rawV[1]) < 1e-12 && rawV[0] < 0)
          ? [-rawV[0], -rawV[1]]
          : rawV;
      if (Math.abs(u[0] * v[1] - u[1] * v[0]) < 0.17) {
        v = [-u[1], u[0]];
        if (v[1] < 0) v = [-v[0], -v[1]];
      }
      L = +fr.long.toFixed(3);
      W = +fr.short.toFixed(3);
      const rawDeg = (Math.atan2(v[0], v[1]) * 180) / Math.PI;
      appliedBearingDeg = +(((rawDeg % 360) + 360) % 360).toFixed(1);
    }
  } else {
    const fr = frameFromRing(boundaryCCW);
    c0 = fr.c;
    L =
      input.blockLengthM !== undefined && input.blockLengthM !== null
        ? Number(input.blockLengthM)
        : STANDARD_BLOCK_LENGTH_M;
    W =
      input.blockWidthM !== undefined && input.blockWidthM !== null
        ? Number(input.blockWidthM)
        : STANDARD_BLOCK_WIDTH_M;

    if (hasExplicitLengthBearing && hasExplicitBearing) {
      u = unitVectorFromCompassBearing(parsedLengthBearingDeg, false);
      v = unitVectorFromCompassBearing(parsedBearingDeg, true);
      if (Math.abs(u[0] * v[1] - u[1] * v[0]) < 0.17) {
        return {
          ok: false,
          errorSomali:
            'Bearing-ka Ballaca iyo Bearing-ka Dhererka isku xariiq ma noqon karaan (ugu yaraan 10° ha u dhexeeyo).',
        };
      }
      appliedBearingDeg = parsedBearingDeg;
    } else if (hasExplicitBearing) {
      const rad = (parsedBearingDeg * Math.PI) / 180;
      v = [Math.sin(rad), Math.cos(rad)];
      u = [Math.cos(rad), -Math.sin(rad)];
      appliedBearingDeg = parsedBearingDeg;
    } else {
      u = fr.u;
      v = [-u[1], u[0]];
      const rawDeg = (Math.atan2(v[0], v[1]) * 180) / Math.PI;
      appliedBearingDeg = +(((rawDeg % 360) + 360) % 360).toFixed(1);
    }
  }

  const axesAreOrthogonal = Math.abs(Math.abs(u[0] * v[1] - u[1] * v[0]) - 1) <= 0.01;

  // Enforce canonical Ballaca = 48 m, Dhererka = 90 m, Waddo = 15 m:
  // - In 'file' mode without explicit exact-sample override or manual axis dimensions, ALWAYS adopt sample bearing + 90×48m + 15m!
  // - In 'dimensions' mode, apply canonical 90×48m + 15m whenever dimensions are 90×48m (within ±2.5m).
  const rawLongSide = Math.max(L, W);
  const rawShortSide = Math.min(L, W);
  const isExact90x48 =
    Math.abs(rawLongSide - STANDARD_BLOCK_LENGTH_M) <= 0.15 &&
    Math.abs(rawShortSide - STANDARD_BLOCK_WIDTH_M) <= 0.15;
  const is90x48Block =
    axesAreOrthogonal &&
    (forceExactSample || hasIndependentAxisControl
      ? isExact90x48
      : input.sampleBlockMode === 'file'
      ? true
      : Math.abs(rawLongSide - STANDARD_BLOCK_LENGTH_M) <= 2.5 &&
        Math.abs(rawShortSide - STANDARD_BLOCK_WIDTH_M) <= 2.5);

  const hasCustomNonStandardOverride =
    (hasCallerPlotW || hasCallerPlotD || hasCallerRoad) &&
    !(
      ((Math.abs(pwInput - 18) <= 0.5 && Math.abs(pdInput - 24) <= 0.5) ||
        (Math.abs(pwInput - 24) <= 0.5 && Math.abs(pdInput - 18) <= 0.5)) &&
      Math.abs(roadInput - 15) <= 0.5
    );

  const useAuto90x48Rule = is90x48Block && !hasCustomNonStandardOverride;

  interface CandidateGeneratedBlock {
    ci: number;
    rj: number;
    centerNorth: number;
    centerEast: number;
    blockRingUtm: Point2D[];
    clippedPlots: {
      ic: number;
      ir: number;
      pno?: number;
      cabbirka?: string;
      ringUtm: Point2D[];
      areaSqM: number;
      nooca: 'dhammaystiran' | 'half';
    }[];
  }

  const rawBlocks: CandidateGeneratedBlock[] = [];
  let roadM = roadInput;
  let actualPlotW = pwInput;
  let actualPlotD = pdInput;
  let nominalPlotArea = actualPlotW * actualPlotD;
  let appliedLongAxisUtm: Point2D = L >= W ? u : v;
  let appliedWidthAxisUtm: Point2D = L >= W ? v : u;

  let bMinX = Infinity,
    bMaxX = -Infinity,
    bMinY = Infinity,
    bMaxY = -Infinity;
  for (const pt of boundaryCCW) {
    if (pt[0] < bMinX) bMinX = pt[0];
    if (pt[0] > bMaxX) bMaxX = pt[0];
    if (pt[1] < bMinY) bMinY = pt[1];
    if (pt[1] > bMaxY) bMaxY = pt[1];
  }

  if (useAuto90x48Rule) {
    L = 90;
    W = 48;
    roadM = 15;
    actualPlotW = 18;
    actualPlotD = 24;
    nominalPlotArea = 432;

    // Canonical 90m (u90) and 48m (v48) orthogonal unit axes
    let ux: number;
    let uy: number;
    let vx: number;
    let vy: number;

    if (naturalSampleFr && (!hasExplicitBearing || forceExactSample)) {
      let baseAxis: Point2D = swapSampleAxes
        ? [-naturalSampleFr.u[1], naturalSampleFr.u[0]]
        : naturalSampleFr.u;
      if (baseAxis[0] < 0 || (Math.abs(baseAxis[0]) < 1e-12 && baseAxis[1] < 0)) {
        baseAxis = [-baseAxis[0], -baseAxis[1]];
      }
      ux = baseAxis[0];
      uy = baseAxis[1];
      vx = -uy;
      vy = ux;
      if (vy < 0) {
        vx = -vx;
        vy = -vy;
      }
      const rawDeg = (Math.atan2(vx, vy) * 180) / Math.PI;
      appliedBearingDeg = +(((rawDeg % 360) + 360) % 360).toFixed(1);
    } else {
      // Respect explicit bearing: if user entered W=90, L=48 then `v` is the 90m axis; otherwise `u` is the 90m axis
      const vWasLonger =
        input.sampleBlockMode === 'dimensions' &&
        Number(input.blockWidthM) > Number(input.blockLengthM);
      const axis90 = vWasLonger ? v : u;
      ux = axis90[0];
      uy = axis90[1];
      if (ux < 0 || (Math.abs(ux) < 1e-12 && uy < 0)) {
        ux = -ux;
        uy = -uy;
      }
      vx = -uy;
      vy = ux;
      if (vy < 0) {
        vx = -vx;
        vy = -vy;
      }
    }
    appliedLongAxisUtm = [ux, uy];
    appliedWidthAxisUtm = [vx, vy];

    const SU = 90 + 15; // 105 m (90 m block + 15 m road on East & West)
    const SV = 48 + 15; // 63 m  (48 m block + 15 m road on North & South)

    const P90 = (cu: number, cv: number): Point2D => [
      c0[0] + cu * ux + cv * vx,
      c0[1] + cu * uy + cv * vy,
    ];
    const makeRect90 = (cu: number, cv: number, l: number, w: number): Point2D[] =>
      ensureCCW([
        P90(cu - l / 2, cv - w / 2),
        P90(cu + l / 2, cv - w / 2),
        P90(cu + l / 2, cv + w / 2),
        P90(cu - l / 2, cv + w / 2),
      ]);

    let minCU = Infinity,
      maxCU = -Infinity,
      minCV = Infinity,
      maxCV = -Infinity;
    for (const q of boundaryCCW) {
      const du = q[0] - c0[0];
      const dv = q[1] - c0[1];
      const [pu, pv] = projectOntoBasisUV(du, dv, [ux, uy], [vx, vy]);
      if (pu < minCU) minCU = pu;
      if (pu > maxCU) maxCU = pu;
      if (pv < minCV) minCV = pv;
      if (pv > maxCV) maxCV = pv;
    }

    const ci0 = Math.floor(minCU / SU) - 1;
    const ci1 = Math.ceil(maxCU / SU) + 1;
    const rj0 = Math.floor(minCV / SV) - 1;
    const rj1 = Math.ceil(maxCV / SV) + 1;

    for (let rj = rj0; rj <= rj1; rj++) {
      for (let ci = ci0; ci <= ci1; ci++) {
        const cu = ci * SU;
        const cv = rj * SV;
        const blockRectUtm = makeRect90(cu, cv, 90, 48);

        let blkMinX = Infinity,
          blkMaxX = -Infinity,
          blkMinY = Infinity,
          blkMaxY = -Infinity;
        for (const q of blockRectUtm) {
          if (q[0] < blkMinX) blkMinX = q[0];
          if (q[0] > blkMaxX) blkMaxX = q[0];
          if (q[1] < blkMinY) blkMinY = q[1];
          if (q[1] > blkMaxY) blkMaxY = q[1];
        }
        if (blkMaxX < bMinX || blkMinX > bMaxX || blkMaxY < bMinY || blkMinY > bMaxY) {
          continue;
        }

        const survivingPlots: CandidateGeneratedBlock['clippedPlots'] = [];

        // 10 plots per 90×48 m block:
        // rr=0 (top row):    pno = 1, 2, 3, 4, 5
        // rr=1 (bottom row): pno = 6, 7, 8, 9, 10
        for (let rr = 0; rr < 2; rr++) {
          for (let cc = 0; cc < 5; cc++) {
            const pno = rr * 5 + cc + 1;
            const pcu = cu - 45 + 18 * (cc + 0.5);
            const pcv = cv + 24 - 24 * (rr + 0.5);
            const plotRectUtm = makeRect90(pcu, pcv, 18, 24);
            const st = classifyRectInsideBoundaryUtm(plotRectUtm, boundaryCCW);

            if (st === 'full') {
              survivingPlots.push({
                ic: cc,
                ir: 1 - rr,
                pno,
                cabbirka: '18×24 m',
                ringUtm: plotRectUtm,
                areaSqM: 432,
                nooca: 'dhammaystiran',
              });
            } else if (st === 'partial') {
              // Exact positional half-plot rule:
              // - Plots 1, 5, 6, 10 (cc === 0 || cc === 4) -> 18 × 12 m (216 m²)
              // - Plots 2, 3, 4, 7, 8, 9 (cc === 1, 2, 3)   ->  9 × 24 m (216 m²)
              const isCorner15610 = cc === 0 || cc === 4;
              const hl = isCorner15610 ? 18 : 9;
              const hw = isCorner15610 ? 12 : 24;
              const dimLabel = isCorner15610 ? '18×12 m' : '9×24 m';

              for (let k = 0; k < 2; k++) {
                const sg = k === 0 ? 1 : -1;
                const hr = isCorner15610
                  ? makeRect90(pcu, pcv + (sg * hw) / 2, hl, hw)
                  : makeRect90(pcu - (sg * hl) / 2, pcv, hl, hw);
                if (classifyRectInsideBoundaryUtm(hr, boundaryCCW) === 'full') {
                  survivingPlots.push({
                    ic: cc * 2 + k,
                    ir: 1 - rr,
                    pno,
                    cabbirka: dimLabel,
                    ringUtm: hr,
                    areaSqM: 216,
                    nooca: 'half',
                  });
                }
              }
            }
          }
        }

        if (survivingPlots.length === 0) continue;

        // Every canonical block keeps its exact 4-vertex 90m × 48m (4,320 m²) rectangle
        // with 15m 4-sided road spacing; child plots & half-plots are strictly 100% inside the farm boundary.
        const centerPt = P90(cu, cv);
        rawBlocks.push({
          ci,
          rj,
          centerEast: centerPt[0],
          centerNorth: centerPt[1],
          blockRingUtm: blockRectUtm,
          clippedPlots: survivingPlots,
        });
      }
    }
  } else {
    // Generic custom dimensions / exact sample block / independent-axis workflow
    appliedLongAxisUtm = L >= W ? u : v;
    appliedWidthAxisUtm = L >= W ? v : u;
    let effPw = pwInput;
    let effPd = pdInput;
    const countDirect = Math.floor((L + 1e-5) / pwInput) * Math.floor((W + 1e-5) / pdInput);
    const countSwapped = Math.floor((L + 1e-5) / pdInput) * Math.floor((W + 1e-5) / pwInput);
    if (countDirect === 0 && countSwapped > 0) {
      effPw = pdInput;
      effPd = pwInput;
    }

    let nC: number;
    let nR: number;
    if ((forceExactSample || hasIndependentAxisControl) && !hasCallerPlotW && !hasCallerPlotD) {
      // Tile plots cleanly edge-to-edge across Dherer (L) × Ballac (W)
      nC = Math.max(1, Math.round(L / effPw));
      nR = Math.max(1, Math.round(W / effPd));
      actualPlotW = L / nC;
      actualPlotD = W / nR;
    } else {
      nC = Math.max(1, Math.floor((L + 1e-5) / effPw));
      nR = Math.max(1, Math.floor((W + 1e-5) / effPd));
      actualPlotW = nC * effPw <= L + 0.05 ? effPw : L / nC;
      actualPlotD = nR * effPd <= W + 0.05 ? effPd : W / nR;
    }
    const sinAngle = Math.abs(u[0] * v[1] - u[1] * v[0]) || 1;
    nominalPlotArea = actualPlotW * actualPlotD * sinAngle;

    const originUtm: Point2D = [
      c0[0] - u[0] * (L / 2) - v[0] * (W / 2),
      c0[1] - u[1] * (L / 2) - v[1] * (W / 2),
    ];

    const toUV = (pt: Point2D): Point2D => {
      const dx = pt[0] - originUtm[0];
      const dy = pt[1] - originUtm[1];
      return projectOntoBasisUV(dx, dy, u, v);
    };

    const fromUV = (uu: number, vv: number): Point2D => [
      originUtm[0] + u[0] * uu + v[0] * vv,
      originUtm[1] + u[1] * uu + v[1] * vv,
    ];

    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;

    for (const pt of boundaryCCW) {
      const [pu, pv] = toUV(pt);
      if (pu < minU) minU = pu;
      if (pu > maxU) maxU = pu;
      if (pv < minV) minV = pv;
      if (pv > maxV) maxV = pv;
    }

    const stepU = L + roadM;
    const stepV = W + roadM;
    const iStart = Math.floor(minU / stepU) - 1;
    const iEnd = Math.ceil(maxU / stepU) + 1;
    const jStart = Math.floor(minV / stepV) - 1;
    const jEnd = Math.ceil(maxV / stepV) + 1;

    for (let rj = jStart; rj <= jEnd; rj++) {
      for (let ci = iStart; ci <= iEnd; ci++) {
        const bU0 = ci * stepU;
        const bV0 = rj * stepV;
        const blockRectUtm: Point2D[] = [
          fromUV(bU0, bV0),
          fromUV(bU0 + L, bV0),
          fromUV(bU0 + L, bV0 + W),
          fromUV(bU0, bV0 + W),
        ];

        let blkMinX = Infinity,
          blkMaxX = -Infinity,
          blkMinY = Infinity,
          blkMaxY = -Infinity;
        for (const q of blockRectUtm) {
          if (q[0] < blkMinX) blkMinX = q[0];
          if (q[0] > blkMaxX) blkMaxX = q[0];
          if (q[1] < blkMinY) blkMinY = q[1];
          if (q[1] > blkMaxY) blkMaxY = q[1];
        }
        if (blkMaxX < bMinX || blkMinX > bMaxX || blkMaxY < bMinY || blkMinY > bMaxY) {
          continue;
        }

        const survivingPlots: CandidateGeneratedBlock['clippedPlots'] = [];

        for (let ir = 0; ir < nR; ir++) {
          for (let ic = 0; ic < nC; ic++) {
            const pU0 = bU0 + ic * actualPlotW;
            const pV0 = bV0 + ir * actualPlotD;
            const plotRectUtm: Point2D[] = [
              fromUV(pU0, pV0),
              fromUV(pU0 + actualPlotW, pV0),
              fromUV(pU0 + actualPlotW, pV0 + actualPlotD),
              fromUV(pU0, pV0 + actualPlotD),
            ];

            let pMinX = Infinity,
              pMaxX = -Infinity,
              pMinY = Infinity,
              pMaxY = -Infinity;
            for (const q of plotRectUtm) {
              if (q[0] < pMinX) pMinX = q[0];
              if (q[0] > pMaxX) pMaxX = q[0];
              if (q[1] < pMinY) pMinY = q[1];
              if (q[1] > pMaxY) pMaxY = q[1];
            }
            if (pMaxX < bMinX || pMinX > bMaxX || pMaxY < bMinY || pMaxY > bMaxY) {
              continue;
            }

            const clipOut = intersectPolygonWithTriangulatedBoundary(
              ensureCCW(plotRectUtm),
              boundaryTriangles
            );
            const clippedPieces = clipOut.insideRingsUtm;
            if (clippedPieces.length === 0) continue;

            let bestPiece = clippedPieces[0];
            let bestPieceArea = 0;
            const totalInsideArea = clipOut.insideAreaSqM;
            for (const piece of clippedPieces) {
              const a = Math.abs(shoelaceArea(piece));
              if (a > bestPieceArea) {
                bestPieceArea = a;
                bestPiece = piece;
              }
            }

            if (bestPieceArea < 1.0 || bestPiece.length < 3) {
              continue;
            }

            const isFullPlot = totalInsideArea >= nominalPlotArea * 0.985;
            const finalRingUtm = isFullPlot ? plotRectUtm : bestPiece;
            const finalAreaSqM = +(
              isFullPlot ? Math.abs(shoelaceArea(plotRectUtm)) : bestPieceArea
            ).toFixed(2);

            survivingPlots.push({
              ic,
              ir,
              ringUtm: finalRingUtm,
              areaSqM: finalAreaSqM,
              nooca: isFullPlot ? 'dhammaystiran' : 'half',
            });
          }
        }

        if (survivingPlots.length === 0) continue;

        const blockClipOut = intersectPolygonWithTriangulatedBoundary(
          ensureCCW(blockRectUtm),
          boundaryTriangles
        );
        const blockPieces = blockClipOut.insideRingsUtm;
        let bestBlockRing = blockRectUtm;
        if (blockPieces.length > 0) {
          let maxBA = 0;
          for (const bp of blockPieces) {
            const ba = Math.abs(shoelaceArea(bp));
            if (ba > maxBA && bp.length >= 3) {
              maxBA = ba;
              bestBlockRing = bp;
            }
          }
        }

        const centerPt = fromUV(bU0 + L / 2, bV0 + W / 2);
        rawBlocks.push({
          ci,
          rj,
          centerEast: centerPt[0],
          centerNorth: centerPt[1],
          blockRingUtm: bestBlockRing,
          clippedPlots: survivingPlots,
        });
      }
    }
  }

  if (rawBlocks.length === 0) {
    return {
      ok: false,
      errorSomali:
        'Gudaha xuduudka beerta lagama samayn karin wax plots ah. Fadlan hubi cabbirka xuduudka iyo cabbirka plot-ka.',
    };
  }

  // Assign real 1-based Column (C: West -> East) & Row (R: North -> South) coordinates
  const uniqueCis = Array.from(new Set(rawBlocks.map((b) => b.ci))).sort((a, b) => a - b);
  const uniqueRjs = Array.from(new Set(rawBlocks.map((b) => b.rj))).sort((a, b) => b - a);

  const enrichedRawBlocks = rawBlocks
    .map((blk) => {
      const C = Math.max(1, uniqueCis.indexOf(blk.ci) + 1);
      const R = Math.max(1, uniqueRjs.indexOf(blk.rj) + 1);
      return { ...blk, C, R };
    })
    .sort((a, b) => a.R - b.R || a.C - b.C);

  const prebuiltBlocks: PrebuiltGeoJsonSubdivision['blocks'] = [];
  const prebuiltPlots: PrebuiltGeoJsonSubdivision['plots'] = [];

  let globalPlotNumber = 0;
  let fullPlotsCount = 0;
  let halfPlotsCount = 0;
  let totalPlotsAreaSqM = 0;

  enrichedRawBlocks.forEach((blk) => {
    const blockSeqName = `C${blk.C}-R${blk.R}`;
    const blockRingLonLat = blk.blockRingUtm.map(inv);
    const blockAreaSqM = +Math.abs(shoelaceArea(blk.blockRingUtm)).toFixed(2);

    prebuiltBlocks.push({
      id: blockSeqName,
      R: blk.R,
      C: blk.C,
      ringLonLat: blockRingLonLat,
      rawProperties: {
        block: blockSeqName,
        C: blk.C,
        R: blk.R,
        dherer_m: +Math.max(L, W).toFixed(2),
        ballac_m: +Math.min(L, W).toFixed(2),
        area_m2: blockAreaSqM,
        bearing_deg: appliedBearingDeg,
        waddo_m: roadM,
      },
    });

    const sortedPlots = [...blk.clippedPlots].sort(
      (a, b) => (a.pno && b.pno ? a.pno - b.pno : b.ir - a.ir || a.ic - b.ic)
    );
    const usedIdsInBlock = new Set<string>();

    for (const pl of sortedPlots) {
      globalPlotNumber += 1;
      let plotId = pl.pno
        ? `${blockSeqName}-P${String(pl.pno).padStart(2, '0')}`
        : `${blockSeqName}-P${String(globalPlotNumber).padStart(3, '0')}`;
      if (usedIdsInBlock.has(plotId)) {
        plotId = `${plotId}B`;
      }
      usedIdsInBlock.add(plotId);

      const pctInside = Math.min(100, +((pl.areaSqM / nominalPlotArea) * 100).toFixed(1));

      if (pl.nooca === 'dhammaystiran') {
        fullPlotsCount += 1;
      } else {
        halfPlotsCount += 1;
      }
      totalPlotsAreaSqM += pl.areaSqM;

      prebuiltPlots.push({
        id: plotId,
        blockId: blockSeqName,
        no: globalPlotNumber,
        ringLonLat: pl.ringUtm.map(inv),
        rawProperties: {
          plot_no: globalPlotNumber,
          ...(pl.pno !== undefined ? { booska_block: pl.pno } : {}),
          ...(pl.cabbirka ? { cabbirka: pl.cabbirka } : {}),
          block: blockSeqName,
          nooca: pl.nooca,
          area_m2: pl.areaSqM,
          goostay: pl.nooca === 'half' ? 1 : 0,
          pct_gudaha: pl.nooca === 'dhammaystiran' ? 100 : pctInside,
          waddo_m: roadM,
          bearing_deg: appliedBearingDeg,
        },
      });
    }
  });

  totalPlotsAreaSqM = +totalPlotsAreaSqM.toFixed(2);
  const boundaryAreaSqM = +Math.abs(shoelaceArea(boundaryCCW)).toFixed(2);

  const recognizedFiles: NashqadFileRecognitionItem[] = [
    {
      fileName: input.boundaryFileName,
      role: 'boundary',
      featureCount: bndPolysWgs.length,
      recognizedBy: 'manual',
    },
  ];
  if (
    input.sampleBlockMode === 'file' &&
    input.sampleBlockFileName &&
    input.sampleBlockFileName !== input.boundaryFileName &&
    samplePolysWgs
  ) {
    recognizedFiles.push({
      fileName: input.sampleBlockFileName,
      role: 'blocks',
      featureCount: samplePolysWgs.length,
      recognizedBy: 'manual',
    });
  }

  const sampleFileCleanLabel =
    input.sampleBlockFileName ||
    (sampleRingLonLatUsed ? 'Block Tusaale' : `${W.toFixed(1)}m × ${L.toFixed(1)}m`);

  const sampleBlockAlignment: SampleBlockAlignmentInfo | null =
    naturalSampleFr && sampleRingLonLatUsed
      ? buildSampleBlockAlignmentInfo({
          sampleFileName: sampleFileCleanLabel,
          sampleRingLonLat: sampleRingLonLatUsed,
          sampleFrame: naturalSampleFr,
          appliedLongAxisUtm,
          appliedWidthAxisUtm,
          appliedLengthM: Math.max(L, W),
          appliedWidthM: Math.min(L, W),
          isAlignedToExactSample: forceExactSample || (matchSampleLength && matchSampleWidth),
          axesSwapped: swapSampleAxes,
        })
      : null;

  const summary: NashqadWorkflowSummary = {
    mode: 'samee_nashqad',
    createdAt: new Date().toISOString(),
    recognizedFiles,
    missingFileMessages: [],
    blocksCount: prebuiltBlocks.length,
    fullPlotsCount,
    halfPlotsCount,
    totalPlotsAreaSqM,
    boundaryAreaSqM,
    standardPlotAreaSqM: +nominalPlotArea.toFixed(2),
    widthBearingDeg: +appliedBearingDeg.toFixed(1),
    sampleBlockAlignment,
  };

  const boundaryLonLat = boundaryCCW.map(inv);
  const boundaryItem: ParsedGeoItem = {
    name: input.boundaryFileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Xuduudka Beerta',
    type: 'Polygon',
    coords: boundaryLonLat,
  };

  const sampleCandidatesList: SampleBlockCandidate[] = sampleRingLonLatUsed
    ? [
        {
          label: `${sampleFileCleanLabel} (${naturalSampleFr ? `${naturalSampleFr.long.toFixed(1)}×${naturalSampleFr.short.toFixed(1)}m` : ''})`,
          ring: sampleRingLonLatUsed,
        },
      ]
    : [];

  const preservedSpecialRoads =
    input.previousState?.specialRoads || input.previousState?.params?.specialRoads || [];

  const nextParams: SubdivisionParams = {
    ...(input.previousState?.params || DEFAULT_SUBDIVISION_PARAMS),
    L: +Math.max(L, W).toFixed(2),
    W: +Math.min(L, W).toFixed(2),
    pw: +actualPlotW.toFixed(2),
    pd: +actualPlotD.toFixed(2),
    rU: roadM,
    rV: roadM,
    rot: 0,
    swap: swapSampleAxes,
    su: 0,
    sv: 0,
    specialRoads: preservedSpecialRoads,
  };

  const base = createEmptyLandSubdivisionState();
  const nextState: LandSubdivisionState = {
    ...base,
    boundaryItems: [boundaryItem],
    boundaryFileName: input.boundaryFileName,
    selectedBoundaryIndex: 0,
    sampleCustom: Boolean(sampleRingLonLatUsed),
    sampleCandidates: sampleCandidatesList,
    selectedSampleIndex: sampleCandidatesList.length > 0 ? 0 : -1,
    sampleFileName:
      sampleRingLonLatUsed && input.sampleBlockFileName
        ? `${input.sampleBlockFileName} (${appliedBearingDeg}°)`
        : `${W.toFixed(1)}m × ${L.toFixed(1)}m (${appliedBearingDeg}°)`,
    specialRoads: preservedSpecialRoads,
    params: nextParams,
    prebuiltSubdivision: {
      sourceFileName: input.boundaryFileName,
      detectedCrs: `EPSG:${epsg}`,
      boundaryRingLonLat: boundaryLonLat,
      blocks: prebuiltBlocks,
      plots: prebuiltPlots,
      validationWarnings: [],
      sampleBlockAlignment,
    },
    nashqadSummary: summary,
    auditHistory: [
      createAuditEntry(
        'geojson_import',
        forceExactSample
          ? `Blocks-ka oo dhan waxaa la waafajiyey Block Tusaale (${L.toFixed(1)}×${W.toFixed(1)}m, Bearing ${appliedBearingDeg}°${swapSampleAxes ? ', 90° la wareejiyey' : ''}): ${prebuiltBlocks.length} Block, ${fullPlotsCount} Plot dhammaystiran, ${halfPlotsCount} Half plot.`
          : useAuto90x48Rule
          ? `Nashqad toos ah 90×48m (Waddo 15m afarta dhinac, Plot 18×24m, Half 18×12m & 9×24m): ${prebuiltBlocks.length} Block, ${fullPlotsCount} Plot dhammaystiran, ${halfPlotsCount} Half plot (${totalPlotsAreaSqM.toLocaleString()} m²).`
          : `Nashqad toos ah waa la sameeyey (Bearing ${appliedBearingDeg}°): ${prebuiltBlocks.length} Block, ${fullPlotsCount} Plot dhammaystiran, ${halfPlotsCount} Half plot (${totalPlotsAreaSqM.toLocaleString()} m²).`
      ),
      ...(input.previousState?.auditHistory || []).slice(0, 49),
    ],
  };

  return { ok: true, nextState, summary };
}

function inferNamedCategoryFromFileName(fileName: string): string | null {
  const clean = fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '').toLowerCase();
  if (clean.includes('danguud')) return 'Danguud';
  if (clean.includes('tacab')) return 'Tacab';
  if (clean.includes('milgo')) return 'Milgo';
  if (clean.includes('ina_muuse') || clean.includes('inamuuse') || clean.includes('ina muuse')) {
    return 'Ina Muuse';
  }
  if (clean.includes('cwahaab') || clean.includes('cabdiwahaab')) return 'CWAHAAB';
  if (clean.includes('shafool')) return 'Shafool';
  if (clean.includes('xamse')) return 'Xamse Mubaarig';
  if (clean.includes('culimo')) return 'Culimo';
  if (/\bxaq\b|_xaq|xaq_/.test(clean) || clean === 'xaq') return 'Xaq';
  return null;
}

function classifyRoleFromFileNameAndProps(
  fileName: string,
  polygons: ExtractedPolygonFeature[],
  lines: ExtractedLineFeature[],
  points: ExtractedPointFeature[]
): Exclude<NashqadFileRole, 'ignore' | 'unknown'> | null {
  const lower = fileName.toLowerCase();

  // 1. Explicit filename keywords (supports 20+ separate QGIS layer files cleanly!)
  if (/xuduud|boundary|perimeter|beer_xuduud|soohdin|01_xuduud/.test(lower)) {
    return 'boundary';
  }
  if (/doox|wadi|stream|river|tog|kanaal|canal|05_doox/.test(lower) && !/plot/.test(lower)) {
    return 'wadis';
  }
  if (
    (/aag|special_area|masjid|ceel|dugsi|xabaal|waqf|wakf/.test(lower) && !/plot/.test(lower)) &&
    polygons.length > 0
  ) {
    return 'special_area';
  }
  if (/waddo|wado|road|(?:^|[^a-z])jid(?:ka|adka|$|[^a-z])|street|highway|04_waddo/.test(lower)) {
    return 'roads';
  }
  if (
    (/plot|parcel|kood|half|qayb|03_plot/.test(lower) ||
      inferNamedCategoryFromFileName(fileName) !== null) &&
    !/block_only/.test(lower) &&
    polygons.length > 0
  ) {
    return 'plots';
  }
  if (/block|bulook|blk|tusaale|sample|02_block/.test(lower) && polygons.length > 0) {
    return 'blocks';
  }
  if (
    /dhibic|point|landmark|contour|elevation|tree|geed|gate|albaab|tuulo|magaalo/.test(lower) ||
    (polygons.length === 0 && lines.length === 0 && points.length > 0)
  ) {
    return 'extra_layer';
  }

  // 2. Inspect feature properties when filename is generic (e.g. export_12.geojson)
  if (polygons.length > 0) {
    const sampleProps = polygons[0].properties || {};
    const keysLower = Object.keys(sampleProps).map((k) => k.toLowerCase());
    if (
      keysLower.some((k) =>
        ['plot_id', 'plot_no', 'plotno', 'goostay', 'pct_gudaha', 'nooca', 'calaamad'].includes(k)
      )
    ) {
      return 'plots';
    }
    if (
      keysLower.some((k) => ['block_id', 'blk_id'].includes(k)) &&
      !keysLower.some((k) => k.includes('plot'))
    ) {
      return 'blocks';
    }
  }

  return null;
}

/**
 * WORKFLOW 2 STEP A: Inspect & classify 1, 2, 3, or 20+ simultaneous GeoJSON files!
 * 1) Case-insensitive filename & attribute recognition (allows multiple plot/block/wadi/road/special/extra files!)
 * 2) Geometry & metric area heuristics (single/largest polygon = boundary, intermediate = blocks, small/numerous = plots, lines = wadis/roads, points = extra_layer)
 * 3) Marks any remaining truly ambiguous files as `'unknown'` so UI displays `<select>` manual picker.
 */
export function inspectAndClassifyNashqadBeerFiles(
  rawFiles: { fileName: string; fileText: string }[]
): InspectNashqadFilesResult {
  if (!rawFiles || rawFiles.length === 0) {
    return {
      ok: false,
      errorSomali: 'Fadlan dooro ugu yaraan hal fayl oo GeoJSON ah.',
    };
  }

  const parsedEntries: {
    fileName: string;
    rawJson: unknown;
    polygons: ExtractedPolygonFeature[];
    lines: ExtractedLineFeature[];
    points: ExtractedPointFeature[];
  }[] = [];

  for (const rf of rawFiles) {
    const p = parseGeoJsonMultiGeometry(rf.fileText, rf.fileName);
    if (!p.ok) return p;

    const totalGeom = p.polygons.length + p.lines.length + p.points.length;
    if (totalGeom === 0 && rawFiles.length === 1) {
      return {
        ok: false,
        errorSomali: `Faylka "${rf.fileName}" lagama helin wax geometry GeoJSON sax ah.`,
      };
    }

    parsedEntries.push({
      fileName: rf.fileName,
      rawJson: p.rawJson,
      polygons: p.polygons,
      lines: p.lines,
      points: p.points,
    });
  }

  // Unify ALL uploaded files (even 20+ files!) into shared WGS84 + UTM reference frame
  const unifiedWgs = unifyMultiGeoJsonCollectionsToWgs84(parsedEntries);
  const allPts: Point2D[] = [];
  for (const u of unifiedWgs) {
    u.polygons.forEach((p) => p.ringRaw.forEach((pt) => allPts.push(pt)));
    u.lines.forEach((l) => l.coordsRaw.forEach((pt) => allPts.push(pt)));
    u.points.forEach((pt) => allPts.push(pt.coordRaw));
  }

  if (allPts.length === 0) {
    return {
      ok: false,
      errorSomali: 'Faylasha la doortay lagama helin wax coordinate GeoJSON sax ah.',
    };
  }

  const { fwd } = buildUtmProjectorsFromLonLat(allPts);

  const inspected: InspectedNashqadFile[] = parsedEntries.map((entry, idx) => {
    const u = unifiedWgs[idx];
    const polysWgs = u.polygons.slice();
    const linesWgs = u.lines.slice();
    const pointsWgs = u.points.slice();

    // If a file has no polygons but has a closed LineString (first == last, >= 4 pts), also treat as candidate polygon if needed
    if (polysWgs.length === 0 && linesWgs.length === 1 && linesWgs[0].coordsRaw.length >= 4) {
      const lc = linesWgs[0].coordsRaw;
      const dClose = Math.hypot(
        fwd(lc[0])[0] - fwd(lc[lc.length - 1])[0],
        fwd(lc[0])[1] - fwd(lc[lc.length - 1])[1]
      );
      if (dClose < 5) {
        const ring = stripClosingDuplicate(lc);
        if (ring.length >= 3) {
          polysWgs.push({ ringRaw: ring, properties: linesWgs[0].properties });
        }
      }
    }

    let sumArea = 0;
    let maxArea = 0;
    for (const poly of polysWgs) {
      const a = Math.abs(shoelaceArea(poly.ringRaw.map(fwd)));
      sumArea += a;
      if (a > maxArea) maxArea = a;
    }
    const avgArea = polysWgs.length > 0 ? sumArea / polysWgs.length : 0;
    const totalCount = u.polygons.length + u.lines.length + u.points.length;

    return {
      id: `file_${idx}_${entry.fileName}`,
      fileName: entry.fileName,
      rawJson: entry.rawJson,
      polygons: polysWgs,
      lines: linesWgs,
      points: pointsWgs,
      featureCount: Math.max(totalCount, polysWgs.length),
      rawAvgArea: avgArea,
      rawMaxArea: maxArea,
      detectedRole: totalCount === 0 && polysWgs.length === 0 ? 'ignore' : 'unknown',
      recognizedBy: 'filename',
    };
  });

  // Pass 1: Filename & attribute recognition (supports UNLIMITED files per role for 20+ file batches!)
  for (const item of inspected) {
    if (item.detectedRole === 'ignore') continue;
    const byNameOrProp = classifyRoleFromFileNameAndProps(
      item.fileName,
      item.polygons,
      item.lines,
      item.points
    );
    if (byNameOrProp) {
      item.detectedRole = byNameOrProp;
      item.recognizedBy = 'filename';
    }
  }

  const hasRole = (r: NashqadFileRole) => inspected.some((it) => it.detectedRole === r);

  // Pass 2: Geometry & metric-scale heuristics for files whose names were unclear
  const remaining = inspected.filter((it) => it.detectedRole === 'unknown');
  if (remaining.length > 0) {
    // 2a. Pure Line or Point files without explicit names
    for (const item of remaining) {
      if (item.polygons.length === 0 && item.lines.length > 0) {
        item.detectedRole = 'wadis';
        item.recognizedBy = 'geometry';
      } else if (item.polygons.length === 0 && item.points.length > 0) {
        item.detectedRole = 'extra_layer';
        item.recognizedBy = 'geometry';
      }
    }

    const polyRemaining = inspected.filter(
      (it) => it.detectedRole === 'unknown' && it.polygons.length > 0
    );

    // 2b. Boundary: single polygon OR largest outer polygon when boundary not yet assigned
    if (!hasRole('boundary') && polyRemaining.length > 0) {
      const singlePolyFiles = polyRemaining
        .filter((it) => it.polygons.length === 1)
        .sort((a, b) => b.rawMaxArea - a.rawMaxArea);

      if (
        (singlePolyFiles.length === 1 &&
          (polyRemaining.length >= 2 || singlePolyFiles[0].rawMaxArea > 12000)) ||
        (singlePolyFiles.length > 1 &&
          polyRemaining.length >= 2 &&
          singlePolyFiles[0].rawMaxArea > singlePolyFiles[1].rawMaxArea * 2.0)
      ) {
        singlePolyFiles[0].detectedRole = 'boundary';
        singlePolyFiles[0].recognizedBy = 'geometry';
      } else if (polyRemaining.length >= 2) {
        const byLargestArea = [...polyRemaining].sort((a, b) => b.rawAvgArea - a.rawAvgArea);
        if (byLargestArea[0].rawAvgArea > byLargestArea[1].rawAvgArea * 2.2) {
          byLargestArea[0].detectedRole = 'boundary';
          byLargestArea[0].recognizedBy = 'geometry';
        }
      }
    }

    // 2c. Re-check unassigned polygon files
    const stillUnassigned = inspected.filter(
      (it) => it.detectedRole === 'unknown' && it.polygons.length > 0
    );

    if (
      stillUnassigned.length === 2 &&
      !hasRole('blocks') &&
      !hasRole('plots') &&
      inspected.length <= 4
    ) {
      // Classic 2-or-3 generic file upload: fewer features / larger area = blocks; most features = plots
      const sorted = [...stillUnassigned].sort(
        (a, b) => a.featureCount - b.featureCount || b.rawAvgArea - a.rawAvgArea
      );
      if (
        sorted[1].featureCount > sorted[0].featureCount ||
        sorted[0].rawAvgArea > sorted[1].rawAvgArea * 1.4
      ) {
        sorted[0].detectedRole = 'blocks';
        sorted[0].recognizedBy = 'geometry';
        sorted[1].detectedRole = 'plots';
        sorted[1].recognizedBy = 'geometry';
      }
    } else if (stillUnassigned.length === 1 && inspected.length <= 3) {
      const only = stillUnassigned[0];
      if (!hasRole('plots') && hasRole('boundary') && hasRole('blocks')) {
        only.detectedRole = 'plots';
        only.recognizedBy = 'geometry';
      } else if (!hasRole('blocks') && hasRole('boundary') && hasRole('plots')) {
        only.detectedRole = 'blocks';
        only.recognizedBy = 'geometry';
      } else if (!hasRole('boundary') && hasRole('blocks') && hasRole('plots')) {
        only.detectedRole = 'boundary';
        only.recognizedBy = 'geometry';
      } else if (!hasRole('plots') && only.featureCount >= 20 && only.rawAvgArea < 2500) {
        only.detectedRole = 'plots';
        only.recognizedBy = 'geometry';
      } else if (
        !hasRole('blocks') &&
        !hasRole('plots') &&
        hasRole('boundary') &&
        only.polygons.length >= 1 &&
        only.polygons.length <= 5 &&
        only.rawAvgArea >= 400
      ) {
        only.detectedRole = 'blocks';
        only.recognizedBy = 'geometry';
      }
    } else if (stillUnassigned.length > 0 && inspected.length >= 4) {
      // Multi-file (4 to 50+ GeoJSON files!) metric area classification so 20+ file batches auto-classify seamlessly
      for (const item of stillUnassigned) {
        if (item.rawAvgArea >= 35 && item.rawAvgArea <= 1400) {
          item.detectedRole = 'plots';
          item.recognizedBy = 'geometry';
        } else if (item.rawAvgArea > 1400 && item.rawAvgArea <= 30000) {
          item.detectedRole = 'blocks';
          item.recognizedBy = 'geometry';
        } else if (!hasRole('boundary') && item.rawMaxArea > 30000) {
          item.detectedRole = 'boundary';
          item.recognizedBy = 'geometry';
        } else {
          item.detectedRole = 'extra_layer';
          item.recognizedBy = 'geometry';
        }
      }
    }
  }

  const needsManualSelection = inspected.some((it) => it.detectedRole === 'unknown');
  return {
    ok: true,
    files: inspected,
    needsManualSelection,
  };
}

function detectExplicitPlotNooca(props: Record<string, unknown>): 'dhammaystiran' | 'half' | null {
  const noocaVal =
    props.nooca ??
    props.Nooca ??
    props.NOOCA ??
    props.type ??
    props.Type ??
    props.TYPE ??
    props.status ??
    props.Status;

  if (noocaVal !== undefined && noocaVal !== null && String(noocaVal).trim() !== '') {
    const s = String(noocaVal).trim().toLowerCase();
    if (
      s === 'half' ||
      s.includes('half') ||
      s.includes('qayb') ||
      s.includes('partial') ||
      s.includes("go'an")
    ) {
      return 'half';
    }
    if (
      s === 'dhammaystiran' ||
      s === 'dhamaystiran' ||
      s === 'buuxa' ||
      s === 'full' ||
      s === 'complete'
    ) {
      return 'dhammaystiran';
    }
  }

  const halfFlag = props.half ?? props.Half ?? props.is_half ?? props.goostay ?? props.Goostay;
  if (halfFlag !== undefined && halfFlag !== null && String(halfFlag).trim() !== '') {
    const hs = String(halfFlag).trim().toLowerCase();
    if (
      halfFlag === true ||
      Number(halfFlag) === 1 ||
      hs === 'true' ||
      hs === 'yes' ||
      hs === 'haa'
    ) {
      return 'half';
    }
    if (
      halfFlag === false ||
      Number(halfFlag) === 0 ||
      hs === 'false' ||
      hs === 'no' ||
      hs === 'maya'
    ) {
      return 'dhammaystiran';
    }
  }

  return null;
}

function geoItemFingerprint(item: ParsedGeoItem): string {
  const first = item.coords[0];
  const last = item.coords[item.coords.length - 1];
  const fx = first ? first[0].toFixed(5) : '0';
  const fy = first ? first[1].toFixed(5) : '0';
  const lx = last ? last[0].toFixed(5) : '0';
  const ly = last ? last[1].toFixed(5) : '0';
  return `${item.type}:${item.coords.length}:${fx},${fy}:${lx},${ly}`;
}

function mergeUniqueParsedGeoItems(
  existing: ParsedGeoItem[] | undefined,
  incoming: ParsedGeoItem[]
): ParsedGeoItem[] {
  const prev = Array.isArray(existing) ? existing : [];
  if (prev.length === 0) return incoming;
  if (incoming.length === 0) return prev;
  const seen = new Set(prev.map(geoItemFingerprint));
  const merged = [...prev];
  incoming.forEach((item) => {
    const fp = geoItemFingerprint(item);
    if (!seen.has(fp)) {
      seen.add(fp);
      merged.push(item);
    }
  });
  return merged;
}

function mergeUniqueWadiLinesLonLat(
  existing: PrebuiltGeoJsonSubdivision['wadiLinesLonLat'] | undefined,
  incoming: NonNullable<PrebuiltGeoJsonSubdivision['wadiLinesLonLat']>
): NonNullable<PrebuiltGeoJsonSubdivision['wadiLinesLonLat']> {
  const prev = Array.isArray(existing) ? existing : [];
  if (prev.length === 0) return incoming;
  if (incoming.length === 0) return prev;
  const fpOf = (w: { coords: Point2D[] }) => {
    const f = w.coords[0];
    const l = w.coords[w.coords.length - 1];
    return `${w.coords.length}:${f ? f[0].toFixed(5) : '0'},${f ? f[1].toFixed(5) : '0'}:${l ? l[0].toFixed(5) : '0'},${l ? l[1].toFixed(5) : '0'}`;
  };
  const seen = new Set(prev.map(fpOf));
  const merged = [...prev];
  incoming.forEach((w) => {
    const fp = fpOf(w);
    if (!seen.has(fp)) {
      seen.add(fp);
      merged.push(w);
    }
  });
  return merged;
}

function mergeExtraOverlayLayers(
  existing: ExtraGeoJsonOverlayLayer[] | undefined,
  incoming: ExtraGeoJsonOverlayLayer[]
): ExtraGeoJsonOverlayLayer[] {
  const prev = Array.isArray(existing) ? existing : [];
  if (prev.length === 0) return incoming;
  if (incoming.length === 0) return prev;
  const merged = [...prev];
  const usedIds = new Set(prev.map((l) => l.id));
  const fpOf = (l: ExtraGeoJsonOverlayLayer) => {
    const firstPoly = l.polygonsLonLat[0]?.ring[0];
    const firstLine = l.linesLonLat[0]?.coords[0];
    const firstPt = l.pointsLonLat[0]?.coord;
    const anchor = firstPoly || firstLine || firstPt;
    return `${l.name.toLowerCase()}:${l.featureCount}:${anchor ? `${anchor[0].toFixed(5)},${anchor[1].toFixed(5)}` : 'none'}`;
  };
  const seenFps = new Set(prev.map(fpOf));
  incoming.forEach((layer, idx) => {
    const fp = fpOf(layer);
    if (seenFps.has(fp)) return;
    seenFps.add(fp);
    let nextId = layer.id;
    while (usedIds.has(nextId)) {
      nextId = `${layer.id}_m${merged.length}_${idx}`;
    }
    usedIds.add(nextId);
    merged.push({
      ...layer,
      id: nextId,
      colorHex: EXTRA_LAYER_PALETTE[(prev.length + idx) % EXTRA_LAYER_PALETTE.length],
    });
  });
  return merged;
}

function mergeRecognizedFileLists(
  existing: NashqadFileRecognitionItem[] | undefined,
  incoming: NashqadFileRecognitionItem[]
): NashqadFileRecognitionItem[] {
  const prev = Array.isArray(existing) ? existing : [];
  if (prev.length === 0) return incoming;
  const seen = new Set(prev.map((r) => `${r.role}:${r.fileName.toLowerCase()}`));
  const merged = [...prev];
  incoming.forEach((r) => {
    const key = `${r.role}:${r.fileName.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(r);
    }
  });
  return merged;
}

function extractAncillaryLayersFromInspectedFiles(
  wadisFiles: InspectedNashqadFile[],
  roadsFiles: InspectedNashqadFile[],
  specialAreaFiles: InspectedNashqadFile[],
  extraLayerFiles: InspectedNashqadFile[]
) {
  const wadiItems: ParsedGeoItem[] = [];
  const wadiLinesLonLat: NonNullable<PrebuiltGeoJsonSubdivision['wadiLinesLonLat']> = [];
  wadisFiles.forEach((wf) => {
    const baseName = wf.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Dooxa';
    wf.lines.forEach((ln, idx) => {
      const label = String(ln.properties?.name ?? ln.properties?.Name ?? `${baseName} ${idx + 1}`);
      wadiItems.push({ name: label, type: 'Line', coords: ln.coordsRaw, rawProperties: ln.properties });
      wadiLinesLonLat.push({ name: label, coords: ln.coordsRaw, rawProperties: ln.properties });
    });
    wf.polygons.forEach((poly, idx) => {
      const label = String(poly.properties?.name ?? poly.properties?.Name ?? `${baseName} ${idx + 1}`);
      wadiItems.push({ name: label, type: 'Polygon', coords: poly.ringRaw, rawProperties: poly.properties });
      wadiLinesLonLat.push({
        name: label,
        coords: [...poly.ringRaw, poly.ringRaw[0]],
        rawProperties: poly.properties,
      });
    });
  });

  const roadItems: ParsedGeoItem[] = [];
  roadsFiles.forEach((rf) => {
    const baseName = rf.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Waddo';
    rf.lines.forEach((ln, idx) => {
      roadItems.push({
        name: String(ln.properties?.name ?? ln.properties?.Name ?? `${baseName} ${idx + 1}`),
        type: 'Line',
        coords: ln.coordsRaw,
        rawProperties: ln.properties,
      });
    });
    rf.polygons.forEach((poly, idx) => {
      roadItems.push({
        name: String(poly.properties?.name ?? poly.properties?.Name ?? `${baseName} ${idx + 1}`),
        type: 'Polygon',
        coords: poly.ringRaw,
        rawProperties: poly.properties,
      });
    });
  });

  const specialAreaItems: ParsedGeoItem[] = [];
  specialAreaFiles.forEach((sf) => {
    const baseName = sf.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Aag Gaar Ah';
    sf.polygons.forEach((poly, idx) => {
      specialAreaItems.push({
        name: String(
          poly.properties?.name ??
            poly.properties?.Name ??
            poly.properties?.magaca ??
            (sf.polygons.length === 1 ? baseName : `${baseName} ${idx + 1}`)
        ),
        type: 'Polygon',
        coords: poly.ringRaw,
        rawProperties: poly.properties,
      });
    });
  });

  const extraOverlayLayers: ExtraGeoJsonOverlayLayer[] = extraLayerFiles.map((ef, idx) => {
    const cleanTitle = ef.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || `Lakab ${idx + 1}`;
    const getFeatLabel = (props: Record<string, unknown>) => {
      const v = props.name ?? props.Name ?? props.magaca ?? props.label ?? props.id ?? props.ID;
      return v !== undefined && v !== null && String(v).trim() !== ''
        ? `${cleanTitle}: ${String(v).trim()}`
        : cleanTitle;
    };
    return {
      id: ef.id,
      name: cleanTitle,
      colorHex: EXTRA_LAYER_PALETTE[idx % EXTRA_LAYER_PALETTE.length],
      featureCount: ef.featureCount,
      polygonsLonLat: ef.polygons.map((p) => ({ ring: p.ringRaw, label: getFeatLabel(p.properties) })),
      linesLonLat: ef.lines.map((l) => ({ coords: l.coordsRaw, label: getFeatLabel(l.properties) })),
      pointsLonLat: ef.points.map((pt) => ({ coord: pt.coordRaw, label: getFeatLabel(pt.properties) })),
    };
  });

  return { wadiItems, wadiLinesLonLat, roadItems, specialAreaItems, extraOverlayLayers };
}

/**
 * WORKFLOW 2 STEP B: Builds unified `LandSubdivisionState` & report summary from 1 to 20+ classified files.
 * Merges boundary, blocks, plots, wadis/streams, roads, special areas, and extra GIS overlay layers cleanly
 * into the active project's previousState without wiping existing layers.
 * Gracefully handles missing core layers (e.g., `"blocks.geojson lama helin"`).
 */
export function buildNashqadBeerState(
  inspectedFiles: InspectedNashqadFile[],
  previousState?: LandSubdivisionState
): BuildNashqadBeerResult {
  const activeFiles = inspectedFiles.filter(
    (f) => f.detectedRole !== 'ignore' && f.detectedRole !== 'unknown'
  );

  if (activeFiles.length === 0) {
    return {
      ok: false,
      errorSomali: 'Fadlan u dooro ugu yaraan hal fayl noociisa (Xuduudka, Blocks, ama Plots).',
    };
  }

  const boundaryFiles = activeFiles.filter((f) => f.detectedRole === 'boundary');
  const blocksFiles = activeFiles.filter((f) => f.detectedRole === 'blocks');
  const plotsFiles = activeFiles.filter((f) => f.detectedRole === 'plots');
  const wadisFiles = activeFiles.filter((f) => f.detectedRole === 'wadis');
  const roadsFiles = activeFiles.filter((f) => f.detectedRole === 'roads');
  const specialAreaFiles = activeFiles.filter((f) => f.detectedRole === 'special_area');
  const extraLayerFiles = activeFiles.filter((f) => f.detectedRole === 'extra_layer');

  // AUTOMATIC SUBDIVISION WHEN ONLY BOUNDARY + SAMPLE BLOCK GEOJSON ARE UPLOADED (NO PLOTS FILE NEEDED!)
  const hasBoundaryPlusSampleBlockPair =
    plotsFiles.length === 0 &&
    boundaryFiles.length >= 1 &&
    ((blocksFiles.length === 1 &&
      blocksFiles[0].polygons.length >= 1 &&
      blocksFiles[0].polygons.length <= 2) ||
      (blocksFiles.length === 0 && boundaryFiles[0].polygons.length >= 2));

  if (hasBoundaryPlusSampleBlockPair) {
    const toWgsFeatureCollectionText = (polys: ExtractedPolygonFeature[]): string =>
      JSON.stringify({
        type: 'FeatureCollection',
        features: polys.map((p) => {
          const closedRing =
            p.ringRaw.length >= 3 ? [...p.ringRaw, p.ringRaw[0]] : p.ringRaw;
          return {
            type: 'Feature',
            properties: p.properties || {},
            geometry: {
              type: 'Polygon',
              coordinates: [closedRing],
            },
          };
        }),
      });

    const bndFile = boundaryFiles[0];
    const smpFile = blocksFiles.length === 1 ? blocksFiles[0] : null;
    const autoSamee = runSameeNashqadWorkflow({
      boundaryFileName: bndFile.fileName,
      boundaryFileText: toWgsFeatureCollectionText(bndFile.polygons),
      sampleBlockMode: 'file',
      sampleBlockFileName: smpFile?.fileName,
      sampleBlockFileText: smpFile ? toWgsFeatureCollectionText(smpFile.polygons) : undefined,
      previousState,
    });

    if (autoSamee.ok) {
      // Preserve any accompanying wadis, roads, special areas, or extra overlay layers uploaded alongside!
      const wadiItems: ParsedGeoItem[] = [];
      const wadiLinesLonLat: NonNullable<PrebuiltGeoJsonSubdivision['wadiLinesLonLat']> = [];
      wadisFiles.forEach((wf) => {
        const baseName = wf.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Dooxa';
        wf.lines.forEach((ln, idx) => {
          const label = String(ln.properties?.name ?? ln.properties?.Name ?? `${baseName} ${idx + 1}`);
          wadiItems.push({ name: label, type: 'Line', coords: ln.coordsRaw, rawProperties: ln.properties });
          wadiLinesLonLat.push({ name: label, coords: ln.coordsRaw, rawProperties: ln.properties });
        });
        wf.polygons.forEach((poly, idx) => {
          const label = String(poly.properties?.name ?? poly.properties?.Name ?? `${baseName} ${idx + 1}`);
          wadiItems.push({ name: label, type: 'Polygon', coords: poly.ringRaw, rawProperties: poly.properties });
          wadiLinesLonLat.push({
            name: label,
            coords: [...poly.ringRaw, poly.ringRaw[0]],
            rawProperties: poly.properties,
          });
        });
      });

      const roadItems: ParsedGeoItem[] = [];
      roadsFiles.forEach((rf) => {
        const baseName = rf.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Waddo';
        rf.lines.forEach((ln, idx) => {
          roadItems.push({
            name: String(ln.properties?.name ?? ln.properties?.Name ?? `${baseName} ${idx + 1}`),
            type: 'Line',
            coords: ln.coordsRaw,
            rawProperties: ln.properties,
          });
        });
        rf.polygons.forEach((poly, idx) => {
          roadItems.push({
            name: String(poly.properties?.name ?? poly.properties?.Name ?? `${baseName} ${idx + 1}`),
            type: 'Polygon',
            coords: poly.ringRaw,
            rawProperties: poly.properties,
          });
        });
      });

      const specialAreaItems: ParsedGeoItem[] = [];
      specialAreaFiles.forEach((sf) => {
        const baseName = sf.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Aag Gaar Ah';
        sf.polygons.forEach((poly, idx) => {
          specialAreaItems.push({
            name: String(
              poly.properties?.name ??
                poly.properties?.Name ??
                poly.properties?.magaca ??
                (sf.polygons.length === 1 ? baseName : `${baseName} ${idx + 1}`)
            ),
            type: 'Polygon',
            coords: poly.ringRaw,
            rawProperties: poly.properties,
          });
        });
      });

      const extraOverlayLayers: ExtraGeoJsonOverlayLayer[] = extraLayerFiles.map((ef, idx) => {
        const cleanTitle = ef.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || `Lakab ${idx + 1}`;
        const getFeatLabel = (props: Record<string, unknown>) => {
          const v = props.name ?? props.Name ?? props.magaca ?? props.label ?? props.id ?? props.ID;
          return v !== undefined && v !== null && String(v).trim() !== ''
            ? `${cleanTitle}: ${String(v).trim()}`
            : cleanTitle;
        };
        return {
          id: ef.id,
          name: cleanTitle,
          colorHex: EXTRA_LAYER_PALETTE[idx % EXTRA_LAYER_PALETTE.length],
          featureCount: ef.featureCount,
          polygonsLonLat: ef.polygons.map((p) => ({ ring: p.ringRaw, label: getFeatLabel(p.properties) })),
          linesLonLat: ef.lines.map((l) => ({ coords: l.coordsRaw, label: getFeatLabel(l.properties) })),
          pointsLonLat: ef.points.map((pt) => ({ coord: pt.coordRaw, label: getFeatLabel(pt.properties) })),
        };
      });

      const allRecognized: NashqadFileRecognitionItem[] = mergeRecognizedFileLists(
        previousState?.nashqadSummary?.recognizedFiles,
        activeFiles.map((f) => ({
          fileName: f.fileName,
          role: f.detectedRole as NashqadFileRecognitionItem['role'],
          featureCount: f.featureCount,
          recognizedBy: f.recognizedBy,
        }))
      );

      const mergedSummary: NashqadWorkflowSummary = {
        ...autoSamee.summary,
        recognizedFiles: allRecognized,
        missingFileMessages: [],
      };

      const mergedSpecialAreas = mergeUniqueParsedGeoItems(
        previousState?.specialAreaItems,
        specialAreaItems
      );
      const mergedWadis = mergeUniqueParsedGeoItems(previousState?.wadiItems, wadiItems);
      const mergedRoads = mergeUniqueParsedGeoItems(previousState?.roadItems, roadItems);
      const mergedExtras = mergeExtraOverlayLayers(
        previousState?.extraOverlayLayers,
        extraOverlayLayers
      );
      const mergedWadiLonLat = mergeUniqueWadiLinesLonLat(
        previousState?.prebuiltSubdivision?.wadiLinesLonLat,
        wadiLinesLonLat
      );

      const mergedNextState: LandSubdivisionState = {
        ...autoSamee.nextState,
        specialAreaItems:
          mergedSpecialAreas.length > 0 ? mergedSpecialAreas : autoSamee.nextState.specialAreaItems,
        specialAreaFileName:
          specialAreaFiles.length > 0
            ? [previousState?.specialAreaFileName, ...specialAreaFiles.map((f) => f.fileName)]
                .filter((s) => s && !s.startsWith('GeoJSON polygon'))
                .join(', ')
            : autoSamee.nextState.specialAreaFileName,
        wadiItems: mergedWadis.length > 0 ? mergedWadis : autoSamee.nextState.wadiItems,
        wadiFileName:
          wadisFiles.length > 0
            ? [previousState?.wadiFileName, ...wadisFiles.map((f) => f.fileName)]
                .filter(Boolean)
                .join(', ')
            : autoSamee.nextState.wadiFileName,
        roadItems: mergedRoads.length > 0 ? mergedRoads : autoSamee.nextState.roadItems,
        roadFileName:
          roadsFiles.length > 0
            ? [previousState?.roadFileName, ...roadsFiles.map((f) => f.fileName)]
                .filter(Boolean)
                .join(', ')
            : autoSamee.nextState.roadFileName,
        extraOverlayLayers:
          mergedExtras.length > 0 ? mergedExtras : autoSamee.nextState.extraOverlayLayers,
        prebuiltSubdivision: autoSamee.nextState.prebuiltSubdivision
          ? {
              ...autoSamee.nextState.prebuiltSubdivision,
              wadiLinesLonLat:
                mergedWadiLonLat.length > 0
                  ? mergedWadiLonLat
                  : autoSamee.nextState.prebuiltSubdivision.wadiLinesLonLat,
            }
          : autoSamee.nextState.prebuiltSubdivision,
        nashqadSummary: mergedSummary,
      };

      return { ok: true, nextState: mergedNextState, summary: mergedSummary };
    }
  }

  // If Active Project already holds a procedural subdivision (boundary + sample block, prebuiltSubdivision === null)
  // AND incoming files are purely ancillary layers (wadis, roads, special_area, extra_layer), merge cleanly without replacing procedural subdivision!
  if (
    previousState &&
    !previousState.prebuiltSubdivision &&
    previousState.boundaryItems.length > 0 &&
    boundaryFiles.length === 0 &&
    blocksFiles.length === 0 &&
    plotsFiles.length === 0
  ) {
    const ancillary = extractAncillaryLayersFromInspectedFiles(
      wadisFiles,
      roadsFiles,
      specialAreaFiles,
      extraLayerFiles
    );
    const mergedWadis = mergeUniqueParsedGeoItems(previousState.wadiItems, ancillary.wadiItems);
    const mergedRoads = mergeUniqueParsedGeoItems(previousState.roadItems, ancillary.roadItems);
    const mergedSpecialAreas = mergeUniqueParsedGeoItems(
      previousState.specialAreaItems,
      ancillary.specialAreaItems
    );
    const mergedExtras = mergeExtraOverlayLayers(
      previousState.extraOverlayLayers,
      ancillary.extraOverlayLayers
    );

    const activeBoundary =
      previousState.boundaryItems[previousState.selectedBoundaryIndex] ||
      previousState.boundaryItems[0];
    const activeSample =
      previousState.selectedSampleIndex >= 0
        ? previousState.sampleCandidates[previousState.selectedSampleIndex] || null
        : null;
    const recomputed = computeLandSubdivision(
      activeBoundary,
      activeSample,
      previousState.params,
      null,
      mergedSpecialAreas
    );
    const newRecognized: NashqadFileRecognitionItem[] = activeFiles.map((f) => ({
      fileName: f.fileName,
      role: f.detectedRole as NashqadFileRecognitionItem['role'],
      featureCount: f.featureCount,
      recognizedBy: f.recognizedBy,
    }));
    const mergedRecognized = mergeRecognizedFileLists(
      previousState.nashqadSummary?.recognizedFiles,
      newRecognized
    );

    const prevSum = previousState.nashqadSummary;
    const summary: NashqadWorkflowSummary = {
      mode: prevSum?.mode || 'soo_geli_nashqad',
      createdAt: new Date().toISOString(),
      recognizedFiles: mergedRecognized,
      missingFileMessages: prevSum?.missingFileMessages || [],
      blocksCount: recomputed ? recomputed.blocks.length : prevSum?.blocksCount || 0,
      fullPlotsCount: recomputed ? recomputed.plots.length : prevSum?.fullPlotsCount || 0,
      halfPlotsCount:
        recomputed?.halfPlotSummary?.validHalfPlotsCount ??
        recomputed?.htmlHalves?.length ??
        prevSum?.halfPlotsCount ??
        0,
      totalPlotsAreaSqM:
        recomputed
          ? +recomputed.plots
              .reduce((s, p) => s + (p.calculatedAreaSqM ?? previousState.params.pw * previousState.params.pd), 0)
              .toFixed(2)
          : prevSum?.totalPlotsAreaSqM || 0,
      boundaryAreaSqM: recomputed ? +recomputed.barea.toFixed(2) : prevSum?.boundaryAreaSqM || 0,
      standardPlotAreaSqM: prevSum?.standardPlotAreaSqM || 500,
      sampleBlockAlignment: prevSum?.sampleBlockAlignment || null,
      duplicateSkippedCount: 0,
    };

    const nextState: LandSubdivisionState = {
      ...previousState,
      wadiItems: mergedWadis,
      wadiFileName:
        wadisFiles.length > 0
          ? [previousState.wadiFileName, ...wadisFiles.map((f) => f.fileName)]
              .filter(Boolean)
              .join(', ')
          : previousState.wadiFileName,
      roadItems: mergedRoads,
      roadFileName:
        roadsFiles.length > 0
          ? [previousState.roadFileName, ...roadsFiles.map((f) => f.fileName)]
              .filter(Boolean)
              .join(', ')
          : previousState.roadFileName,
      specialAreaItems: mergedSpecialAreas,
      specialAreaFileName:
        specialAreaFiles.length > 0
          ? [previousState.specialAreaFileName, ...specialAreaFiles.map((f) => f.fileName)]
              .filter((s) => s && !s.startsWith('GeoJSON polygon'))
              .join(', ')
          : previousState.specialAreaFileName,
      extraOverlayLayers: mergedExtras,
      nashqadSummary: summary,
      auditHistory: [
        createAuditEntry(
          'geojson_import',
          `Lakabyo cusub (${activeFiles.length} fayl) ayaa lagu daray mashruuca furan iyadoo xogtii hore la ilaaliyey.`
        ),
        ...(previousState.auditHistory || []).slice(0, 49),
      ],
    };

    return { ok: true, nextState, summary };
  }

  const prevPrebuilt = previousState?.prebuiltSubdivision || null;
  const prevBoundaryItem =
    previousState?.boundaryItems?.[previousState.selectedBoundaryIndex] ||
    previousState?.boundaryItems?.[0] ||
    null;
  const hasExistingBoundary =
    boundaryFiles.length > 0 ||
    Boolean(prevBoundaryItem && prevBoundaryItem.coords.length >= 3) ||
    Boolean(prevPrebuilt?.boundaryRingLonLat && prevPrebuilt.boundaryRingLonLat.length >= 3);
  const hasExistingBlocks =
    blocksFiles.length > 0 || Boolean(prevPrebuilt && prevPrebuilt.blocks.length > 0);
  const hasExistingPlots =
    plotsFiles.length > 0 || Boolean(prevPrebuilt && prevPrebuilt.plots.length > 0);

  const missingFileMessages: string[] = [];
  if (!hasExistingBoundary) missingFileMessages.push('xuduudaha.geojson lama helin');
  if (!hasExistingBlocks) missingFileMessages.push('blocks.geojson lama helin');
  if (!hasExistingPlots) missingFileMessages.push('plots.geojson lama helin');

  // Collect all WGS84 coordinates across ALL active files (+ existing project geometry) for shared UTM projection
  const allPtsLonLat: Point2D[] = [];
  for (const f of activeFiles) {
    f.polygons.forEach((p) => p.ringRaw.forEach((pt) => allPtsLonLat.push(pt)));
    f.lines.forEach((l) => l.coordsRaw.forEach((pt) => allPtsLonLat.push(pt)));
    f.points.forEach((pt) => allPtsLonLat.push(pt.coordRaw));
  }
  if (prevPrebuilt) {
    prevPrebuilt.boundaryRingLonLat?.forEach((pt) => allPtsLonLat.push(pt));
    prevPrebuilt.blocks.forEach((b) => b.ringLonLat.forEach((pt) => allPtsLonLat.push(pt)));
    prevPrebuilt.plots.forEach((p) => p.ringLonLat.forEach((pt) => allPtsLonLat.push(pt)));
  } else if (prevBoundaryItem) {
    prevBoundaryItem.coords.forEach((pt) => allPtsLonLat.push(pt));
  }

  if (allPtsLonLat.length < 3) {
    return {
      ok: false,
      errorSomali: 'Xogta coordinate-ka ee faylashu kuma filna samaynta khariidad.',
    };
  }

  const { fwd, epsg } = buildUtmProjectorsFromLonLat(allPtsLonLat);

  // 1. Boundary Ring (use newly uploaded boundary or preserve existing Active Project boundary)
  let boundaryRingLonLat: Point2D[] | null = null;
  let boundaryAreaSqM = 0;

  if (boundaryFiles.length > 0) {
    let bestRing: Point2D[] | null = null;
    let bestArea = 0;
    for (const bf of boundaryFiles) {
      for (const poly of bf.polygons) {
        const a = Math.abs(shoelaceArea(poly.ringRaw.map(fwd)));
        if (a > bestArea) {
          bestArea = a;
          bestRing = poly.ringRaw;
        }
      }
      if (!bestRing && bf.lines.length > 0) {
        for (const ln of bf.lines) {
          const ring = stripClosingDuplicate(ln.coordsRaw);
          if (ring.length >= 3) {
            const a = Math.abs(shoelaceArea(ring.map(fwd)));
            if (a > bestArea) {
              bestArea = a;
              bestRing = ring;
            }
          }
        }
      }
    }
    if (bestRing && bestRing.length >= 3) {
      boundaryRingLonLat = bestRing;
      boundaryAreaSqM = +bestArea.toFixed(2);
    }
  } else if (prevPrebuilt?.boundaryRingLonLat && prevPrebuilt.boundaryRingLonLat.length >= 3) {
    boundaryRingLonLat = prevPrebuilt.boundaryRingLonLat;
    boundaryAreaSqM = +Math.abs(shoelaceArea(boundaryRingLonLat.map(fwd))).toFixed(2);
  } else if (prevBoundaryItem && prevBoundaryItem.coords.length >= 3) {
    boundaryRingLonLat = prevBoundaryItem.coords;
    boundaryAreaSqM = +Math.abs(shoelaceArea(boundaryRingLonLat.map(fwd))).toFixed(2);
  }

  const hasExplicitBoundaryRing =
    boundaryFiles.length > 0 ||
    Boolean(prevPrebuilt?.boundaryRingLonLat && prevPrebuilt.boundaryRingLonLat.length >= 3) ||
    Boolean(prevBoundaryItem && prevBoundaryItem.coords.length >= 3);

  if (!boundaryRingLonLat) {
    const hullWgs = convexHull(allPtsLonLat);
    boundaryRingLonLat = hullWgs;
    boundaryAreaSqM = +Math.abs(shoelaceArea(hullWgs.map(fwd))).toFixed(2);
  }

  // 2. Blocks Layer (merged across 1 or multiple block GeoJSON files; also detects a dedicated single Sample Block file alongside multi-block files!)
  let dedicatedSampleBlockFile: InspectedNashqadFile | null = null;
  if (blocksFiles.length >= 2) {
    const explicitSample = blocksFiles.find(
      (bf) => bf.polygons.length === 1 && /tusaale|sample/i.test(bf.fileName)
    );
    const singleVsMulti =
      !explicitSample &&
      blocksFiles.filter((bf) => bf.polygons.length === 1).length === 1 &&
      blocksFiles.some((bf) => bf.polygons.length >= 2)
        ? blocksFiles.find((bf) => bf.polygons.length === 1) || null
        : null;
    dedicatedSampleBlockFile = explicitSample || singleVsMulti;
  } else if (blocksFiles.length === 1 && blocksFiles[0].polygons.length === 1 && plotsFiles.length > 0) {
    // 1 single sample block uploaded alongside pre-generated plots.geojson
    dedicatedSampleBlockFile = blocksFiles[0];
  }

  const prebuiltBlocks: PrebuiltGeoJsonSubdivision['blocks'] = [];
  const blockUtmRingsForLookup: { id: string; ringUtm: Point2D[]; centerUtm: Point2D }[] = [];
  let duplicateSkippedCount = 0;

  // Preserve existing prebuilt blocks in Active Project before appending newly imported blocks
  if (prevPrebuilt && prevPrebuilt.blocks.length > 0) {
    prevPrebuilt.blocks.forEach((existingBlk) => {
      const ringUtm = existingBlk.ringLonLat.map(fwd);
      if (ringUtm.length < 3) return;
      const cx = ringUtm.reduce((s, q) => s + q[0], 0) / ringUtm.length;
      const cy = ringUtm.reduce((s, q) => s + q[1], 0) / ringUtm.length;
      prebuiltBlocks.push(existingBlk);
      blockUtmRingsForLookup.push({
        id: existingBlk.id,
        ringUtm,
        centerUtm: [cx, cy],
      });
    });
  }

  blocksFiles.forEach((bf) => {
    if (dedicatedSampleBlockFile && bf.id === dedicatedSampleBlockFile.id && blocksFiles.length >= 2) {
      return;
    }
    bf.polygons.forEach((poly) => {
      const ringUtm = poly.ringRaw.map(fwd);
      if (ringUtm.length < 3) return;
      const cx = ringUtm.reduce((s, q) => s + q[0], 0) / ringUtm.length;
      const cy = ringUtm.reduce((s, q) => s + q[1], 0) / ringUtm.length;

      const dup = blockUtmRingsForLookup.find(
        (b) => Math.hypot(b.centerUtm[0] - cx, b.centerUtm[1] - cy) < 0.5
      );
      if (dup) {
        duplicateSkippedCount += 1;
        return;
      }

      const p = poly.properties || {};
      const rawId =
        p.block ?? p.Block ?? p.BLOCK ?? p.block_id ?? p.name ?? p.Name ?? p.id ?? p.ID;
      let blockId =
        rawId !== undefined && rawId !== null && String(rawId).trim() !== ''
          ? String(rawId).trim()
          : `C${prebuiltBlocks.length + 1}-R1`;

      if (prebuiltBlocks.some((b) => b.id === blockId)) {
        duplicateSkippedCount += 1;
        blockId = `${blockId}_${prebuiltBlocks.length + 1}`;
      }

      const parsedCr = parseBlockColumnRowFromId(blockId);
      const explicitC = Number(p.C ?? p.c ?? p.col ?? p.Col);
      const explicitR = Number(p.R ?? p.r ?? p.row ?? p.Row);
      const blockC = Number.isFinite(explicitC) && explicitC > 0 ? Math.round(explicitC) : parsedCr?.C ?? 1;
      const blockR =
        Number.isFinite(explicitR) && explicitR > 0
          ? Math.round(explicitR)
          : parsedCr?.R ?? prebuiltBlocks.length + 1;

      prebuiltBlocks.push({
        id: blockId,
        R: blockR,
        C: blockC,
        ringLonLat: poly.ringRaw,
        rawProperties: {
          ...p,
          block: blockId,
        },
      });
      blockUtmRingsForLookup.push({
        id: blockId,
        ringUtm,
        centerUtm: [cx, cy],
      });
    });
  });

  // 3. Plots Layer (merged across existing Active Project plots + 1 to 20+ incoming plot/category/half-plot files!)
  const rawPlotRecords: {
    ringLonLat: Point2D[];
    ringUtm: Point2D[];
    centerUtm: Point2D;
    areaSqM: number;
    props: Record<string, unknown>;
    explicitNooca: 'dhammaystiran' | 'half' | null;
  }[] = [];

  if (prevPrebuilt && prevPrebuilt.plots.length > 0) {
    prevPrebuilt.plots.forEach((existingPlot) => {
      const ringUtm = existingPlot.ringLonLat.map(fwd);
      const areaSqM = +Math.abs(shoelaceArea(ringUtm)).toFixed(2);
      if (areaSqM < 0.2) return;
      const cx = ringUtm.reduce((s, q) => s + q[0], 0) / (ringUtm.length || 1);
      const cy = ringUtm.reduce((s, q) => s + q[1], 0) / (ringUtm.length || 1);
      const existingProps: Record<string, unknown> = {
        ...(existingPlot.rawProperties || {}),
        id: existingPlot.id,
        block: existingPlot.blockId,
      };
      rawPlotRecords.push({
        ringLonLat: existingPlot.ringLonLat,
        ringUtm,
        centerUtm: [cx, cy],
        areaSqM,
        props: existingProps,
        explicitNooca: detectExplicitPlotNooca(existingProps),
      });
    });
  }

  plotsFiles.forEach((pf) => {
    const fileCategory = inferNamedCategoryFromFileName(pf.fileName);
    const isFileExplicitHalf = /half|qayb[_ -]?go|partial/i.test(pf.fileName);

    pf.polygons.forEach((poly) => {
      const ringUtm = poly.ringRaw.map(fwd);
      const areaSqM = +Math.abs(shoelaceArea(ringUtm)).toFixed(2);
      if (areaSqM < 0.2) return;
      const cx = ringUtm.reduce((s, q) => s + q[0], 0) / (ringUtm.length || 1);
      const cy = ringUtm.reduce((s, q) => s + q[1], 0) / (ringUtm.length || 1);

      const enrichedProps: Record<string, unknown> = { ...(poly.properties || {}) };
      if (fileCategory && !enrichedProps.calaamad && !enrichedProps.Calaamad) {
        enrichedProps.calaamad = fileCategory;
      }
      if (isFileExplicitHalf && !enrichedProps.nooca) {
        enrichedProps.nooca = 'half';
      }

      const explicitNooca = detectExplicitPlotNooca(enrichedProps);

      // If this exact same physical plot already came in from a master plots.geojson file,
      // merge enriched attributes (e.g. calaamad / nooca) instead of double-counting it!
      const coLocated = rawPlotRecords.find(
        (existing) =>
          Math.hypot(existing.centerUtm[0] - cx, existing.centerUtm[1] - cy) < 0.35 &&
          Math.abs(existing.areaSqM - areaSqM) < 2.0
      );
      if (coLocated) {
        duplicateSkippedCount += 1;
        coLocated.props = { ...coLocated.props, ...enrichedProps };
        if (explicitNooca) {
          coLocated.explicitNooca = explicitNooca;
        }
        return;
      }

      rawPlotRecords.push({
        ringLonLat: poly.ringRaw,
        ringUtm,
        centerUtm: [cx, cy],
        areaSqM,
        props: enrichedProps,
        explicitNooca,
      });
    });
  });

  // Compute standard (typical full) plot area using 75th percentile of plot areas
  let standardPlotAreaSqM = 500;
  if (rawPlotRecords.length > 0) {
    const sortedAreas = rawPlotRecords.map((r) => r.areaSqM).sort((a, b) => a - b);
    const p75Idx = Math.min(sortedAreas.length - 1, Math.floor(sortedAreas.length * 0.75));
    standardPlotAreaSqM = +sortedAreas[p75Idx].toFixed(2);
  }

  const pointInRing = (pt: Point2D, ring: Point2D[]): boolean => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0],
        yi = ring[i][1];
      const xj = ring[j][0],
        yj = ring[j][1];
      const intersect =
        yi > pt[1] !== yj > pt[1] &&
        pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi || 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  };

  let fullPlotsCount = 0;
  let halfPlotsCount = 0;
  let totalPlotsAreaSqM = 0;
  const usedPlotIds = new Set<string>();

  const prebuiltPlots: PrebuiltGeoJsonSubdivision['plots'] = rawPlotRecords.map((rec, idx) => {
    const seqNo = idx + 1;
    const nooca: 'dhammaystiran' | 'half' =
      rec.explicitNooca ??
      (rec.areaSqM < standardPlotAreaSqM * 0.9 ? 'half' : 'dhammaystiran');

    if (nooca === 'dhammaystiran') {
      fullPlotsCount += 1;
    } else {
      halfPlotsCount += 1;
    }
    totalPlotsAreaSqM += rec.areaSqM;

    const propBlk =
      rec.props.block ??
      rec.props.Block ??
      rec.props.BLOCK ??
      rec.props.block_id ??
      rec.props.Block_ID;

    let blockId =
      propBlk !== undefined && propBlk !== null && String(propBlk).trim() !== ''
        ? String(propBlk).trim()
        : '';

    if (!blockId && blockUtmRingsForLookup.length > 0) {
      const containing = blockUtmRingsForLookup.find((b) =>
        pointInRing(rec.centerUtm, b.ringUtm)
      );
      if (containing) {
        blockId = containing.id;
      } else {
        let bestDist = Infinity;
        let bestId = blockUtmRingsForLookup[0].id;
        for (const b of blockUtmRingsForLookup) {
          const d = Math.hypot(
            rec.centerUtm[0] - b.centerUtm[0],
            rec.centerUtm[1] - b.centerUtm[1]
          );
          if (d < bestDist) {
            bestDist = d;
            bestId = b.id;
          }
        }
        blockId = bestId;
      }
    }

    if (!blockId) {
      blockId = 'R01';
    }

    const propPlotId =
      rec.props.plot_id ??
      rec.props.Plot_ID ??
      rec.props.id ??
      rec.props.ID ??
      rec.props.plot_no ??
      rec.props.Plot_No ??
      rec.props.name ??
      rec.props.Name;

    let plotId =
      propPlotId !== undefined && propPlotId !== null && String(propPlotId).trim() !== ''
        ? String(propPlotId).trim()
        : `${blockId}-P${String(seqNo).padStart(3, '0')}`;

    if (usedPlotIds.has(plotId)) {
      plotId = `${blockId}-P${String(seqNo).padStart(3, '0')}`;
    }
    usedPlotIds.add(plotId);

    const pctInside =
      standardPlotAreaSqM > 0
        ? Math.min(100, +((rec.areaSqM / standardPlotAreaSqM) * 100).toFixed(1))
        : nooca === 'dhammaystiran'
        ? 100
        : 50;

    return {
      id: plotId,
      blockId,
      no: seqNo,
      ringLonLat: rec.ringLonLat,
      rawProperties: {
        ...rec.props,
        plot_no: seqNo,
        block: blockId,
        nooca,
        area_m2: rec.areaSqM,
        goostay: nooca === 'half' ? 1 : 0,
        pct_gudaha: nooca === 'dhammaystiran' ? 100 : pctInside,
      },
    };
  });

  // 4. Wadis / Dooxyada Layer
  const wadiItems: ParsedGeoItem[] = [];
  const wadiLinesLonLat: NonNullable<PrebuiltGeoJsonSubdivision['wadiLinesLonLat']> = [];
  wadisFiles.forEach((wf) => {
    const baseName = wf.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Dooxa';
    wf.lines.forEach((ln, idx) => {
      const label = String(ln.properties?.name ?? ln.properties?.Name ?? `${baseName} ${idx + 1}`);
      wadiItems.push({
        name: label,
        type: 'Line',
        coords: ln.coordsRaw,
        rawProperties: ln.properties,
      });
      wadiLinesLonLat.push({
        name: label,
        coords: ln.coordsRaw,
        rawProperties: ln.properties,
      });
    });
    wf.polygons.forEach((poly, idx) => {
      const label = String(
        poly.properties?.name ?? poly.properties?.Name ?? `${baseName} ${idx + 1}`
      );
      wadiItems.push({
        name: label,
        type: 'Polygon',
        coords: poly.ringRaw,
        rawProperties: poly.properties,
      });
      wadiLinesLonLat.push({
        name: label,
        coords: [...poly.ringRaw, poly.ringRaw[0]],
        rawProperties: poly.properties,
      });
    });
  });

  // 5. Roads / Waddooyinka Layer
  const roadItems: ParsedGeoItem[] = [];
  roadsFiles.forEach((rf) => {
    const baseName = rf.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Waddo';
    rf.lines.forEach((ln, idx) => {
      roadItems.push({
        name: String(ln.properties?.name ?? ln.properties?.Name ?? `${baseName} ${idx + 1}`),
        type: 'Line',
        coords: ln.coordsRaw,
        rawProperties: ln.properties,
      });
    });
    rf.polygons.forEach((poly, idx) => {
      roadItems.push({
        name: String(poly.properties?.name ?? poly.properties?.Name ?? `${baseName} ${idx + 1}`),
        type: 'Polygon',
        coords: poly.ringRaw,
        rawProperties: poly.properties,
      });
    });
  });

  // 6. Special Areas (`Aag gaar ah`) Layer
  const specialAreaItems: ParsedGeoItem[] = [];
  specialAreaFiles.forEach((sf) => {
    const baseName = sf.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Aag Gaar Ah';
    sf.polygons.forEach((poly, idx) => {
      specialAreaItems.push({
        name: String(
          poly.properties?.name ??
            poly.properties?.Name ??
            poly.properties?.magaca ??
            (sf.polygons.length === 1 ? baseName : `${baseName} ${idx + 1}`)
        ),
        type: 'Polygon',
        coords: poly.ringRaw,
        rawProperties: poly.properties,
      });
    });
  });

  // 7. Extra GIS Overlay Layers (Points, Contours, Infrastructure, Additional Polygons in 20+ file batches)
  const extraOverlayLayers: ExtraGeoJsonOverlayLayer[] = extraLayerFiles.map((ef, idx) => {
    const cleanTitle = ef.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || `Lakab ${idx + 1}`;
    const getFeatLabel = (props: Record<string, unknown>) => {
      const v = props.name ?? props.Name ?? props.magaca ?? props.label ?? props.id ?? props.ID;
      return v !== undefined && v !== null && String(v).trim() !== ''
        ? `${cleanTitle}: ${String(v).trim()}`
        : cleanTitle;
    };
    return {
      id: ef.id,
      name: cleanTitle,
      colorHex: EXTRA_LAYER_PALETTE[idx % EXTRA_LAYER_PALETTE.length],
      featureCount: ef.featureCount,
      polygonsLonLat: ef.polygons.map((p) => ({
        ring: p.ringRaw,
        label: getFeatLabel(p.properties),
      })),
      linesLonLat: ef.lines.map((l) => ({
        coords: l.coordsRaw,
        label: getFeatLabel(l.properties),
      })),
      pointsLonLat: ef.points.map((pt) => ({
        coord: pt.coordRaw,
        label: getFeatLabel(pt.properties),
      })),
    };
  });

  totalPlotsAreaSqM = +totalPlotsAreaSqM.toFixed(2);

  const recognizedFiles: NashqadFileRecognitionItem[] = mergeRecognizedFileLists(
    previousState?.nashqadSummary?.recognizedFiles,
    activeFiles.map((f) => ({
      fileName: f.fileName,
      role: f.detectedRole as NashqadFileRecognitionItem['role'],
      featureCount: f.featureCount,
      recognizedBy: f.recognizedBy,
    }))
  );

  // Detect bearing / dimension discrepancy if a Sample Block file was uploaded alongside prebuilt blocks/plots
  let multiFileSampleAlignment: SampleBlockAlignmentInfo | null =
    prevPrebuilt?.sampleBlockAlignment || null;
  let multiFileSampleCandidates: SampleBlockCandidate[] =
    previousState?.sampleCandidates || [];
  if (dedicatedSampleBlockFile && dedicatedSampleBlockFile.polygons.length > 0) {
    const smpRingLonLat = dedicatedSampleBlockFile.polygons[0].ringRaw;
    const smpRingUtm = extractFirstCleanSampleRingUtm(smpRingLonLat.map(fwd));
    if (smpRingUtm.length >= 3) {
      const smpFrame = frameFromRing(smpRingUtm);
      multiFileSampleCandidates = [
        {
          label: `${dedicatedSampleBlockFile.fileName} (${smpFrame.long.toFixed(1)}×${smpFrame.short.toFixed(1)}m)`,
          ring: smpRingLonLat,
        },
      ];
      // Measure dominant frame of system blocks (prefer largest complete block in prebuiltBlocks, or plots frame)
      const referenceRingsUtm =
        blockUtmRingsForLookup.length > 0 &&
        !(blocksFiles.length === 1 && blocksFiles[0].id === dedicatedSampleBlockFile.id)
          ? blockUtmRingsForLookup.map((b) => b.ringUtm)
          : rawPlotRecords.filter((r) => r.explicitNooca !== 'half').map((r) => r.ringUtm);

      if (referenceRingsUtm.length > 0) {
        const largestRef = [...referenceRingsUtm].sort(
          (a, b) => Math.abs(shoelaceArea(b)) - Math.abs(shoelaceArea(a))
        )[0];
        const refFr = frameFromRing(cleanPolygonVertices(largestRef));
        const isRefPlotOnly =
          blockUtmRingsForLookup.length === 0 ||
          (blocksFiles.length === 1 && blocksFiles[0].id === dedicatedSampleBlockFile.id);
        multiFileSampleAlignment = buildSampleBlockAlignmentInfo({
          sampleFileName: dedicatedSampleBlockFile.fileName,
          sampleRingLonLat: smpRingLonLat,
          sampleFrame: smpFrame,
          appliedLongAxisUtm: refFr.u,
          appliedWidthAxisUtm: refFr.v || [-refFr.u[1], refFr.u[0]],
          appliedLengthM: isRefPlotOnly ? smpFrame.long : refFr.long,
          appliedWidthM: isRefPlotOnly ? smpFrame.short : refFr.short,
          isAlignedToExactSample: false,
          axesSwapped: false,
        });
      }
    }
  }

  const summary: NashqadWorkflowSummary = {
    mode: 'soo_geli_nashqad',
    createdAt: new Date().toISOString(),
    recognizedFiles,
    missingFileMessages,
    blocksCount: prebuiltBlocks.length,
    fullPlotsCount,
    halfPlotsCount,
    totalPlotsAreaSqM,
    boundaryAreaSqM,
    standardPlotAreaSqM,
    sampleBlockAlignment: multiFileSampleAlignment,
    duplicateSkippedCount,
    conflictSummarySomali:
      duplicateSkippedCount > 0
        ? `${duplicateSkippedCount} xog oo isku-mid/nuqul ah waa la mideeyey ama laga reebay.`
        : undefined,
  };

  const base = createEmptyLandSubdivisionState();
  const boundaryItems: ParsedGeoItem[] =
    boundaryFiles.length > 0 && boundaryRingLonLat
      ? [
          {
            name: boundaryFiles[0].fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '') || 'Xuduudka Beerta',
            type: 'Polygon',
            coords: boundaryRingLonLat,
          },
        ]
      : previousState?.boundaryItems && previousState.boundaryItems.length > 0
      ? previousState.boundaryItems
      : [];

  const mergedWadiItems = mergeUniqueParsedGeoItems(previousState?.wadiItems, wadiItems);
  const mergedWadiLinesLonLat = mergeUniqueWadiLinesLonLat(
    prevPrebuilt?.wadiLinesLonLat,
    wadiLinesLonLat
  );
  const mergedRoadItems = mergeUniqueParsedGeoItems(previousState?.roadItems, roadItems);
  const mergedSpecialAreaItems = mergeUniqueParsedGeoItems(
    previousState?.specialAreaItems,
    specialAreaItems
  );
  const mergedExtraOverlayLayers = mergeExtraOverlayLayers(
    previousState?.extraOverlayLayers,
    extraOverlayLayers
  );

  const sourceLabel =
    activeFiles.length <= 4
      ? activeFiles.map((f) => f.fileName).join(', ')
      : `${activeFiles.length} fayl oo GeoJSON ah (${activeFiles[0].fileName} + ${activeFiles.length - 1} kale)`;
  const sideEst = Math.max(10, Math.round(Math.sqrt(standardPlotAreaSqM)));

  const nextState: LandSubdivisionState = {
    ...base,
    ...(previousState || {}),
    boundaryItems,
    boundaryFileName:
      boundaryFiles.length > 0
        ? boundaryFiles[0].fileName
        : previousState?.boundaryFileName &&
            previousState.boundaryFileName !== 'Khariidad lama xidhin' &&
            previousState.boundaryFileName !== 'xuduudaha.geojson lama helin'
        ? previousState.boundaryFileName
        : 'xuduudaha.geojson lama helin',
    selectedBoundaryIndex: boundaryItems.length > 0 ? 0 : -1,
    sampleCustom: multiFileSampleCandidates.length > 0 || Boolean(previousState?.sampleCustom),
    sampleCandidates: multiFileSampleCandidates,
    selectedSampleIndex:
      multiFileSampleCandidates.length > 0
        ? Math.max(0, Math.min(previousState?.selectedSampleIndex ?? 0, multiFileSampleCandidates.length - 1))
        : -1,
    sampleFileName:
      dedicatedSampleBlockFile?.fileName || previousState?.sampleFileName || base.sampleFileName,
    specialAreaItems: mergedSpecialAreaItems,
    specialAreaFileName:
      specialAreaFiles.length > 0
        ? [previousState?.specialAreaFileName, ...specialAreaFiles.map((f) => f.fileName)]
            .filter((s) => s && !s.startsWith('GeoJSON polygon'))
            .join(', ')
        : previousState?.specialAreaFileName || base.specialAreaFileName,
    wadiItems: mergedWadiItems,
    wadiFileName:
      wadisFiles.length > 0
        ? [previousState?.wadiFileName, ...wadisFiles.map((f) => f.fileName)]
            .filter(Boolean)
            .join(', ')
        : previousState?.wadiFileName || '',
    roadItems: mergedRoadItems,
    roadFileName:
      roadsFiles.length > 0
        ? [previousState?.roadFileName, ...roadsFiles.map((f) => f.fileName)]
            .filter(Boolean)
            .join(', ')
        : previousState?.roadFileName || '',
    extraOverlayLayers: mergedExtraOverlayLayers,
    params: {
      ...(previousState?.params || DEFAULT_SUBDIVISION_PARAMS),
      pw: sideEst,
      pd: Math.max(10, Math.round(standardPlotAreaSqM / sideEst)),
    },
    prebuiltSubdivision: {
      sourceFileName:
        prevPrebuilt?.sourceFileName && prevPrebuilt.sourceFileName !== sourceLabel
          ? `${prevPrebuilt.sourceFileName} + ${sourceLabel}`
          : sourceLabel,
      detectedCrs: `EPSG:${epsg}`,
      boundaryRingLonLat: hasExplicitBoundaryRing ? boundaryRingLonLat : null,
      wadiLinesLonLat: mergedWadiLinesLonLat.length > 0 ? mergedWadiLinesLonLat : undefined,
      blocks: prebuiltBlocks,
      plots: prebuiltPlots,
      validationWarnings: missingFileMessages,
      sampleBlockAlignment: multiFileSampleAlignment,
    },
    nashqadSummary: summary,
    auditHistory: [
      createAuditEntry(
        'geojson_import',
        `Nashqad beer waa la soo geliyey (${activeFiles.length} fayl): ${prebuiltBlocks.length} Block, ${fullPlotsCount} Plot dhammaystiran, ${halfPlotsCount} Half plot.`
      ),
      ...(previousState?.auditHistory || []).slice(0, 49),
    ],
  };

  return { ok: true, nextState, summary };
}

/**
 * Aligns ALL blocks & plots across the farm boundary to the uploaded Sample Block (`Block Tusaale`),
 * supporting BOTH full alignment (`mode: 'both'`) AND independent per-axis seating:
 * - `mode: 'length_only'` ("Fadhiisi Dhererka"): seats Dherer (L & length bearing) onto Sample Block while keeping Ballac
 * - `mode: 'width_only'` ("Fadhiisi Ballaca"): seats Ballac (W & width bearing) onto Sample Block while keeping Dherer locked
 * - `mode: 'manual_bearing'` ("Bearing-ka Gacanta °"): adjusts Ballac or Dherer bearing degree manually without disturbing the other axis!
 */
export function alignAllBlocksToSampleBlock(
  state: LandSubdivisionState,
  options?: SampleBlockAxisAlignOptions
): SameeNashqadResult {
  const mode = options?.mode || 'both';
  const exactDimensions = options?.exactDimensions ?? true;
  const swapAxes = Boolean(options?.swapAxes);

  // Resolve farm boundary ring in WGS84
  const bndItem =
    state.boundaryItems[state.selectedBoundaryIndex] || state.boundaryItems[0] || null;
  const boundaryRingLonLat =
    (state.prebuiltSubdivision?.boundaryRingLonLat &&
    state.prebuiltSubdivision.boundaryRingLonLat.length >= 3
      ? state.prebuiltSubdivision.boundaryRingLonLat
      : null) || (bndItem && bndItem.coords.length >= 3 ? bndItem.coords : null);

  if (!boundaryRingLonLat || boundaryRingLonLat.length < 3) {
    return {
      ok: false,
      errorSomali: 'Lama helin Xuduudka Beerta si blocks-ka loo waafajiyo block-ga tusaalaha ah.',
    };
  }

  // Resolve sample block ring in WGS84
  const cand =
    (state.selectedSampleIndex >= 0
      ? state.sampleCandidates[state.selectedSampleIndex]
      : null) ||
    state.sampleCandidates[0] ||
    null;
  const sampleRingLonLat =
    (state.prebuiltSubdivision?.sampleBlockAlignment?.sampleRingLonLat &&
    state.prebuiltSubdivision.sampleBlockAlignment.sampleRingLonLat.length >= 3
      ? state.prebuiltSubdivision.sampleBlockAlignment.sampleRingLonLat
      : null) || (cand && cand.ring.length >= 3 ? cand.ring : null);

  if (!sampleRingLonLat || sampleRingLonLat.length < 3) {
    return {
      ok: false,
      errorSomali: 'Lama helin Block Tusaale ah oo lagu waafajiyo blocks-ka.',
    };
  }

  const sampleName =
    state.prebuiltSubdivision?.sampleBlockAlignment?.sampleFileName ||
    cand?.label ||
    state.sampleFileName ||
    'Block Tusaale';

  // Measure sample block axes & current applied block axes
  const { fwd } = buildUtmProjectorsFromLonLat([...boundaryRingLonLat, ...sampleRingLonLat]);
  const sringUtm = extractFirstCleanSampleRingUtm(sampleRingLonLat.map(fwd));
  if (sringUtm.length < 3) {
    return {
      ok: false,
      errorSomali: 'Block-ga tusaalaha ah malaha xaglo ku filan.',
    };
  }
  const smpFr = frameFromRing(sringUtm);
  const vSmp: Point2D = smpFr.v || [-smpFr.u[1], smpFr.u[0]];
  const sampleLenM = +smpFr.long.toFixed(2);
  const sampleWidM = +smpFr.short.toFixed(2);
  const sampleLenB = normalizeCompassBearingMod180((Math.atan2(smpFr.u[0], smpFr.u[1]) * 180) / Math.PI);
  const sampleWidB = normalizeCompassBearingMod180((Math.atan2(vSmp[0], vSmp[1]) * 180) / Math.PI);

  const curAlign =
    state.prebuiltSubdivision?.sampleBlockAlignment ||
    state.nashqadSummary?.sampleBlockAlignment ||
    null;

  const curLenM = curAlign ? curAlign.appliedLengthM : state.params.L || sampleLenM;
  const curWidM = curAlign ? curAlign.appliedWidthM : state.params.W || sampleWidM;
  const curLenB = curAlign
    ? curAlign.appliedLengthBearingDeg
    : state.params.customLengthBearingDeg ?? sampleLenB;
  const curWidB = curAlign
    ? curAlign.appliedWidthBearingDeg
    : state.params.customWidthBearingDeg ?? sampleWidB;

  let targetL = sampleLenM;
  let targetW = sampleWidM;
  let targetLenB: number | undefined;
  let targetWidB: number | undefined;

  if (mode === 'length_only') {
    targetL = options?.manualLengthM && options.manualLengthM > 0 ? options.manualLengthM : sampleLenM;
    targetW = options?.manualWidthM && options.manualWidthM > 0 ? options.manualWidthM : curWidM;
    targetLenB =
      options?.manualLengthBearingDeg !== undefined ? options.manualLengthBearingDeg : sampleLenB;
    targetWidB =
      options?.manualWidthBearingDeg !== undefined ? options.manualWidthBearingDeg : curWidB;
    // Prevent collinearity if current width bearing was within 10° of new length bearing
    if (computeBearingDiffMod180(targetLenB, targetWidB) < 10) {
      targetWidB = normalizeCompassBearingMod180(targetLenB + 90);
    }
  } else if (mode === 'width_only') {
    targetL = options?.manualLengthM && options.manualLengthM > 0 ? options.manualLengthM : curLenM;
    targetW = options?.manualWidthM && options.manualWidthM > 0 ? options.manualWidthM : sampleWidM;
    targetLenB =
      options?.manualLengthBearingDeg !== undefined ? options.manualLengthBearingDeg : curLenB;
    targetWidB =
      options?.manualWidthBearingDeg !== undefined ? options.manualWidthBearingDeg : sampleWidB;
    if (computeBearingDiffMod180(targetLenB, targetWidB) < 10) {
      targetLenB = normalizeCompassBearingMod180(targetWidB + 90);
    }
  } else if (mode === 'manual_bearing') {
    targetL = options?.manualLengthM && options.manualLengthM > 0 ? options.manualLengthM : curLenM;
    targetW = options?.manualWidthM && options.manualWidthM > 0 ? options.manualWidthM : curWidM;
    targetLenB =
      options?.manualLengthBearingDeg !== undefined ? options.manualLengthBearingDeg : curLenB;
    targetWidB =
      options?.manualWidthBearingDeg !== undefined ? options.manualWidthBearingDeg : curWidB;
    if (computeBearingDiffMod180(targetLenB, targetWidB) < 10) {
      return {
        ok: false,
        errorSomali:
          'Bearing-ka Ballaca iyo Bearing-ka Dhererka isku xariiq ma noqon karaan (ugu yaraan 10° ha u dhexeeyo).',
      };
    }
  } else if (mode === 'standard_90x48_15m') {
    targetL = STANDARD_BLOCK_LENGTH_M;
    targetW = STANDARD_BLOCK_WIDTH_M;
    targetLenB = swapAxes ? sampleWidB : sampleLenB;
    targetWidB = normalizeCompassBearingMod180(targetLenB + 90);
  } else {
    // mode === 'both'
    targetL = exactDimensions ? sampleLenM : curLenM;
    targetW = exactDimensions ? sampleWidM : curWidM;
  }

  // MODE A: Prebuilt GeoJSON / Nashqad Workflow -> Regenerate all blocks & plots inside farm boundary
  if (state.prebuiltSubdivision) {
    const toFcText = (ring: Point2D[]) => {
      const closed =
        ring.length >= 3 &&
        (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])
          ? [...ring, ring[0]]
          : ring;
      return JSON.stringify({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: { type: 'Polygon', coordinates: [closed] },
          },
        ],
      });
    };

    const res =
      mode === 'standard_90x48_15m'
        ? runSameeNashqadWorkflow({
            boundaryFileName: state.boundaryFileName || 'Xuduudka_Beerta.geojson',
            boundaryFileText: toFcText(boundaryRingLonLat),
            sampleBlockMode: 'file',
            sampleBlockFileName: sampleName,
            sampleBlockFileText: toFcText(sampleRingLonLat),
            matchExactSampleBlock: false,
            swapSampleAxes: swapAxes,
            roadWidthM: STANDARD_ROAD_WIDTH_M,
            plotWidthM: STANDARD_PLOT_WIDTH_M,
            plotDepthM: STANDARD_PLOT_DEPTH_M,
            previousState: state,
          })
        : mode === 'both'
        ? runSameeNashqadWorkflow({
            boundaryFileName: state.boundaryFileName || 'Xuduudka_Beerta.geojson',
            boundaryFileText: toFcText(boundaryRingLonLat),
            sampleBlockMode: 'file',
            sampleBlockFileName: sampleName,
            sampleBlockFileText: toFcText(sampleRingLonLat),
            matchExactSampleBlock: exactDimensions,
            swapSampleAxes: swapAxes,
            previousState: state,
          })
        : runSameeNashqadWorkflow({
            boundaryFileName: state.boundaryFileName || 'Xuduudka_Beerta.geojson',
            boundaryFileText: toFcText(boundaryRingLonLat),
            sampleBlockMode: 'file',
            sampleBlockFileName: sampleName,
            sampleBlockFileText: toFcText(sampleRingLonLat),
            blockLengthM: targetL,
            blockWidthM: targetW,
            lengthBearingDeg: targetLenB,
            widthBearingDeg: targetWidB,
            matchSampleLength: mode === 'length_only' && options?.manualLengthM === undefined,
            matchSampleWidth: mode === 'width_only' && options?.manualWidthM === undefined,
            previousState: state,
          });

    if (!res.ok) return res;

    // Preserve accompanying layers & estate allocation preferences from prior state
    const preservedWadiLines = state.prebuiltSubdivision.wadiLinesLonLat;
    const mergedState: LandSubdivisionState = {
      ...res.nextState,
      specialAreaItems: state.specialAreaItems,
      specialAreaFileName: state.specialAreaFileName,
      wadiItems: state.wadiItems,
      wadiFileName: state.wadiFileName,
      roadItems: state.roadItems,
      roadFileName: state.roadFileName,
      cityRoadAnchorLonLat: state.cityRoadAnchorLonLat,
      extraOverlayLayers: state.extraOverlayLayers,
      tierUnitPrices: state.tierUnitPrices,
      allocationMode: state.allocationMode,
      includeValidHalfPlotsInAllocation: state.includeValidHalfPlotsInAllocation,
      enforceNonAdjacentBlocks: state.enforceNonAdjacentBlocks,
      zonePresetMode: state.zonePresetMode,
      isLinkedToEstate: state.isLinkedToEstate,
      prebuiltSubdivision: res.nextState.prebuiltSubdivision
        ? {
            ...res.nextState.prebuiltSubdivision,
            wadiLinesLonLat: preservedWadiLines,
          }
        : null,
    };

    return {
      ok: true,
      nextState: mergedState,
      summary: res.summary,
    };
  }

  // MODE B: Parametric CAD Designer Mode -> Snap params (L, W, pw, pd, customLengthBearingDeg, customWidthBearingDeg)
  const isStandardMode = mode === 'standard_90x48_15m';
  const basePw = isStandardMode
    ? STANDARD_PLOT_WIDTH_M
    : state.params.pw > 0
    ? state.params.pw
    : STANDARD_PLOT_WIDTH_M;
  const basePd = isStandardMode
    ? STANDARD_PLOT_DEPTH_M
    : state.params.pd > 0
    ? state.params.pd
    : STANDARD_PLOT_DEPTH_M;
  const nC = Math.max(1, Math.round(targetL / basePw));
  const nR = Math.max(1, Math.round(targetW / basePd));
  const alignedPw = isStandardMode ? STANDARD_PLOT_WIDTH_M : +(targetL / nC).toFixed(3);
  const alignedPd = isStandardMode ? STANDARD_PLOT_DEPTH_M : +(targetW / nR).toFixed(3);

  const nextParams: SubdivisionParams = {
    ...state.params,
    L: targetL,
    W: targetW,
    pw: alignedPw,
    pd: alignedPd,
    rU: isStandardMode ? STANDARD_ROAD_WIDTH_M : state.params.rU,
    rV: isStandardMode ? STANDARD_ROAD_WIDTH_M : state.params.rV,
    linkRoads: isStandardMode ? true : state.params.linkRoads,
    rot: 0,
    swap: mode === 'both' || isStandardMode ? swapAxes : false,
    su: 0,
    sv: 0,
    customLengthBearingDeg:
      isStandardMode ||
      (mode === 'both' &&
        computeBearingDiffMod180(sampleLenB, normalizeCompassBearingMod180(sampleWidB + 90)) < 0.25)
        ? null
        : (targetLenB ?? sampleLenB),
    customWidthBearingDeg:
      isStandardMode ||
      (mode === 'both' &&
        computeBearingDiffMod180(sampleLenB, normalizeCompassBearingMod180(sampleWidB + 90)) < 0.25)
        ? null
        : (targetWidB ?? sampleWidB),
  };

  const effectiveBndItem: ParsedGeoItem = bndItem || {
    name: state.boundaryFileName || 'Xuduudka Beerta',
    type: 'Polygon',
    coords: boundaryRingLonLat,
  };
  const effectiveSampleCand: SampleBlockCandidate = cand || {
    label: sampleName,
    ring: sampleRingLonLat,
  };

  const computed = computeLandSubdivision(
    effectiveBndItem,
    effectiveSampleCand,
    nextParams,
    null,
    state.specialAreaItems
  );

  const fullPlotsCount = computed ? computed.plots.length : 0;
  const halfPlotsCount = computed ? (computed.htmlHalvesCounted || []).length : 0;
  const blocksCount = computed ? computed.blocks.length : 0;
  const totalPlotsAreaSqM = computed
    ? +(
        fullPlotsCount * alignedPw * alignedPd +
        (computed.htmlHalvesCounted || []).reduce((s, h) => s + h.area, 0)
      ).toFixed(2)
    : 0;

  const summary: NashqadWorkflowSummary = {
    mode: state.nashqadSummary?.mode || 'samee_nashqad',
    createdAt: new Date().toISOString(),
    recognizedFiles: state.nashqadSummary?.recognizedFiles || [],
    missingFileMessages: [],
    blocksCount,
    fullPlotsCount,
    halfPlotsCount,
    totalPlotsAreaSqM,
    boundaryAreaSqM: computed ? +computed.barea.toFixed(2) : 0,
    standardPlotAreaSqM: +(alignedPw * alignedPd).toFixed(2),
    widthBearingDeg: computed?.sampleBlockAlignment?.appliedWidthBearingDeg,
    sampleBlockAlignment: computed?.sampleBlockAlignment || null,
  };

  const modeAuditLabel =
    mode === 'standard_90x48_15m'
      ? 'Halbeegga 90×48m & Waddo 15m'
      : mode === 'length_only'
      ? 'Dhererka oo keliya'
      : mode === 'width_only'
      ? 'Ballaca oo keliya'
      : mode === 'manual_bearing'
      ? `Bearing gacanta (${summary.widthBearingDeg ?? targetWidB ?? 0}°)`
      : `Dherer & Ballac${swapAxes ? ', 90° la wareejiyey' : ''}`;

  const nextState: LandSubdivisionState = {
    ...state,
    params: nextParams,
    blockZones: computed ? buildAutoBlockZones(computed.blocks, state.zonePresetMode) : {},
    blockTiers: computed ? buildRowBasedBlockTiers(computed.blocks) : {},
    manualPlotHeirOverrides: {},
    approvalStatus: state.approvalStatus === 'approved' ? 'under_review' : state.approvalStatus,
    nashqadSummary: state.nashqadSummary ? summary : null,
    auditHistory: [
      createAuditEntry(
        'geojson_import',
        `Blocks-ka waxaa lagu fadhiisiyey Block Tusaale (${modeAuditLabel} · ${targetL}×${targetW}m): ${blocksCount} Block, ${fullPlotsCount} Plot.`
      ),
      ...(state.auditHistory || []).slice(0, 49),
    ],
  };

  return { ok: true, nextState, summary };
}

/**
 * Generates clean GeoJSON text for clipboard copy fallback (when artifact file downloads are restricted).
 */
export function buildPlotsGeoJsonClipboardText(
  state: LandSubdivisionState,
  subdivisionResult?: SubdivisionComputationResult | null
): string {
  const prebuilt = state.prebuiltSubdivision;
  if (prebuilt) {
    const features: unknown[] = [];

    if (prebuilt.boundaryRingLonLat && prebuilt.boundaryRingLonLat.length >= 3) {
      const ring = [...prebuilt.boundaryRingLonLat, prebuilt.boundaryRingLonLat[0]];
      features.push({
        type: 'Feature',
        properties: { lakabka: 'xuduud', magaca: state.boundaryFileName || 'Xuduudka Beerta' },
        geometry: { type: 'Polygon', coordinates: [ring] },
      });
    }

    for (const blk of prebuilt.blocks) {
      if (blk.ringLonLat.length < 3 || blk.rawProperties?.syntheticBlock === true) continue;
      const ring = [...blk.ringLonLat, blk.ringLonLat[0]];
      features.push({
        type: 'Feature',
        properties: { lakabka: 'block', block: blk.id, ...blk.rawProperties },
        geometry: { type: 'Polygon', coordinates: [ring] },
      });
    }

    for (const pl of prebuilt.plots) {
      if (pl.ringLonLat.length < 3) continue;
      const ring = [...pl.ringLonLat, pl.ringLonLat[0]];
      features.push({
        type: 'Feature',
        properties: {
          lakabka: 'plot',
          id: pl.id,
          block: pl.blockId,
          plot_no: pl.no,
          ...pl.rawProperties,
        },
        geometry: { type: 'Polygon', coordinates: [ring] },
      });
    }

    for (const wl of prebuilt.wadiLinesLonLat || []) {
      if (wl.coords.length < 2) continue;
      features.push({
        type: 'Feature',
        properties: { lakabka: 'doox', magaca: wl.name },
        geometry: { type: 'LineString', coordinates: wl.coords },
      });
    }

    return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
  }

  if (subdivisionResult) {
    const features: unknown[] = [];
    if (subdivisionResult.bring && subdivisionResult.bring.length >= 3) {
      const bLonLat = subdivisionResult.bring.map((pt: Point2D) => subdivisionResult.inv(pt));
      bLonLat.push(bLonLat[0]);
      features.push({
        type: 'Feature',
        properties: { lakabka: 'xuduud', magaca: state.boundaryFileName || 'Xuduudka Beerta' },
        geometry: { type: 'Polygon', coordinates: [bLonLat] },
      });
    }
    for (const blk of subdivisionResult.blocks) {
      if (blk.rect.length < 3) continue;
      const rLonLat = blk.rect.map((pt: Point2D) => subdivisionResult.inv(pt));
      rLonLat.push(rLonLat[0]);
      features.push({
        type: 'Feature',
        properties: { lakabka: 'block', block: blk.id },
        geometry: { type: 'Polygon', coordinates: [rLonLat] },
      });
    }
    const evalPlots =
      subdivisionResult.allEvaluatedPlots && subdivisionResult.allEvaluatedPlots.length > 0
        ? subdivisionResult.allEvaluatedPlots.filter(
            (p) =>
              p.full ||
              (p.halfPlotValidation?.insideRingsUtm &&
                p.halfPlotValidation.insideRingsUtm.length > 0 &&
                p.halfPlotValidation.insideRingsUtm[0].length >= 3)
          )
        : subdivisionResult.plots;
    for (const pl of evalPlots) {
      const insideClipped = pl.halfPlotValidation?.insideRingsUtm?.[0];
      const utmRing =
        !pl.full && insideClipped && insideClipped.length >= 3 ? insideClipped : pl.rect;
      if (utmRing.length < 3) continue;
      const pLonLat = utmRing.map((pt: Point2D) => subdivisionResult.inv(pt));
      pLonLat.push(pLonLat[0]);
      features.push({
        type: 'Feature',
        properties: {
          lakabka: 'plot',
          id: pl.id,
          block: pl.block,
          plot_no: pl.no,
          nooca: pl.full ? 'dhammaystiran' : 'half',
          area_m2:
            pl.calculatedAreaSqM ??
            +(subdivisionResult.params.pw * subdivisionResult.params.pd).toFixed(2),
        },
        geometry: { type: 'Polygon', coordinates: [pLonLat] },
      });
    }
    return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
  }

  return '';
}

/**
 * Copies text safely to clipboard with textarea fallback for sandboxed iframes.
 */
export async function copyTextSafelyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/* ============================================================================
 * IMPORT LAYER (POINT / LINE / POLYGON) & MANUAL DRAWING LAYER BUILDERS
 * ============================================================================ */

export type GisLayerGeometrySelection = 'all' | 'point' | 'line' | 'polygon';

export function buildExtraOverlayLayerFromFiles(params: {
  fileEntries: { fileName: string; fileText: string }[];
  preferredGeometry?: GisLayerGeometrySelection;
  customName?: string;
  colorHex?: string;
  previousState: LandSubdivisionState;
}):
  | {
      ok: true;
      nextState: LandSubdivisionState;
      createdLayers: ExtraGeoJsonOverlayLayer[];
      summaryMessage: string;
    }
  | { ok: false; errorSomali: string } {
  const { fileEntries, preferredGeometry = 'all', customName, colorHex, previousState } = params;
  if (!fileEntries || fileEntries.length === 0) {
    return {
      ok: false,
      errorSomali: 'Fadlan dooro ugu yaraan hal fayl oo GIS ah (GeoJSON, KML, KMZ, Shapefile).',
    };
  }

  const parsedList: {
    fileName: string;
    rawJson: unknown;
    polygons: ExtractedPolygonFeature[];
    lines: ExtractedLineFeature[];
    points: ExtractedPointFeature[];
  }[] = [];

  for (const fe of fileEntries) {
    const parsed = parseGeoJsonMultiGeometry(fe.fileText, fe.fileName);
    if (!parsed.ok) return parsed;
    parsedList.push({
      fileName: fe.fileName,
      rawJson: parsed.rawJson,
      polygons: parsed.polygons,
      lines: parsed.lines,
      points: parsed.points,
    });
  }

  const unified = unifyMultiGeoJsonCollectionsToWgs84(parsedList);
  const baseIdx = previousState.extraOverlayLayers?.length || 0;
  const createdLayers: ExtraGeoJsonOverlayLayer[] = [];

  for (let i = 0; i < parsedList.length; i++) {
    const rawFile = parsedList[i];
    const u = unified[i];
    const cleanBase =
      (customName && parsedList.length === 1 ? customName.trim() : '') ||
      rawFile.fileName.replace(/\.(geo)?json$|\.(kml|kmz|shp|zip)$/i, '').trim() ||
      `GIS Layer ${baseIdx + i + 1}`;

    const usePolys =
      preferredGeometry === 'all' || preferredGeometry === 'polygon' ? u.polygons : [];
    const useLines =
      preferredGeometry === 'all' || preferredGeometry === 'line' ? u.lines : [];
    const usePoints =
      preferredGeometry === 'all' || preferredGeometry === 'point' ? u.points : [];

    const totalSelected = usePolys.length + useLines.length + usePoints.length;
    if (totalSelected === 0) {
      if (parsedList.length === 1) {
        const typeLabel =
          preferredGeometry === 'point'
            ? 'Point'
            : preferredGeometry === 'line'
            ? 'Line'
            : preferredGeometry === 'polygon'
            ? 'Polygon'
            : 'GIS';
        return {
          ok: false,
          errorSomali: `Faylka "${rawFile.fileName}" lagama helin wax ${typeLabel} geometry ah. Hubi nooca faylka ama dooro "Dhammaan (All)".`,
        };
      }
      continue;
    }

    const getFeatLabel = (props: Record<string, unknown>) => {
      const v = props.name ?? props.Name ?? props.magaca ?? props.label ?? props.id ?? props.ID;
      return v !== undefined && v !== null && String(v).trim() !== ''
        ? `${cleanBase}: ${String(v).trim()}`
        : cleanBase;
    };

    const kindsCount =
      (usePolys.length > 0 ? 1 : 0) + (useLines.length > 0 ? 1 : 0) + (usePoints.length > 0 ? 1 : 0);
    const geometryKind: ExtraGeoJsonOverlayLayer['geometryKind'] =
      kindsCount > 1
        ? 'mixed'
        : usePolys.length > 0
        ? 'polygon'
        : useLines.length > 0
        ? 'line'
        : 'point';

    const layerColor = colorHex || EXTRA_LAYER_PALETTE[(baseIdx + i) % EXTRA_LAYER_PALETTE.length];
    createdLayers.push({
      id: `gis_layer_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanBase,
      colorHex: layerColor,
      featureCount: totalSelected,
      geometryKind,
      sourceType: 'imported_layer',
      skipBoundaryClip: true,
      polygonsLonLat: usePolys.map((p) => ({ ring: p.ringRaw, label: getFeatLabel(p.properties) })),
      linesLonLat: useLines.map((l) => ({ coords: l.coordsRaw, label: getFeatLabel(l.properties) })),
      pointsLonLat: usePoints.map((pt) => ({ coord: pt.coordRaw, label: getFeatLabel(pt.properties) })),
    });
  }

  if (createdLayers.length === 0) {
    return {
      ok: false,
      errorSomali: 'Faylasha la doortay lagama helin wax Point, Line, ama Polygon ah.',
    };
  }

  const nextExtras = [...(previousState.extraOverlayLayers || []), ...createdLayers];
  const totalFeats = createdLayers.reduce((s, l) => s + l.featureCount, 0);
  const summaryMessage = `${createdLayers.length} GIS Layer (${totalFeats} feature) ayaa lagu soo daray mashruuca hadda furan.`;

  const nextState: LandSubdivisionState = {
    ...previousState,
    extraOverlayLayers: nextExtras,
    auditHistory: [
      createAuditEntry('geojson_import', `Import Layer: ${createdLayers.map((l) => `${l.name} (${l.geometryKind}, ${l.featureCount})`).join(', ')}`),
      ...(previousState.auditHistory || []).slice(0, 49),
    ],
  };

  return { ok: true, nextState, createdLayers, summaryMessage };
}

export function buildManualDrawnExtraOverlayLayer(params: {
  geometryType: 'point' | 'line' | 'polygon';
  latLngs: [number, number][];
  layerName?: string;
  colorHex?: string;
  previousState: LandSubdivisionState;
}):
  | {
      ok: true;
      nextState: LandSubdivisionState;
      createdLayer: ExtraGeoJsonOverlayLayer;
    }
  | { ok: false; errorSomali: string } {
  const { geometryType, latLngs, layerName, colorHex, previousState } = params;
  const minPts = geometryType === 'point' ? 1 : geometryType === 'line' ? 2 : 3;
  if (!Array.isArray(latLngs) || latLngs.length < minPts) {
    return {
      ok: false,
      errorSomali: `Fadlan khariidadda ku sawir ugu yaraan ${minPts} qodob ka hor intaadan keydin.`,
    };
  }

  const existingCount = previousState.extraOverlayLayers?.length || 0;
  const defaultName =
    geometryType === 'point'
      ? `Dhibic Gacan ${existingCount + 1}`
      : geometryType === 'line'
      ? `Xariiq Gacan ${existingCount + 1}`
      : `Polygon Gacan ${existingCount + 1}`;
  const cleanName = (layerName || '').trim() || defaultName;
  const resolvedColor =
    colorHex ||
    (geometryType === 'point'
      ? '#F59E0B'
      : geometryType === 'line'
      ? '#38BDF8'
      : '#A855F7');

  const lonLatCoords: Point2D[] = latLngs
    .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng))
    .map(([lat, lng]) => [lng, lat]);

  const createdLayer: ExtraGeoJsonOverlayLayer = {
    id: `manual_${geometryType}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    colorHex: resolvedColor,
    featureCount: geometryType === 'point' ? lonLatCoords.length : 1,
    geometryKind: geometryType,
    sourceType: 'manual_draw',
    skipBoundaryClip: true,
    polygonsLonLat:
      geometryType === 'polygon' ? [{ ring: lonLatCoords, label: cleanName }] : [],
    linesLonLat:
      geometryType === 'line' ? [{ coords: lonLatCoords, label: cleanName }] : [],
    pointsLonLat:
      geometryType === 'point'
        ? lonLatCoords.map((pt, idx) => ({
            coord: pt,
            label: lonLatCoords.length > 1 ? `${cleanName} #${idx + 1}` : cleanName,
          }))
        : [],
  };

  const nextState: LandSubdivisionState = {
    ...previousState,
    extraOverlayLayers: [...(previousState.extraOverlayLayers || []), createdLayer],
    auditHistory: [
      createAuditEntry(
        'metadata_update',
        `Manual Drawing (${geometryType}): Lakabka "${cleanName}" (${createdLayer.featureCount} feature) waa la keydiyey.`
      ),
      ...(previousState.auditHistory || []).slice(0, 49),
    ],
  };

  return { ok: true, nextState, createdLayer };
}

