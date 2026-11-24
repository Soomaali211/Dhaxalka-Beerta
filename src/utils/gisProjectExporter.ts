import JSZip from 'jszip';
import { SavedInheritanceCase } from '../types/inheritance';
import {
  FairLandAllocationResult,
  LandSubdivisionState,
  Point2D,
  SubdivisionComputationResult,
} from '../types/landSubdivision';
import {
  doesSubdivisionHaveGeometry,
  hydrateCaseSubdivisionSnapshot,
} from './caseManagementEngine';
import { calculateInheritance } from './faraidCalculator';
import {
  allocatePlotsFairlyToHeirs,
  buildExportLayers,
  computeLandSubdivision,
  PRJ_WGS84,
  triggerBrowserDownload,
  writeDbf,
  writePointShpAndShx,
  writePolylineShpAndShx,
  writeShpAndShx,
} from './landSubdivisionEngine';

export type StorageExportFormat = 'geojson' | 'kml' | 'shapefile' | 'kmz';

export type ExportGeometryKind = 'Polygon' | 'LineString' | 'Point';

export interface ExportedGisFeature {
  id: string;
  name: string;
  geometryKind: ExportGeometryKind;
  /** Closed [lon, lat][] for Polygon, [lon, lat][] for LineString, single [lon, lat] wrapped as [pt] for Point */
  coordsLonLat: Point2D[];
  properties: Record<string, string | number>;
}

export interface ExportedGisLayer {
  name: string;
  geometryKind: ExportGeometryKind;
  fillHex: string;
  strokeHex: string;
  features: ExportedGisFeature[];
}

export interface ProjectGisExportArtifact {
  ok: true;
  filename: string;
  format: StorageExportFormat;
  mimeType: string;
  featureCount: number;
  layerNames: string[];
  warnings: string[];
  blob: Blob;
  textPreview?: string;
}

export interface ProjectGisExportError {
  ok: false;
  errorMessage: string;
}

export type ProjectGisExportResult = ProjectGisExportArtifact | ProjectGisExportError;

function sanitizeFileSlug(raw: string): string {
  const clean = (raw || 'Mashruuc_GIS')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'Mashruuc_GIS';
}

function sanitizeLayerFileName(raw: string): string {
  const clean = (raw || 'Layer')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean.slice(0, 48) || 'Layer';
}

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Converts `#RRGGBB` + 0..255 alpha into KML `aabbggrr` color string */
function hexToKmlColor(hex: string, alpha = 0xcc): string {
  const clean = (hex || '#22c55e').replace('#', '').trim();
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.padEnd(6, '0').slice(0, 6);
  const r = full.slice(0, 2);
  const g = full.slice(2, 4);
  const b = full.slice(4, 6);
  const a = Math.max(0, Math.min(255, Math.round(alpha))).toString(16).padStart(2, '0');
  return `${a}${b}${g}${r}`.toLowerCase();
}

function closeLonLatRing(ring: Point2D[]): Point2D[] {
  const valid = ring.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (valid.length < 3) return [];
  const rounded: Point2D[] = valid.map((p) => [+p[0].toFixed(8), +p[1].toFixed(8)]);
  const first = rounded[0];
  const last = rounded[rounded.length - 1];
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 1e-9) {
    rounded.push([first[0], first[1]]);
  }
  return rounded.length >= 4 ? rounded : [];
}

function sanitizeLineLonLat(coords: Point2D[]): Point2D[] {
  const valid = coords.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (valid.length < 2) return [];
  return valid.map((p) => [+p[0].toFixed(8), +p[1].toFixed(8)]);
}

function normalizePropsForExport(
  raw: Record<string, unknown> | undefined
): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (!raw || typeof raw !== 'object') return out;
  Object.entries(raw).forEach(([k, v]) => {
    if (v === null || v === undefined) return;
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
    } else if (typeof v === 'boolean') {
      out[k] = v ? 'YES' : 'NO';
    } else if (typeof v === 'string') {
      out[k] = v;
    } else {
      try {
        out[k] = JSON.stringify(v);
      } catch {
        out[k] = String(v);
      }
    }
  });
  return out;
}

function resolveFeatureId(
  layerName: string,
  props: Record<string, string | number>,
  index: number
): string {
  const candidate =
    props.Half_ID ??
    props.Plot_ID ??
    props.Block_ID ??
    props.Road_ID ??
    props.Feature_ID ??
    props.id ??
    props.ID;
  if (candidate !== undefined && String(candidate).trim() !== '') {
    return String(candidate).trim();
  }
  return `${layerName}_${index + 1}`;
}

function resolveFeatureDisplayName(
  layerName: string,
  props: Record<string, string | number>,
  fallbackId: string
): string {
  const candidate =
    props.Name ??
    props.Plot_ID ??
    props.Half_ID ??
    props.Block_ID ??
    props.Road_ID ??
    props.Spec_Name ??
    props.Case_Name;
  if (candidate !== undefined && String(candidate).trim() !== '') {
    return String(candidate).trim();
  }
  return `${layerName} · ${fallbackId}`;
}

const LAYER_COLORS: Record<string, { fill: string; stroke: string }> = {
  Boundary_Beerta: { fill: '#e2e8f0', stroke: '#dc2626' },
  Blocks: { fill: '#dbeafe', stroke: '#1d4ed8' },
  Plots: { fill: '#ffffff', stroke: '#334155' },
  Half_Plots: { fill: '#ccfbf1', stroke: '#0f766e' },
  Half_Plots_Validation: { fill: '#fecaca', stroke: '#dc2626' },
  Special_Areas: { fill: '#ede9fe', stroke: '#7c3aed' },
  Reference_Blocks: { fill: '#fef3c7', stroke: '#d97706' },
  Internal_Roads: { fill: '#cbd5e1', stroke: '#64748b' },
  Wadis: { fill: '#bae6fd', stroke: '#0284c7' },
  City_Roads: { fill: '#fde68a', stroke: '#b45309' },
};

export function resolveExportDataForSavedCase(options: {
  savedCase: SavedInheritanceCase;
  activeCaseId: string;
  liveSubdivisionState?: LandSubdivisionState | null;
  liveSubdivisionResult?: SubdivisionComputationResult | null;
}): {
  state: LandSubdivisionState;
  result: SubdivisionComputationResult | null;
  allocation: FairLandAllocationResult | null;
  warnings: string[];
} {
  const { savedCase, activeCaseId, liveSubdivisionState, liveSubdivisionResult } = options;
  const warnings: string[] = [];

  const isLive = savedCase.id === activeCaseId && Boolean(liveSubdivisionState);
  const state = isLive
    ? (liveSubdivisionState as LandSubdivisionState)
    : hydrateCaseSubdivisionSnapshot(savedCase.landSubdivisionSnapshot, savedCase.hasMapGeometry);

  let result: SubdivisionComputationResult | null = null;
  if (isLive && liveSubdivisionResult) {
    result = liveSubdivisionResult;
  } else if (doesSubdivisionHaveGeometry(state)) {
    try {
      const bItem = state.boundaryItems[state.selectedBoundaryIndex] || state.boundaryItems[0] || null;
      const sCand =
        state.selectedSampleIndex >= 0
          ? state.sampleCandidates[state.selectedSampleIndex] || null
          : null;
      result = computeLandSubdivision(
        bItem,
        sCand,
        state.params,
        state.prebuiltSubdivision,
        state.specialAreaItems
      );
    } catch (err) {
      warnings.push(
        err instanceof Error
          ? `Xisaabinta qaybsiga khariidadda dib looma socodsiin: ${err.message}`
          : 'Xisaabinta qaybsiga khariidadda dib looma socodsiin.'
      );
    }
  }

  let allocation: FairLandAllocationResult | null = null;
  if (result && result.plots.length > 0 && savedCase.heirsInput) {
    try {
      const calc = calculateInheritance(
        savedCase.heirsInput,
        savedCase.assets || [],
        savedCase.deductions || []
      );
      if (calc.heirShares.length > 0) {
        allocation = allocatePlotsFairlyToHeirs(
          result,
          state.blockTiers,
          state.plotTierOverrides,
          state.manualPlotHeirOverrides,
          state.tierUnitPrices,
          state.allocationMode,
          calc,
          savedCase.heirsInput,
          {
            blockZones: state.blockZones,
            plotMetadata: state.plotMetadata,
            blockMetadata: state.blockMetadata,
            enforceNonAdjacentBlocks: state.enforceNonAdjacentBlocks,
            includeValidHalfPlots: Boolean(state.includeValidHalfPlotsInAllocation),
            approvalStatus: state.approvalStatus,
            approvedBy: state.approvedBy,
            approvedAt: state.approvedAt,
          }
        );
      }
    } catch {
      // Heir calculation optional when case has no valid heirs configured
    }
  }

  return { state, result, allocation, warnings };
}

export function collectProjectExportLayers(options: {
  savedCase: SavedInheritanceCase;
  activeCaseId: string;
  liveSubdivisionState?: LandSubdivisionState | null;
  liveSubdivisionResult?: SubdivisionComputationResult | null;
}): {
  layers: ExportedGisLayer[];
  totalFeatures: number;
  warnings: string[];
} {
  const { savedCase } = options;
  const { state, result, allocation, warnings } = resolveExportDataForSavedCase(options);
  const layers: ExportedGisLayer[] = [];

  const caseMeta = {
    caseId: savedCase.id,
    caseName: savedCase.caseName,
    referenceNumber: savedCase.referenceNumber,
    caseDate: savedCase.caseDate,
    caseStatus: savedCase.status,
  };

  // 1. Subdivision & Core Layers from existing `buildExportLayers` engine
  if (result) {
    const rawLayers = buildExportLayers(
      result,
      state.blockTiers,
      state.plotTierOverrides,
      allocation,
      {
        blockZones: state.blockZones,
        plotMetadata: state.plotMetadata,
        blockMetadata: state.blockMetadata,
        approvalStatus: state.approvalStatus,
        caseMeta,
      }
    );

    Object.entries(rawLayers).forEach(([layerName, feats]) => {
      const colors = LAYER_COLORS[layerName] || { fill: '#e2e8f0', stroke: '#0f172a' };
      const exportedFeats: ExportedGisFeature[] = [];
      feats.forEach((f, idx) => {
        const wgsPts = f.ring.map((pt) => result.inv(pt));
        const closed = closeLonLatRing(wgsPts);
        if (closed.length < 4) return;
        const fid = resolveFeatureId(layerName, f.props, idx);
        const props: Record<string, string | number> = {
          Layer: layerName,
          Feature_ID: fid,
          ...f.props,
        };
        exportedFeats.push({
          id: fid,
          name: resolveFeatureDisplayName(layerName, props, fid),
          geometryKind: 'Polygon',
          coordsLonLat: closed,
          properties: props,
        });
      });

      if (exportedFeats.length > 0) {
        layers.push({
          name: layerName,
          geometryKind: 'Polygon',
          fillHex: colors.fill,
          strokeHex: colors.stroke,
          features: exportedFeats,
        });
      }
    });
  } else {
    // Raw boundary / special areas when no computed subdivision result exists yet
    if (Array.isArray(state.boundaryItems) && state.boundaryItems.length > 0) {
      const polyFeats: ExportedGisFeature[] = [];
      const lineFeats: ExportedGisFeature[] = [];
      state.boundaryItems.forEach((item, idx) => {
        const rawProps = normalizePropsForExport(item.rawProperties);
        const fid = resolveFeatureId('Boundary_Beerta', rawProps, idx);
        const props: Record<string, string | number> = {
          Layer: 'Boundary_Beerta',
          Feature_ID: fid,
          Case_Name: savedCase.caseName,
          Ref_No: savedCase.referenceNumber,
          Name: item.name || `Boundary ${idx + 1}`,
          ...rawProps,
        };
        if (item.type === 'Polygon') {
          const closed = closeLonLatRing(item.coords);
          if (closed.length >= 4) {
            polyFeats.push({
              id: fid,
              name: String(props.Name),
              geometryKind: 'Polygon',
              coordsLonLat: closed,
              properties: props,
            });
          }
        } else {
          const line = sanitizeLineLonLat(item.coords);
          if (line.length >= 2) {
            lineFeats.push({
              id: fid,
              name: String(props.Name),
              geometryKind: 'LineString',
              coordsLonLat: line,
              properties: props,
            });
          }
        }
      });
      if (polyFeats.length > 0) {
        layers.push({
          name: 'Boundary_Beerta',
          geometryKind: 'Polygon',
          fillHex: LAYER_COLORS.Boundary_Beerta.fill,
          strokeHex: LAYER_COLORS.Boundary_Beerta.stroke,
          features: polyFeats,
        });
      }
      if (lineFeats.length > 0) {
        layers.push({
          name: 'Boundary_Beerta_Lines',
          geometryKind: 'LineString',
          fillHex: LAYER_COLORS.Boundary_Beerta.fill,
          strokeHex: LAYER_COLORS.Boundary_Beerta.stroke,
          features: lineFeats,
        });
      }
    }

    if (Array.isArray(state.specialAreaItems) && state.specialAreaItems.length > 0) {
      const spFeats: ExportedGisFeature[] = [];
      state.specialAreaItems.forEach((item, idx) => {
        const closed = closeLonLatRing(item.coords);
        if (closed.length < 4) return;
        const rawProps = normalizePropsForExport(item.rawProperties);
        const fid = resolveFeatureId('Special_Areas', rawProps, idx);
        spFeats.push({
          id: fid,
          name: item.name || `Special Area ${idx + 1}`,
          geometryKind: 'Polygon',
          coordsLonLat: closed,
          properties: {
            Layer: 'Special_Areas',
            Feature_ID: fid,
            Case_Name: savedCase.caseName,
            Ref_No: savedCase.referenceNumber,
            Name: item.name || `Special Area ${idx + 1}`,
            ...rawProps,
          },
        });
      });
      if (spFeats.length > 0) {
        layers.push({
          name: 'Special_Areas',
          geometryKind: 'Polygon',
          fillHex: LAYER_COLORS.Special_Areas.fill,
          strokeHex: LAYER_COLORS.Special_Areas.stroke,
          features: spFeats,
        });
      }
    }
  }

  // 2. Wadis (`state.wadiItems`)
  if (Array.isArray(state.wadiItems) && state.wadiItems.length > 0) {
    const wadiLines: ExportedGisFeature[] = [];
    const wadiPolys: ExportedGisFeature[] = [];
    state.wadiItems.forEach((item, idx) => {
      const rawProps = normalizePropsForExport(item.rawProperties);
      const fid = resolveFeatureId('Wadis', rawProps, idx);
      const props: Record<string, string | number> = {
        Layer: 'Wadis',
        Feature_ID: fid,
        Case_Name: savedCase.caseName,
        Ref_No: savedCase.referenceNumber,
        Name: item.name || `Dooxa ${idx + 1}`,
        ...rawProps,
      };
      if (item.type === 'Polygon') {
        const closed = closeLonLatRing(item.coords);
        if (closed.length >= 4) {
          wadiPolys.push({
            id: fid,
            name: String(props.Name),
            geometryKind: 'Polygon',
            coordsLonLat: closed,
            properties: props,
          });
        }
      } else {
        const line = sanitizeLineLonLat(item.coords);
        if (line.length >= 2) {
          wadiLines.push({
            id: fid,
            name: String(props.Name),
            geometryKind: 'LineString',
            coordsLonLat: line,
            properties: props,
          });
        }
      }
    });
    if (wadiLines.length > 0) {
      layers.push({
        name: wadiPolys.length > 0 ? 'Wadis_Lines' : 'Wadis',
        geometryKind: 'LineString',
        fillHex: LAYER_COLORS.Wadis.fill,
        strokeHex: LAYER_COLORS.Wadis.stroke,
        features: wadiLines,
      });
    }
    if (wadiPolys.length > 0) {
      layers.push({
        name: wadiLines.length > 0 ? 'Wadis_Polygons' : 'Wadis',
        geometryKind: 'Polygon',
        fillHex: LAYER_COLORS.Wadis.fill,
        strokeHex: LAYER_COLORS.Wadis.stroke,
        features: wadiPolys,
      });
    }
  }

  // 3. City-Connecting Roads (`state.roadItems`)
  if (Array.isArray(state.roadItems) && state.roadItems.length > 0) {
    const roadLines: ExportedGisFeature[] = [];
    const roadPolys: ExportedGisFeature[] = [];
    state.roadItems.forEach((item, idx) => {
      const rawProps = normalizePropsForExport(item.rawProperties);
      const fid = resolveFeatureId('City_Roads', rawProps, idx);
      const props: Record<string, string | number> = {
        Layer: 'City_Roads',
        Feature_ID: fid,
        Case_Name: savedCase.caseName,
        Ref_No: savedCase.referenceNumber,
        Name: item.name || `Waddo ${idx + 1}`,
        ...rawProps,
      };
      if (item.type === 'Polygon') {
        const closed = closeLonLatRing(item.coords);
        if (closed.length >= 4) {
          roadPolys.push({
            id: fid,
            name: String(props.Name),
            geometryKind: 'Polygon',
            coordsLonLat: closed,
            properties: props,
          });
        }
      } else {
        const line = sanitizeLineLonLat(item.coords);
        if (line.length >= 2) {
          roadLines.push({
            id: fid,
            name: String(props.Name),
            geometryKind: 'LineString',
            coordsLonLat: line,
            properties: props,
          });
        }
      }
    });
    if (roadLines.length > 0) {
      layers.push({
        name: roadPolys.length > 0 ? 'City_Roads_Lines' : 'City_Roads',
        geometryKind: 'LineString',
        fillHex: LAYER_COLORS.City_Roads.fill,
        strokeHex: LAYER_COLORS.City_Roads.stroke,
        features: roadLines,
      });
    }
    if (roadPolys.length > 0) {
      layers.push({
        name: roadLines.length > 0 ? 'City_Roads_Polygons' : 'City_Roads',
        geometryKind: 'Polygon',
        fillHex: LAYER_COLORS.City_Roads.fill,
        strokeHex: LAYER_COLORS.City_Roads.stroke,
        features: roadPolys,
      });
    }
  }

  // 4. Extra Overlay Layers (`state.extraOverlayLayers`)
  if (Array.isArray(state.extraOverlayLayers) && state.extraOverlayLayers.length > 0) {
    const usedNames = new Set(layers.map((l) => l.name.toLowerCase()));
    const allocLayerName = (base: string) => {
      const clean = sanitizeLayerFileName(base);
      let candidate = clean;
      let n = 2;
      while (usedNames.has(candidate.toLowerCase())) {
        candidate = `${clean.slice(0, 42)}_${n++}`;
      }
      usedNames.add(candidate.toLowerCase());
      return candidate;
    };

    state.extraOverlayLayers.forEach((extra) => {
      const hasMultiKinds =
        [
          extra.polygonsLonLat.length > 0,
          extra.linesLonLat.length > 0,
          extra.pointsLonLat.length > 0,
        ].filter(Boolean).length > 1;

      if (extra.polygonsLonLat.length > 0) {
        const layerName = allocLayerName(
          hasMultiKinds ? `${extra.name}_Polygons` : extra.name
        );
        const feats: ExportedGisFeature[] = [];
        extra.polygonsLonLat.forEach((poly, idx) => {
          const closed = closeLonLatRing(poly.ring);
          if (closed.length < 4) return;
          const fid = `${layerName}_${idx + 1}`;
          feats.push({
            id: fid,
            name: poly.label || fid,
            geometryKind: 'Polygon',
            coordsLonLat: closed,
            properties: {
              Layer: extra.name,
              Feature_ID: fid,
              Name: poly.label || extra.name,
              Case_Name: savedCase.caseName,
              Ref_No: savedCase.referenceNumber,
            },
          });
        });
        if (feats.length > 0) {
          layers.push({
            name: layerName,
            geometryKind: 'Polygon',
            fillHex: extra.colorHex || '#f59e0b',
            strokeHex: extra.colorHex || '#b45309',
            features: feats,
          });
        }
      }

      if (extra.linesLonLat.length > 0) {
        const layerName = allocLayerName(
          hasMultiKinds ? `${extra.name}_Lines` : extra.name
        );
        const feats: ExportedGisFeature[] = [];
        extra.linesLonLat.forEach((ln, idx) => {
          const coords = sanitizeLineLonLat(ln.coords);
          if (coords.length < 2) return;
          const fid = `${layerName}_${idx + 1}`;
          feats.push({
            id: fid,
            name: ln.label || fid,
            geometryKind: 'LineString',
            coordsLonLat: coords,
            properties: {
              Layer: extra.name,
              Feature_ID: fid,
              Name: ln.label || extra.name,
              Case_Name: savedCase.caseName,
              Ref_No: savedCase.referenceNumber,
            },
          });
        });
        if (feats.length > 0) {
          layers.push({
            name: layerName,
            geometryKind: 'LineString',
            fillHex: extra.colorHex || '#f59e0b',
            strokeHex: extra.colorHex || '#f59e0b',
            features: feats,
          });
        }
      }

      if (extra.pointsLonLat.length > 0) {
        const layerName = allocLayerName(
          hasMultiKinds ? `${extra.name}_Points` : extra.name
        );
        const feats: ExportedGisFeature[] = [];
        extra.pointsLonLat.forEach((pt, idx) => {
          if (!Number.isFinite(pt.coord[0]) || !Number.isFinite(pt.coord[1])) return;
          const fid = `${layerName}_${idx + 1}`;
          feats.push({
            id: fid,
            name: pt.label || fid,
            geometryKind: 'Point',
            coordsLonLat: [[+pt.coord[0].toFixed(8), +pt.coord[1].toFixed(8)]],
            properties: {
              Layer: extra.name,
              Feature_ID: fid,
              Name: pt.label || extra.name,
              Case_Name: savedCase.caseName,
              Ref_No: savedCase.referenceNumber,
            },
          });
        });
        if (feats.length > 0) {
          layers.push({
            name: layerName,
            geometryKind: 'Point',
            fillHex: extra.colorHex || '#f59e0b',
            strokeHex: extra.colorHex || '#b45309',
            features: feats,
          });
        }
      }
    });
  }

  const totalFeatures = layers.reduce((sum, l) => sum + l.features.length, 0);
  return { layers, totalFeatures, warnings };
}

export function buildGeoJsonStringFromExportLayers(
  projectTitle: string,
  layers: ExportedGisLayer[]
): string {
  const features = layers.flatMap((layer) =>
    layer.features.map((feat) => ({
      type: 'Feature',
      id: feat.id,
      properties: {
        ...feat.properties,
      },
      geometry:
        feat.geometryKind === 'Polygon'
          ? { type: 'Polygon', coordinates: [feat.coordsLonLat] }
          : feat.geometryKind === 'LineString'
          ? { type: 'LineString', coordinates: feat.coordsLonLat }
          : { type: 'Point', coordinates: feat.coordsLonLat[0] },
    }))
  );

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      name: projectTitle,
      features,
    },
    null,
    2
  );
}

export function buildKmlXmlFromExportLayers(
  projectTitle: string,
  description: string,
  layers: ExportedGisLayer[]
): string {
  const stylesXml = layers
    .map((layer) => {
      const sid = `style_${sanitizeLayerFileName(layer.name)}`;
      const strokeColor = hexToKmlColor(layer.strokeHex, 0xff);
      const fillColor = hexToKmlColor(
        layer.fillHex,
        layer.name === 'Boundary_Beerta' ? 0x22 : layer.name === 'Blocks' ? 0x28 : 0x77
      );
      const lineWidth = layer.name === 'Boundary_Beerta' ? 2.5 : layer.geometryKind === 'LineString' ? 2.2 : 1.2;
      return [
        `    <Style id="${escapeXml(sid)}">`,
        `      <LineStyle><color>${strokeColor}</color><width>${lineWidth}</width></LineStyle>`,
        `      <PolyStyle><color>${fillColor}</color><fill>1</fill><outline>1</outline></PolyStyle>`,
        `      <IconStyle><color>${strokeColor}</color><scale>1.0</scale></IconStyle>`,
        `    </Style>`,
      ].join('\n');
    })
    .join('\n');

  const foldersXml = layers
    .map((layer) => {
      const sid = `style_${sanitizeLayerFileName(layer.name)}`;
      const placemarks = layer.features
        .map((feat) => {
          const extendedRows = Object.entries(feat.properties)
            .map(
              ([k, v]) =>
                `          <Data name="${escapeXml(k)}"><value>${escapeXml(String(v))}</value></Data>`
            )
            .join('\n');
          const coordString = feat.coordsLonLat
            .map(([lon, lat]) => `${lon},${lat},0`)
            .join(' ');
          const geomXml =
            feat.geometryKind === 'Polygon'
              ? `        <Polygon><tessellate>1</tessellate><outerBoundaryIs><LinearRing><coordinates>${coordString}</coordinates></LinearRing></outerBoundaryIs></Polygon>`
              : feat.geometryKind === 'LineString'
              ? `        <LineString><tessellate>1</tessellate><coordinates>${coordString}</coordinates></LineString>`
              : `        <Point><coordinates>${coordString}</coordinates></Point>`;
          const summaryDesc = Object.entries(feat.properties)
            .slice(0, 12)
            .map(([k, v]) => `${k}: ${v}`)
            .join('\n');
          return [
            `      <Placemark id="${escapeXml(feat.id)}">`,
            `        <name>${escapeXml(feat.name)}</name>`,
            `        <description>${escapeXml(summaryDesc)}</description>`,
            `        <styleUrl>#${escapeXml(sid)}</styleUrl>`,
            `        <ExtendedData>`,
            extendedRows,
            `        </ExtendedData>`,
            geomXml,
            `      </Placemark>`,
          ].join('\n');
        })
        .join('\n');

      return [
        `    <Folder>`,
        `      <name>${escapeXml(layer.name)}</name>`,
        placemarks,
        `    </Folder>`,
      ].join('\n');
    })
    .join('\n');

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<kml xmlns="http://www.opengis.net/kml/2.2">`,
    `  <Document>`,
    `    <name>${escapeXml(projectTitle)}</name>`,
    `    <description>${escapeXml(description)}</description>`,
    stylesXml,
    foldersXml,
    `  </Document>`,
    `</kml>`,
  ].join('\n');
}

function buildDbfSchemaAndRowsForLayer(features: ExportedGisFeature[]) {
  const keySet = new Set<string>();
  features.forEach((f) => {
    Object.keys(f.properties).forEach((k) => keySet.add(k));
  });
  const keys = Array.from(keySet);
  const fields = keys.map((key) => {
    const isNumeric = features.every(
      (f) => f.properties[key] === undefined || typeof f.properties[key] === 'number'
    );
    if (isNumeric) {
      const hasFloat = features.some((f) => {
        const v = f.properties[key];
        return typeof v === 'number' && !Number.isInteger(v);
      });
      return { name: key, type: 'N' as const, len: 16, dec: hasFloat ? 3 : 0 };
    }
    const maxLen = features.reduce((m, f) => {
      const v = f.properties[key];
      const len = v === undefined ? 0 : String(v).length;
      return Math.max(m, len);
    }, 16);
    return { name: key, type: 'C' as const, len: Math.min(254, Math.max(16, maxLen)) };
  });
  const rows = features.map((f) => keys.map((k) => f.properties[k]));
  return { fields, rows };
}

export async function buildProjectGisExportArtifacts(options: {
  savedCase: SavedInheritanceCase;
  activeCaseId: string;
  liveSubdivisionState?: LandSubdivisionState | null;
  liveSubdivisionResult?: SubdivisionComputationResult | null;
  format: StorageExportFormat;
}): Promise<ProjectGisExportResult> {
  const { savedCase, format } = options;

  try {
    const { layers, totalFeatures, warnings } = collectProjectExportLayers(options);
    if (totalFeatures === 0 || layers.length === 0) {
      return {
        ok: false,
        errorMessage: `Mashruuca "${savedCase.caseName}" malaha xog GIS ah (Boundary, Blocks, Plots, Roads ama Layers) oo la dhoofin karo.`,
      };
    }

    const refPrefix = savedCase.referenceNumber
      ? `${sanitizeFileSlug(savedCase.referenceNumber)}_`
      : '';
    const baseSlug = `${refPrefix}${sanitizeFileSlug(savedCase.caseName)}`;
    const layerNames = layers.map((l) => l.name);

    if (format === 'geojson') {
      const geoJsonText = buildGeoJsonStringFromExportLayers(savedCase.caseName, layers);
      const blob = new Blob([geoJsonText], {
        type: 'application/geo+json;charset=utf-8',
      });
      return {
        ok: true,
        filename: `${baseSlug}.geojson`,
        format,
        mimeType: 'application/geo+json',
        featureCount: totalFeatures,
        layerNames,
        warnings,
        blob,
        textPreview: geoJsonText,
      };
    }

    if (format === 'kml') {
      const kmlXml = buildKmlXmlFromExportLayers(
        savedCase.caseName,
        `${savedCase.referenceNumber || ''} ${savedCase.description || ''}`.trim(),
        layers
      );
      const blob = new Blob([kmlXml], {
        type: 'application/vnd.google-earth.kml+xml;charset=utf-8',
      });
      return {
        ok: true,
        filename: `${baseSlug}.kml`,
        format,
        mimeType: 'application/vnd.google-earth.kml+xml',
        featureCount: totalFeatures,
        layerNames,
        warnings,
        blob,
        textPreview: kmlXml,
      };
    }

    if (format === 'kmz') {
      const kmlXml = buildKmlXmlFromExportLayers(
        savedCase.caseName,
        `${savedCase.referenceNumber || ''} ${savedCase.description || ''}`.trim(),
        layers
      );
      const zip = new JSZip();
      zip.file('doc.kml', kmlXml);
      const buffer = await zip.generateAsync({
        type: 'arraybuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });
      const blob = new Blob([buffer], { type: 'application/vnd.google-earth.kmz' });
      return {
        ok: true,
        filename: `${baseSlug}.kmz`,
        format,
        mimeType: 'application/vnd.google-earth.kmz',
        featureCount: totalFeatures,
        layerNames,
        warnings,
        blob,
        textPreview: kmlXml,
      };
    }

    // Shapefile (.zip) containing .shp, .shx, .dbf, .prj, .cpg for every layer in WGS84
    const zip = new JSZip();
    const usedLayerFiles = new Set<string>();

    layers.forEach((layer) => {
      if (layer.features.length === 0) return;
      let fileBase = sanitizeLayerFileName(layer.name);
      let idx = 2;
      while (usedLayerFiles.has(fileBase.toLowerCase())) {
        fileBase = `${sanitizeLayerFileName(layer.name).slice(0, 42)}_${idx++}`;
      }
      usedLayerFiles.add(fileBase.toLowerCase());

      let shpData: { shp: Uint8Array; shx: Uint8Array };
      if (layer.geometryKind === 'Polygon') {
        shpData = writeShpAndShx(layer.features.map((f) => f.coordsLonLat));
      } else if (layer.geometryKind === 'LineString') {
        shpData = writePolylineShpAndShx(layer.features.map((f) => f.coordsLonLat));
      } else {
        shpData = writePointShpAndShx(layer.features.map((f) => f.coordsLonLat[0]));
      }

      const { fields, rows } = buildDbfSchemaAndRowsForLayer(layer.features);
      zip.file(`${fileBase}.shp`, shpData.shp);
      zip.file(`${fileBase}.shx`, shpData.shx);
      zip.file(`${fileBase}.dbf`, writeDbf(fields, rows));
      zip.file(`${fileBase}.prj`, PRJ_WGS84);
      zip.file(`${fileBase}.cpg`, 'UTF-8');
    });

    const buffer = await zip.generateAsync({
      type: 'arraybuffer',
      compression: 'DEFLATE',
    });
    const blob = new Blob([buffer], { type: 'application/zip' });
    return {
      ok: true,
      filename: `${baseSlug}_Shapefile.zip`,
      format: 'shapefile',
      mimeType: 'application/zip',
      featureCount: totalFeatures,
      layerNames,
      warnings,
      blob,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Khalad lama filaan ah ayaa dhacay.';
    return {
      ok: false,
      errorMessage: `Dhoofinta ${format.toUpperCase()} waa fashilantay: ${msg}`,
    };
  }
}

export async function exportAndDownloadProjectGis(options: {
  savedCase: SavedInheritanceCase;
  activeCaseId: string;
  liveSubdivisionState?: LandSubdivisionState | null;
  liveSubdivisionResult?: SubdivisionComputationResult | null;
  format: StorageExportFormat;
}): Promise<ProjectGisExportResult> {
  const res = await buildProjectGisExportArtifacts(options);
  if (res.ok) {
    triggerBrowserDownload(res.filename, res.blob);
  }
  return res;
}
