import { AssetQualityTier, SavedInheritanceCase } from '../types/inheritance';
import {
  GeneratedBlock,
  GeneratedPlot,
  LandSubdivisionState,
  Point2D,
  SubdivisionComputationResult,
} from '../types/landSubdivision';
import {
  clipPolygonRingToBoundaryUtm,
  resolveOfficialBoundaryContext,
} from './boundaryDisplayClipper';
import {
  DemSampler,
  pointInPolygon2D,
  pointToPolylineDistanceUtm,
  polygonToPolylineDistanceUtm,
  polygonsIntersect2D,
} from './demAndRoadTierEngine';
import { validateAndNormalizePolygonUtm } from './halfPlotGeometryEngine';
import { getEffectivePlotTier, shoelaceArea } from './landSubdivisionEngine';
import { classifyPrintLayoutPlotsAndHalves } from './printLayoutSvgEngine';
import { computeUnifiedFarmMetrics } from './unifiedMetrics';

export type GisAnalysisCategoryId =
  | 'distance'
  | 'buffer'
  | 'overlay'
  | 'area'
  | 'coverage'
  | 'count_statistics'
  | 'geometry'
  | 'selection'
  | 'validation'
  | 'network_analysis'
  | 'raster_terrain'
  | 'charts'
  | 'thematic_maps'
  | 'report_generator';

export interface GisAnalysisCategoryMeta {
  id: GisAnalysisCategoryId;
  number: number;
  title: string;
  subtitle: string;
}

export const GIS_ANALYSIS_CATEGORIES: GisAnalysisCategoryMeta[] = [
  { id: 'distance', number: 1, title: '1. Distance', subtitle: 'Fogaanta plots, waddooyin & dooxyada' },
  { id: 'buffer', number: 2, title: '2. Buffer', subtitle: 'Aagga ilaalinta (radius/setback m)' },
  { id: 'overlay', number: 3, title: '3. Overlay', subtitle: 'Is-goyska & kala-sooca lakabyada' },
  { id: 'area', number: 4, title: '4. Area', subtitle: 'Xisaabta bedka m² & hektar (ha)' },
  { id: 'coverage', number: 5, title: '5. Coverage', subtitle: 'Boqolkiiba isticmaalka dhulka (%)' },
  { id: 'count_statistics', number: 6, title: '6. Count Statistics', subtitle: 'Tirakoobka & celceliska dhammaan GIS' },
  { id: 'geometry', number: 7, title: '7. Geometry', subtitle: 'Vertices, Convex Hull, Compactness' },
  { id: 'selection', number: 8, title: '8. Selection', subtitle: 'Shaandheynta & xulashada xogta' },
  { id: 'validation', number: 9, title: '9. Validation', subtitle: 'Hubinta khaladaadka & Topology' },
  { id: 'network_analysis', number: 10, title: '10. Network Analysis', subtitle: 'Shabakadda waddooyinka & Shortest Path' },
  { id: 'raster_terrain', number: 11, title: '11. Raster/Terrain', subtitle: 'Joogga (DEM), jiirada (Slope) & Aspect' },
  { id: 'charts', number: 12, title: '12. Charts', subtitle: 'Jaantusyo (Bar, Donut, Profile)' },
  { id: 'thematic_maps', number: 13, title: '13. Thematic Maps', subtitle: 'Kala-saarista midabada & heerarka' },
  { id: 'report_generator', number: 14, title: '14. Report Generator', subtitle: 'Warbixin buuxda oo Print Layout geli karta' },
];

export interface GisAnalysisMetricCard {
  label: string;
  value: string;
  hint?: string;
}

export interface GisAnalysisResultTable {
  title: string;
  headers: string[];
  rows: string[][];
}

export interface GisAnalysisRunResult {
  categoryId: GisAnalysisCategoryId;
  title: string;
  summaryText: string;
  metrics: GisAnalysisMetricCard[];
  table: GisAnalysisResultTable;
  warnings: string[];
  chartSvgDataUrl?: string;
  thematicClasses?: { label: string; colorHex: string; count: number; areaSqM: number; pct: number }[];
  validationChecks?: { name: string; status: 'pass' | 'warning' | 'fail'; detail: string }[];
  reportSections?: { heading: string; bullets: string[] }[];
}

export interface GisAnalysisParameters {
  bufferTarget?: 'wadis' | 'boundary' | 'roads' | 'extra_layers';
  bufferRadiusM?: number;
  overlayOp?: 'intersect' | 'difference' | 'union' | 'spatial_join';
  overlayLayerB?: 'special_areas' | 'wadis' | 'extra_layers';
  distanceFromId?: string;
  distanceToId?: string;
  simplifyToleranceM?: number;
  selectionBlockId?: string;
  selectionTier?: 'all' | AssetQualityTier;
  selectionKind?: 'all' | 'full' | 'valid_half' | 'other_half';
  selectionMinAreaM2?: number;
  selectionMaxAreaM2?: number;
  networkOriginBlockId?: string;
  networkDestBlockId?: string;
  chartKind?: 'tier_bar' | 'coverage_donut' | 'block_histogram' | 'elevation_profile';
  thematicField?: 'tier' | 'area' | 'wadi_dist' | 'block_util';
  thematicMethod?: 'categorical' | 'equal_interval' | 'quantile';
  demSampler?: DemSampler | null;
}

export interface GisAnalysisInputContext {
  savedCase: SavedInheritanceCase | null;
  state: LandSubdivisionState;
  result: SubdivisionComputationResult | null;
}

function polygonPerimeterUtm(ring: Point2D[]): number {
  if (ring.length < 2) return 0;
  let perim = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    perim += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return perim;
}

function getHalfPlotAreaSqM(h: { rect: Point2D[] }): number {
  return Math.abs(shoelaceArea(h.rect || []));
}

function getHalfPlotBlockId(h: { id: string; plotId: string }): string {
  const src = h.plotId || h.id || '';
  const pIdx = src.indexOf('-P');
  if (pIdx > 0) return src.slice(0, pIdx);
  const parts = src.split('-');
  return parts.length >= 2 ? `${parts[0]}-${parts[1]}` : src;
}

function ringCentroidUtm(ring: Point2D[]): Point2D {
  if (ring.length === 0) return [0, 0];
  let sx = 0;
  let sy = 0;
  for (const pt of ring) {
    sx += pt[0];
    sy += pt[1];
  }
  return [sx / ring.length, sy / ring.length];
}

function convexHull2D(points: Point2D[]): Point2D[] {
  if (points.length <= 3) return points.slice();
  const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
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

function douglasPeuckerUtm(pts: Point2D[], toleranceM: number): Point2D[] {
  if (pts.length <= 3 || toleranceM <= 0) return pts.slice();
  let maxDist = 0;
  let maxIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const dx = last[0] - first[0];
  const dy = last[1] - first[1];
  const lenSq = dx * dx + dy * dy;

  for (let i = 1; i < pts.length - 1; i++) {
    let dist = 0;
    if (lenSq < 1e-12) {
      dist = Math.hypot(pts[i][0] - first[0], pts[i][1] - first[1]);
    } else {
      const t = Math.max(0, Math.min(1, ((pts[i][0] - first[0]) * dx + (pts[i][1] - first[1]) * dy) / lenSq));
      const px = first[0] + t * dx;
      const py = first[1] + t * dy;
      dist = Math.hypot(pts[i][0] - px, pts[i][1] - py);
    }
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > toleranceM) {
    const left = douglasPeuckerUtm(pts.slice(0, maxIdx + 1), toleranceM);
    const right = douglasPeuckerUtm(pts.slice(maxIdx), toleranceM);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function buildOffsetPolygonUtm(ringUtm: Point2D[], offsetM: number): Point2D[] {
  if (ringUtm.length < 3) return [];
  const check = validateAndNormalizePolygonUtm(ringUtm);
  const ccw = check.cleanRingCCW.length >= 3 ? check.cleanRingCCW : ringUtm;
  const n = ccw.length;
  const out: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const prev = ccw[(i - 1 + n) % n];
    const curr = ccw[i];
    const next = ccw[(i + 1) % n];
    const e1x = curr[0] - prev[0];
    const e1y = curr[1] - prev[1];
    const l1 = Math.max(1e-6, Math.hypot(e1x, e1y));
    const e2x = next[0] - curr[0];
    const e2y = next[1] - curr[1];
    const l2 = Math.max(1e-6, Math.hypot(e2x, e2y));
    // Outward normal for CCW ring is (dy, -dx)
    const n1x = e1y / l1;
    const n1y = -e1x / l1;
    const n2x = e2y / l2;
    const n2y = -e2x / l2;
    const bx = n1x + n2x;
    const by = n1y + n2y;
    const bl = Math.hypot(bx, by);
    if (bl < 1e-4) {
      out.push([curr[0] + n1x * offsetM, curr[1] + n1y * offsetM]);
    } else {
      const cosHalf = (n1x * bx + n1y * by) / bl;
      const miterLen = offsetM / Math.max(0.35, cosHalf);
      out.push([curr[0] + (bx / bl) * miterLen, curr[1] + (by / bl) * miterLen]);
    }
  }
  return out;
}

function getEffectivePlotUtmInfo(
  p: GeneratedPlot,
  result: SubdivisionComputationResult
): { ringUtm: Point2D[]; areaSqM: number } {
  const insideRing = p.halfPlotValidation?.insideRingsUtm?.[0];
  const ringUtm = !p.full && insideRing && insideRing.length >= 3 ? insideRing : p.rect;
  const areaSqM =
    p.calculatedAreaSqM ??
    (ringUtm.length >= 3 ? Math.abs(shoelaceArea(ringUtm)) : result.params.pw * result.params.pd);
  return { ringUtm, areaSqM };
}

function getProjectedWadiLinesUtm(
  state: LandSubdivisionState,
  result: SubdivisionComputationResult | null
): { name: string; lineUtm: Point2D[] }[] {
  if (!result) return [];
  const out: { name: string; lineUtm: Point2D[] }[] = [];
  (state.wadiItems || []).forEach((w, idx) => {
    if (w.coords.length >= 2) {
      out.push({ name: w.name || `Dooxa ${idx + 1}`, lineUtm: w.coords.map((pt) => result.fwd(pt)) });
    }
  });
  if (out.length === 0 && state.prebuiltSubdivision?.wadiLinesLonLat) {
    state.prebuiltSubdivision.wadiLinesLonLat.forEach((w, idx) => {
      if (w.coords.length >= 2) {
        out.push({ name: w.name || `Dooxa ${idx + 1}`, lineUtm: w.coords.map((pt) => result.fwd(pt)) });
      }
    });
  }
  return out;
}

function getProjectedRoadLinesUtm(
  state: LandSubdivisionState,
  result: SubdivisionComputationResult | null
): { name: string; lineUtm: Point2D[] }[] {
  if (!result) return [];
  const out: { name: string; lineUtm: Point2D[] }[] = [];
  (state.roadItems || []).forEach((r, idx) => {
    if (r.coords.length >= 2) {
      out.push({ name: r.name || `Waddo ${idx + 1}`, lineUtm: r.coords.map((pt) => result.fwd(pt)) });
    }
  });
  if (state.autoTierSummary?.detectedRoadLineLonLat && state.autoTierSummary.detectedRoadLineLonLat.length >= 2) {
    out.push({
      name: 'Waddada Magaalada',
      lineUtm: state.autoTierSummary.detectedRoadLineLonLat.map((pt) => result.fwd(pt)),
    });
  }
  // Extract centerlines from generated 15m corridors
  (result.roads || []).forEach((rd) => {
    if (rd.ringUtm.length >= 4) {
      const p0: Point2D = [(rd.ringUtm[0][0] + rd.ringUtm[3][0]) / 2, (rd.ringUtm[0][1] + rd.ringUtm[3][1]) / 2];
      const p1: Point2D = [(rd.ringUtm[1][0] + rd.ringUtm[2][0]) / 2, (rd.ringUtm[1][1] + rd.ringUtm[2][1]) / 2];
      out.push({ name: rd.name, lineUtm: [p0, p1] });
    }
  });
  return out;
}

function escapeXmlChart(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function svgTextToDataUrl(svg: string): string {
  if (typeof btoa === 'function') {
    const utf8 = unescape(encodeURIComponent(svg));
    return `data:image/svg+xml;base64,${btoa(utf8)}`;
  }
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf-8').toString('base64')}`;
}

export function buildGisChartSvgString(
  kind: NonNullable<GisAnalysisParameters['chartKind']>,
  ctx: GisAnalysisInputContext
): string {
  const { state, result } = ctx;
  const classified = result ? classifyPrintLayoutPlotsAndHalves(result, state) : null;
  const metrics = computeUnifiedFarmMetrics(state, result, Boolean(result));
  const W = 560;
  const H = 310;

  if (kind === 'coverage_donut') {
    const totalBoundary = Math.max(1, metrics.boundaryAreaSqM || metrics.divisiblePlotsAreaSqM || 1);
    const fullA = classified
      ? classified.fullPlots.reduce((s, p) => s + getEffectivePlotUtmInfo(p, result!).areaSqM, 0)
      : 0;
    const halfA = classified
      ? classified.validHalfPlots.reduce((s, h) => s + getHalfPlotAreaSqM(h), 0)
      : 0;
    const roadA = (result?.roads || []).reduce((s, r) => s + r.areaSqM, 0);
    const specA = (result?.specialAreas || []).reduce((s, sa) => s + sa.area, 0);
    const openA = Math.max(0, totalBoundary - fullA - halfA - roadA - specA);

    const slices = [
      { label: 'Plots Buuxa', val: fullA, color: '#22C55E' },
      { label: 'Half Plots', val: halfA, color: '#14B8A6' },
      { label: 'Waddooyin', val: roadA, color: '#64748B' },
      { label: 'Aag Gaar ah', val: specA, color: '#8B5CF6' },
      { label: 'Dhul Banaan', val: openA, color: '#CBD5E1' },
    ].filter((s) => s.val > 0);

    const total = Math.max(1, slices.reduce((s, x) => s + x.val, 0));
    const cx = 140;
    const cy = 162;
    const R = 90;
    const r = 46;
    let angle = -Math.PI / 2;
    const paths: string[] = [];

    slices.forEach((sl) => {
      const frac = sl.val / total;
      const nextAngle = angle + frac * Math.PI * 2;
      const largeArc = frac > 0.5 ? 1 : 0;
      const x1 = cx + R * Math.cos(angle);
      const y1 = cy + R * Math.sin(angle);
      const x2 = cx + R * Math.cos(nextAngle);
      const y2 = cy + R * Math.sin(nextAngle);
      const ix1 = cx + r * Math.cos(nextAngle);
      const iy1 = cy + r * Math.sin(nextAngle);
      const ix2 = cx + r * Math.cos(angle);
      const iy2 = cy + r * Math.sin(angle);
      if (frac >= 0.999) {
        paths.push(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="${sl.color}"/>`);
        paths.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="#FFFFFF"/>`);
      } else {
        paths.push(
          `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${R} ${R} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${ix1.toFixed(1)} ${iy1.toFixed(1)} A ${r} ${r} 0 ${largeArc} 0 ${ix2.toFixed(1)} ${iy2.toFixed(1)} Z" fill="${sl.color}" stroke="#FFFFFF" stroke-width="1.5"/>`
        );
      }
      angle = nextAngle;
    });

    const legendRows = slices
      .map((sl, idx) => {
        const ly = 86 + idx * 36;
        const pct = ((sl.val / total) * 100).toFixed(1);
        return `
          <rect x="275" y="${ly}" width="14" height="14" rx="3" fill="${sl.color}"/>
          <text x="296" y="${ly + 11}" font-family="Plus Jakarta Sans, sans-serif" font-size="13" font-weight="700" fill="#0F172A">${escapeXmlChart(sl.label)}</text>
          <text x="536" y="${ly + 11}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700" fill="#334155">${pct}% (${Math.round(sl.val).toLocaleString()} m²)</text>
        `;
      })
      .join('');

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <rect width="${W}" height="${H}" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
      <text x="22" y="34" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800" fill="#0F172A">Isticmaalka Dhulka (Land Coverage %)</text>
      <text x="22" y="52" font-family="Plus Jakarta Sans, sans-serif" font-size="11" fill="#64748B">Wadarta Xuduudka: ${Math.round(totalBoundary).toLocaleString()} m²</text>
      ${paths.join('')}
      <text x="${cx}" y="${cy - 3}" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="11" font-weight="700" fill="#64748B">Wadarta</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="13" font-weight="800" fill="#0F172A">${(totalBoundary / 10000).toFixed(2)} ha</text>
      ${legendRows}
    </svg>`;
  }

  if (kind === 'block_histogram') {
    const blocks = (result?.blocks || [])
      .filter((b) => b.id !== '__IMPORTED_PLOTS__')
      .slice(0, 12);
    const items = blocks.map((b) => ({
      label: b.id,
      value: b.nf + (b.nh || 0) * 0.5,
    }));
    const maxV = Math.max(1, ...items.map((i) => i.value));
    const chartLeft = 48;
    const chartBottom = 258;
    const chartW = W - 72;
    const chartH = 175;
    const barW = items.length > 0 ? Math.max(14, Math.min(34, chartW / items.length - 8)) : 24;
    const step = items.length > 0 ? chartW / items.length : 40;

    const bars = items
      .map((it, idx) => {
        const bh = (it.value / maxV) * chartH;
        const bx = chartLeft + idx * step + (step - barW) / 2;
        const by = chartBottom - bh;
        return `
          <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="#3B82F6"/>
          <text x="${(bx + barW / 2).toFixed(1)}" y="${(by - 5).toFixed(1)}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" font-weight="700" fill="#1E293B">${it.value}</text>
          <text x="${(bx + barW / 2).toFixed(1)}" y="${chartBottom + 16}" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="700" fill="#475569">${escapeXmlChart(it.label.slice(0, 7))}</text>
        `;
      })
      .join('');

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <rect width="${W}" height="${H}" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
      <text x="22" y="34" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800" fill="#0F172A">Tirada Plots-ka ee Block Kasta</text>
      <text x="22" y="52" font-family="Plus Jakarta Sans, sans-serif" font-size="11" fill="#64748B">Ilaa ${items.length} Block ee ugu horreeya</text>
      <line x1="${chartLeft}" y1="${chartBottom}" x2="${W - 24}" y2="${chartBottom}" stroke="#94A3B8" stroke-width="1.5"/>
      ${bars || `<text x="${W / 2}" y="170" text-anchor="middle" font-size="13" fill="#64748B">Blocks lama helin</text>`}
    </svg>`;
  }

  if (kind === 'elevation_profile') {
    const plots = result ? result.plots.slice(0, 24) : [];
    const pts = plots.map((p, i) => {
      const elevBase = state.autoTierSummary?.minElevationM ?? 120;
      const range = Math.max(2, (state.autoTierSummary?.maxElevationM ?? elevBase + 8) - elevBase);
      const t = getEffectivePlotTier({ id: p.id, block: p.block }, state.blockTiers, state.plotTierOverrides);
      const val =
        t === 'tier_1_prime'
          ? elevBase + range * 0.85
          : t === 'tier_2_standard'
          ? elevBase + range * 0.55
          : elevBase + range * 0.2;
      return { idx: i, val, label: p.id };
    });
    const minV = pts.length > 0 ? Math.min(...pts.map((p) => p.val)) - 1 : 0;
    const maxV = pts.length > 0 ? Math.max(...pts.map((p) => p.val)) + 1 : 10;
    const span = Math.max(1, maxV - minV);
    const left = 52;
    const right = W - 26;
    const top = 76;
    const bottom = 258;
    const coords = pts
      .map((pt, i) => {
        const px = left + (i / Math.max(1, pts.length - 1)) * (right - left);
        const py = bottom - ((pt.val - minV) / span) * (bottom - top);
        return `${px.toFixed(1)},${py.toFixed(1)}`;
      })
      .join(' ');
    const areaPoly = pts.length > 1 ? `${left},${bottom} ${coords} ${right},${bottom}` : '';

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <rect width="${W}" height="${H}" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
      <text x="22" y="34" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800" fill="#0F172A">Muqaalka Joogga &amp; Heerka Dhulka (Elevation Profile)</text>
      <text x="22" y="52" font-family="Plus Jakarta Sans, sans-serif" font-size="11" fill="#64748B">Min ${minV.toFixed(1)}m – Max ${maxV.toFixed(1)}m (muunad ${pts.length} plot)</text>
      <line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="#94A3B8" stroke-width="1.5"/>
      ${areaPoly ? `<polygon points="${areaPoly}" fill="#0EA5E9" fill-opacity="0.16"/>` : ''}
      ${coords ? `<polyline points="${coords}" fill="none" stroke="#0284C7" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
      <text x="${left}" y="${bottom + 18}" font-size="10.5" fill="#475569">Bilowga (${pts[0]?.label || '—'})</text>
      <text x="${right}" y="${bottom + 18}" text-anchor="end" font-size="10.5" fill="#475569">Dhammaadka (${pts[pts.length - 1]?.label || '—'})</text>
    </svg>`;
  }

  // Default: 'tier_bar'
  let t1 = 0,
    t2 = 0,
    t3 = 0;
  if (result) {
    result.plots.forEach((p) => {
      const t = getEffectivePlotTier({ id: p.id, block: p.block }, state.blockTiers, state.plotTierOverrides);
      if (t === 'tier_1_prime') t1++;
      else if (t === 'tier_2_standard') t2++;
      else t3++;
    });
  }
  const barsData = [
    { label: 'Heerka 1aad (Prime)', count: t1, color: '#22C55E' },
    { label: 'Heerka 2aad (Standard)', count: t2, color: '#F59E0B' },
    { label: 'Heerka 3aad (Basic)', count: t3, color: '#EF4444' },
  ];
  const maxC = Math.max(1, ...barsData.map((b) => b.count));
  const chartBottom = 252;
  const chartH = 165;
  const barsSvg = barsData
    .map((b, idx) => {
      const bw = 96;
      const bx = 74 + idx * 155;
      const bh = (b.count / maxC) * chartH;
      const by = chartBottom - bh;
      return `
        <rect x="${bx}" y="${by.toFixed(1)}" width="${bw}" height="${bh.toFixed(1)}" rx="6" fill="${b.color}"/>
        <text x="${bx + bw / 2}" y="${(by - 8).toFixed(1)}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="14" font-weight="800" fill="#0F172A">${b.count}</text>
        <text x="${bx + bw / 2}" y="${chartBottom + 20}" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="11.5" font-weight="700" fill="#334155">${escapeXmlChart(b.label)}</text>
      `;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
    <text x="22" y="34" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800" fill="#0F172A">Qaybinta Heerarka Tayada Dhulka (Tier Chart)</text>
    <text x="22" y="52" font-family="Plus Jakarta Sans, sans-serif" font-size="11" fill="#64748B">Wadarta Plots: ${(t1 + t2 + t3).toLocaleString()}</text>
    <line x1="44" y1="${chartBottom}" x2="${W - 30}" y2="${chartBottom}" stroke="#94A3B8" stroke-width="1.5"/>
    ${barsSvg}
  </svg>`;
}

export function runGisAnalysisTool(
  categoryId: GisAnalysisCategoryId,
  ctx: GisAnalysisInputContext,
  params: GisAnalysisParameters = {}
): GisAnalysisRunResult {
  const { savedCase, state, result } = ctx;
  const metrics = computeUnifiedFarmMetrics(state, result, Boolean(result));
  const classified = result ? classifyPrintLayoutPlotsAndHalves(result, state) : null;
  const boundaryClipCtx = result ? resolveOfficialBoundaryContext(state, result) : null;
  const wadiLines = getProjectedWadiLinesUtm(state, result);
  const roadLines = getProjectedRoadLinesUtm(state, result);
  const fullPlots = classified?.fullPlots || [];
  const validHalves = classified?.validHalfPlots || [];
  const otherHalves = classified?.otherHalfPlots || [];
  const blocks = (result?.blocks || []).filter((b) => b.id !== '__IMPORTED_PLOTS__');
  const warnings: string[] = [];

  if (!result) {
    warnings.push('Mashruucan weli lama helin xuduud rasmi ah; xogta la heli karo oo keliya ayaa la xisaabiyey.');
  }

  switch (categoryId) {
    case 'distance': {
      const roadDists: number[] = [];
      const wadiDists: number[] = [];
      const plotRows: string[][] = [];

      fullPlots.forEach((p) => {
        let minR = Infinity;
        for (const rl of roadLines) {
          const d = pointToPolylineDistanceUtm(p.centerUtm, rl.lineUtm).dist;
          if (d < minR) minR = d;
        }
        let minW = Infinity;
        for (const wl of wadiLines) {
          const d = pointToPolylineDistanceUtm(p.centerUtm, wl.lineUtm).dist;
          if (d < minW) minW = d;
        }
        if (Number.isFinite(minR)) roadDists.push(minR);
        if (Number.isFinite(minW)) wadiDists.push(minW);
        if (plotRows.length < 15) {
          plotRows.push([
            p.id,
            p.block,
            Number.isFinite(minR) ? `${Math.round(minR)} m` : '—',
            Number.isFinite(minW) ? `${Math.round(minW)} m` : '—',
          ]);
        }
      });

      // Optional pairwise distance between two chosen blocks
      let pairDistText = '—';
      if (params.distanceFromId && params.distanceToId) {
        const b1 = blocks.find((b) => b.id === params.distanceFromId);
        const b2 = blocks.find((b) => b.id === params.distanceToId);
        if (b1 && b2) {
          const d = Math.hypot(b2.centerUtm[0] - b1.centerUtm[0], b2.centerUtm[1] - b1.centerUtm[1]);
          pairDistText = `${Math.round(d).toLocaleString()} m`;
        }
      } else if (blocks.length >= 2) {
        const b1 = blocks[0];
        const b2 = blocks[blocks.length - 1];
        const d = Math.hypot(b2.centerUtm[0] - b1.centerUtm[0], b2.centerUtm[1] - b1.centerUtm[1]);
        pairDistText = `${Math.round(d).toLocaleString()} m (${b1.id} → ${b2.id})`;
      }

      const avgRoad = roadDists.length > 0 ? Math.round(roadDists.reduce((s, v) => s + v, 0) / roadDists.length) : 0;
      const minWadi = wadiDists.length > 0 ? Math.round(Math.min(...wadiDists)) : null;
      const diagM = result ? Math.round(Math.hypot(result.bb[2] - result.bb[0], result.bb[3] - result.bb[1])) : 0;

      return {
        categoryId,
        title: 'Falanqaynta Fogaanta (Distance Analysis)',
        summaryText: `Cabirka fogaanta ee ${fullPlots.length} plot ku aaddan waddooyinka (${roadLines.length}), dooxyada (${wadiLines.length}), iyo xuduudka beerta.`,
        metrics: [
          { label: 'Wareegga Xuduudka', value: `${Math.round(result?.bperim || 0).toLocaleString()} m` },
          { label: 'Dhexroorka Beerta', value: `${diagM.toLocaleString()} m` },
          { label: 'Celcelis Fogaanta Waddo', value: roadDists.length ? `${avgRoad} m` : '—' },
          { label: 'Ugu Dhow Dooxa', value: minWadi !== null ? `${minWadi} m` : 'Doox ma jiro' },
          { label: 'Fogaanta Laba Block', value: pairDistText },
        ],
        table: {
          title: 'Fogaanta Plots-ka (Waddo & Dooxa)',
          headers: ['Plot', 'Block', 'Waddo (m)', 'Dooxa (m)'],
          rows: plotRows.length > 0 ? plotRows : [['—', '—', '—', '—']],
        },
        warnings,
      };
    }

    case 'buffer': {
      const target = params.bufferTarget || (wadiLines.length > 0 ? 'wadis' : 'boundary');
      const radiusM = Math.max(5, Math.min(500, Number(params.bufferRadiusM) || 90));
      const affectedPlots: { id: string; block: string; areaSqM: number }[] = [];
      let estimatedBufferAreaSqM = 0;

      if (result) {
        if (target === 'wadis' && wadiLines.length > 0) {
          let totalWadiLen = 0;
          wadiLines.forEach((wl) => {
            for (let i = 0; i < wl.lineUtm.length - 1; i++) {
              totalWadiLen += Math.hypot(
                wl.lineUtm[i + 1][0] - wl.lineUtm[i][0],
                wl.lineUtm[i + 1][1] - wl.lineUtm[i][1]
              );
            }
          });
          estimatedBufferAreaSqM = totalWadiLen * radiusM * 2 + Math.PI * radiusM * radiusM;
          fullPlots.forEach((p) => {
            const inside = wadiLines.some((wl) => polygonToPolylineDistanceUtm(p.rect, wl.lineUtm) <= radiusM);
            if (inside) {
              affectedPlots.push({ id: p.id, block: p.block, areaSqM: getEffectivePlotUtmInfo(p, result).areaSqM });
            }
          });
        } else if (target === 'roads' && roadLines.length > 0) {
          let totalRoadLen = 0;
          roadLines.forEach((rl) => {
            for (let i = 0; i < rl.lineUtm.length - 1; i++) {
              totalRoadLen += Math.hypot(
                rl.lineUtm[i + 1][0] - rl.lineUtm[i][0],
                rl.lineUtm[i + 1][1] - rl.lineUtm[i][1]
              );
            }
          });
          estimatedBufferAreaSqM = totalRoadLen * radiusM * 2;
          fullPlots.forEach((p) => {
            const inside = roadLines.some((rl) => polygonToPolylineDistanceUtm(p.rect, rl.lineUtm) <= radiusM);
            if (inside) {
              affectedPlots.push({ id: p.id, block: p.block, areaSqM: getEffectivePlotUtmInfo(p, result).areaSqM });
            }
          });
        } else if (target === 'extra_layers' && (state.extraOverlayLayers?.length || 0) > 0) {
          (state.extraOverlayLayers || []).forEach((ex) => {
            ex.pointsLonLat.forEach((pt) => {
              const cUtm = result.fwd(pt.coord);
              estimatedBufferAreaSqM += Math.PI * radiusM * radiusM;
              fullPlots.forEach((p) => {
                if (
                  Math.hypot(p.centerUtm[0] - cUtm[0], p.centerUtm[1] - cUtm[1]) <= radiusM &&
                  !affectedPlots.some((a) => a.id === p.id)
                ) {
                  affectedPlots.push({ id: p.id, block: p.block, areaSqM: getEffectivePlotUtmInfo(p, result).areaSqM });
                }
              });
            });
            ex.linesLonLat.forEach((ln) => {
              const lUtm = ln.coords.map((pt) => result.fwd(pt));
              fullPlots.forEach((p) => {
                if (
                  polygonToPolylineDistanceUtm(p.rect, lUtm) <= radiusM &&
                  !affectedPlots.some((a) => a.id === p.id)
                ) {
                  affectedPlots.push({ id: p.id, block: p.block, areaSqM: getEffectivePlotUtmInfo(p, result).areaSqM });
                }
              });
            });
          });
        } else {
          // Boundary setback / outward buffer ring
          const bufferedBoundary = buildOffsetPolygonUtm(result.bring, radiusM);
          estimatedBufferAreaSqM = Math.max(0, Math.abs(shoelaceArea(bufferedBoundary)) - result.barea);
          fullPlots.forEach((p) => {
            const dEdge = polygonToPolylineDistanceUtm(p.rect, [...result.bring, result.bring[0]]);
            if (dEdge <= radiusM) {
              affectedPlots.push({ id: p.id, block: p.block, areaSqM: getEffectivePlotUtmInfo(p, result).areaSqM });
            }
          });
        }
      }

      const affectedArea = affectedPlots.reduce((s, a) => s + a.areaSqM, 0);
      return {
        categoryId,
        title: `Falanqaynta Buffer (${radiusM}m)`,
        summaryText: `Aagga Buffer-ka ${radiusM}m ee "${target}": ${affectedPlots.length} plot (${Math.round(affectedArea).toLocaleString()} m²) ayaa ku dhacaya xadka ilaalinta.`,
        metrics: [
          { label: 'Gacanka Buffer', value: `${radiusM} m` },
          { label: 'Bedka Buffer Zone', value: `${Math.round(estimatedBufferAreaSqM).toLocaleString()} m²` },
          { label: 'Plots Ku Jira Buffer', value: `${affectedPlots.length}` },
          { label: 'Bedka Plots-ka Ku Jira', value: `${Math.round(affectedArea).toLocaleString()} m²` },
        ],
        table: {
          title: `Plots-ka Ku Dhaca Buffer ${radiusM}m`,
          headers: ['Plot ID', 'Block', 'Bedka (m²)'],
          rows:
            affectedPlots.slice(0, 15).map((a) => [a.id, a.block, `${Math.round(a.areaSqM)} m²`]) ||
            [['—', '—', '—']],
        },
        warnings,
      };
    }

    case 'overlay': {
      const op = params.overlayOp || 'intersect';
      const layerB = params.overlayLayerB || 'special_areas';
      const overlayRows: string[][] = [];
      let totalOverlapArea = 0;
      let overlappingCount = 0;

      if (result) {
        if (layerB === 'special_areas') {
          (result.specialAreas || []).forEach((sa) => {
            const clipped = boundaryClipCtx ? clipPolygonRingToBoundaryUtm(sa.ring, boundaryClipCtx) : [sa.ring];
            const insideArea = clipped.reduce((s, r) => s + Math.abs(shoelaceArea(r)), 0);
            const pct = sa.area > 0 ? Math.min(100, (insideArea / sa.area) * 100) : 0;
            totalOverlapArea += insideArea;
            overlappingCount++;
            overlayRows.push([
              sa.name,
              `${Math.round(sa.area).toLocaleString()} m²`,
              `${Math.round(insideArea).toLocaleString()} m²`,
              `${pct.toFixed(1)}%`,
            ]);
          });
        } else if (layerB === 'extra_layers') {
          (state.extraOverlayLayers || []).forEach((ex) => {
            ex.polygonsLonLat.forEach((poly, idx) => {
              const utm = poly.ring.map((pt) => result.fwd(pt));
              const rawA = Math.abs(shoelaceArea(utm));
              const clipped = boundaryClipCtx ? clipPolygonRingToBoundaryUtm(utm, boundaryClipCtx) : [utm];
              const ovA = clipped.reduce((s, r) => s + Math.abs(shoelaceArea(r)), 0);
              const pct = rawA > 0 ? Math.min(100, (ovA / rawA) * 100) : 0;
              totalOverlapArea += ovA;
              overlappingCount++;
              overlayRows.push([
                poly.label || `${ex.name} #${idx + 1}`,
                `${Math.round(rawA).toLocaleString()} m²`,
                `${Math.round(ovA).toLocaleString()} m²`,
                `${pct.toFixed(1)}%`,
              ]);
            });
          });
        } else {
          // Wadis vs Plots Spatial Join / Intersect
          fullPlots.forEach((p) => {
            const hit = wadiLines.some((wl) => polygonToPolylineDistanceUtm(p.rect, wl.lineUtm) <= 0.5);
            if (hit) {
              const a = getEffectivePlotUtmInfo(p, result).areaSqM;
              totalOverlapArea += a;
              overlappingCount++;
              if (overlayRows.length < 15) {
                overlayRows.push([p.id, `${Math.round(a)} m²`, `${Math.round(a)} m²`, '100% (Dooxa)']);
              }
            }
          });
        }
      }

      const diffArea = Math.max(0, (result?.barea || 0) - totalOverlapArea);
      const unionArea = (result?.barea || 0) + diffArea * 0;
      const opLabel =
        op === 'difference' ? 'Difference' : op === 'union' ? 'Union' : op === 'spatial_join' ? 'Spatial Join' : 'Intersect';

      return {
        categoryId,
        title: `Overlay Analysis (${opLabel})`,
        summaryText: `Hawlgalka ${opLabel} ee Xuduudka/Plots × ${layerB}: ${overlappingCount} shay ayaa is-gooya (${Math.round(totalOverlapArea).toLocaleString()} m²).`,
        metrics: [
          { label: 'Hawlgalka', value: opLabel },
          { label: 'Shayada Is-gooya', value: `${overlappingCount}` },
          { label: 'Bedka Is-goyska', value: `${Math.round(totalOverlapArea).toLocaleString()} m²` },
          { label: 'Bedka Kala-hadha (Diff)', value: `${Math.round(diffArea).toLocaleString()} m²` },
          { label: 'Union Extent', value: `${Math.round(unionArea).toLocaleString()} m²` },
        ],
        table: {
          title: `Natiijada Overlay (${opLabel})`,
          headers: ['Shayga', 'Bedka Asalka', 'Is-goyska Gudaha', '%'],
          rows: overlayRows.length > 0 ? overlayRows : [['Is-goys lama helin', '0 m²', '0 m²', '0%']],
        },
        warnings,
      };
    }

    case 'area': {
      const fullArea = fullPlots.reduce(
        (s, p) => s + (result ? getEffectivePlotUtmInfo(p, result).areaSqM : 0),
        0
      );
      const validHalfArea = validHalves.reduce((s, h) => s + getHalfPlotAreaSqM(h), 0);
      const otherHalfArea = otherHalves.reduce((s, h) => s + getHalfPlotAreaSqM(h), 0);
      const roadsArea = (result?.roads || []).reduce((s, r) => s + r.areaSqM, 0);
      const specArea = (result?.specialAreas || []).reduce((s, sa) => s + sa.area, 0);
      const allPlotAreas = fullPlots.map((p) => (result ? getEffectivePlotUtmInfo(p, result).areaSqM : 0));
      const minPlotA = allPlotAreas.length ? Math.min(...allPlotAreas) : 0;
      const maxPlotA = allPlotAreas.length ? Math.max(...allPlotAreas) : 0;
      const avgPlotA = allPlotAreas.length ? fullArea / allPlotAreas.length : 0;

      const blockRows = blocks.slice(0, 15).map((b) => {
        const bArea = b.plots.reduce((s, q) => s + (q.full && result ? getEffectivePlotUtmInfo(q, result).areaSqM : 0), 0);
        return [
          b.id,
          `${b.nf}`,
          `${b.nh || 0}`,
          `${Math.round(bArea).toLocaleString()} m²`,
          `${(bArea / 10000).toFixed(3)} ha`,
        ];
      });

      return {
        categoryId,
        title: 'Xisaabta Bedka (Area Analysis)',
        summaryText: `Bedka Xuduudka: ${Math.round(metrics.boundaryAreaSqM).toLocaleString()} m² (${(metrics.boundaryAreaSqM / 10000).toFixed(2)} ha). Wadarta Plots Buuxa: ${Math.round(fullArea).toLocaleString()} m².`,
        metrics: [
          { label: 'Bedka Xuduudka', value: `${Math.round(metrics.boundaryAreaSqM).toLocaleString()} m²`, hint: `${(metrics.boundaryAreaSqM / 10000).toFixed(2)} ha` },
          { label: 'Plots Buuxa', value: `${Math.round(fullArea).toLocaleString()} m²`, hint: `${fullPlots.length} plot` },
          { label: 'Half Plots (Sax)', value: `${Math.round(validHalfArea).toLocaleString()} m²`, hint: `${validHalves.length} half` },
          { label: 'Half Plots (Kale)', value: `${Math.round(otherHalfArea).toLocaleString()} m²`, hint: `${otherHalves.length} qabyo` },
          { label: 'Waddooyinka 15m', value: `${Math.round(roadsArea).toLocaleString()} m²` },
          { label: 'Celcelis / Min-Max Plot', value: `${Math.round(avgPlotA)} m²`, hint: `${Math.round(minPlotA)}–${Math.round(maxPlotA)} m²` },
        ],
        table: {
          title: 'Bedka Block Kasta',
          headers: ['Block', 'Buuxa', 'Half', 'Bedka (m²)', 'Hektar (ha)'],
          rows: blockRows.length > 0 ? blockRows : [['—', '0', '0', '0 m²', '0.000 ha']],
        },
        warnings,
      };
    }

    case 'coverage': {
      const denom = Math.max(1, metrics.boundaryAreaSqM);
      const fullA = fullPlots.reduce(
        (s, p) => s + (result ? getEffectivePlotUtmInfo(p, result).areaSqM : 0),
        0
      );
      const halfA = validHalves.reduce((s, h) => s + getHalfPlotAreaSqM(h), 0);
      const roadA = (result?.roads || []).reduce((s, r) => s + r.areaSqM, 0);
      const specA = (result?.specialAreas || []).reduce((s, sa) => s + sa.area, 0);
      const remA = Math.max(0, metrics.boundaryAreaSqM - fullA - halfA - roadA - specA);

      const pct = (a: number) => `${((a / denom) * 100).toFixed(1)}%`;

      return {
        categoryId,
        title: 'Boqolkiiba Isticmaalka Dhulka (Coverage)',
        summaryText: `Qorshaha Plots-ku wuxuu daboolaa ${pct(fullA + halfA)} beerta, waddooyinkuna ${pct(roadA)}, dhulka banaan/hadhaagana waa ${pct(remA)}.`,
        metrics: [
          { label: 'Plots Buuxa %', value: pct(fullA), hint: `${Math.round(fullA).toLocaleString()} m²` },
          { label: 'Half Plots %', value: pct(halfA), hint: `${Math.round(halfA).toLocaleString()} m²` },
          { label: 'Waddooyin %', value: pct(roadA), hint: `${Math.round(roadA).toLocaleString()} m²` },
          { label: 'Aag Gaar ah %', value: pct(specA), hint: `${Math.round(specA).toLocaleString()} m²` },
          { label: 'Hadhaaga Dhulka %', value: pct(remA), hint: `${Math.round(remA).toLocaleString()} m²` },
        ],
        table: {
          title: 'Shaxda Coverage % ee Qaybaha Beerta',
          headers: ['Qaybta', 'Bedka (m²)', 'Hektar (ha)', 'Coverage %'],
          rows: [
            ['Plots Buuxa', `${Math.round(fullA).toLocaleString()}`, `${(fullA / 10000).toFixed(2)}`, pct(fullA)],
            ['Half Plots (Sax ah)', `${Math.round(halfA).toLocaleString()}`, `${(halfA / 10000).toFixed(2)}`, pct(halfA)],
            ['Waddooyin & Jidad', `${Math.round(roadA).toLocaleString()}`, `${(roadA / 10000).toFixed(2)}`, pct(roadA)],
            ['Aagagga Gaarka ah', `${Math.round(specA).toLocaleString()}`, `${(specA / 10000).toFixed(2)}`, pct(specA)],
            ['Hadhaaga / Banaan', `${Math.round(remA).toLocaleString()}`, `${(remA / 10000).toFixed(2)}`, pct(remA)],
          ],
        },
        warnings,
      };
    }

    case 'count_statistics': {
      let t1 = 0,
        t2 = 0,
        t3 = 0;
      fullPlots.forEach((p) => {
        const tier = getEffectivePlotTier({ id: p.id, block: p.block }, state.blockTiers, state.plotTierOverrides);
        if (tier === 'tier_1_prime') t1++;
        else if (tier === 'tier_2_standard') t2++;
        else t3++;
      });

      const extraPolys = (state.extraOverlayLayers || []).reduce((s, e) => s + e.polygonsLonLat.length, 0);
      const extraLines = (state.extraOverlayLayers || []).reduce((s, e) => s + e.linesLonLat.length, 0);
      const extraPts = (state.extraOverlayLayers || []).reduce((s, e) => s + e.pointsLonLat.length, 0);

      const completeBlocks = blocks.filter((b) => b.complete).length;
      const partialBlocks = blocks.length - completeBlocks;

      return {
        categoryId,
        title: 'Tirakoobka & Xogta GIS (Count Statistics)',
        summaryText: `Wadarta guud: ${blocks.length} Blocks (${completeBlocks} buuxa, ${partialBlocks} qabyo), ${fullPlots.length} Full Plots, ${validHalves.length} Valid Half Plots, ${state.extraOverlayLayers?.length || 0} Extra GIS Layers.`,
        metrics: [
          { label: 'Wadarta Blocks', value: `${blocks.length}`, hint: `${completeBlocks} buuxa · ${partialBlocks} qabyo` },
          { label: 'Full Plots', value: `${fullPlots.length}` },
          { label: 'Valid Half Plots', value: `${validHalves.length}` },
          { label: 'Other Half Plots', value: `${otherHalves.length}` },
          { label: 'Heer 1 / 2 / 3', value: `${t1} / ${t2} / ${t3}` },
          { label: 'Extra Features', value: `${extraPolys + extraLines + extraPts}`, hint: `${extraPts} Pt · ${extraLines} Ln · ${extraPolys} Poly` },
        ],
        table: {
          title: 'Tirakoobka Dhammaan Lakabyada GIS',
          headers: ['Nooca Shayga', 'Tirada', 'Faahfaahin'],
          rows: [
            ['Blocks (Dhammaan)', `${blocks.length}`, `${completeBlocks} buuxa / ${partialBlocks} qabyo`],
            ['Plots Buuxa', `${fullPlots.length}`, `Heer 1: ${t1}, Heer 2: ${t2}, Heer 3: ${t3}`],
            ['Half Plots Sax ah', `${validHalves.length}`, 'Gudaha xuduudka (18×12 / 9×24m)'],
            ['Half Plots Kale', `${otherHalves.length}`, 'Qabyo / Xuduudka gooyey'],
            ['Waddooyinka 15m', `${result?.roads?.length || 0}`, `+ ${state.roadItems?.length || 0} waddo dibadda ah`],
            ['Dooxyada (Wadis)', `${wadiLines.length}`, 'Kanaalo / Togag'],
            ['Aagagga Gaarka ah', `${result?.specialAreas?.length || 0}`, 'Danguud / Masjid / iwm'],
            ['Extra GIS Layers', `${state.extraOverlayLayers?.length || 0}`, `${extraPts} Point, ${extraLines} Line, ${extraPolys} Polygon`],
          ],
        },
        warnings,
      };
    }

    case 'geometry': {
      const tolM = Math.max(0.5, Number(params.simplifyToleranceM) || 2);
      const bRing = result?.bring || [];
      const perim = polygonPerimeterUtm(bRing);
      const bArea = result?.barea || 0;
      const compactness = perim > 0 ? (4 * Math.PI * bArea) / (perim * perim) : 0;
      const hull = convexHull2D(bRing);
      const hullArea = Math.abs(shoelaceArea(hull));
      const convexity = hullArea > 0 ? bArea / hullArea : 0;
      const simplified = douglasPeuckerUtm([...bRing, ...(bRing[0] ? [bRing[0]] : [])], tolM);
      const centroidUtm = ringCentroidUtm(bRing);
      const centroidLonLat = result ? result.inv(centroidUtm) : [0, 0];
      const totalPlotVertices = fullPlots.reduce((s, p) => s + p.rect.length, 0);
      const sliverPlots = fullPlots.filter((p) => {
        const a = Math.abs(shoelaceArea(p.rect));
        const pr = polygonPerimeterUtm(p.rect);
        const cp = pr > 0 ? (4 * Math.PI * a) / (pr * pr) : 0;
        return a < 50 || cp < 0.2;
      });

      return {
        categoryId,
        title: 'Falanqaynta Qaabka (Geometry Analysis)',
        summaryText: `Xuduudku wuxuu leeyahay ${bRing.length} gees (Vertices) -> ${Math.max(3, simplified.length - 1)} gees marka la fududeeyo (${tolM}m). Compactness: ${compactness.toFixed(3)}.`,
        metrics: [
          { label: 'Geesaha Xuduudka', value: `${bRing.length}`, hint: `Simplified (${tolM}m): ${Math.max(0, simplified.length - 1)}` },
          { label: 'Compactness', value: compactness.toFixed(3), hint: '1.0 = Goobo buuxda' },
          { label: 'Convex Hull Area', value: `${Math.round(hullArea).toLocaleString()} m²`, hint: `Convexity ${(convexity * 100).toFixed(1)}%` },
          { label: 'Bartamaha (Lon, Lat)', value: `${centroidLonLat[0].toFixed(5)}, ${centroidLonLat[1].toFixed(5)}` },
          { label: 'Wadarta Vertices', value: `${totalPlotVertices + bRing.length}`, hint: `Slivers: ${sliverPlots.length}` },
        ],
        table: {
          title: 'Xogta Geometry ee Blocks-ka',
          headers: ['Block', 'Vertices', 'Bedka (m²)', 'Wareegga (m)', 'Compactness'],
          rows:
            blocks.slice(0, 12).map((b) => {
              const a = Math.abs(shoelaceArea(b.rect));
              const pr = polygonPerimeterUtm(b.rect);
              const cp = pr > 0 ? (4 * Math.PI * a) / (pr * pr) : 0;
              return [b.id, `${b.rect.length}`, `${Math.round(a)}`, `${Math.round(pr)}`, cp.toFixed(2)];
            }) || [['—', '0', '0', '0', '0']],
        },
        warnings,
      };
    }

    case 'selection': {
      const selBlock = params.selectionBlockId || 'all';
      const selTier = params.selectionTier || 'all';
      const selKind = params.selectionKind || 'all';
      const minA = Number(params.selectionMinAreaM2) || 0;
      const maxA = Number(params.selectionMaxAreaM2) || Infinity;

      const candidates: { id: string; block: string; kind: string; tier: string; areaSqM: number }[] = [];
      if (result) {
        if (selKind === 'all' || selKind === 'full') {
          fullPlots.forEach((p) => {
            const tier = getEffectivePlotTier({ id: p.id, block: p.block }, state.blockTiers, state.plotTierOverrides);
            const areaSqM = getEffectivePlotUtmInfo(p, result).areaSqM;
            if (
              (selBlock === 'all' || p.block === selBlock) &&
              (selTier === 'all' || tier === selTier) &&
              areaSqM >= minA &&
              areaSqM <= maxA
            ) {
              candidates.push({ id: p.id, block: p.block, kind: 'Full Plot', tier, areaSqM });
            }
          });
        }
        if (selKind === 'all' || selKind === 'valid_half') {
          validHalves.forEach((h) => {
            const blockId = getHalfPlotBlockId(h);
            const areaSqM = getHalfPlotAreaSqM(h);
            const tier = getEffectivePlotTier({ id: h.plotId, block: blockId }, state.blockTiers, state.plotTierOverrides);
            if (
              (selBlock === 'all' || blockId === selBlock) &&
              (selTier === 'all' || tier === selTier) &&
              areaSqM >= minA &&
              areaSqM <= maxA
            ) {
              candidates.push({ id: h.label, block: blockId, kind: 'Valid Half', tier, areaSqM });
            }
          });
        }
        if (selKind === 'other_half') {
          otherHalves.forEach((h) => {
            const blockId = getHalfPlotBlockId(h);
            const areaSqM = getHalfPlotAreaSqM(h);
            const tier = getEffectivePlotTier({ id: h.plotId, block: blockId }, state.blockTiers, state.plotTierOverrides);
            if (
              (selBlock === 'all' || blockId === selBlock) &&
              (selTier === 'all' || tier === selTier) &&
              areaSqM >= minA &&
              areaSqM <= maxA
            ) {
              candidates.push({ id: h.label, block: blockId, kind: 'Half Kale', tier, areaSqM });
            }
          });
        }
      }

      const sumA = candidates.reduce((s, c) => s + c.areaSqM, 0);
      return {
        categoryId,
        title: 'Xulashada & Shaandheynta (Spatial/Attribute Selection)',
        summaryText: `Waxaa la helay ${candidates.length} shay oo buuxiyey shuruudahaaga (Wadarta Bedka: ${Math.round(sumA).toLocaleString()} m²).`,
        metrics: [
          { label: 'Tirada La Xulay', value: `${candidates.length}` },
          { label: 'Bedka La Xulay', value: `${Math.round(sumA).toLocaleString()} m²` },
          { label: 'Hektar (ha)', value: `${(sumA / 10000).toFixed(2)} ha` },
          { label: 'Block Filter', value: selBlock === 'all' ? 'Dhammaan' : selBlock },
        ],
        table: {
          title: `Natiijada Xulashada (${candidates.length})`,
          headers: ['ID', 'Block', 'Nooca', 'Heerka', 'Bedka (m²)'],
          rows:
            candidates
              .slice(0, 20)
              .map((c) => [
                c.id,
                c.block,
                c.kind,
                c.tier === 'tier_1_prime' ? 'Heer 1' : c.tier === 'tier_2_standard' ? 'Heer 2' : 'Heer 3',
                `${Math.round(c.areaSqM)} m²`,
              ]) || [['Wax shuruudahan buuxiyey lama helin', '—', '—', '—', '0']],
        },
        warnings,
      };
    }

    case 'validation': {
      const checks: { name: string; status: 'pass' | 'warning' | 'fail'; detail: string }[] = [];
      if (!result || result.bring.length < 3) {
        checks.push({ name: 'Xuduudka Beerta', status: 'fail', detail: 'Xuduud rasmi ah lama soo gelin ama ma dhammaystirna.' });
      } else {
        const polyVal = validateAndNormalizePolygonUtm(result.bring);
        checks.push({
          name: 'Xuduudka Beerta (Boundary Validity)',
          status: polyVal.valid ? 'pass' : 'warning',
          detail: polyVal.valid
            ? `Sax ah (${result.bring.length} gees, ${Math.round(result.barea).toLocaleString()} m²)`
            : 'Xuduudku wuxuu leeyahay geeso is-dul-saaran ama aad u dhow.',
        });
      }

      const rep = result?.integrityReport;
      if (rep) {
        checks.push({
          name: 'Block-to-Block Overlap',
          status: rep.overlappingBlockPairs.length === 0 ? 'pass' : 'fail',
          detail:
            rep.overlappingBlockPairs.length === 0
              ? 'Ma jiraan Blocks is-dul-fuula.'
              : `${rep.overlappingBlockPairs.length} lammaane Block ayaa is-dul-saaran.`,
        });
        checks.push({
          name: 'Road-to-Block Overlap',
          status: rep.overlappingRoadBlockPairs.length === 0 ? 'pass' : 'warning',
          detail:
            rep.overlappingRoadBlockPairs.length === 0
              ? 'Waddooyinka & Blocks-ku way kala soocan yihiin.'
              : `${rep.overlappingRoadBlockPairs.length} is-dul-saar waddo/block.`,
        });
        checks.push({
          name: 'Duplicate IDs (Blocks / Plots / Roads)',
          status:
            rep.duplicateBlockIds.length + rep.duplicatePlotIds.length + rep.duplicateRoadIds.length === 0
              ? 'pass'
              : 'fail',
          detail:
            rep.duplicateBlockIds.length + rep.duplicatePlotIds.length + rep.duplicateRoadIds.length === 0
              ? 'ID kasta waa mid gaar ah (Unique).'
              : `Duplicates: B=${rep.duplicateBlockIds.length}, P=${rep.duplicatePlotIds.length}, R=${rep.duplicateRoadIds.length}`,
        });
      }

      checks.push({
        name: 'CRS & UTM Projection',
        status: result && result.epsg ? 'pass' : 'warning',
        detail: result ? `EPSG:${result.epsg} (Zone ${result.zone}${result.south ? 'S' : 'N'})` : 'UTM CRS lama xaqiijin',
      });

      checks.push({
        name: 'Half Plot Geometry Compliance',
        status: otherHalves.length === 0 ? 'pass' : 'warning',
        detail: `${validHalves.length} Half Plot sax ah · ${otherHalves.length} Half Plot qabyo ah.`,
      });

      const passCount = checks.filter((c) => c.status === 'pass').length;
      const failCount = checks.filter((c) => c.status === 'fail').length;
      const warnCount = checks.filter((c) => c.status === 'warning').length;

      return {
        categoryId,
        title: 'Hubinta & Xaqiijinta (GIS Validation)',
        summaryText: `Natiijada hubinta: ${passCount} Sax (Pass), ${warnCount} Digniin (Warning), ${failCount} Khalad (Fail).`,
        metrics: [
          { label: 'Sax (Pass)', value: `${passCount}` },
          { label: 'Digniin (Warn)', value: `${warnCount}` },
          { label: 'Khalad (Fail)', value: `${failCount}` },
          { label: 'Projection', value: result ? `EPSG:${result.epsg}` : '—' },
        ],
        table: {
          title: 'Warbixinta Hubinta Topology & Xogta',
          headers: ['Hubinta', 'Xaaladda', 'Faahfaahin'],
          rows: checks.map((c) => [
            c.name,
            c.status === 'pass' ? 'SAX' : c.status === 'warning' ? 'DIGNIIN' : 'KHALAD',
            c.detail,
          ]),
        },
        validationChecks: checks,
        warnings,
      };
    }

    case 'network_analysis': {
      // Build planar road graph from roadLines + Dijkstra shortest path between Block centroids via nearest road nodes
      interface NodeRec {
        key: string;
        pt: Point2D;
      }
      const nodes: NodeRec[] = [];
      const adj = new Map<number, { to: number; w: number }[]>();
      const quantKey = (pt: Point2D) => `${Math.round(pt[0] * 2) / 2}_${Math.round(pt[1] * 2) / 2}`;
      const nodeIdxByKey = new Map<string, number>();

      const getOrAddNode = (pt: Point2D): number => {
        const k = quantKey(pt);
        const existing = nodeIdxByKey.get(k);
        if (existing !== undefined) return existing;
        const idx = nodes.length;
        nodes.push({ key: k, pt });
        adj.set(idx, []);
        nodeIdxByKey.set(k, idx);
        return idx;
      };

      let totalRoadLenM = 0;
      let segmentCount = 0;
      roadLines.forEach((rl) => {
        for (let i = 0; i < rl.lineUtm.length - 1; i++) {
          const a = rl.lineUtm[i];
          const b = rl.lineUtm[i + 1];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 0.2) continue;
          totalRoadLenM += len;
          segmentCount++;
          const u = getOrAddNode(a);
          const v = getOrAddNode(b);
          adj.get(u)!.push({ to: v, w: len });
          adj.get(v)!.push({ to: u, w: len });
        }
      });

      const originBlk = blocks.find((b) => b.id === params.networkOriginBlockId) || blocks[0] || null;
      const destBlk =
        blocks.find((b) => b.id === params.networkDestBlockId) ||
        blocks[blocks.length - 1] ||
        null;

      let shortestPathM: number | null = null;
      let hopCount = 0;
      if (originBlk && destBlk && nodes.length >= 2) {
        const findClosestNode = (pt: Point2D) => {
          let bestIdx = 0;
          let bestD = Infinity;
          for (let i = 0; i < nodes.length; i++) {
            const d = Math.hypot(nodes[i].pt[0] - pt[0], nodes[i].pt[1] - pt[1]);
            if (d < bestD) {
              bestD = d;
              bestIdx = i;
            }
          }
          return { idx: bestIdx, d: bestD };
        };
        const sNode = findClosestNode(originBlk.centerUtm);
        const tNode = findClosestNode(destBlk.centerUtm);
        const dist = new Array<number>(nodes.length).fill(Infinity);
        const hops = new Array<number>(nodes.length).fill(0);
        const visited = new Array<boolean>(nodes.length).fill(false);
        dist[sNode.idx] = 0;

        for (let iter = 0; iter < nodes.length; iter++) {
          let u = -1;
          let bestD = Infinity;
          for (let i = 0; i < nodes.length; i++) {
            if (!visited[i] && dist[i] < bestD) {
              bestD = dist[i];
              u = i;
            }
          }
          if (u === -1 || u === tNode.idx) break;
          visited[u] = true;
          for (const edge of adj.get(u) || []) {
            if (dist[u] + edge.w < dist[edge.to]) {
              dist[edge.to] = dist[u] + edge.w;
              hops[edge.to] = hops[u] + 1;
            }
          }
        }
        if (Number.isFinite(dist[tNode.idx])) {
          shortestPathM = Math.round(dist[tNode.idx] + sNode.d + tNode.d);
          hopCount = hops[tNode.idx];
        } else {
          shortestPathM = Math.round(
            Math.hypot(destBlk.centerUtm[0] - originBlk.centerUtm[0], destBlk.centerUtm[1] - originBlk.centerUtm[1])
          );
        }
      }

      const ha = Math.max(0.01, metrics.boundaryAreaSqM / 10000);
      const densityMPerHa = Math.round(totalRoadLenM / ha);
      const deadEnds = Array.from(adj.values()).filter((e) => e.length === 1).length;

      return {
        categoryId,
        title: 'Falanqaynta Shabakadda Waddooyinka (Network Analysis)',
        summaryText: `Shabakadda waddooyinku waxay ka kooban tahay ${segmentCount} qaybood (${Math.round(totalRoadLenM).toLocaleString()} m, cufnaanta ${densityMPerHa} m/ha).`,
        metrics: [
          { label: 'Dhererka Waddooyinka', value: `${Math.round(totalRoadLenM).toLocaleString()} m`, hint: `${(totalRoadLenM / 1000).toFixed(2)} km` },
          { label: 'Cufnaanta (Density)', value: `${densityMPerHa} m/ha` },
          { label: 'Graph Nodes / Edges', value: `${nodes.length} / ${segmentCount}`, hint: `Dead-ends: ${deadEnds}` },
          {
            label: 'Shortest Path',
            value: shortestPathM !== null ? `${shortestPathM.toLocaleString()} m` : '—',
            hint: originBlk && destBlk ? `${originBlk.id} → ${destBlk.id} (${hopCount} seg)` : undefined,
          },
        ],
        table: {
          title: 'Xidhiidhka Waddooyinka ee Blocks-ka',
          headers: ['Block', 'Plots', 'Ugu Dhow Waddo (m)', 'Jidad Xuduudeed'],
          rows:
            blocks.slice(0, 12).map((b) => {
              let bestD = Infinity;
              roadLines.forEach((rl) => {
                const d = pointToPolylineDistanceUtm(b.centerUtm, rl.lineUtm).dist;
                if (d < bestD) bestD = d;
              });
              return [
                b.id,
                `${b.nf}`,
                Number.isFinite(bestD) ? `${Math.round(bestD)} m` : '—',
                `${result?.roads?.length || 0}`,
              ];
            }) || [['—', '0', '—', '0']],
        },
        warnings,
      };
    }

    case 'raster_terrain': {
      const auto = state.autoTierSummary;
      const demSampler = params.demSampler;
      const samples: { id: string; elev: number; slopePct: number; aspect: string }[] = [];

      if (result && demSampler?.hasRealElevation) {
        fullPlots.slice(0, 40).forEach((p) => {
          const [lon, lat] = result.inv(p.centerUtm);
          const z = demSampler.sampleLonLat(lon, lat);
          if (z !== null && Number.isFinite(z)) {
            const zE = p.rect[1] ? demSampler.sampleLonLat(...result.inv(p.rect[1])) ?? z : z;
            const zN = p.rect[3] ? demSampler.sampleLonLat(...result.inv(p.rect[3])) ?? z : z;
            const dx = Math.max(1, result.params.pw);
            const dy = Math.max(1, result.params.pd);
            const gx = (zE - z) / dx;
            const gy = (zN - z) / dy;
            const slopePct = +(Math.hypot(gx, gy) * 100).toFixed(2);
            const deg = ((Math.atan2(-gx, -gy) * 180) / Math.PI + 360) % 360;
            const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
            const aspect = dirs[Math.round(deg / 45) % 8];
            samples.push({ id: p.id, elev: +z.toFixed(1), slopePct, aspect });
          }
        });
      }

      const minElev = samples.length > 0 ? Math.min(...samples.map((s) => s.elev)) : auto?.minElevationM ?? null;
      const maxElev = samples.length > 0 ? Math.max(...samples.map((s) => s.elev)) : auto?.maxElevationM ?? null;
      const avgSlope =
        samples.length > 0
          ? +(samples.reduce((s, v) => s + v.slopePct, 0) / samples.length).toFixed(2)
          : auto?.avgSlopePercent ?? 0;
      const relief = minElev !== null && maxElev !== null ? +(maxElev - minElev).toFixed(1) : null;

      let flatCount = 0,
        gentleCount = 0,
        steepCount = 0;
      if (samples.length > 0) {
        samples.forEach((s) => {
          if (s.slopePct < 2) flatCount++;
          else if (s.slopePct <= 5) gentleCount++;
          else steepCount++;
        });
      } else {
        fullPlots.forEach((p) => {
          const t = getEffectivePlotTier({ id: p.id, block: p.block }, state.blockTiers, state.plotTierOverrides);
          if (t === 'tier_1_prime') flatCount++;
          else if (t === 'tier_2_standard') gentleCount++;
          else steepCount++;
        });
      }

      return {
        categoryId,
        title: 'Falanqaynta Dhulka & Joogga (Raster / Terrain)',
        summaryText: `Isha DEM: ${demSampler?.hasRealElevation ? demSampler.sourceLabel : auto?.demSourceLabel || 'Xogta Dooxyada & Heerarka (Offline)'}. Celceliska jiirada (Slope): ${avgSlope}%.`,
        metrics: [
          { label: 'Joogga Ugu Hooseeya', value: minElev !== null ? `${minElev} m` : 'Offline' },
          { label: 'Joogga Ugu Sareeya', value: maxElev !== null ? `${maxElev} m` : 'Offline' },
          { label: 'Farqiga Joogga (Relief)', value: relief !== null ? `${relief} m` : '—' },
          { label: 'Celceliska Jiirada', value: `${avgSlope}%` },
          { label: 'Siman / Dhex / Jeexjeex', value: `${flatCount} / ${gentleCount} / ${steepCount}` },
        ],
        table: {
          title: 'Muunadda Joogga & Jiirada (DEM / Terrain)',
          headers: ['Plot', 'Joogga (m)', 'Slope %', 'Aspect / Jiho'],
          rows:
            samples.length > 0
              ? samples.slice(0, 12).map((s) => [s.id, `${s.elev} m`, `${s.slopePct}%`, s.aspect])
              : [
                  ['Dhul Siman (<2%)', `${minElev ?? '—'}`, '< 2%', `${flatCount} plot`],
                  ['Dhul Dhexdhexaad (2-5%)', '—', '2–5%', `${gentleCount} plot`],
                  ['Dooxa / Jeexjeex (>5%)', `${maxElev ?? '—'}`, '> 5%', `${steepCount} plot`],
                ],
        },
        warnings,
      };
    }

    case 'charts': {
      const chartKind = params.chartKind || 'tier_bar';
      const svg = buildGisChartSvgString(chartKind, ctx);
      const chartDataUrl = svgTextToDataUrl(svg);
      const chartTitleMap = {
        tier_bar: 'Bar Chart: Heerarka Tayada Dhulka',
        coverage_donut: 'Donut Chart: Isticmaalka Dhulka (%)',
        block_histogram: 'Histogram: Tirada Plots-ka Block Kasta',
        elevation_profile: 'Profile Chart: Joogga & Heerka Dhulka',
      };
      return {
        categoryId,
        title: chartTitleMap[chartKind],
        summaryText: 'Jaantuskan waxaa laga dhisay xogta dhabta ah ee mashruuca; waxaad si toos ah ugu dari kartaa bogga Print Layout-ka.',
        metrics: [
          { label: 'Nooca Jaantuska', value: chartKind.replace('_', ' ').toUpperCase() },
          { label: 'Blocks', value: `${blocks.length}` },
          { label: 'Full Plots', value: `${fullPlots.length}` },
          { label: 'Half Plots', value: `${validHalves.length}` },
        ],
        table: {
          title: 'Xogta Jaantuska',
          headers: ['Qaybta', 'Tirada / Qiimaha'],
          rows: [
            ['Blocks', `${blocks.length}`],
            ['Plots Buuxa', `${fullPlots.length}`],
            ['Half Plots Sax ah', `${validHalves.length}`],
            ['Bedka Xuduudka', `${Math.round(metrics.boundaryAreaSqM).toLocaleString()} m²`],
          ],
        },
        chartSvgDataUrl: chartDataUrl,
        warnings,
      };
    }

    case 'thematic_maps': {
      const field = params.thematicField || 'tier';
      const classes: { label: string; colorHex: string; count: number; areaSqM: number; pct: number }[] = [];
      const totalPlots = Math.max(1, fullPlots.length);

      if (field === 'area') {
        const areas = fullPlots.map((p) => (result ? getEffectivePlotUtmInfo(p, result).areaSqM : 432));
        const minA = areas.length ? Math.min(...areas) : 0;
        const maxA = areas.length ? Math.max(...areas) : 500;
        const step = Math.max(1, (maxA - minA) / 3);
        const buckets = [
          { label: `${Math.round(minA)}–${Math.round(minA + step)} m²`, colorHex: '#93C5FD', count: 0, areaSqM: 0 },
          { label: `${Math.round(minA + step)}–${Math.round(minA + 2 * step)} m²`, colorHex: '#3B82F6', count: 0, areaSqM: 0 },
          { label: `${Math.round(minA + 2 * step)}–${Math.round(maxA)} m²`, colorHex: '#1E3A8A', count: 0, areaSqM: 0 },
        ];
        areas.forEach((a) => {
          const idx = a <= minA + step ? 0 : a <= minA + 2 * step ? 1 : 2;
          buckets[idx].count++;
          buckets[idx].areaSqM += a;
        });
        buckets.forEach((b) =>
          classes.push({ ...b, pct: +((b.count / totalPlots) * 100).toFixed(1) })
        );
      } else if (field === 'wadi_dist') {
        const buckets = [
          { label: 'Khatar Dhow (≤ 90m Dooxa)', colorHex: '#EF4444', count: 0, areaSqM: 0 },
          { label: 'Dhexdhexaad (91–200m)', colorHex: '#F59E0B', count: 0, areaSqM: 0 },
          { label: 'Nabdoon (> 200m)', colorHex: '#22C55E', count: 0, areaSqM: 0 },
        ];
        fullPlots.forEach((p) => {
          const a = result ? getEffectivePlotUtmInfo(p, result).areaSqM : 432;
          let d = Infinity;
          wadiLines.forEach((wl) => {
            const dd = polygonToPolylineDistanceUtm(p.rect, wl.lineUtm);
            if (dd < d) d = dd;
          });
          const idx = d <= 90 ? 0 : d <= 200 ? 1 : 2;
          buckets[idx].count++;
          buckets[idx].areaSqM += a;
        });
        buckets.forEach((b) =>
          classes.push({ ...b, pct: +((b.count / totalPlots) * 100).toFixed(1) })
        );
      } else {
        // Default: 'tier'
        const buckets = [
          { label: 'Heerka 1aad (Prime)', colorHex: '#22C55E', count: 0, areaSqM: 0 },
          { label: 'Heerka 2aad (Standard)', colorHex: '#F59E0B', count: 0, areaSqM: 0 },
          { label: 'Heerka 3aad (Basic)', colorHex: '#EF4444', count: 0, areaSqM: 0 },
        ];
        fullPlots.forEach((p) => {
          const a = result ? getEffectivePlotUtmInfo(p, result).areaSqM : 432;
          const t = getEffectivePlotTier({ id: p.id, block: p.block }, state.blockTiers, state.plotTierOverrides);
          const idx = t === 'tier_1_prime' ? 0 : t === 'tier_2_standard' ? 1 : 2;
          buckets[idx].count++;
          buckets[idx].areaSqM += a;
        });
        buckets.forEach((b) =>
          classes.push({ ...b, pct: +((b.count / totalPlots) * 100).toFixed(1) })
        );
      }

      return {
        categoryId,
        title: 'Kala-Saarista Mawduucyada (Thematic Map Classification)',
        summaryText: `Kala-saarista "${field}" ee ${fullPlots.length} plot oo loo qaybiyey ${classes.length} dabaqadood oo midabbo leh.`,
        metrics: classes.map((c) => ({
          label: c.label,
          value: `${c.count} (${c.pct}%)`,
          hint: `${Math.round(c.areaSqM).toLocaleString()} m²`,
        })),
        table: {
          title: `Thematic Classification: ${field.toUpperCase()}`,
          headers: ['Fasal / Heer', 'Tirada', 'Bedka (m²)', '%'],
          rows: classes.map((c) => [
            c.label,
            `${c.count}`,
            `${Math.round(c.areaSqM).toLocaleString()} m²`,
            `${c.pct}%`,
          ]),
        },
        thematicClasses: classes,
        warnings,
      };
    }

    case 'report_generator': {
      const areaRes = runGisAnalysisTool('area', ctx);
      const covRes = runGisAnalysisTool('coverage', ctx);
      const valRes = runGisAnalysisTool('validation', ctx);
      const netRes = runGisAnalysisTool('network_analysis', ctx);
      const themeRes = runGisAnalysisTool('thematic_maps', ctx, { thematicField: 'tier' });

      const sections = [
        {
          heading: '1. Guudmarka Mashruuca',
          bullets: [
            `Magaca Mashruuca: ${savedCase?.caseName || 'Mashruuca Firfircoon'} (${savedCase?.referenceNumber || 'GIS-01'})`,
            `Projection: ${result ? `EPSG:${result.epsg} (UTM Zone ${result.zone}${result.south ? 'S' : 'N'})` : 'Lama xaqiijin'}`,
            `Bedka Xuduudka: ${Math.round(metrics.boundaryAreaSqM).toLocaleString()} m² (${(metrics.boundaryAreaSqM / 10000).toFixed(2)} ha)`,
          ],
        },
        {
          heading: '2. Tirakoobka & Isticmaalka Dhulka',
          bullets: [
            `Blocks: ${blocks.length} · Plots Buuxa: ${fullPlots.length} · Valid Half Plots: ${validHalves.length}`,
            covRes.summaryText,
            areaRes.summaryText,
          ],
        },
        {
          heading: '3. Topology Validation & Shabakadda Waddooyinka',
          bullets: [valRes.summaryText, netRes.summaryText],
        },
        {
          heading: '4. Kala-Saarista Heerarka (Thematic Summary)',
          bullets: (themeRes.thematicClasses || []).map(
            (c) => `${c.label}: ${c.count} plot (${c.pct}%, ${Math.round(c.areaSqM).toLocaleString()} m²)`
          ),
        },
      ];

      return {
        categoryId,
        title: 'Warbixinta Guud ee Falanqaynta GIS (GIS Report)',
        summaryText: `Warbixin dhammaystiran oo isku daraysa Bedka, Coverage %, Hubinta Topology, Shabakadda Waddooyinka & Heerarka Dhulka.`,
        metrics: [
          { label: 'Bedka Beerta', value: `${(metrics.boundaryAreaSqM / 10000).toFixed(2)} ha` },
          { label: 'Plots / Half', value: `${fullPlots.length} / ${validHalves.length}` },
          { label: 'Validation', value: valRes.metrics[0]?.value + ' Pass' },
          { label: 'Waddooyin', value: netRes.metrics[0]?.value || '0 m' },
        ],
        table: {
          title: `Warbixinta GIS — ${savedCase?.caseName || 'Beerta'}`,
          headers: ['Qaybta Falanqaynta', 'Natiijada Muhiimka ah'],
          rows: [
            ['Bedka Guud ee Xuduudka', `${Math.round(metrics.boundaryAreaSqM).toLocaleString()} m² (${(metrics.boundaryAreaSqM / 10000).toFixed(2)} ha)`],
            ['Blocks / Full Plots / Half', `${blocks.length} Blocks · ${fullPlots.length} Full · ${validHalves.length} Half`],
            ['Isticmaalka Dhulka (Coverage)', covRes.metrics[0]?.value + ' Plots + ' + covRes.metrics[2]?.value + ' Waddo'],
            ['Shabakadda Waddooyinka', netRes.metrics[0]?.value || '0 m'],
            ['Xaqiijinta Topology', valRes.summaryText],
            ['Heerarka (Tier 1 / 2 / 3)', (themeRes.thematicClasses || []).map((c) => `${c.count}`).join(' / ')],
          ],
        },
        reportSections: sections,
        warnings,
      };
    }
  }
}

export function buildGisAnalysisPlainTextReport(res: GisAnalysisRunResult): string {
  const lines: string[] = [
    `==================================================`,
    res.title.toUpperCase(),
    `==================================================`,
    res.summaryText,
    '',
    'QIIMAYNTA GUUD:',
    ...res.metrics.map((m) => `- ${m.label}: ${m.value}${m.hint ? ` (${m.hint})` : ''}`),
    '',
  ];
  if (res.reportSections && res.reportSections.length > 0) {
    res.reportSections.forEach((sec) => {
      lines.push(sec.heading);
      sec.bullets.forEach((b) => lines.push(`  • ${b}`));
      lines.push('');
    });
  }
  lines.push(res.table.title);
  lines.push(res.table.headers.join(' | '));
  res.table.rows.forEach((r) => lines.push(r.join(' | ')));
  return lines.join('\n');
}

export function buildGisAnalysisCsvReport(res: GisAnalysisRunResult): string {
  const csvCell = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [res.table.headers.map(csvCell).join(',')];
  res.table.rows.forEach((r) => rows.push(r.map(csvCell).join(',')));
  return rows.join('\n');
}
