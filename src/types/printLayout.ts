export type PageSizePreset = 'A4' | 'A3' | 'A2' | 'A1' | 'custom';
export type PageOrientation = 'portrait' | 'landscape';
export type PageUnit = 'mm' | 'cm' | 'in';

export interface PageMarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PrintPageConfig {
  sizePreset: PageSizePreset;
  orientation: PageOrientation;
  unit: PageUnit;
  customWidthMm: number;
  customHeightMm: number;
  marginsMm: PageMarginsMm;
  showGrid: boolean;
  gridSpacingMm: number;
  showAlignmentGuides: boolean;
  backgroundColor: string;
}

export type LayoutBasemapType =
  | 'none'
  | 'google_satellite'
  | 'satellite'
  | 'osm'
  | 'terrain'
  | 'offline_vector';

export type MapFrameLayerId =
  | 'boundaries'
  | 'blocks'
  | 'plots'
  | 'half_plots_valid'
  | 'half_plots_other'
  | 'roads'
  | 'special_plots'
  | 'wadis'
  | 'extra_layers';

export interface MapFrameLayerConfig {
  id: MapFrameLayerId;
  label: string;
  visible: boolean;
  opacity: number; // 0..1
  order: number;
  strokeColor?: string;
  fillColor?: string;
  strokeWidth?: number;
}

export interface MapFrameLabelConfig {
  showBlockIds: boolean;
  showPlotIds: boolean;
  showOtherLabels: boolean;
  fontFamily:
    | 'Plus Jakarta Sans'
    | 'JetBrains Mono'
    | 'Georgia'
    | 'Arial'
    | 'Times New Roman';
  blockFontSizePx: number;
  plotFontSizePx: number;
  textColor: string;
  haloColor: string;
  textAlign: 'left' | 'center' | 'right';
  placement: 'centroid' | 'top' | 'bottom';
}

export interface MapFrameExtent {
  /** UTM bounding box [minX, minY, maxX, maxY] in meters for exact metric scale & WYSIWYG parity */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type LayoutElementType =
  | 'map'
  | 'legend'
  | 'north_arrow'
  | 'scale_bar'
  | 'stats'
  | 'text'
  | 'image'
  | 'shape'
  | 'table'
  | 'metadata';

export interface LayoutElementBase {
  id: string;
  pageId: string;
  type: LayoutElementType;
  name: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
  zIndex: number;
  visible: boolean;
  locked?: boolean;
  opacity: number;
  backgroundColor?: string;
  borderColor?: string;
  borderWidthMm?: number;
}

export interface MapFrameBoundaryClippingConfig {
  blocks: boolean;
  plots: boolean;
  halfPlots: boolean;
  roads: boolean;
}

export type GisAnalysisSourceLayer =
  | 'wadis'
  | 'roads'
  | 'boundary'
  | 'blocks'
  | 'plots'
  | 'special_plots'
  | 'extra_layers';

export type GisAnalysisTargetLayer =
  | 'plots'
  | 'valid_half_plots'
  | 'all_plots_and_halves'
  | 'blocks'
  | 'extra_layers';

export type GisBufferPredicate = 'intersects' | 'within' | 'outside';
export type GisDistanceFilterMode = 'all' | 'within_max' | 'beyond_min';

export interface MapFrameGisAnalysisOverlay {
  enabled: boolean;
  kind: 'buffer' | 'distance' | 'selection' | 'thematic';
  title: string;
  sourceLayer: GisAnalysisSourceLayer;
  sourceExtraLayerId?: string;
  targetLayer: GisAnalysisTargetLayer;
  targetExtraLayerId?: string;
  radiusM?: number;
  bufferPredicate?: GisBufferPredicate;
  distanceFilterMode?: GisDistanceFilterMode;
  distanceThresholdM?: number;
  selectionBlockId?: string;
  selectionTier?: string;
  selectionKind?: 'all' | 'full' | 'valid_half' | 'other_half';
  selectionMinAreaM2?: number;
  selectionMaxAreaM2?: number;
  thematicField?: 'tier' | 'area' | 'wadi_dist';
  zoneFillColor?: string;
  zoneStrokeColor?: string;
  highlightFillColor?: string;
  highlightStrokeColor?: string;
  showDistanceLines?: boolean;
  showDistanceLabels?: boolean;
  showCountBadge?: boolean;
  matchedCount?: number;
  matchedAreaSqM?: number;
  summaryLine?: string;
}

export interface MapFrameElement extends LayoutElementBase {
  type: 'map';
  projectId: string;
  basemap: LayoutBasemapType;
  layers: MapFrameLayerConfig[];
  labels: MapFrameLabelConfig;
  extent: MapFrameExtent | null;
  mapRotationDeg: number;
  showNeatlineCoords: boolean;
  coordFormat: 'utm' | 'wgs84';
  gridIntervalM: number;
  showMapGrid: boolean;
  /** Independent per-frame Farm Boundary clipping controls */
  boundaryClipping?: MapFrameBoundaryClippingConfig;
  /** Live spatial GIS analysis overlay rendered on the map frame (Buffer, Distance, Selection, Thematic) */
  gisAnalysisOverlay?: MapFrameGisAnalysisOverlay | null;
}

export type LegendSymbolType = 'polygon' | 'line' | 'point' | 'hatch';

export interface LegendEntryConfig {
  id: string;
  layerKey: string;
  label: string;
  color: string;
  strokeColor: string;
  symbolType: LegendSymbolType;
  visible: boolean;
  count?: number;
}

export interface LegendElement extends LayoutElementBase {
  type: 'legend';
  linkedMapFrameId: string | null;
  autoSyncWithMap: boolean;
  title: string;
  titleFontSizePt: number;
  itemFontSizePt: number;
  fontFamily: string;
  textColor: string;
  columns: 1 | 2;
  showCounts: boolean;
  entries: LegendEntryConfig[];
}

export type NorthArrowStyle = 'classic' | 'minimal' | 'compass' | 'modern';

export interface NorthArrowElement extends LayoutElementBase {
  type: 'north_arrow';
  style: NorthArrowStyle;
  color: string;
  secondaryColor: string;
  linkedMapFrameId: string | null;
}

export type ScaleBarStyle = 'alternating' | 'line_ticks' | 'double';
export type ScaleBarUnit = 'm' | 'km' | 'ft';

export interface ScaleBarElement extends LayoutElementBase {
  type: 'scale_bar';
  linkedMapFrameId: string | null;
  autoSyncScale: boolean;
  units: ScaleBarUnit;
  segmentCount: number;
  manualSegmentLengthUnits: number;
  barStyle: ScaleBarStyle;
  fontSizePt: number;
  color: string;
  showRatioLabel: boolean;
}

export type GisStatKey =
  | 'total_blocks'
  | 'total_plots'
  | 'half_plots'
  | 'boundary_area'
  | 'plots_area'
  | 'divisible_area'
  | 'excluded_plots'
  | 'plot_dimensions'
  | 'road_width'
  | 'special_roads';

export interface StatsElement extends LayoutElementBase {
  type: 'stats';
  title: string;
  linkedMapFrameId: string | null;
  selectedStatKeys: GisStatKey[];
  fontSizePt: number;
  fontFamily: string;
  textColor: string;
}

export interface TextElement extends LayoutElementBase {
  type: 'text';
  text: string;
  fontSizePt: number;
  fontFamily: string;
  fontWeight: 'normal' | 'bold' | 'extrabold';
  fontStyle: 'normal' | 'italic';
  textColor: string;
  textAlign: 'left' | 'center' | 'right';
}

export interface ImageElement extends LayoutElementBase {
  type: 'image';
  srcDataUrl: string;
  alt: string;
  objectFit: 'contain' | 'cover';
  isLogo?: boolean;
}

export type ShapeKind = 'rectangle' | 'circle' | 'line';

export interface ShapeElement extends LayoutElementBase {
  type: 'shape';
  shapeKind: ShapeKind;
  fillColor: string;
  strokeColor: string;
  strokeWidthMm: number;
  cornerRadiusMm?: number;
}

export type TableSourceMode = 'manual' | 'gis_blocks' | 'gis_plots';

export interface TableElement extends LayoutElementBase {
  type: 'table';
  title?: string;
  sourceMode: TableSourceMode;
  headers: string[];
  rows: string[][];
  headerBgColor: string;
  headerTextColor: string;
  cellTextColor: string;
  gridColor: string;
  fontSizePt: number;
}

export type MetadataKind = 'page_title' | 'footer' | 'date' | 'location';

export interface MetadataElement extends LayoutElementBase {
  type: 'metadata';
  metaKind: MetadataKind;
  text: string;
  autoValue?: boolean;
  fontSizePt: number;
  fontFamily: string;
  textColor: string;
  textAlign: 'left' | 'center' | 'right';
}

export type LayoutElement =
  | MapFrameElement
  | LegendElement
  | NorthArrowElement
  | ScaleBarElement
  | StatsElement
  | TextElement
  | ImageElement
  | ShapeElement
  | TableElement
  | MetadataElement;

export interface PrintLayoutPage {
  id: string;
  name: string;
}

export interface PrintLayoutDocument {
  id: string;
  /** Linked Saved Geographic Project ID (separate from project record) */
  projectId: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  pageConfig: PrintPageConfig;
  pages: PrintLayoutPage[];
  elements: LayoutElement[];
}

export type PrintExportFormat = 'pdf' | 'png' | 'jpg' | 'svg';

export type PdfExportMode = 'vector' | 'raster';

export interface PdfExportQualityOptions {
  mode: PdfExportMode;
  dpi: 300 | 600;
}
