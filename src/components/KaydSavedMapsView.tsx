import React, { useMemo, useState } from 'react';
import {
  Cloud,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Grid,
  Layers,
  List as ListIcon,
  Map as MapIcon,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { CaseLifecycleStatus, SavedInheritanceCase } from '../types/inheritance';
import { LandSubdivisionState, SubdivisionComputationResult } from '../types/landSubdivision';
import { PrintLayoutDocument } from '../types/printLayout';
import {
  CASE_STATUS_METADATA,
  doesCaseHoldImportantData,
  isCaseVisibleOnMap,
} from '../utils/caseManagementEngine';
import { exportAndDownloadProjectGis, StorageExportFormat } from '../utils/gisProjectExporter';
import { generateProjectThumbnailSvg, svgToDataUrl } from '../utils/mapThumbnailGenerator';
import { getLayoutsForProject } from '../utils/printLayoutStorage';
import { computeSavedCaseUnifiedMetrics, computeUnifiedFarmMetrics } from '../utils/unifiedMetrics';

export type KaydFilterMode = 'all' | 'visible_on_map' | 'with_map' | 'with_layouts' | 'mapless';
export type KaydSortMode = 'newest' | 'oldest' | 'name_asc' | 'plots_desc';

interface KaydSavedMapsViewProps {
  savedCases: SavedInheritanceCase[];
  activeCaseId: string;
  liveSubdivisionState?: LandSubdivisionState;
  liveSubdivisionResult: SubdivisionComputationResult | null;
  allPrintLayouts: PrintLayoutDocument[];
  onOpenProjectOnMap: (projectId: string) => void;
  onOpenProjectInPrintLayout: (projectId: string, layoutId?: string) => void;
  onToggleProjectMapVisibility?: (projectId: string, nextVisible?: boolean) => void;
  onSetProjectsMapVisibility?: (projectIds: string[], visible: boolean) => void;
  onCreateNewProject: () => void;
  onDuplicateProject: (projectId: string) => void;
  onRenameOrEditProject: (
    projectId: string,
    updates: { caseName: string; description: string; status: CaseLifecycleStatus }
  ) => void;
  onDeleteProject: (projectId: string) => void;
  onDuplicateLayout: (layoutId: string) => void;
  onRenameLayout: (layoutId: string, newName: string) => void;
  onDeleteLayout: (layoutId: string) => void;
  onOpenBackupRestore: () => void;
  onNotify?: (title: string, message: string) => void;
}

export const KaydSavedMapsView: React.FC<KaydSavedMapsViewProps> = ({
  savedCases,
  activeCaseId,
  liveSubdivisionState,
  liveSubdivisionResult,
  allPrintLayouts,
  onOpenProjectOnMap,
  onOpenProjectInPrintLayout,
  onToggleProjectMapVisibility,
  onSetProjectsMapVisibility,
  onCreateNewProject,
  onDuplicateProject,
  onRenameOrEditProject,
  onDeleteProject,
  onDuplicateLayout,
  onRenameLayout,
  onDeleteLayout,
  onOpenBackupRestore,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<KaydFilterMode>('all');
  const [sortMode, setSortMode] = useState<KaydSortMode>('newest');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [detailsProjectId, setDetailsProjectId] = useState<string | null>(null);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editStatus, setEditStatus] = useState<CaseLifecycleStatus>('socda');

  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [renamingLayoutId, setRenamingLayoutId] = useState<string | null>(null);
  const [renamingLayoutName, setRenamingLayoutName] = useState('');

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportProjectId, setExportProjectId] = useState<string>(activeCaseId);
  const [isExportingFormat, setIsExportingFormat] = useState<StorageExportFormat | null>(null);
  const [exportErrorMessage, setExportErrorMessage] = useState<string | null>(null);
  const [exportSuccessMessage, setExportSuccessMessage] = useState<string | null>(null);

  const liveMetrics = useMemo(
    () =>
      liveSubdivisionResult
        ? computeUnifiedFarmMetrics(undefined, liveSubdivisionResult, true)
        : null,
    [liveSubdivisionResult]
  );

  const enrichedProjects = useMemo(() => {
    return savedCases.map((c) => {
      const isLive = c.id === activeCaseId;
      const isVisibleOnMap = isCaseVisibleOnMap(c, activeCaseId);
      const metrics = computeSavedCaseUnifiedMetrics(c, isLive ? liveMetrics : null);
      const layouts = getLayoutsForProject(allPrintLayouts, c.id);
      const thumbSvg = generateProjectThumbnailSvg(
        c,
        isLive ? liveSubdivisionResult : null,
        192,
        120
      );
      return {
        record: c,
        isLive,
        isVisibleOnMap,
        metrics,
        layouts,
        thumbUrl: svgToDataUrl(thumbSvg),
      };
    });
  }, [savedCases, activeCaseId, liveMetrics, liveSubdivisionResult, allPrintLayouts]);

  const visibleOnMapProjects = useMemo(
    () => enrichedProjects.filter((x) => x.isVisibleOnMap),
    [enrichedProjects]
  );

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedProjects
      .filter((item) => {
        if (filterMode === 'visible_on_map' && !item.isVisibleOnMap) return false;
        if (filterMode === 'with_map' && !item.record.hasMapGeometry) return false;
        if (filterMode === 'mapless' && item.record.hasMapGeometry) return false;
        if (filterMode === 'with_layouts' && item.layouts.length === 0) return false;
        if (!q) return true;
        return (
          item.record.caseName.toLowerCase().includes(q) ||
          item.record.referenceNumber.toLowerCase().includes(q) ||
          (item.record.description || '').toLowerCase().includes(q) ||
          (item.record.linkedGeometrySourceLabel || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortMode === 'newest') {
          return (b.record.updatedAt || b.record.savedAt).localeCompare(
            a.record.updatedAt || a.record.savedAt
          );
        }
        if (sortMode === 'oldest') {
          return (a.record.savedAt || '').localeCompare(b.record.savedAt || '');
        }
        if (sortMode === 'name_asc') {
          return a.record.caseName.localeCompare(b.record.caseName);
        }
        return (b.metrics.fullPlotsCount || 0) - (a.metrics.fullPlotsCount || 0);
      });
  }, [enrichedProjects, searchQuery, filterMode, sortMode]);

  const openEditModal = (c: SavedInheritanceCase) => {
    setEditingProjectId(c.id);
    setEditName(c.caseName);
    setEditDesc(c.description || '');
    setEditStatus(c.status);
  };

  const detailItem = detailsProjectId
    ? enrichedProjects.find((x) => x.record.id === detailsProjectId) || null
    : null;
  const deleteTargetItem = deleteConfirmId
    ? enrichedProjects.find((x) => x.record.id === deleteConfirmId) || null
    : null;

  const openExportModal = () => {
    const activeHasMap = savedCases.find((c) => c.id === activeCaseId && c.hasMapGeometry);
    const firstWithMap = savedCases.find((c) => c.hasMapGeometry);
    setExportProjectId(activeHasMap?.id || firstWithMap?.id || activeCaseId || savedCases[0]?.id || '');
    setExportErrorMessage(null);
    setExportSuccessMessage(null);
    setIsExportModalOpen(true);
  };

  const selectedExportItem =
    enrichedProjects.find((x) => x.record.id === exportProjectId) || enrichedProjects[0] || null;

  const handleRunStorageExport = async (format: StorageExportFormat) => {
    if (!selectedExportItem) {
      setExportErrorMessage('Mashruuc la dhoofiyo lama helin.');
      return;
    }
    setExportErrorMessage(null);
    setExportSuccessMessage(null);
    setIsExportingFormat(format);
    try {
      const res = await exportAndDownloadProjectGis({
        savedCase: selectedExportItem.record,
        activeCaseId,
        liveSubdivisionState,
        liveSubdivisionResult,
        format,
      });
      if (!res.ok) {
        const msg = 'errorMessage' in res ? res.errorMessage : 'Dhoofinta way fashilantay.';
        setExportErrorMessage(msg);
        onNotify?.('Khalad Dhoofin GIS', msg);
        return;
      }
      const warnSuffix =
        res.warnings.length > 0 ? ` (${res.warnings[0]})` : '';
      const msg = `${res.filename} · ${res.layerNames.length} lakab · ${res.featureCount} shay waa la dhoofiyey${warnSuffix}.`;
      setExportSuccessMessage(msg);
      onNotify?.(`Export ${format.toUpperCase()}`, msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Khalad lama filaan ah ayaa dhacay.';
      setExportErrorMessage(msg);
      onNotify?.('Khalad Dhoofin GIS', msg);
    } finally {
      setIsExportingFormat(null);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-7.5rem)] bg-[#060d18] text-[#e8eef7] p-3 sm:p-5 pb-24 space-y-4">
      {/* Top Library Header */}
      <div className="rounded-3xl bg-[#0a1220] border border-[#223250] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#e8eef7]">
            KAYD · Maktabadda Khariidadaha
          </h2>
          <p className="text-xs text-[#a9b8d0] mt-0.5">
            {savedCases.length} Mashruuc Joograafi ah · {allPrintLayouts.length} Print Layouts oo madax-bannaan
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="kayd-export-btn"
            onClick={openExportModal}
            className="min-h-[42px] px-3.5 rounded-2xl bg-[#111b2e] hover:bg-[#16243d] border border-[#223250] hover:border-[#22c55e]/60 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#22c55e]" />
            <span>Export</span>
          </button>

          <button
            type="button"
            onClick={onOpenBackupRestore}
            className="min-h-[42px] px-3.5 rounded-2xl bg-[#111b2e] hover:bg-[#16243d] border border-[#223250] hover:border-[#22c55e]/60 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Cloud className="w-4 h-4 text-[#22c55e]" />
            <span>Google Drive</span>
          </button>

          <button
            type="button"
            onClick={onCreateNewProject}
            className="min-h-[42px] px-4 rounded-2xl bg-[#22c55e] hover:bg-[#16a34a] text-[#060d18] text-xs font-black flex items-center gap-1.5 shadow-lg cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Mashruuc Cusub</span>
          </button>
        </div>
      </div>

      {/* Search, Filter, Sort & Grid/List Controls */}
      <div className="rounded-2xl bg-[#0a1220] border border-[#223250] p-3 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Raadi magaca khariidadda, tixraaca (KIIS-...), ama faylka..."
              className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-[#060d18] border border-[#223250] focus:border-[#22c55e] text-xs text-[#e8eef7] outline-none"
            />
          </div>

          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as KaydSortMode)}
            aria-label="Kala saar"
            className="min-h-[40px] rounded-xl bg-[#060d18] border border-[#223250] px-2.5 text-xs font-semibold text-[#e8eef7]"
          >
            <option value="newest">Ugu dambeeyey</option>
            <option value="oldest">Ugu horreeyey</option>
            <option value="name_asc">Magaca (A-Z)</option>
            <option value="plots_desc">Plots Ugu Badan</option>
          </select>

          <div className="inline-flex rounded-xl bg-[#060d18] border border-[#223250] p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid View"
              className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center cursor-pointer ${
                viewMode === 'grid' ? 'bg-[#22c55e] text-[#060d18]' : 'text-[#a9b8d0]'
              }`}
            >
              <Grid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List View"
              className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center cursor-pointer ${
                viewMode === 'list' ? 'bg-[#22c55e] text-[#060d18]' : 'text-[#a9b8d0]'
              }`}
            >
              <ListIcon className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: `Dhammaan (${enrichedProjects.length})` },
              {
                id: 'visible_on_map',
                label: `Muuqda Khariidadda (${visibleOnMapProjects.length})`,
              },
              {
                id: 'with_map',
                label: `Khariidad Leh (${enrichedProjects.filter((x) => x.record.hasMapGeometry).length})`,
              },
              {
                id: 'with_layouts',
                label: `Layouts Leh (${enrichedProjects.filter((x) => x.layouts.length > 0).length})`,
              },
              {
                id: 'mapless',
                label: `Bilaa Khariidad (${enrichedProjects.filter((x) => !x.record.hasMapGeometry).length})`,
              },
            ] as { id: KaydFilterMode; label: string }[]
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilterMode(chip.id)}
              className={`px-3 py-1 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                filterMode === chip.id
                  ? 'bg-[#22c55e] text-[#060d18]'
                  : 'bg-[#111b2e] border border-[#223250] text-[#a9b8d0] hover:text-white'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Multi-Design Khariidad Visibility Control Banner */}
      <div
        data-testid="kayd-map-visibility-banner"
        className="rounded-2xl bg-[#0a1220] border border-[#223250] p-3.5 flex flex-col gap-2.5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#22c55e]/15 border border-[#22c55e]/35 text-[#22c55e] flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs sm:text-sm font-extrabold text-[#e8eef7]">
                  {`Muuqaalka Khariidadda (${visibleOnMapProjects.length}/${enrichedProjects.length} Nashqadood)`}
                </h3>
                {visibleOnMapProjects.length > 1 && (
                  <span className="px-2 py-0.5 rounded-lg bg-[#22c55e]/20 border border-[#22c55e]/45 text-[10px] font-extrabold text-[#22c55e]">
                    {`${visibleOnMapProjects.length} Nashqadood Wada Muuqda`}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#a9b8d0] mt-0.5 leading-relaxed">
                Waad dooran kartaa hal ama dhawr nashqadood oo isku mar ah — nashqadaha aad u daarto{' '}
                <strong className="text-[#22c55e]">Muuqda</strong> waxay si wadajir ah uga soo muuqanayaan qaybta Khariidadda.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="kayd-show-all-map-btn"
              onClick={() => {
                const mapIds = enrichedProjects
                  .filter((x) => x.record.hasMapGeometry)
                  .map((x) => x.record.id);
                const targets = mapIds.length > 0 ? mapIds : enrichedProjects.map((x) => x.record.id);
                onSetProjectsMapVisibility?.(targets, true);
              }}
              className="min-h-[34px] px-2.5 rounded-xl bg-[#111b2e] hover:bg-[#16243d] border border-[#223250] hover:border-[#22c55e]/60 text-[11px] font-bold text-[#22c55e] flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Muuji Dhammaan</span>
            </button>
            <button
              type="button"
              data-testid="kayd-hide-all-map-btn"
              onClick={() => {
                onSetProjectsMapVisibility?.(
                  enrichedProjects.map((x) => x.record.id),
                  false
                );
              }}
              className="min-h-[34px] px-2.5 rounded-xl bg-[#111b2e] hover:bg-[#16243d] border border-[#223250] hover:border-slate-500 text-[11px] font-bold text-[#a9b8d0] hover:text-white flex items-center gap-1.5 cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>Qari Dhammaan</span>
            </button>
          </div>
        </div>

        {visibleOnMapProjects.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#223250]/70">
            <span className="text-[10px] font-bold uppercase tracking-wide text-[#94A3B8] mr-1">
              Hadda La Xushay:
            </span>
            {visibleOnMapProjects.map((vp) => (
              <button
                key={vp.record.id}
                type="button"
                onClick={() => onToggleProjectMapVisibility?.(vp.record.id, false)}
                title={`Ka qari "${vp.record.caseName}" qaybta Khariidadda`}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[#060d18] border border-[#22c55e]/45 text-[11px] font-bold text-[#e8eef7] hover:border-rose-400/60 cursor-pointer"
              >
                <span className="w-2 h-2 rounded-full bg-[#22c55e] shrink-0" />
                <span className="truncate max-w-[160px]">{vp.record.caseName}</span>
                <X className="w-3 h-3 text-[#94A3B8]" />
              </button>
            ))}
          </div>
        ) : (
          <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-2.5 py-1.5">
            Hadda wax nashqad ah kama muuqdaan Khariidadda. Daar ugu yaraan hal nashqad si ay uga soo muuqato Khariidadda.
          </div>
        )}
      </div>

      {/* Empty State */}
      {filteredProjects.length === 0 ? (
        <div className="rounded-3xl bg-[#0a1220] border border-dashed border-[#223250] p-10 text-center space-y-3">
          <MapIcon className="w-10 h-10 text-[#64748B] mx-auto" />
          <div className="text-sm font-extrabold text-[#e8eef7]">
            Lama helin khariidad ku habboon raadintaada
          </div>
          <p className="text-xs text-[#a9b8d0] max-w-sm mx-auto">
            Waxaad abuuri kartaa mashruuc cusub ama waxaad nadiifin kartaa miiraha raadinta.
          </p>
          <div className="flex justify-center gap-2 pt-1">
            {searchQuery || filterMode !== 'all' ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setFilterMode('all');
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#111b2e] border border-[#223250] text-xs font-bold cursor-pointer"
              >
                Nadiifi Raadinta
              </button>
            ) : null}
            <button
              type="button"
              onClick={onCreateNewProject}
              className="min-h-[40px] px-4 rounded-xl bg-[#22c55e] text-[#060d18] text-xs font-black cursor-pointer"
            >
              + Mashruuc Cusub
            </button>
          </div>
        </div>
      ) : (
        <div
          className={
            viewMode === 'grid'
              ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5'
              : 'space-y-3'
          }
        >
          {filteredProjects.map(({ record, isLive, isVisibleOnMap, metrics, layouts, thumbUrl }) => {
            const statusMeta = CASE_STATUS_METADATA[record.status];
            return (
              <article
                key={record.id}
                className={`rounded-3xl bg-[#0a1220] border transition-colors overflow-hidden flex ${
                  viewMode === 'list' ? 'flex-col sm:flex-row' : 'flex-col'
                } ${
                  isLive
                    ? 'border-[#22c55e]/70 shadow-[0_0_24px_rgba(34,197,94,0.12)]'
                    : isVisibleOnMap
                    ? 'border-cyan-400/60 shadow-[0_0_18px_rgba(34,211,238,0.08)]'
                    : 'border-[#223250]'
                }`}
              >
                {/* SVG Map Thumbnail Preview */}
                <div
                  onClick={() => onOpenProjectOnMap(record.id)}
                  className={`relative bg-[#07101E] shrink-0 cursor-pointer group ${
                    viewMode === 'list' ? 'sm:w-48 h-32 sm:h-auto' : 'w-full h-36'
                  }`}
                >
                  <img
                    src={thumbUrl}
                    alt={`Khariidadda ${record.caseName}`}
                    className={`w-full h-full object-cover transition-opacity ${
                      isVisibleOnMap ? 'opacity-100' : 'opacity-65'
                    }`}
                  />
                  <div className="absolute top-2 left-2 flex items-center gap-1.5 flex-wrap">
                    <span className="px-2 py-0.5 rounded-lg bg-[#060d18]/90 border border-[#223250] font-mono-numbers text-[10px] font-bold text-[#22c55e]">
                      {record.referenceNumber}
                    </span>
                    {isLive && (
                      <span className="px-2 py-0.5 rounded-lg bg-[#22c55e] text-[#060d18] text-[10px] font-black">
                        FURAN
                      </span>
                    )}
                    {isVisibleOnMap && !isLive && (
                      <span className="px-2 py-0.5 rounded-lg bg-cyan-400/90 text-[#060d18] text-[10px] font-black">
                        MUUQDA
                      </span>
                    )}
                  </div>
                  <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-lg bg-[#060d18]/90 border border-[#223250] text-[10px] font-bold text-[#e8eef7]">
                    {layouts.length} Layout
                  </div>
                </div>

                {/* Card Body */}
                <div className="flex-1 p-3.5 flex flex-col justify-between gap-3 min-w-0">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-extrabold text-[#e8eef7] line-clamp-1">
                        {record.caseName}
                      </h3>
                      <span
                        className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-[#111b2e] border border-[#223250] shrink-0"
                        style={{ color: statusMeta.dotHex }}
                      >
                        {statusMeta.labelSomali}
                      </span>
                    </div>

                    <div className="text-[11px] text-[#a9b8d0] truncate">
                      {record.hasMapGeometry
                        ? record.linkedGeometrySourceLabel || 'Khariidad GIS'
                        : 'Bilaa khariidad'}
                    </div>

                    {/* Per-Design Khariidad Map Visibility Control (supports multi-design selection) */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isVisibleOnMap}
                      data-testid={`kayd-map-visibility-toggle-${record.id}`}
                      onClick={() => onToggleProjectMapVisibility?.(record.id, !isVisibleOnMap)}
                      className={`w-full min-h-[36px] rounded-xl border px-2.5 py-1.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                        isVisibleOnMap
                          ? 'bg-[#22c55e]/12 border-[#22c55e]/55 text-[#e8eef7] hover:bg-[#22c55e]/18'
                          : 'bg-[#060d18] border-[#223250] text-[#94A3B8] hover:border-slate-500 hover:text-[#e8eef7]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0 text-[11px] font-bold">
                        {isVisibleOnMap ? (
                          <Eye className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                        )}
                        <span className="truncate">
                          {isVisibleOnMap ? 'Khariidadda: Muuqda' : 'Khariidadda: Qarsoon'}
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {isVisibleOnMap && visibleOnMapProjects.length > 1 && (
                          <span className="text-[9.5px] font-extrabold text-[#22c55e]">
                            Wada Muuqda
                          </span>
                        )}
                        <span
                          className={`w-8 h-4.5 rounded-full p-0.5 inline-flex items-center transition-colors ${
                            isVisibleOnMap ? 'bg-[#22c55e] justify-end' : 'bg-[#1e293b] justify-start'
                          }`}
                        >
                          <span className="w-3.5 h-3.5 rounded-full bg-white shadow-xs" />
                        </span>
                      </span>
                    </button>

                    {/* Real Geographic Metrics Row */}
                    <div className="grid grid-cols-3 gap-1.5 pt-1 text-[11px] font-mono-numbers">
                      <div className="rounded-xl bg-[#060d18] border border-[#223250] px-2 py-1.5">
                        <div className="text-[9px] text-[#94A3B8] uppercase">Blocks</div>
                        <div className="font-bold text-[#e8eef7]">{metrics.blocksCount}</div>
                      </div>
                      <div className="rounded-xl bg-[#060d18] border border-[#223250] px-2 py-1.5">
                        <div className="text-[9px] text-[#94A3B8] uppercase">Plots / Half</div>
                        <div className="font-bold text-[#22c55e]">
                          {metrics.fullPlotsCount}
                          {metrics.halfPlotsCount > 0 ? `+${metrics.halfPlotsCount}h` : ''}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#060d18] border border-[#223250] px-2 py-1.5">
                        <div className="text-[9px] text-[#94A3B8] uppercase">Bedka</div>
                        <div className="font-bold text-[#e8eef7] truncate">
                          {metrics.boundaryAreaHa > 0
                            ? `${metrics.boundaryAreaHa} ha`
                            : `${metrics.allPlotsAreaSqM.toLocaleString()} m²`}
                        </div>
                      </div>
                    </div>

                    <div className="text-[10px] text-[#94A3B8] flex items-center justify-between pt-0.5">
                      <span>Abuuray: {record.caseDate || record.savedAt.slice(0, 10)}</span>
                      <span>La beddelay: {(record.updatedAt || record.savedAt).slice(0, 10)}</span>
                    </div>
                  </div>

                  {/* All 7 Management Actions */}
                  <div className="space-y-1.5 pt-1 border-t border-[#223250]/80">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenProjectOnMap(record.id)}
                        className="min-h-[38px] rounded-xl bg-[#22c55e] hover:bg-[#16a34a] text-[#060d18] text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Fur Khariidad</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenProjectInPrintLayout(record.id, layouts[0]?.id)}
                        className="min-h-[38px] rounded-xl bg-[#111b2e] hover:bg-[#16243d] border border-[#223250] hover:border-[#22c55e] text-xs font-extrabold text-[#e8eef7] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-[#22c55e]" />
                        <span>Print Layout</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(record)}
                        title="Wax ka beddel / Magacow"
                        className="min-h-[34px] rounded-xl bg-[#060d18] border border-[#223250] hover:border-[#22c55e] text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Beddel</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDuplicateProject(record.id)}
                        title="Nuqul ka samee"
                        className="min-h-[34px] rounded-xl bg-[#060d18] border border-[#223250] hover:border-[#22c55e] text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Nuqul</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDetailsProjectId(record.id)}
                        title="Eeg Faahfaahinta & Layouts"
                        className="min-h-[34px] rounded-xl bg-[#060d18] border border-[#223250] hover:border-[#22c55e] text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Eeg</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(record.id)}
                        title="Tirtir Mashruuca"
                        className="min-h-[34px] rounded-xl bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 text-rose-300 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Tirtir</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Project Edit / Rename Modal */}
      {editingProjectId && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingProjectId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#0a1220] border border-[#223250] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold">Wax ka Beddel Mashruuca</h3>
              <button
                type="button"
                onClick={() => setEditingProjectId(null)}
                className="p-1.5 rounded-lg text-[#a9b8d0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-[11px] font-bold text-[#a9b8d0] block mb-1">
                  Magaca Khariidadda / Mashruuca
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-[#060d18] border border-[#223250] px-3 text-xs"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-[#a9b8d0] block mb-1">
                  Xaaladda Mashruuca
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as CaseLifecycleStatus)}
                  className="w-full min-h-[40px] rounded-xl bg-[#060d18] border border-[#223250] px-3 text-xs"
                >
                  {(Object.keys(CASE_STATUS_METADATA) as CaseLifecycleStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {CASE_STATUS_METADATA[st].labelSomali}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-[#a9b8d0] block mb-1">Faahfaahin</label>
                <textarea
                  rows={3}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full rounded-xl bg-[#060d18] border border-[#223250] p-3 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingProjectId(null)}
                className="min-h-[40px] px-4 rounded-xl bg-[#111b2e] border border-[#223250] text-xs font-bold cursor-pointer"
              >
                Ka noqo
              </button>
              <button
                type="button"
                onClick={() => {
                  if (editName.trim()) {
                    onRenameOrEditProject(editingProjectId, {
                      caseName: editName.trim(),
                      description: editDesc,
                      status: editStatus,
                    });
                    setEditingProjectId(null);
                  }
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#22c55e] text-[#060d18] text-xs font-black cursor-pointer"
              >
                Kaydi Isbeddelka
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Details & Associated Print Layouts Inspector Modal */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailsProjectId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[88dvh] rounded-3xl bg-[#0a1220] border border-[#223250] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#223250] flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono-numbers text-[#22c55e] font-bold">
                  {detailItem.record.referenceNumber}
                </div>
                <h3 className="text-base font-extrabold">{detailItem.record.caseName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailsProjectId(null)}
                className="p-2 rounded-xl text-[#a9b8d0] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="rounded-2xl overflow-hidden border border-[#223250] bg-[#060d18] h-40">
                <img
                  src={detailItem.thumbUrl}
                  alt={detailItem.record.caseName}
                  className="w-full h-full object-contain"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono-numbers">
                <div className="rounded-xl bg-[#060d18] border border-[#223250] p-2.5">
                  <div className="text-[10px] text-[#94A3B8]">Blocks / Plots</div>
                  <div className="font-bold mt-0.5">
                    {detailItem.metrics.blocksCount} Blk · {detailItem.metrics.fullPlotsCount} Full ·{' '}
                    {detailItem.metrics.halfPlotsCount} Half
                  </div>
                </div>
                <div className="rounded-xl bg-[#060d18] border border-[#223250] p-2.5">
                  <div className="text-[10px] text-[#94A3B8]">Bedka Xuduudka / Plots</div>
                  <div className="font-bold mt-0.5">
                    {detailItem.metrics.boundaryAreaSqM.toLocaleString()} m² ({detailItem.metrics.boundaryAreaHa}{' '}
                    ha)
                  </div>
                </div>
              </div>

              {detailItem.record.description && (
                <p className="rounded-xl bg-[#060d18] border border-[#223250] p-3 text-[#cbd5e1]">
                  {detailItem.record.description}
                </p>
              )}

              {/* Separate Linked Print Layouts Section */}
              <div className="space-y-2 pt-2 border-t border-[#223250]">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-[#e8eef7]">
                    Print Layouts-ka Khariidaddan ({detailItem.layouts.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDetailsProjectId(null);
                      onOpenProjectInPrintLayout(detailItem.record.id);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#22c55e] text-[#060d18] text-[11px] font-black cursor-pointer"
                  >
                    + Layout Cusub
                  </button>
                </div>

                {detailItem.layouts.length === 0 ? (
                  <p className="text-[#94A3B8] text-[11px] rounded-xl bg-[#060d18] border border-[#223250] p-3">
                    Weli lama kaydin Print Layout ku xidhan khariidaddan.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {detailItem.layouts.map((ly) => (
                      <div
                        key={ly.id}
                        className="rounded-xl bg-[#060d18] border border-[#223250] p-2.5 flex items-center justify-between gap-2"
                      >
                        {renamingLayoutId === ly.id ? (
                          <div className="flex-1 flex gap-1.5">
                            <input
                              type="text"
                              value={renamingLayoutName}
                              onChange={(e) => setRenamingLayoutName(e.target.value)}
                              className="flex-1 rounded-lg bg-[#111b2e] border border-[#223250] px-2 py-1 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                onRenameLayout(ly.id, renamingLayoutName);
                                setRenamingLayoutId(null);
                              }}
                              className="px-2 rounded-lg bg-[#22c55e] text-[#060d18] font-bold text-[11px] cursor-pointer"
                            >
                              Kaydi
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="min-w-0">
                              <div className="font-bold flex items-center gap-1.5 truncate">
                                <FileText className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
                                <span className="truncate">{ly.name}</span>
                              </div>
                              <div className="text-[10px] text-[#94A3B8]">
                                {ly.pageConfig.sizePreset} {ly.pageConfig.orientation} ·{' '}
                                {ly.pages.length} bog · {ly.elements.length} shay
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setDetailsProjectId(null);
                                  onOpenProjectInPrintLayout(detailItem.record.id, ly.id);
                                }}
                                className="px-2 py-1 rounded-lg bg-[#111b2e] border border-[#223250] text-[10px] font-bold hover:border-[#22c55e] cursor-pointer"
                              >
                                Fur
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingLayoutId(ly.id);
                                  setRenamingLayoutName(ly.name);
                                }}
                                className="p-1.5 rounded-lg hover:bg-[#111b2e] text-[#a9b8d0] cursor-pointer"
                                title="Magaca ka beddel"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDuplicateLayout(ly.id)}
                                className="p-1.5 rounded-lg hover:bg-[#111b2e] text-[#a9b8d0] cursor-pointer"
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
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Safe Delete Confirmation Dialog */}
      {deleteTargetItem && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeleteConfirmId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#0a1220] border border-rose-500/50 p-5 space-y-4"
          >
            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-rose-300">
                Ma hubtaa inaad tirtirto mashruucan?
              </h3>
              <p className="text-xs text-[#cbd5e1]">
                Waxaad tirtiraysaa <strong>{deleteTargetItem.record.caseName}</strong> (
                {deleteTargetItem.record.referenceNumber}).
              </p>
            </div>

            {doesCaseHoldImportantData(deleteTargetItem.record) && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-200 space-y-1">
                <div>
                  Xogta GIS: {deleteTargetItem.metrics.blocksCount} Blocks ·{' '}
                  {deleteTargetItem.metrics.fullPlotsCount} Plots
                </div>
                {deleteTargetItem.layouts.length > 0 && (
                  <div>
                    Sidoo kale waxaa lala tirtirayaa {deleteTargetItem.layouts.length} Print Layout oo ku xidhan!
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="min-h-[40px] px-4 rounded-xl bg-[#111b2e] border border-[#223250] text-xs font-bold cursor-pointer"
              >
                Maya, ka noqo
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = deleteTargetItem.record.id;
                  setDeleteConfirmId(null);
                  onDeleteProject(id);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
              >
                Haa, Tirtir Hadda
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Storage GIS Export Modal (Strictly 4 formats: GeoJSON, KML, Shapefile, KMZ) */}
      {isExportModalOpen && (
        <div
          data-testid="kayd-export-modal"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsExportModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#0a1220] border border-[#223250] p-5 space-y-4 text-[#e8eef7]"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold">Export GIS Data</h3>
                <p className="text-[11px] text-[#a9b8d0]">
                  Dooro mashruuca iyo qaabka vector-ka ee aad dhoofinayso
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsExportModalOpen(false)}
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#a9b8d0] hover:text-white cursor-pointer"
                aria-label="Xir"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="block font-bold text-[#a9b8d0]">Mashruuca (Project)</label>
              <select
                value={selectedExportItem?.record.id || ''}
                onChange={(e) => {
                  setExportProjectId(e.target.value);
                  setExportErrorMessage(null);
                  setExportSuccessMessage(null);
                }}
                className="w-full min-h-[42px] rounded-xl bg-[#060d18] border border-[#223250] px-3 text-xs font-semibold text-[#e8eef7]"
              >
                {enrichedProjects.map((item) => (
                  <option key={item.record.id} value={item.record.id}>
                    {item.record.caseName} ({item.record.referenceNumber}) · {item.metrics.blocksCount} Blk /{' '}
                    {item.metrics.fullPlotsCount} Plots
                  </option>
                ))}
              </select>
            </div>

            {exportErrorMessage && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2.5 text-xs text-rose-200 font-semibold">
                {exportErrorMessage}
              </div>
            )}

            {exportSuccessMessage && (
              <div className="rounded-xl bg-[#22c55e]/15 border border-[#22c55e]/40 px-3 py-2.5 text-xs text-[#22c55e] font-semibold">
                {exportSuccessMessage}
              </div>
            )}

            <div className="space-y-2">
              {(
                [
                  {
                    id: 'geojson',
                    title: 'GeoJSON',
                    desc: 'Dhammaan lakabyada vector-ka WGS84 (.geojson)',
                  },
                  {
                    id: 'kml',
                    title: 'KML',
                    desc: 'Faylka Google Earth oo leh Folders & Attributes (.kml)',
                  },
                  {
                    id: 'shapefile',
                    title: 'Shapefile',
                    desc: 'Xirmada ESRI (.shp, .shx, .dbf, .prj, .cpg — .zip)',
                  },
                  {
                    id: 'kmz',
                    title: 'KMZ',
                    desc: 'KML la cufay oo Google Earth / GIS ku furma (.kmz)',
                  },
                ] as { id: StorageExportFormat; title: string; desc: string }[]
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  data-testid={`kayd-export-format-${fmt.id}`}
                  disabled={isExportingFormat !== null}
                  onClick={() => void handleRunStorageExport(fmt.id)}
                  className="w-full min-h-[54px] rounded-2xl bg-[#111b2e] hover:bg-[#16243d] border border-[#223250] hover:border-[#22c55e]/70 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-50"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[#e8eef7]">{fmt.title}</div>
                    <div className="text-[11px] text-[#a9b8d0] truncate">{fmt.desc}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-extrabold text-[#22c55e]">
                      {isExportingFormat === fmt.id ? 'Diyaarin...' : fmt.title}
                    </span>
                    <Download className="w-4 h-4 text-[#22c55e]" />
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
