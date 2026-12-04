import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Crosshair,
  Eye,
  EyeOff,
  FolderOpen,
  FolderPlus,
  Layers,
  Trash2,
  X,
} from 'lucide-react';
import { SavedInheritanceCase } from '../types/inheritance';
import {
  LandSubdivisionState,
  SubdivisionComputationResult,
} from '../types/landSubdivision';
import { createAuditEntry } from '../utils/landSubdivisionEngine';
import { isCaseVisibleOnMap } from '../utils/caseManagementEngine';

export type ProjectManagementTab = 'projects' | 'layers';

export interface ProjectLayerItemSummary {
  id: string;
  label: string;
  categoryLabel: string;
  countLabel: string;
  colorHex: string;
  isVisible: boolean;
  zoomTargetKey?: string;
  visibilityAction:
    | { kind: 'main'; key: 'boundary' | 'blocks' | 'plots' | 'roads' | 'cityRoad' | 'specialAreas' }
    | { kind: 'halfPlots' }
    | { kind: 'extra'; extraId: string }
    | { kind: 'sample' };
  removableKind?: 'extra' | 'wadi' | 'road' | 'specialAreas';
  extraId?: string;
}

export function buildActiveProjectLayerSummaries(params: {
  subdivisionState: LandSubdivisionState;
  subdivisionResult: SubdivisionComputationResult | null;
  layersVisible: {
    plots: boolean;
    blocks: boolean;
    roads: boolean;
    cityRoad: boolean;
    specialAreas: boolean;
    extraLayers: boolean;
    boundary: boolean;
  };
  showHalfPlots: boolean;
  hiddenExtraLayerIds: Record<string, boolean>;
}): ProjectLayerItemSummary[] {
  const {
    subdivisionState,
    subdivisionResult,
    layersVisible,
    showHalfPlots,
    hiddenExtraLayerIds,
  } = params;

  const items: ProjectLayerItemSummary[] = [];

  const hasBoundary =
    (subdivisionState.boundaryItems && subdivisionState.boundaryItems.length > 0) ||
    Boolean(
      subdivisionState.prebuiltSubdivision?.boundaryRingLonLat &&
        subdivisionState.prebuiltSubdivision.boundaryRingLonLat.length >= 3
    ) ||
    Boolean(subdivisionResult?.bring && subdivisionResult.bring.length >= 3);

  if (hasBoundary) {
    items.push({
      id: 'layer_boundary',
      label: 'Xuduudka Beerta',
      categoryLabel: 'Xuduud Rasmiga ah',
      countLabel: subdivisionState.boundaryFileName || '1 Polygon',
      colorHex: '#EF4444',
      isVisible: layersVisible.boundary,
      zoomTargetKey: 'boundary',
      visibilityAction: { kind: 'main', key: 'boundary' },
    });
  }

  const realBlocksCount = subdivisionResult
    ? subdivisionResult.blocks.filter(
        (b) => !(b.preservedProps && b.preservedProps.syntheticBlock === true)
      ).length
    : subdivisionState.prebuiltSubdivision?.blocks.length || 0;

  if (realBlocksCount > 0) {
    items.push({
      id: 'layer_blocks',
      label: 'Blocks',
      categoryLabel: 'Qaybinta Blocks',
      countLabel: `${realBlocksCount} Block`,
      colorHex: '#1D6F42',
      isVisible: layersVisible.blocks,
      zoomTargetKey: 'blocks',
      visibilityAction: { kind: 'main', key: 'blocks' },
    });
  }

  const totalPlotsCount = subdivisionResult
    ? subdivisionResult.plots.length
    : subdivisionState.prebuiltSubdivision?.plots.length || 0;

  if (totalPlotsCount > 0) {
    items.push({
      id: 'layer_plots',
      label: 'Plots',
      categoryLabel: 'Jagooyinka (Plots)',
      countLabel: `${totalPlotsCount} Plot`,
      colorHex: '#22C55E',
      isVisible: layersVisible.plots,
      zoomTargetKey: 'plots',
      visibilityAction: { kind: 'main', key: 'plots' },
    });
  }

  const halfPlotsCount =
    subdivisionResult?.halfPlotSummary?.validHalfPlotsCount ??
    subdivisionResult?.htmlHalves?.length ??
    subdivisionState.nashqadSummary?.halfPlotsCount ??
    0;

  if (halfPlotsCount > 0) {
    items.push({
      id: 'layer_half_plots',
      label: 'Half Plots',
      categoryLabel: 'Qaybaha Go’an',
      countLabel: `${halfPlotsCount} Half Plot`,
      colorHex: '#14B8A6',
      isVisible: showHalfPlots && layersVisible.plots,
      zoomTargetKey: 'plots',
      visibilityAction: { kind: 'halfPlots' },
    });
  }

  if (subdivisionState.sampleCandidates && subdivisionState.sampleCandidates.length > 0) {
    items.push({
      id: 'layer_sample',
      label: 'Block Tusaale',
      categoryLabel: 'Halbeegga Nashqadda',
      countLabel: `${subdivisionState.sampleCandidates.length} Tusaale`,
      colorHex: '#D97706',
      isVisible: layersVisible.blocks,
      zoomTargetKey: 'blocks',
      visibilityAction: { kind: 'sample' },
    });
  }

  const wadiOrInternalRoadsCount =
    (subdivisionState.wadiItems?.length || 0) +
    (subdivisionResult?.roads?.length || 0);

  if (wadiOrInternalRoadsCount > 0) {
    const hasCustomWadis = (subdivisionState.wadiItems?.length || 0) > 0;
    items.push({
      id: 'layer_wadis_roads',
      label: 'Dooxyada & Jidadka Gudaha',
      categoryLabel: 'Doox / Jidad Gudaha',
      countLabel: `${wadiOrInternalRoadsCount} feature`,
      colorHex: '#0EA5E9',
      isVisible: layersVisible.roads,
      zoomTargetKey: 'roads',
      visibilityAction: { kind: 'main', key: 'roads' },
      removableKind: hasCustomWadis ? 'wadi' : undefined,
    });
  }

  const hasCityRoad =
    (subdivisionState.roadItems?.length || 0) > 0 ||
    Boolean(subdivisionState.autoTierSummary?.detectedRoadLineLonLat) ||
    Boolean(subdivisionState.cityRoadAnchorLonLat);

  if (hasCityRoad) {
    const hasUploadedRoads = (subdivisionState.roadItems?.length || 0) > 0;
    items.push({
      id: 'layer_city_road',
      label: 'Waddada Magaalada',
      categoryLabel: 'Jidadka Dibadda',
      countLabel: hasUploadedRoads
        ? `${subdivisionState.roadItems?.length || 0} jid`
        : 'Waddo xidhan',
      colorHex: '#F59E0B',
      isVisible: layersVisible.cityRoad,
      zoomTargetKey: 'cityRoad',
      visibilityAction: { kind: 'main', key: 'cityRoad' },
      removableKind: hasUploadedRoads ? 'road' : undefined,
    });
  }

  const specialCount =
    subdivisionResult?.specialAreas?.length ||
    subdivisionState.specialAreaItems?.length ||
    0;

  if (specialCount > 0) {
    items.push({
      id: 'layer_special_areas',
      label: 'Aagagga Gaarka ah',
      categoryLabel: 'Danguud / Reeban',
      countLabel: `${specialCount} aag`,
      colorHex: '#7C3AED',
      isVisible: layersVisible.specialAreas,
      zoomTargetKey: 'specialAreas',
      visibilityAction: { kind: 'main', key: 'specialAreas' },
      removableKind:
        (subdivisionState.specialAreaItems?.length || 0) > 0 ? 'specialAreas' : undefined,
    });
  }

  (subdivisionState.extraOverlayLayers || []).forEach((ex) => {
    const totalFeats =
      ex.polygonsLonLat.length + ex.linesLonLat.length + ex.pointsLonLat.length;
    items.push({
      id: `layer_extra_${ex.id}`,
      label: ex.name,
      categoryLabel: 'Lakab Dheeraad ah',
      countLabel: `${totalFeats} feature`,
      colorHex: ex.colorHex,
      isVisible: layersVisible.extraLayers && !hiddenExtraLayerIds[ex.id],
      zoomTargetKey: `extra:${ex.id}`,
      visibilityAction: { kind: 'extra', extraId: ex.id },
      removableKind: 'extra',
      extraId: ex.id,
    });
  });

  return items;
}

interface ProjectManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  savedCases: SavedInheritanceCase[];
  activeCaseId?: string;
  activeCase: SavedInheritanceCase | null;
  onSelectProject: (sc: SavedInheritanceCase) => void;
  onCreateProject?: (params: {
    caseName: string;
    description?: string;
  }) => { ok: true; caseRecord: SavedInheritanceCase } | { ok: false; errorSomali: string };
  subdivisionState: LandSubdivisionState;
  subdivisionResult: SubdivisionComputationResult | null;
  layersVisible: {
    plots: boolean;
    blocks: boolean;
    roads: boolean;
    cityRoad: boolean;
    specialAreas: boolean;
    extraLayers: boolean;
    boundary: boolean;
  };
  onToggleMainLayer: (
    key: 'boundary' | 'blocks' | 'plots' | 'roads' | 'cityRoad' | 'specialAreas'
  ) => void;
  showHalfPlots: boolean;
  onToggleHalfPlots: () => void;
  hiddenExtraLayerIds: Record<string, boolean>;
  onToggleExtraLayer: (extraId: string) => void;
  onEnsureExtraLayersMasterVisible: () => void;
  onZoomToLayer: (targetKey: string) => void;
  onUpdateSubdivisionState?: React.Dispatch<React.SetStateAction<LandSubdivisionState>>;
  activeCaseIds?: string[];
  onToggleProjectActive?: (projectId: string) => void;
  onToggleProjectMapVisibility?: (projectId: string, nextVisible?: boolean) => void;
  onNotify: (title: string, message: string) => void;
}

export const ProjectManagementModal: React.FC<ProjectManagementModalProps> = ({
  isOpen,
  onClose,
  savedCases,
  activeCaseId,
  activeCaseIds,
  activeCase,
  onSelectProject,
  onCreateProject,
  subdivisionState,
  subdivisionResult,
  layersVisible,
  onToggleMainLayer,
  showHalfPlots,
  onToggleHalfPlots,
  hiddenExtraLayerIds,
  onToggleExtraLayer,
  onEnsureExtraLayersMasterVisible,
  onZoomToLayer,
  onUpdateSubdivisionState,
  onToggleProjectActive,
  onToggleProjectMapVisibility,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<ProjectManagementTab>('projects');
  const [isCreatingNew, setIsCreatingNew] = useState<boolean>(false);
  const [newProjectName, setNewProjectName] = useState<string>('');
  const [newProjectDesc, setNewProjectDesc] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);

  const layerSummaries = useMemo(
    () =>
      buildActiveProjectLayerSummaries({
        subdivisionState,
        subdivisionResult,
        layersVisible,
        showHalfPlots,
        hiddenExtraLayerIds,
      }),
    [
      subdivisionState,
      subdivisionResult,
      layersVisible,
      showHalfPlots,
      hiddenExtraLayerIds,
    ]
  );

  if (!isOpen) return null;

  const handleSubmitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!onCreateProject) return;
    const trimmedName = newProjectName.trim();
    if (!trimmedName) {
      setFormError('Fadlan qor magaca mashruuca cusub.');
      return;
    }
    const res = onCreateProject({
      caseName: trimmedName,
      description: newProjectDesc.trim(),
    });
    if (res.ok === false) {
      setFormError(res.errorSomali);
      return;
    }
    setNewProjectName('');
    setNewProjectDesc('');
    setIsCreatingNew(false);
  };

  const handleToggleLayerVisibility = (item: ProjectLayerItemSummary) => {
    if (item.visibilityAction.kind === 'main') {
      onToggleMainLayer(item.visibilityAction.key);
    } else if (item.visibilityAction.kind === 'halfPlots') {
      onToggleHalfPlots();
    } else if (item.visibilityAction.kind === 'sample') {
      onToggleMainLayer('blocks');
    } else if (item.visibilityAction.kind === 'extra') {
      if (!layersVisible.extraLayers) {
        onEnsureExtraLayersMasterVisible();
      }
      onToggleExtraLayer(item.visibilityAction.extraId);
    }
  };

  const handleRemoveOptionalLayer = (item: ProjectLayerItemSummary) => {
    if (!onUpdateSubdivisionState || !item.removableKind) return;
    if (item.removableKind === 'extra' && item.extraId) {
      const targetId = item.extraId;
      onUpdateSubdivisionState((prev) => ({
        ...prev,
        extraOverlayLayers: (prev.extraOverlayLayers || []).filter(
          (l) => l.id !== targetId
        ),
        auditHistory: [
          createAuditEntry(
            'metadata_update',
            `Lakabka "${item.label}" waa laga saaray mashruuca hadda furan.`
          ),
          ...(prev.auditHistory || []).slice(0, 49),
        ],
      }));
      onNotify(
        'Lakabka Waa La Saaray',
        `Lakabka "${item.label}" waa laga saaray mashruuca furan.`
      );
      return;
    }

    if (item.removableKind === 'wadi') {
      onUpdateSubdivisionState((prev) => ({
        ...prev,
        wadiItems: [],
        wadiFileName: '',
        prebuiltSubdivision: prev.prebuiltSubdivision
          ? { ...prev.prebuiltSubdivision, wadiLinesLonLat: undefined }
          : null,
        auditHistory: [
          createAuditEntry(
            'metadata_update',
            'Lakabka Dooxyada (Wadis) waa laga saaray mashruuca hadda furan.'
          ),
          ...(prev.auditHistory || []).slice(0, 49),
        ],
      }));
      onNotify('Lakabka Waa La Saaray', 'Lakabka Dooxyada waa laga saaray mashruucan.');
      return;
    }

    if (item.removableKind === 'road') {
      onUpdateSubdivisionState((prev) => ({
        ...prev,
        roadItems: [],
        roadFileName: '',
        auditHistory: [
          createAuditEntry(
            'metadata_update',
            'Lakabka Waddooyinka waa laga saaray mashruuca hadda furan.'
          ),
          ...(prev.auditHistory || []).slice(0, 49),
        ],
      }));
      onNotify('Lakabka Waa La Saaray', 'Lakabka Waddooyinka waa laga saaray mashruucan.');
      return;
    }

    if (item.removableKind === 'specialAreas') {
      onUpdateSubdivisionState((prev) => ({
        ...prev,
        specialAreaItems: [],
        specialAreaFileName: 'GeoJSON polygon — plots iyo half-plots ku jira ayaa la tirinayaa',
        auditHistory: [
          createAuditEntry(
            'metadata_update',
            'Lakabka Aagagga Gaarka ah waa laga saaray mashruuca hadda furan.'
          ),
          ...(prev.auditHistory || []).slice(0, 49),
        ],
      }));
      onNotify('Lakabka Waa La Saaray', 'Aagagga Gaarka ah waa laga saaray mashruucan.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1150] bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
      data-testid="project-management-modal"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[88dvh] flex flex-col rounded-2xl bg-[#0B1220] border border-[#243449] shadow-2xl text-[#F8FAFC] overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-4 py-3 border-b border-[#243449] flex items-center justify-between gap-3 shrink-0 bg-[#080F1C]">
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold tracking-tight text-[#F8FAFC] truncate">
              Project Management
            </h2>
            <p className="text-[11px] text-[#94A3B8] truncate">
              Active Project:{' '}
              <span className="text-[#22C55E] font-bold">
                {activeCase?.caseName || 'Mashruuc Beerta'}
              </span>
              {activeCase?.referenceNumber ? ` · ${activeCase.referenceNumber}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Xidh Project Management"
            className="h-8 w-8 rounded-lg flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-[#16263D] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Strictly 2 Sections Only: Projects | Layers */}
        <div
          role="tablist"
          aria-label="Project Management Qaybaha"
          className="grid grid-cols-2 gap-1.5 p-2.5 bg-[#09101D] border-b border-[#243449] shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'projects'}
            data-testid="pm-tab-projects"
            onClick={() => setActiveTab('projects')}
            className={`min-h-[38px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'projects'
                ? 'bg-[#22C55E] text-[#05130B]'
                : 'bg-[#111B2E] text-[#CBD5E1] hover:bg-[#16263D] border border-[#243449]'
            }`}
          >
            <FolderOpen className="w-4 h-4 shrink-0" />
            <span>Projects ({savedCases.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'layers'}
            data-testid="pm-tab-layers"
            onClick={() => setActiveTab('layers')}
            className={`min-h-[38px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'layers'
                ? 'bg-[#22C55E] text-[#05130B]'
                : 'bg-[#111B2E] text-[#CBD5E1] hover:bg-[#16263D] border border-[#243449]'
            }`}
          >
            <Layers className="w-4 h-4 shrink-0" />
            <span>Layers ({layerSummaries.length})</span>
          </button>
        </div>

        {/* Section Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3">
          {activeTab === 'projects' && (
            <div className="space-y-3" data-testid="pm-section-projects">
              {/* Create New Project Trigger / Inline Form */}
              {!isCreatingNew ? (
                <button
                  type="button"
                  data-testid="pm-create-project-btn"
                  onClick={() => {
                    setFormError(null);
                    setNewProjectName(`Beerta #${savedCases.length + 1}`);
                    setNewProjectDesc('');
                    setIsCreatingNew(true);
                  }}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#05130B] text-xs font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-lg"
                >
                  <FolderPlus className="w-4 h-4 stroke-[2.4]" />
                  <span>Samee Project Cusub</span>
                </button>
              ) : (
                <form
                  onSubmit={handleSubmitCreate}
                  className="rounded-xl bg-[#111B2E] border border-[#22C55E]/50 p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#22C55E]">
                      Samee Project Cusub
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsCreatingNew(false)}
                      className="text-[11px] font-bold text-[#94A3B8] hover:text-white cursor-pointer"
                    >
                      Jooji
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#CBD5E1] mb-1">
                      Magaca Project-ka
                    </label>
                    <input
                      type="text"
                      required
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      placeholder="Tusaale: Beerta Galbeed"
                      className="w-full h-9 rounded-lg bg-[#080F1C] border border-[#243449] focus:border-[#22C55E] px-3 text-xs font-semibold text-[#F8FAFC] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#CBD5E1] mb-1">
                      Faahfaahin (Ikhtiyaari)
                    </label>
                    <input
                      type="text"
                      value={newProjectDesc}
                      onChange={(e) => setNewProjectDesc(e.target.value)}
                      placeholder="Goobta ama xusuus kooban..."
                      className="w-full h-9 rounded-lg bg-[#080F1C] border border-[#243449] focus:border-[#22C55E] px-3 text-xs text-[#F8FAFC] focus:outline-none"
                    />
                  </div>

                  {formError && (
                    <div className="text-[11px] font-bold text-rose-400">{formError}</div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setIsCreatingNew(false)}
                      className="h-9 px-3 rounded-lg bg-[#080F1C] border border-[#243449] text-xs font-bold text-[#CBD5E1] cursor-pointer"
                    >
                      Ka Noqo
                    </button>
                    <button
                      type="submit"
                      data-testid="pm-confirm-create-project-btn"
                      className="h-9 px-3.5 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#05130B] text-xs font-extrabold cursor-pointer"
                    >
                      Samee &amp; Fur Project
                    </button>
                  </div>
                </form>
              )}

              {/* Saved Projects List */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8] px-0.5">
                  Projects-ka Diwaangashan ({savedCases.length})
                </div>

                {savedCases.map((proj) => {
                  const isActive = (activeCaseIds && activeCaseIds.includes(proj.id)) || proj.id === activeCaseId;
                  const snap = proj.landSubdivisionSnapshot as Partial<LandSubdivisionState> | undefined;
                  const extraCount = snap?.extraOverlayLayers?.length || 0;
                  const hasAnyData =
                    proj.hasMapGeometry ||
                    extraCount > 0 ||
                    (snap?.wadiItems?.length || 0) > 0 ||
                    (snap?.roadItems?.length || 0) > 0;

                  return (
                    <div
                      key={proj.id}
                      data-testid={`pm-project-row-${proj.id}`}
                      className={`rounded-xl border p-3 transition-colors ${
                        isActive
                          ? 'bg-[#0F241D] border-[#22C55E]/70'
                          : 'bg-[#111B2E] border-[#243449] hover:border-[#3B5278]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-extrabold text-[#F8FAFC] truncate">
                              {proj.caseName}
                            </span>
                            {isActive && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#22C55E]/20 border border-[#22C55E]/40 text-[10px] font-extrabold text-[#22C55E] shrink-0">
                                <CheckCircle2 className="w-3 h-3" />
                                Active Project
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-[#94A3B8] tabular-nums">
                            <span className="font-mono font-bold text-[#CBD5E1]">
                              {proj.referenceNumber}
                            </span>
                            <span>·</span>
                            <span>{proj.caseDate}</span>
                            <span>·</span>
                            <span>
                              {hasAnyData
                                ? `${proj.blocksCount || 0} Blk · ${proj.fullPlotsCount || 0} Plot${extraCount > 0 ? ` · +${extraCount} Lakab` : ''}`
                                : 'Bilaa khariidad (Cusub)'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {onToggleProjectActive && (
                            <button
                              type="button"
                              onClick={() => onToggleProjectActive(proj.id)}
                              title={isActive ? 'Ka dhig Inactive' : 'Ka dhig Active Project'}
                              className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                                isActive
                                  ? 'bg-[#0F241D] border-[#22C55E]/50 text-[#22C55E]'
                                  : 'bg-[#16263D] border-[#2E4366] text-[#94A3B8]'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{isActive ? 'Active' : 'Aktivso'}</span>
                            </button>
                          )}
                          {onToggleProjectMapVisibility && (
                            <button
                              type="button"
                              onClick={() => {
                                const vis = isCaseVisibleOnMap(proj, activeCaseId);
                                onToggleProjectMapVisibility(proj.id, !vis);
                              }}
                              title={isCaseVisibleOnMap(proj, activeCaseId) ? 'Ka qari khariirada' : 'Ku dar khariirada'}
                              className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                                isCaseVisibleOnMap(proj, activeCaseId)
                                  ? 'bg-[#0F241D] border-[#22C55E]/50 text-[#22C55E]'
                                  : 'bg-[#16263D] border-[#2E4366] text-[#94A3B8]'
                              }`}
                            >
                              {isCaseVisibleOnMap(proj, activeCaseId) ? (
                                <Eye className="w-3.5 h-3.5" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" />
                              )}
                              <span>{isCaseVisibleOnMap(proj, activeCaseId) ? 'Muuqda' : 'Furan'}</span>
                            </button>
                          )}
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => onSelectProject(proj)}
                              data-testid={`pm-open-project-btn-${proj.id}`}
                              className="min-h-[34px] px-3 rounded-lg bg-[#16263D] hover:bg-[#22C55E] hover:text-[#05130B] border border-[#2E4366] text-xs font-extrabold text-[#F8FAFC] transition-colors cursor-pointer shrink-0"
                            >
                              Fur
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'layers' && (
            <div className="space-y-2.5" data-testid="pm-section-layers">
              <div className="rounded-xl bg-[#0F1B2D] border border-[#243449] px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-bold text-[#94A3B8]">
                    Layers-ka Project-ka Furan:
                  </div>
                  <div className="text-xs font-extrabold text-[#22C55E] truncate">
                    {activeCase?.caseName || 'Mashruuc Beerta'}
                  </div>
                </div>
                <span className="text-[11px] font-bold text-[#CBD5E1] tabular-nums shrink-0">
                  {layerSummaries.length} Lakab
                </span>
              </div>

              {layerSummaries.length === 0 ? (
                <div className="rounded-xl bg-[#111B2E] border border-[#243449] p-4 text-center space-y-1.5">
                  <div className="text-xs font-extrabold text-[#F8FAFC]">
                    Project-kan weli ma laha Layers.
                  </div>
                  <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                    Si aad Layers cusub ugu soo geliso Project-kan, adeegso badhanka Import (+) ee ku yaalla khariidadda.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {layerSummaries.map((layer) => (
                    <div
                      key={layer.id}
                      data-testid={`pm-layer-row-${layer.id}`}
                      className="rounded-xl bg-[#111B2E] border border-[#243449] px-3 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span
                          style={{ backgroundColor: layer.colorHex }}
                          className="w-3 h-3 rounded-xs shrink-0 border border-white/25"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-[#F8FAFC] truncate">
                            {layer.label}
                          </div>
                          <div className="text-[10.5px] text-[#94A3B8] truncate tabular-nums">
                            {layer.categoryLabel} · {layer.countLabel}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {layer.zoomTargetKey && (
                          <button
                            type="button"
                            onClick={() => {
                              onZoomToLayer(layer.zoomTargetKey!);
                              onClose();
                            }}
                            title={`U bood ${layer.label}`}
                            aria-label={`U bood ${layer.label}`}
                            className="h-8 w-8 rounded-lg bg-[#080F1C] border border-[#243449] hover:border-[#38BDF8] text-[#CBD5E1] hover:text-[#38BDF8] flex items-center justify-center cursor-pointer"
                          >
                            <Crosshair className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleToggleLayerVisibility(layer)}
                          title={layer.isVisible ? 'Qari lakabka' : 'Muuji lakabka'}
                          aria-label={
                            layer.isVisible
                              ? `Qari ${layer.label}`
                              : `Muuji ${layer.label}`
                          }
                          className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                            layer.isVisible
                              ? 'bg-[#0F241D] border-[#22C55E]/50 text-[#22C55E]'
                              : 'bg-[#080F1C] border-[#243449] text-[#94A3B8]'
                          }`}
                        >
                          {layer.isVisible ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" />
                          )}
                          <span>{layer.isVisible ? 'Muuqda' : 'Qarsoon'}</span>
                        </button>

                        {layer.removableKind && onUpdateSubdivisionState && (
                          <button
                            type="button"
                            onClick={() => handleRemoveOptionalLayer(layer)}
                            title={`Ka saar ${layer.label}`}
                            aria-label={`Ka saar ${layer.label}`}
                            className="h-8 w-8 rounded-lg bg-[#080F1C] border border-[#243449] hover:border-rose-500/60 text-[#94A3B8] hover:text-rose-400 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
