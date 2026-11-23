import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  FolderOpen,
  ImagePlus,
  Layers,
  Lock,
  Plus,
  Save,
  Scissors,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { SavedInheritanceCase } from '../types/inheritance';
import {
  GisStatKey,
  ImageElement,
  LayoutBasemapType,
  LayoutElement,
  LegendElement,
  MapFrameBoundaryClippingConfig,
  MapFrameElement,
  MetadataElement,
  NorthArrowElement,
  NorthArrowStyle,
  PageOrientation,
  PageSizePreset,
  PageUnit,
  PrintExportFormat,
  PrintLayoutDocument,
  PrintPageConfig,
  ScaleBarElement,
  ScaleBarStyle,
  ScaleBarUnit,
  ShapeElement,
  ShapeKind,
  StatsElement,
  TableElement,
  TextElement,
} from '../types/printLayout';
import {
  getPageDimensionsMm,
  mmToUnit,
  normalizeMapBoundaryClipping,
  normalizeMapLayers,
  syncLegendEntriesWithMap,
  unitToMm,
} from '../utils/printLayoutStorage';

export type LeftPanelTab =
  | 'layers'
  | 'labels'
  | 'legend'
  | 'north_arrow'
  | 'scale_bar'
  | 'map_info'
  | 'image';

export type RightPanelTab =
  | 'properties'
  | 'text'
  | 'shape'
  | 'table';

interface LeftDrawerContentProps {
  tab: LeftPanelTab;
  doc: PrintLayoutDocument;
  activePageId: string;
  selectedElement: LayoutElement | null;
  activeMapFrame: MapFrameElement | null;
  savedCases: SavedInheritanceCase[];
  onClose: () => void;
  onSelectElement?: (id: string) => void;
  onUpdateElement: (elementId: string, updater: (el: LayoutElement) => LayoutElement) => void;
  onInsertLegend: () => void;
  onInsertNorthArrow: () => void;
  onInsertScaleBar: () => void;
  onInsertStats: (keys?: GisStatKey[]) => void;
  onInsertMetadata: (kind: 'page_title' | 'footer' | 'date' | 'location') => void;
  onInsertImage: (srcDataUrl: string, alt: string, isLogo?: boolean) => void;
  onZoomMapExtent: (mapId: string, factor: number) => void;
  onResetMapExtent: (mapId: string) => void;
  onStartAddMapTool: () => void;
}

const BOUNDARY_CLIP_ITEMS: {
  key: keyof MapFrameBoundaryClippingConfig;
  label: string;
  desc: string;
}[] = [
  { key: 'blocks', label: 'Blocks', desc: 'Qari qaybaha Blocks-ka ee ka baxsan xuduudka' },
  { key: 'plots', label: 'Plots', desc: 'Qari qaybaha Plots-ka buuxa ee ka baxsan xuduudka' },
  { key: 'halfPlots', label: 'Half Plots', desc: 'Qari qaybaha Half Plots-ka ee ka baxsan xuduudka' },
  { key: 'roads', label: 'Roads', desc: 'Qari qaybaha waddooyinka ee ka baxsan xuduudka' },
];

const BoundaryClippingControlsPanel: React.FC<{
  mapFrame: MapFrameElement;
  onUpdateElement: (elementId: string, updater: (el: LayoutElement) => LayoutElement) => void;
}> = ({ mapFrame, onUpdateElement }) => {
  const clipCfg = normalizeMapBoundaryClipping(mapFrame.boundaryClipping);

  const toggleKey = (key: keyof MapFrameBoundaryClippingConfig) => {
    onUpdateElement(mapFrame.id, (cur) => {
      if (cur.type !== 'map') return cur;
      const prev = normalizeMapBoundaryClipping(cur.boundaryClipping);
      return {
        ...cur,
        boundaryClipping: {
          ...prev,
          [key]: !prev[key],
        },
      };
    });
  };

  const setAll = (val: boolean) => {
    onUpdateElement(mapFrame.id, (cur) =>
      cur.type === 'map'
        ? {
            ...cur,
            boundaryClipping: {
              blocks: val,
              plots: val,
              halfPlots: val,
              roads: val,
            },
          }
        : cur
    );
  };

  return (
    <div
      data-testid="boundary-clipping-panel"
      className="rounded-xl bg-[#060d18] border border-[#223250] p-2.5 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Scissors className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
          <div className="min-w-0">
            <div className="font-extrabold text-[#e8eef7] leading-tight">
              Boundary Clipping
            </div>
            <div className="text-[10px] text-[#94a3b8] truncate">
              Goynta Xuduudka Beerta · {mapFrame.name}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setAll(true)}
            className="px-1.5 py-0.5 rounded bg-[#111b2e] hover:bg-[#162238] border border-[#223250] text-[10px] font-bold text-[#22c55e] cursor-pointer"
          >
            All ON
          </button>
          <button
            type="button"
            onClick={() => setAll(false)}
            className="px-1.5 py-0.5 rounded bg-[#111b2e] hover:bg-[#162238] border border-[#223250] text-[10px] font-bold text-[#94a3b8] cursor-pointer"
          >
            All OFF
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        {BOUNDARY_CLIP_ITEMS.map((item) => {
          const isOn = clipCfg[item.key];
          return (
            <div
              key={item.key}
              className="flex items-center justify-between gap-2 rounded-lg bg-[#0d1627] border border-[#1e2d48] px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <div className="font-bold text-xs text-[#e8eef7]">{item.label}</div>
                <div className="text-[10px] text-[#94a3b8] leading-snug">{item.desc}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isOn}
                aria-label={`Boundary Clipping ${item.label}`}
                onClick={() => toggleKey(item.key)}
                className={`min-w-[46px] h-6 px-1.5 rounded-full text-[10px] font-extrabold transition-colors shrink-0 flex items-center justify-center cursor-pointer ${
                  isOn
                    ? 'bg-[#22c55e] text-[#060d18]'
                    : 'bg-[#1a263e] text-[#94a3b8] border border-[#2d3f63]'
                }`}
              >
                {isOn ? 'ON' : 'OFF'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const STAT_OPTIONS: { key: GisStatKey; label: string }[] = [
  { key: 'total_blocks', label: 'Tirada Blocks' },
  { key: 'total_plots', label: 'Plots Buuxa' },
  { key: 'half_plots', label: 'Half-Plots (Nus)' },
  { key: 'boundary_area', label: 'Bedka Xuduudka (m² / ha)' },
  { key: 'plots_area', label: 'Bedka Guud ee Plots-ka' },
  { key: 'divisible_area', label: 'Bedka La Qaybin Karo' },
  { key: 'excluded_plots', label: 'Plots Gaarka ah (La Reebay)' },
  { key: 'plot_dimensions', label: 'Cabbirka Plot (Ballac × Dherer)' },
  { key: 'road_width', label: 'Ballaca Waddooyinka' },
  { key: 'special_roads', label: 'Waddooyinka Gaarka ah' },
];

export const PrintLayoutLeftDrawerContent: React.FC<LeftDrawerContentProps> = ({
  tab,
  doc,
  activePageId,
  selectedElement,
  activeMapFrame,
  savedCases,
  onClose,
  onSelectElement,
  onUpdateElement,
  onInsertLegend,
  onInsertNorthArrow,
  onInsertScaleBar,
  onInsertStats,
  onInsertMetadata,
  onInsertImage,
  onZoomMapExtent,
  onResetMapExtent,
  onStartAddMapTool,
}) => {
  const pageElements = doc.elements.filter((el) => el.pageId === activePageId);
  const pageMapFrames = pageElements.filter(
    (el): el is MapFrameElement => el.type === 'map'
  );
  const selectedLegend =
    (selectedElement?.type === 'legend'
      ? (selectedElement as LegendElement)
      : (pageElements.find((e) => e.type === 'legend') as LegendElement | undefined)) || null;
  const selectedNorth =
    (selectedElement?.type === 'north_arrow'
      ? (selectedElement as NorthArrowElement)
      : (pageElements.find((e) => e.type === 'north_arrow') as NorthArrowElement | undefined)) ||
    null;
  const selectedScale =
    (selectedElement?.type === 'scale_bar'
      ? (selectedElement as ScaleBarElement)
      : (pageElements.find((e) => e.type === 'scale_bar') as ScaleBarElement | undefined)) ||
    null;
  const selectedStats =
    (selectedElement?.type === 'stats'
      ? (selectedElement as StatsElement)
      : (pageElements.find((e) => e.type === 'stats') as StatsElement | undefined)) || null;

  const noMapNotice = !activeMapFrame ? (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-xs text-amber-200">
      <p className="font-semibold">Weli laguma darin Khariidad (Map Frame) boggan.</p>
      <button
        type="button"
        onClick={() => {
          onStartAddMapTool();
          onClose();
        }}
        className="w-full min-h-[40px] rounded-xl bg-[#22c55e] text-[#060d18] font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Plus className="w-4 h-4" />
        <span>Ku dar Khariidad (Add Map)</span>
      </button>
    </div>
  ) : null;

  return (
    <div className="flex flex-col h-full text-[#e8eef7]">
      <div className="px-3.5 py-3 border-b border-[#223250] flex items-center justify-between">
        <span className="text-xs font-extrabold uppercase tracking-wider text-[#22c55e]">
          {tab === 'layers'
            ? 'Lakabyada & Basemap'
            : tab === 'labels'
            ? 'Sumadaha (Labels)'
            : tab === 'legend'
            ? 'Fure (Legend)'
            : tab === 'north_arrow'
            ? 'Waqooyi (North Arrow)'
            : tab === 'scale_bar'
            ? 'Miisaanka (Scale Bar)'
            : tab === 'map_info'
            ? 'Xogta & Metadata'
            : 'Sawirro & Logo'}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#a9b8d0] hover:text-white hover:bg-[#162238] cursor-pointer"
          aria-label="Xir"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {tab === 'layers' && (
          <>
            {noMapNotice}
            {activeMapFrame && (
              <>
                {pageMapFrames.length > 1 && (
                  <div className="space-y-1.5 pb-1 border-b border-[#223250]">
                    <label className="block font-bold text-[#a9b8d0]">
                      Sanduuqa Khariidadda (Active Map Frame)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {pageMapFrames.map((mf) => (
                        <button
                          key={mf.id}
                          type="button"
                          onClick={() => onSelectElement?.(mf.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                            mf.id === activeMapFrame.id
                              ? 'bg-[#22c55e] text-[#060d18]'
                              : 'bg-[#060d18] border border-[#223250] text-[#a9b8d0] hover:border-[#22c55e]'
                          }`}
                        >
                          {mf.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block font-bold text-[#a9b8d0]">
                    Khariidadda la xidhiidha (Project)
                  </label>
                  <select
                    value={activeMapFrame.projectId}
                    onChange={(e) => {
                      const nextPid = e.target.value;
                      onUpdateElement(activeMapFrame.id, (cur) =>
                        cur.type === 'map' ? { ...cur, projectId: nextPid, extent: null } : cur
                      );
                    }}
                    className="w-full min-h-[38px] rounded-xl bg-[#060d18] border border-[#223250] px-2.5 text-xs font-semibold text-[#e8eef7]"
                  >
                    {savedCases.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.caseName} ({c.referenceNumber})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-bold text-[#a9b8d0]">
                    Khariidadda Gadaal (Basemap Optional)
                  </label>
                  <select
                    value={activeMapFrame.basemap}
                    onChange={(e) =>
                      onUpdateElement(activeMapFrame.id, (cur) =>
                        cur.type === 'map'
                          ? { ...cur, basemap: e.target.value as LayoutBasemapType }
                          : cur
                      )
                    }
                    className="w-full min-h-[38px] rounded-xl bg-[#060d18] border border-[#223250] px-2.5 text-xs font-semibold text-[#e8eef7]"
                  >
                    <option value="none">Cad (Bilaa Khariidad Gadaal)</option>
                    <option value="osm">OpenStreetMap</option>
                    <option value="satellite">Satellite (Esri Imagery)</option>
                    <option value="google_satellite">Google Satellite</option>
                    <option value="terrain">Terrain / Topographic</option>
                    <option value="offline_vector">Offline Vector Grid</option>
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onZoomMapExtent(activeMapFrame.id, 1.25)}
                    className="min-h-[36px] rounded-xl bg-[#111b2e] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
                  >
                    Zoom +
                  </button>
                  <button
                    type="button"
                    onClick={() => onZoomMapExtent(activeMapFrame.id, 0.8)}
                    className="min-h-[36px] rounded-xl bg-[#111b2e] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
                  >
                    Zoom -
                  </button>
                  <button
                    type="button"
                    onClick={() => onResetMapExtent(activeMapFrame.id)}
                    className="min-h-[36px] rounded-xl bg-[#111b2e] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
                  >
                    Buuxso
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="font-bold text-[#a9b8d0]">Xarriiqaha Isuduwaha (Grid)</label>
                  <input
                    type="checkbox"
                    checked={activeMapFrame.showMapGrid}
                    onChange={(e) =>
                      onUpdateElement(activeMapFrame.id, (cur) =>
                        cur.type === 'map' ? { ...cur, showMapGrid: e.target.checked } : cur
                      )
                    }
                    className="w-4 h-4 accent-[#22c55e]"
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label className="font-bold text-[#a9b8d0]">Calaamadaha Geesaha (Coords)</label>
                  <input
                    type="checkbox"
                    checked={activeMapFrame.showNeatlineCoords}
                    onChange={(e) =>
                      onUpdateElement(activeMapFrame.id, (cur) =>
                        cur.type === 'map'
                          ? { ...cur, showNeatlineCoords: e.target.checked }
                          : cur
                      )
                    }
                    className="w-4 h-4 accent-[#22c55e]"
                  />
                </div>

                {activeMapFrame.showNeatlineCoords && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['utm', 'wgs84'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() =>
                          onUpdateElement(activeMapFrame.id, (cur) =>
                            cur.type === 'map' ? { ...cur, coordFormat: fmt } : cur
                          )
                        }
                        className={`min-h-[34px] rounded-lg font-bold uppercase cursor-pointer ${
                          activeMapFrame.coordFormat === fmt
                            ? 'bg-[#22c55e] text-[#060d18]'
                            : 'bg-[#111b2e] border border-[#223250] text-[#a9b8d0]'
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-2 pt-1 border-t border-[#223250]">
                  <div className="font-bold text-[#a9b8d0] flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#22c55e]" />
                    <span>Lakabyada Khariidadda</span>
                  </div>
                  {[...normalizeMapLayers(activeMapFrame.layers)]
                    .sort((a, b) => a.order - b.order)
                    .map((layer, idx, arr) => (
                      <div
                        key={layer.id}
                        className="rounded-xl bg-[#060d18] border border-[#223250] p-2.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateElement(activeMapFrame.id, (cur) =>
                                cur.type === 'map'
                                  ? {
                                      ...cur,
                                      layers: normalizeMapLayers(cur.layers).map((l) =>
                                        l.id === layer.id ? { ...l, visible: !l.visible } : l
                                      ),
                                    }
                                  : cur
                              )
                            }
                            className="flex items-center gap-2 font-bold text-left min-w-0 cursor-pointer"
                          >
                            {layer.visible ? (
                              <Eye className="w-4 h-4 text-[#22c55e] shrink-0" />
                            ) : (
                              <EyeOff className="w-4 h-4 text-[#64748B] shrink-0" />
                            )}
                            <span
                              className={`w-3 h-3 rounded-sm shrink-0 border ${
                                layer.id === 'half_plots_other' ? 'border-dashed' : ''
                              }`}
                              style={{
                                backgroundColor:
                                  layer.fillColor && layer.fillColor !== 'transparent'
                                    ? layer.fillColor
                                    : layer.strokeColor || '#22c55e',
                                borderColor: layer.strokeColor || '#e8eef7',
                              }}
                            />
                            <span className="truncate">{layer.label}</span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() =>
                                onUpdateElement(activeMapFrame.id, (cur) => {
                                  if (cur.type !== 'map') return cur;
                                  const norm = normalizeMapLayers(cur.layers);
                                  const sorted = [...norm].sort((a, b) => a.order - b.order);
                                  if (idx <= 0) return cur;
                                  const prevOrd = sorted[idx - 1].order;
                                  const curOrd = sorted[idx].order;
                                  return {
                                    ...cur,
                                    layers: norm.map((l) =>
                                      l.id === layer.id
                                        ? { ...l, order: prevOrd }
                                        : l.id === sorted[idx - 1].id
                                        ? { ...l, order: curOrd }
                                        : l
                                    ),
                                  };
                                })
                              }
                              className="p-1 rounded hover:bg-[#162238] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === arr.length - 1}
                              onClick={() =>
                                onUpdateElement(activeMapFrame.id, (cur) => {
                                  if (cur.type !== 'map') return cur;
                                  const norm = normalizeMapLayers(cur.layers);
                                  const sorted = [...norm].sort((a, b) => a.order - b.order);
                                  if (idx >= sorted.length - 1) return cur;
                                  const nextOrd = sorted[idx + 1].order;
                                  const curOrd = sorted[idx].order;
                                  return {
                                    ...cur,
                                    layers: norm.map((l) =>
                                      l.id === layer.id
                                        ? { ...l, order: nextOrd }
                                        : l.id === sorted[idx + 1].id
                                        ? { ...l, order: curOrd }
                                        : l
                                    ),
                                  };
                                })
                              }
                              className="p-1 rounded hover:bg-[#162238] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {layer.visible && (
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={layer.strokeColor || '#0F172A'}
                              onChange={(e) =>
                                onUpdateElement(activeMapFrame.id, (cur) =>
                                  cur.type === 'map'
                                    ? {
                                        ...cur,
                                        layers: normalizeMapLayers(cur.layers).map((l) =>
                                          l.id === layer.id
                                            ? { ...l, strokeColor: e.target.value }
                                            : l
                                        ),
                                      }
                                    : cur
                                )
                              }
                              className="w-7 h-6 rounded bg-transparent cursor-pointer"
                              title="Midabka Xariiqda"
                            />
                            <input
                              type="range"
                              min={0.1}
                              max={1}
                              step={0.05}
                              value={layer.opacity}
                              onChange={(e) =>
                                onUpdateElement(activeMapFrame.id, (cur) =>
                                  cur.type === 'map'
                                    ? {
                                        ...cur,
                                        layers: normalizeMapLayers(cur.layers).map((l) =>
                                          l.id === layer.id
                                            ? { ...l, opacity: Number(e.target.value) }
                                            : l
                                        ),
                                      }
                                    : cur
                                )
                              }
                              className="flex-1 accent-[#22c55e]"
                            />
                            <span className="font-mono-numbers text-[10px] w-8 text-right">
                              {Math.round(layer.opacity * 100)}%
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                </div>

                <div className="pt-1 border-t border-[#223250]">
                  <BoundaryClippingControlsPanel
                    mapFrame={activeMapFrame}
                    onUpdateElement={onUpdateElement}
                  />
                </div>
              </>
            )}
          </>
        )}

        {tab === 'labels' && (
          <>
            {noMapNotice}
            {activeMapFrame && (
              <div className="space-y-3">
                <label className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] p-2.5 cursor-pointer">
                  <span className="font-bold">Muuji Block IDs</span>
                  <input
                    type="checkbox"
                    checked={activeMapFrame.labels.showBlockIds}
                    onChange={(e) =>
                      onUpdateElement(activeMapFrame.id, (cur) =>
                        cur.type === 'map'
                          ? { ...cur, labels: { ...cur.labels, showBlockIds: e.target.checked } }
                          : cur
                      )
                    }
                    className="w-4 h-4 accent-[#22c55e]"
                  />
                </label>

                <label className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] p-2.5 cursor-pointer">
                  <span className="font-bold">Muuji Plot IDs</span>
                  <input
                    type="checkbox"
                    checked={activeMapFrame.labels.showPlotIds}
                    onChange={(e) =>
                      onUpdateElement(activeMapFrame.id, (cur) =>
                        cur.type === 'map'
                          ? { ...cur, labels: { ...cur.labels, showPlotIds: e.target.checked } }
                          : cur
                      )
                    }
                    className="w-4 h-4 accent-[#22c55e]"
                  />
                </label>

                <label className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] p-2.5 cursor-pointer">
                  <span className="font-bold">Sumadaha Aagagga Kale</span>
                  <input
                    type="checkbox"
                    checked={activeMapFrame.labels.showOtherLabels}
                    onChange={(e) =>
                      onUpdateElement(activeMapFrame.id, (cur) =>
                        cur.type === 'map'
                          ? { ...cur, labels: { ...cur.labels, showOtherLabels: e.target.checked } }
                          : cur
                      )
                    }
                    className="w-4 h-4 accent-[#22c55e]"
                  />
                </label>

                <div className="space-y-1">
                  <label className="font-bold text-[#a9b8d0]">Farta (Font Family)</label>
                  <select
                    value={activeMapFrame.labels.fontFamily}
                    onChange={(e) =>
                      onUpdateElement(activeMapFrame.id, (cur) =>
                        cur.type === 'map'
                          ? {
                              ...cur,
                              labels: {
                                ...cur.labels,
                                fontFamily: e.target.value as MapFrameElement['labels']['fontFamily'],
                              },
                            }
                          : cur
                      )
                    }
                    className="w-full min-h-[38px] rounded-xl bg-[#060d18] border border-[#223250] px-2.5 text-xs"
                  >
                    <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                    <option value="JetBrains Mono">JetBrains Mono</option>
                    <option value="Georgia">Georgia</option>
                    <option value="Arial">Arial</option>
                    <option value="Times New Roman">Times New Roman</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-[#a9b8d0]">Cabbirka Block</label>
                    <input
                      type="number"
                      min={4}
                      max={22}
                      value={activeMapFrame.labels.blockFontSizePx}
                      onChange={(e) =>
                        onUpdateElement(activeMapFrame.id, (cur) =>
                          cur.type === 'map'
                            ? {
                                ...cur,
                                labels: { ...cur.labels, blockFontSizePx: Number(e.target.value) || 8 },
                              }
                            : cur
                        )
                      }
                      className="w-full min-h-[36px] rounded-xl bg-[#060d18] border border-[#223250] px-2 font-mono-numbers"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[#a9b8d0]">Cabbirka Plot</label>
                    <input
                      type="number"
                      min={3}
                      max={16}
                      value={activeMapFrame.labels.plotFontSizePx}
                      onChange={(e) =>
                        onUpdateElement(activeMapFrame.id, (cur) =>
                          cur.type === 'map'
                            ? {
                                ...cur,
                                labels: { ...cur.labels, plotFontSizePx: Number(e.target.value) || 5.5 },
                              }
                            : cur
                        )
                      }
                      className="w-full min-h-[36px] rounded-xl bg-[#060d18] border border-[#223250] px-2 font-mono-numbers"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] px-2.5 py-1.5">
                    <span className="text-[11px]">Midabka</span>
                    <input
                      type="color"
                      value={activeMapFrame.labels.textColor}
                      onChange={(e) =>
                        onUpdateElement(activeMapFrame.id, (cur) =>
                          cur.type === 'map'
                            ? { ...cur, labels: { ...cur.labels, textColor: e.target.value } }
                            : cur
                        )
                      }
                      className="w-7 h-6 bg-transparent cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] px-2.5 py-1.5">
                    <span className="text-[11px]">Halo</span>
                    <input
                      type="color"
                      value={activeMapFrame.labels.haloColor}
                      onChange={(e) =>
                        onUpdateElement(activeMapFrame.id, (cur) =>
                          cur.type === 'map'
                            ? { ...cur, labels: { ...cur.labels, haloColor: e.target.value } }
                            : cur
                        )
                      }
                      className="w-7 h-6 bg-transparent cursor-pointer"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#a9b8d0]">Meesha (Placement)</label>
                  <div className="grid grid-cols-3 gap-1">
                    {(['centroid', 'top', 'bottom'] as const).map((pl) => (
                      <button
                        key={pl}
                        type="button"
                        onClick={() =>
                          onUpdateElement(activeMapFrame.id, (cur) =>
                            cur.type === 'map'
                              ? { ...cur, labels: { ...cur.labels, placement: pl } }
                              : cur
                          )
                        }
                        className={`min-h-[34px] rounded-lg font-bold capitalize cursor-pointer ${
                          activeMapFrame.labels.placement === pl
                            ? 'bg-[#22c55e] text-[#060d18]'
                            : 'bg-[#060d18] border border-[#223250] text-[#a9b8d0]'
                        }`}
                      >
                        {pl === 'centroid' ? 'Dhexda' : pl === 'top' ? 'Sare' : 'Hoos'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'legend' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={onInsertLegend}
              className="w-full min-h-[42px] rounded-xl bg-[#22c55e] text-[#060d18] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Ku dar Legend Bogga</span>
            </button>

            {selectedLegend && (
              <div className="space-y-3 pt-2 border-t border-[#223250]">
                <div>
                  <label className="text-[11px] text-[#a9b8d0]">Cinwaanka Legend</label>
                  <input
                    type="text"
                    value={selectedLegend.title}
                    onChange={(e) =>
                      onUpdateElement(selectedLegend.id, (cur) =>
                        cur.type === 'legend' ? { ...cur, title: e.target.value } : cur
                      )
                    }
                    className="w-full min-h-[36px] rounded-xl bg-[#060d18] border border-[#223250] px-2.5 text-xs"
                  />
                </div>

                <label className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] p-2.5 cursor-pointer">
                  <span>La jaanqaad Khariidadda (Auto-sync)</span>
                  <input
                    type="checkbox"
                    checked={selectedLegend.autoSyncWithMap}
                    onChange={(e) =>
                      onUpdateElement(selectedLegend.id, (cur) =>
                        cur.type === 'legend'
                          ? {
                              ...cur,
                              autoSyncWithMap: e.target.checked,
                              entries: e.target.checked
                                ? syncLegendEntriesWithMap(activeMapFrame, cur.entries)
                                : cur.entries,
                            }
                          : cur
                      )
                    }
                    className="w-4 h-4 accent-[#22c55e]"
                  />
                </label>

                <label className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] p-2.5 cursor-pointer">
                  <span>Muuji Tirada (Feature Counts)</span>
                  <input
                    type="checkbox"
                    checked={selectedLegend.showCounts}
                    onChange={(e) =>
                      onUpdateElement(selectedLegend.id, (cur) =>
                        cur.type === 'legend' ? { ...cur, showCounts: e.target.checked } : cur
                      )
                    }
                    className="w-4 h-4 accent-[#22c55e]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-1.5">
                  {([1, 2] as const).map((cols) => (
                    <button
                      key={cols}
                      type="button"
                      onClick={() =>
                        onUpdateElement(selectedLegend.id, (cur) =>
                          cur.type === 'legend' ? { ...cur, columns: cols } : cur
                        )
                      }
                      className={`min-h-[34px] rounded-lg font-bold cursor-pointer ${
                        selectedLegend.columns === cols
                          ? 'bg-[#22c55e] text-[#060d18]'
                          : 'bg-[#060d18] border border-[#223250] text-[#a9b8d0]'
                      }`}
                    >
                      {cols} Tiir ({cols} Col)
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <div className="font-bold text-[#a9b8d0]">Shayada Legend-ka</div>
                  {(selectedLegend.autoSyncWithMap && activeMapFrame
                    ? syncLegendEntriesWithMap(activeMapFrame, selectedLegend.entries)
                    : selectedLegend.entries
                  ).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center gap-2 rounded-xl bg-[#060d18] border border-[#223250] p-2"
                    >
                      <input
                        type="checkbox"
                        checked={entry.visible}
                        onChange={(e) =>
                          onUpdateElement(selectedLegend.id, (cur) => {
                            if (cur.type !== 'legend') return cur;
                            const base =
                              cur.autoSyncWithMap && activeMapFrame
                                ? syncLegendEntriesWithMap(activeMapFrame, cur.entries)
                                : cur.entries;
                            return {
                              ...cur,
                              entries: base.map((it) =>
                                it.id === entry.id ? { ...it, visible: e.target.checked } : it
                              ),
                            };
                          })
                        }
                        className="w-4 h-4 accent-[#22c55e]"
                      />
                      <span
                        className={`w-3.5 h-3.5 rounded shrink-0 border ${
                          entry.symbolType === 'hatch' || entry.layerKey === 'half_plots_other'
                            ? 'border-dashed'
                            : ''
                        }`}
                        style={{
                          backgroundColor: entry.color,
                          borderColor: entry.strokeColor,
                        }}
                      />
                      <input
                        type="text"
                        value={entry.label}
                        onChange={(e) =>
                          onUpdateElement(selectedLegend.id, (cur) => {
                            if (cur.type !== 'legend') return cur;
                            const base =
                              cur.autoSyncWithMap && activeMapFrame
                                ? syncLegendEntriesWithMap(activeMapFrame, cur.entries)
                                : cur.entries;
                            return {
                              ...cur,
                              entries: base.map((it) =>
                                it.id === entry.id ? { ...it, label: e.target.value } : it
                              ),
                            };
                          })
                        }
                        className="flex-1 min-w-0 bg-transparent text-xs outline-none border-b border-transparent focus:border-[#22c55e]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'north_arrow' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={onInsertNorthArrow}
              className="w-full min-h-[42px] rounded-xl bg-[#22c55e] text-[#060d18] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Ku dar Calaamadda Waqooyiga</span>
            </button>

            {selectedNorth && (
              <div className="space-y-3 pt-2 border-t border-[#223250]">
                <label className="font-bold text-[#a9b8d0]">Habka (Style)</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['classic', 'minimal', 'compass', 'modern'] as NorthArrowStyle[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() =>
                        onUpdateElement(selectedNorth.id, (cur) =>
                          cur.type === 'north_arrow' ? { ...cur, style: st } : cur
                        )
                      }
                      className={`min-h-[36px] rounded-xl font-bold capitalize cursor-pointer ${
                        selectedNorth.style === st
                          ? 'bg-[#22c55e] text-[#060d18]'
                          : 'bg-[#060d18] border border-[#223250] text-[#a9b8d0]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="text-[11px] text-[#a9b8d0]">
                    Wareejin (Rotation: {selectedNorth.rotationDeg}°)
                  </label>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={selectedNorth.rotationDeg}
                    onChange={(e) =>
                      onUpdateElement(selectedNorth.id, (cur) =>
                        cur.type === 'north_arrow'
                          ? { ...cur, rotationDeg: Number(e.target.value) }
                          : cur
                      )
                    }
                    className="w-full accent-[#22c55e]"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'scale_bar' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={onInsertScaleBar}
              className="w-full min-h-[42px] rounded-xl bg-[#22c55e] text-[#060d18] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Ku dar Scale Bar</span>
            </button>

            {selectedScale && (
              <div className="space-y-3 pt-2 border-t border-[#223250]">
                <label className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] p-2.5 cursor-pointer">
                  <span>Auto-sync Miisaanka Khariidadda</span>
                  <input
                    type="checkbox"
                    checked={selectedScale.autoSyncScale}
                    onChange={(e) =>
                      onUpdateElement(selectedScale.id, (cur) =>
                        cur.type === 'scale_bar'
                          ? { ...cur, autoSyncScale: e.target.checked }
                          : cur
                      )
                    }
                    className="w-4 h-4 accent-[#22c55e]"
                  />
                </label>

                <div className="grid grid-cols-3 gap-1.5">
                  {(['m', 'km', 'ft'] as ScaleBarUnit[]).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() =>
                        onUpdateElement(selectedScale.id, (cur) =>
                          cur.type === 'scale_bar' ? { ...cur, units: u } : cur
                        )
                      }
                      className={`min-h-[34px] rounded-lg font-bold uppercase cursor-pointer ${
                        selectedScale.units === u
                          ? 'bg-[#22c55e] text-[#060d18]'
                          : 'bg-[#060d18] border border-[#223250] text-[#a9b8d0]'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {(['alternating', 'line_ticks', 'double'] as ScaleBarStyle[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() =>
                        onUpdateElement(selectedScale.id, (cur) =>
                          cur.type === 'scale_bar' ? { ...cur, barStyle: st } : cur
                        )
                      }
                      className={`min-h-[34px] rounded-lg font-bold text-[10px] cursor-pointer ${
                        selectedScale.barStyle === st
                          ? 'bg-[#22c55e] text-[#060d18]'
                          : 'bg-[#060d18] border border-[#223250] text-[#a9b8d0]'
                      }`}
                    >
                      {st === 'alternating' ? 'Madow/Cad' : st === 'double' ? 'Laba-jiif' : 'Xariiq'}
                    </button>
                  ))}
                </div>

                {!selectedScale.autoSyncScale && (
                  <div>
                    <label className="text-[11px] text-[#a9b8d0]">
                      Qayb kasta ({selectedScale.units})
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={selectedScale.manualSegmentLengthUnits}
                      onChange={(e) =>
                        onUpdateElement(selectedScale.id, (cur) =>
                          cur.type === 'scale_bar'
                            ? {
                                ...cur,
                                manualSegmentLengthUnits: Math.max(1, Number(e.target.value) || 25),
                              }
                            : cur
                        )
                      }
                      className="w-full min-h-[36px] rounded-xl bg-[#060d18] border border-[#223250] px-2.5 font-mono-numbers"
                    />
                  </div>
                )}

                <label className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] p-2.5 cursor-pointer">
                  <span>Muuji 1:N Scale Ratio</span>
                  <input
                    type="checkbox"
                    checked={selectedScale.showRatioLabel}
                    onChange={(e) =>
                      onUpdateElement(selectedScale.id, (cur) =>
                        cur.type === 'scale_bar'
                          ? { ...cur, showRatioLabel: e.target.checked }
                          : cur
                      )
                    }
                    className="w-4 h-4 accent-[#22c55e]"
                  />
                </label>
              </div>
            )}
          </div>
        )}

        {tab === 'map_info' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => onInsertStats()}
              className="w-full min-h-[42px] rounded-xl bg-[#22c55e] text-[#060d18] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Ku dar Sanduuqa Xogta GIS (Stats)</span>
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onInsertMetadata('page_title')}
                className="min-h-[36px] rounded-xl bg-[#060d18] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
              >
                + Cinwaan
              </button>
              <button
                type="button"
                onClick={() => onInsertMetadata('footer')}
                className="min-h-[36px] rounded-xl bg-[#060d18] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
              >
                + Footer
              </button>
              <button
                type="button"
                onClick={() => onInsertMetadata('date')}
                className="min-h-[36px] rounded-xl bg-[#060d18] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
              >
                + Taariikh
              </button>
              <button
                type="button"
                onClick={() => onInsertMetadata('location')}
                className="min-h-[36px] rounded-xl bg-[#060d18] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
              >
                + Goobta
              </button>
            </div>

            {selectedStats && (
              <div className="space-y-2 pt-2 border-t border-[#223250]">
                <div className="font-bold text-[#a9b8d0]">Dooro Xogta ka Muuqata Sanduuqa:</div>
                {STAT_OPTIONS.map((opt) => {
                  const checked = selectedStats.selectedStatKeys.includes(opt.key);
                  return (
                    <label
                      key={opt.key}
                      className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] p-2 cursor-pointer"
                    >
                      <span>{opt.label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          onUpdateElement(selectedStats.id, (cur) => {
                            if (cur.type !== 'stats') return cur;
                            const nextKeys = e.target.checked
                              ? [...cur.selectedStatKeys, opt.key]
                              : cur.selectedStatKeys.filter((k) => k !== opt.key);
                            return { ...cur, selectedStatKeys: nextKeys };
                          })
                        }
                        className="w-4 h-4 accent-[#22c55e]"
                      />
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'image' && (
          <div className="space-y-3">
            <label className="w-full min-h-[44px] rounded-xl bg-[#22c55e] text-[#060d18] font-extrabold flex items-center justify-center gap-2 cursor-pointer">
              <ImagePlus className="w-4 h-4" />
              <span>Soo Geli Sawir ama Logo</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') {
                      onInsertImage(reader.result, file.name, /logo/i.test(file.name));
                    }
                  };
                  reader.readAsDataURL(file);
                  e.target.value = '';
                }}
              />
            </label>

            {selectedElement?.type === 'image' && (
              <div className="space-y-2 pt-2 border-t border-[#223250]">
                <div className="grid grid-cols-2 gap-1.5">
                  {(['contain', 'cover'] as const).map((fit) => (
                    <button
                      key={fit}
                      type="button"
                      onClick={() =>
                        onUpdateElement(selectedElement.id, (cur) =>
                          cur.type === 'image' ? { ...cur, objectFit: fit } : cur
                        )
                      }
                      className={`min-h-[34px] rounded-lg font-bold capitalize cursor-pointer ${
                        (selectedElement as ImageElement).objectFit === fit
                          ? 'bg-[#22c55e] text-[#060d18]'
                          : 'bg-[#060d18] border border-[#223250] text-[#a9b8d0]'
                      }`}
                    >
                      {fit}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * Right Slide-Out Drawer (Properties, Text, Shape, Table)
 * ============================================================================ */

interface RightDrawerContentProps {
  tab: RightPanelTab;
  doc: PrintLayoutDocument;
  activePageId: string;
  selectedElement: LayoutElement | null;
  onClose: () => void;
  onSelectElement: (id: string) => void;
  onUpdateElement: (elementId: string, updater: (el: LayoutElement) => LayoutElement) => void;
  onDeleteElement: (elementId: string) => void;
  onInsertText: () => void;
  onInsertShape: (kind: ShapeKind) => void;
  onInsertTable: (mode: 'manual' | 'gis_blocks' | 'gis_plots') => void;
  onReorderZIndex: (elementId: string, dir: 'front' | 'back') => void;
}

export const PrintLayoutRightDrawerContent: React.FC<RightDrawerContentProps> = ({
  tab,
  doc,
  activePageId,
  selectedElement,
  onClose,
  onSelectElement,
  onUpdateElement,
  onDeleteElement,
  onInsertText,
  onInsertShape,
  onInsertTable,
  onReorderZIndex,
}) => {
  const unit = doc.pageConfig.unit;
  const pageElements = doc.elements
    .filter((el) => el.pageId === activePageId)
    .sort((a, b) => b.zIndex - a.zIndex);

  return (
    <div className="flex flex-col h-full text-[#e8eef7]">
      <div className="px-3.5 py-3 border-b border-[#223250] flex items-center justify-between">
        <span className="text-xs font-extrabold uppercase tracking-wider text-[#22c55e]">
          {tab === 'text'
            ? 'Qoraal (Text)'
            : tab === 'shape'
            ? 'Qaababka (Shapes)'
            : tab === 'table'
            ? 'Jadwalka (Tables)'
            : 'Sifooyinka (Properties)'}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#a9b8d0] hover:text-white hover:bg-[#162238] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {tab === 'text' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={onInsertText}
              className="w-full min-h-[42px] rounded-xl bg-[#22c55e] text-[#060d18] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Ku dar Qoraal Cusub</span>
            </button>

            {(selectedElement?.type === 'text' || selectedElement?.type === 'metadata') && (
              <div className="space-y-2.5 pt-2 border-t border-[#223250]">
                <textarea
                  rows={3}
                  value={(selectedElement as TextElement | MetadataElement).text}
                  onChange={(e) =>
                    onUpdateElement(selectedElement.id, (cur) =>
                      cur.type === 'text' || cur.type === 'metadata'
                        ? { ...cur, text: e.target.value, ...(cur.type === 'metadata' ? { autoValue: false } : {}) }
                        : cur
                    )
                  }
                  className="w-full rounded-xl bg-[#060d18] border border-[#223250] p-2.5 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-[#a9b8d0]">Cabbir (pt)</label>
                    <input
                      type="number"
                      min={6}
                      max={48}
                      value={(selectedElement as TextElement | MetadataElement).fontSizePt}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.id, (cur) =>
                          cur.type === 'text' || cur.type === 'metadata'
                            ? { ...cur, fontSizePt: Number(e.target.value) || 10 }
                            : cur
                        )
                      }
                      className="w-full min-h-[36px] rounded-xl bg-[#060d18] border border-[#223250] px-2 font-mono-numbers"
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] px-2.5 mt-4">
                    <span>Midab</span>
                    <input
                      type="color"
                      value={(selectedElement as TextElement | MetadataElement).textColor}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.id, (cur) =>
                          cur.type === 'text' || cur.type === 'metadata'
                            ? { ...cur, textColor: e.target.value }
                            : cur
                        )
                      }
                      className="w-7 h-6 bg-transparent cursor-pointer"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(['left', 'center', 'right'] as const).map((al) => (
                    <button
                      key={al}
                      type="button"
                      onClick={() =>
                        onUpdateElement(selectedElement.id, (cur) =>
                          cur.type === 'text' || cur.type === 'metadata'
                            ? { ...cur, textAlign: al }
                            : cur
                        )
                      }
                      className={`min-h-[32px] rounded-lg font-bold capitalize cursor-pointer ${
                        (selectedElement as TextElement | MetadataElement).textAlign === al
                          ? 'bg-[#22c55e] text-[#060d18]'
                          : 'bg-[#060d18] border border-[#223250] text-[#a9b8d0]'
                      }`}
                    >
                      {al}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'shape' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onInsertShape('rectangle')}
                className="min-h-[40px] rounded-xl bg-[#22c55e] text-[#060d18] font-extrabold cursor-pointer"
              >
                + Afar-gees
              </button>
              <button
                type="button"
                onClick={() => onInsertShape('circle')}
                className="min-h-[40px] rounded-xl bg-[#111b2e] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
              >
                + Goobo
              </button>
              <button
                type="button"
                onClick={() => onInsertShape('line')}
                className="min-h-[40px] rounded-xl bg-[#111b2e] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
              >
                + Xariiq
              </button>
            </div>

            {selectedElement?.type === 'shape' && (
              <div className="space-y-2.5 pt-2 border-t border-[#223250]">
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] p-2">
                    <span>Buuxi (Fill)</span>
                    <input
                      type="color"
                      value={
                        (selectedElement as ShapeElement).fillColor.startsWith('#')
                          ? (selectedElement as ShapeElement).fillColor
                          : '#22c55e'
                      }
                      onChange={(e) =>
                        onUpdateElement(selectedElement.id, (cur) =>
                          cur.type === 'shape' ? { ...cur, fillColor: e.target.value } : cur
                        )
                      }
                      className="w-7 h-6 bg-transparent cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-[#060d18] border border-[#223250] p-2">
                    <span>Xariiqda</span>
                    <input
                      type="color"
                      value={(selectedElement as ShapeElement).strokeColor}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.id, (cur) =>
                          cur.type === 'shape' ? { ...cur, strokeColor: e.target.value } : cur
                        )
                      }
                      className="w-7 h-6 bg-transparent cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'table' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => onInsertTable('gis_blocks')}
              className="w-full min-h-[40px] rounded-xl bg-[#22c55e] text-[#060d18] font-extrabold cursor-pointer"
            >
              + Jadwalka Blocks GIS
            </button>
            <button
              type="button"
              onClick={() => onInsertTable('manual')}
              className="w-full min-h-[38px] rounded-xl bg-[#111b2e] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
            >
              + Jadwal Madhan (Manual)
            </button>

            {selectedElement?.type === 'table' && (
              <div className="space-y-2 pt-2 border-t border-[#223250]">
                <div>
                  <label className="text-[11px] text-[#a9b8d0]">Cinwaanka Jadwalka</label>
                  <input
                    type="text"
                    value={(selectedElement as TableElement).title || ''}
                    onChange={(e) =>
                      onUpdateElement(selectedElement.id, (cur) =>
                        cur.type === 'table' ? { ...cur, title: e.target.value } : cur
                      )
                    }
                    className="w-full min-h-[34px] rounded-xl bg-[#060d18] border border-[#223250] px-2.5"
                  />
                </div>
                <div className="text-[11px] text-[#a9b8d0]">Safafka (Rows · kala saar `,`):</div>
                {(selectedElement as TableElement).rows.slice(0, 6).map((row, rIdx) => (
                  <input
                    key={rIdx}
                    type="text"
                    value={row.join(', ')}
                    onChange={(e) => {
                      const cells = e.target.value.split(',').map((s) => s.trim());
                      onUpdateElement(selectedElement.id, (cur) => {
                        if (cur.type !== 'table') return cur;
                        const nextRows = cur.rows.map((r, idx) => (idx === rIdx ? cells : r));
                        return { ...cur, rows: nextRows };
                      });
                    }}
                    className="w-full min-h-[32px] rounded-lg bg-[#060d18] border border-[#223250] px-2 font-mono-numbers text-[11px]"
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'properties' && (
          <div className="space-y-3">
            {selectedElement ? (
              <>
                <div className="flex items-center justify-between gap-2 rounded-xl bg-[#060d18] border border-[#223250] p-2.5">
                  <input
                    type="text"
                    value={selectedElement.name}
                    onChange={(e) =>
                      onUpdateElement(selectedElement.id, (cur) => ({
                        ...cur,
                        name: e.target.value,
                      }))
                    }
                    className="flex-1 min-w-0 bg-transparent font-bold outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateElement(selectedElement.id, (cur) => ({
                        ...cur,
                        locked: !cur.locked,
                      }))
                    }
                    className="p-1.5 rounded-lg bg-[#111b2e] hover:text-[#22c55e] cursor-pointer"
                    title={selectedElement.locked ? 'Fur' : 'Quful'}
                  >
                    {selectedElement.locked ? (
                      <Lock className="w-3.5 h-3.5 text-amber-400" />
                    ) : (
                      <Unlock className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-[#a9b8d0]">X ({unit})</label>
                    <input
                      type="number"
                      step={0.5}
                      value={mmToUnit(selectedElement.xMm, unit)}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.id, (cur) => ({
                          ...cur,
                          xMm: unitToMm(Number(e.target.value) || 0, unit),
                        }))
                      }
                      className="w-full min-h-[34px] rounded-xl bg-[#060d18] border border-[#223250] px-2 font-mono-numbers"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[#a9b8d0]">Y ({unit})</label>
                    <input
                      type="number"
                      step={0.5}
                      value={mmToUnit(selectedElement.yMm, unit)}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.id, (cur) => ({
                          ...cur,
                          yMm: unitToMm(Number(e.target.value) || 0, unit),
                        }))
                      }
                      className="w-full min-h-[34px] rounded-xl bg-[#060d18] border border-[#223250] px-2 font-mono-numbers"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[#a9b8d0]">Ballac W ({unit})</label>
                    <input
                      type="number"
                      step={0.5}
                      value={mmToUnit(selectedElement.widthMm, unit)}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.id, (cur) => ({
                          ...cur,
                          widthMm: Math.max(8, unitToMm(Number(e.target.value) || 10, unit)),
                        }))
                      }
                      className="w-full min-h-[34px] rounded-xl bg-[#060d18] border border-[#223250] px-2 font-mono-numbers"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[#a9b8d0]">Dherer H ({unit})</label>
                    <input
                      type="number"
                      step={0.5}
                      value={mmToUnit(selectedElement.heightMm, unit)}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.id, (cur) => ({
                          ...cur,
                          heightMm: Math.max(6, unitToMm(Number(e.target.value) || 10, unit)),
                        }))
                      }
                      className="w-full min-h-[34px] rounded-xl bg-[#060d18] border border-[#223250] px-2 font-mono-numbers"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-[#a9b8d0]">
                    Muuqaal (Opacity: {Math.round((selectedElement.opacity ?? 1) * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={selectedElement.opacity ?? 1}
                    onChange={(e) =>
                      onUpdateElement(selectedElement.id, (cur) => ({
                        ...cur,
                        opacity: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#22c55e]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onReorderZIndex(selectedElement.id, 'front')}
                    className="min-h-[34px] rounded-xl bg-[#060d18] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
                  >
                    Hore u soo qaad
                  </button>
                  <button
                    type="button"
                    onClick={() => onReorderZIndex(selectedElement.id, 'back')}
                    className="min-h-[34px] rounded-xl bg-[#060d18] border border-[#223250] hover:border-[#22c55e] font-bold cursor-pointer"
                  >
                    Gadaal u celi
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onDeleteElement(selectedElement.id)}
                  className="w-full min-h-[38px] rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Ka tirtir Bogga</span>
                </button>

                {selectedElement.type === 'map' && (
                  <div className="pt-1 border-t border-[#223250]">
                    <BoundaryClippingControlsPanel
                      mapFrame={selectedElement as MapFrameElement}
                      onUpdateElement={onUpdateElement}
                    />
                  </div>
                )}
              </>
            ) : (
              <p className="text-[#a9b8d0] rounded-xl bg-[#060d18] border border-[#223250] p-3">
                Taabo shay ka mid ah bogga si aad sifooyinkiisa u beddesho, ama hoos ka xulo:
              </p>
            )}

            {pageElements.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-[#223250]">
                <div className="font-bold text-[#a9b8d0]">Shayada Bogga ({pageElements.length})</div>
                {pageElements.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectElement(item.id)}
                    className={`w-full min-h-[36px] px-2.5 rounded-xl flex items-center justify-between text-left cursor-pointer ${
                      item.id === selectedElement?.id
                        ? 'bg-[#22c55e]/20 border border-[#22c55e]/60 text-[#22c55e]'
                        : 'bg-[#060d18] border border-[#223250] text-[#e8eef7]'
                    }`}
                  >
                    <span className="truncate font-semibold">{item.name}</span>
                    <span className="text-[10px] uppercase text-[#a9b8d0]">{item.type}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * Page Setup Modal + Saved Layouts Manager Modal + Export Sheet Modal
 * ============================================================================ */

interface MoreAndPageSetupModalProps {
  isOpen: boolean;
  doc: PrintLayoutDocument;
  projectLayouts: PrintLayoutDocument[];
  onClose: () => void;
  onUpdatePageConfig: (cfg: PrintPageConfig) => void;
  onRenameCurrentLayout: (name: string) => void;
  onCreateNewBlankLayout: () => void;
  onSaveAsNewLayout: (newName: string) => void;
  onSwitchLayout: (layoutId: string) => void;
  onDuplicateLayout: (layoutId: string) => void;
  onDeleteLayout: (layoutId: string) => void;
}

export const PrintLayoutMoreModal: React.FC<MoreAndPageSetupModalProps> = ({
  isOpen,
  doc,
  projectLayouts,
  onClose,
  onUpdatePageConfig,
  onRenameCurrentLayout,
  onCreateNewBlankLayout,
  onSaveAsNewLayout,
  onSwitchLayout,
  onDuplicateLayout,
  onDeleteLayout,
}) => {
  const [activeTab, setActiveTab] = useState<'page' | 'layouts'>('page');
  const [saveAsName, setSaveAsName] = useState(`${doc.name} (Nuqul)`);
  const [renameVal, setRenameVal] = useState(doc.name);

  if (!isOpen) return null;
  const dims = getPageDimensionsMm(doc.pageConfig);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[88dvh] bg-[#0a1220] border border-[#223250] rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden text-[#e8eef7]"
      >
        <div className="px-4 py-3.5 border-b border-[#223250] flex items-center justify-between gap-2">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('page')}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                activeTab === 'page'
                  ? 'bg-[#22c55e] text-[#060d18]'
                  : 'bg-[#111b2e] text-[#a9b8d0]'
              }`}
            >
              Dejinta Bogga (Page)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('layouts')}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                activeTab === 'layouts'
                  ? 'bg-[#22c55e] text-[#060d18]'
                  : 'bg-[#111b2e] text-[#a9b8d0]'
              }`}
            >
              Layouts ({projectLayouts.length})
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#a9b8d0] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {activeTab === 'page' ? (
            <>
              <div>
                <label className="font-bold text-[#a9b8d0] block mb-1.5">
                  Cabbirka Warqadda ({Math.round(dims.widthMm)} × {Math.round(dims.heightMm)} mm)
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {(['A4', 'A3', 'A2', 'A1', 'custom'] as PageSizePreset[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() =>
                        onUpdatePageConfig({ ...doc.pageConfig, sizePreset: sz })
                      }
                      className={`min-h-[38px] rounded-xl font-extrabold uppercase cursor-pointer ${
                        doc.pageConfig.sizePreset === sz
                          ? 'bg-[#22c55e] text-[#060d18]'
                          : 'bg-[#111b2e] border border-[#223250] text-[#e8eef7]'
                      }`}
                    >
                      {sz === 'custom' ? 'Custom' : sz}
                    </button>
                  ))}
                </div>
              </div>

              {doc.pageConfig.sizePreset === 'custom' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-[#a9b8d0]">
                      Ballac ({doc.pageConfig.unit})
                    </label>
                    <input
                      type="number"
                      value={mmToUnit(doc.pageConfig.customWidthMm, doc.pageConfig.unit)}
                      onChange={(e) =>
                        onUpdatePageConfig({
                          ...doc.pageConfig,
                          customWidthMm: Math.max(
                            40,
                            unitToMm(Number(e.target.value) || 210, doc.pageConfig.unit)
                          ),
                        })
                      }
                      className="w-full min-h-[38px] rounded-xl bg-[#060d18] border border-[#223250] px-2.5 font-mono-numbers"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[#a9b8d0]">
                      Dherer ({doc.pageConfig.unit})
                    </label>
                    <input
                      type="number"
                      value={mmToUnit(doc.pageConfig.customHeightMm, doc.pageConfig.unit)}
                      onChange={(e) =>
                        onUpdatePageConfig({
                          ...doc.pageConfig,
                          customHeightMm: Math.max(
                            40,
                            unitToMm(Number(e.target.value) || 297, doc.pageConfig.unit)
                          ),
                        })
                      }
                      className="w-full min-h-[38px] rounded-xl bg-[#060d18] border border-[#223250] px-2.5 font-mono-numbers"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="font-bold text-[#a9b8d0] block mb-1.5">Jiho (Orientation)</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['portrait', 'landscape'] as PageOrientation[]).map((or) => (
                    <button
                      key={or}
                      type="button"
                      onClick={() =>
                        onUpdatePageConfig({ ...doc.pageConfig, orientation: or })
                      }
                      className={`min-h-[38px] rounded-xl font-bold capitalize cursor-pointer ${
                        doc.pageConfig.orientation === or
                          ? 'bg-[#22c55e] text-[#060d18]'
                          : 'bg-[#111b2e] border border-[#223250] text-[#a9b8d0]'
                      }`}
                    >
                      {or === 'portrait' ? 'Taagan (Portrait)' : 'Jiif (Landscape)'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="font-bold text-[#a9b8d0] block mb-1.5">Halbeegga (Units)</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['mm', 'cm', 'in'] as PageUnit[]).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => onUpdatePageConfig({ ...doc.pageConfig, unit: u })}
                      className={`min-h-[36px] rounded-xl font-bold uppercase cursor-pointer ${
                        doc.pageConfig.unit === u
                          ? 'bg-[#22c55e] text-[#060d18]'
                          : 'bg-[#111b2e] border border-[#223250] text-[#a9b8d0]'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-1 border-t border-[#223250]">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="font-bold">Muuji Shabaqa Bogga (Editor Grid)</span>
                  <input
                    type="checkbox"
                    checked={doc.pageConfig.showGrid}
                    onChange={(e) =>
                      onUpdatePageConfig({ ...doc.pageConfig, showGrid: e.target.checked })
                    }
                    className="w-4 h-4 accent-[#22c55e]"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="font-bold">Hagaha Toosinta (Alignment Guides)</span>
                  <input
                    type="checkbox"
                    checked={doc.pageConfig.showAlignmentGuides}
                    onChange={(e) =>
                      onUpdatePageConfig({
                        ...doc.pageConfig,
                        showAlignmentGuides: e.target.checked,
                      })
                    }
                    className="w-4 h-4 accent-[#22c55e]"
                  />
                </label>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={renameVal}
                  onChange={(e) => setRenameVal(e.target.value)}
                  className="flex-1 min-h-[38px] rounded-xl bg-[#060d18] border border-[#223250] px-3"
                />
                <button
                  type="button"
                  onClick={() => onRenameCurrentLayout(renameVal)}
                  className="px-3 rounded-xl bg-[#22c55e] text-[#060d18] font-extrabold cursor-pointer"
                >
                  Magacow
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={saveAsName}
                  onChange={(e) => setSaveAsName(e.target.value)}
                  placeholder="Magac layout cusub..."
                  className="flex-1 min-h-[38px] rounded-xl bg-[#060d18] border border-[#223250] px-3"
                />
                <button
                  type="button"
                  onClick={() => onSaveAsNewLayout(saveAsName)}
                  className="px-3 rounded-xl bg-[#111b2e] border border-[#22c55e]/60 text-[#22c55e] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save As</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  onCreateNewBlankLayout();
                  onClose();
                }}
                className="w-full min-h-[40px] rounded-xl bg-[#111b2e] border border-[#223250] hover:border-[#22c55e] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4 text-[#22c55e]" />
                <span>Layout Madhan Cusub (New Blank)</span>
              </button>

              <div className="space-y-1.5 pt-2 border-t border-[#223250]">
                <div className="font-bold text-[#a9b8d0]">
                  Layouts-ka Mashruucan ({projectLayouts.length})
                </div>
                {projectLayouts.map((ly) => (
                  <div
                    key={ly.id}
                    className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${
                      ly.id === doc.id
                        ? 'bg-[#22c55e]/12 border-[#22c55e]/50'
                        : 'bg-[#060d18] border-[#223250]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSwitchLayout(ly.id);
                        onClose();
                      }}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="font-bold truncate flex items-center gap-1.5">
                        <FolderOpen className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
                        <span>{ly.name}</span>
                        {ly.id === doc.id && <Check className="w-3.5 h-3.5 text-[#22c55e]" />}
                      </div>
                      <div className="text-[10px] text-[#a9b8d0]">
                        {ly.pageConfig.sizePreset} {ly.pageConfig.orientation} · {ly.pages.length} bog ·{' '}
                        {ly.elements.length} shay
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onDuplicateLayout(ly.id)}
                        className="p-1.5 rounded-lg hover:bg-[#162238] text-[#a9b8d0] cursor-pointer"
                        title="Nuqul ka samee"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteLayout(ly.id)}
                        className="p-1.5 rounded-lg hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                        title="Tirtir Layout"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface ExportSheetModalProps {
  isOpen: boolean;
  isExporting: boolean;
  doc: PrintLayoutDocument;
  onClose: () => void;
  onExportFormat: (format: PrintExportFormat) => void;
}

export const PrintLayoutExportModal: React.FC<ExportSheetModalProps> = ({
  isOpen,
  isExporting,
  doc,
  onClose,
  onExportFormat,
}) => {
  if (!isOpen) return null;
  const dims = getPageDimensionsMm(doc.pageConfig);

  const formats: {
    id: PrintExportFormat;
    title: string;
    desc: string;
    badge: string;
  }[] = [
    {
      id: 'pdf',
      title: 'PDF Document (.pdf)',
      desc: `Dhammaan ${doc.pages.length} bog oo daabacaad toos ah (${Math.round(dims.widthMm)}×${Math.round(dims.heightMm)} mm)`,
      badge: 'DAABACAAD',
    },
    {
      id: 'png',
      title: 'PNG Sawir Tayaysan (.png)',
      desc: 'Sawir nadiif ah oo high-resolution ah',
      badge: 'RASTER',
    },
    {
      id: 'jpg',
      title: 'JPG Sawir Fudud (.jpg)',
      desc: 'Fayl sahlan oo wadaagista taleefanka ku habboon',
      badge: 'RASTER',
    },
    {
      id: 'svg',
      title: 'SVG Vector (.svg)',
      desc: 'Vector cad oo aan tayadu lumin marka la weyneeyo',
      badge: 'VECTOR',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#0a1220] border border-[#223250] rounded-t-3xl sm:rounded-3xl p-4 space-y-3 text-[#e8eef7]"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold">Soo Saar (Export Print Layout)</h3>
            <p className="text-[11px] text-[#a9b8d0]">
              WYSIWYG sax ah · bilaa qalab editor ah · {doc.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#a9b8d0] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          {formats.map((f) => (
            <button
              key={f.id}
              type="button"
              disabled={isExporting}
              onClick={() => onExportFormat(f.id)}
              className="w-full min-h-[54px] rounded-2xl bg-[#111b2e] hover:bg-[#16243d] border border-[#223250] hover:border-[#22c55e]/70 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-50"
            >
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-[#e8eef7]">{f.title}</div>
                <div className="text-[11px] text-[#a9b8d0] truncate">{f.desc}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="px-2 py-0.5 rounded-lg bg-[#22c55e]/15 text-[#22c55e] text-[10px] font-black">
                  {f.badge}
                </span>
                <Download className="w-4 h-4 text-[#22c55e]" />
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
