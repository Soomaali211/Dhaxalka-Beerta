import {
  LandSubdivisionState,
  Point2D,
  SubdivisionComputationResult,
} from '../types/landSubdivision';
import {
  TriangleWithBBox,
  intersectPolygonWithTriangulatedBoundary,
  signedRingArea,
  triangulateSimplePolygonCCW,
  validateAndNormalizePolygonUtm,
} from './halfPlotGeometryEngine';

export interface OfficialBoundaryClipContext {
  /** Validated CCW outer boundary rings in UTM meters (1 for Polygon, >=1 for MultiPolygon) */
  ringsUtm: Point2D[][];
  /** Pre-triangulated rings in UTM meters for exact polygon clipping */
  triangulatedPolys: TriangleWithBBox[][];
  /** Aggregate UTM bounding box [minX, minY, maxX, maxY] */
  bboxUtm: [number, number, number, number];
  /** Outer boundary rings in WGS84 [lat, lng] order for Leaflet mask & outline */
  ringsLatLng: [number, number][][];
  /** Aggregate WGS84 lat/lng bounding box [minLat, minLng, maxLat, maxLng] */
  bboxLatLng: [number, number, number, number];
}

const WORLD_OUTER_MASK_RING_LATLNG: [number, number][] = [
  [-85, -180],
  [-85, 180],
  [85, 180],
  [85, -180],
];

function computeRingBBoxUtm(ring: Point2D[]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < ring.length; i++) {
    const x = ring[i][0];
    const y = ring[i][1];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function bboxesOverlap(
  a: [number, number, number, number],
  b: [number, number, number, number],
  eps = 1e-4
): boolean {
  return !(
    a[2] < b[0] - eps ||
    a[0] > b[2] + eps ||
    a[3] < b[1] - eps ||
    a[1] > b[3] + eps
  );
}

function distSq2D(a: Point2D, b: Point2D): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

function pointOnSegEps(p: Point2D, a: Point2D, b: Point2D, eps = 1e-4): boolean {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= eps * eps) {
    return distSq2D(p, a) <= eps * eps;
  }
  const apx = p[0] - a[0];
  const apy = p[1] - a[1];
  const cross = Math.abs(abx * apy - aby * apx);
  if (cross > eps * Math.sqrt(lenSq)) return false;
  const dot = apx * abx + apy * aby;
  return dot >= -eps * Math.sqrt(lenSq) && dot <= lenSq + eps * Math.sqrt(lenSq);
}

export function isPointInRingUtm(pt: Point2D, ring: Point2D[], eps = 1e-4): boolean {
  const n = ring.length;
  if (n < 3) return false;
  const px = pt[0];
  const py = pt[1];
  let inside = false;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];

    if (pointOnSegEps(pt, ring[j], ring[i], eps)) {
      return true;
    }

    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 0.0) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function segmentsProperlyOrEdgeIntersect(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D
): boolean {
  const cross = (p: Point2D, q: Point2D, r: Point2D) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);

  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);

  if (
    ((d1 > 1e-7 && d2 < -1e-7) || (d1 < -1e-7 && d2 > 1e-7)) &&
    ((d3 > 1e-7 && d4 < -1e-7) || (d3 < -1e-7 && d4 > 1e-7))
  ) {
    return true;
  }
  if (pointOnSegEps(a1, b1, b2, 1e-4)) return true;
  if (pointOnSegEps(a2, b1, b2, 1e-4)) return true;
  if (pointOnSegEps(b1, a1, a2, 1e-4)) return true;
  if (pointOnSegEps(b2, a1, a2, 1e-4)) return true;
  return false;
}

function stripMultiPartSuffix(name: string): string {
  return String(name || '').replace(/\s+#\d+$/, '').trim();
}

/**
 * Builds a pre-indexed, immutable display clipping context from one or more UTM boundary rings.
 */
export function buildBoundaryClipContextFromUtmRings(
  rawRingsUtm: Point2D[][],
  invFn?: (utm: Point2D) => Point2D
): OfficialBoundaryClipContext | null {
  const ringsUtm: Point2D[][] = [];
  const triangulatedPolys: TriangleWithBBox[][] = [];
  const ringsLatLng: [number, number][][] = [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  let minLat = Infinity;
  let minLng = Infinity;
  let maxLat = -Infinity;
  let maxLng = -Infinity;

  for (const rawRing of rawRingsUtm) {
    const check = validateAndNormalizePolygonUtm(rawRing);
    const usableRingCCW =
      check.valid && check.cleanRingCCW.length >= 3
        ? check.cleanRingCCW
        : check.cleanRingCCW.length >= 3 && check.areaSqM >= 1
        ? check.cleanRingCCW
        : null;
    if (!usableRingCCW) continue;
    const tris = triangulateSimplePolygonCCW(usableRingCCW);
    if (tris.length === 0) continue;

    ringsUtm.push(usableRingCCW);
    triangulatedPolys.push(tris);

    for (const p of usableRingCCW) {
      if (p[0] < minX) minX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] > maxY) maxY = p[1];
    }

    if (invFn) {
      const latLngRing: [number, number][] = [];
      for (const p of check.cleanRingCCW) {
        try {
          const [lon, lat] = invFn(p);
          if (
            Number.isFinite(lat) &&
            Number.isFinite(lon) &&
            Math.abs(lat) <= 90 &&
            Math.abs(lon) <= 180
          ) {
            const clampedLat = Math.max(-85, Math.min(85, lat));
            latLngRing.push([clampedLat, lon]);
            if (clampedLat < minLat) minLat = clampedLat;
            if (lon < minLng) minLng = lon;
            if (clampedLat > maxLat) maxLat = clampedLat;
            if (lon > maxLng) maxLng = lon;
          }
        } catch {
          // ignore unprojectable vertex
        }
      }
      if (latLngRing.length >= 3) {
        ringsLatLng.push(latLngRing);
      }
    }
  }

  if (ringsUtm.length === 0) return null;

  return {
    ringsUtm,
    triangulatedPolys,
    bboxUtm: [minX, minY, maxX, maxY],
    ringsLatLng,
    bboxLatLng: Number.isFinite(minLat)
      ? [minLat, minLng, maxLat, maxLng]
      : [-85, -180, 85, 180],
  };
}

/**
 * Resolves the official Farm Boundary clip context from current state & subdivision result.
 * Returns `null` when no official boundary has been created or imported yet (allowing normal map use).
 */
export function resolveOfficialBoundaryContext(
  subdivisionState: LandSubdivisionState,
  subdivisionResult: SubdivisionComputationResult | null
): OfficialBoundaryClipContext | null {
  if (!subdivisionResult || !subdivisionResult.bring || subdivisionResult.bring.length < 3) {
    return null;
  }

  const hasExplicitBoundary =
    (Array.isArray(subdivisionState.boundaryItems) &&
      subdivisionState.boundaryItems.length > 0 &&
      subdivisionState.selectedBoundaryIndex >= 0) ||
    Boolean(
      subdivisionState.prebuiltSubdivision?.boundaryRingLonLat &&
        subdivisionState.prebuiltSubdivision.boundaryRingLonLat.length >= 3
    );

  if (!hasExplicitBoundary) {
    return null;
  }

  const rawBoundaryRingsUtm: Point2D[][] = [subdivisionResult.bring];

  // MultiPolygon official boundary support: gather sibling parts belonging to the selected MultiPolygon feature
  const selectedItem =
    subdivisionState.selectedBoundaryIndex >= 0
      ? subdivisionState.boundaryItems[subdivisionState.selectedBoundaryIndex] || null
      : null;

  if (
    selectedItem &&
    selectedItem.rawGeometryType === 'MultiPolygon' &&
    subdivisionState.boundaryItems.length > 1
  ) {
    const baseName = stripMultiPartSuffix(selectedItem.name);
    subdivisionState.boundaryItems.forEach((item, idx) => {
      if (idx === subdivisionState.selectedBoundaryIndex) return;
      if (item.rawGeometryType !== 'MultiPolygon') return;
      if (stripMultiPartSuffix(item.name) !== baseName) return;
      if (!item.coords || item.coords.length < 3) return;
      try {
        const projected = item.coords.map((pt) => subdivisionResult.fwd(pt));
        if (projected.length >= 3) {
          rawBoundaryRingsUtm.push(projected);
        }
      } catch {
        // ignore unprojectable part
      }
    });
  }

  return buildBoundaryClipContextFromUtmRings(rawBoundaryRingsUtm, subdivisionResult.inv);
}

/**
 * Builds an inverse Earth polygon (`WORLD \ BOUNDARY_HOLES`) for Leaflet SVG rendering
 * with `fillRule: 'evenodd'`, hiding every basemap tile outside the Farm Boundary across any pan & zoom.
 */
export function buildInverseWorldMaskLatLngs(
  boundaryRingsLatLng: [number, number][][]
): [number, number][][] {
  if (!Array.isArray(boundaryRingsLatLng) || boundaryRingsLatLng.length === 0) {
    return [];
  }

  const validHoles: [number, number][][] = [];
  for (const ring of boundaryRingsLatLng) {
    if (!Array.isArray(ring) || ring.length < 3) continue;
    const cleanHole: [number, number][] = [];
    for (const pt of ring) {
      if (
        Array.isArray(pt) &&
        pt.length >= 2 &&
        Number.isFinite(pt[0]) &&
        Number.isFinite(pt[1])
      ) {
        cleanHole.push([Math.max(-85, Math.min(85, pt[0])), pt[1]]);
      }
    }
    if (cleanHole.length >= 3) {
      validHoles.push(cleanHole);
    }
  }

  if (validHoles.length === 0) return [];
  return [WORLD_OUTER_MASK_RING_LATLNG, ...validHoles];
}

/**
 * Checks if a UTM coordinate lies inside or on the edge of the official Farm Boundary.
 */
export function isPointInBoundaryContextUtm(
  ptUtm: Point2D,
  ctx: OfficialBoundaryClipContext,
  eps = 1e-4
): boolean {
  if (
    !Number.isFinite(ptUtm[0]) ||
    !Number.isFinite(ptUtm[1]) ||
    ptUtm[0] < ctx.bboxUtm[0] - eps ||
    ptUtm[0] > ctx.bboxUtm[2] + eps ||
    ptUtm[1] < ctx.bboxUtm[1] - eps ||
    ptUtm[1] > ctx.bboxUtm[3] + eps
  ) {
    return false;
  }

  for (let r = 0; r < ctx.ringsUtm.length; r++) {
    if (isPointInRingUtm(ptUtm, ctx.ringsUtm[r], eps)) {
      return true;
    }
  }
  return false;
}

/**
 * Fast exact containment check: true only when `subjectRing` lies 100% strictly inside a single boundary polygon
 * with zero edge crossings (meaning original ring can be displayed cleanly with zero triangulation work).
 */
function isPolygonCompletelyInsideSingleBoundaryRing(
  subjectRing: Point2D[],
  subjectBBox: [number, number, number, number],
  boundaryRing: Point2D[]
): boolean {
  const bBBox = computeRingBBoxUtm(boundaryRing);
  if (
    subjectBBox[0] < bBBox[0] - 1e-4 ||
    subjectBBox[2] > bBBox[2] + 1e-4 ||
    subjectBBox[1] < bBBox[1] - 1e-4 ||
    subjectBBox[3] > bBBox[3] + 1e-4
  ) {
    return false;
  }

  if (!isPointInRingUtm(subjectRing[0], boundaryRing, 1e-4)) {
    return false;
  }

  const sn = subjectRing.length;
  const bn = boundaryRing.length;

  for (let i = 0; i < sn; i++) {
    const a1 = subjectRing[i];
    const a2 = subjectRing[(i + 1) % sn];
    for (let j = 0; j < bn; j++) {
      const b1 = boundaryRing[j];
      const b2 = boundaryRing[(j + 1) % bn];
      if (segmentsProperlyOrEdgeIntersect(a1, a2, b1, b2)) {
        return false;
      }
    }
  }

  // Ensure boundary isn't completely nested inside subject polygon
  if (isPointInRingUtm(boundaryRing[0], subjectRing, 1e-4)) {
    return false;
  }

  return true;
}

/**
 * Non-mutating polygon display clipper.
 * Returns clipped ring(s) strictly inside the official Farm Boundary in UTM meters.
 */
export function clipPolygonRingToBoundaryUtm(
  ringUtm: Point2D[],
  ctx: OfficialBoundaryClipContext
): Point2D[][] {
  if (!Array.isArray(ringUtm) || ringUtm.length < 3) return [];

  const subjBBox = computeRingBBoxUtm(ringUtm);
  if (!bboxesOverlap(subjBBox, ctx.bboxUtm)) {
    return [];
  }

  // Fast path: polygon lies 100% inside one boundary ring without touching or crossing any edge
  for (let r = 0; r < ctx.ringsUtm.length; r++) {
    if (isPolygonCompletelyInsideSingleBoundaryRing(ringUtm, subjBBox, ctx.ringsUtm[r])) {
      return [ringUtm.map((p) => [p[0], p[1]])];
    }
  }

  const validSubj = validateAndNormalizePolygonUtm(ringUtm);
  if (!validSubj.valid || validSubj.cleanRingCCW.length < 3) {
    return [];
  }

  const allInsideRings: Point2D[][] = [];
  for (let r = 0; r < ctx.triangulatedPolys.length; r++) {
    const clipped = intersectPolygonWithTriangulatedBoundary(
      validSubj.cleanRingCCW,
      ctx.triangulatedPolys[r]
    );
    for (const ir of clipped.insideRingsUtm) {
      if (ir.length >= 3 && Math.abs(signedRingArea(ir)) > 0.01) {
        allInsideRings.push(ir);
      }
    }
  }

  return allInsideRings;
}

function segmentIntersectionParam(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D
): number[] {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const denom = rx * sy - ry * sx;

  if (Math.abs(denom) > 1e-10) {
    const qpx = c[0] - a[0];
    const qpy = c[1] - a[1];
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * ry - qpy * rx) / denom;
    if (t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
      return [Math.max(0, Math.min(1, t))];
    }
    return [];
  }

  // Collinear fallback: project c and d onto segment a->b
  const rLenSq = rx * rx + ry * ry;
  if (rLenSq < 1e-12) return [];
  const crossCol = Math.abs((c[0] - a[0]) * ry - (c[1] - a[1]) * rx);
  if (crossCol > 1e-4 * Math.sqrt(rLenSq)) return [];

  const tc = ((c[0] - a[0]) * rx + (c[1] - a[1]) * ry) / rLenSq;
  const td = ((d[0] - a[0]) * rx + (d[1] - a[1]) * ry) / rLenSq;
  const out: number[] = [];
  if (tc >= -1e-6 && tc <= 1 + 1e-6) out.push(Math.max(0, Math.min(1, tc)));
  if (td >= -1e-6 && td <= 1 + 1e-6) out.push(Math.max(0, Math.min(1, td)));
  return out;
}

/**
 * Non-mutating polyline display clipper.
 * Returns sub-polyline(s) lying strictly inside the official Farm Boundary in UTM meters.
 */
export function clipPolylineToBoundaryUtm(
  coordsUtm: Point2D[],
  ctx: OfficialBoundaryClipContext
): Point2D[][] {
  if (!Array.isArray(coordsUtm) || coordsUtm.length < 2) return [];

  const lineBBox = computeRingBBoxUtm(coordsUtm);
  if (!bboxesOverlap(lineBBox, ctx.bboxUtm)) {
    return [];
  }

  const outputLines: Point2D[][] = [];
  let activeChain: Point2D[] | null = null;

  const flushChain = () => {
    if (activeChain && activeChain.length >= 2) {
      outputLines.push(activeChain);
    }
    activeChain = null;
  };

  for (let i = 0; i < coordsUtm.length - 1; i++) {
    const A = coordsUtm[i];
    const B = coordsUtm[i + 1];
    if (!Number.isFinite(A[0]) || !Number.isFinite(A[1]) || !Number.isFinite(B[0]) || !Number.isFinite(B[1])) {
      flushChain();
      continue;
    }

    if (distSq2D(A, B) < 1e-8) continue;

    const segBBox: [number, number, number, number] = [
      Math.min(A[0], B[0]),
      Math.min(A[1], B[1]),
      Math.max(A[0], B[0]),
      Math.max(A[1], B[1]),
    ];
    if (!bboxesOverlap(segBBox, ctx.bboxUtm)) {
      flushChain();
      continue;
    }

    const rawTs: number[] = [0, 1];
    for (let r = 0; r < ctx.ringsUtm.length; r++) {
      const bRing = ctx.ringsUtm[r];
      const bn = bRing.length;
      for (let j = 0; j < bn; j++) {
        const C = bRing[j];
        const D = bRing[(j + 1) % bn];
        const hits = segmentIntersectionParam(A, B, C, D);
        for (const t of hits) rawTs.push(t);
      }
    }

    rawTs.sort((x, y) => x - y);
    const ts: number[] = [];
    for (const t of rawTs) {
      if (ts.length === 0 || t - ts[ts.length - 1] > 1e-6) {
        ts.push(t);
      }
    }

    for (let k = 0; k < ts.length - 1; k++) {
      const t0 = ts[k];
      const t1 = ts[k + 1];
      if (t1 - t0 <= 1e-6) continue;

      const mid: Point2D = [
        A[0] + ((t0 + t1) * 0.5) * (B[0] - A[0]),
        A[1] + ((t0 + t1) * 0.5) * (B[1] - A[1]),
      ];

      if (isPointInBoundaryContextUtm(mid, ctx, 1e-3)) {
        const p0: Point2D = [
          A[0] + t0 * (B[0] - A[0]),
          A[1] + t0 * (B[1] - A[1]),
        ];
        const p1: Point2D = [
          A[0] + t1 * (B[0] - A[0]),
          A[1] + t1 * (B[1] - A[1]),
        ];

        if (!activeChain) {
          activeChain = [p0, p1];
        } else {
          const last = activeChain[activeChain.length - 1];
          if (distSq2D(last, p0) <= 1e-4) {
            activeChain.push(p1);
          } else {
            flushChain();
            activeChain = [p0, p1];
          }
        }
      } else {
        flushChain();
      }
    }
  }

  flushChain();
  return outputLines;
}

/**
 * Returns an interior anchor point guaranteed to sit inside both the clipped feature and the Farm Boundary,
 * ensuring labels/badges NEVER leak outside the Farm Boundary.
 */
export function findSafeClippedLabelPointUtm(
  clippedRingsUtm: Point2D[][],
  preferredUtm: Point2D | null,
  ctx: OfficialBoundaryClipContext
): Point2D | null {
  if (!clippedRingsUtm || clippedRingsUtm.length === 0) return null;

  if (preferredUtm && isPointInBoundaryContextUtm(preferredUtm, ctx, -0.05)) {
    // Also verify preferred point sits inside one of the clipped rings
    for (const r of clippedRingsUtm) {
      if (isPointInRingUtm(preferredUtm, r, 1e-3)) {
        return preferredUtm;
      }
    }
  }

  // Pick largest clipped ring
  let bestRing = clippedRingsUtm[0];
  let bestArea = Math.abs(signedRingArea(bestRing));
  for (let i = 1; i < clippedRingsUtm.length; i++) {
    const a = Math.abs(signedRingArea(clippedRingsUtm[i]));
    if (a > bestArea) {
      bestArea = a;
      bestRing = clippedRingsUtm[i];
    }
  }

  if (bestRing.length < 3 || bestArea < 0.05) return null;

  // Try polygon vertex centroid first
  let sx = 0;
  let sy = 0;
  for (const p of bestRing) {
    sx += p[0];
    sy += p[1];
  }
  const centroid: Point2D = [sx / bestRing.length, sy / bestRing.length];
  if (
    isPointInRingUtm(centroid, bestRing, 1e-4) &&
    isPointInBoundaryContextUtm(centroid, ctx, 1e-4)
  ) {
    return centroid;
  }

  // Ear-clipped triangle centroid is mathematically guaranteed inside concave clipped pieces
  const check = validateAndNormalizePolygonUtm(bestRing);
  if (check.valid) {
    const tris = triangulateSimplePolygonCCW(check.cleanRingCCW);
    let maxTriArea = -1;
    let bestTriPt: Point2D | null = null;
    for (const tri of tris) {
      const [a, b, c] = tri.pts;
      const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * 0.5;
      const mid: Point2D = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
      if (area > maxTriArea && isPointInBoundaryContextUtm(mid, ctx, 1e-4)) {
        maxTriArea = area;
        bestTriPt = mid;
      }
    }
    if (bestTriPt) return bestTriPt;
  }

  return null;
}

/**
 * Helper to project WGS84 [lon, lat] rings quickly with safe geographic bbox pre-filtering.
 */
export function isLonLatWithinExpandedBoundaryBox(
  lonLatCoords: Point2D[],
  ctx: OfficialBoundaryClipContext,
  marginDeg = 1.0
): boolean {
  const [minLat, minLng, maxLat, maxLng] = ctx.bboxLatLng;
  for (let i = 0; i < lonLatCoords.length; i++) {
    const lon = lonLatCoords[i][0];
    const lat = lonLatCoords[i][1];
    if (
      Number.isFinite(lon) &&
      Number.isFinite(lat) &&
      lat >= minLat - marginDeg &&
      lat <= maxLat + marginDeg &&
      lon >= minLng - marginDeg &&
      lon <= maxLng + marginDeg
    ) {
      return true;
    }
  }
  return false;
}
