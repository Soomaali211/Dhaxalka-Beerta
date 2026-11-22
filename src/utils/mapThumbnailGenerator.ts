import { SavedInheritanceCase } from '../types/inheritance';
import { LandSubdivisionState, Point2D, SubdivisionComputationResult } from '../types/landSubdivision';
import { hydrateCaseSubdivisionSnapshot } from './caseManagementEngine';
import { computeLandSubdivision } from './landSubdivisionEngine';

function projectLonLatRing(
  ring: Point2D[],
  minLon: number,
  minLat: number,
  spanLon: number,
  spanLat: number,
  w: number,
  h: number,
  pad: number
): string {
  const availW = w - pad * 2;
  const availH = h - pad * 2;
  const scale = Math.min(availW / Math.max(1e-7, spanLon), availH / Math.max(1e-7, spanLat));
  const offX = pad + (availW - spanLon * scale) / 2;
  const offY = pad + (availH - spanLat * scale) / 2;
  return ring
    .map((pt) => {
      const x = offX + (pt[0] - minLon) * scale;
      const y = offY + (spanLat - (pt[1] - minLat)) * scale;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/**
 * Generates an accurate lightweight SVG data-URI thumbnail from real project GIS geometry.
 * Never invents fake polygons when no geometry exists.
 */
export function generateProjectThumbnailSvg(
  savedCase: SavedInheritanceCase,
  liveSubdivisionResult?: SubdivisionComputationResult | null,
  width = 180,
  height = 120
): string {
  const bgRect = `<rect width="${width}" height="${height}" rx="10" fill="#07101E"/>`;
  const gridPattern = `<defs><pattern id="tg" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M 18 0 L 0 0 0 18" fill="none" stroke="#1E293B" stroke-width="0.6"/></pattern></defs><rect width="${width}" height="${height}" fill="url(#tg)" opacity="0.65"/>`;

  if (!savedCase.hasMapGeometry) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${bgRect}${gridPattern}<rect x="14" y="14" width="${width - 28}" height="${height - 28}" rx="8" fill="none" stroke="#334155" stroke-dasharray="4 3" stroke-width="1.2"/><text x="${width / 2}" y="${height / 2 + 4}" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="#64748B">Bilaa Khariidad</text></svg>`;
  }

  let subRes: SubdivisionComputationResult | null = liveSubdivisionResult || null;
  let state: LandSubdivisionState | null = null;
  if (!subRes && savedCase.landSubdivisionSnapshot) {
    state = hydrateCaseSubdivisionSnapshot(savedCase.landSubdivisionSnapshot, savedCase.hasMapGeometry);
    const bItem = state.boundaryItems[state.selectedBoundaryIndex] || null;
    const sCand =
      state.selectedSampleIndex >= 0
        ? state.sampleCandidates[state.selectedSampleIndex] || null
        : null;
    try {
      subRes = computeLandSubdivision(
        bItem,
        sCand,
        state.params,
        state.prebuiltSubdivision,
        state.specialAreaItems
      );
    } catch {
      subRes = null;
    }
  }

  if (subRes && (subRes.bring.length >= 3 || subRes.plots.length > 0)) {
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
    subRes.bring.forEach(visit);
    subRes.blocks.forEach((b) => b.rect.forEach(visit));
    subRes.plots.forEach((p) => p.rect.forEach(visit));

    if (Number.isFinite(minX) && maxX > minX && maxY > minY) {
      const spanX = maxX - minX;
      const spanY = maxY - minY;
      const pad = 10;
      const availW = width - pad * 2;
      const availH = height - pad * 2;
      const scale = Math.min(availW / spanX, availH / spanY);
      const offX = pad + (availW - spanX * scale) / 2;
      const offY = pad + (availH - spanY * scale) / 2;
      const toSvg = (ring: Point2D[]) =>
        ring
          .map((pt) => {
            const sx = offX + (pt[0] - minX) * scale;
            const sy = offY + (maxY - pt[1]) * scale;
            return `${sx.toFixed(1)},${sy.toFixed(1)}`;
          })
          .join(' ');

      const blockPolys = subRes.blocks
        .slice(0, 120)
        .map(
          (b) =>
            `<polygon points="${toSvg(b.rect)}" fill="#14532D" fill-opacity="0.45" stroke="#22C55E" stroke-opacity="0.7" stroke-width="0.7"/>`
        )
        .join('');
      const plotPolys = subRes.plots
        .slice(0, 350)
        .map(
          (p) =>
            `<polygon points="${toSvg(p.rect)}" fill="#22C55E" fill-opacity="0.22" stroke="#86EFAC" stroke-opacity="0.65" stroke-width="0.4"/>`
        )
        .join('');
      const boundaryPoly =
        subRes.bring.length >= 3
          ? `<polygon points="${toSvg(subRes.bring)}" fill="none" stroke="#EF4444" stroke-width="1.4"/>`
          : '';

      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${bgRect}${gridPattern}${blockPolys}${plotPolys}${boundaryPoly}</svg>`;
    }
  }

  // Fallback: render raw boundary lon/lat if available without subdivision result
  const snap = state || (savedCase.landSubdivisionSnapshot as Partial<LandSubdivisionState> | undefined);
  const rawCoords = snap?.boundaryItems?.[snap.selectedBoundaryIndex || 0]?.coords || [];
  if (rawCoords.length >= 3) {
    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;
    rawCoords.forEach((pt) => {
      if (pt[0] < minLon) minLon = pt[0];
      if (pt[1] < minLat) minLat = pt[1];
      if (pt[0] > maxLon) maxLon = pt[0];
      if (pt[1] > maxLat) maxLat = pt[1];
    });
    const pts = projectLonLatRing(
      rawCoords,
      minLon,
      minLat,
      maxLon - minLon,
      maxLat - minLat,
      width,
      height,
      12
    );
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${bgRect}${gridPattern}<polygon points="${pts}" fill="#22C55E" fill-opacity="0.18" stroke="#EF4444" stroke-width="1.5"/></svg>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${bgRect}${gridPattern}<circle cx="${width / 2}" cy="${height / 2}" r="18" fill="#22C55E" fill-opacity="0.2" stroke="#22C55E" stroke-width="1.5"/></svg>`;
}

export function svgToDataUrl(svgString: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;
}
