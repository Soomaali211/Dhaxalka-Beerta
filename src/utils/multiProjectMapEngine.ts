import { SavedInheritanceCase } from '../types/inheritance';
import { LandSubdivisionState, Point2D, SubdivisionComputationResult } from '../types/landSubdivision';
import {
  OfficialBoundaryClipContext,
  clipPolygonRingToBoundaryUtm,
  clipPolylineToBoundaryUtm,
  isLonLatWithinExpandedBoundaryBox,
  isPointInBoundaryContextUtm,
  resolveOfficialBoundaryContext,
} from './boundaryDisplayClipper';
import {
  doesSubdivisionHaveGeometry,
  hasAnySubdivisionLayers,
  hydrateCaseSubdivisionSnapshot,
  isCaseVisibleOnMap,
} from './caseManagementEngine';
import { computeLandSubdivision } from './landSubdivisionEngine';
import { computeFarmCartographicReport } from './pdfCartographyEngine';

export const CO_VISIBLE_PROJECT_COLORS = [
  '#F59E0B', // Amber Gold
  '#06B6D4', // Cyan
  '#A855F7', // Purple
  '#EC4899', // Pink
  '#6366F1', // Indigo
  '#F97316', // Orange
  '#14B8A6', // Teal
];

export interface CoVisiblePolygonItem {
  id: string;
  label: string;
  blockId?: string;
  areaSqM?: number;
  isValidHalf?: boolean;
  isRemainderHalf?: boolean;
  isComplete?: boolean;
  isSample?: boolean;
  isSpecial?: boolean;
  latLngPolygons: [number, number][][];
}

export interface CoVisibleLineItem {
  label: string;
  latLngLines: [number, number][][];
}

export interface CoVisibleExtraLayerRender {
  id: string;
  name: string;
  colorHex: string;
  polygons: { label: string; latLngPolygons: [number, number][][] }[];
  lines: { label: string; latLngLines: [number, number][][] }[];
  points: { label: string; latLng: [number, number] }[];
}

export interface CoVisibleProjectOverlay {
  caseRecord: SavedInheritanceCase;
  projectId: string;
  caseName: string;
  referenceNumber: string;
  accentColor: string;
  hasFullSubdivision: boolean;
  boundaryRingsLatLng: [number, number][][];
  blocks: CoVisiblePolygonItem[];
  plots: CoVisiblePolygonItem[];
  countedHalfPlots: CoVisiblePolygonItem[];
  remainderHalfPlots: CoVisiblePolygonItem[];
  internalRoads: CoVisiblePolygonItem[];
  wadiLines: CoVisibleLineItem[];
  wadiPolygons: CoVisiblePolygonItem[];
  cityRoadLines: CoVisibleLineItem[];
  specialAreas: CoVisiblePolygonItem[];
  sampleBlocks: CoVisiblePolygonItem[];
  extraLayers: CoVisibleExtraLayerRender[];
  boundsLatLngs: [number, number][];
  centerLatLng: [number, number] | null;
}

function isValidLonLat(lon: number, lat: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

function toValidLatLngsFromLonLat(coords: Point2D[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < coords.length; i++) {
    const [lon, lat] = coords[i];
    if (isValidLonLat(lon, lat)) {
      out.push([lat, lon]);
    }
  }
  return out;
}

function toLatLngRingFromUtm(
  utmRing: Point2D[],
  inv: (pt: Point2D) => Point2D
): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < utmRing.length; i++) {
    try {
      const [lon, lat] = inv(utmRing[i]);
      if (isValidLonLat(lon, lat)) {
        out.push([lat, lon]);
      }
    } catch {
      // ignore unprojectable vertex
    }
  }
  return out;
}

function clipUtmPolyToLatLngPolys(
  ringUtm: Point2D[],
  inv: (pt: Point2D) => Point2D,
  clipCtx: OfficialBoundaryClipContext | null
): [number, number][][] {
  if (!ringUtm || ringUtm.length < 3) return [];
  if (!clipCtx) {
    const ll = toLatLngRingFromUtm(ringUtm, inv);
    return ll.length >= 3 ? [ll] : [];
  }
  return clipPolygonRingToBoundaryUtm(ringUtm, clipCtx)
    .map((r) => toLatLngRingFromUtm(r, inv))
    .filter((ll) => ll.length >= 3);
}

function clipUtmLineToLatLngLines(
  lineUtm: Point2D[],
  inv: (pt: Point2D) => Point2D,
  clipCtx: OfficialBoundaryClipContext | null
): [number, number][][] {
  if (!lineUtm || lineUtm.length < 2) return [];
  if (!clipCtx) {
    const ll = toLatLngRingFromUtm(lineUtm, inv);
    return ll.length >= 2 ? [ll] : [];
  }
  return clipPolylineToBoundaryUtm(lineUtm, clipCtx)
    .map((seg) => toLatLngRingFromUtm(seg, inv))
    .filter((ll) => ll.length >= 2);
}

function clipLonLatPolyToLatLngPolys(
  ringLonLat: Point2D[],
  subRes: SubdivisionComputationResult | null,
  clipCtx: OfficialBoundaryClipContext | null
): [number, number][][] {
  const valid = ringLonLat.filter(([lon, lat]) => isValidLonLat(lon, lat));
  if (valid.length < 3) return [];
  if (!clipCtx || !subRes) {
    return [valid.map(([lon, lat]) => [lat, lon] as [number, number])];
  }
  if (!isLonLatWithinExpandedBoundaryBox(valid, clipCtx)) {
    return [];
  }
  try {
    const utmRing = valid.map((pt) => subRes.fwd(pt));
    return clipUtmPolyToLatLngPolys(utmRing, subRes.inv, clipCtx);
  } catch {
    return [];
  }
}

function clipLonLatLineToLatLngLines(
  coordsLonLat: Point2D[],
  subRes: SubdivisionComputationResult | null,
  clipCtx: OfficialBoundaryClipContext | null
): [number, number][][] {
  const valid = coordsLonLat.filter(([lon, lat]) => isValidLonLat(lon, lat));
  if (valid.length < 2) return [];
  if (!clipCtx || !subRes) {
    return [valid.map(([lon, lat]) => [lat, lon] as [number, number])];
  }
  if (!isLonLatWithinExpandedBoundaryBox(valid, clipCtx)) {
    return [];
  }
  try {
    const utmLine = valid.map((pt) => subRes.fwd(pt));
    return clipUtmLineToLatLngLines(utmLine, subRes.inv, clipCtx);
  } catch {
    return [];
  }
}

export function getVisibleOnMapCases(
  savedCases: SavedInheritanceCase[],
  activeCaseId?: string
): SavedInheritanceCase[] {
  return savedCases.filter((c) => isCaseVisibleOnMap(c, activeCaseId));
}

/**
 * Computes geometry-clipped map overlays for all non-active projects toggled visible from Storage (`Kayd`).
 * Each co-visible project computes from its own isolated snapshot and clips strictly against its OWN
 * official Farm Boundary so multiple adjacent or nearby farms can be viewed together cleanly.
 */
export function computeCoVisibleProjectOverlays(params: {
  savedCases: SavedInheritanceCase[];
  activeCaseId?: string;
}): CoVisibleProjectOverlay[] {
  const { savedCases, activeCaseId } = params;
  const secondaryCases = savedCases.filter(
    (c) => c.id !== activeCaseId && isCaseVisibleOnMap(c, activeCaseId)
  );
  if (secondaryCases.length === 0) return [];

  const overlays: CoVisibleProjectOverlay[] = [];

  secondaryCases.forEach((sc, secIdx) => {
    const subState: LandSubdivisionState = hydrateCaseSubdivisionSnapshot(
      sc.landSubdivisionSnapshot,
      sc.hasMapGeometry
    );
    if (subState.boundaryItems.length > 0 && subState.selectedBoundaryIndex < 0) {
      subState.selectedBoundaryIndex = 0;
    }
    const hasMap = doesSubdivisionHaveGeometry(subState) || subState.boundaryItems.length > 0;
    const hasPartial = hasAnySubdivisionLayers(subState);
    if (!hasMap && !hasPartial) return;

    const accentColor =
      CO_VISIBLE_PROJECT_COLORS[secIdx % CO_VISIBLE_PROJECT_COLORS.length];

    const boundsLatLngs: [number, number][] = [];
    const pushPolysToBounds = (polys: [number, number][][]) => {
      polys.forEach((ring) => ring.forEach((ll) => boundsLatLngs.push(ll)));
    };
    const pushLinesToBounds = (lines: [number, number][][]) => {
      lines.forEach((seg) => seg.forEach((ll) => boundsLatLngs.push(ll)));
    };

    const boundaryRingsLatLng: [number, number][][] = [];
    const blocks: CoVisiblePolygonItem[] = [];
    const plots: CoVisiblePolygonItem[] = [];
    const countedHalfPlots: CoVisiblePolygonItem[] = [];
    const remainderHalfPlots: CoVisiblePolygonItem[] = [];
    const internalRoads: CoVisiblePolygonItem[] = [];
    const wadiLines: CoVisibleLineItem[] = [];
    const wadiPolygons: CoVisiblePolygonItem[] = [];
    const cityRoadLines: CoVisibleLineItem[] = [];
    const specialAreas: CoVisiblePolygonItem[] = [];
    const sampleBlocks: CoVisiblePolygonItem[] = [];
    const extraLayers: CoVisibleExtraLayerRender[] = [];

    let subRes: SubdivisionComputationResult | null = null;
    let clipCtx: OfficialBoundaryClipContext | null = null;

    if (hasMap) {
      const bItem =
        subState.boundaryItems[subState.selectedBoundaryIndex >= 0 ? subState.selectedBoundaryIndex : 0] ||
        subState.boundaryItems[0] ||
        null;
      const sCand =
        subState.selectedSampleIndex >= 0
          ? subState.sampleCandidates[subState.selectedSampleIndex] || null
          : null;
      const effectiveParams = {
        ...subState.params,
        specialRoads: subState.specialRoads ?? subState.params.specialRoads,
      };
      subRes = computeLandSubdivision(
        bItem,
        sCand,
        effectiveParams,
        subState.prebuiltSubdivision,
        subState.specialAreaItems
      );
      if (subRes) {
        clipCtx = resolveOfficialBoundaryContext(subState, subRes);
        const hasExplicitBoundary =
          !subState.prebuiltSubdivision ||
          Boolean(
            subState.prebuiltSubdivision.boundaryRingLonLat &&
              subState.prebuiltSubdivision.boundaryRingLonLat.length >= 3
          );
        if (hasExplicitBoundary) {
          if (clipCtx && clipCtx.ringsLatLng.length > 0) {
            clipCtx.ringsLatLng.forEach((ring) => {
              boundaryRingsLatLng.push(ring);
              ring.forEach((ll) => boundsLatLngs.push(ll));
            });
          } else if (subRes.bring && subRes.bring.length >= 3) {
            const bLl = toLatLngRingFromUtm(subRes.bring, subRes.inv);
            if (bLl.length >= 3) {
              boundaryRingsLatLng.push(bLl);
              bLl.forEach((ll) => boundsLatLngs.push(ll));
            }
          }
        }

        // Blocks
        subRes.blocks.forEach((b) => {
          if ((b.preservedProps as Record<string, unknown> | undefined)?.syntheticBlock) {
            return;
          }
          const clipped = clipUtmPolyToLatLngPolys(b.rect, subRes!.inv, clipCtx);
          if (clipped.length === 0) return;
          pushPolysToBounds(clipped);
          blocks.push({
            id: b.id,
            label: b.id,
            isComplete: b.complete,
            isSample: b.isSample,
            latLngPolygons: clipped,
          });
        });

        // Plots (Full + Prebuilt Half)
        const basePlots = subRes.isPrebuiltGeometry
          ? subRes.allEvaluatedPlots || subRes.plots
          : subRes.plots;
        basePlots.forEach((p) => {
          const clipped = clipUtmPolyToLatLngPolys(p.rect, subRes!.inv, clipCtx);
          if (clipped.length === 0) return;
          pushPolysToBounds(clipped);
          const isValidHalf = Boolean(p.halfPlotValidation?.validationStatus === 'half_plot_valid');
          const areaSqM = Math.round(p.calculatedAreaSqM || p.halfPlotValidation?.insideAreaSqM || 0);
          plots.push({
            id: p.id,
            label: p.id,
            blockId: p.block,
            areaSqM,
            isValidHalf,
            latLngPolygons: clipped,
          });
        });

        // Parametric Half Plots (counted & remainder)
        if (!subRes.isPrebuiltGeometry) {
          (subRes.htmlHalvesCounted || []).forEach((h) => {
            const clipped = clipUtmPolyToLatLngPolys(h.rect, subRes!.inv, clipCtx);
            if (clipped.length === 0) return;
            pushPolysToBounds(clipped);
            countedHalfPlots.push({
              id: h.id,
              label: `${h.id} (Half Plot · ${Math.round(h.area)} m²)`,
              blockId: h.block,
              areaSqM: Math.round(h.area),
              isValidHalf: true,
              latLngPolygons: clipped,
            });
          });
          (subRes.htmlHalves || []).forEach((h) => {
            if (h.counted || h.status === 'outside') return;
            const clipped = clipUtmPolyToLatLngPolys(h.rect, subRes!.inv, clipCtx);
            if (clipped.length === 0) return;
            pushPolysToBounds(clipped);
            remainderHalfPlots.push({
              id: h.id,
              label: `${h.id} (Half Plot Kale)`,
              blockId: h.block,
              areaSqM: Math.round(h.area),
              isRemainderHalf: true,
              latLngPolygons: clipped,
            });
          });
        }

        // Internal Subdivision Roads & Special Roads
        (subRes.roads || []).forEach((rd) => {
          if (!rd.ringUtm || rd.ringUtm.length < 3) return;
          const clipped = clipUtmPolyToLatLngPolys(rd.ringUtm, subRes!.inv, clipCtx);
          if (clipped.length === 0) return;
          pushPolysToBounds(clipped);
          internalRoads.push({
            id: rd.id,
            label: rd.name,
            isSpecial: rd.isSpecial,
            latLngPolygons: clipped,
          });
        });

        // Special Areas
        (subRes.specialAreas || []).forEach((sa) => {
          const clipped = clipUtmPolyToLatLngPolys(sa.ringUtm, subRes!.inv, clipCtx);
          if (clipped.length === 0) return;
          pushPolysToBounds(clipped);
          specialAreas.push({
            id: sa.name,
            label: sa.name,
            latLngPolygons: clipped,
          });
        });

        // Cartographic wadi lines projected in UTM
        const cartoReport = computeFarmCartographicReport(
          subRes,
          subState.wadiItems,
          subState.prebuiltSubdivision
        );
        if (cartoReport && cartoReport.projectedWadiLinesUtm.length > 0) {
          cartoReport.projectedWadiLinesUtm.forEach((lineUtm, wi) => {
            const segs = clipUtmLineToLatLngLines(lineUtm, subRes!.inv, clipCtx);
            if (segs.length > 0) {
              pushLinesToBounds(segs);
              wadiLines.push({
                label: `Doox #${wi + 1}`,
                latLngLines: segs,
              });
            }
          });
        }
      }
    } else {
      // Standalone partial layers when secondary project has no boundary subdivision yet
      (subState.sampleCandidates || []).forEach((sCand, idx) => {
        const ll = toValidLatLngsFromLonLat(sCand.ring);
        if (ll.length >= 3) {
          pushPolysToBounds([ll]);
          sampleBlocks.push({
            id: `sample_${idx}`,
            label: sCand.label,
            isSample: true,
            latLngPolygons: [ll],
          });
        }
      });

      (subState.wadiItems || []).forEach((wi, idx) => {
        const ll = toValidLatLngsFromLonLat(wi.coords);
        if (wi.type === 'Polygon' && ll.length >= 3) {
          pushPolysToBounds([ll]);
          wadiPolygons.push({
            id: `wadi_${idx}`,
            label: wi.name,
            latLngPolygons: [ll],
          });
        } else if (ll.length >= 2) {
          pushLinesToBounds([ll]);
          wadiLines.push({
            label: wi.name,
            latLngLines: [ll],
          });
        }
      });

      (subState.specialAreaItems || []).forEach((sa, idx) => {
        const ll = toValidLatLngsFromLonLat(sa.coords);
        if (ll.length >= 3) {
          pushPolysToBounds([ll]);
          specialAreas.push({
            id: `sa_${idx}`,
            label: sa.name,
            latLngPolygons: [ll],
          });
        }
      });
    }

    // City-connecting roads
    (subState.roadItems || []).forEach((ri) => {
      const segs = clipLonLatLineToLatLngLines(ri.coords, subRes, clipCtx);
      if (segs.length > 0) {
        pushLinesToBounds(segs);
        cityRoadLines.push({ label: ri.name, latLngLines: segs });
      }
    });
    if (subState.autoTierSummary?.detectedRoadLineLonLat) {
      const segs = clipLonLatLineToLatLngLines(
        subState.autoTierSummary.detectedRoadLineLonLat,
        subRes,
        clipCtx
      );
      if (segs.length > 0) {
        pushLinesToBounds(segs);
        cityRoadLines.push({
          label: subState.autoTierSummary.roadSourceLabel || 'Waddada Magaalada',
          latLngLines: segs,
        });
      }
    }

    // Extra overlay layers
    (subState.extraOverlayLayers || []).forEach((exLayer) => {
      const exPolys: { label: string; latLngPolygons: [number, number][][] }[] = [];
      const exLines: { label: string; latLngLines: [number, number][][] }[] = [];
      const exPts: { label: string; latLng: [number, number] }[] = [];

      exLayer.polygonsLonLat.forEach((pItem) => {
        const clipped = clipLonLatPolyToLatLngPolys(pItem.ring, subRes, clipCtx);
        if (clipped.length > 0) {
          pushPolysToBounds(clipped);
          exPolys.push({
            label: pItem.label || exLayer.name,
            latLngPolygons: clipped,
          });
        }
      });

      exLayer.linesLonLat.forEach((lItem) => {
        const clipped = clipLonLatLineToLatLngLines(lItem.coords, subRes, clipCtx);
        if (clipped.length > 0) {
          pushLinesToBounds(clipped);
          exLines.push({
            label: lItem.label || exLayer.name,
            latLngLines: clipped,
          });
        }
      });

      exLayer.pointsLonLat.forEach((ptItem) => {
        const [lon, lat] = ptItem.coord;
        if (!isValidLonLat(lon, lat)) return;
        let visiblePt = true;
        if (clipCtx && subRes) {
          if (!isLonLatWithinExpandedBoundaryBox([[lon, lat]], clipCtx)) {
            visiblePt = false;
          } else {
            try {
              visiblePt = isPointInBoundaryContextUtm(subRes.fwd([lon, lat]), clipCtx);
            } catch {
              visiblePt = false;
            }
          }
        }
        if (visiblePt) {
          boundsLatLngs.push([lat, lon]);
          exPts.push({
            label: ptItem.label || exLayer.name,
            latLng: [lat, lon],
          });
        }
      });

      if (exPolys.length > 0 || exLines.length > 0 || exPts.length > 0) {
        extraLayers.push({
          id: exLayer.id,
          name: exLayer.name,
          colorHex: exLayer.colorHex,
          polygons: exPolys,
          lines: exLines,
          points: exPts,
        });
      }
    });

    if (boundsLatLngs.length === 0) return;

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (let i = 0; i < boundsLatLngs.length; i++) {
      const [lat, lon] = boundsLatLngs[i];
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    }

    const centerLatLng: [number, number] | null =
      Number.isFinite(minLat) && Number.isFinite(maxLat)
        ? [(minLat + maxLat) / 2, (minLon + maxLon) / 2]
        : null;

    overlays.push({
      caseRecord: sc,
      projectId: sc.id,
      caseName: sc.caseName,
      referenceNumber: sc.referenceNumber,
      accentColor,
      hasFullSubdivision: Boolean(subRes),
      boundaryRingsLatLng,
      blocks,
      plots,
      countedHalfPlots,
      remainderHalfPlots,
      internalRoads,
      wadiLines,
      wadiPolygons,
      cityRoadLines,
      specialAreas,
      sampleBlocks,
      extraLayers,
      boundsLatLngs,
      centerLatLng,
    });
  });

  return overlays;
}
