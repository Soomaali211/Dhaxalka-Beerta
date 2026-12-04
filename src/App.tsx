import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  CaseLifecycleStatus,
  Currency,
  EMPTY_HEIRS_INPUT,
  EstateAssetItem,
  EstateDeductionItem,
  HeirsInput,
  SavedInheritanceCase,
} from './types/inheritance';
import { calculateInheritance } from './utils/faraidCalculator';
import { PRESET_SCENARIOS } from './utils/presets';

import { InteractiveGisMapDashboard } from './components/InteractiveGisMapDashboard';
import { PrintLayoutDesignerView } from './components/PrintLayoutDesignerView';
import { KaydSavedMapsView } from './components/KaydSavedMapsView';
import { WelcomeSplashView } from './components/WelcomeSplashView';
import { OfflineIndicator } from './components/PWAInstallButton';

import { MobileTopAppBar, PrimaryDestination } from './components/MobileTopAppBar';
import { NavigationDrawer } from './components/NavigationDrawer';
import { BackupRestoreModal, BackupRestoreMode } from './components/BackupRestoreModal';
import { SavedCasesModal } from './components/SavedCasesModal';
import { readAndNormalizeGisFile, readAndNormalizeGisFiles } from './utils/kmlAndGeoJsonParser';

import {
  CaseExportMetadata,
  LandSubdivisionState,
} from './types/landSubdivision';
import {
  HtmlGeoJsonSlot,
  allocatePlotsFairlyToHeirs,
  applyHtmlBoundarySelectionChange,
  applyHtmlGeoJsonSlotImport,
  applyHtmlUseSample,
  computeLandSubdivision,
  createAuditEntry,
  createInitialSampleSubdivisionState,
  hydrateLandSubdivisionState,
  inspectMultipleGeoJsonUploads,
  syncSubdivisionToEstateAssets,
} from './utils/landSubdivisionEngine';
import {
  computeFarmCartographicReport,
  mergeCoLocatedPrebuiltLayers,
} from './utils/pdfCartographyEngine';
import { importSimultaneousFarmGeoJsonFiles } from './utils/demAndRoadTierEngine';
import {
  CASE_STATUS_METADATA,
  cloneSubdivisionStateIsolated,
  createEmptyLandSubdivisionState,
  createNewManagedCase,
  doesSubdivisionHaveGeometry,
  generateUniqueCaseReference,
  hasAnySubdivisionLayers,
  hydrateCaseSubdivisionSnapshot,
  hydrateSavedCasesArray,
  isCaseVisibleOnMap,
} from './utils/caseManagementEngine';
import {
  CaseWorkspaceSnapshot,
  UndoRedoState,
  createUndoRedoHistory,
  performRedo,
  performUndo,
  pushUndoSnapshot,
} from './utils/undoRedoEngine';
import { ValidatedBackupPreview } from './utils/backupRestoreEngine';
import { computeUnifiedFarmMetrics } from './utils/unifiedMetrics';
import {
  getStoredApkMobileModePreference,
  isNativeAndroidApkRuntime,
  safePersistJsonToLocalStorage,
  shouldForceApkMobileLayout,
  syncApkMobileModeDocumentClass,
} from './utils/androidApkBridge';

import { PrintLayoutDocument } from './types/printLayout';
import {
  deleteLayoutsForProject,
  deletePrintLayout,
  duplicatePrintLayout,
  loadAllPrintLayouts,
  renamePrintLayout,
  saveAllPrintLayouts,
} from './utils/printLayoutStorage';

import { CheckCircle2, FolderPlus, X } from 'lucide-react';

const SAVED_CASES_STORAGE_KEY = 'faraid_saved_inheritance_cases';
const GIS_SUBDIVISION_STORAGE_KEY = 'faraid_gis_subdivision_state_v2';
const ACTIVE_CASE_ID_STORAGE_KEY = 'faraid_active_case_id_v1';
const WELCOME_SPLASH_SESSION_KEY = 'beerta_welcome_seen_v1';
const ACTIVE_DESTINATION_STORAGE_KEY = 'beeraha_active_destination';

function normalizeStoredDestination(raw: string | null): PrimaryDestination {
  switch (raw) {
    case 'khariidad':
    case 'print_layout':
    case 'kayd':
      return raw;
    case 'export':
      return 'print_layout';
    case 'list_data':
      return 'kayd';
    case 'dashboard':
    case 'calculate':
    case 'cad_designer':
    default:
      return 'khariidad';
  }
}

interface InitialBootstrapState {
  cases: SavedInheritanceCase[];
  activeCase: SavedInheritanceCase;
}

function loadInitialManagedWorkspace(): InitialBootstrapState {
  const defaultScenario = PRESET_SCENARIOS[0];
  let loadedCases: SavedInheritanceCase[] = [];

  try {
    const rawCases = localStorage.getItem(SAVED_CASES_STORAGE_KEY);
    if (rawCases) {
      loadedCases = hydrateSavedCasesArray(JSON.parse(rawCases));
    }
  } catch {
    loadedCases = [];
  }

  if (loadedCases.length === 0) {
    let initialSubdivision: LandSubdivisionState;
    try {
      const rawGis = localStorage.getItem(GIS_SUBDIVISION_STORAGE_KEY);
      initialSubdivision = rawGis
        ? hydrateLandSubdivisionState(JSON.parse(rawGis))
        : createInitialSampleSubdivisionState();
    } catch {
      initialSubdivision = createInitialSampleSubdivisionState();
    }

    const nowIso = new Date().toISOString();
    const initCalc = calculateInheritance(
      defaultScenario.heirs,
      defaultScenario.assets,
      defaultScenario.deductions
    );
    const bItem =
      initialSubdivision.boundaryItems[initialSubdivision.selectedBoundaryIndex] || null;
    const sCand =
      initialSubdivision.selectedSampleIndex >= 0
        ? initialSubdivision.sampleCandidates[initialSubdivision.selectedSampleIndex] || null
        : null;
    const initSubRes = computeLandSubdivision(
      bItem,
      sCand,
      initialSubdivision.params,
      initialSubdivision.prebuiltSubdivision,
      initialSubdivision.specialAreaItems
    );
    const hasMap = doesSubdivisionHaveGeometry(initialSubdivision);

    const bootstrapCase: SavedInheritanceCase = {
      id: 'case_default_initial',
      caseName: defaultScenario.heirs.deceasedName
        ? `Beerta ${defaultScenario.heirs.deceasedName}`
        : 'Mashruuca Beerta Tusaalaha',
      referenceNumber: generateUniqueCaseReference([], nowIso.slice(0, 10)),
      caseDate: nowIso.slice(0, 10),
      description: 'Mashruuc GIS oo bilow ah (Blocks, Plots & Naqshadda Beerta).',
      status: 'socda',
      savedAt: nowIso,
      updatedAt: nowIso,
      deceasedName: defaultScenario.heirs.deceasedName || '',
      deceasedGender: defaultScenario.heirs.deceasedGender,
      heirsInput: JSON.parse(JSON.stringify(defaultScenario.heirs)),
      assets: JSON.parse(JSON.stringify(defaultScenario.assets)),
      deductions: JSON.parse(JSON.stringify(defaultScenario.deductions)),
      currency: 'USD',
      totalGrossEstateUSD: initCalc.grossEstateUSD,
      totalNetEstateUSD: initCalc.netDistributableEstateUSD,
      heirCount: 0,
      hasMapGeometry: hasMap,
      linkedGeometrySourceLabel: hasMap
        ? initialSubdivision.boundaryFileName || 'Beerta Tusaalaha'
        : 'Khariidad ma laha',
      blocksCount: initSubRes ? initSubRes.blocks.length : 0,
      fullPlotsCount: computeUnifiedFarmMetrics(initialSubdivision, initSubRes, hasMap)
        .fullPlotsCount,
      validHalfPlotsCount: computeUnifiedFarmMetrics(initialSubdivision, initSubRes, hasMap)
        .halfPlotsCount,
      clippedPlotsCount: initSubRes?.halfPlotSummary?.boundaryClippedPlotsCount || 0,
      landSubdivisionSnapshot: cloneSubdivisionStateIsolated(initialSubdivision),
      visibleOnMap: true,
      changeHistory: [
        {
          id: 'chg_bootstrap_1',
          changedAt: nowIso,
          fieldSomali: 'Abuurista Mashruuca',
          previousValue: '—',
          newValue: 'Mashruuca Beerta Tusaalaha',
          reason: 'Mashruuca tusaalaha bilowga ah ee nidaamka.',
          caseStatus: 'socda',
        },
      ],
    };

    loadedCases = [bootstrapCase];
  }

  let selectedCase = loadedCases[0];
  try {
    const savedActiveId = localStorage.getItem(ACTIVE_CASE_ID_STORAGE_KEY);
    if (savedActiveId) {
      const found = loadedCases.find((c) => c.id === savedActiveId);
      if (found) selectedCase = found;
    }
  } catch {
    // ignore storage errors
  }

  const hasAnyExplicitMapFlag = loadedCases.some((c) => typeof c.visibleOnMap === 'boolean');
  if (!hasAnyExplicitMapFlag && selectedCase) {
    loadedCases = loadedCases.map((c) =>
      c.id === selectedCase.id ? { ...c, visibleOnMap: true } : { ...c, visibleOnMap: false }
    );
    selectedCase = loadedCases.find((c) => c.id === selectedCase.id) || selectedCase;
  }

  return {
    cases: loadedCases,
    activeCase: selectedCase,
  };
}

export default function App() {
  const initialWorkspace = useMemo(() => loadInitialManagedWorkspace(), []);

  const [savedCases, setSavedCases] = useState<SavedInheritanceCase[]>(initialWorkspace.cases);
  const [activeCaseId, setActiveCaseId] = useState<string>(initialWorkspace.activeCase.id);
  const [activeCaseIds, setActiveCaseIds] = useState<string[]>([initialWorkspace.activeCase.id]);


  const [heirsInput, setHeirsInput] = useState<HeirsInput>(() =>
    JSON.parse(JSON.stringify(initialWorkspace.activeCase.heirsInput))
  );
  const [assets, setAssets] = useState<EstateAssetItem[]>(() =>
    JSON.parse(JSON.stringify(initialWorkspace.activeCase.assets))
  );
  const [deductions, setDeductions] = useState<EstateDeductionItem[]>(() =>
    JSON.parse(JSON.stringify(initialWorkspace.activeCase.deductions))
  );
  const [currency, setCurrency] = useState<Currency>(
    initialWorkspace.activeCase.currency || 'USD'
  );
  const [subdivisionState, setSubdivisionState] = useState<LandSubdivisionState>(() =>
    hydrateCaseSubdivisionSnapshot(
      initialWorkspace.activeCase.landSubdivisionSnapshot,
      initialWorkspace.activeCase.hasMapGeometry
    )
  );

  // Isolated Print Layout documents linked by projectId (never embedded inside geographic case snapshots)
  const [allPrintLayouts, setAllPrintLayouts] = useState<PrintLayoutDocument[]>(() =>
    loadAllPrintLayouts()
  );
  const [pendingOpenLayoutId, setPendingOpenLayoutId] = useState<string | null>(null);

  const handleUpdateAllPrintLayouts = useCallback((nextLayouts: PrintLayoutDocument[]) => {
    setAllPrintLayouts(nextLayouts);
    saveAllPrintLayouts(nextLayouts);
  }, []);

  const [showWelcomeSplash, setShowWelcomeSplash] = useState<boolean>(false);

  // ONLY THREE PRIMARY NAVIGATION SECTIONS: KHARIIDAD | PRINT LAYOUT | KAYD
  const [activeDestination, setActiveDestination] = useState<PrimaryDestination>(() => {
    try {
      return normalizeStoredDestination(localStorage.getItem(ACTIVE_DESTINATION_STORAGE_KEY));
    } catch {
      return 'khariidad';
    }
  });

  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const isNativeApk = useMemo(() => isNativeAndroidApkRuntime(), []);
  const apkMobileModePref = useMemo(() => getStoredApkMobileModePreference(), []);
  const isApkMobileMode = useMemo(
    () => shouldForceApkMobileLayout(apkMobileModePref, isNativeApk),
    [apkMobileModePref, isNativeApk]
  );

  useEffect(() => {
    syncApkMobileModeDocumentClass(isApkMobileMode);
  }, [isApkMobileMode]);

  // Selected GIS Scope inside InteractiveGisMapDashboard
  const [selectedTargetScope, setSelectedTargetScope] = useState<string>('all_farm');

  // Per-Case Isolated Undo / Redo History Engine for KHARIIDAD GIS workspace
  const [undoHistoriesByCaseId, setUndoHistoriesByCaseId] = useState<
    Record<string, UndoRedoState<CaseWorkspaceSnapshot>>
  >(() => {
    const initSub = hydrateCaseSubdivisionSnapshot(
      initialWorkspace.activeCase.landSubdivisionSnapshot,
      initialWorkspace.activeCase.hasMapGeometry
    );
    const initSnap: CaseWorkspaceSnapshot = {
      caseId: initialWorkspace.activeCase.id,
      heirsInput: JSON.parse(JSON.stringify(initialWorkspace.activeCase.heirsInput)),
      assets: JSON.parse(JSON.stringify(initialWorkspace.activeCase.assets)),
      deductions: JSON.parse(JSON.stringify(initialWorkspace.activeCase.deductions)),
      currency: initialWorkspace.activeCase.currency || 'USD',
      subdivisionState: initSub,
    };
    return {
      [initialWorkspace.activeCase.id]: createUndoRedoHistory(initSnap, 'Bilowga Khariidadda'),
    };
  });

  const skipUndoPushRef = useRef<boolean>(false);

  useEffect(() => {
    if (!activeCaseId) return;
    if (skipUndoPushRef.current) {
      skipUndoPushRef.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      const nextSnap: CaseWorkspaceSnapshot = {
        caseId: activeCaseId,
        heirsInput,
        assets,
        deductions,
        currency,
        subdivisionState,
      };

      setUndoHistoriesByCaseId((prev) => {
        const existing = prev[activeCaseId];
        if (!existing) {
          return {
            ...prev,
            [activeCaseId]: createUndoRedoHistory(nextSnap, 'Bilowga Khariidadda'),
          };
        }
        const updated = pushUndoSnapshot(existing, nextSnap, 'Wax-ka-beddelka Khariidadda');
        if (updated === existing) return prev;
        return {
          ...prev,
          [activeCaseId]: updated,
        };
      });
    }, 260);

    return () => window.clearTimeout(timer);
  }, [activeCaseId, heirsInput, assets, deductions, currency, subdivisionState]);

  // Persist activeCaseId, GIS snapshot, savedCases, activeDestination, and Print Layouts
  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_CASE_ID_STORAGE_KEY, activeCaseId);
    } catch {
      // ignore
    }
  }, [activeCaseId]);

  useEffect(() => {
    safePersistJsonToLocalStorage(GIS_SUBDIVISION_STORAGE_KEY, subdivisionState);
  }, [subdivisionState]);

  useEffect(() => {
    safePersistJsonToLocalStorage(SAVED_CASES_STORAGE_KEY, savedCases);
  }, [savedCases]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_DESTINATION_STORAGE_KEY, activeDestination);
    } catch {
      // ignore
    }
  }, [activeDestination]);

  useEffect(() => {
    saveAllPrintLayouts(allPrintLayouts);
  }, [allPrintLayouts]);

  // Shared Modals
  const [isSavedCasesOpen, setIsSavedCasesOpen] = useState<boolean>(false);
  const [isBackupRestoreOpen, setIsBackupRestoreOpen] = useState<boolean>(false);

  // Create New Project modal triggered from Kayd
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState<boolean>(false);
  const [newProjName, setNewProjName] = useState<string>('');
  const [newProjRef, setNewProjRef] = useState<string>('');
  const [newProjDesc, setNewProjDesc] = useState<string>('');

  // Toast notification
  const [notification, setNotification] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((title: string, message: string) => {
    setNotification({ title, message });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setNotification(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  const handleToggleProjectActive = useCallback(
    (projectId: string) => {
      setActiveCaseIds((prev) => {
        const exists = prev.includes(projectId);
        if (exists) {
          if (prev.length <= 1) return prev;
          return prev.filter((id) => id !== projectId);
        } else {
          return [...prev, projectId];
        }
      });
      setSavedCases((prev) =>
        prev.map((c) => (c.id === projectId ? { ...c, visibleOnMap: true } : c))
      );
      showToast('Active Status Updated', `Project active status updated.`);
    },
    [showToast]
  );

  const handleDismissWelcomeSplash = useCallback((target?: PrimaryDestination) => {
    try {
      sessionStorage.setItem(WELCOME_SPLASH_SESSION_KEY, '1');
    } catch {
      // ignore
    }
    setShowWelcomeSplash(false);
    if (target) {
      setActiveDestination(target);
    }
  }, []);

  // Underlying protected engines retained for GIS layers & allocation rendering
  const calculationResult = useMemo(() => {
    return calculateInheritance(heirsInput, assets, deductions);
  }, [heirsInput, assets, deductions]);

  const subdivisionResult = useMemo(() => {
    const bItem = subdivisionState.boundaryItems[subdivisionState.selectedBoundaryIndex] || null;
    const sCand =
      subdivisionState.selectedSampleIndex >= 0
        ? subdivisionState.sampleCandidates[subdivisionState.selectedSampleIndex] || null
        : null;
    const effectiveParams = {
      ...subdivisionState.params,
      specialRoads:
        subdivisionState.specialRoads ?? subdivisionState.params.specialRoads,
    };
    return computeLandSubdivision(
      bItem,
      sCand,
      effectiveParams,
      subdivisionState.prebuiltSubdivision,
      subdivisionState.specialAreaItems
    );
  }, [
    subdivisionState.boundaryItems,
    subdivisionState.selectedBoundaryIndex,
    subdivisionState.sampleCandidates,
    subdivisionState.selectedSampleIndex,
    subdivisionState.params,
    subdivisionState.specialRoads,
    subdivisionState.prebuiltSubdivision,
    subdivisionState.specialAreaItems,
  ]);

  const fairLandAllocation = useMemo(() => {
    return allocatePlotsFairlyToHeirs(
      subdivisionResult,
      subdivisionState.blockTiers,
      subdivisionState.plotTierOverrides,
      subdivisionState.manualPlotHeirOverrides,
      subdivisionState.tierUnitPrices,
      subdivisionState.allocationMode,
      calculationResult,
      heirsInput,
      {
        blockZones: subdivisionState.blockZones,
        plotMetadata: subdivisionState.plotMetadata,
        blockMetadata: subdivisionState.blockMetadata,
        enforceNonAdjacentBlocks: subdivisionState.enforceNonAdjacentBlocks,
        includeValidHalfPlots: Boolean(subdivisionState.includeValidHalfPlotsInAllocation),
        approvalStatus: subdivisionState.approvalStatus,
        approvedBy: subdivisionState.approvedBy,
        approvedAt: subdivisionState.approvedAt,
      }
    );
  }, [
    subdivisionResult,
    subdivisionState.blockTiers,
    subdivisionState.plotTierOverrides,
    subdivisionState.manualPlotHeirOverrides,
    subdivisionState.tierUnitPrices,
    subdivisionState.allocationMode,
    subdivisionState.blockZones,
    subdivisionState.plotMetadata,
    subdivisionState.blockMetadata,
    subdivisionState.enforceNonAdjacentBlocks,
    subdivisionState.includeValidHalfPlotsInAllocation,
    subdivisionState.approvalStatus,
    subdivisionState.approvedBy,
    subdivisionState.approvedAt,
    calculationResult,
    heirsInput,
  ]);

  useEffect(() => {
    if (!subdivisionState.isLinkedToEstate || !subdivisionResult) return;
    setAssets((prevAssets) =>
      syncSubdivisionToEstateAssets(
        prevAssets,
        subdivisionResult,
        subdivisionState.blockTiers,
        subdivisionState.plotTierOverrides,
        subdivisionState.tierUnitPrices,
        subdivisionState.plotMetadata,
        subdivisionState.blockMetadata,
        Boolean(subdivisionState.includeValidHalfPlotsInAllocation)
      )
    );
  }, [
    subdivisionState.isLinkedToEstate,
    subdivisionResult,
    subdivisionState.blockTiers,
    subdivisionState.plotTierOverrides,
    subdivisionState.tierUnitPrices,
    subdivisionState.plotMetadata,
    subdivisionState.blockMetadata,
    subdivisionState.includeValidHalfPlotsInAllocation,
  ]);

  const currentHasMap = useMemo(
    () => doesSubdivisionHaveGeometry(subdivisionState),
    [subdivisionState]
  );

  // Sync active project's isolated GIS snapshot in savedCases
  useEffect(() => {
    if (!activeCaseId) return;
    const heirCountNow = 0;
    const hasMapNow = doesSubdivisionHaveGeometry(subdivisionState);
    const hasLayersNow = hasAnySubdivisionLayers(subdivisionState);
    const unifiedNow = computeUnifiedFarmMetrics(subdivisionState, subdivisionResult, hasMapNow);

    setSavedCases((prev) =>
      prev.map((c) => {
        if (c.id !== activeCaseId) return c;
        return {
          ...c,
          deceasedName: heirsInput.deceasedName || c.deceasedName,
          deceasedGender: heirsInput.deceasedGender,
          heirsInput: JSON.parse(JSON.stringify(heirsInput)),
          assets: JSON.parse(JSON.stringify(assets)),
          deductions: JSON.parse(JSON.stringify(deductions)),
          currency,
          totalGrossEstateUSD: calculationResult.grossEstateUSD,
          totalNetEstateUSD: calculationResult.netDistributableEstateUSD,
          heirCount: heirCountNow,
          hasMapGeometry: hasMapNow,
          linkedGeometrySourceLabel: hasMapNow
            ? subdivisionState.boundaryFileName ||
              c.linkedGeometrySourceLabel ||
              'Khariidad ku xidhan'
            : 'Khariidad ma laha',
          blocksCount: unifiedNow.blocksCount,
          fullPlotsCount: unifiedNow.fullPlotsCount,
          validHalfPlotsCount: unifiedNow.halfPlotsCount,
          clippedPlotsCount: unifiedNow.clippedPlotsCount,
          landSubdivisionSnapshot:
            hasMapNow || hasLayersNow
              ? cloneSubdivisionStateIsolated(subdivisionState)
              : createEmptyLandSubdivisionState(),
        };
      })
    );
  }, [
    activeCaseId,
    heirsInput,
    assets,
    deductions,
    currency,
    calculationResult.grossEstateUSD,
    calculationResult.netDistributableEstateUSD,
    calculationResult.heirShares,
    subdivisionState,
    subdivisionResult,
  ]);

  const activeCase = useMemo(
    () => savedCases.find((c) => c.id === activeCaseId) || null,
    [savedCases, activeCaseId]
  );

  const activeCaseMeta: CaseExportMetadata = useMemo(
    () => ({
      caseName: activeCase?.caseName || 'Mashruuc Beerta',
      referenceNumber: activeCase?.referenceNumber || 'KIIS-REF-0001',
      caseDate: activeCase?.caseDate || new Date().toISOString().slice(0, 10),
      caseStatus: activeCase
        ? CASE_STATUS_METADATA[activeCase.status].labelSomali
        : 'Socda',
    }),
    [activeCase]
  );

  // Per-project Undo & Redo for Khariidad
  const activeUndoHistory = undoHistoriesByCaseId[activeCaseId];
  const canUndo = Boolean(activeUndoHistory && activeUndoHistory.past.length > 0);
  const canRedo = Boolean(activeUndoHistory && activeUndoHistory.future.length > 0);

  const handleUndo = useCallback(() => {
    const history = undoHistoriesByCaseId[activeCaseId];
    if (!history) return;
    const res = performUndo(history);
    if (!res.ok || !res.restoredState || res.restoredState.caseId !== activeCaseId) return;

    skipUndoPushRef.current = true;
    setUndoHistoriesByCaseId((prev) => ({
      ...prev,
      [activeCaseId]: res.nextHistory,
    }));
    setHeirsInput(res.restoredState.heirsInput);
    setAssets(res.restoredState.assets);
    setDeductions(res.restoredState.deductions);
    setCurrency(res.restoredState.currency);
    setSubdivisionState(res.restoredState.subdivisionState);

    showToast(
      `Dib Waa Loo Celiyey · ${activeCaseMeta.referenceNumber}`,
      'Tallaabadii u dambaysay ee khariidadda dib ayaa loo soo celiyey.'
    );
  }, [activeCaseId, activeCaseMeta.referenceNumber, showToast, undoHistoriesByCaseId]);

  const handleRedo = useCallback(() => {
    const history = undoHistoriesByCaseId[activeCaseId];
    if (!history) return;
    const res = performRedo(history);
    if (!res.ok || !res.restoredState || res.restoredState.caseId !== activeCaseId) return;

    skipUndoPushRef.current = true;
    setUndoHistoriesByCaseId((prev) => ({
      ...prev,
      [activeCaseId]: res.nextHistory,
    }));
    setHeirsInput(res.restoredState.heirsInput);
    setAssets(res.restoredState.assets);
    setDeductions(res.restoredState.deductions);
    setCurrency(res.restoredState.currency);
    setSubdivisionState(res.restoredState.subdivisionState);

    showToast(
      `Horay Waa Loo Celiyey · ${activeCaseMeta.referenceNumber}`,
      'Isbeddelkii khariidadda dib ayaa loo fuliyey.'
    );
  }, [activeCaseId, activeCaseMeta.referenceNumber, showToast, undoHistoriesByCaseId]);

  // Global keyboard shortcuts for Undo/Redo while on Khariidad
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeDestination !== 'khariidad') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (canUndo) {
          e.preventDefault();
          handleUndo();
        }
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        if (canRedo) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDestination, canRedo, canUndo, handleRedo, handleUndo]);

  // Helper: load a saved project into active workspace state without forcing a destination switch
  const loadProjectStateOnly = useCallback(
    (sc: SavedInheritanceCase) => {
      const isolatedSnap = hydrateCaseSubdivisionSnapshot(
        sc.landSubdivisionSnapshot,
        sc.hasMapGeometry
      );
      const nextHeirs = JSON.parse(JSON.stringify(sc.heirsInput)) as HeirsInput;
      const nextAssets = JSON.parse(JSON.stringify(sc.assets)) as EstateAssetItem[];
      const nextDeductions = JSON.parse(JSON.stringify(sc.deductions)) as EstateDeductionItem[];
      const nextCurrency: Currency = sc.currency || currency;

      skipUndoPushRef.current = true;
      setUndoHistoriesByCaseId((prev) => {
        if (prev[sc.id]) return prev;
        return {
          ...prev,
          [sc.id]: createUndoRedoHistory(
            {
              caseId: sc.id,
              heirsInput: nextHeirs,
              assets: nextAssets,
              deductions: nextDeductions,
              currency: nextCurrency,
              subdivisionState: isolatedSnap,
            },
            'Furitaanka Mashruuca'
          ),
        };
      });

      setActiveCaseId(sc.id);
      setHeirsInput(nextHeirs);
      setAssets(nextAssets);
      setDeductions(nextDeductions);
      setCurrency(nextCurrency);
      setSubdivisionState(isolatedSnap);
    },
    [currency]
  );

  // Switch cleanly to a saved geographic project and open KHARIIDAD (preserves multi-selected co-visible designs)
  const handleSelectSavedCase = useCallback(
    (sc: SavedInheritanceCase) => {
      loadProjectStateOnly(sc);
      setSavedCases((prev) =>
        prev.map((c) => (c.id === sc.id ? { ...c, visibleOnMap: true } : c))
      );
      setActiveDestination('khariidad');
      showToast(
        `Khariidad La Furay · ${sc.referenceNumber}`,
        `Waxaa la furay "${sc.caseName}" (${sc.hasMapGeometry ? 'Khariidad leh' : 'Bilaa khariidad'}).`
      );
    },
    [loadProjectStateOnly, showToast]
  );

  const handleToggleProjectVisibleOnMap = useCallback(
    (projectId: string, nextVisible?: boolean) => {
      const target = savedCases.find((c) => c.id === projectId);
      if (!target) return;
      const resolvedNext =
        typeof nextVisible === 'boolean'
          ? nextVisible
          : !isCaseVisibleOnMap(target, activeCaseId);

      setSavedCases((prev) =>
        prev.map((c) => {
          if (c.id === projectId) {
            return { ...c, visibleOnMap: resolvedNext };
          }
          if (typeof c.visibleOnMap !== 'boolean') {
            return { ...c, visibleOnMap: isCaseVisibleOnMap(c, activeCaseId) };
          }
          return c;
        })
      );

      showToast(
        resolvedNext ? 'Khariidadda Waa Lagu Daray' : 'Khariidadda Waa Laga Qariyey',
        resolvedNext
          ? `"${target.caseName}" hadda wuxuu ka muuqanayaa qaybta Khariidadda.`
          : `"${target.caseName}" hadda kama muuqdo qaybta Khariidadda.`
      );
    },
    [activeCaseId, savedCases, showToast]
  );

  const handleSetProjectsVisibleOnMap = useCallback(
    (projectIds: string[], visible: boolean) => {
      const idSet = new Set(projectIds);
      setSavedCases((prev) =>
        prev.map((c) => {
          if (idSet.has(c.id)) {
            return { ...c, visibleOnMap: visible };
          }
          if (typeof c.visibleOnMap !== 'boolean') {
            return { ...c, visibleOnMap: isCaseVisibleOnMap(c, activeCaseId) };
          }
          return c;
        })
      );
      showToast(
        visible ? 'Nashqado Badan Waa La Daaray' : 'Khariidadda Waa La Nadiifiyey',
        visible
          ? `${projectIds.length} nashqadood ayaa loo daaray inay ka wada muuqdaan Khariidadda.`
          : 'Dhammaan nashqadaha la doortay waa laga qariyey Khariidadda.'
      );
    },
    [activeCaseId, showToast]
  );

  const handleOpenProjectByIdOnMap = useCallback(
    (projectId: string) => {
      const found = savedCases.find((c) => c.id === projectId);
      if (found) handleSelectSavedCase(found);
    },
    [handleSelectSavedCase, savedCases]
  );

  const handleOpenProjectInPrintLayout = useCallback(
    (projectId: string, layoutId?: string) => {
      const found = savedCases.find((c) => c.id === projectId);
      if (found && found.id !== activeCaseId) {
        loadProjectStateOnly(found);
      }
      setPendingOpenLayoutId(layoutId || null);
      setActiveDestination('print_layout');
    },
    [activeCaseId, loadProjectStateOnly, savedCases]
  );

  // Create new geographic project from Kayd
  const handleOpenCreateNewProjectDialog = useCallback(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    setNewProjName(`Mashruuc Beerta #${savedCases.length + 1}`);
    setNewProjRef(generateUniqueCaseReference(savedCases, todayStr));
    setNewProjDesc('');
    setIsNewProjectModalOpen(true);
  }, [savedCases]);

  const handleSubmitCreateNewProject = (e: React.FormEvent) => {
    e.preventDefault();
    const todayStr = new Date().toISOString().slice(0, 10);
    const created = createNewManagedCase({
      caseName: newProjName.trim() || `Mashruuc Beerta #${savedCases.length + 1}`,
      referenceNumber:
        newProjRef.trim() || generateUniqueCaseReference(savedCases, todayStr),
      caseDate: todayStr,
      description: newProjDesc.trim(),
      status: 'cusub',
      deceasedName: '',
      currency,
      existingCases: savedCases,
      explicitlyConfirmedSubdivision: null,
    });
    if (created.ok === false) {
      showToast('Lama Abuurin Mashruuca', created.errorSomali);
      return;
    }

    const rec = created.caseRecord;
    const isolatedSub = hydrateCaseSubdivisionSnapshot(
      rec.landSubdivisionSnapshot,
      rec.hasMapGeometry
    );
    const nextHeirs = JSON.parse(JSON.stringify(rec.heirsInput)) as HeirsInput;
    const nextAssets = JSON.parse(JSON.stringify(rec.assets)) as EstateAssetItem[];
    const nextDeductions = JSON.parse(JSON.stringify(rec.deductions)) as EstateDeductionItem[];

    skipUndoPushRef.current = true;
    setUndoHistoriesByCaseId((prev) => ({
      ...prev,
      [rec.id]: createUndoRedoHistory(
        {
          caseId: rec.id,
          heirsInput: nextHeirs,
          assets: nextAssets,
          deductions: nextDeductions,
          currency,
          subdivisionState: isolatedSub,
        },
        'Abuurista Mashruuca'
      ),
    }));

    setSavedCases((prev) => [rec, ...prev]);
    setActiveCaseId(rec.id);
    setHeirsInput(nextHeirs);
    setAssets(nextAssets);
    setDeductions(nextDeductions);
    setSubdivisionState(isolatedSub);
    setIsNewProjectModalOpen(false);
    setActiveDestination('khariidad');
    showToast(
      `Mashruuc Cusub · ${rec.referenceNumber}`,
      `"${rec.caseName}" waa la abuuray — ku soo shub GeoJSON/KML ama ka bilow khariidadda.`
    );
  };

  // Create and immediately open a new empty Project from Khariidad Project Management
  const handleCreateProjectFromMap = useCallback(
    (params: {
      caseName: string;
      description?: string;
    }): { ok: true; caseRecord: SavedInheritanceCase } | { ok: false; errorSomali: string } => {
      const todayStr = new Date().toISOString().slice(0, 10);
      const created = createNewManagedCase({
        caseName: params.caseName.trim() || `Mashruuc Beerta #${savedCases.length + 1}`,
        referenceNumber: generateUniqueCaseReference(savedCases, todayStr),
        caseDate: todayStr,
        description: params.description?.trim() || '',
        status: 'cusub',
        deceasedName: '',
        currency,
        existingCases: savedCases,
        explicitlyConfirmedSubdivision: null,
      });
      if (created.ok === false) {
        showToast('Lama Abuurin Mashruuca', created.errorSomali);
        return created;
      }

      const rec = created.caseRecord;
      const isolatedSub = createEmptyLandSubdivisionState();
      const nextHeirs = JSON.parse(JSON.stringify(rec.heirsInput)) as HeirsInput;
      const nextAssets = JSON.parse(JSON.stringify(rec.assets)) as EstateAssetItem[];
      const nextDeductions = JSON.parse(JSON.stringify(rec.deductions)) as EstateDeductionItem[];

      skipUndoPushRef.current = true;
      setUndoHistoriesByCaseId((prev) => ({
        ...prev,
        [rec.id]: createUndoRedoHistory(
          {
            caseId: rec.id,
            heirsInput: nextHeirs,
            assets: nextAssets,
            deductions: nextDeductions,
            currency,
            subdivisionState: isolatedSub,
          },
          'Abuurista Mashruuca'
        ),
      }));

      setSavedCases((prev) => [rec, ...prev]);
      setActiveCaseId(rec.id);
      setHeirsInput(nextHeirs);
      setAssets(nextAssets);
      setDeductions(nextDeductions);
      setSubdivisionState(isolatedSub);
      setActiveDestination('khariidad');
      showToast(
        `Project Cusub · ${rec.referenceNumber}`,
        `"${rec.caseName}" waa la abuuray waana la furay. Hadda ku soo geli xogta adoo adeegsanaya Import (+).`
      );
      return { ok: true, caseRecord: rec };
    },
    [currency, savedCases, showToast]
  );

  // Duplicate existing geographic project independently (no layout duplication)
  const handleDuplicateProject = useCallback(
    (projectId: string) => {
      const source = savedCases.find((c) => c.id === projectId);
      if (!source) return;
      const nowIso = new Date().toISOString();
      const todayStr = nowIso.slice(0, 10);
      const nextRef = generateUniqueCaseReference(savedCases, todayStr);
      const clonedSub = source.hasMapGeometry
        ? cloneSubdivisionStateIsolated(
            hydrateCaseSubdivisionSnapshot(source.landSubdivisionSnapshot, true)
          )
        : createEmptyLandSubdivisionState();

      const dupRecord: SavedInheritanceCase = {
        ...JSON.parse(JSON.stringify(source)),
        id: `case_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        caseName: `${source.caseName} (Nuqul)`,
        referenceNumber: nextRef,
        caseDate: todayStr,
        savedAt: nowIso,
        updatedAt: nowIso,
        landSubdivisionSnapshot: clonedSub,
        visibleOnMap: false,
        changeHistory: [
          {
            id: `chg_${Date.now()}_dup`,
            changedAt: nowIso,
            fieldSomali: 'Nuqul Mashruuc',
            previousValue: source.referenceNumber,
            newValue: nextRef,
            reason: `Nuqul madax-bannaan oo laga soo sameeyey ${source.caseName}`,
            caseStatus: source.status,
          },
        ],
      };

      setSavedCases((prev) => [dupRecord, ...prev]);
      showToast(
        `Nuqul La Sameeyey · ${nextRef}`,
        `Mashruuca "${dupRecord.caseName}" waa la nuqulay si madax-bannaan.`
      );
    },
    [savedCases, showToast]
  );

  // Rename / Edit project metadata from Kayd
  const handleRenameOrEditProject = useCallback(
    (
      projectId: string,
      updates: { caseName: string; description: string; status: CaseLifecycleStatus }
    ) => {
      const nowIso = new Date().toISOString();
      setSavedCases((prev) =>
        prev.map((c) =>
          c.id === projectId
            ? {
                ...c,
                caseName: updates.caseName,
                description: updates.description,
                status: updates.status,
                updatedAt: nowIso,
              }
            : c
        )
      );
      showToast('Waa La Cusbooneysiiyey', `Mashruuca "${updates.caseName}" waa la beddelay.`);
    },
    [showToast]
  );

  // Safe per-project delete (never touches other projects; cleans up only linked layouts)
  const handleDeleteSavedCase = useCallback(
    (id: string) => {
      setUndoHistoriesByCaseId((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });

      setAllPrintLayouts((prev) => deleteLayoutsForProject(prev, id));

      const remaining = savedCases.filter((c) => c.id !== id);
      if (remaining.length === 0) {
        const todayStr = new Date().toISOString().slice(0, 10);
        const fallback = createNewManagedCase({
          caseName: 'Mashruuc Beerta Cusub #1',
          referenceNumber: generateUniqueCaseReference([], todayStr),
          caseDate: todayStr,
          status: 'cusub',
          currency,
          existingCases: [],
          explicitlyConfirmedSubdivision: null,
        });
        if (fallback.ok) {
          const emptySub = createEmptyLandSubdivisionState();
          skipUndoPushRef.current = true;
          setUndoHistoriesByCaseId({
            [fallback.caseRecord.id]: createUndoRedoHistory(
              {
                caseId: fallback.caseRecord.id,
                heirsInput: JSON.parse(JSON.stringify(fallback.caseRecord.heirsInput)),
                assets: JSON.parse(JSON.stringify(fallback.caseRecord.assets)),
                deductions: JSON.parse(JSON.stringify(fallback.caseRecord.deductions)),
                currency,
                subdivisionState: emptySub,
              },
              'Bilowga Mashruuca'
            ),
          });
          setSavedCases([fallback.caseRecord]);
          setActiveCaseId(fallback.caseRecord.id);
          setHeirsInput(JSON.parse(JSON.stringify(fallback.caseRecord.heirsInput)));
          setAssets(JSON.parse(JSON.stringify(fallback.caseRecord.assets)));
          setDeductions(JSON.parse(JSON.stringify(fallback.caseRecord.deductions)));
          setSubdivisionState(emptySub);
        }
      } else {
        setSavedCases(remaining);
        if (id === activeCaseId) {
          const nextActive = remaining[0];
          const nextSub = hydrateCaseSubdivisionSnapshot(
            nextActive.landSubdivisionSnapshot,
            nextActive.hasMapGeometry
          );
          skipUndoPushRef.current = true;
          setActiveCaseId(nextActive.id);
          setHeirsInput(JSON.parse(JSON.stringify(nextActive.heirsInput)));
          setAssets(JSON.parse(JSON.stringify(nextActive.assets)));
          setDeductions(JSON.parse(JSON.stringify(nextActive.deductions)));
          if (nextActive.currency) setCurrency(nextActive.currency);
          setSubdivisionState(nextSub);
        }
      }
      showToast(
        'Mashruuca Waa La Tirtiray',
        'Mashruucii la doortay iyo layouts-kiisii si ammaan ah ayaa loo tirtiray.'
      );
    },
    [activeCaseId, currency, savedCases, showToast]
  );

  // Isolated Print Layout management from Kayd Details view (never deletes parent project)
  const handleDuplicateLayoutFromKayd = useCallback(
    (layoutId: string) => {
      setAllPrintLayouts((prev) => {
        const res = duplicatePrintLayout(prev, layoutId);
        return res ? res.nextLayouts : prev;
      });
      showToast('Layout Waa La Nuqulay', 'Nuqul cusub oo Print Layout ah waa la abuuray.');
    },
    [showToast]
  );

  const handleRenameLayoutFromKayd = useCallback(
    (layoutId: string, newName: string) => {
      setAllPrintLayouts((prev) => renamePrintLayout(prev, layoutId, newName));
      showToast('Magaca Waa La Beddelay', `Magaca layout-ka waxaa loo beddelay "${newName}".`);
    },
    [showToast]
  );

  const handleDeleteLayoutFromKayd = useCallback(
    (layoutId: string) => {
      setAllPrintLayouts((prev) => deletePrintLayout(prev, layoutId));
      showToast(
        'Layout Waa La Tirtiray',
        'Print Layout-ka oo keliya ayaa la tirtiray — khariidadda mashruucu waa badbaado.'
      );
    },
    [showToast]
  );

  // Validated Full App Backup Restore handler (Merge & Replace)
  const handleConfirmBackupRestore = (payload: {
    hydratedCases: SavedInheritanceCase[];
    activeCaseId: string;
    currency: Currency;
    preview: ValidatedBackupPreview;
    mode?: BackupRestoreMode;
  }) => {
    const restoreMode: BackupRestoreMode = payload.mode || 'replace';
    const nextSavedCases =
      restoreMode === 'merge'
        ? (() => {
            const byIdOrRef = new globalThis.Map<string, SavedInheritanceCase>();
            savedCases.forEach((existing) => byIdOrRef.set(existing.id, existing));
            payload.hydratedCases.forEach((incoming) => {
              const existingMatch = Array.from(byIdOrRef.values()).find(
                (ex) =>
                  ex.id === incoming.id ||
                  (ex.referenceNumber &&
                    incoming.referenceNumber &&
                    ex.referenceNumber.toLowerCase() === incoming.referenceNumber.toLowerCase())
              );
              if (existingMatch && existingMatch.id !== incoming.id) {
                byIdOrRef.delete(existingMatch.id);
              }
              byIdOrRef.set(incoming.id, incoming);
            });
            return Array.from(byIdOrRef.values());
          })()
        : payload.hydratedCases;

    const targetCase =
      nextSavedCases.find((c) => c.id === payload.activeCaseId) ||
      payload.hydratedCases[0] ||
      nextSavedCases[0];
    if (!targetCase) return;

    const restoredSub = hydrateCaseSubdivisionSnapshot(
      targetCase.landSubdivisionSnapshot,
      targetCase.hasMapGeometry
    );
    const nextHeirs = JSON.parse(JSON.stringify(targetCase.heirsInput)) as HeirsInput;
    const nextAssets = JSON.parse(JSON.stringify(targetCase.assets)) as EstateAssetItem[];
    const nextDeductions = JSON.parse(
      JSON.stringify(targetCase.deductions)
    ) as EstateDeductionItem[];
    const nextCurrency: Currency = targetCase.currency || payload.currency;

    skipUndoPushRef.current = true;
    setUndoHistoriesByCaseId((prev) => ({
      ...(restoreMode === 'merge' ? prev : {}),
      [targetCase.id]: createUndoRedoHistory(
        {
          caseId: targetCase.id,
          heirsInput: nextHeirs,
          assets: nextAssets,
          deductions: nextDeductions,
          currency: nextCurrency,
          subdivisionState: restoredSub,
        },
        'Soo-celinta Backup-ka'
      ),
    }));

    const normalizedRestoredCases = nextSavedCases.map((c) =>
      c.id === targetCase.id && typeof c.visibleOnMap !== 'boolean'
        ? { ...c, visibleOnMap: true }
        : c
    );
    setSavedCases(normalizedRestoredCases);
    setActiveCaseId(targetCase.id);
    setHeirsInput(nextHeirs);
    setAssets(nextAssets);
    setDeductions(nextDeductions);
    setCurrency(nextCurrency);
    setSubdivisionState(restoredSub);
    setActiveDestination('khariidad');

    showToast(
      restoreMode === 'merge' ? 'Mashaariicda Waa Lagu Biiriyey' : 'Backup-kii Waa La Soo Celiyey',
      `${payload.preview.casesCount} mashruuc ayaa la soo celiyey (${targetCase.referenceNumber}).`
    );
  };

  // GIS Workspace Upload & Sample Handlers
  const handleLoadSampleFarmForActiveCase = () => {
    setSubdivisionState((prev) => {
      const next = applyHtmlUseSample(prev);
      next.isLinkedToEstate = false;
      next.auditHistory = [
        createAuditEntry(
          'geojson_import',
          `Xogta tusaalaha (Beerta xuduudka + Block tusaale) ayaa lagu raray mashruuca ${activeCaseMeta.referenceNumber}.`
        ),
        ...(next.auditHistory || []).slice(0, 49),
      ];
      return next;
    });
    showToast(
      'Xogta Tusaalaha Waa La Furay',
      'Xuduudka beerta iyo block-ka tusaalaha waa la soo raray (48×90m Blocks & 18×24m Plots).'
    );
  };

  const handleHtmlGeoJsonSlotUpload = async (file: File, slot: HtmlGeoJsonSlot) => {
    if (!file) return;
    try {
      const normalized = await readAndNormalizeGisFile(file);
      if (normalized.ok === false) {
        showToast('Khalad Faylka GeoJSON / KML', normalized.errorSomali);
        return;
      }
      const parsed = normalized.rawJson;
      const fileName = normalized.fileName;
      const preview = applyHtmlGeoJsonSlotImport(subdivisionState, parsed, fileName, slot);
      if (preview.ok === false) {
        showToast('Khalad Faylka GeoJSON / KML', preview.errorSomali);
        return;
      }

      setSubdivisionState((prev) => {
        const applied = applyHtmlGeoJsonSlotImport(prev, parsed, fileName, slot);
        return applied.ok ? applied.nextState : prev;
      });

      const slotTitle =
        slot === 'B'
          ? 'Xuduudka Beerta Waa La Soo Geliyey'
          : slot === 'S'
          ? 'Block Tusaale Ah Waa La Soo Geliyey'
          : slot === 'W'
          ? 'Dooxyada Waa La Soo Geliyey'
          : slot === 'R'
          ? 'Waddada Magaalada Waa La Soo Geliyey'
          : 'Aag Gaar Ah Waa La Soo Geliyey';
      showToast(slotTitle, preview.summarySomali);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Khalad Faylka GIS';
      showToast(
        'Khalad Faylka GeoJSON / KML',
        `File-ka lama akhrin karo: ${msg}. Isticmaal GeoJSON (.geojson) ama KML (.kml/.kmz) sax ah.`
      );
    }
  };

  const handleSelectBoundaryIndex = (idx: number) => {
    setSubdivisionState((prev) => applyHtmlBoundarySelectionChange(prev, idx));
  };

  const handleSelectSampleIndex = (idx: number) => {
    setSubdivisionState((prev) => ({
      ...prev,
      prebuiltSubdivision: null,
      selectedSampleIndex: idx,
      approvalStatus: prev.approvalStatus === 'approved' ? 'under_review' : prev.approvalStatus,
    }));
  };

  const handleGeoJsonFilesUploadFromDashboard = async (files: File[]) => {
    if (!files || files.length === 0) return;

    try {
      const normalized = await readAndNormalizeGisFiles(files);
      if (normalized.ok === false) {
        showToast('Khalad Faylka GIS', normalized.errorSomali);
        return;
      }
      const sources = normalized.layers.map((item) => ({
        fileName: item.fileName,
        rawJson: item.rawJson,
      }));

      const isCoLocatedQgisOverlay =
        Boolean(subdivisionState.prebuiltSubdivision) &&
        files.every((f) => /^(01|02|03|05)[_-]|blocks|plots/i.test(f.name));

      if (!isCoLocatedQgisOverlay) {
        const batchRes = importSimultaneousFarmGeoJsonFiles(subdivisionState, sources);
        if (batchRes && !batchRes.isPrebuiltPackage) {
          setSubdivisionState((prev) => {
            const applied = importSimultaneousFarmGeoJsonFiles(prev, sources);
            return applied && !applied.isPrebuiltPackage ? applied.nextState : prev;
          });
          showToast('Faylasha GIS (GeoJSON/KML) Waa La Soo Geliyey', batchRes.summarySomali);
          return;
        }
      }

      const multiCheck = inspectMultipleGeoJsonUploads(sources);
      if (multiCheck.allItems.length === 0) {
        showToast(
          'GeoJSON Lama Akhrin Karo',
          'File-ka lama akhrin karo: Geometry ma jirto. Isticmaal GeoJSON sax ah.'
        );
        return;
      }

      const fileLabel =
        files.length === 1
          ? files[0].name
          : `${files[0].name} (+${files.length - 1} fayl)`;

      setSubdivisionState((prev) => {
        const merged = mergeCoLocatedPrebuiltLayers(
          prev.prebuiltSubdivision,
          prev.wadiItems,
          multiCheck
        );

        if (merged.mergedPrebuilt && merged.mergedPrebuilt.plots.length > 0) {
          const prebuilt = merged.mergedPrebuilt;
          const tempSub = computeLandSubdivision(null, null, prev.params, prebuilt);
          const nextBlockTiers: LandSubdivisionState['blockTiers'] = {};
          const nextPlotMeta: LandSubdivisionState['plotMetadata'] = {
            ...(merged.wasLayerMerged ? prev.plotMetadata : {}),
          };

          if (tempSub) {
            const carto = computeFarmCartographicReport(
              tempSub,
              merged.mergedWadiItems,
              prebuilt
            );
            if (carto) {
              Object.entries(carto.blockHeerById).forEach(([bid, heer]) => {
                nextBlockTiers[bid] =
                  heer === 3
                    ? 'tier_1_prime'
                    : heer === 2
                    ? 'tier_2_standard'
                    : 'tier_3_basic';
              });
              Object.values(carto.plotProfilesById).forEach((prof) => {
                if (prof.isDoox || prof.namedCategory) {
                  nextPlotMeta[prof.plotId] = {
                    ...(nextPlotMeta[prof.plotId] || {}),
                    plotId: prof.plotId,
                    blockId: prof.blockId,
                    wadiStatus: prof.isDoox ? 'cuts_through' : 'none',
                    siteQuality:
                      prof.blockHeer === 3
                        ? 'good'
                        : prof.blockHeer === 2
                        ? 'medium'
                        : 'poor',
                    ...(prof.namedCategory === 'Danguud'
                      ? {
                          isExcludedFromDivision: true,
                          excludedSpecialName: 'Danguud',
                        }
                      : prof.namedCategory
                      ? {
                          parcelNumberOrName: prof.namedCategory,
                        }
                      : {}),
                  };
                }
              });
            }
          }

          const nextBoundaryItems = multiCheck.boundaryItem
            ? [multiCheck.boundaryItem]
            : prev.boundaryItems.length > 0 && merged.wasLayerMerged
            ? prev.boundaryItems
            : multiCheck.allItems;

          return {
            ...prev,
            prebuiltSubdivision: prebuilt,
            boundaryItems: nextBoundaryItems,
            wadiItems: merged.mergedWadiItems,
            boundaryFileName: `${prebuilt.sourceFileName} (${prebuilt.plots.length} Plots · ${prebuilt.blocks.length} Blocks)`,
            selectedBoundaryIndex: 0,
            blockTiers:
              Object.keys(nextBlockTiers).length > 0 ? nextBlockTiers : prev.blockTiers,
            plotMetadata: nextPlotMeta,
            manualPlotHeirOverrides: merged.wasLayerMerged
              ? prev.manualPlotHeirOverrides
              : {},
            approvalStatus: 'draft_proposal',
            auditHistory: [
              createAuditEntry(
                'geojson_import',
                `GeoJSON waa la soo galiyey (${fileLabel}): ${prebuilt.plots.length} Plot, ${prebuilt.blocks.length} Block${
                  multiCheck.wasReprojectedFromUtm ? ' [EPSG:32638 -> WGS84]' : ''
                }.`
              ),
              ...(prev.auditHistory || []).slice(0, 49),
            ],
          };
        }

        const htmlFallback = applyHtmlGeoJsonSlotImport(
          prev,
          sources[0].rawJson,
          fileLabel,
          'B'
        );
        return htmlFallback.ok ? htmlFallback.nextState : prev;
      });

      showToast(
        'Khariidadda GeoJSON Waa La Furay',
        multiCheck.prebuiltSubdivision
          ? `${multiCheck.prebuiltSubdivision.plots.length} Plot & ${multiCheck.prebuiltSubdivision.blocks.length} Block (${multiCheck.detectedCrs}) si sax ah ayaa loo furay.`
          : `Lakabka "${fileLabel}" si guul leh ayaa loogu daray khariidadda.`
      );
    } catch {
      showToast(
        'Khalad Faylka GeoJSON',
        'Faylka lama akhrin karo — hubi inuu yahay GeoJSON sax ah.'
      );
    }
  };

  const handleQuickGeoJsonUploadFromDashboard = (file: File) => {
    void handleHtmlGeoJsonSlotUpload(file, 'B');
  };

  const unifiedFarmMetrics = useMemo(
    () => computeUnifiedFarmMetrics(subdivisionState, subdivisionResult, currentHasMap),
    [subdivisionState, subdivisionResult, currentHasMap]
  );
  const currentPlotsCount = unifiedFarmMetrics.fullPlotsCount;
  const currentHalfPlotsCount = unifiedFarmMetrics.halfPlotsCount;

  const sectionTitle =
    activeDestination === 'khariidad'
      ? 'Khariidadda Beerta'
      : activeDestination === 'print_layout'
      ? 'Print Layout Designer'
      : 'Kaydka Khariidadaha';

  const sectionSubtitle =
    activeDestination === 'khariidad'
      ? 'Blocks, Plots, Xuduudaha & Cabbirka'
      : activeDestination === 'print_layout'
      ? 'WYSIWYG Cartographic Document Studio'
      : `${savedCases.length} Mashruuc · ${allPrintLayouts.length} Layout`;

  if (showWelcomeSplash) {
    return (
      <WelcomeSplashView
        savedCasesCount={savedCases.length}
        plotsCount={currentPlotsCount}
        onStart={() => handleDismissWelcomeSplash('khariidad')}
        onOpenPrintLayout={() => handleDismissWelcomeSplash('print_layout')}
      />
    );
  }

  return (
    <div
      className={`w-full min-w-0 max-w-full min-h-screen bg-[#060d18] text-[#e8eef7] flex flex-col ${
        isApkMobileMode ? '' : 'lg:flex-row '
      }font-sans selection:bg-[#22c55e]/30 overflow-x-clip`}
    >
      {/* OFFLINE STATUS BANNER */}
      <OfflineIndicator />

      {/* TOAST NOTIFICATION (Dark Navy & Emerald) */}
      {notification && (
        <div
          className={`fixed top-16 ${
            isApkMobileMode ? '' : 'lg:top-5 '
          }right-4 z-[1200] max-w-sm w-[calc(100%-2rem)] bg-[#111b2e] border border-[#223250] rounded-2xl shadow-2xl p-3.5 flex items-start gap-3 no-print`}
        >
          <div className="w-8 h-8 rounded-xl bg-[#22c55e]/15 text-[#22c55e] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="text-xs font-bold text-[#e8eef7]">{notification.title}</h4>
            <p className="text-xs text-[#a9b8d0] mt-0.5 leading-relaxed">{notification.message}</p>
          </div>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="text-[#a9b8d0] hover:text-[#e8eef7] p-1 cursor-pointer"
            aria-label="Xidh ogeysiiska"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SLIDE-OVER MOBILE DRAWER + DESKTOP RAIL (ONLY 3 DESTINATIONS) */}
      <NavigationDrawer
        isOpen={isDrawerOpen}
        activeDestination={activeDestination}
        activeCase={activeCase}
        savedCasesCount={savedCases.length}
        printLayoutsCount={allPrintLayouts.length}
        currentPlotsCount={currentPlotsCount}
        currentHalfPlotsCount={currentHalfPlotsCount}
        currentBoundaryAreaSqM={unifiedFarmMetrics.boundaryAreaSqM}
        currentAllPlotsAreaSqM={unifiedFarmMetrics.allPlotsAreaSqM}
        currentHasMap={currentHasMap}
        onClose={() => setIsDrawerOpen(false)}
        onSelectDestination={(dest) => {
          if (dest !== 'print_layout') setPendingOpenLayoutId(null);
          setActiveDestination(dest);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenQuickCasesModal={() => setIsSavedCasesOpen(true)}
        onOpenBackupRestoreModal={() => setIsBackupRestoreOpen(true)}
        onOpenWelcomeSplash={() => setShowWelcomeSplash(true)}
        isApkMobileMode={isApkMobileMode}
      />

      {/* MAIN WORKSPACE COLUMN */}
      <div className="flex-1 flex flex-col min-w-0">
        <MobileTopAppBar
          activeDestination={activeDestination}
          sectionTitle={sectionTitle}
          sectionSubtitle={sectionSubtitle}
          caseReference={activeCaseMeta.referenceNumber}
          canUndo={canUndo}
          canRedo={canRedo}
          undoLabel={activeUndoHistory?.present.actionLabelSomali}
          redoLabel={activeUndoHistory?.future[0]?.actionLabelSomali}
          onOpenDrawer={() => setIsDrawerOpen(true)}
          onOpenWelcomeSplash={() => setShowWelcomeSplash(true)}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onOpenBackupRestore={() => setIsBackupRestoreOpen(true)}
          onOpenPrintLayout={() => {
            setPendingOpenLayoutId(null);
            setActiveDestination('print_layout');
          }}
          isApkMobileMode={isApkMobileMode}
        />

        {/* MAIN CONTENT AREA */}
        <main
          className={
            activeDestination === 'khariidad'
              ? isApkMobileMode
                ? 'flex-1 w-full min-w-0 max-w-full relative pb-16'
                : 'flex-1 w-full min-w-0 max-w-full relative pb-16 lg:pb-0'
              : activeDestination === 'print_layout'
              ? 'flex-1 w-full min-w-0 max-w-full relative overflow-hidden'
              : isApkMobileMode
              ? 'flex-1 w-full min-w-0 max-w-3xl mx-auto px-3 py-3 pb-24'
              : 'flex-1 w-full min-w-0 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-5 pb-24 lg:pb-10'
          }
        >
          {/* SECTION 1: KHARIIDAD — MAIN GIS WORKSPACE */}
          {activeDestination === 'khariidad' && (
            <InteractiveGisMapDashboard
              activeCaseId={activeCaseId}
              activeCaseIds={activeCaseIds}
              activeCase={activeCase}
              currentHasMap={currentHasMap}
              subdivisionState={subdivisionState}
              subdivisionResult={subdivisionResult}
              fairAllocation={fairLandAllocation}
              savedCases={savedCases}
              selectedTargetScope={selectedTargetScope}
              onSelectTargetScope={setSelectedTargetScope}
              onSelectSavedCase={handleSelectSavedCase}
              onToggleProjectMapVisibility={handleToggleProjectVisibleOnMap}
              onToggleProjectActive={handleToggleProjectActive}
              onCreateProject={handleCreateProjectFromMap}
              onLoadSampleFarmForActiveCase={handleLoadSampleFarmForActiveCase}
              onUploadGeoJsonFile={handleQuickGeoJsonUploadFromDashboard}
              onUploadGeoJsonFiles={handleGeoJsonFilesUploadFromDashboard}
              onUploadHtmlGeoJsonSlot={handleHtmlGeoJsonSlotUpload}
              onSelectBoundaryIndex={handleSelectBoundaryIndex}
              onSelectSampleIndex={handleSelectSampleIndex}
              onUpdateSubdivisionState={setSubdivisionState}
              onOpenPrintLayout={() => {
                setPendingOpenLayoutId(null);
                setActiveDestination('print_layout');
              }}
              hasExternalOverlayOpen={Boolean(
                isDrawerOpen || isBackupRestoreOpen || isSavedCasesOpen || isNewProjectModalOpen
              )}
              canUndo={canUndo}
              onUndo={handleUndo}
              onNotify={showToast}
            />
          )}

          {/* SECTION 2: PRINT LAYOUT — WYSIWYG QGIS-INSPIRED CARTOGRAPHIC DESIGNER */}
          {activeDestination === 'print_layout' && (
            <PrintLayoutDesignerView
              activeCaseId={activeCaseId}
              activeCaseIds={activeCaseIds}
              savedCases={savedCases}
              liveSubdivisionState={subdivisionState}
              liveSubdivisionResult={subdivisionResult}
              allPrintLayouts={allPrintLayouts}
              initialLayoutIdToOpen={pendingOpenLayoutId}
              onUpdateAllPrintLayouts={handleUpdateAllPrintLayouts}
              onNotify={showToast}
              isApkMobileMode={isApkMobileMode}
            />
          )}

          {/* SECTION 3: KAYD — CENTRALIZED SAVED MAPS & LAYOUTS LIBRARY */}
          {activeDestination === 'kayd' && (
            <KaydSavedMapsView
              savedCases={savedCases}
              activeCaseId={activeCaseId}
              liveSubdivisionState={subdivisionState}
              liveSubdivisionResult={subdivisionResult}
              allPrintLayouts={allPrintLayouts}
              onOpenProjectOnMap={handleOpenProjectByIdOnMap}
              onOpenProjectInPrintLayout={handleOpenProjectInPrintLayout}
              onToggleProjectMapVisibility={handleToggleProjectVisibleOnMap}
              onSetProjectsMapVisibility={handleSetProjectsVisibleOnMap}
              onCreateNewProject={handleOpenCreateNewProjectDialog}
              onDuplicateProject={handleDuplicateProject}
              onRenameOrEditProject={handleRenameOrEditProject}
              onDeleteProject={handleDeleteSavedCase}
              onDuplicateLayout={handleDuplicateLayoutFromKayd}
              onRenameLayout={handleRenameLayoutFromKayd}
              onDeleteLayout={handleDeleteLayoutFromKayd}
              onOpenBackupRestore={() => setIsBackupRestoreOpen(true)}
              onNotify={showToast}
            />
          )}
        </main>
      </div>


      {/* CREATE NEW GEOGRAPHIC PROJECT MODAL */}
      {isNewProjectModalOpen && (
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs no-print"
          onClick={() => setIsNewProjectModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmitCreateNewProject}
            className="w-full max-w-md bg-[#0B1220] border border-[#243449] rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#22c55e]/15 text-[#22c55e] flex items-center justify-center">
                  <FolderPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#e8eef7]">
                    Abuur Mashruuc Khariidad Cusub
                  </h3>
                  <p className="text-[11px] text-[#a9b8d0]">
                    Mashruuc madax-bannaan oo leh kayd u gaar ah
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewProjectModalOpen(false)}
                className="p-1.5 text-[#a9b8d0] hover:text-white cursor-pointer"
                aria-label="Xidh"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-[#a9b8d0] mb-1">
                  Magaca Mashruuca / Beerta
                </label>
                <input
                  type="text"
                  required
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="Tusaale: Beerta Waqooyi — Hargeysa"
                  className="w-full h-10 bg-[#111b2e] border border-[#223250] focus:border-[#22c55e] rounded-xl px-3 text-xs font-semibold text-[#e8eef7] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#a9b8d0] mb-1">
                  Tixraaca Mashruuca (Reference No.)
                </label>
                <input
                  type="text"
                  required
                  value={newProjRef}
                  onChange={(e) => setNewProjRef(e.target.value)}
                  className="w-full h-10 bg-[#111b2e] border border-[#223250] focus:border-[#22c55e] rounded-xl px-3 text-xs font-mono-numbers font-bold text-[#22c55e] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#a9b8d0] mb-1">
                  Faahfaahin Kooban (Ikhtiyaari)
                </label>
                <textarea
                  rows={2}
                  value={newProjDesc}
                  onChange={(e) => setNewProjDesc(e.target.value)}
                  placeholder="Goobta, cabbirka ama xusuus-qor..."
                  className="w-full bg-[#111b2e] border border-[#223250] focus:border-[#22c55e] rounded-xl p-2.5 text-xs text-[#e8eef7] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsNewProjectModalOpen(false)}
                className="h-10 px-4 rounded-xl bg-[#111b2e] border border-[#223250] text-xs font-bold text-[#a9b8d0] hover:text-white cursor-pointer"
              >
                Jooji
              </button>
              <button
                type="submit"
                className="h-10 px-4 rounded-xl bg-[#22c55e] hover:bg-[#16a34a] text-[#060d18] text-xs font-extrabold cursor-pointer"
              >
                Abuur & Fur Khariidadda
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SHARED GOOGLE DRIVE BACKUP & PROJECT SWITCHER MODALS */}
      <BackupRestoreModal
        isOpen={isBackupRestoreOpen}
        savedCases={savedCases}
        activeCaseId={activeCaseId}
        currency={currency}
        onClose={() => setIsBackupRestoreOpen(false)}
        onConfirmRestore={handleConfirmBackupRestore}
      />

      <SavedCasesModal
        isOpen={isSavedCasesOpen}
        onClose={() => setIsSavedCasesOpen(false)}
        savedCases={savedCases}
        activeCaseId={activeCaseId}
        onSelectCase={handleSelectSavedCase}
        onDeleteCase={handleDeleteSavedCase}
        onOpenCaseManager={() => {
          setIsSavedCasesOpen(false);
          setActiveDestination('kayd');
        }}
        onOpenCloudBackup={() => setIsBackupRestoreOpen(true)}
        currency={currency}
      />
    </div>
  );
}
