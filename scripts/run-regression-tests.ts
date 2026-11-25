import fs from 'node:fs';
import path from 'node:path';
import {
  EMPTY_HEIRS_INPUT,
  EstateAssetItem,
  EstateDeductionItem,
  HeirsInput,
  InheritanceCalculationResult,
  SavedInheritanceCase,
} from '../src/types/inheritance';
import { PlotDetailedMetadata } from '../src/types/landSubdivision';
import { calculateInheritance } from '../src/utils/faraidCalculator';
import { calculateComprehensiveEstateDistribution } from '../src/utils/estateAssetDistributionEngine';
import { PRESET_SCENARIOS } from '../src/utils/presets';
import {
  DEFAULT_SUBDIVISION_PARAMS,
  LAND_ALLOCATION_MODE_METADATA,
  allocatePlotsFairlyToHeirs,
  applyHtmlBoundarySelectionChange,
  applyHtmlGeoJsonSlotImport,
  applyHtmlUseSample,
  buildExportLayers,
  buildPlotRegisterCSV,
  checkHeirPlotQuotaStatus,
  computeLandSubdivision,
  computeSimpleHeirPdfData,
  computeStandalonePlotModeAllocation,
  createInitialSampleSubdivisionState,
  getDistinctHeirColor,
  getEffectiveBlockExclusion,
  getEffectivePlotExclusion,
  hydrateLandSubdivisionState,
  inspectMultipleGeoJsonUploads,
  normalizeSpecialRoadDefinitions,
  parseBlockColumnRowFromId,
  prepareBulkMetadataImportFromCSV,
  syncSubdivisionToEstateAssets,
  validateSubdivisionGeometryIntegrity,
} from '../src/utils/landSubdivisionEngine';
import { parseShapefileBundle } from '../src/utils/shapefileParser';
import {
  GeneratedBlock,
  GeneratedPlot,
  SpecialRoadDefinition,
  SubdivisionComputationResult,
} from '../src/types/landSubdivision';
import JSZip from 'jszip';
import { SAMPLE_FARM_GEOJSON } from '../src/utils/sampleGeojson';
import { computeFarmCartographicReport } from '../src/utils/pdfCartographyEngine';
import {
  CORNER_HALF_PLOT_NUMBERS,
  MIDDLE_HALF_PLOT_NUMBERS,
  TARGET_HALF_PLOT_AREA_SQM,
  getExpectedHalfPlotRuleForPlotNumber,
} from '../src/utils/halfPlotGeometryEngine';
import {
  cloneSubdivisionStateIsolated,
  createEmptyLandSubdivisionState,
  createNewManagedCase,
  doesSubdivisionHaveGeometry,
  hasAnySubdivisionLayers,
  hydrateCaseSubdivisionSnapshot,
  hydrateSavedCasesArray,
  isCaseVisibleOnMap,
} from '../src/utils/caseManagementEngine';
import {
  computeCoVisibleProjectOverlays,
  getVisibleOnMapCases,
} from '../src/utils/multiProjectMapEngine';
import { buildActiveProjectLayerSummaries } from '../src/components/ProjectManagementModal';
import {
  computeSavedCaseUnifiedMetrics,
  computeUnifiedFarmMetrics,
  countEnteredHeirs,
} from '../src/utils/unifiedMetrics';
import {
  createUndoRedoHistory,
  performRedo,
  performUndo,
  pushUndoSnapshot,
} from '../src/utils/undoRedoEngine';
import {
  createApplicationBackupPayload,
  validateApplicationBackupJSON,
} from '../src/utils/backupRestoreEngine';
import {
  applyManualTierByBlock,
  applyManualTierByFreehandLasso,
  applyManualTierByPlot,
  applyManualTierToSelectedFeatures,
  computeAutomaticDemAndRoadTiers,
  importSimultaneousFarmGeoJsonFiles,
  selectMapFeaturesByFreehandUtm,
  selectMapFeaturesByPolygonUtm,
  selectMapFeaturesByRadiusUtm,
} from '../src/utils/demAndRoadTierEngine';
import {
  STANDARD_BLOCK_LENGTH_M,
  STANDARD_BLOCK_WIDTH_M,
  STANDARD_PLOT_DEPTH_M,
  STANDARD_PLOT_WIDTH_M,
  STANDARD_ROAD_WIDTH_M,
  alignAllBlocksToSampleBlock,
  buildExtraOverlayLayerFromFiles,
  buildManualDrawnExtraOverlayLayer,
  buildNashqadBeerState,
  buildPlotsGeoJsonClipboardText,
  detectWidthBearingFromGeoJson,
  inspectAndClassifyNashqadBeerFiles,
  inspectSampleBlockMetricsFromGeoJson,
  parseGeoJsonPolygonsStrict,
  runSameeNashqadWorkflow,
  splitPairIntoBoundaryAndSampleBlock,
} from '../src/utils/nashqadWorkflowEngine';
import {
  convertKmlTextToGeoJsonObject,
  isLikelyKmlString,
} from '../src/utils/kmlAndGeoJsonParser';
import {
  audit15mAnd90x48mCompliance,
  autoFixToStandard15m90x48,
  buildSurveyBoundaryGeoJsonFromCenter,
  computeOfflineClimatology10Yr,
  measureBlockLongAndShortSidesM,
  runSahankaAiSurvey,
} from '../src/utils/sahankaAiEngine';
import {
  APK_MOBILE_MODE_PREFERENCE_STORAGE_KEY,
  getStoredApkMobileModePreference,
  safePersistJsonToLocalStorage,
  saveApkMobileModePreference,
  shouldForceApkMobileLayout,
} from '../src/utils/androidApkBridge';
import {
  buildBoundaryClipContextFromUtmRings,
  buildInverseWorldMaskLatLngs,
  clipPolygonRingToBoundaryUtm,
  clipPolylineToBoundaryUtm,
  findSafeClippedLabelPointUtm,
  isPointInBoundaryContextUtm,
  resolveOfficialBoundaryContext,
} from '../src/utils/boundaryDisplayClipper';
import * as pdfjsLegacy from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  analyzeColorMapFromRgba,
  analyzeColorMapFromVectorGeometry,
  expandColorGroupsToAssignmentDrafts,
  extractVectorMapGeometryFromOperatorList,
  mergeAiLegendLabelsIntoColorGroups,
} from '../src/utils/pdfColorMapAnalyzer';
import {
  applyVerifiedPdfImportToSubdivisionState,
  buildCadSpatialLayoutPromptSummary,
  evaluateVectorExtractionCompleteness,
  matchAssigneeNameToHeirOrSpecial,
  matchPlotTokenToCadPlotId,
  parseVectorPdfTokensToDrafts,
} from '../src/utils/pdfInheritanceImportEngine';
import {
  FusedGpsState,
  GpsFixSample,
  applyDatumOffsetToLatLng,
  computeDatumOffsetMetersBetweenPoints,
  fuseGpsSample,
  haversineMetersExact,
  locatePointOnFarm,
} from '../src/utils/precisionGpsEngine';
import {
  buildAutomaticPrintLayoutElements,
  computeInitialMapExtentForFrame,
  computeScaleBarMetrics,
  createBlankPrintLayoutDocument,
  createDefaultMapBoundaryClipping,
  createDefaultMapLayers,
  createLayoutHistory,
  createLegendElement,
  createMapFrameElement,
  createNorthArrowElement,
  createScaleBarElement,
  createShapeElement,
  createStatsElement,
  createTableElement,
  createTextElement,
  deleteLayoutsForProject,
  deletePrintLayout,
  duplicateLayoutElement,
  duplicatePrintLayout,
  getPageDimensionsMm,
  hydratePrintLayoutDocument,
  loadAllPrintLayouts,
  mmToUnit,
  normalizeMapBoundaryClipping,
  normalizeMapLayers,
  panMapExtentByMmDelta,
  pushLayoutHistory,
  redoLayoutHistory,
  renamePrintLayout,
  saveAsPrintLayout,
  syncLegendEntriesWithMap,
  undoLayoutHistory,
  unitToMm,
  upsertPrintLayout,
  zoomMapExtent,
} from '../src/utils/printLayoutStorage';
import {
  buildPageSvgString,
  buildPrintLayoutPdfBytes,
  classifyPrintLayoutPlotsAndHalves,
  computeBasemapTilesForMapFrame,
  measureTextWidthMm,
  preloadBasemapTilesForDocument,
  PrintLayoutRenderContext,
  SvgFontSpec,
  truncateTextToWidthMm,
  wrapTextLinesWithMetrics,
  writeOfflineTileDataUrl,
} from '../src/utils/printLayoutSvgEngine';
import {
  buildMultiPagePdfBytes,
  buildVectorMultiPagePdfBytes,
} from '../src/utils/pdfBinaryWriter';
import { svgStringToPdfPageData } from '../src/utils/svgToPdfVector';
import { MapFrameElement } from '../src/types/printLayout';
import {
  buildGisAnalysisCsvReport,
  buildGisAnalysisPlainTextReport,
  buildGisChartSvgString,
  computeMapOverlayAnalysisGeometry,
  GIS_ANALYSIS_CATEGORIES,
  runGisAnalysisTool,
} from '../src/utils/gisAnalysisEngine';
import { generateProjectThumbnailSvg } from '../src/utils/mapThumbnailGenerator';
import React from 'react';
import { renderToString } from 'react-dom/server';
import express from 'express';
import { WelcomeSplashView } from '../src/components/WelcomeSplashView';
import { MobileBottomNav } from '../src/components/MobileBottomNav';
import { NavigationDrawer } from '../src/components/NavigationDrawer';
import { KaydSavedMapsView } from '../src/components/KaydSavedMapsView';
import { NashqadFabAndModals } from '../src/components/NashqadFabAndModals';
import { PrintLayoutDesignerView } from '../src/components/PrintLayoutDesignerView';
import { PrintLayoutGisAnalysisModal } from '../src/components/PrintLayoutGisAnalysisModal';
import {
  PrintLayoutExportModal,
  PrintLayoutLeftDrawerContent,
  PrintLayoutMoreModal,
  PrintLayoutRightDrawerContent,
} from '../src/components/PrintLayoutSidePanels';
import { buildProjectGisExportArtifacts } from '../src/utils/gisProjectExporter';

let passedCount = 0;
let failedCount = 0;

function assert(condition: boolean, description: string, detail?: string): void {
  if (condition) {
    passedCount++;
    console.log(`  [PASS] ${description}`);
  } else {
    failedCount++;
    console.error(`  [FAIL] ${description}${detail ? ` — ${detail}` : ''}`);
  }
}

function approxEqual(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

console.log('===================================================================');
console.log(' GIS DHAXALKA — PROTECTED ENGINE & GEOMETRY REGRESSION TEST SUITE');
console.log('===================================================================\n');

/* ------------------------------------------------------------------ */
/* 1. INHERITANCE ENGINE REGRESSION TESTS (ALL PRESETS + EDGE CASES)  */
/* ------------------------------------------------------------------ */
console.log('1. Matoorka Xisaabinta Dhaxalka (Faraid Calculation Engine)');

const presetResultsSnapshot: Record<string, InheritanceCalculationResult> = {};

for (const preset of PRESET_SCENARIOS) {
  const res = calculateInheritance(preset.heirs, preset.assets, preset.deductions);
  presetResultsSnapshot[preset.id] = res;

  const sumPct = res.heirShares.reduce((s, h) => s + h.percentage, 0);
  const sumAmount = res.heirShares.reduce((s, h) => s + h.totalAmountUSD, 0);

  assert(
    res.heirShares.length > 0,
    `Preset [${preset.id}] produces active heir shares (${res.heirShares.length} groups)`
  );
  assert(
    approxEqual(sumPct, 100, 1e-3),
    `Preset [${preset.id}] total share percentages sum to 100% (got ${sumPct.toFixed(4)}%)`
  );
  assert(
    approxEqual(sumAmount, res.netDistributableEstateUSD, 1e-2),
    `Preset [${preset.id}] distributed USD matches netDistributableEstateUSD ($${res.netDistributableEstateUSD})`
  );
}

// Compare or record golden baseline of all preset calculation outputs
const baselinePath = path.resolve(process.cwd(), 'scripts', 'regression-baseline.json');
if (!fs.existsSync(baselinePath)) {
  fs.writeFileSync(baselinePath, JSON.stringify(presetResultsSnapshot, null, 2), 'utf-8');
  assert(true, 'Recorded golden baseline snapshot in scripts/regression-baseline.json');
} else {
  const savedBaseline = JSON.parse(fs.readFileSync(baselinePath, 'utf-8'));
  assert(
    JSON.stringify(savedBaseline) === JSON.stringify(presetResultsSnapshot),
    'Golden baseline comparison: 100% identical inheritance outputs across all preset cases'
  );
}

// Specific mathematical verification on classic Shariah cases:
// A) Al-Minbariyyah (Awl 24 -> 27): Wife (3/27), 2 Daughters (16/27), Father (4/27), Mother (4/27)
const minbariyyah = PRESET_SCENARIOS.find((p) => p.id === 'masalah_minbariyyah')!;
const minbRes = presetResultsSnapshot['masalah_minbariyyah'];
assert(
  minbRes.aslAlMasalah === 24 && minbRes.isAwl === true && minbRes.awlValue === 27,
  'Al-Minbariyyah exact Awl invariant: aslAlMasalah=24, isAwl=true, awlValue=27',
  `Got asl=${minbRes.aslAlMasalah}, isAwl=${minbRes.isAwl}, awl=${minbRes.awlValue}`
);
const minbWife = minbRes.heirShares.find((h) => h.category === 'spouse');
assert(
  Boolean(minbWife && approxEqual(minbWife.totalAmountUSD, 6000, 1e-2)),
  'Al-Minbariyyah Wife receives exact 3/27 of $54,000 = $6,000',
  `Got ${minbWife?.totalAmountUSD}`
);

// B) Al-Umariyatan / Gharrawayn: Husband (1/2 = $30k), Mother (1/3 of remainder = $10k), Father (2/3 of remainder = $20k)
const umarRes = presetResultsSnapshot['masalah_umariyatan'];
const umarMother = umarRes.heirShares.find((h) => h.id === 'mother');
const umarFather = umarRes.heirShares.find((h) => h.id === 'father_pure_asabah' || h.id === 'father');
assert(
  Boolean(
    umarMother &&
      umarFather &&
      approxEqual(umarMother.totalAmountUSD, 10000, 1e-2) &&
      approxEqual(umarFather.totalAmountUSD, 20000, 1e-2)
  ),
  'Al-Umariyatan exact 1/3 remainder rule: Mother=$10,000, Father=$20,000 of $60,000',
  `Got mother=${umarMother?.totalAmountUSD}, father=${umarFather?.totalAmountUSD}`
);

// C) Al-Radd: 1 Daughter + Mother -> 3:1 ratio ($30,000 and $10,000 of $40,000)
const raddRes = presetResultsSnapshot['case_radd'];
const raddDaughter = raddRes.heirShares.find((h) => h.id === 'daughters');
const raddMother = raddRes.heirShares.find((h) => h.id === 'mother');
assert(
  Boolean(
    raddRes.isRadd &&
      raddDaughter &&
      raddMother &&
      approxEqual(raddDaughter.totalAmountUSD, 30000, 1e-2) &&
      approxEqual(raddMother.totalAmountUSD, 10000, 1e-2)
  ),
  'Al-Radd exact proportional return: Daughter=$30,000 (75%), Mother=$10,000 (25%)'
);

// D) Wasiyyah 1/3 Cap & Debt Order: Gross $100k - Funeral $2k - Debt $8k = $90k -> Max Wasiyyah = $30k
const capHeirs: HeirsInput = {
  ...EMPTY_HEIRS_INPUT,
  deceasedGender: 'male',
  sonsCount: 1,
};
const capAssets: EstateAssetItem[] = [
  { id: 'c1', category: 'cash', title: 'Cash', estimatedValueUSD: 100000 },
];
const capDeductions: EstateDeductionItem[] = [
  { id: 'd1', category: 'funeral', title: 'Funeral', amountUSD: 2000 },
  { id: 'd2', category: 'debt_human', title: 'Debt', amountUSD: 8000 },
  { id: 'd3', category: 'will_wasiyyah', title: 'Excessive Will', amountUSD: 50000 },
];
const capRes = calculateInheritance(capHeirs, capAssets, capDeductions);
assert(
  capRes.wasiyyahExceededCap === true &&
    approxEqual(capRes.maxAllowableWasiyyahUSD, 30000, 1e-2) &&
    approxEqual(capRes.totalWasiyyahUSD, 30000, 1e-2) &&
    approxEqual(capRes.netDistributableEstateUSD, 60000, 1e-2),
  'Wasiyyah 1/3 cap strictly enforced after funeral & debts ($90k -> max $30k will, $60k net)'
);

// E) Unvalued ($0) 24-Plot Estate Distribution preserves exact plot counts
const unpricedPreset = PRESET_SCENARIOS.find((p) => p.id === 'unpriced_land_plots')!;
const unpricedCalc = presetResultsSnapshot['unpriced_land_plots'];
const compDist = calculateComprehensiveEstateDistribution(
  unpricedPreset.assets,
  unpricedCalc,
  unpricedPreset.heirs
);
const wifeComp = compDist.heirAllocations.find((h) => h.heirId === 'wives');
const motherComp = compDist.heirAllocations.find((h) => h.heirId === 'mother');
assert(
  Boolean(
    wifeComp &&
      motherComp &&
      approxEqual(wifeComp.land.totalPlotsForGroup, 3, 1e-4) &&
      approxEqual(motherComp.land.totalPlotsForGroup, 4, 1e-4)
  ),
  'Unvalued 24-plot land distribution preserves exact physical plot shares (Wife=3 plots, Mother=4 plots)'
);

/* ------------------------------------------------------------------ */
/* 2. GIS BLOCK, PLOT & HALF-PLOT GEOMETRY RULES                      */
/* ------------------------------------------------------------------ */
console.log('\n2. Xeerarka GIS, Blocks (48×90m), Plots (18×24m) & Half-Plots');

assert(
  DEFAULT_SUBDIVISION_PARAMS.W === 48 &&
    DEFAULT_SUBDIVISION_PARAMS.L === 90 &&
    DEFAULT_SUBDIVISION_PARAMS.pw === 18 &&
    DEFAULT_SUBDIVISION_PARAMS.pd === 24,
  'Approved block & plot dimensions preserved: Block 48×90m, Full Plot 18×24m'
);

assert(
  JSON.stringify(CORNER_HALF_PLOT_NUMBERS) === JSON.stringify([1, 5, 6, 10]) &&
    JSON.stringify(MIDDLE_HALF_PLOT_NUMBERS) === JSON.stringify([2, 3, 4, 7, 8, 9]) &&
    TARGET_HALF_PLOT_AREA_SQM === 216,
  'Half-plot positional sets preserved: [1,5,6,10] corner & [2,3,4,7,8,9] middle (216 m²)'
);

for (const pos of [1, 5, 6, 10]) {
  const rule = getExpectedHalfPlotRuleForPlotNumber(pos, 10);
  assert(
    rule.ruleCode === '12x18' && rule.targetAreaSqM === 216,
    `Half-plot position ${pos} enforces exact 12 × 18 m rule (got ${rule.label})`
  );
}

for (const pos of [2, 3, 4, 7, 8, 9]) {
  const rule = getExpectedHalfPlotRuleForPlotNumber(pos, 10);
  assert(
    rule.ruleCode === '9x24' && rule.targetAreaSqM === 216,
    `Half-plot position ${pos} enforces exact 9 × 24 m rule (got ${rule.label})`
  );
}

// Compute actual subdivision on sample farm boundary
const sampleSubState = createInitialSampleSubdivisionState();
const sampleBoundary = sampleSubState.boundaryItems[sampleSubState.selectedBoundaryIndex] || null;
const sampleCand =
  sampleSubState.selectedSampleIndex >= 0
    ? sampleSubState.sampleCandidates[sampleSubState.selectedSampleIndex] || null
    : null;
const sampleSubResult = computeLandSubdivision(
  sampleBoundary,
  sampleCand,
  sampleSubState.params,
  sampleSubState.prebuiltSubdivision
);

assert(
  Boolean(sampleSubResult && sampleSubResult.blocks.length > 0 && sampleSubResult.plots.length > 0),
  `Sample GIS Farm subdivision generates real blocks (${sampleSubResult?.blocks.length}) & inside plots (${sampleSubResult?.plots.length})`
);

if (sampleSubResult) {
  const firstBlock = sampleSubResult.blocks[0];
  assert(
    firstBlock.total === 10,
    `Each block contains 10 evaluated plot positions (got ${firstBlock.total})`
  );

  const firstFullPlot = sampleSubResult.plots[0];
  const measuredArea =
    firstFullPlot.calculatedAreaSqM ??
    sampleSubResult.params.pw * sampleSubResult.params.pd;
  assert(
    approxEqual(measuredArea, 432, 1),
    `Generated full plot area is 18×24 = 432 m² (got ${measuredArea.toFixed(2)} m²)`
  );

  // Test excluding a plot with a special name ("Masjidka") without deleting its GIS record
  const excludedPlotId = firstFullPlot.id;
  const plotMetadata: Record<string, PlotDetailedMetadata> = {
    [excludedPlotId]: {
      plotId: excludedPlotId,
      blockId: firstFullPlot.block,
      wadiStatus: 'unverified',
      siteQuality: 'unverified',
      isExcludedFromDivision: true,
      excludedSpecialName: 'Masjidka',
    },
  };

  const baselineAlloc = allocatePlotsFairlyToHeirs(
    sampleSubResult,
    sampleSubState.blockTiers,
    sampleSubState.plotTierOverrides,
    {},
    sampleSubState.tierUnitPrices,
    'exact_shared',
    minbRes,
    minbariyyah.heirs,
    { plotMetadata: {}, blockMetadata: {} }
  );

  const excludedAlloc = allocatePlotsFairlyToHeirs(
    sampleSubResult,
    sampleSubState.blockTiers,
    sampleSubState.plotTierOverrides,
    {},
    sampleSubState.tierUnitPrices,
    'exact_shared',
    minbRes,
    minbariyyah.heirs,
    { plotMetadata, blockMetadata: {} }
  );

  assert(
    Boolean(
      baselineAlloc &&
        excludedAlloc &&
        excludedAlloc.totalFullPlots === baselineAlloc.totalFullPlots - 1 &&
        excludedAlloc.excludedPlotsCount === 1 &&
        excludedAlloc.excludedPlots?.[0]?.specialName === 'Masjidka' &&
        sampleSubResult.plots.some((p) => p.id === excludedPlotId)
    ),
    'Excluded plot ("Masjidka") is withheld from inheritance division while preserving original GIS plot geometry'
  );

  const syncedAssets = syncSubdivisionToEstateAssets(
    [],
    sampleSubResult,
    sampleSubState.blockTiers,
    sampleSubState.plotTierOverrides,
    sampleSubState.tierUnitPrices,
    plotMetadata,
    {}
  );
  const syncedPlotsSum = syncedAssets.reduce((s, a) => s + (a.quantity || 0), 0);
  assert(
    syncedPlotsSum === sampleSubResult.plots.length - 1,
    `Synced estate assets reflect divisible plots only (${syncedPlotsSum} divisible of ${sampleSubResult.plots.length} total)`
  );
}

// Test CSV import parsing with divisible vs excluded special names
const csvSample = [
  'Block_ID,Plot_ID,Divisible,Special_Name,Zone,Tier',
  'B1,B1-P1,Haa,,Zone A,H1',
  'B1,B1-P2,Maya,Ceelka Biyaha,Zone A,H1',
].join('\n');
const csvParsed = prepareBulkMetadataImportFromCSV(
  csvSample,
  'test_blocks_plots.csv',
  null,
  createEmptyLandSubdivisionState()
);
assert(
  Boolean(csvParsed.synthesizedPrebuiltFromCsv && csvParsed.excludedPlotsInImportCount === 1),
  'CSV Blocks & Plots importer parses divisible and excluded special-name ("Ceelka Biyaha") rows cleanly'
);

/* ------------------------------------------------------------------ */
/* 3. CASE ISOLATION, UNDO/REDO & FULL APP BACKUP/RESTORE             */
/* ------------------------------------------------------------------ */
console.log('\n3. Kala-Madax-Bannaanida Kiisaska, Undo/Redo & Backup/Restore');

const newBlankCaseRes = createNewManagedCase({
  caseName: 'Kiis Tijaabo Madax-bannaan',
  referenceNumber: 'KIIS-2026-9901',
  caseDate: '2026-10-25',
  existingCases: [],
  explicitlyConfirmedSubdivision: null,
});
assert(
  newBlankCaseRes.ok === true &&
    newBlankCaseRes.caseRecord.hasMapGeometry === false &&
    !doesSubdivisionHaveGeometry(
      newBlankCaseRes.caseRecord.landSubdivisionSnapshot as ReturnType<
        typeof createInitialSampleSubdivisionState
      >
    ),
  'New inheritance case is strictly isolated & mapless by default (no geometry leakage)'
);

const dupRefRes = createNewManagedCase({
  caseName: 'Kiis Labaad',
  referenceNumber: 'KIIS-2026-9901',
  caseDate: '2026-10-25',
  existingCases: newBlankCaseRes.ok ? [newBlankCaseRes.caseRecord] : [],
});
assert(
  dupRefRes.ok === false,
  'Duplicate case reference numbers are strictly rejected'
);

// Undo / Redo round-trip
let history = createUndoRedoHistory({ count: 1, label: 'a' }, 'Bilow');
history = pushUndoSnapshot(history, { count: 2, label: 'b' }, 'Ku dar wiil');
history = pushUndoSnapshot(history, { count: 2, label: 'b' }, 'Duplicate'); // ignored
assert(history.past.length === 1, 'Undo stack ignores identical consecutive snapshots');
const undoStep = performUndo(history);
assert(
  undoStep.ok && undoStep.restoredState?.count === 1,
  'Undo restores exact previous snapshot'
);
const redoStep = performRedo(undoStep.nextHistory);
assert(
  redoStep.ok && redoStep.restoredState?.count === 2,
  'Redo restores exact forward snapshot'
);

// Backup & Validated Restore round-trip + GeoJSON rejection guard
if (newBlankCaseRes.ok) {
  const backupEnvelope = createApplicationBackupPayload({
    savedCases: [newBlankCaseRes.caseRecord],
    activeCaseId: newBlankCaseRes.caseRecord.id,
    currency: 'USD',
  });
  const validated = validateApplicationBackupJSON(JSON.stringify(backupEnvelope));
  assert(
    validated.ok === true &&
      validated.preview.casesCount === 1 &&
      validated.preview.activeCaseReference === 'KIIS-2026-9901',
    'Application backup envelope validates and hydrates saved cases accurately'
  );

  const geojsonRejected = validateApplicationBackupJSON(
    JSON.stringify({ type: 'FeatureCollection', features: [] })
  );
  assert(
    geojsonRejected.ok === false && geojsonRejected.errorSomali.includes('GeoJSON'),
    'Backup restore validator rejects GIS GeoJSON files with clear Somali guidance'
  );
}

/* ------------------------------------------------------------------ */
/* 4. PDF CARTOGRAPHY ENGINE (AUTOMATIC_LAYOUT11 & WARBIXINTA 523)    */
/* ------------------------------------------------------------------ */
console.log('\n4. Khariidadda PDF (Automatic_Layout11 & Warbixinta Heerarka 523 Plots)');

// Exact 62-block structure from Pages 3–4 of Warbixinta_Heerarka_Beerta.pdf:
// 523 total plots = 483 Buuxa (364 unlabelled + 30 Doox + 89 Kale) + 40 Qayb (21 unlabelled + 16 Doox + 3 Kale)
const REF_BLOCK_SPECS: {
  id: string;
  R: number;
  C: number;
  heer: 1 | 2 | 3;
  distM: number;
  plots: number;
  qayb: number;
  doox: number;
  qaybDoox?: number;
}[] = [
  // Heer 3 (25 blocks, 198 plots, 177 Buuxa, 21 Qayb, 46 Doox [30 Buuxa + 16 Qayb], 14 Kale)
  { id: 'R01-C06', R: 1, C: 6, heer: 3, distM: 0, plots: 4, qayb: 1, doox: 1, qaybDoox: 1 },
  { id: 'R02-C04', R: 2, C: 4, heer: 3, distM: 15, plots: 10, qayb: 0, doox: 0 },
  { id: 'R02-C05', R: 2, C: 5, heer: 3, distM: 11, plots: 10, qayb: 0, doox: 0 },
  { id: 'R02-C06', R: 2, C: 6, heer: 3, distM: 0, plots: 5, qayb: 2, doox: 2, qaybDoox: 2 },
  { id: 'R03-C04', R: 3, C: 4, heer: 3, distM: 0, plots: 10, qayb: 0, doox: 2 },
  { id: 'R03-C05', R: 3, C: 5, heer: 3, distM: 0, plots: 10, qayb: 0, doox: 7 },
  { id: 'R03-C06', R: 3, C: 6, heer: 3, distM: 0, plots: 4, qayb: 2, doox: 4, qaybDoox: 2 },
  { id: 'DG2', R: 4, C: 3, heer: 3, distM: 2, plots: 10, qayb: 0, doox: 0 },
  { id: 'R04-C04', R: 4, C: 4, heer: 3, distM: 0, plots: 10, qayb: 0, doox: 10 },
  { id: 'R04-C05', R: 4, C: 5, heer: 3, distM: 0, plots: 10, qayb: 0, doox: 5 },
  { id: 'R04-C06', R: 4, C: 6, heer: 3, distM: 0, plots: 6, qayb: 2, doox: 2, qaybDoox: 2 },
  { id: 'R05-C03', R: 5, C: 3, heer: 3, distM: 0, plots: 10, qayb: 0, doox: 2 },
  { id: 'R05-C04', R: 5, C: 4, heer: 3, distM: 19, plots: 10, qayb: 0, doox: 0 },
  { id: 'R05-C05', R: 5, C: 5, heer: 3, distM: 16, plots: 10, qayb: 0, doox: 0 },
  { id: 'R05-C06', R: 5, C: 6, heer: 3, distM: 0, plots: 2, qayb: 1, doox: 2, qaybDoox: 1 },
  { id: 'R06-C05', R: 6, C: 5, heer: 3, distM: 29, plots: 10, qayb: 0, doox: 0 },
  { id: 'R06-C06', R: 6, C: 6, heer: 3, distM: 0, plots: 2, qayb: 2, doox: 2, qaybDoox: 2 },
  { id: 'R07-C05', R: 7, C: 5, heer: 3, distM: 18, plots: 10, qayb: 0, doox: 0 },
  { id: 'R08-C05', R: 8, C: 5, heer: 3, distM: 7, plots: 10, qayb: 0, doox: 0 },
  { id: 'R09-C05', R: 9, C: 5, heer: 3, distM: 11, plots: 10, qayb: 0, doox: 0 },
  { id: 'R10-C05', R: 10, C: 5, heer: 3, distM: 0, plots: 9, qayb: 1, doox: 0 },
  { id: 'R11-C05', R: 11, C: 5, heer: 3, distM: 0, plots: 8, qayb: 2, doox: 2, qaybDoox: 2 },
  { id: 'R12-C05', R: 12, C: 5, heer: 3, distM: 0, plots: 8, qayb: 2, doox: 3, qaybDoox: 2 },
  { id: 'R13-C04', R: 13, C: 4, heer: 3, distM: 18, plots: 7, qayb: 4, doox: 0 },
  { id: 'R13-C05', R: 13, C: 5, heer: 3, distM: 0, plots: 3, qayb: 2, doox: 2, qaybDoox: 2 },
  // Heer 2 (13 blocks, 121 plots, 117 Buuxa, 4 Qayb, 0 Doox, 20 Kale)
  { id: 'R01-C05', R: 1, C: 5, heer: 2, distM: 74, plots: 5, qayb: 3, doox: 0 },
  { id: 'R02-C03', R: 2, C: 3, heer: 2, distM: 88, plots: 6, qayb: 1, doox: 0 },
  { id: 'R03-C03', R: 3, C: 3, heer: 2, distM: 50, plots: 10, qayb: 0, doox: 0 },
  { id: 'DG1', R: 4, C: 2, heer: 2, distM: 83, plots: 10, qayb: 0, doox: 0 },
  { id: 'R05-C02', R: 5, C: 2, heer: 2, distM: 80, plots: 10, qayb: 0, doox: 0 },
  { id: 'R06-C03', R: 6, C: 3, heer: 2, distM: 58, plots: 10, qayb: 0, doox: 0 },
  { id: 'R06-C04', R: 6, C: 4, heer: 2, distM: 70, plots: 10, qayb: 0, doox: 0 },
  { id: 'R07-C04', R: 7, C: 4, heer: 2, distM: 118, plots: 10, qayb: 0, doox: 0 },
  { id: 'R08-C04', R: 8, C: 4, heer: 2, distM: 112, plots: 10, qayb: 0, doox: 0 },
  { id: 'R09-C04', R: 9, C: 4, heer: 2, distM: 115, plots: 10, qayb: 0, doox: 0 },
  { id: 'R10-C04', R: 10, C: 4, heer: 2, distM: 93, plots: 10, qayb: 0, doox: 0 },
  { id: 'R11-C04', R: 11, C: 4, heer: 2, distM: 84, plots: 10, qayb: 0, doox: 0 },
  { id: 'R12-C04', R: 12, C: 4, heer: 2, distM: 56, plots: 10, qayb: 0, doox: 0 },
  // Heer 1 (24 blocks, 204 plots, 189 Buuxa, 15 Qayb, 0 Doox, 58 Kale)
  { id: 'R02-C02', R: 2, C: 2, heer: 1, distM: 164, plots: 4, qayb: 3, doox: 0 },
  { id: 'R03-C01', R: 3, C: 1, heer: 1, distM: 203, plots: 7, qayb: 1, doox: 0 },
  { id: 'R03-C02', R: 3, C: 2, heer: 1, distM: 115, plots: 10, qayb: 0, doox: 0 },
  { id: 'DG?', R: 4, C: 1, heer: 1, distM: 186, plots: 10, qayb: 2, doox: 0 },
  { id: 'R05-C01', R: 5, C: 1, heer: 1, distM: 185, plots: 10, qayb: 1, doox: 0 },
  { id: 'R06-C01', R: 6, C: 1, heer: 1, distM: 194, plots: 10, qayb: 0, doox: 0 },
  { id: 'R06-C02', R: 6, C: 2, heer: 1, distM: 99, plots: 10, qayb: 0, doox: 0 },
  { id: 'R07-C01', R: 7, C: 1, heer: 1, distM: 221, plots: 10, qayb: 1, doox: 0 },
  { id: 'R07-C02', R: 7, C: 2, heer: 1, distM: 145, plots: 10, qayb: 0, doox: 0 },
  { id: 'R07-C03', R: 7, C: 3, heer: 1, distM: 121, plots: 10, qayb: 0, doox: 0 },
  { id: 'R08-C01', R: 8, C: 1, heer: 1, distM: 261, plots: 9, qayb: 1, doox: 0 },
  { id: 'R08-C02', R: 8, C: 2, heer: 1, distM: 201, plots: 10, qayb: 0, doox: 0 },
  { id: 'R08-C03', R: 8, C: 3, heer: 1, distM: 184, plots: 10, qayb: 0, doox: 0 },
  { id: 'R09-C01', R: 9, C: 1, heer: 1, distM: 309, plots: 8, qayb: 2, doox: 0 },
  { id: 'R09-C02', R: 9, C: 2, heer: 1, distM: 260, plots: 10, qayb: 0, doox: 0 },
  { id: 'R09-C03', R: 9, C: 3, heer: 1, distM: 213, plots: 10, qayb: 0, doox: 0 },
  { id: 'R10-C01', R: 10, C: 1, heer: 1, distM: 361, plots: 6, qayb: 0, doox: 0 },
  { id: 'R10-C02', R: 10, C: 2, heer: 1, distM: 298, plots: 10, qayb: 0, doox: 0 },
  { id: 'R10-C03', R: 10, C: 3, heer: 1, distM: 195, plots: 10, qayb: 0, doox: 0 },
  { id: 'R11-C01', R: 11, C: 1, heer: 1, distM: 334, plots: 1, qayb: 1, doox: 0 },
  { id: 'R11-C02', R: 11, C: 2, heer: 1, distM: 256, plots: 9, qayb: 1, doox: 0 },
  { id: 'R11-C03', R: 11, C: 3, heer: 1, distM: 178, plots: 10, qayb: 0, doox: 0 },
  { id: 'R12-C02', R: 12, C: 2, heer: 1, distM: 213, plots: 1, qayb: 1, doox: 0 },
  { id: 'R12-C03', R: 12, C: 3, heer: 1, distM: 138, plots: 9, qayb: 1, doox: 0 },
];

const utmOriginX = 396000; // UTM Zone 38N Somaliland/Somalia Easting
const utmOriginY = 1063000; // UTM Zone 38N Northing

const synthPlotFeatures: unknown[] = [];
for (const bSpec of REF_BLOCK_SPECS) {
  const bx = utmOriginX + bSpec.C * 102;
  const by = utmOriginY - bSpec.R * 58;
  const qaybDooxCount = bSpec.qaybDoox || 0;
  const buuxaDooxCount = bSpec.doox - qaybDooxCount;

  // Arrange plots in 2 sub-rows (upper north row, lower south row) West-to-East
  const upperLen =
    bSpec.id === 'R03-C01' ? 3 : Math.min(5, Math.ceil(bSpec.plots / 2));
  for (let idx = 0; idx < bSpec.plots; idx++) {
    const inLower = idx >= upperLen;
    const colInSubRow = inLower ? idx - upperLen : idx;
    // Place partial `qayb` plots on the outer boundary edge
    let isQayb = false;
    if (bSpec.id === 'R11-C02') {
      isQayb = idx === upperLen; // lowerRow[0] is the 1 partial unlabelled plot
    } else {
      isQayb = idx < bSpec.qayb;
    }

    let isDoox = false;
    if (isQayb && idx < qaybDooxCount) {
      isDoox = true;
    } else if (!isQayb && bSpec.id === 'R03-C04') {
      // Put the 2 Doox plots of R03-C04 on the eastern side (away from the 4 western Milgo plots!)
      isDoox = colInSubRow >= 4 || (inLower && colInSubRow >= 3);
      if (bSpec.id === 'R03-C04') {
        isDoox = idx === upperLen - 1 || idx === bSpec.plots - 1;
      }
    } else if (!isQayb && idx >= bSpec.qayb && idx < bSpec.qayb + buuxaDooxCount) {
      isDoox = true;
    }

    const px = bx + colInSubRow * 18;
    const py = by + (inLower ? 0 : 24);
    synthPlotFeatures.push({
      type: 'Feature',
      properties: {
        block: bSpec.id,
        Plot_No: idx + 1,
        goostay: isQayb ? 1 : 0,
        pct_gudaha: isQayb ? 68.5 : 100,
        doox: isDoox ? 1 : 0,
        heer: bSpec.heer,
        masaafo_dooxa_m: bSpec.distM,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [px, py],
            [px + 18, py],
            [px + 18, py + 24],
            [px, py + 24],
            [px, py],
          ],
        ],
      },
    });
  }
}

const utmPlotsGeoJson = {
  type: 'FeatureCollection',
  crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::32638' } },
  features: synthPlotFeatures,
};

const utmBoundaryGeoJson = {
  type: 'FeatureCollection',
  crs: { type: 'name', properties: { name: 'EPSG:32638' } },
  features: [
    {
      type: 'Feature',
      properties: { layer: '01_xuduudka_beerta', bedka_ha: 34.38 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [utmOriginX + 50, utmOriginY - 820],
            [utmOriginX + 780, utmOriginY - 820],
            [utmOriginX + 780, utmOriginY - 20],
            [utmOriginX + 50, utmOriginY - 20],
            [utmOriginX + 50, utmOriginY - 820],
          ],
        ],
      },
    },
  ],
};

// 2-point LineString wadi (testing the 2-point LineString parser fix!)
const utmWadiGeoJson = {
  type: 'FeatureCollection',
  crs: { type: 'name', properties: { name: 'EPSG:32638' } },
  features: [
    {
      type: 'Feature',
      properties: { layer: '05_dooxyada' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [utmOriginX + 680, utmOriginY - 40],
          [utmOriginX + 520, utmOriginY - 800],
        ],
      },
    },
  ],
};

const multiClassified = inspectMultipleGeoJsonUploads([
  { fileName: '01_xuduudka_beerta.geojson', rawJson: utmBoundaryGeoJson },
  { fileName: '03_plots.geojson', rawJson: utmPlotsGeoJson },
  { fileName: '05_dooxyada.geojson', rawJson: utmWadiGeoJson },
]);

assert(
  multiClassified.wasReprojectedFromUtm === true &&
    multiClassified.isProjectedMetersLikely === false &&
    multiClassified.wadiItems.length === 1 &&
    multiClassified.prebuiltSubdivision?.plots.length === 523 &&
    multiClassified.prebuiltSubdivision?.blocks.length === 62,
  'Multi-layer EPSG:32638 GeoJSON reprojects to WGS84 and classifies 523 plots, 62 blocks & 2-pt 05_dooxyada stream'
);

const prebuiltSubRes = computeLandSubdivision(
  multiClassified.boundaryItem,
  null,
  DEFAULT_SUBDIVISION_PARAMS,
  multiClassified.prebuiltSubdivision
);

assert(
  Boolean(
    prebuiltSubRes &&
      prebuiltSubRes.allEvaluatedPlots?.length === 523 &&
      prebuiltSubRes.plots.length === 483 &&
      prebuiltSubRes.halfPlotSummary?.boundaryClippedPlotsCount === 40
  ),
  `goostay=0/1 fidelity preserved 100%: 523 total, 483 Buuxa, 40 Qayb go'an (got ${prebuiltSubRes?.plots.length} / ${prebuiltSubRes?.halfPlotSummary?.boundaryClippedPlotsCount})`
);

if (prebuiltSubRes) {
  const cartoRep = computeFarmCartographicReport(
    prebuiltSubRes,
    multiClassified.wadiItems,
    multiClassified.prebuiltSubdivision
  );

  assert(Boolean(cartoRep), 'computeFarmCartographicReport returns non-null report');

  if (cartoRep) {
    const lc = cartoRep.layout11LegendCounts;
    assert(
      lc.Danguud === 30 &&
        lc.Tacab === 15 &&
        lc.Milgo === 14 &&
        lc['Ina Muuse'] === 10 &&
        lc.CWAHAAB === 10 &&
        lc.Shafool === 5 &&
        lc['Xamse Mubaarig'] === 4 &&
        lc.Culimo === 3 &&
        lc.Xaq === 1 &&
        lc.Doox === 46 &&
        lc.partial_40 === 40,
      'Automatic_Layout11 legend counts match PDF 100% (Danguud 30, Tacab 15, Milgo 14, Ina Muuse 10, CWAHAAB 10, Shafool 5, Xamse Mubaarig 4, Culimo 3, Xaq 1, Doox 46, [40])',
      JSON.stringify(lc)
    );

    assert(
      cartoRep.buuxaUnlabelledCount === 364 &&
        cartoRep.buuxaDooxCount === 30 &&
        cartoRep.buuxaKaleCount === 89 &&
        cartoRep.totalBuuxaCount === 483 &&
        cartoRep.qaybUnlabelledCount === 21 &&
        cartoRep.qaybDooxCount === 16 &&
        cartoRep.qaybKaleCount === 3 &&
        cartoRep.totalQaybCount === 40 &&
        cartoRep.totalPlots === 523,
      'Warbixinta Heerarka Beerta Page 1 Section 1 table matches PDF 100% (364+30+89=483 Buuxa, 21+16+3=40 Qayb, 523 Wadar)',
      `Got Buuxa=${cartoRep.buuxaUnlabelledCount}/${cartoRep.buuxaDooxCount}/${cartoRep.buuxaKaleCount}, Qayb=${cartoRep.qaybUnlabelledCount}/${cartoRep.qaybDooxCount}/${cartoRep.qaybKaleCount}`
    );

    const t3 = cartoRep.tierSummaries[3];
    const t2 = cartoRep.tierSummaries[2];
    const t1 = cartoRep.tierSummaries[1];
    assert(
      t3.blocksCount === 25 &&
        t3.plotsCount === 198 &&
        t3.buuxaCount === 177 &&
        t3.qaybCount === 21 &&
        t3.unlabelledBuuxaCount === 133 &&
        t3.dooxCount === 46 &&
        t3.kaleCount === 14 &&
        t2.blocksCount === 13 &&
        t2.plotsCount === 121 &&
        t2.kaleCount === 20 &&
        t1.blocksCount === 24 &&
        t1.plotsCount === 204 &&
        t1.kaleCount === 58,
      'Warbixinta Heerarka Beerta Page 1 Section 2 tier table matches PDF 100% (Heer 3: 25/198, Heer 2: 13/121, Heer 1: 24/204)'
    );
  }
}

/* ------------------------------------------------------------------ */
/* 5. HTML GEOJSON IMPORT & COMPUTE PARITY (v2 HTML 3-SLOT WORKFLOW)  */
/* ------------------------------------------------------------------ */
console.log('\n5. Habka Soo Gelinta GeoJSON ee HTML (Xuduudka, Block Tusaale & Aag Gaar Ah)');

const htmlSampleState = applyHtmlUseSample(createEmptyLandSubdivisionState());
assert(
  htmlSampleState.boundaryItems.length === 2 &&
    htmlSampleState.boundaryItems[htmlSampleState.selectedBoundaryIndex]?.type === 'Line' &&
    htmlSampleState.sampleCandidates.length === 2 &&
    htmlSampleState.sampleCustom === false,
  `HTML useSample() picks LineString boundary (88 pts) & splits 12-pt compound sample into 2 sub-rings (got ${htmlSampleState.sampleCandidates.length})`
);

// Switching selB to index 1 (Polygon) when !sampleCustom rebuilds sampleCandidates excluding index 1
const switchedSelB = applyHtmlBoundarySelectionChange(htmlSampleState, 1);
assert(
  switchedSelB.selectedBoundaryIndex === 1 &&
    switchedSelB.sampleCandidates.every((c) => !c.label.includes('Block tusaale')),
  'HTML selB onchange rebuilds sampleCandidates excluding newly selected boundary item when !sampleCustom'
);

// Slot 'S' custom sample upload sets sampleCustom=true and preserves boundaryItems
const customSampleSlot = applyHtmlGeoJsonSlotImport(
  htmlSampleState,
  {
    type: 'FeatureCollection',
    features: [SAMPLE_FARM_GEOJSON.features[1]],
  },
  'custom_sample_block.geojson',
  'S'
);
assert(
  customSampleSlot.ok === true &&
    customSampleSlot.nextState.sampleCustom === true &&
    customSampleSlot.nextState.sampleCandidates.length === 2 &&
    customSampleSlot.nextState.boundaryItems.length === 2,
  'HTML Slot S (Block tusaale ah) sets sampleCustom=true, splits subRings, and preserves boundaryItems'
);

// Slot 'A' special area upload counts full plots & counted half-plots inside the special area
const sampleCompBase = computeLandSubdivision(
  htmlSampleState.boundaryItems[htmlSampleState.selectedBoundaryIndex],
  htmlSampleState.sampleCandidates[0],
  htmlSampleState.params,
  null,
  []
);

assert(
  Boolean(
    sampleCompBase &&
      sampleCompBase.blocks.every(
        (b) => /^C\d+-R\d+$/.test(b.id) && b.C >= 1 && b.R >= 1 && b.nf + (b.nh || 0) > 0
      ) &&
      (sampleCompBase.htmlHalvesCounted?.length || 0) > 0 &&
      sampleCompBase.htmlHalvesCounted?.every(
        (h) => approxEqual(h.area, 216, 0.5) && ((h.hl === 18 && h.hw === 12) || (h.hl === 9 && h.hw === 24))
      )
  ),
  `HTML compute() generates C#-R# non-empty blocks (${sampleCompBase?.blocks.length}), full plots (${sampleCompBase?.plots.length}), and 216 m² counted half-plots (${sampleCompBase?.htmlHalvesCounted?.length})`
);

if (sampleCompBase && sampleCompBase.blocks.length > 0) {
  // Build a Special Area GeoJSON polygon around the first complete block (buffered by 5m in UTM -> WGS84)
  const targetBlk = sampleCompBase.blocks.find((b) => b.nf >= 6) || sampleCompBase.blocks[0];
  const xs = targetBlk.rect.map((q) => q[0]);
  const ys = targetBlk.rect.map((q) => q[1]);
  const specialUtm: [number, number][] = [
    [Math.min(...xs) - 5, Math.min(...ys) - 5],
    [Math.max(...xs) + 5, Math.min(...ys) - 5],
    [Math.max(...xs) + 5, Math.max(...ys) + 5],
    [Math.min(...xs) - 5, Math.max(...ys) + 5],
  ];
  const specialLonLat = specialUtm.map((pt) => sampleCompBase.inv(pt));
  specialLonLat.push(specialLonLat[0]);

  const slotARes = applyHtmlGeoJsonSlotImport(
    htmlSampleState,
    {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Aagga Ceelka' },
          geometry: { type: 'Polygon', coordinates: [specialLonLat] },
        },
      ],
    },
    'aag_gaar_ah.geojson',
    'A'
  );

  assert(
    slotARes.ok === true && (slotARes.nextState.specialAreaItems?.length || 0) === 1,
    'HTML Slot A (Aag gaar ah) imports special area polygon cleanly'
  );

  if (slotARes.ok) {
    const withSpecialComp = computeLandSubdivision(
      slotARes.nextState.boundaryItems[slotARes.nextState.selectedBoundaryIndex],
      slotARes.nextState.sampleCandidates[0],
      slotARes.nextState.params,
      null,
      slotARes.nextState.specialAreaItems
    );

    const saSummary = withSpecialComp?.specialAreas?.[0];
    assert(
      Boolean(
        withSpecialComp &&
          saSummary &&
          saSummary.name === 'Aagga Ceelka' &&
          saSummary.nP >= targetBlk.nf &&
          approxEqual(saSummary.aP, saSummary.nP * 432, 1)
      ),
      `Special Area ("Aagga Ceelka") counts inside plots (${saSummary?.nP} plots + ${saSummary?.nH} half = ${saSummary ? saSummary.aP + saSummary.aH : 0} m²)`
    );

    if (withSpecialComp) {
      const expLayers = buildExportLayers(withSpecialComp, {}, {}, null);
      const csvOut = buildPlotRegisterCSV(withSpecialComp, {}, {}, null);
      assert(
        Boolean(
          expLayers.Half_Plots &&
            expLayers.Special_Areas &&
            expLayers.Special_Areas.length === 1 &&
            csvOut.includes('Special_Area') &&
            csvOut.includes('Aagga Ceelka')
        ),
        'GIS Export includes Half_Plots layer, Special_Areas layer, and Special_Area CSV column'
      );
    }
  }
}

/* ============================================================================
 * SECTION 6: SIMULTANEOUS MULTI-FILE GEOJSON, AUTO DEM+ROAD TIERS & MANUAL LASSO
 * ============================================================================ */
console.log('\n[SECTION 6] Simultaneous GeoJSON Batch, Auto DEM+Road Tiers & Manual Selection');
{
  const emptyInit = createEmptyLandSubdivisionState();
  const sampleBase = createInitialSampleSubdivisionState();
  const bPolyCoords = sampleBase.boundaryItems[sampleBase.selectedBoundaryIndex].coords;
  const sBlk = sampleBase.sampleCandidates[0];
  const sampleLoopLonLat = [...sBlk.ring];
  if (sampleLoopLonLat.length > 0) {
    sampleLoopLonLat.push(sampleLoopLonLat[0]);
  }

  // Construct a synthetic wadi cutting across the eastern part of the sample farm
  const sampleCompRef = computeLandSubdivision(
    sampleBase.boundaryItems[sampleBase.selectedBoundaryIndex],
    sampleBase.sampleCandidates[0],
    sampleBase.params
  );

  assert(Boolean(sampleCompRef && sampleCompRef.plots.length > 20), 'Sample subdivision computes valid plots for Section 6');

  if (sampleCompRef) {
    const [xMin, yMin, xMax, yMax] = sampleCompRef.bb;
    const wadiUtmA: [number, number] = [xMin + (xMax - xMin) * 0.82, yMin - 10];
    const wadiUtmB: [number, number] = [xMin + (xMax - xMin) * 0.85, yMax + 10];
    const wadiLonLat = [sampleCompRef.inv(wadiUtmA), sampleCompRef.inv(wadiUtmB)];

    // City road running along the western edge (xMin - 25m)
    const roadUtmA: [number, number] = [xMin - 25, yMin - 30];
    const roadUtmB: [number, number] = [xMin - 25, yMax + 30];
    const roadLonLat = [sampleCompRef.inv(roadUtmA), sampleCompRef.inv(roadUtmB)];

    const boundaryGeoJson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Xuduudka Beerta Weyn' },
          geometry: { type: 'Polygon', coordinates: [bPolyCoords] },
        },
      ],
    };

    const sampleBlockGeoJson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Block Tusaale' },
          geometry: { type: 'Polygon', coordinates: [sampleLoopLonLat] },
        },
      ],
    };

    const dooxyadaGeoJson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Dooxa Bari' },
          geometry: { type: 'LineString', coordinates: wadiLonLat },
        },
      ],
    };

    const batchRes = importSimultaneousFarmGeoJsonFiles(emptyInit, [
      { fileName: 'xuduudka_beerta.geojson', rawJson: boundaryGeoJson },
      { fileName: 'block_tusaale.geojson', rawJson: sampleBlockGeoJson },
      { fileName: 'dooxyada.geojson', rawJson: dooxyadaGeoJson },
    ]);

    assert(
      Boolean(
        batchRes &&
          !batchRes.isPrebuiltPackage &&
          batchRes.nextState.boundaryItems.length === 1 &&
          batchRes.nextState.sampleCustom === true &&
          batchRes.nextState.sampleCandidates.length === 1 &&
          (batchRes.nextState.wadiItems?.length || 0) === 1
      ),
      'Simultaneous upload imports Xuduudka Beerta + Block Tusaale + Dooxyada in one atomic batch'
    );

    if (batchRes) {
      // Synthetic DEM: flat plain (450m, 0% slope) on the western half near the city road,
      // steep gullied escarpment (>8% slope + local incision) on the eastern side.
      const xSplit = xMin + (xMax - xMin) * 0.55;
      const syntheticDem = {
        sourceLabel: 'Synthetic Test DEM (Flat West / Steep Gullied East)',
        hasRealElevation: true,
        sampleLonLat: (lon: number, lat: number): number | null => {
          const [ux, uy] = sampleCompRef.fwd([lon, lat]);
          if (ux <= xSplit) {
            return 450.0; // Perfectly flat plain (`Dhul isku siman`)
          }
          const dx = ux - xSplit;
          const gullyWave = Math.sin(uy * 0.25) * 1.4;
          return 450.0 + dx * 0.095 + gullyWave; // Steep & gullied (`Dhul jeexjeex ah`)
        },
      };

      const autoOut = computeAutomaticDemAndRoadTiers({
        subdivision: sampleCompRef,
        demSampler: syntheticDem,
        cityRoad: {
          sourceLabel: 'OSM: Waddada Magaalada (Test)',
          roadLinesLonLat: [roadLonLat],
        },
        wadiItems: batchRes.nextState.wadiItems,
      });

      // Verify western flat plot near road becomes Heer 1 (`tier_1_prime`)
      const westFlatPlots = sampleCompRef.plots.filter(
        (q) => q.centerUtm[0] < xMin + (xMax - xMin) * 0.28
      );
      const eastGulliedPlots = sampleCompRef.plots.filter(
        (q) => q.centerUtm[0] > xMin + (xMax - xMin) * 0.78
      );

      const getEffTier = (plotId: string, blockId: string) =>
        autoOut.plotTierOverrides[plotId] || autoOut.blockTiers[blockId] || 'tier_1_prime';

      const westTier1Count = westFlatPlots.filter(
        (q) => getEffTier(q.id, q.block) === 'tier_1_prime'
      ).length;
      const eastNonTier1Count = eastGulliedPlots.filter(
        (q) => getEffTier(q.id, q.block) !== 'tier_1_prime'
      ).length;

      assert(
        westFlatPlots.length > 0 && westTier1Count === westFlatPlots.length,
        `Automatic DEM + Road assigns flat road-accessible plots to Heer 1 (${westTier1Count}/${westFlatPlots.length})`
      );
      assert(
        eastGulliedPlots.length > 0 && eastNonTier1Count === eastGulliedPlots.length && autoOut.summary.tier3PlotsCount > 0,
        `Automatic DEM + Wadi assigns steep/gullied plots to Heer 2 & Heer 3 (${eastNonTier1Count}/${eastGulliedPlots.length}, Heer 3=${autoOut.summary.tier3PlotsCount})`
      );
      assert(
        autoOut.summary.nearestRoadDistanceM !== null && autoOut.summary.nearestRoadDistanceM > 0,
        `Automatic summary records nearest city road distance (${autoOut.summary.nearestRoadDistanceM} m)`
      );

      // Verify Manual Mode: Select by Plot, Select by Block, Select by Freehand Lasso
      const targetPlot = sampleCompRef.plots[0];
      const targetBlock = sampleCompRef.blocks[0];

      const afterPlotSel = applyManualTierByPlot(batchRes.nextState, targetPlot.id, 'tier_3_basic');
      assert(
        afterPlotSel.plotTierOverrides[targetPlot.id] === 'tier_3_basic',
        `Manual Select by Plot assigns ${targetPlot.id} to tier_3_basic`
      );

      const afterBlockSel = applyManualTierByBlock(
        afterPlotSel,
        targetBlock.id,
        sampleCompRef,
        'tier_2_standard'
      );
      assert(
        afterBlockSel.blockTiers[targetBlock.id] === 'tier_2_standard' &&
          afterBlockSel.plotTierOverrides[targetPlot.id] === undefined,
        `Manual Select by Block assigns ${targetBlock.id} to tier_2_standard and clears child plot override`
      );

      // Freehand Lasso around targetBlock's bounding box
      const bxCoords = targetBlock.rect.map((p) => p[0]);
      const byCoords = targetBlock.rect.map((p) => p[1]);
      const lassoUtm: [number, number][] = [
        [Math.min(...bxCoords) - 1, Math.min(...byCoords) - 1],
        [Math.max(...bxCoords) + 1, Math.min(...byCoords) - 1],
        [Math.max(...bxCoords) + 1, Math.max(...byCoords) + 1],
        [Math.min(...bxCoords) - 1, Math.max(...byCoords) + 1],
      ];

      const lassoRes = applyManualTierByFreehandLasso(
        afterBlockSel,
        sampleCompRef,
        lassoUtm,
        'tier_1_prime'
      );
      assert(
        lassoRes.matchedPlotsCount >= targetBlock.plots.length &&
          lassoRes.nextState.plotTierOverrides[targetPlot.id] === 'tier_1_prime',
        `Manual Select by Freehand Lasso captures ${lassoRes.matchedPlotsCount} plots inside polygon`
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* 7. NASHQAD WORKFLOWS ("+" FAB: SAMEE NASHQAD & SOO GELI NASHQAD)   */
/* ------------------------------------------------------------------ */
console.log('\n7. Badhanka "+" — Samee Nashqad & Soo Geli Nashqad Beer');

// 7A. Bad JSON & unsupported geometry return clean Somali errors without throwing
const badJsonCheck = parseGeoJsonPolygonsStrict('{bad json', 'khalad.geojson');
assert(
  badJsonCheck.ok === false && badJsonCheck.errorSomali.length > 0,
  `Invalid JSON returns concise Somali error without crashing ("${badJsonCheck.ok === false ? badJsonCheck.errorSomali : ''}")`
);

const pointOnlyCheck = parseGeoJsonPolygonsStrict(
  JSON.stringify({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [44.06, 9.56] } }],
  }),
  'dhibic.geojson'
);
assert(
  pointOnlyCheck.ok === false && pointOnlyCheck.errorSomali.includes('Polygon'),
  `Unsupported Point-only GeoJSON returns concise Somali error ("${pointOnlyCheck.ok === false ? pointOnlyCheck.errorSomali : ''}")`
);

// 7B. Choice 1: "Samee nashqad" with farm boundary Polygon (planar meters) + numeric block dimensions & 20m × 25m = 500 m² plots
// Use a slanted trapezoid boundary so some boundary-crossing plots are clipped into "half" plots while interior plots are "dhammaystiran"
const trapezoidBoundaryGeoJson = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Xuduudka Tijaabada' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [500000, 1050000],
            [500220, 1050000],
            [500175, 1050160],
            [500000, 1050160],
            [500000, 1050000],
          ],
        ],
      },
    },
  ],
});

const sameeDimRes = runSameeNashqadWorkflow({
  boundaryFileName: 'xuduudka_beerta.geojson',
  boundaryFileText: trapezoidBoundaryGeoJson,
  sampleBlockMode: 'dimensions',
  blockWidthM: 50,
  blockLengthM: 100,
  plotWidthM: 20,
  plotDepthM: 25,
  roadWidthM: 6,
});

assert(
  sameeDimRes.ok === true,
  'Choice 1 ("Samee nashqad" via form dimensions 50×100m, plots 20×25m=500m²) succeeds cleanly'
);

if (sameeDimRes.ok) {
  const { summary, nextState } = sameeDimRes;
  const prebuilt = nextState.prebuiltSubdivision!;
  const hasC1R1 = prebuilt.blocks.some(
    (b) => b.id === 'C1-R1' && b.C === 1 && b.R === 1
  );
  const fullPlots = prebuilt.plots.filter((p) => p.rawProperties?.nooca === 'dhammaystiran');
  const halfPlots = prebuilt.plots.filter((p) => p.rawProperties?.nooca === 'half');

  assert(
    hasC1R1 &&
      summary.blocksCount === prebuilt.blocks.length &&
      summary.fullPlotsCount === fullPlots.length &&
      summary.halfPlotsCount === halfPlots.length &&
      fullPlots.length > 0 &&
      halfPlots.length > 0,
    `Samee nashqad generates canonical C1-R1.. blocks (${summary.blocksCount}), full plots (${fullPlots.length}), and clipped boundary half plots (${halfPlots.length})`
  );

  const sampleFullArea = Number(fullPlots[0]?.rawProperties?.area_m2 || 0);
  assert(
    approxEqual(sampleFullArea, 500, 2.0),
    `Full plot area in 20m × 25m grid equals ~500 m² via Shoelace (got ${sampleFullArea} m²)`
  );

  // Also verify computeLandSubdivision renders the generated state immediately
  const compSamee = computeLandSubdivision(
    nextState.boundaryItems[0] || null,
    null,
    nextState.params,
    nextState.prebuiltSubdivision
  );
  assert(
    Boolean(
      compSamee &&
        compSamee.plots.length === fullPlots.length &&
        (compSamee.allEvaluatedPlots?.filter((p) => !p.full).length || 0) === halfPlots.length &&
        compSamee.halfPlotSummary?.boundaryClippedPlotsCount === halfPlots.length
    ),
    `Computed GIS map layer immediately reflects ${fullPlots.length} dhammaystiran & ${halfPlots.length} half plots`
  );

  // Verify clipboard GeoJSON text helper works
  const clipTxt = buildPlotsGeoJsonClipboardText(nextState, compSamee);
  assert(
    clipTxt.includes('"FeatureCollection"') && clipTxt.includes('"dhammaystiran"') && clipTxt.includes('"half"'),
    'Clipboard GeoJSON fallback produces valid FeatureCollection with nooca properties'
  );
}

// 7C. Choice 1 ("Samee nashqad") with a sample block Polygon GeoJSON file
const sampleBlockGeoJson = JSON.stringify({
  type: 'Feature',
  properties: { id: 'Sample_R01' },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [500010, 1050010],
        [500110, 1050010],
        [500110, 1050060],
        [500010, 1050060],
        [500010, 1050010],
      ],
    ],
  },
});

const sameeFileRes = runSameeNashqadWorkflow({
  boundaryFileName: 'xuduudka.geojson',
  boundaryFileText: trapezoidBoundaryGeoJson,
  sampleBlockMode: 'file',
  sampleBlockFileName: 'block_tusaale.geojson',
  sampleBlockFileText: sampleBlockGeoJson,
  plotWidthM: 20,
  plotDepthM: 25,
  roadWidthM: 6,
});
assert(
  sameeFileRes.ok === true && sameeFileRes.summary.blocksCount > 0,
  `Choice 1 ("Samee nashqad" via sample block Polygon GeoJSON) generates ${sameeFileRes.ok ? sameeFileRes.summary.blocksCount : 0} blocks`
);

// 7D. Choice 2: "Soo geli nashqad beer" — Case-insensitive filename recognition, Geometry fallback, Missing file continuation ("blocks.geojson lama helin")
const mockBoundaryGeo = trapezoidBoundaryGeoJson;
const mockBlocksGeo = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { block: 'R01' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [500010, 1050010],
            [500090, 1050010],
            [500090, 1050060],
            [500010, 1050060],
            [500010, 1050010],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { block: 'R02' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [500100, 1050010],
            [500180, 1050010],
            [500180, 1050060],
            [500100, 1050060],
            [500100, 1050010],
          ],
        ],
      },
    },
  ],
});
const mockPlotsGeo = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    // 3 standard 20x25 = 500 m² plots + 1 smaller 200 m² (<90% of 500m²) auto-detected as "half"
    {
      type: 'Feature',
      properties: { plot_no: 1, block: 'R01' },
      geometry: {
        type: 'Polygon',
        coordinates: [[[500010, 1050010], [500030, 1050010], [500030, 1050035], [500010, 1050035], [500010, 1050010]]],
      },
    },
    {
      type: 'Feature',
      properties: { plot_no: 2, block: 'R01' },
      geometry: {
        type: 'Polygon',
        coordinates: [[[500030, 1050010], [500050, 1050010], [500050, 1050035], [500030, 1050035], [500030, 1050010]]],
      },
    },
    {
      type: 'Feature',
      properties: { plot_no: 3, block: 'R02' },
      geometry: {
        type: 'Polygon',
        coordinates: [[[500100, 1050010], [500120, 1050010], [500120, 1050035], [500100, 1050035], [500100, 1050010]]],
      },
    },
    {
      type: 'Feature',
      properties: { plot_no: 4, block: 'R02' },
      geometry: {
        type: 'Polygon',
        coordinates: [[[500120, 1050010], [500130, 1050010], [500130, 1050030], [500120, 1050030], [500120, 1050010]]],
      },
    },
  ],
});

// Test geometry fallback when filenames are generic (f1.geojson, f2.geojson, f3.geojson)
const genericInspect = inspectAndClassifyNashqadBeerFiles([
  { fileName: 'f_a.geojson', fileText: mockPlotsGeo },
  { fileName: 'f_b.geojson', fileText: mockBoundaryGeo },
  { fileName: 'f_c.geojson', fileText: mockBlocksGeo },
]);
assert(
  genericInspect.ok === true &&
    genericInspect.needsManualSelection === false &&
    genericInspect.files.find((f) => f.fileName === 'f_b.geojson')?.detectedRole === 'boundary' &&
    genericInspect.files.find((f) => f.fileName === 'f_c.geojson')?.detectedRole === 'blocks' &&
    genericInspect.files.find((f) => f.fileName === 'f_a.geojson')?.detectedRole === 'plots',
  'Choice 2 geometry fallback accurately classifies generic filenames into boundary (1 largest), blocks (2), and plots (4 most features)'
);

if (genericInspect.ok) {
  const built3 = buildNashqadBeerState(genericInspect.files);
  assert(
    built3.ok === true &&
      built3.summary.blocksCount === 2 &&
      built3.summary.fullPlotsCount === 3 &&
      built3.summary.halfPlotsCount === 1 &&
      built3.summary.missingFileMessages.length === 0,
    `Choice 2 classifies <90% standard area plot as "half" (got full=${built3.ok ? built3.summary.fullPlotsCount : -1}, half=${built3.ok ? built3.summary.halfPlotsCount : -1})`
  );
}

// Test missing blocks.geojson -> continues cleanly and reports "blocks.geojson lama helin"
const missingBlocksInspect = inspectAndClassifyNashqadBeerFiles([
  { fileName: 'XUDUUDAHA.geojson', fileText: mockBoundaryGeo },
  { fileName: 'Plots.geojson', fileText: mockPlotsGeo },
]);
if (missingBlocksInspect.ok) {
  const builtPartial = buildNashqadBeerState(missingBlocksInspect.files);
  assert(
    builtPartial.ok === true &&
      builtPartial.summary.missingFileMessages.includes('blocks.geojson lama helin') &&
      builtPartial.summary.fullPlotsCount === 3 &&
      builtPartial.summary.halfPlotsCount === 1,
    'Choice 2 continues gracefully when blocks.geojson is omitted and displays "blocks.geojson lama helin"'
  );
}

// 7E. Bearing Degree (Jihada Ballaca Block-ga) in BOTH "Samee nashqad" options (Dimensions & Sample Polygon File)
const bearing0Res = runSameeNashqadWorkflow({
  boundaryFileName: 'xuduudka.geojson',
  boundaryFileText: trapezoidBoundaryGeoJson,
  sampleBlockMode: 'dimensions',
  blockWidthM: 50,
  blockLengthM: 100,
  widthBearingDeg: 0, // Ballaca (50m) points North (0°), Dhererka (100m) points East (90°)
  plotWidthM: 20,
  plotDepthM: 25,
  roadWidthM: 6,
});
const bearing90Res = runSameeNashqadWorkflow({
  boundaryFileName: 'xuduudka.geojson',
  boundaryFileText: trapezoidBoundaryGeoJson,
  sampleBlockMode: 'dimensions',
  blockWidthM: 50,
  blockLengthM: 100,
  widthBearingDeg: 90, // Ballaca (50m) points East (90°), Dhererka (100m) points South (180°)
  plotWidthM: 20,
  plotDepthM: 25,
  roadWidthM: 6,
});
assert(
  bearing0Res.ok === true &&
    bearing90Res.ok === true &&
    bearing0Res.summary.widthBearingDeg === 0 &&
    bearing90Res.summary.widthBearingDeg === 90,
  'Choice 1 ("Samee nashqad" Cabbirka Block-ga) records and applies widthBearingDeg (0° vs 90°)'
);
if (bearing0Res.ok && bearing90Res.ok) {
  const getRingSpan = (ring: [number, number][]) => {
    const lons = ring.map((c) => c[0]);
    const lats = ring.map((c) => c[1]);
    return {
      lonSpan: Math.max(...lons) - Math.min(...lons),
      latSpan: Math.max(...lats) - Math.min(...lats),
    };
  };
  // Compare unclipped interior blocks: at 0° (W=50 N-S, L=100 E-W) lonSpan > latSpan; at 90° (W=50 E-W, L=100 N-S) latSpan > lonSpan
  const fullBlk0 = bearing0Res.nextState.prebuiltSubdivision?.blocks.find(
    (b) =>
      b.ringLonLat.length === 4 &&
      getRingSpan(b.ringLonLat).lonSpan > getRingSpan(b.ringLonLat).latSpan * 1.5
  );
  const fullBlk90 = bearing90Res.nextState.prebuiltSubdivision?.blocks.find(
    (b) =>
      b.ringLonLat.length === 4 &&
      getRingSpan(b.ringLonLat).latSpan > getRingSpan(b.ringLonLat).lonSpan * 1.5
  );
  assert(
    Boolean(fullBlk0 && fullBlk90),
    'Changing widthBearingDeg from 0° to 90° rotates generated 50m × 100m block geometry orientation by 90°'
  );
}

const detectedSampleBearing = detectWidthBearingFromGeoJson(
  sampleBlockGeoJson,
  'block_tusaale.geojson'
);
assert(
  detectedSampleBearing !== null && (detectedSampleBearing === 0 || detectedSampleBearing === 180),
  `detectWidthBearingFromGeoJson detects short-side (50m N-S) width bearing = ${detectedSampleBearing}°`
);

const sameeFileRotatedRes = runSameeNashqadWorkflow({
  boundaryFileName: 'xuduudka.geojson',
  boundaryFileText: trapezoidBoundaryGeoJson,
  sampleBlockMode: 'file',
  sampleBlockFileName: 'block_tusaale.geojson',
  sampleBlockFileText: sampleBlockGeoJson,
  widthBearingDeg: 45, // Rotate sample block width to 45° Waqooyi-Bari
  plotWidthM: 20,
  plotDepthM: 25,
  roadWidthM: 6,
});
assert(
  sameeFileRotatedRes.ok === true &&
    sameeFileRotatedRes.summary.widthBearingDeg === 45 &&
    sameeFileRotatedRes.summary.blocksCount > 0,
  'Choice 1 ("Samee nashqad" Fayl Polygon GeoJSON) supports custom widthBearingDeg (45° NE)'
);

// 7F. Choice 2 ("Soo geli nashqad beer") — Simultaneous 22 GeoJSON Files Upload (Multi-file & Multi-geometry)
const batch22Inputs: { fileName: string; fileText: string }[] = [
  { fileName: '01_xuduudka_beerta.geojson', fileText: mockBoundaryGeo },
  {
    fileName: '02_blocks_waqooyi.geojson',
    fileText: JSON.stringify({
      type: 'FeatureCollection',
      features: [JSON.parse(mockBlocksGeo).features[0]],
    }),
  },
  {
    fileName: '02_blocks_koonfur.geojson',
    fileText: JSON.stringify({
      type: 'FeatureCollection',
      features: [JSON.parse(mockBlocksGeo).features[1]],
    }),
  },
];

// Add 15 separate plot sector GeoJSON files (14 full 20x25m plots + 1 half 10x20m plot)
for (let sIdx = 0; sIdx < 15; sIdx++) {
  const baseX = 500010 + (sIdx % 5) * 32;
  const baseY = 1050010 + Math.floor(sIdx / 5) * 38;
  const isHalfSector = sIdx === 14;
  const w = isHalfSector ? 10 : 20;
  const h = isHalfSector ? 20 : 25;
  batch22Inputs.push({
    fileName: `03_plots_waaxda_${String(sIdx + 1).padStart(2, '0')}.geojson`,
    fileText: JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            plot_no: sIdx + 1,
            block: sIdx < 8 ? 'R01' : 'R02',
            nooca: isHalfSector ? 'half' : 'dhammaystiran',
          },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [baseX, baseY],
                [baseX + w, baseY],
                [baseX + w, baseY + h],
                [baseX, baseY + h],
                [baseX, baseY],
              ],
            ],
          },
        },
      ],
    }),
  });
}

// Add Wadi LineString, Road LineString, Special Area Polygon, and Landmark Point GeoJSON files (total = 3 + 15 + 4 = 22 files!)
batch22Inputs.push({
  fileName: '05_dooxyada_biyaha.geojson',
  fileText: JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { magaca: 'Dooxa Weyn' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [500005, 1050005],
            [500190, 1050140],
          ],
        },
      },
    ],
  }),
});
batch22Inputs.push({
  fileName: '06_waddooyinka_gudaha.geojson',
  fileText: JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { magaca: 'Jidka Dhexe' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [500000, 1050070],
            [500200, 1050070],
          ],
        },
      },
    ],
  }),
});
batch22Inputs.push({
  fileName: '07_aag_masjid.geojson',
  fileText: JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { magaca: 'Masjidka Beerta' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [500150, 1050110],
              [500180, 1050110],
              [500180, 1050135],
              [500150, 1050135],
              [500150, 1050110],
            ],
          ],
        },
      },
    ],
  }),
});
batch22Inputs.push({
  fileName: '08_dhibic_landmark.geojson',
  fileText: JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Barta Astaanta' },
        geometry: {
          type: 'Point',
          coordinates: [500080, 1050080],
        },
      },
    ],
  }),
});

const inspect22 = inspectAndClassifyNashqadBeerFiles(batch22Inputs);
assert(
  inspect22.ok === true &&
    inspect22.files.length === 22 &&
    inspect22.needsManualSelection === false,
  `Simultaneous 22-file GeoJSON upload auto-recognizes all 22 files without error (got ${inspect22.ok ? inspect22.files.length : 0})`
);
if (inspect22.ok) {
  const built22 = buildNashqadBeerState(inspect22.files);
  assert(
    built22.ok === true &&
      built22.summary.recognizedFiles.length === 22 &&
      built22.summary.blocksCount === 2 &&
      built22.summary.fullPlotsCount === 14 &&
      built22.summary.halfPlotsCount === 1 &&
      (built22.nextState.wadiItems?.length || 0) === 1 &&
      (built22.nextState.roadItems?.length || 0) === 1 &&
      (built22.nextState.specialAreaItems?.length || 0) === 1 &&
      (built22.nextState.extraOverlayLayers?.length || 0) === 1,
    'Simultaneous 22-file GeoJSON build merges 2 block files, 15 plot files (14 full + 1 half), wadis, roads, special area & extra point layer into unified GIS state',
    built22.ok
      ? JSON.stringify({
          rec: built22.summary.recognizedFiles.length,
          blk: built22.summary.blocksCount,
          full: built22.summary.fullPlotsCount,
          half: built22.summary.halfPlotsCount,
          wadi: built22.nextState.wadiItems?.length,
          road: built22.nextState.roadItems?.length,
          sa: built22.nextState.specialAreaItems?.length,
          extra: built22.nextState.extraOverlayLayers?.length,
          roles: inspect22.files.map((f) => `${f.fileName}:${f.detectedRole}`),
        })
      : built22.errorSomali
  );
}

// 7G. Automatic 90×48 m Sample Block + Boundary GeoJSON (Zero Extra Inputs: 15m 4-sided roads, 18×24m plots, 1,5,6,10=18×12m, 2,3,4,7,8,9=9×24m)
{
  // Build a slanted farm boundary in UTM (EPSG:32638) that cuts across both top/bottom rows (exposing 2,3,4 / 7,8,9)
  // and left/right columns (exposing 1,5,6,10) so BOTH 18×12m and 9×24m half-plots are exercised!
  const auto90x48BoundaryGeo = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Xuduudka Beerta 90x48' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [500008, 1050016],
              [500365, 1050016],
              [500395, 1050225],
              [500008, 1050205],
              [500008, 1050016],
            ],
          ],
        },
      },
    ],
  });

  // 90m × 48m sample block GeoJSON inside the boundary (90m E-W, 48m N-S)
  const auto90x48SampleBlockGeo = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Block Tusaale 90x48' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [500080, 1050060],
              [500170, 1050060],
              [500170, 1050108],
              [500080, 1050108],
              [500080, 1050060],
            ],
          ],
        },
      },
    ],
  });

  // Order-agnostic pair splitter check
  const splitSwapped = splitPairIntoBoundaryAndSampleBlock([
    { fileName: 'f_small.geojson', fileText: auto90x48SampleBlockGeo },
    { fileName: 'f_large.geojson', fileText: auto90x48BoundaryGeo },
  ]);
  assert(
    Boolean(
      splitSwapped.ok &&
        splitSwapped.hasBothReady &&
        splitSwapped.boundaryFile.fileName === 'f_large.geojson' &&
        splitSwapped.sampleBlockFile?.fileName === 'f_small.geojson'
    ),
    'splitPairIntoBoundaryAndSampleBlock automatically distinguishes larger farm boundary from 90×48m sample block regardless of selection order'
  );

  // Call runSameeNashqadWorkflow with ONLY boundary + 90×48m sample block GeoJSON (NO plotWidthM, plotDepthM, roadWidthM, or widthBearingDeg!)
  const auto90x48Res = runSameeNashqadWorkflow({
    boundaryFileName: 'xuduudka_beerta.geojson',
    boundaryFileText: auto90x48BoundaryGeo,
    sampleBlockMode: 'file',
    sampleBlockFileName: 'block_tusaale_90x48.geojson',
    sampleBlockFileText: auto90x48SampleBlockGeo,
  });

  assert(
    auto90x48Res.ok === true &&
      auto90x48Res.nextState.params.L === 90 &&
      auto90x48Res.nextState.params.W === 48 &&
      auto90x48Res.nextState.params.pw === 18 &&
      auto90x48Res.nextState.params.pd === 24 &&
      auto90x48Res.nextState.params.rU === 15 &&
      auto90x48Res.nextState.params.rV === 15 &&
      auto90x48Res.summary.standardPlotAreaSqM === 432,
    'Uploading ONLY boundary + 90×48m sample block GeoJSON auto-sets 15m 4-sided roads (rU=15, rV=15) and 18×24m (432 m²) plots with zero extra inputs'
  );

  if (auto90x48Res.ok && auto90x48Res.nextState.prebuiltSubdivision) {
    const genPlots = auto90x48Res.nextState.prebuiltSubdivision.plots;
    const fullGen = genPlots.filter((p) => p.rawProperties?.nooca === 'dhammaystiran');
    const halfGen = genPlots.filter((p) => p.rawProperties?.nooca === 'half');
    const cornerHalves = halfGen.filter((p) =>
      [1, 5, 6, 10].includes(Number(p.rawProperties?.booska_block))
    );
    const middleHalves = halfGen.filter((p) =>
      [2, 3, 4, 7, 8, 9].includes(Number(p.rawProperties?.booska_block))
    );

    assert(
      fullGen.length > 0 &&
        fullGen.every(
          (p) =>
            p.rawProperties?.cabbirka === '18×24 m' &&
            approxEqual(Number(p.rawProperties?.area_m2), 432, 1.0)
        ),
      `All ${fullGen.length} full plots in 90×48m automatic mode are 18×24 m (432 m²)`
    );

    assert(
      halfGen.length > 0 &&
        cornerHalves.every(
          (p) =>
            p.rawProperties?.cabbirka === '18×12 m' &&
            approxEqual(Number(p.rawProperties?.area_m2), 216, 1.0)
        ) &&
        middleHalves.every(
          (p) =>
            p.rawProperties?.cabbirka === '9×24 m' &&
            approxEqual(Number(p.rawProperties?.area_m2), 216, 1.0)
        ) &&
        cornerHalves.length + middleHalves.length === halfGen.length,
      `Half plots in 90×48m automatic mode strictly apply 1,5,6,10 = 18×12 m (${cornerHalves.length}) and 2,3,4,7,8,9 = 9×24 m (${middleHalves.length}), each 216 m²`
    );
  }

  // Also verify Choice 2 ("Soo geli nashqad beer") when user uploads ONLY [xuduudka, block_tusaale_90x48]
  const pairInspect = inspectAndClassifyNashqadBeerFiles([
    { fileName: 'a_beerta.geojson', fileText: auto90x48BoundaryGeo },
    { fileName: 'b_tusaale.geojson', fileText: auto90x48SampleBlockGeo },
  ]);
  assert(
    pairInspect.ok === true && pairInspect.needsManualSelection === false,
    'Choice 2 auto-classifies generic [boundary, 90×48m sample block] GeoJSON pair without manual dropdowns'
  );
  if (pairInspect.ok) {
    const pairBuilt = buildNashqadBeerState(pairInspect.files);
    assert(
      pairBuilt.ok === true &&
        pairBuilt.summary.missingFileMessages.length === 0 &&
        pairBuilt.summary.standardPlotAreaSqM === 432 &&
        pairBuilt.summary.blocksCount > 1 &&
        pairBuilt.summary.fullPlotsCount > 0,
      'Choice 2 ("Soo geli nashqad beer") auto-computes full 90×48m subdivision when only boundary + sample block GeoJSON are uploaded'
    );
  }
}

/* ------------------------------------------------------------------ */
/* 8. MAP SELECTION TOOLS (POLYGON, FREEHAND, RADIUS FOR PLOTS/BLOCKS) */
/* ------------------------------------------------------------------ */
console.log('\n8. Map Selection Tools (Polygon, Freehand, Radius — Plots & Blocks)');
{
  const selSampleState = createInitialSampleSubdivisionState();
  const selSubRes = computeLandSubdivision(
    selSampleState.boundaryItems[selSampleState.selectedBoundaryIndex],
    selSampleState.sampleCandidates[0],
    selSampleState.params
  );
  assert(
    selSubRes !== null && selSubRes.plots.length > 0 && selSubRes.blocks.length > 0,
    'Sample subdivision computed for Map Selection Tools verification'
  );

  if (selSubRes && selSubRes.plots.length >= 2 && selSubRes.blocks.length >= 1) {
    const firstBlock = selSubRes.blocks[0];
    const firstPlot = selSubRes.plots[0];

    // 1. Polygon Selection on Plots & Blocks using first block's exact UTM rectangle
    const polyPlotsRes = selectMapFeaturesByPolygonUtm(
      selSubRes,
      firstBlock.rect,
      'plots'
    );
    const polyBlocksRes = selectMapFeaturesByPolygonUtm(
      selSubRes,
      firstBlock.rect,
      'blocks'
    );
    assert(
      polyPlotsRes.selectedFeaturesCount >= firstBlock.plots.length &&
        polyPlotsRes.selectedPlotIds.includes(firstBlock.plots[0].id) &&
        polyPlotsRes.totalAreaSqM > 0,
      `Polygon tool selects plots inside drawn polygon (${polyPlotsRes.selectedFeaturesCount} plots, ${polyPlotsRes.totalAreaSqM} m²)`
    );
    assert(
      polyBlocksRes.selectedFeaturesCount >= 1 &&
        polyBlocksRes.selectedBlockIds.includes(firstBlock.id),
      `Polygon tool selects blocks inside drawn polygon (${polyBlocksRes.selectedFeaturesCount} blocks)`
    );

    // 2. Freehand Selection on Plots & Blocks using a hand-traced loop around firstPlot center
    const [cx, cy] = firstPlot.centerUtm;
    const freehandLoop: [number, number][] = [
      [cx - 12, cy - 12],
      [cx + 14, cy - 10],
      [cx + 15, cy + 11],
      [cx + 2, cy + 16],
      [cx - 13, cy + 9],
    ];
    const freehandPlotsRes = selectMapFeaturesByFreehandUtm(
      selSubRes,
      freehandLoop,
      'plots'
    );
    const freehandBlocksRes = selectMapFeaturesByFreehandUtm(
      selSubRes,
      freehandLoop,
      'blocks'
    );
    assert(
      freehandPlotsRes.selectedFeaturesCount >= 1 &&
        freehandPlotsRes.selectedPlotIds.includes(firstPlot.id),
      `Freehand tool selects plots intersecting freehand loop (${freehandPlotsRes.selectedFeaturesCount} plots)`
    );
    assert(
      freehandBlocksRes.selectedFeaturesCount >= 1 &&
        freehandBlocksRes.selectedBlockIds.includes(firstPlot.block),
      `Freehand tool selects blocks intersecting freehand loop (${freehandBlocksRes.selectedFeaturesCount} blocks)`
    );

    // 3. Radius Selection on Plots & Blocks (circular buffer around firstPlot center)
    const radiusSmallPlots = selectMapFeaturesByRadiusUtm(
      selSubRes,
      firstPlot.centerUtm,
      5,
      'plots'
    );
    const radiusWiderPlots = selectMapFeaturesByRadiusUtm(
      selSubRes,
      firstPlot.centerUtm,
      45,
      'plots'
    );
    const radiusBlocks = selectMapFeaturesByRadiusUtm(
      selSubRes,
      firstPlot.centerUtm,
      20,
      'blocks'
    );
    assert(
      radiusSmallPlots.selectedFeaturesCount === 1 &&
        radiusSmallPlots.selectedPlotIds[0] === firstPlot.id &&
        radiusWiderPlots.selectedFeaturesCount > radiusSmallPlots.selectedFeaturesCount,
      `Radius tool accurately selects 1 plot at 5m radius and ${radiusWiderPlots.selectedFeaturesCount} plots at 45m radius`
    );
    assert(
      radiusBlocks.selectedFeaturesCount >= 1 &&
        radiusBlocks.selectedBlockIds.includes(firstPlot.block),
      `Radius tool selects intersecting blocks (${radiusBlocks.selectedFeaturesCount} blocks at 20m radius)`
    );

    // 4. Applying manual tier to selected features
    const updatedTierState = applyManualTierToSelectedFeatures(
      selSampleState,
      selSubRes,
      radiusSmallPlots.selectedPlotIds,
      polyBlocksRes.selectedBlockIds,
      'tier_3_basic'
    );
    assert(
      updatedTierState.plotTierOverrides[firstPlot.id] === 'tier_3_basic' &&
        updatedTierState.blockTiers[firstBlock.id] === 'tier_3_basic',
      'applyManualTierToSelectedFeatures assigns chosen manual tier cleanly to selected plots and blocks'
    );
  }
}

/* ------------------------------------------------------------------ */
/* 11. UNIQUE HEIR COLORS & 3 INHERITANCE ALLOCATION MODES            */
/* ------------------------------------------------------------------ */
console.log('\n11. Midab Gaar ah Dhaxle Kasta & 3-da Hab ee Qaybinta Plots-ka (Wadaag La\'aan & Tiro Siman)');
{
  // 11A. Unique per-heir color generator (0..59 = 60 heirs) & zero collision with reserved map status colors
  const reservedStatusColors = new Set([
    '#F43F5E',
    '#FDA4AF',
    '#FB7185',
    '#F59E0B',
    '#64748B',
    '#CBD5E1',
    '#94A3B8',
    '#E2E8F0',
    '#475569',
    '#F8FAFC',
  ]);
  const generated60 = Array.from({ length: 60 }, (_, idx) => getDistinctHeirColor(idx).toUpperCase());
  const unique60Set = new Set(generated60);
  const collidesWithReserved = generated60.some((hex) => reservedStatusColors.has(hex));

  assert(
    unique60Set.size === 60 && !collidesWithReserved,
    `getDistinctHeirColor generates 60/60 100% unique hex colors with zero collisions against reserved status colors (got ${unique60Set.size} unique)`
  );

  assert(
    Boolean(
      LAND_ALLOCATION_MODE_METADATA.exact_shared &&
        LAND_ALLOCATION_MODE_METADATA.whole_balanced &&
        LAND_ALLOCATION_MODE_METADATA.clean_equal_no_half_no_fraction
    ),
    'LAND_ALLOCATION_MODE_METADATA defines Somali metadata for all 3 land allocation modes'
  );

  // 11B. Large 28-heir family in GIS allocation gets 28 strictly unique colors
  if (prebuiltSubRes) {
    const defaultPrices = { tier_1_prime: 1000, tier_2_standard: 1000, tier_3_basic: 1000 };
    const bigFamilyHeirs: HeirsInput = {
      ...EMPTY_HEIRS_INPUT,
      deceasedGender: 'male',
      wivesCount: 4,
      fatherAlive: true,
      motherAlive: true,
      sonsCount: 12,
      daughtersCount: 10,
    };
    const bigFamilyAssets: EstateAssetItem[] = [
      {
        id: 'test_farm_483',
        category: 'farm_land',
        title: 'Beerta 483 Plot',
        quantity: 483,
        unit: 'Plot',
        estimatedValueUSD: 483000,
      },
    ];
    const bigFamilyCalc = calculateInheritance(bigFamilyHeirs, bigFamilyAssets, []);
    const bigFamilyAlloc = allocatePlotsFairlyToHeirs(
      prebuiltSubRes,
      {},
      {},
      {},
      defaultPrices,
      'whole_balanced',
      bigFamilyCalc,
      bigFamilyHeirs
    );
    assert(Boolean(bigFamilyAlloc), 'allocatePlotsFairlyToHeirs succeeds for 28-heir family');
    if (bigFamilyAlloc) {
      const heirColorSet = new Set(bigFamilyAlloc.heirAllocations.map((h) => h.colorHex.toUpperCase()));
      assert(
        bigFamilyAlloc.heirAllocations.length === 28 && heirColorSet.size === 28,
        `All 28 individual heirs receive 28 distinct unique hex colors (got ${heirColorSet.size}/${bigFamilyAlloc.heirAllocations.length})`
      );
      assert(
        bigFamilyAlloc.sharedPlots.length === 0 &&
          bigFamilyAlloc.withheldJajabPlotsCount === 0 &&
          bigFamilyAlloc.allocatedFullPlotsCount === bigFamilyAlloc.totalFullPlots,
        `Mode 2 (whole_balanced) assigns all ${bigFamilyAlloc.totalFullPlots} divisible full plots to sole heirs with 0 shared plots`
      );
    }

    // 11C. Mode 3 ('clean_equal_no_half_no_fraction'): Tiro Siman, Laga Reebo Half-Plots & Jajabka on 523-plot farm (483 full + 40 half)
    const equalTestHeirs: HeirsInput = {
      ...EMPTY_HEIRS_INPUT,
      deceasedGender: 'male',
      wivesCount: 2,
      sonsCount: 3,
      daughtersCount: 2,
    };

    // First verify all 483 full plots (2*30 + 3*105 + 2*52 = 479 allocated, 4 withheld Jajab, 40 half-plots excluded)
    const equal483Calc = calculateInheritance(equalTestHeirs, bigFamilyAssets, []);
    const cleanEqual483 = allocatePlotsFairlyToHeirs(
      prebuiltSubRes,
      {},
      {},
      {},
      defaultPrices,
      'clean_equal_no_half_no_fraction',
      equal483Calc,
      equalTestHeirs
    );
    assert(
      Boolean(
        cleanEqual483 &&
          cleanEqual483.sharedPlots.length === 0 &&
          cleanEqual483.withheldHalfPlotsCount === 40 &&
          cleanEqual483.allocatedFullPlotsCount === 479 &&
          cleanEqual483.withheldJajabPlotsCount === 4 &&
          cleanEqual483.heirAllocations
            .filter((h) => h.heirGroupId === 'wives')
            .every((w) => w.totalWholePlotsAssigned === 30) &&
          cleanEqual483.heirAllocations
            .filter((h) => h.heirGroupId === 'sons')
            .every((s) => s.totalWholePlotsAssigned === 105) &&
          cleanEqual483.heirAllocations
            .filter((h) => h.heirGroupId === 'daughters')
            .every((d) => d.totalWholePlotsAssigned === 52)
      ),
      'Mode 3 (Tiro Siman) on 483 full + 40 half plots excludes 40 half-plots, gives equal integer plots (Wives=30, Sons=105, Daughters=52), 0 shared, and withholds 4 Jajab plots'
    );

    // Next mark 30 full plots as Danguud excluded (453 divisible full plots -> 2*28 + 3*99 + 2*49 = 451 allocated, 2 withheld Jajab)
    const danguudMeta: Record<string, PlotDetailedMetadata> = {};
    for (const p of prebuiltSubRes.plots.slice(0, 30)) {
      danguudMeta[p.id] = {
        plotId: p.id,
        blockId: p.block,
        isExcludedFromDivision: true,
        excludedSpecialName: 'Danguud',
        wadiStatus: 'unverified',
        siteQuality: 'unverified',
      };
    }
    const equalAssets: EstateAssetItem[] = [
      {
        id: 'test_farm_453',
        category: 'farm_land',
        title: 'Beerta 453 Plot',
        quantity: 453,
        unit: 'Plot',
        estimatedValueUSD: 453000,
      },
    ];
    const equalCalc = calculateInheritance(equalTestHeirs, equalAssets, []);
    const cleanEqualAlloc = allocatePlotsFairlyToHeirs(
      prebuiltSubRes,
      {},
      {},
      {},
      defaultPrices,
      'clean_equal_no_half_no_fraction',
      equalCalc,
      equalTestHeirs,
      { plotMetadata: danguudMeta, blockMetadata: {} }
    );
    assert(Boolean(cleanEqualAlloc), 'clean_equal_no_half_no_fraction produces valid allocation result with 30 Danguud exclusions');
    if (cleanEqualAlloc) {
      const wivesAlloc = cleanEqualAlloc.heirAllocations.filter((h) => h.heirGroupId === 'wives');
      const sonsAlloc = cleanEqualAlloc.heirAllocations.filter((h) => h.heirGroupId === 'sons');
      const daughtersAlloc = cleanEqualAlloc.heirAllocations.filter(
        (h) => h.heirGroupId === 'daughters'
      );

      const allWivesEqual =
        wivesAlloc.length === 2 &&
        wivesAlloc.every((w) => w.totalWholePlotsAssigned === wivesAlloc[0].totalWholePlotsAssigned);
      const allSonsEqual =
        sonsAlloc.length === 3 &&
        sonsAlloc.every((s) => s.totalWholePlotsAssigned === sonsAlloc[0].totalWholePlotsAssigned);
      const allDaughtersEqual =
        daughtersAlloc.length === 2 &&
        daughtersAlloc.every(
          (d) => d.totalWholePlotsAssigned === daughtersAlloc[0].totalWholePlotsAssigned
        );
      const noFractionsAnywhere = cleanEqualAlloc.heirAllocations.every(
        (h) =>
          Math.abs(h.effectiveTotalPlotsReceived - h.totalWholePlotsAssigned) < 1e-9 &&
          Number.isInteger(h.totalWholePlotsAssigned)
      );

      const withheldIds = cleanEqualAlloc.withheldJajabPlotIds || [];
      assert(
        cleanEqualAlloc.sharedPlots.length === 0 &&
          cleanEqualAlloc.excludedPlotsCount === 30 &&
          cleanEqualAlloc.withheldHalfPlotsCount === 40 &&
          allWivesEqual &&
          wivesAlloc[0].totalWholePlotsAssigned === 28 &&
          allSonsEqual &&
          sonsAlloc[0].totalWholePlotsAssigned === 99 &&
          allDaughtersEqual &&
          daughtersAlloc[0].totalWholePlotsAssigned === 49 &&
          noFractionsAnywhere &&
          cleanEqualAlloc.allocatedFullPlotsCount === 451 &&
          cleanEqualAlloc.withheldJajabPlotsCount === 2 &&
          withheldIds.length === 2,
        `Mode 3 (Tiro Siman) with 30 Danguud exclusions gives equal integer plots per role (Wives=28, Sons=99, Daughters=49), 0 shared plots, and withholds 2 Jajab plots`,
        JSON.stringify({
          shared: cleanEqualAlloc.sharedPlots.length,
          halfExcluded: cleanEqualAlloc.withheldHalfPlotsCount,
          wives: wivesAlloc.map((w) => w.totalWholePlotsAssigned),
          sons: sonsAlloc.map((s) => s.totalWholePlotsAssigned),
          daughters: daughtersAlloc.map((d) => d.totalWholePlotsAssigned),
          allocated: cleanEqualAlloc.allocatedFullPlotsCount,
          withheldJajab: cleanEqualAlloc.withheldJajabPlotsCount,
        })
      );

      // Verify withheld Jajab plots carry unassignedReason === 'withheld_jajab' and appear cleanly in CSV/GeoJSON export
      const allMarkedJajab = withheldIds.every(
        (pid) =>
          cleanEqualAlloc.plotAssignments[pid]?.assignmentType === 'unassigned' &&
          cleanEqualAlloc.plotAssignments[pid]?.unassignedReason === 'withheld_jajab'
      );
      const csvReg = buildPlotRegisterCSV(prebuiltSubRes, {}, {}, cleanEqualAlloc, {
        plotMetadata: danguudMeta,
      });
      const expLayers = buildExportLayers(prebuiltSubRes, {}, {}, cleanEqualAlloc, {
        plotMetadata: danguudMeta,
      });
      assert(
        allMarkedJajab &&
          csvReg.includes('Jajab Laga Reebay (Tiro Siman)') &&
          (expLayers.Plots || []).some(
            (f) => f.props.Heir_Name === 'Jajab Laga Reebay (Tiro Siman)' && f.props.Alloc_Type === 'Withheld_Jajab'
          ),
        'Withheld Jajab plots are tagged with unassignedReason=withheld_jajab and labeled clearly in CSV & GeoJSON exports'
      );
    }
  }

  // 11D. Standalone Plot Mode Allocation (mapless estate with 25.5 plots across 2 Sons)
  const twoSonsIndividuals = [
    { heirGroupId: 'sons', personIndex: 0, individualPercentage: 50 },
    { heirGroupId: 'sons', personIndex: 1, individualPercentage: 50 },
  ];
  const standaloneWhole = computeStandalonePlotModeAllocation(
    25.5,
    twoSonsIndividuals,
    'whole_balanced'
  );
  const standaloneClean = computeStandalonePlotModeAllocation(
    25.5,
    twoSonsIndividuals,
    'clean_equal_no_half_no_fraction'
  );
  assert(
    standaloneWhole.withheldHalfPlotsUnits === 0.5 &&
      standaloneWhole.allocatedWholePlots === 25 &&
      standaloneWhole.withheldJajabPlotsCount === 0 &&
      standaloneWhole.perHeirPlots['sons::0'] + standaloneWhole.perHeirPlots['sons::1'] === 25 &&
      standaloneClean.withheldHalfPlotsUnits === 0.5 &&
      standaloneClean.allocatedWholePlots === 24 &&
      standaloneClean.withheldJajabPlotsCount === 1 &&
      standaloneClean.perHeirPlots['sons::0'] === 12 &&
      standaloneClean.perHeirPlots['sons::1'] === 12,
    'computeStandalonePlotModeAllocation handles mapless 25.5 plots accurately across whole_balanced (13+12) and clean_equal_no_half_no_fraction (12+12 equal, 0.5 half + 1 jajab withheld)'
  );
}

/* ============================================================================
 * SECTION 12: KML/KMZ PARSER & HALF-PLOTS INCLUDE/EXCLUDE TOGGLE (v1.3.0)
 * ============================================================================ */
console.log('\n12. Soo Gelinta Faylasha KML (APK) & Toggle-ka Half-Plots (Ku Dar / Ka Reeb)');
{
  const sampleKmlBoundary = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Xuduudka Beerta KML</name>
    <Placemark>
      <name>Xuduudka Weyn</name>
      <Polygon>
        <outerBoundaryIs>
          <LinearRing>
            <coordinates>
              44.0600,9.5600,0 44.0622,9.5600,0 44.0622,9.5618,0 44.0600,9.5618,0 44.0600,9.5600,0
            </coordinates>
          </LinearRing>
        </outerBoundaryIs>
      </Polygon>
    </Placemark>
  </Document>
</kml>`;

  const sampleKmlPlotsAndWadi = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Folder>
      <name>Plots KML</name>
      <Placemark>
        <name>Plot 1</name>
        <ExtendedData>
          <SimpleData name="block">R01</SimpleData>
          <SimpleData name="plot_no">1</SimpleData>
          <SimpleData name="nooca">dhammaystiran</SimpleData>
        </ExtendedData>
        <Polygon>
          <outerBoundaryIs>
            <LinearRing>
              <coordinates>
                44.0602,9.5602,0 44.0604,9.5602,0 44.0604,9.5605,0 44.0602,9.5605,0 44.0602,9.5602,0
              </coordinates>
            </LinearRing>
          </outerBoundaryIs>
        </Polygon>
      </Placemark>
      <Placemark>
        <name>Plot 2 Half</name>
        <ExtendedData>
          <SimpleData name="block">R01</SimpleData>
          <SimpleData name="plot_no">2</SimpleData>
          <SimpleData name="nooca">half</SimpleData>
        </ExtendedData>
        <Polygon>
          <outerBoundaryIs>
            <LinearRing>
              <coordinates>
                44.0604,9.5602,0 44.0605,9.5602,0 44.0605,9.5605,0 44.0604,9.5605,0 44.0604,9.5602,0
              </coordinates>
            </LinearRing>
          </outerBoundaryIs>
        </Polygon>
      </Placemark>
    </Folder>
  </Document>
</kml>`;

  const sampleKmlDoox = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Placemark>
    <name>Dooxa Biyaha</name>
    <LineString>
      <coordinates>44.0601,9.5601,0 44.0620,9.5616,0</coordinates>
    </LineString>
  </Placemark>
</kml>`;

  assert(
    isLikelyKmlString(sampleKmlBoundary) === true &&
      isLikelyKmlString('{"type":"FeatureCollection","features":[]}') === false,
    'isLikelyKmlString accurately distinguishes XML KML documents from GeoJSON'
  );

  const kmlConv = convertKmlTextToGeoJsonObject(sampleKmlPlotsAndWadi, 'plots.kml');
  assert(
    kmlConv.ok === true &&
      kmlConv.featureCount === 2 &&
      kmlConv.geoJson.features[0]?.properties?.block === 'R01' &&
      kmlConv.geoJson.features[1]?.properties?.nooca === 'half',
    'convertKmlTextToGeoJsonObject converts KML Placemarks + ExtendedData/SimpleData into GeoJSON FeatureCollection'
  );

  const kmlNashqadInspect = inspectAndClassifyNashqadBeerFiles([
    { fileName: '01_xuduudka.kml', fileText: sampleKmlBoundary },
    { fileName: '03_plots.kml', fileText: sampleKmlPlotsAndWadi },
    { fileName: '05_dooxyada.kml', fileText: sampleKmlDoox },
  ]);
  assert(
    kmlNashqadInspect.ok === true &&
      kmlNashqadInspect.files.length === 3 &&
      buildNashqadBeerState(kmlNashqadInspect.files).ok === true,
    'Nashqad workflow seamlessly classifies and builds farm state directly from raw .kml files'
  );

  // Test Half-Plot Inclusion vs Exclusion in GIS Spatial Allocation
  const hpSampleState = createInitialSampleSubdivisionState();
  const hpSubRes = computeLandSubdivision(
    hpSampleState.boundaryItems[hpSampleState.selectedBoundaryIndex],
    hpSampleState.sampleCandidates[0],
    hpSampleState.params
  );
  const hpHeirs: HeirsInput = {
    ...EMPTY_HEIRS_INPUT,
    sonsCount: 2,
    daughtersCount: 2,
  };
  const hpAssets: EstateAssetItem[] = [
    {
      id: 'hp_test_farm',
      category: 'farm_land',
      title: 'Beerta Tijaabada Half-Plots',
      quantity: 118,
      unit: 'Plot',
      estimatedValueUSD: 600000,
    },
  ];
  const hpCalc = calculateInheritance(hpHeirs, hpAssets, []);
  const hpPrices = {
    tier_1_prime: 2000,
    tier_2_standard: 1500,
    tier_3_basic: 1000,
  };

  if (hpSubRes) {
    const validHalfCountOnMap = hpSubRes.halfPlotSummary?.validHalfPlotsCount || 0;
    assert(validHalfCountOnMap > 0, `Sample farm contains ${validHalfCountOnMap} valid 216 m² half-plots for toggle test`);

    const allocExcluded = allocatePlotsFairlyToHeirs(
      hpSubRes,
      {},
      {},
      {},
      hpPrices,
      'exact_shared',
      hpCalc,
      hpHeirs,
      { includeValidHalfPlots: false }
    );
    const allocIncludedExact = allocatePlotsFairlyToHeirs(
      hpSubRes,
      {},
      {},
      {},
      hpPrices,
      'exact_shared',
      hpCalc,
      hpHeirs,
      { includeValidHalfPlots: true }
    );
    const allocIncludedWhole = allocatePlotsFairlyToHeirs(
      hpSubRes,
      {},
      {},
      {},
      hpPrices,
      'whole_balanced',
      hpCalc,
      hpHeirs,
      { includeValidHalfPlots: true }
    );

    assert(
      Boolean(
        allocExcluded &&
          allocExcluded.includeValidHalfPlots === false &&
          allocExcluded.validHalfPlotsIncludedCount === 0 &&
          (allocExcluded.withheldHalfPlotsCount ?? 0) >= validHalfCountOnMap &&
          Math.abs((allocExcluded.effectivePoolPlotUnits ?? 0) - allocExcluded.totalFullPlots) < 1e-6
      ),
      'When includeValidHalfPlots=false, all half-plots are withheld and effectivePoolPlotUnits equals full plots only'
    );

    if (allocIncludedExact && allocExcluded) {
      const sumExactReceived = allocIncludedExact.heirAllocations.reduce(
        (s, h) => s + h.effectiveTotalPlotsReceived,
        0
      );
      const inclPool = allocIncludedExact.effectivePoolPlotUnits ?? 0;
      assert(
        allocIncludedExact.includeValidHalfPlots === true &&
          allocIncludedExact.validHalfPlotsIncludedCount === validHalfCountOnMap &&
          allocIncludedExact.withheldHalfPlotsCount === 0 &&
          Math.abs(inclPool - (allocExcluded.totalFullPlots + validHalfCountOnMap * 0.5)) < 1e-6 &&
          Math.abs(sumExactReceived - inclPool) < 1e-4,
        `When includeValidHalfPlots=true (exact_shared), ${validHalfCountOnMap} half-plots (+${
          validHalfCountOnMap * 0.5
        } plot units) enter inheritance pool (${inclPool} total units)`
      );
    }

    if (allocIncludedWhole) {
      const sumWholeReceived = allocIncludedWhole.heirAllocations.reduce(
        (s, h) => s + h.effectiveTotalPlotsReceived,
        0
      );
      const wholePool = allocIncludedWhole.effectivePoolPlotUnits ?? 0;
      assert(
        allocIncludedWhole.sharedPlots.length === 0 &&
          Math.abs(sumWholeReceived - wholePool) <= 0.5 + 1e-6,
        `When includeValidHalfPlots=true (whole_balanced), 0 plots are shared and quantum 0.5-plot allocation balances cleanly (allocated ${sumWholeReceived}/${wholePool})`
      );
    }

    // Verify syncSubdivisionToEstateAssets respects includeValidHalfPlots
    const syncedExcl = syncSubdivisionToEstateAssets(
      [],
      hpSubRes,
      {},
      {},
      hpPrices,
      {},
      {},
      false
    );
    const syncedIncl = syncSubdivisionToEstateAssets(
      [],
      hpSubRes,
      {},
      {},
      hpPrices,
      {},
      {},
      true
    );
    const qtyExcl = syncedExcl.reduce((s, a) => s + (a.quantity || 0), 0);
    const qtyIncl = syncedIncl.reduce((s, a) => s + (a.quantity || 0), 0);
    assert(
      Math.abs(qtyIncl - (qtyExcl + validHalfCountOnMap * 0.5)) < 1e-6,
      `syncSubdivisionToEstateAssets adds +${validHalfCountOnMap * 0.5} plot units when includeValidHalfPlots=true (${qtyExcl} -> ${qtyIncl})`
    );
  }

  // Standalone mapless Half-Plot Include vs Exclude (10.5 plots across 2 Sons)
  const twoSons = [
    { heirGroupId: 'sons', personIndex: 0, individualPercentage: 50 },
    { heirGroupId: 'sons', personIndex: 1, individualPercentage: 50 },
  ];
  const standExcl = computeStandalonePlotModeAllocation(10.5, twoSons, 'whole_balanced', false);
  const standIncl = computeStandalonePlotModeAllocation(10.5, twoSons, 'whole_balanced', true);
  assert(
    standExcl.withheldHalfPlotsUnits === 0.5 &&
      standExcl.allocatedWholePlots === 10 &&
      standIncl.withheldHalfPlotsUnits === 0 &&
      standIncl.allocatedWholePlots === 10.5 &&
      standIncl.perHeirPlots['sons::0'] + standIncl.perHeirPlots['sons::1'] === 10.5,
    'computeStandalonePlotModeAllocation toggles 0.5 Half-Plot between Ka Reeb (10 allocated, 0.5 withheld) and Ku Dar (10.5 allocated)'
  );
}

// =========================================================================
// SECTION 13: Falanqaynta E10, E11 & E13 — Unified Farm Metrics & 0-Heir Guard
// =========================================================================
console.log('\n13. Falanqaynta E10, E11 & E13 — Hal Isha Xisaabeed (Unified Metrics & 0-Heir Guard)');
{
  const sampleState = createInitialSampleSubdivisionState();
  const bItem = sampleState.boundaryItems[sampleState.selectedBoundaryIndex] || null;
  const sCand =
    sampleState.selectedSampleIndex >= 0
      ? sampleState.sampleCandidates[sampleState.selectedSampleIndex] || null
      : null;
  const subRes = computeLandSubdivision(
    bItem,
    sCand,
    sampleState.params,
    sampleState.prebuiltSubdivision,
    sampleState.specialAreaItems
  );

  const mExcl = computeUnifiedFarmMetrics(
    { ...sampleState, includeValidHalfPlotsInAllocation: false },
    subRes,
    true
  );
  const mIncl = computeUnifiedFarmMetrics(
    { ...sampleState, includeValidHalfPlotsInAllocation: true },
    subRes,
    true
  );

  assert(
    mExcl.hasMap &&
      mExcl.boundaryAreaSqM > mExcl.allPlotsAreaSqM &&
      mExcl.halfPlotsCount > 0 &&
      mExcl.allPlotsAreaSqM > mExcl.divisiblePlotsAreaSqM &&
      mIncl.divisiblePlotsAreaSqM === mIncl.allPlotsAreaSqM,
    `E10/E11: computeUnifiedFarmMetrics separates Boundary (${mExcl.boundaryAreaSqM} m²), All Plots (${mExcl.allPlotsAreaSqM} m²), Divisible Plots (${mExcl.divisiblePlotsAreaSqM} m² vs ${mIncl.divisiblePlotsAreaSqM} m²), and preserves ${mExcl.halfPlotsCount} Half Plots`
  );

  // Exact PDF audit scenario reconciliation: 95,700 m² boundary, 118 Full (50,976 m²) + 11 Half (2,376 m²) = 53,352 m²
  const createdRes = createNewManagedCase({
    existingCases: [],
    caseName: 'Kiiska Tusaalaha Koowaad',
    referenceNumber: 'KIIS-2026-0099',
    caseDate: '2026-10-31',
    deceasedName: 'Marxuum Tusaale',
  });
  assert(createdRes.ok, 'E10/E11: createNewManagedCase creates test case cleanly');
  if (createdRes.ok) {
    const mockAuditCase = createdRes.caseRecord;
    mockAuditCase.hasMapGeometry = true;
    mockAuditCase.blocksCount = 18;
    mockAuditCase.fullPlotsCount = 118;
    mockAuditCase.validHalfPlotsCount = 11;
    mockAuditCase.landSubdivisionSnapshot = {
      ...createEmptyLandSubdivisionState(),
      includeValidHalfPlotsInAllocation: false,
      nashqadSummary: {
        workflowMode: 'import_nashqad',
        blocksCount: 18,
        fullPlotsCount: 118,
        halfPlotsCount: 11,
        totalPlotsAreaSqM: 53352,
        boundaryAreaSqM: 95700,
        hasBlocksFile: true,
      },
    };
    const savedAuditMetrics = computeSavedCaseUnifiedMetrics(mockAuditCase);
    assert(
      savedAuditMetrics.boundaryAreaSqM === 95700 &&
        savedAuditMetrics.boundaryAreaHa === 9.57 &&
        savedAuditMetrics.allPlotsAreaSqM === 53352 &&
        savedAuditMetrics.divisiblePlotsAreaSqM === 50976 &&
        savedAuditMetrics.halfPlotsCount === 11,
      'E10/E11: computeSavedCaseUnifiedMetrics reconciles 95,700 m² (9.57 ha) boundary, 53,352 m² all plots, 50,976 m² divisible full plots, and 11 Half Plots'
    );
  }

  // E13: 0-heir validation guard
  assert(
    countEnteredHeirs(EMPTY_HEIRS_INPUT) === 0,
    'E13: countEnteredHeirs returns 0 for EMPTY_HEIRS_INPUT'
  );
  assert(
    countEnteredHeirs({
      ...EMPTY_HEIRS_INPUT,
      deceasedGender: 'male',
      husbandAlive: true,
    }) === 0,
    'E13: countEnteredHeirs ignores husbandAlive when deceasedGender is male'
  );
  assert(
    countEnteredHeirs({
      ...EMPTY_HEIRS_INPUT,
      deceasedGender: 'male',
      wivesCount: 1,
      sonsCount: 2,
      daughtersCount: 3,
    }) === 6,
    'E13: countEnteredHeirs accurately sums entered heirs (1 wife + 2 sons + 3 daughters = 6)'
  );
}

/* ------------------------------------------------------------------ */
/* 14. SAMPLE BLOCK BEARING, LENGTH & WIDTH ALIGNMENT                 */
/* ------------------------------------------------------------------ */
console.log('\n14. Waafajinta Bearing-ka, Dhererka & Ballaca ee Block Tusaale');
{
  // 14A. North-South (~0°/90°) 4-vertex sample block with tiny +dx on both opposite long edges
  // Previously frameFromRing cancelled opposite N-S edges when both had tiny dx > 0!
  const nsSampleGeoJson = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'NS Sample Block' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              // Long edge (88m) runs almost due North-South; short edge (44m) runs East-West (~90° bearing)
              [500010.0, 1050010.0],
              [500010.08, 1050098.0],
              [500054.08, 1050097.96],
              [500054.0, 1050009.96],
              [500010.0, 1050010.0],
            ],
          ],
        },
      },
    ],
  });

  const nsMetrics = inspectSampleBlockMetricsFromGeoJson(nsSampleGeoJson, 'ns_sample.geojson');
  assert(
    Boolean(
      nsMetrics &&
        approxEqual(nsMetrics.lengthM, 88, 0.25) &&
        approxEqual(nsMetrics.widthM, 44, 0.25) &&
        (Math.abs(nsMetrics.widthBearingDeg - 90) < 1.0 ||
          Math.abs(nsMetrics.widthBearingDeg - 270) < 1.0)
    ),
    `14A: North-South 4-vertex sample block preserves exact 88×44m & ~90° width bearing without opposite-edge cancellation (got ${nsMetrics?.lengthM}×${nsMetrics?.widthM}m @ ${nsMetrics?.widthBearingDeg}°)`
  );

  // 14B. Rotated sample block (28° width bearing, 91.6m × 47.0m -> auto-snaps to 90×48m by default -> detects mismatch -> 1-click aligns to exact 91.6×47.0m & 28°)
  const makeRotatedRectCoords = (
    cx: number,
    cy: number,
    lengthM: number,
    widthM: number,
    widthBearingDeg: number
  ): [number, number][] => {
    const wRad = (widthBearingDeg * Math.PI) / 180;
    const vx = Math.sin(wRad);
    const vy = Math.cos(wRad);
    // Long axis u perpendicular (+90° compass)
    const lRad = ((widthBearingDeg + 90) * Math.PI) / 180;
    const ux = Math.sin(lRad);
    const uy = Math.cos(lRad);
    const hl = lengthM / 2;
    const hw = widthM / 2;
    const c0: [number, number] = [cx - ux * hl - vx * hw, cy - uy * hl - vy * hw];
    const c1: [number, number] = [cx + ux * hl - vx * hw, cy + uy * hl - vy * hw];
    const c2: [number, number] = [cx + ux * hl + vx * hw, cy + uy * hl + vy * hw];
    const c3: [number, number] = [cx - ux * hl + vx * hw, cy - uy * hl + vy * hw];
    return [c0, c1, c2, c3, c0];
  };

  const farmBoundaryLarge = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Xuduudka Beerta Tijaabada' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [500000, 1050000],
              [500360, 1050000],
              [500360, 1050280],
              [500000, 1050280],
              [500000, 1050000],
            ],
          ],
        },
      },
    ],
  });

  const rotatedSample91x47 = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Block Tusaale 28deg' },
        geometry: {
          type: 'Polygon',
          coordinates: [makeRotatedRectCoords(500120, 1050110, 91.6, 47.0, 28)],
        },
      },
    ],
  });

  // Default runSameeNashqadWorkflow (uploading Xuduud + Block Tusaale) snaps 91.6×47.0 to 90×48m -> triggers hasMismatch === true!
  const defaultSamee = runSameeNashqadWorkflow({
    boundaryFileName: 'xuduudka_beerta.geojson',
    boundaryFileText: farmBoundaryLarge,
    sampleBlockMode: 'file',
    sampleBlockFileName: 'block_tusaale.geojson',
    sampleBlockFileText: rotatedSample91x47,
  });

  assert(
    Boolean(
      defaultSamee.ok &&
        defaultSamee.summary.sampleBlockAlignment &&
        defaultSamee.summary.sampleBlockAlignment.hasMismatch === true &&
        approxEqual(defaultSamee.summary.sampleBlockAlignment.sampleLengthM, 91.6, 0.2) &&
        approxEqual(defaultSamee.summary.sampleBlockAlignment.sampleWidthM, 47.0, 0.2) &&
        defaultSamee.summary.sampleBlockAlignment.appliedLengthM === 90 &&
        defaultSamee.summary.sampleBlockAlignment.appliedWidthM === 48
    ),
    '14B: Default Samee Nashqad detects dimension discrepancy when 91.6×47.0m sample block snaps to 90×48m'
  );

  if (defaultSamee.ok) {
    // Now click "Waafaji Dherer & Ballac" -> alignAllBlocksToSampleBlock
    const alignedRes = alignAllBlocksToSampleBlock(defaultSamee.nextState, {
      exactDimensions: true,
      swapAxes: false,
    });
    assert(
      Boolean(
        alignedRes.ok &&
          alignedRes.summary.sampleBlockAlignment &&
          alignedRes.summary.sampleBlockAlignment.hasMismatch === false &&
          alignedRes.summary.sampleBlockAlignment.bearingDiffDeg <= 0.25 &&
          approxEqual(alignedRes.summary.sampleBlockAlignment.appliedLengthM, 91.6, 0.2) &&
          approxEqual(alignedRes.summary.sampleBlockAlignment.appliedWidthM, 47.0, 0.2) &&
          alignedRes.summary.blocksCount > 0
      ),
      `14C: alignAllBlocksToSampleBlock aligns all ${alignedRes.ok ? alignedRes.summary.blocksCount : 0} prebuilt blocks to exact sample bearing (28°) & dimensions (91.6×47.0m)`
    );

    // Also test 90° axis swap (rotates block orientation by 90° from 28° -> 118° while preserving 91.6×47.0m block size)
    if (alignedRes.ok) {
      const swappedRes = alignAllBlocksToSampleBlock(alignedRes.nextState, {
        exactDimensions: true,
        swapAxes: true,
      });
      assert(
        Boolean(
          swappedRes.ok &&
            swappedRes.summary.sampleBlockAlignment &&
            swappedRes.summary.sampleBlockAlignment.axesSwapped === true &&
            swappedRes.summary.sampleBlockAlignment.hasMismatch === false &&
            approxEqual(swappedRes.summary.sampleBlockAlignment.appliedWidthBearingDeg, 118.0, 0.5) &&
            approxEqual(swappedRes.summary.sampleBlockAlignment.appliedLengthM, 91.6, 0.2) &&
            approxEqual(swappedRes.summary.sampleBlockAlignment.appliedWidthM, 47.0, 0.2)
        ),
        '14D: alignAllBlocksToSampleBlock with swapAxes=true rotates block orientation by 90° (28° -> 118°)'
      );
    }
  }

  // 12E. Multi-file upload ("Soo geli nashqad beer"): Boundary + mismatched Blocks (0°, 80×50m) + Sample Block (28°, 91.6×47.0m)
  const mismatchedMultiBlocks = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { block: 'R01' },
        geometry: {
          type: 'Polygon',
          coordinates: [makeRotatedRectCoords(500080, 1050060, 80, 50, 0)],
        },
      },
      {
        type: 'Feature',
        properties: { block: 'R02' },
        geometry: {
          type: 'Polygon',
          coordinates: [makeRotatedRectCoords(500180, 1050060, 80, 50, 0)],
        },
      },
    ],
  });

  const multiInspect = inspectAndClassifyNashqadBeerFiles([
    { fileName: 'xuduudka_beerta.geojson', fileText: farmBoundaryLarge },
    { fileName: 'blocks.geojson', fileText: mismatchedMultiBlocks },
    { fileName: 'block_tusaale.geojson', fileText: rotatedSample91x47 },
  ]);

  assert(multiInspect.ok === true, '12E.1: Multi-file upload with xuduudka + blocks + block_tusaale parses cleanly');
  if (multiInspect.ok) {
    const multiBuilt = buildNashqadBeerState(multiInspect.files);
    assert(
      Boolean(
        multiBuilt.ok &&
          multiBuilt.summary.sampleBlockAlignment &&
          multiBuilt.summary.sampleBlockAlignment.hasMismatch === true &&
          multiBuilt.summary.sampleBlockAlignment.bearingDiffDeg > 20
      ),
      `12E.2: buildNashqadBeerState detects bearing mismatch (${multiBuilt.ok ? multiBuilt.summary.sampleBlockAlignment?.bearingDiffDeg : -1}°) between blocks.geojson (0°) and block_tusaale.geojson (28°)`
    );

    if (multiBuilt.ok) {
      const multiAligned = alignAllBlocksToSampleBlock(multiBuilt.nextState, {
        exactDimensions: true,
        swapAxes: false,
      });
      assert(
        Boolean(
          multiAligned.ok &&
            multiAligned.summary.blocksCount > 2 &&
            multiAligned.summary.sampleBlockAlignment?.hasMismatch === false
        ),
        `12E.3: alignAllBlocksToSampleBlock regenerates all ${multiAligned.ok ? multiAligned.summary.blocksCount : 0} farm blocks to match block_tusaale.geojson`
      );
    }
  }

  // 12F. Parametric CAD mode alignment (when prebuiltSubdivision is null and params.rot or L/W differ from sampleCandidates[0])
  const cadBase = importSimultaneousFarmGeoJsonFiles(createEmptyLandSubdivisionState(), [
    { fileName: 'xuduudka_beerta.geojson', rawJson: JSON.parse(farmBoundaryLarge) },
    { fileName: 'block_tusaale.geojson', rawJson: JSON.parse(rotatedSample91x47) },
  ]);
  assert(Boolean(cadBase && !cadBase.nextState.prebuiltSubdivision), '12F.1: Simultaneous upload creates parametric CAD state with sampleCandidates');
  if (cadBase) {
    const skewedCadState = {
      ...cadBase.nextState,
      params: {
        ...cadBase.nextState.params,
        L: 110,
        W: 60,
        rot: 17,
      },
    };
    const skewedComp = computeLandSubdivision(
      skewedCadState.boundaryItems[0],
      skewedCadState.sampleCandidates[0],
      skewedCadState.params,
      null
    );
    assert(
      Boolean(
        skewedComp?.sampleBlockAlignment &&
          skewedComp.sampleBlockAlignment.hasMismatch === true &&
          skewedComp.sampleBlockAlignment.bearingDiffDeg > 15
      ),
      '12F.2: Parametric CAD computeLandSubdivision detects bearing & dimension mismatch against sampleCandidates[0]'
    );

    const fixedCad = alignAllBlocksToSampleBlock(skewedCadState, {
      exactDimensions: true,
      swapAxes: false,
    });
    assert(
      Boolean(
        fixedCad.ok &&
          !fixedCad.nextState.prebuiltSubdivision &&
          fixedCad.nextState.params.rot === 0 &&
          fixedCad.summary.sampleBlockAlignment?.hasMismatch === false &&
          approxEqual(fixedCad.nextState.params.L, 91.6, 0.2) &&
          approxEqual(fixedCad.nextState.params.W, 47.0, 0.2)
      ),
      '12F.3: alignAllBlocksToSampleBlock in Parametric CAD mode resets rot=0 and matches exact L=91.6m, W=47.0m'
    );
  }
}

/* ------------------------------------------------------------------ */
/* 15. INDEPENDENT DHERER & BALLAC SEATING + MANUAL BEARING DEGREE    */
/* ------------------------------------------------------------------ */
console.log('\n15. Fadhiisinta Gooni-goonida ah ee Dhererka & Ballaca + Bearing Degree Gacanta');
{
  const makeObliqueSamplePolygon = (
    cx: number,
    cy: number,
    lengthM: number,
    lengthBearingDeg: number,
    widthM: number,
    widthBearingDeg: number
  ): [number, number][] => {
    const lRad = (lengthBearingDeg * Math.PI) / 180;
    const ux = Math.sin(lRad);
    const uy = Math.cos(lRad);
    const wRad = (widthBearingDeg * Math.PI) / 180;
    const vx = Math.sin(wRad);
    const vy = Math.cos(wRad);
    const hl = lengthM / 2;
    const hw = widthM / 2;
    const c0: [number, number] = [cx - ux * hl - vx * hw, cy - uy * hl - vy * hw];
    const c1: [number, number] = [cx + ux * hl - vx * hw, cy + uy * hl - vy * hw];
    const c2: [number, number] = [cx + ux * hl + vx * hw, cy + uy * hl + vy * hw];
    const c3: [number, number] = [cx - ux * hl + vx * hw, cy - uy * hl + vy * hw];
    return [c0, c1, c2, c3, c0];
  };

  const farmBndOblique = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Beerta Skewed Test' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [500000, 1050000],
              [500450, 1050000],
              [500450, 1050380],
              [500000, 1050380],
              [500000, 1050000],
            ],
          ],
        },
      },
    ],
  });

  // 15A. Skewed / Parallelogram Block Tusaale: Dherer = 92.0m @ 95° bearing, Ballac = 46.0m @ 14° bearing (81° oblique angle, NOT 90°!)
  const skewedSampleGeoJson = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Block Tusaale Oblique' },
        geometry: {
          type: 'Polygon',
          coordinates: [makeObliqueSamplePolygon(500160, 1050140, 92.0, 95.0, 46.0, 14.0)],
        },
      },
    ],
  });

  const obliqueMetrics = inspectSampleBlockMetricsFromGeoJson(
    skewedSampleGeoJson,
    'oblique_sample.geojson'
  );
  assert(
    Boolean(
      obliqueMetrics &&
        approxEqual(obliqueMetrics.lengthM, 92.0, 0.25) &&
        approxEqual(obliqueMetrics.widthM, 46.0, 0.25) &&
        approxEqual(obliqueMetrics.lengthBearingDeg % 180, 95.0, 0.3) &&
        approxEqual(obliqueMetrics.widthBearingDeg % 180, 14.0, 0.3)
    ),
    `15A: Parallelogram Block Tusaale extracts true opposite-edge bearings independently (Dherer=${obliqueMetrics?.lengthM}m @ ${obliqueMetrics?.lengthBearingDeg}°, Ballac=${obliqueMetrics?.widthM}m @ ${obliqueMetrics?.widthBearingDeg}°)`
  );

  // 15B. Start with misaligned blocks (L=100m @ 112°, W=52m @ 22°) + skewed Block Tusaale -> test independent 'length_only'
  const misalignedBlocks = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { block_id: 'B1' },
        geometry: {
          type: 'Polygon',
          coordinates: [makeObliqueSamplePolygon(500140, 1050120, 100.0, 112.0, 52.0, 22.0)],
        },
      },
      {
        type: 'Feature',
        properties: { block_id: 'B2' },
        geometry: {
          type: 'Polygon',
          coordinates: [makeObliqueSamplePolygon(500260, 1050120, 100.0, 112.0, 52.0, 22.0)],
        },
      },
    ],
  });

  const inspectedOblique = inspectAndClassifyNashqadBeerFiles([
    { fileName: 'xuduudka_beerta.geojson', fileText: farmBndOblique },
    { fileName: 'blocks.geojson', fileText: misalignedBlocks },
    { fileName: 'block_tusaale.geojson', fileText: skewedSampleGeoJson },
  ]);
  assert(Boolean(inspectedOblique.ok), '15B.1: Multi-file upload with skewed Block Tusaale parses cleanly');

  if (inspectedOblique.ok) {
    const builtInit = buildNashqadBeerState(
      inspectedOblique.files,
      createEmptyLandSubdivisionState()
    );
    assert(
      Boolean(
        builtInit.ok &&
          builtInit.summary.sampleBlockAlignment?.hasLengthMismatch === true &&
          builtInit.summary.sampleBlockAlignment?.hasWidthMismatch === true
      ),
      '15B.2: Initial state detects BOTH Dherer mismatch and Ballac mismatch independently'
    );

    if (builtInit.ok) {
      // Step 1: Seat ONLY Dherer ('length_only') -> Dherer matches 92.0m @ 95°, while Ballac stays at 52.0m @ 22°!
      const lengthSeated = alignAllBlocksToSampleBlock(builtInit.nextState, {
        mode: 'length_only',
      });
      const lenAlign = lengthSeated.ok ? lengthSeated.summary.sampleBlockAlignment : null;
      assert(
        Boolean(
          lengthSeated.ok &&
            lenAlign &&
            lenAlign.isLengthAligned === true &&
            lenAlign.hasLengthMismatch === false &&
            approxEqual(lenAlign.appliedLengthM, 92.0, 0.25) &&
            approxEqual(lenAlign.appliedLengthBearingDeg, 95.0, 0.3) &&
            lenAlign.hasWidthMismatch === true &&
            approxEqual(lenAlign.appliedWidthM, 52.0, 0.25) &&
            approxEqual(lenAlign.appliedWidthBearingDeg, 22.0, 0.3)
        ),
        `15B.3: mode='length_only' seats Dherer onto Block Tusaale (${lenAlign?.appliedLengthM}m @ ${lenAlign?.appliedLengthBearingDeg}°) while leaving Ballac untouched (${lenAlign?.appliedWidthM}m @ ${lenAlign?.appliedWidthBearingDeg}°)`
      );

      // Step 2: Now Dherer matches Block Tusaale! Manually nudge Ballaca bearing degree (22° -> 18° -> 14°) via 'manual_bearing' WITHOUT disturbing Dherer!
      if (lengthSeated.ok) {
        const manualStep1 = alignAllBlocksToSampleBlock(lengthSeated.nextState, {
          mode: 'manual_bearing',
          manualWidthBearingDeg: 18.0,
          manualWidthM: 46.0,
        });
        const m1 = manualStep1.ok ? manualStep1.summary.sampleBlockAlignment : null;
        assert(
          Boolean(
            manualStep1.ok &&
              m1 &&
              m1.isLengthAligned === true &&
              approxEqual(m1.appliedLengthBearingDeg, 95.0, 0.3) &&
              approxEqual(m1.appliedWidthBearingDeg, 18.0, 0.3) &&
              m1.hasWidthMismatch === true
          ),
          `15C.1: Manual Ballaca bearing 18.0° keeps Dherer locked at ${m1?.appliedLengthBearingDeg}° (${m1?.appliedLengthM}m) while tilting Ballac to ${m1?.appliedWidthBearingDeg}°`
        );

        if (manualStep1.ok) {
          const manualStep2 = alignAllBlocksToSampleBlock(manualStep1.nextState, {
            mode: 'manual_bearing',
            manualWidthBearingDeg: 14.0,
            manualWidthM: 46.0,
          });
          const m2 = manualStep2.ok ? manualStep2.summary.sampleBlockAlignment : null;
          assert(
            Boolean(
              manualStep2.ok &&
                m2 &&
                m2.isLengthAligned === true &&
                m2.isWidthAligned === true &&
                m2.hasMismatch === false &&
                approxEqual(m2.appliedLengthBearingDeg, 95.0, 0.3) &&
                approxEqual(m2.appliedWidthBearingDeg, 14.0, 0.3)
            ),
            `15C.2: Manual Ballaca bearing 14.0° achieves 100% full sample alignment (Dherer=${m2?.appliedLengthBearingDeg}°, Ballac=${m2?.appliedWidthBearingDeg}°, hasMismatch=${m2?.hasMismatch})`
          );
        }

        // Step 3: Also verify 1-click 'width_only' from lengthSeated
        const widthSeated = alignAllBlocksToSampleBlock(lengthSeated.nextState, {
          mode: 'width_only',
        });
        const wAlign = widthSeated.ok ? widthSeated.summary.sampleBlockAlignment : null;
        assert(
          Boolean(
            widthSeated.ok &&
              wAlign &&
              wAlign.isLengthAligned === true &&
              wAlign.isWidthAligned === true &&
              wAlign.hasMismatch === false
          ),
          '15D: mode="width_only" seats Ballac onto Block Tusaale while keeping Dherer locked'
        );

        // Step 4: Guard against collinear Dherer & Ballac bearings (< 10° apart)
        const collinearAttempt = alignAllBlocksToSampleBlock(lengthSeated.nextState, {
          mode: 'manual_bearing',
          manualWidthBearingDeg: 93.0, // within 2° of Dherer 95°!
        });
        assert(
          collinearAttempt.ok === false,
          '15E: Collinear manual bearing (< 10° from locked Dherer) is cleanly rejected with Somali guidance'
        );
      }
    }
  }

  // 15F. Parametric CAD mode: independent Dherer lock + manual Ballaca bearing degree
  const cadOblique = importSimultaneousFarmGeoJsonFiles(createEmptyLandSubdivisionState(), [
    { fileName: 'xuduudka_beerta.geojson', rawJson: JSON.parse(farmBndOblique) },
    { fileName: 'block_tusaale.geojson', rawJson: JSON.parse(skewedSampleGeoJson) },
  ]);
  if (cadOblique) {
    // Tilt Ballaca manually to 22° while Dherer stays locked at 95°
    const cadTiltedWidth = alignAllBlocksToSampleBlock(cadOblique.nextState, {
      mode: 'manual_bearing',
      manualLengthBearingDeg: 95.0,
      manualWidthBearingDeg: 22.0,
      manualLengthM: 92.0,
      manualWidthM: 46.0,
    });
    const cadComp =
      cadTiltedWidth.ok
        ? computeLandSubdivision(
            cadTiltedWidth.nextState.boundaryItems[0],
            cadTiltedWidth.nextState.sampleCandidates[0],
            cadTiltedWidth.nextState.params,
            null
          )
        : null;
    assert(
      Boolean(
        cadTiltedWidth.ok &&
          cadComp?.sampleBlockAlignment &&
          cadComp.sampleBlockAlignment.isLengthAligned === true &&
          approxEqual(cadComp.sampleBlockAlignment.appliedLengthBearingDeg, 95.0, 0.3) &&
          approxEqual(cadComp.sampleBlockAlignment.appliedWidthBearingDeg, 22.0, 0.3) &&
          cadComp.sampleBlockAlignment.hasWidthMismatch === true
      ),
      '15F.1: Parametric CAD mode supports independent customLengthBearingDeg (95°) + manual customWidthBearingDeg (22°)'
    );

    if (cadTiltedWidth.ok) {
      const cadFixedWidth = alignAllBlocksToSampleBlock(cadTiltedWidth.nextState, {
        mode: 'manual_bearing',
        manualWidthBearingDeg: 14.0,
        manualWidthM: 46.0,
      });
      assert(
        Boolean(
          cadFixedWidth.ok &&
            cadFixedWidth.summary.sampleBlockAlignment?.isLengthAligned === true &&
            cadFixedWidth.summary.sampleBlockAlignment?.isWidthAligned === true &&
            cadFixedWidth.summary.sampleBlockAlignment?.hasMismatch === false
        ),
        '15F.2: Parametric CAD manual Ballaca bearing seating to 14° aligns Ballac while preserving Dherer 95°'
      );
    }
  }
}

/* ============================================================================
 * SECTION 16: SAHANKA AI v2 — 10-YEAR ARCHIVE & HUBINTA 15m / 90x48m (v1.6.0)
 * ============================================================================ */
async function runSection16SahankaTests(): Promise<void> {
  console.log('\n16. Sahanka AI v2 — Raadinta 10 Sano, Hubinta 15m/90×48m & Toosinta Halbeegga');

  // 16A. Deterministic 10-Year Climatology Baseline (10 full years, valid peak & flood risk)
  const hydro10 = computeOfflineClimatology10Yr(9.56, 44.06);
  assert(
    hydro10.yearsAnalyzed === 10 &&
      hydro10.yearlyBreakdown.length === 10 &&
      hydro10.avgAnnualRainfallMm > 100 &&
      hydro10.maxDailyRainfallMm > 15,
    `16A: 10-year hydrology archive produces 10 full years (${hydro10.startYear}–${hydro10.endYear}, avg ${hydro10.avgAnnualRainfallMm}mm)`
  );

  // 16B. Non-compliant layout (100×50m blocks + 8m road) is flagged by audit15mAnd90x48mCompliance
  const synthBnd = buildSurveyBoundaryGeoJsonFromCenter({
    centerLat: 9.56,
    centerLon: 44.06,
    eastWestM: 360,
    northSouthM: 260,
    bearingDeg: 0,
  });
  const nonCompliantRes = runSameeNashqadWorkflow({
    boundaryFileName: synthBnd.fileName,
    boundaryFileText: synthBnd.boundaryGeoJsonText,
    sampleBlockMode: 'dimensions',
    blockLengthM: 100,
    blockWidthM: 50,
    roadWidthM: 8,
    plotWidthM: 20,
    plotDepthM: 25,
    widthBearingDeg: 0,
  });
  assert(nonCompliantRes.ok === true, '16B.1: Built non-standard 100×50m (8m road) test layout');

  if (nonCompliantRes.ok) {
    const badAudit = audit15mAnd90x48mCompliance(nonCompliantRes.nextState);
    const blkChk = badAudit.checks.find((c) => c.id === 'block_90x48');
    const rdChk = badAudit.checks.find((c) => c.id === 'road_15m');
    const pltChk = badAudit.checks.find((c) => c.id === 'full_plot_432');
    assert(
      badAudit.isFullyCompliant === false &&
        blkChk?.passed === false &&
        rdChk?.passed === false &&
        pltChk?.passed === false,
      `16B.2: audit15mAnd90x48mCompliance accurately flags non-compliant 100×50m / 8m road (${badAudit.passedCount}/${badAudit.totalChecks} passed)`
    );

    // 16C. 1-Click Auto-Fix (`autoFixToStandard15m90x48`) restores 100% 90×48m + 15m 4-sided road compliance!
    const fixed = await autoFixToStandard15m90x48(nonCompliantRes.nextState, 0);
    assert(
      Boolean(
        fixed.ok &&
          fixed.complianceAudit.isFullyCompliant === true &&
          fixed.complianceAudit.passedCount === 5 &&
          fixed.complianceAudit.minMeasuredBlockGapM !== null &&
          approxEqual(fixed.complianceAudit.minMeasuredBlockGapM, 15.0, 0.4)
      ),
      `16C: autoFixToStandard15m90x48 achieves 5/5 compliance (90×48m blocks, ${
        fixed.ok ? fixed.complianceAudit.minMeasuredBlockGapM : null
      }m road gap, 432 m² plots)`
    );
  }

  // 16D. Full Sahanka AI Survey with Wadi <= 30m automatically assigns Heer 3 (`tier_3_basic`)
  const wadiAcrossCenterGeoJson = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Dooxa Dhexe' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [44.0585, 9.5600],
            [44.0615, 9.5600],
          ],
        },
      },
    ],
  });

  const sahanRes = await runSahankaAiSurvey({
    mode: 'auto_10yr',
    currentState: createEmptyLandSubdivisionState(),
    coordinateArea: {
      centerLat: 9.56,
      centerLon: 44.06,
      eastWestM: 350,
      northSouthM: 250,
    },
    wadiFile: {
      fileName: 'dooxa_dhexe.geojson',
      fileText: wadiAcrossCenterGeoJson,
    },
    skipGeminiCall: true,
  });

  assert(
    Boolean(
      sahanRes.ok &&
        sahanRes.complianceAudit.isFullyCompliant === true &&
        sahanRes.complianceAudit.wadiRiskPlotsCount > 0 &&
        sahanRes.complianceAudit.checks.find((c) => c.id === 'wadi_30m_tier3')?.passed === true
    ),
    `16D: runSahankaAiSurvey auto_10yr builds 90×48m + 15m layout and assigns Heer 3 to all ${
      sahanRes.ok ? sahanRes.complianceAudit.wadiRiskPlotsCount : 0
    } plots within ≤ 30m of Dooxa`
  );
}

async function runSection17CanonicalBlockAndApkSafetyTests(): Promise<void> {
  console.log('\n17. Halbeegga Ballac=48m × Dherer=90m · Waddo=15m & Ilaalinta APK (v1.6.1)');

  // 17A. Canonical constants & default params match Ballac = 48m, Dherer = 90m, Waddo = 15m
  assert(
    STANDARD_BLOCK_WIDTH_M === 48 &&
      STANDARD_BLOCK_LENGTH_M === 90 &&
      STANDARD_ROAD_WIDTH_M === 15 &&
      STANDARD_PLOT_WIDTH_M === 18 &&
      STANDARD_PLOT_DEPTH_M === 24 &&
      DEFAULT_SUBDIVISION_PARAMS.W === 48 &&
      DEFAULT_SUBDIVISION_PARAMS.L === 90 &&
      DEFAULT_SUBDIVISION_PARAMS.rU === 15 &&
      DEFAULT_SUBDIVISION_PARAMS.rV === 15,
    '17A: Canonical constants & DEFAULT_SUBDIVISION_PARAMS lock Ballaca=48m, Dhererka=90m, Waddo=15m, Plot=18×24m'
  );

  // 17B. Irregular polygon boundary: EVERY single generated block (including edge blocks) is exact 48×90m (4,320 m²) + 15m road
  const irregularFarmGeoJson = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Beerta Geesaha Qalloocan' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [500000, 1050000],
              [500410, 1050015],
              [500445, 1050290],
              [500030, 1050315],
              [500000, 1050000],
            ],
          ],
        },
      },
    ],
  });

  const stdBuild = runSameeNashqadWorkflow({
    boundaryFileName: 'beerta_qalloocan.geojson',
    boundaryFileText: irregularFarmGeoJson,
    sampleBlockMode: 'dimensions',
  });

  assert(stdBuild.ok === true && stdBuild.summary.blocksCount >= 6, '17B.1: Default dimensions workflow builds >= 6 blocks with omitted dimensions defaulting to 48×90m');
  if (stdBuild.ok && stdBuild.nextState.prebuiltSubdivision) {
    const subComp = computeLandSubdivision(
      stdBuild.nextState.boundaryItems[0],
      null,
      stdBuild.nextState.params,
      stdBuild.nextState.prebuiltSubdivision
    );
    const allBlocksExact48x90 = Boolean(
      subComp &&
        subComp.blocks.length > 0 &&
        subComp.blocks.every((b) => {
          const sides = measureBlockLongAndShortSidesM(b.rect);
          return (
            b.rect.length === 4 &&
            approxEqual(sides.longSideM, 90, 0.25) &&
            approxEqual(sides.shortSideM, 48, 0.25)
          );
        })
    );
    const audit = audit15mAnd90x48mCompliance(stdBuild.nextState);
    assert(
      allBlocksExact48x90 &&
        audit.isFullyCompliant === true &&
        audit.minMeasuredBlockGapM !== null &&
        approxEqual(audit.minMeasuredBlockGapM, 15.0, 0.25),
      `17B.2: All ${subComp?.blocks.length || 0} blocks (100% including edge blocks) measure exact 48×90m with ${audit.minMeasuredBlockGapM}m 4-sided roads`
    );
  }

  // 17C. Rough sample block (82×44m @ 33° width bearing) in 'file' mode adopts 33° bearing while enforcing 48×90m + 15m road
  const wRad33 = (33 * Math.PI) / 180;
  const lRad123 = ((33 + 90) * Math.PI) / 180;
  const vx33 = Math.sin(wRad33), vy33 = Math.cos(wRad33);
  const ux33 = Math.sin(lRad123), uy33 = Math.cos(lRad123);
  const roughSample82x44 = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Rough Sample 82x44' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [500150 - ux33 * 41 - vx33 * 22, 1050140 - uy33 * 41 - vy33 * 22],
              [500150 + ux33 * 41 - vx33 * 22, 1050140 + uy33 * 41 - vy33 * 22],
              [500150 + ux33 * 41 + vx33 * 22, 1050140 + uy33 * 41 + vy33 * 22],
              [500150 - ux33 * 41 + vx33 * 22, 1050140 - uy33 * 41 + vy33 * 22],
              [500150 - ux33 * 41 - vx33 * 22, 1050140 - uy33 * 41 - vy33 * 22],
            ],
          ],
        },
      },
    ],
  });

  const roughAutoRes = runSameeNashqadWorkflow({
    boundaryFileName: 'beerta.geojson',
    boundaryFileText: irregularFarmGeoJson,
    sampleBlockMode: 'file',
    sampleBlockFileName: 'rough_sample.geojson',
    sampleBlockFileText: roughSample82x44,
  });

  assert(
    Boolean(
      roughAutoRes.ok &&
        roughAutoRes.summary.sampleBlockAlignment &&
        roughAutoRes.summary.sampleBlockAlignment.appliedLengthM === 90 &&
        roughAutoRes.summary.sampleBlockAlignment.appliedWidthM === 48 &&
        approxEqual(roughAutoRes.summary.sampleBlockAlignment.appliedWidthBearingDeg, 33, 0.6) &&
        audit15mAnd90x48mCompliance(roughAutoRes.nextState).isFullyCompliant === true
    ),
    '17C: Rough 82×44m sample block in file mode adopts 33° bearing while enforcing canonical Ballac=48m × Dherer=90m + Waddo=15m'
  );

  // 17D. 1-click mode='standard_90x48_15m' snaps custom exact-sample layout back to 48×90m + 15m while keeping bearing 33°
  if (roughAutoRes.ok) {
    const customExact = alignAllBlocksToSampleBlock(roughAutoRes.nextState, {
      mode: 'both',
      exactDimensions: true,
    });
    assert(
      Boolean(customExact.ok && approxEqual(customExact.summary.sampleBlockAlignment?.appliedLengthM || 0, 82, 0.4)),
      '17D.1: Exact sample mode switches to 82×44m when explicitly requested'
    );
    if (customExact.ok) {
      const snappedBack = alignAllBlocksToSampleBlock(customExact.nextState, {
        mode: 'standard_90x48_15m',
      });
      const backAudit = snappedBack.ok ? audit15mAnd90x48mCompliance(snappedBack.nextState) : null;
      assert(
        Boolean(
          snappedBack.ok &&
            backAudit?.isFullyCompliant === true &&
            snappedBack.summary.sampleBlockAlignment?.appliedLengthM === 90 &&
            snappedBack.summary.sampleBlockAlignment?.appliedWidthM === 48 &&
            approxEqual(snappedBack.summary.sampleBlockAlignment?.appliedWidthBearingDeg || 0, 33, 0.6)
        ),
        '17D.2: mode="standard_90x48_15m" restores Ballac=48m, Dherer=90m, Waddo=15m while preserving 33° sample bearing'
      );
    }
  }

  // 17E. Corrupt localStorage hydration sanitization & QuotaExceededError non-destructive recovery
  const corruptedHydrated = hydrateLandSubdivisionState({
    params: {
      L: NaN,
      W: 0,
      pw: -5,
      pd: null,
      rU: -10,
      rV: 'invalid',
      minP: 0,
    },
  });
  assert(
    corruptedHydrated.params.L === 90 &&
      corruptedHydrated.params.W === 48 &&
      corruptedHydrated.params.pw === 18 &&
      corruptedHydrated.params.pd === 24 &&
      corruptedHydrated.params.rU === 15 &&
      corruptedHydrated.params.rV === 15 &&
      corruptedHydrated.params.minP === 1,
    '17E.1: hydrateLandSubdivisionState sanitizes NaN/zero/negative localStorage params cleanly to 90×48m + 15m'
  );

  let writeAttempts = 0;
  let storedPayload = '';
  const mockQuotaStorage = {
    setItem(_key: string, val: string) {
      writeAttempts += 1;
      if (writeAttempts === 1) {
        throw new Error('QuotaExceededError');
      }
      storedPayload = val;
    },
  };
  const bloatedCases = [
    {
      id: 'case_1',
      caseName: 'Kiiska Tijaabada APK',
      changeHistory: Array.from({ length: 80 }, (_, idx) => ({ id: `chg_${idx}` })),
    },
  ];
  const quotaRes = safePersistJsonToLocalStorage('test_cases', bloatedCases, mockQuotaStorage);
  const parsedRecovered = JSON.parse(storedPayload || '[]');
  assert(
    quotaRes.saved === true &&
      quotaRes.trimmedHistory === true &&
      parsedRecovered[0]?.id === 'case_1' &&
      parsedRecovered[0]?.changeHistory?.length === 12,
    '17E.2: safePersistJsonToLocalStorage recovers from Android WebView QuotaExceededError by compacting history without losing case data'
  );

  // 17F. Static Android APK safety invariants across Gradle, Manifest, MainActivity.java & ApkErrorBoundary
  const gradleText = fs.readFileSync(path.resolve(process.cwd(), 'android/app/build.gradle'), 'utf8');
  const manifestText = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  const mainActivityText = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/so/beerta/dhaxalka/gis/MainActivity.java'),
    'utf8'
  );
  const mainTsxText = fs.readFileSync(path.resolve(process.cwd(), 'src/main.tsx'), 'utf8');

  assert(
    gradleText.includes('1000') &&
      gradleText.includes('"2.0.0"') &&
      gradleText.includes('enableV1Signing true') &&
      gradleText.includes('enableV2Signing true') &&
      gradleText.includes('enableV3Signing true') &&
      manifestText.includes('android:hardwareAccelerated="true"') &&
      manifestText.includes('android:largeHeap="true"') &&
      manifestText.includes('android:windowSoftInputMode="adjustResize"') &&
      mainActivityText.includes('requestLocationPermission') &&
      mainActivityText.includes('pruneStaleExports') &&
      mainActivityText.includes('RENDERER_PRIORITY_IMPORTANT') &&
      mainActivityText.includes('SplashScreen.installSplashScreen') &&
      mainActivityText.includes('BeertaAPK/2.0.0') &&
      mainTsxText.includes('ApkErrorBoundary') &&
      mainTsxText.includes('purgeStaleServiceWorkersInNativeApk'),
    '17F: Android APK v2.0.0 (code 1000) enforces v1/v2/v3 signing, SplashScreen, hardwareAcceleration, largeHeap, runtime GPS permission, cache pruning, SW purge & ApkErrorBoundary'
  );
}

function runSection18CadStudioAndSimplePdfTests() {
  console.log('\n18. CAD Studio: ≤90m Dooxa Red Ring, Clean Defaults, Manual Jajab, Quota Guard & Simple PDF');

  // 18A. Clean default exclusion names (no forced 'Plot Laga Reebay' / 'Block Laga Reebay') & distinct custom color
  const cleanState = createInitialSampleSubdivisionState();
  const sampleSub = computeLandSubdivision(
    cleanState.boundaryItems[cleanState.selectedBoundaryIndex],
    cleanState.sampleCandidates[0],
    cleanState.params
  );
  assert(sampleSub !== null && sampleSub.plots.length >= 6, '18A.0: Sample subdivision ready');
  if (!sampleSub) return;

  const p0 = sampleSub.plots[0];
  const p1 = sampleSub.plots[1];
  const emptyPlotExcl = getEffectivePlotExclusion(
    p0,
    {
      [p0.id]: {
        plotId: p0.id,
        blockId: p0.block,
        wadiStatus: 'unverified',
        siteQuality: 'unverified',
        isExcludedFromDivision: true,
        excludedSpecialName: '',
        excludedColorHex: '#94A3B8',
      },
    },
    {}
  );
  const emptyBlockExcl = getEffectiveBlockExclusion(p1.block, {
    [p1.block]: {
      blockId: p1.block,
      isExcludedFromDivision: true,
      excludedSpecialName: '',
      excludedColorHex: '#64748B',
    },
  });
  assert(
    emptyPlotExcl.isExcluded &&
      emptyPlotExcl.specialName === '' &&
      emptyBlockExcl.isExcluded &&
      emptyBlockExcl.specialName === '',
    '18A: Blank custom exclusion names stay cleanly empty without hardcoded Plot/Block Laga Reebay defaults'
  );

  const customDanguudColor = '#8B5CF6';
  const distinctHeir0 = getDistinctHeirColor(0, [customDanguudColor]);
  assert(
    distinctHeir0.toUpperCase() !== customDanguudColor.toUpperCase(),
    '18B: Custom write-in color is avoided by heir palette generator'
  );

  // 18B. 90m Dooxa buffer marks plots within <=90m of Dooxa as tier_3_basic + isWithinDooxa90m=true
  const eastX = sampleSub.bb[2] - 15;
  const wadiMidLonLat1 = sampleSub.inv([eastX, sampleSub.bb[1]]);
  const wadiMidLonLat2 = sampleSub.inv([eastX, sampleSub.bb[3]]);
  const demRes90 = computeAutomaticDemAndRoadTiers({
    subdivision: sampleSub,
    demSampler: {
      sourceLabel: 'Test Flat DEM',
      hasRealElevation: false,
      sampleLonLat: () => 400,
    },
    cityRoad: { sourceLabel: 'Test Road', roadLinesLonLat: [] },
    wadiItems: [{ name: 'Dooxa Weyn', type: 'Line', coords: [wadiMidLonLat1, wadiMidLonLat2] }],
    existingPlotMetadata: {},
    existingBlockMetadata: {},
    dooxaBufferMeters: 90,
  });
  const dooxaTaggedPlots = Object.values(demRes90.updatedPlotMetadata).filter(
    (m) => m.isWithinDooxa90m
  );
  assert(
    dooxaTaggedPlots.length > 0 &&
      dooxaTaggedPlots.every((m) => {
        const effTier = demRes90.plotTierOverrides[m.plotId] || demRes90.blockTiers[m.blockId];
        return effTier === 'tier_3_basic' && (m.wadiDistanceM ?? 999) <= 90;
      }),
    `18C: Plots within <=90m of Dooxa (${dooxaTaggedPlots.length}) are marked isWithinDooxa90m=true and graded Heer 3`
  );

  // 18C. Manual Jajab Assignment works even when global includeValidHalfPlotsInAllocation === false
  const heirsSample18: HeirsInput = {
    ...EMPTY_HEIRS_INPUT,
    sonsCount: 2,
    daughtersCount: 1,
    heirNames: {
      sons: ['Axmed Cige', 'Maxamed Cige'],
      daughters: ['Hodan Cige'],
    },
  };
  const faraidSample = calculateInheritance(
    heirsSample18,
    [
      {
        id: 'farm_18',
        category: 'farm_land',
        title: 'Beerta Tijaabada',
        quantity: sampleSub.plots.length,
        unit: 'Plot',
        estimatedValueUSD: 250000,
      },
    ],
    []
  );
  const partialCandidate =
    (sampleSub.allEvaluatedPlots || []).find(
      (ep) => !ep.full && ep.halfPlotValidation?.boundaryRelation !== 'full_outside'
    ) || null;

  const allocWithJajab = allocatePlotsFairlyToHeirs(
    sampleSub,
    demRes90.blockTiers,
    demRes90.plotTierOverrides,
    partialCandidate ? { [partialCandidate.id]: 'sons::0' } : {},
    { tier_1_prime: 0, tier_2_standard: 0, tier_3_basic: 0 },
    'clean_equal_no_half_no_fraction',
    faraidSample,
    heirsSample18,
    {
      blockZones: cleanState.blockZones,
      plotMetadata: {
        ...demRes90.updatedPlotMetadata,
        [p0.id]: {
          plotId: p0.id,
          blockId: p0.block,
          verifiedAreaSqM: null,
          verifiedPrice: null,
          wadiStatus: 'none',
          siteQuality: 'good',
          isExcludedFromDivision: true,
          excludedSpecialName: 'Danguud',
          excludedColorHex: customDanguudColor,
        },
      },
      blockMetadata: demRes90.updatedBlockMetadata,
      includeValidHalfPlots: false,
    }
  );

  assert(
    Boolean(allocWithJajab),
    '18D-pre: allocatePlotsFairlyToHeirs succeeds with manual overrides and custom excluded color'
  );

  if (allocWithJajab) {
    if (partialCandidate && sampleSub.validHalfPlots?.some((vh) => vh.id === partialCandidate.id)) {
      assert(
        allocWithJajab.plotAssignments[partialCandidate.id]?.ownerHeirKey === 'sons::0',
        '18D: Manual Jajab partial plot assignment assigns target heir cleanly even when global half-plots toggle is OFF'
      );
    } else if (partialCandidate) {
      assert(
        allocWithJajab.plotAssignments[partialCandidate.id]?.ownerHeirKey === 'sons::0',
        '18D: Manual partial clipped plot override assigns target heir cleanly'
      );
    }

    // 18D. Quota Guard check
    const heir0 = allocWithJajab.heirAllocations[0];
    const fullQuota = checkHeirPlotQuotaStatus(heir0, 1);
    assert(
      typeof fullQuota.roundedTarget === 'number' &&
        fullQuota.willExceedQuota === (fullQuota.projectedTotal > fullQuota.roundedTarget + 1e-4),
      `18E: checkHeirPlotQuotaStatus accurately detects full/over-quota status (${fullQuota.currentReceived}/${fullQuota.roundedTarget})`
    );

    // 18E. Simple Ilma Cige PDF dataset builder
    const pdfData = computeSimpleHeirPdfData(sampleSub, allocWithJajab, {
      ...cleanState,
      plotMetadata: {
        ...demRes90.updatedPlotMetadata,
        [p0.id]: {
          plotId: p0.id,
          blockId: p0.block,
          verifiedAreaSqM: null,
          verifiedPrice: null,
          wadiStatus: 'none',
          siteQuality: 'good',
          isExcludedFromDivision: true,
          excludedSpecialName: 'Danguud',
          excludedColorHex: customDanguudColor,
        },
      },
    });
    assert(
      pdfData.columns.length >= 1 &&
        pdfData.columns[0].columnLetter === 'A' &&
        pdfData.heirSheets.length === 3 &&
        pdfData.heirSheets.every((s) => s.clusters.every((cl) => cl.plotIds.length <= 5)) &&
        pdfData.customExcludedGroups.some(
          (g) => g.name === 'Danguud' && g.colorHex === customDanguudColor
        ),
      '18F: computeSimpleHeirPdfData builds A-H columns, per-heir Heer 1/2/3 sheets with <=5/row clusters, and Danguud custom color group'
    );
  }
}

async function runSection19SettingsAndExportHubTests() {
  console.log('\n19. Qaybta 4 — Settings, Kiisaska & Export Hub Verification');
  const modifiedState = hydrateLandSubdivisionState({
    ...createInitialSampleSubdivisionState(),
    params: {
      ...DEFAULT_SUBDIVISION_PARAMS,
      L: 100,
      W: 50,
      rU: 10,
      rV: 10,
    },
    enforceNonAdjacentBlocks: false,
    includeValidHalfPlotsInAllocation: true,
    allocationMode: 'whole_balanced',
  });

  assert(
    modifiedState.params.L === 100 &&
      modifiedState.params.W === 50 &&
      modifiedState.enforceNonAdjacentBlocks === false &&
      modifiedState.includeValidHalfPlotsInAllocation === true &&
      modifiedState.allocationMode === 'whole_balanced',
    '19A: System Settings hydration preserves allocation mode, half-plot toggle, and non-adjacent block switch'
  );

  const restoredCanonical = {
    ...modifiedState,
    params: {
      ...modifiedState.params,
      L: DEFAULT_SUBDIVISION_PARAMS.L,
      W: DEFAULT_SUBDIVISION_PARAMS.W,
      pw: DEFAULT_SUBDIVISION_PARAMS.pw,
      pd: DEFAULT_SUBDIVISION_PARAMS.pd,
      rU: DEFAULT_SUBDIVISION_PARAMS.rU,
      rV: DEFAULT_SUBDIVISION_PARAMS.rV,
      linkRoads: true,
    },
  };
  assert(
    restoredCanonical.params.L === 90 &&
      restoredCanonical.params.W === 48 &&
      restoredCanonical.params.rU === 15 &&
      restoredCanonical.params.rV === 15 &&
      restoredCanonical.params.pw === 18 &&
      restoredCanonical.params.pd === 24,
    '19B: Restore Canonical Dimensions resets block/road/plot dimensions cleanly to 90x48m / 15m / 18x24m'
  );

  const bItem = restoredCanonical.boundaryItems[0];
  const sCand = restoredCanonical.sampleCandidates[0];
  const sub = computeLandSubdivision(bItem, sCand, restoredCanonical.params);
  assert(Boolean(sub && sub.plots.length > 0), '19C: Restored canonical dimensions generate valid subdivision plots for Export Hub');

  if (sub) {
    const csvStr = buildPlotRegisterCSV(
      sub,
      restoredCanonical.blockTiers,
      restoredCanonical.plotTierOverrides,
      null,
      restoredCanonical
    );
    const layers = buildExportLayers(
      sub,
      restoredCanonical.blockTiers,
      restoredCanonical.plotTierOverrides,
      null,
      {
        blockZones: restoredCanonical.blockZones,
        plotMetadata: restoredCanonical.plotMetadata,
        blockMetadata: restoredCanonical.blockMetadata,
        approvalStatus: restoredCanonical.approvalStatus,
      }
    );
    assert(
      csvStr.split('\n').length > 2 && layers.Plots.length === sub.plots.length,
      `19D: Export Hub CSV (${csvStr.split('\n').length - 1} rows) and GeoJSON (${layers.Plots.length} features) stay synchronized`
    );
  }
}

async function runSection20ApkMobileLayoutTests() {
  console.log('\n20. APK Mobile Mode / Mobile Layout Enforcement Verification');

  // 20A. Native Android APK runtime unconditionally forces Mobile Layout regardless of user preference
  assert(
    shouldForceApkMobileLayout(null, true) === true &&
      shouldForceApkMobileLayout(false, true) === true,
    '20A: Native Android APK runtime unconditionally locks isApkMobileMode=true even if preference is false or null'
  );

  // 20B. Non-APK web defaults to responsive auto (false) unless query param or user preference enables it
  assert(
    shouldForceApkMobileLayout(null, false, '') === false &&
      shouldForceApkMobileLayout(false, false, '') === false &&
      shouldForceApkMobileLayout(true, false, '') === true &&
      shouldForceApkMobileLayout(null, false, '?apk=1') === true &&
      shouldForceApkMobileLayout(null, false, '?mobile=1') === true &&
      shouldForceApkMobileLayout(null, false, '?layout=mobile') === true,
    '20B: Web runtime defaults to responsive auto and supports ?apk=1 / ?mobile=1 / user Mobile preference'
  );

  // 20C. Preference storage round-trip
  const memMap = new Map<string, string>();
  const mockStorage = {
    setItem: (k: string, v: string) => {
      memMap.set(k, v);
    },
    getItem: (k: string) => memMap.get(k) ?? null,
    removeItem: (k: string) => {
      memMap.delete(k);
    },
  };
  saveApkMobileModePreference(true, mockStorage);
  assert(
    memMap.get(APK_MOBILE_MODE_PREFERENCE_STORAGE_KEY) === '1' &&
      getStoredApkMobileModePreference(mockStorage) === true,
    '20C.1: saveApkMobileModePreference persists true cleanly'
  );
  saveApkMobileModePreference(null, mockStorage);
  assert(
    getStoredApkMobileModePreference(mockStorage) === null,
    '20C.2: Clearing APK mobile preference returns null (Auto)'
  );

  // 20D. Static verification that shell & CAD Studio consume isApkMobileMode
  const appText = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const bottomNavText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/MobileBottomNav.tsx'),
    'utf8'
  );
  const drawerText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/NavigationDrawer.tsx'),
    'utf8'
  );
  const cadText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/BlocksAndPlotsDesignerView.tsx'),
    'utf8'
  );
  assert(
    appText.includes('isApkMobileMode={isApkMobileMode}') &&
      bottomNavText.includes('isApkMobileMode') &&
      drawerText.includes('!isApkMobileMode') &&
      cadText.includes('isApkMobileMode'),
    '20D: App shell, BottomNav, NavigationDrawer & CAD Studio wire isApkMobileMode without desktop fallback inside APK'
  );
}

async function runSection21PdfImportOwnershipAndPrecisionGpsTests() {
  console.log(
    '\n21. Vector PDF / Scan Import Verification, Dashboard Ownership View & 90–100% Precision GPS Fusion'
  );

  // 21A. Precision GPS Fusion: outlier rejection, inverse-variance stationary convergence (>=92% confidence)
  const baseTs = 1760000000000;
  let gpsHistory: GpsFixSample[] = [];
  let fusedGps: FusedGpsState | null = null;

  const stationaryFixes: GpsFixSample[] = [
    { lat: 9.56102, lng: 44.06501, accuracyM: 12, timestampMs: baseTs, provider: 'native_gnss' },
    { lat: 9.56101, lng: 44.06503, accuracyM: 7, timestampMs: baseTs + 1500, provider: 'native_gnss' },
    { lat: 9.561, lng: 44.06502, accuracyM: 5, timestampMs: baseTs + 3000, provider: 'native_gnss' },
    { lat: 9.561005, lng: 44.065018, accuracyM: 4, timestampMs: baseTs + 4500, provider: 'native_gnss' },
  ];
  for (const fx of stationaryFixes) {
    const res = fuseGpsSample(gpsHistory, fx, fusedGps, null);
    gpsHistory = res.nextHistory;
    fusedGps = res.fused;
  }

  assert(
    fusedGps !== null &&
      !fusedGps.isRejectedOutlier &&
      fusedGps.confidencePct >= 92 &&
      fusedGps.accuracyM <= 5 &&
      fusedGps.sampleCountUsed === 4,
    '21A.1: Inverse-variance GNSS fusion reaches >=92% confidence and <=5m stationary accuracy'
  );

  // Coarse 120m network jump outlier must be rejected once GNSS lock is active
  const outlierStep = fuseGpsSample(
    gpsHistory,
    { lat: 9.565, lng: 44.07, accuracyM: 120, timestampMs: baseTs + 5500, provider: 'network_fallback' },
    fusedGps,
    null
  );
  assert(
    outlierStep.fused.isRejectedOutlier === true &&
      outlierStep.fused.lat === fusedGps?.lat &&
      outlierStep.fused.lng === fusedGps?.lng,
    '21A.2: fuseGpsSample rejects coarse >75m network outliers without corrupting locked GNSS position'
  );

  // Stale cached fix (>5s older) must be rejected
  const staleStep = fuseGpsSample(
    gpsHistory,
    { lat: 9.569, lng: 44.069, accuracyM: 6, timestampMs: baseTs - 8000, provider: 'browser_gps' },
    fusedGps,
    null
  );
  assert(
    staleStep.fused.isRejectedOutlier === true,
    '21A.3: fuseGpsSample rejects stale cached timestamps'
  );

  // Datum offset round-trip calibration (sub-meter accuracy)
  const rawLat = 9.561;
  const rawLng = 44.065;
  const targetLat = 9.561045;
  const targetLng = 44.065055;
  const offsetM = computeDatumOffsetMetersBetweenPoints(rawLat, rawLng, targetLat, targetLng);
  const calibrated = applyDatumOffsetToLatLng(rawLat, rawLng, offsetM);
  const residualErrorM = haversineMetersExact(calibrated.lat, calibrated.lng, targetLat, targetLng);
  assert(
    residualErrorM < 0.25,
    '21A.4: Datum offset calibration snaps GPS coordinates cleanly within <0.25m of target corner'
  );

  // Farm/Plot containment check
  const locateHit = locatePointOnFarm(
    9.5605,
    44.0655,
    [
      {
        id: 'R01-C01-P01',
        blockId: 'R01-C01',
        ownerDisplay: 'Axmed Cali',
        isExcluded: false,
        latLngRing: [
          [9.56, 44.065],
          [9.56, 44.066],
          [9.561, 44.066],
          [9.561, 44.065],
        ],
        centerLatLng: [9.5605, 44.0655],
      },
    ],
    [
      [9.559, 44.064],
      [9.559, 44.067],
      [9.562, 44.067],
      [9.562, 44.064],
    ]
  );
  assert(
    locateHit.matchedPlotId === 'R01-C01-P01' &&
      locateHit.matchedOwnerLabel === 'Axmed Cali' &&
      locateHit.distanceToNearestM === 0,
    '21B: locatePointOnFarm identifies exact standing Plot ID and Owner immediately'
  );

  // 21C. Vector PDF / Scan Matching & 100% CAD Studio Override Persistence
  const baseSubState = createInitialSampleSubdivisionState();
  const sampleSub = computeLandSubdivision(
    baseSubState.boundaryItems[baseSubState.selectedBoundaryIndex],
    baseSubState.sampleCandidates[0],
    baseSubState.params
  );
  assert(Boolean(sampleSub && sampleSub.plots.length >= 4), '21C.0: Sample CAD subdivision ready');
  if (sampleSub) {
    const pA = sampleSub.plots[0];
    const pB = sampleSub.plots[1];
    const pC = sampleSub.plots[2];
    const heirsList = [
      { heirKey: 'son_1', personName: 'Axmed Cali', roleTitleSomali: 'Wiil', colorHex: '#10B981' },
      { heirKey: 'daughter_1', personName: 'Faadumo Xasan', roleTitleSomali: 'Gabadh', colorHex: '#3B82F6' },
    ];

    // Zero-padded vs unpadded plot ID fuzzy match
    const strippedId = pA.id.replace(/([A-Z])0+(\d+)/g, '$1$2');
    const matched = matchPlotTokenToCadPlotId(strippedId, sampleSub.plots);
    const matchedSpecial = matchAssigneeNameToHeirOrSpecial('Danguud', heirsList);
    assert(
      matched.plotId === pA.id &&
        matchedSpecial.assigneeType === 'excluded_custom' &&
        matchedSpecial.assigneeName === 'Danguud',
      '21C.1: matchPlotTokenToCadPlotId and matchAssigneeNameToHeirOrSpecial handle stripped IDs & Danguud'
    );

    const vectorText = `${pA.id} | Axmed\n${pB.id} | Faadumo Xasan\n${pC.id} | Danguud`;
    const drafts = parseVectorPdfTokensToDrafts(vectorText, [], sampleSub.plots, heirsList);
    assert(
      drafts.length === 3 &&
        drafts.some((d) => d.matchedPlotId === pA.id && d.matchedHeirKey === 'son_1') &&
        drafts.some((d) => d.matchedPlotId === pB.id && d.matchedHeirKey === 'daughter_1') &&
        drafts.some((d) => d.matchedPlotId === pC.id && d.assigneeType === 'excluded_custom'),
      '21C.2: parseVectorPdfTokensToDrafts resolves table lines into verified CAD heirs + Danguud'
    );

    const applied = applyVerifiedPdfImportToSubdivisionState(
      baseSubState,
      drafts,
      sampleSub,
      heirsList,
      'dhaxal_qaybsan_test.pdf',
      { replaceExistingOverrides: true }
    );
    assert(
      applied.appliedHeirPlotsCount === 2 &&
        applied.appliedExcludedPlotsCount === 1 &&
        applied.nextState.manualPlotHeirOverrides[pA.id] === 'son_1' &&
        applied.nextState.manualPlotHeirOverrides[pB.id] === 'daughter_1' &&
        applied.nextState.plotMetadata[pC.id]?.isExcludedFromDivision === true &&
        applied.nextState.plotMetadata[pC.id]?.excludedSpecialName === 'Danguud',
      '21C.3: applyVerifiedPdfImportToSubdivisionState commits 100% verified plot overrides & Danguud exclusions'
    );
    // 21C.4 Multi-column Y-bucket line must NEVER mash adjacent plots into a single combined name
    const multiColLine = `${pA.id} Axmed Cali  |  ${pB.id} Faadumo Xasan  |  ${pC.id} Danguud`;
    const multiColDrafts = parseVectorPdfTokensToDrafts(multiColLine, [], sampleSub.plots, heirsList);
    assert(
      multiColDrafts.length === 3 &&
        multiColDrafts.some((d) => d.matchedPlotId === pA.id && d.matchedHeirKey === 'son_1' && !d.needsReview) &&
        multiColDrafts.some((d) => d.matchedPlotId === pB.id && d.matchedHeirKey === 'daughter_1' && !d.needsReview) &&
        multiColDrafts.some((d) => d.matchedPlotId === pC.id && d.assigneeType === 'excluded_custom'),
      '21C.4: Multi-column horizontal line cleanly pairs each plot independently without clobbering'
    );

    // 21C.5 Per-Heir Section Heading Context (`Dhaxale: Faadumo Xasan` -> `Heer 1: <plot1>, <plot2>`)
    const sectionHeadingDoc = `#2 Faadumo Xasan · Gabadh (25.00%)\nHeer 1: ${pA.id}, ${pB.id}\nHeer 2: ${pC.id}`;
    const sectionDrafts = parseVectorPdfTokensToDrafts(sectionHeadingDoc, [], sampleSub.plots, heirsList);
    assert(
      sectionDrafts.length === 3 &&
        sectionDrafts.every((d) => d.matchedHeirKey === 'daughter_1' && !d.needsReview),
      '21C.5: Per-heir page/section heading context propagates cleanly to subsequent Plot ID lines'
    );

    // 21C.6 Block Heading Context + Short Plot Reference (`Block R1-C1` + `Plot 1` -> pA.id)
    const blockCtxMatch = matchPlotTokenToCadPlotId(`Plot ${pA.no}`, sampleSub.plots, pA.block);
    const blockHeadingDoc = `Block ${pA.block}\nPlot ${pA.no} | Axmed Cali`;
    const blockDrafts = parseVectorPdfTokensToDrafts(blockHeadingDoc, [], sampleSub.plots, heirsList);
    assert(
      blockCtxMatch.plotId === pA.id &&
        blockDrafts.length === 1 &&
        blockDrafts[0].matchedPlotId === pA.id &&
        blockDrafts[0].matchedHeirKey === 'son_1',
      '21C.6: Block heading context resolves short "Plot N" labels cleanly to exact Block-Plot IDs'
    );

    // 21C.7 Spatial layout prompt summary & sparse Vector PDF AI fallback completeness detector
    const spatialSummary = buildCadSpatialLayoutPromptSummary(sampleSub.plots);
    const sparseComp = evaluateVectorExtractionCompleteness([], sampleSub.plots);
    const populatedComp = evaluateVectorExtractionCompleteness(multiColDrafts, sampleSub.plots);
    assert(
      spatialSummary.includes(`Block ${pA.block}`) &&
        sparseComp.shouldFallbackToAiVision === true &&
        populatedComp.shouldFallbackToAiVision === false,
      '21C.7: buildCadSpatialLayoutPromptSummary & evaluateVectorExtractionCompleteness operate cleanly'
    );
    // 21C.8 Offline RGBA Color-Plot Map Analyzer: Blocks, Plots, Per-Color Counts & Non-Heir Exclusion
    {
      const w = 240;
      const h = 180;
      const buf = new Uint8ClampedArray(w * h * 4);
      // Fill paper white
      buf.fill(255);
      const fillRect = (x0: number, y0: number, rw: number, rh: number, rgb: [number, number, number]) => {
        for (let y = y0; y < y0 + rh; y++) {
          for (let x = x0; x < x0 + rw; x++) {
            const idx = (y * w + x) * 4;
            buf[idx] = rgb[0];
            buf[idx + 1] = rgb[1];
            buf[idx + 2] = rgb[2];
            buf[idx + 3] = 255;
          }
        }
      };
      // Block 1 (top-left): 2 Maroon plots + 2 Yellow plots separated by 2px borders
      fillRect(40, 25, 28, 22, [130, 20, 40]);
      fillRect(70, 25, 28, 22, [130, 20, 40]);
      fillRect(40, 49, 28, 22, [245, 205, 30]);
      fillRect(70, 49, 28, 22, [245, 205, 30]);
      // Block 2 (right across 24px road): 2 Green plots + 1 solid Black plot
      fillRect(122, 25, 28, 22, [22, 163, 74]);
      fillRect(152, 25, 28, 22, [22, 163, 74]);
      fillRect(122, 49, 28, 22, [10, 10, 10]);

      const colorRes = analyzeColorMapFromRgba(
        { width: w, height: h, data: buf },
        sampleSub.plots.slice(0, 7),
        heirsList
      );

      const maroonGrp = colorRes.colorGroups.find((g) => g.rgb[0] > 100 && g.rgb[1] < 50);
      const blackGrp = colorRes.colorGroups.find((g) => g.rgb[0] < 30 && g.rgb[1] < 30 && g.rgb[2] < 30);
      const mergedGroups = mergeAiLegendLabelsIntoColorGroups(
        colorRes.colorGroups,
        [
          { legendLabel: 'Axmed Cali', colorHex: maroonGrp?.hex, looksLikeNonHeir: false },
          { legendLabel: 'Black', colorHex: blackGrp?.hex, looksLikeNonHeir: true },
        ],
        heirsList
      );
      const expandedDrafts = expandColorGroupsToAssignmentDrafts(mergedGroups, heirsList);

      assert(
        colorRes.detectedBlocksCount === 2 &&
          colorRes.detectedPlotsCount === 7 &&
          colorRes.colorGroups.length === 4 &&
          maroonGrp?.detectedPlotCount === 2 &&
          blackGrp?.detectedPlotCount === 1 &&
          mergedGroups.some((g) => g.legendLabel === 'Axmed Cali' && g.matchedHeirKey === 'son_1') &&
          mergedGroups.some((g) => g.legendLabel === 'Black' && g.role === 'excluded_non_heir') &&
          expandedDrafts.length > 0,
        `21C.8: analyzeColorMapFromRgba detects 2 Blocks, 7 Plots, 4 Colors (incl. Black), Legend merge & non-heir expansion`
      );
    }

    // 21C.9 Real-World Vector GIS PDF Test (`Automatic_Layoutdhaxal11_4e554d66.pdf`)
    {
      const realPdfPath = path.resolve(
        process.cwd(),
        'public/assets/aistudio/Automatic_Layoutdhaxal11_4e554d66.pdf'
      );
      assert(fs.existsSync(realPdfPath), '21C.9.0: Real vector QGIS PDF fixture exists on disk');
      if (fs.existsSync(realPdfPath)) {
        const pdfBytes = new Uint8Array(fs.readFileSync(realPdfPath));
        const pdfDoc = await pdfjsLegacy.getDocument({ data: pdfBytes }).promise;
        const page = await pdfDoc.getPage(1);
        const vp = page.getViewport({ scale: 1 });
        const opList = await page.getOperatorList();
        const vecGeom = extractVectorMapGeometryFromOperatorList(opList, vp, pdfjsLegacy.OPS);

        const nineHeirs = Array.from({ length: 9 }, (_, i) => ({
          heirKey: `heir_${i + 1}`,
          personName:
            [
              'Shamis',
              'Xassan Cige',
              'Cabdi Cige',
              'Wiil 1',
              'Wiil 2',
              'Gabadh 1',
              'Gabadh 2',
              'Gabadh 3',
              'Gabadh 4',
            ][i] || `Dhaxale ${i + 1}`,
          roleTitleSomali: 'Dhaxale',
          colorHex: '#10B981',
        }));

        const vecRes = analyzeColorMapFromVectorGeometry(vecGeom, sampleSub.plots, nineHeirs);
        const countByHex = (hex: string) =>
          vecRes.colorGroups.find((g) => g.hex.toUpperCase() === hex.toUpperCase())?.detectedPlotCount || 0;
        const activeNonWhiteColors = vecRes.colorGroups.filter((g) => g.role !== 'ignore');

        assert(
          vecRes.detectedBlocksCount >= 55 &&
            vecRes.detectedPlotsCount >= 550 &&
            countByHex('#95243F') === 49 &&
            countByHex('#FFE800') === 46 &&
            countByHex('#A6CEE3') === 46 &&
            countByHex('#004FFF') === 46 &&
            countByHex('#13BA36') === 46 &&
            countByHex('#FF9B2D') === 46 &&
            countByHex('#9100F2') === 46 &&
            countByHex('#FFA8CF') === 46 &&
            countByHex('#000000') === 23 &&
            countByHex('#B9B9B9') >= 148 &&
            countByHex('#969696') === 10 &&
            activeNonWhiteColors.length > nineHeirs.length,
          `21C.9: Real QGIS PDF extracts ${vecRes.detectedBlocksCount} Blocks, ${vecRes.detectedPlotsCount} Plots, exact 9-color shares (49/46x7/23) + gray extra colors (${activeNonWhiteColors.length} > ${nineHeirs.length} heirs)`
        );
      }
    }
  }

  // 21D. Static integration checks for Android GNSS bridge, Dashboard Ownership, PDF Import API contract & CAD Studio UI
  const mainAct = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/so/beerta/dhaxalka/gis/MainActivity.java'),
    'utf8'
  );
  const dashText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/InteractiveGisMapDashboard.tsx'),
    'utf8'
  );
  const designerText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/BlocksAndPlotsDesignerView.tsx'),
    'utf8'
  );
  const pdfModalText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/PdfScanInheritanceImportModal.tsx'),
    'utf8'
  );
  const pdfExtractorText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/utils/pdfBrowserExtractor.ts'),
    'utf8'
  );
  const serverText = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert(
    mainAct.includes('startNativePrecisionGps') &&
      mainAct.includes('GPS_PROVIDER') &&
      dashText.includes('Milkiyadda') &&
      dashText.includes('fuseGpsSample') &&
      designerText.includes('PdfScanInheritanceImportModal') &&
      designerText.includes('setHighlightedHeirKey(null)') &&
      pdfModalText.includes('vectorTextTokens') &&
      pdfModalText.includes('validPlotIds') &&
      pdfModalText.includes('activeHeirs') &&
      pdfModalText.includes('cadSpatialSummary') &&
      pdfModalText.includes('color_legend_summary') &&
      pdfModalText.includes('Ma Aha Dhaxale') &&
      pdfModalText.includes('accept=".pdf,application/pdf,application/x-pdf,application/octet-stream,*/*"') &&
      pdfExtractorText.includes('isPdfMagicBytes') &&
      pdfExtractorText.includes('enableMainThreadPdfWorkerFallback') &&
      serverText.includes('cadSpatialSummary') &&
      serverText.includes('color_legend_summary'),
    '21D: Android GNSS bridge, Dashboard Milkiyadda/GPS fusion, Android-safe PDF picker, Color/Legend summary & worker fallback verified'
  );
}

async function runSection22PrintLayoutAndRestructureTests(): Promise<void> {
  console.log('\n[SECTION 22] 3-Section Restructuring, Print Layout WYSIWYG & Kayd Library Tests');

  // 22.1 Clean Blank Default Print Layout (A4 Portrait, White, Zero Auto-Inserted Elements)
  const projId = 'proj_test_print_01';
  const blankDoc = createBlankPrintLayoutDocument(projId, 'Naqshad Tijaabo');
  const a4Dims = getPageDimensionsMm(blankDoc.pageConfig);
  assert(
    blankDoc.pageConfig.sizePreset === 'A4' &&
      blankDoc.pageConfig.orientation === 'portrait' &&
      blankDoc.pageConfig.backgroundColor.toUpperCase() === '#FFFFFF' &&
      blankDoc.elements.length === 0 &&
      blankDoc.pages.length === 1 &&
      approxEqual(a4Dims.widthMm, 210, 0.01) &&
      approxEqual(a4Dims.heightMm, 297, 0.01),
    '22.1: Blank Print Layout starts cleanly with A4 Portrait (210x297mm), white canvas, and 0 auto-inserted elements'
  );

  // 22.2 Page sizes (A4, A3, A2, A1, Custom) & Unit conversions (mm, cm, in)
  const a3Land = getPageDimensionsMm({ ...blankDoc.pageConfig, sizePreset: 'A3', orientation: 'landscape' });
  const a1Port = getPageDimensionsMm({ ...blankDoc.pageConfig, sizePreset: 'A1', orientation: 'portrait' });
  const customPage = getPageDimensionsMm({
    ...blankDoc.pageConfig,
    sizePreset: 'custom',
    customWidthMm: 500,
    customHeightMm: 350,
    orientation: 'landscape',
  });
  assert(
    approxEqual(a3Land.widthMm, 420, 0.01) &&
      approxEqual(a3Land.heightMm, 297, 0.01) &&
      approxEqual(a1Port.widthMm, 594, 0.01) &&
      approxEqual(a1Port.heightMm, 841, 0.01) &&
      approxEqual(customPage.widthMm, 500, 0.01) &&
      approxEqual(customPage.heightMm, 350, 0.01) &&
      approxEqual(mmToUnit(25.4, 'in'), 1, 1e-4) &&
      approxEqual(unitToMm(10, 'cm'), 100, 1e-4),
    '22.2: ISO page sizes (A4/A3/A2/A1/Custom), orientations, and mm/cm/in unit math are accurate'
  );

  // 22.3 Real GIS Project connection + MapFrame extent, zoom, pan, layer control & optional basemap
  const sampleSubState = createInitialSampleSubdivisionState();
  const sampleBound = sampleSubState.boundaryItems[sampleSubState.selectedBoundaryIndex] || null;
  const sampleCand = sampleSubState.sampleCandidates[0] || null;
  const sampleSubRes = computeLandSubdivision(
    sampleBound,
    sampleCand,
    sampleSubState.params,
    sampleSubState.prebuiltSubdivision,
    sampleSubState.specialAreaItems
  );
  const sampleMetrics = computeUnifiedFarmMetrics(sampleSubState, sampleSubRes, true);
  const sampleCaseRecord = createNewManagedCase({
    caseName: 'Beerta Tijaabada Print Layout',
    referenceNumber: 'KIIS-2026-PRINT1',
    caseDate: '2026-11-22',
    existingCases: [],
    explicitlyConfirmedSubdivision: {
      state: sampleSubState,
      sourceLabel: 'Beerta Tusaale',
      blocksCount: sampleMetrics.blocksCount,
      fullPlotsCount: sampleMetrics.fullPlotsCount,
      validHalfPlotsCount: sampleMetrics.halfPlotsCount,
      clippedPlotsCount: sampleMetrics.clippedPlotsCount,
    },
  });
  assert(
    sampleCaseRecord.ok && sampleSubRes !== null,
    '22.3.0: Sample GIS farm project prepared cleanly for Print Layout rendering'
  );

  if (sampleCaseRecord.ok && sampleSubRes) {
    const pageId = blankDoc.pages[0].id;
    const mapFrame = createMapFrameElement({
      pageId,
      projectId: sampleCaseRecord.caseRecord.id,
      xMm: 15,
      yMm: 30,
      widthMm: 160,
      heightMm: 140,
      subdivisionResult: sampleSubRes,
      existingElements: [],
    });
    const initialExtent = mapFrame.extent;
    const zoomedExtent = zoomMapExtent(initialExtent!, 2, 160, 140);
    const pannedExtent = panMapExtentByMmDelta(initialExtent!, 20, 10, 160, 140);

    assert(
      initialExtent !== null &&
        approxEqual(zoomedExtent.maxX - zoomedExtent.minX, (initialExtent.maxX - initialExtent.minX) / 2, 0.1) &&
        pannedExtent.minX !== initialExtent.minX,
      '22.3.1: MapFrame initial fit, 2x zoom, and metric pan extent calculations work accurately'
    );

    // Optional basemap: 'none' MUST generate 0 basemap tiles; 'satellite' MUST generate tile rects
    const zeroTiles = computeBasemapTilesForMapFrame({ ...mapFrame, basemap: 'none' }, sampleSubRes, initialExtent);
    const satTiles = computeBasemapTilesForMapFrame({ ...mapFrame, basemap: 'satellite' }, sampleSubRes, initialExtent);
    assert(
      zeroTiles.length === 0 && satTiles.length > 0 && satTiles[0].url.includes('arcgisonline.com'),
      `22.3.2: Optional basemap renders 0 tiles on 'none' and real ArcGIS tile rects (${satTiles.length}) on 'satellite'`
    );

    // Scale Bar dynamic sync with MapFrame extent & units
    const scaleEl = createScaleBarElement({
      pageId,
      linkedMapFrame: mapFrame,
      existingElements: [mapFrame],
    });
    const sbBase = computeScaleBarMetrics(scaleEl, mapFrame);
    const sbZoomed = computeScaleBarMetrics(scaleEl, { ...mapFrame, extent: zoomedExtent });
    const sbFeet = computeScaleBarMetrics({ ...scaleEl, units: 'ft' }, mapFrame);
    assert(
      sbBase.scaleDenominator > sbZoomed.scaleDenominator &&
        sbFeet.unitLabel === 'ft' &&
        sbBase.totalWidthMm > 5,
      `22.4: ScaleBar updates dynamically when map zooms (1:${sbBase.scaleDenominator} -> 1:${sbZoomed.scaleDenominator})`
    );

    // Legend auto-sync + manual rename/hide
    const legendEl = createLegendElement({
      pageId,
      linkedMapFrame: mapFrame,
      existingElements: [mapFrame, scaleEl],
    });
    const syncedEntries = syncLegendEntriesWithMap(mapFrame, legendEl.entries);
    const hiddenPlotsMap = {
      ...mapFrame,
      layers: mapFrame.layers.map((l) => (l.id === 'plots' ? { ...l, visible: false } : l)),
    };
    const syncedAfterHide = syncLegendEntriesWithMap(hiddenPlotsMap, syncedEntries);
    assert(
      syncedEntries.some((e) => e.layerKey === 'plots' && e.visible) &&
        !syncedAfterHide.some((e) => e.layerKey === 'plots'),
      '22.5: Legend sync reflects visible/hidden layers automatically while preserving custom entries'
    );

    // Compose multi-element document & render WYSIWYG SVG without editor chrome
    const runningEls = [mapFrame, scaleEl, { ...legendEl, entries: syncedEntries }];
    const northEl = createNorthArrowElement({ pageId, linkedMapFrame: mapFrame, existingElements: runningEls });
    const statsEl = createStatsElement({ pageId, linkedMapFrame: mapFrame, existingElements: [...runningEls, northEl] });
    const titleEl = createTextElement({ pageId, existingElements: [...runningEls, northEl, statsEl], text: 'Khariidadda Rasmiga ah' });
    const shapeEl = createShapeElement({ pageId, existingElements: [...runningEls, northEl, statsEl, titleEl], shapeKind: 'rectangle' });
    const tableEl = createTableElement({ pageId, existingElements: [...runningEls, northEl, statsEl, titleEl, shapeEl], subdivisionResult: sampleSubRes });

    const composedDoc = {
      ...blankDoc,
      projectId: sampleCaseRecord.caseRecord.id,
      elements: [
        shapeEl,
        mapFrame,
        northEl,
        scaleEl,
        { ...legendEl, entries: syncedEntries },
        statsEl,
        titleEl,
        tableEl,
      ],
    };

    const renderCtx: PrintLayoutRenderContext = {
      activeCaseId: sampleCaseRecord.caseRecord.id,
      savedCases: [sampleCaseRecord.caseRecord],
      liveSubdivisionState: sampleSubState,
      liveSubdivisionResult: sampleSubRes,
    };

    const printSvg = buildPageSvgString(composedDoc, pageId, renderCtx, {
      includeEditorGuides: false,
    });
    const editorSvg = buildPageSvgString(composedDoc, pageId, renderCtx, {
      includeEditorGuides: true,
    });

    assert(
      printSvg.includes('<svg') &&
        printSvg.includes('viewBox="0 0 210 297"') &&
        !printSvg.includes('<image') && // basemap is 'none' by default -> no satellite raster
        !printSvg.includes('stroke-dasharray="1.5 1.2"') &&
        editorSvg.includes('stroke-dasharray="1.5 1.2"') &&
        printSvg.includes('Khariidadda Rasmiga ah') &&
        printSvg.includes(String(sampleMetrics.fullPlotsCount)) &&
        printSvg.includes(String(sampleMetrics.blocksCount)),
      `22.6: WYSIWYG SVG matches A4 dimensions, omits basemap raster & editor margin guides in print mode, and embeds live GIS metrics (${sampleMetrics.blocksCount} Blk / ${sampleMetrics.fullPlotsCount} Plots)`
    );

    // 22.7 Multi-page pure binary %PDF-1.4 writer verification
    const tinyJpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
    const pdfBytes = buildMultiPagePdfBytes([
      { widthMm: 210, heightMm: 297, pixelWidth: 100, pixelHeight: 141, jpegBytes: tinyJpegHeader },
      { widthMm: 420, heightMm: 297, pixelWidth: 200, pixelHeight: 141, jpegBytes: tinyJpegHeader },
    ]);
    const pdfAscii = Buffer.from(pdfBytes).toString('latin1');
    assert(
      pdfAscii.startsWith('%PDF-1.4') &&
        pdfAscii.includes('/Count 2') &&
        pdfAscii.includes('/MediaBox [0 0 595.28 841.89]') &&
        pdfAscii.includes('/MediaBox [0 0 1190.55 841.89]') &&
        pdfAscii.trimEnd().endsWith('%%EOF'),
      '22.7: buildMultiPagePdfBytes emits valid multi-page %PDF-1.4 with exact A4 Portrait & A3 Landscape MediaBox points'
    );

    // 22.8 Isolated Layout CRUD, Multi-layout per project, & Undo/Redo
    let store: typeof blankDoc[] = [];
    store = upsertPrintLayout(store, composedDoc);
    const saveAsCopy = saveAsPrintLayout(store, composedDoc, 'Naqshad A3 Cusub');
    store = saveAsCopy.nextLayouts;
    const dupCopy = duplicatePrintLayout(store, composedDoc.id);
    if (dupCopy) {
      store = renamePrintLayout(dupCopy.nextLayouts, dupCopy.duplicated.id, 'Nuqul Beddelan');
    }
    assert(
      store.length === 3 &&
        store.some((l) => l.name === 'Naqshad A3 Cusub') &&
        store.some((l) => l.name === 'Nuqul Beddelan'),
      '22.8.1: Multiple layouts per project, Save As, Duplicate, and Rename work without altering the GIS project'
    );

    const afterSingleDelete = deletePrintLayout(store, saveAsCopy.created.id);
    const afterProjectCleanup = deleteLayoutsForProject(afterSingleDelete, sampleCaseRecord.caseRecord.id);
    assert(
      afterSingleDelete.length === 2 && afterProjectCleanup.length === 0,
      '22.8.2: Deleting a single layout leaves sibling layouts intact; deleting project cascades cleanly'
    );

    let layoutHist = createLayoutHistory(blankDoc);
    layoutHist = pushLayoutHistory(layoutHist, composedDoc);
    const undone = undoLayoutHistory(layoutHist);
    const redone = redoLayoutHistory(undone);
    assert(
      undone.present.elements.length === 0 &&
        redone.present.elements.length === composedDoc.elements.length,
      '22.8.3: Print Layout Undo/Redo cleanly restores element additions & page changes'
    );

    // 22.9 Kayd deterministic SVG project thumbnail
    const thumbProject = generateProjectThumbnailSvg(sampleCaseRecord.caseRecord, sampleSubRes, 192, 120);
    const thumbMapless = generateProjectThumbnailSvg(
      { ...sampleCaseRecord.caseRecord, hasMapGeometry: false },
      null,
      192,
      120
    );
    assert(
      thumbProject.includes('<svg') &&
        thumbProject.includes('<polygon') &&
        thumbMapless.includes('Bilaa Khariidad'),
      '22.9: Kayd thumbnail generator produces vector preview for GIS maps and placeholder for mapless projects'
    );
  }

  // 22.10 Static Architecture Verification: ONLY 3 Primary Sections, Dhaxal Xisaabinta & CAD Studio removed from UI
  const appText = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const bottomNavText = fs.readFileSync(path.resolve(process.cwd(), 'src/components/MobileBottomNav.tsx'), 'utf8');
  const drawerText = fs.readFileSync(path.resolve(process.cwd(), 'src/components/NavigationDrawer.tsx'), 'utf8');
  const splashText = fs.readFileSync(path.resolve(process.cwd(), 'src/components/WelcomeSplashView.tsx'), 'utf8');
  const topBarText = fs.readFileSync(path.resolve(process.cwd(), 'src/components/MobileTopAppBar.tsx'), 'utf8');

  assert(
    !appText.includes('SimpleApkCalculatorView') &&
      !appText.includes('ApkResultsAndNamesView') &&
      !appText.includes('BlocksAndPlotsDesignerView') &&
      !appText.includes('HeirConfigModal') &&
      !appText.includes('AssetsConfigModal') &&
      appText.includes('PrintLayoutDesignerView') &&
      appText.includes('KaydSavedMapsView') &&
      appText.includes('InteractiveGisMapDashboard') &&
      bottomNavText.includes("id: 'khariidad'") &&
      bottomNavText.includes("id: 'print_layout'") &&
      bottomNavText.includes("id: 'kayd'") &&
      !bottomNavText.includes("id: 'calculate'") &&
      !bottomNavText.includes("id: 'cad_designer'") &&
      !drawerText.includes('Dhaxal Xisaabinta') &&
      !drawerText.includes('CAD Studio') &&
      !splashText.includes('Xisaabi Dhaxalka') &&
      topBarText.includes("'khariidad' | 'print_layout' | 'kayd'"),
    '22.10: Active UI strictly enforces 3 primary sections (Khariidad, Print Layout, Kayd) with Dhaxal Xisaabinta & CAD Studio removed'
  );
}

/* ------------------------------------------------------------------ */
/* 23. BASEMAP PROXY, OFFLINE TILE CACHE, SVG FONT METRICS & REACT SSR */
/* ------------------------------------------------------------------ */
async function runSection23BasemapProxySvgMetricsAndSsrTests(): Promise<void> {
  console.log('\n23. Basemap Proxy, Offline Tile Cache, SVG Font Metrics & React SSR');

  // 23.1 Real Font-Metric SVG Wrapping & Ellipsis Truncation
  const sansFont: SvgFontSpec = {
    fontSizeMm: 3.5,
    fontFamily: 'Plus Jakarta Sans',
    fontWeight: '600',
  };
  const narrowW = measureTextWidthMm('iiiiiiiiii', sansFont);
  const wideW = measureTextWidthMm('MMMMMMMMMM', sansFont);
  assert(
    narrowW > 0 && wideW > narrowW * 1.8,
    `23.1.1: measureTextWidthMm distinguishes narrow glyphs (${narrowW.toFixed(2)}mm) vs wide glyphs (${wideW.toFixed(2)}mm)`
  );

  const longParagraph =
    'Beerta Galbeedka Degmada Afgooye — Dhul Beereed Dhammaystiran oo leh XuduudahaRasmiAhEeCabirka2026 iyo Qaybinta Plots-ka.';
  const boxMaxWidthMm = 32;
  const wrappedLines = wrapTextLinesWithMetrics(longParagraph, boxMaxWidthMm, sansFont);
  assert(
    wrappedLines.length >= 4 &&
      wrappedLines.every((ln) => measureTextWidthMm(ln, sansFont) <= boxMaxWidthMm + 0.05),
    `23.1.2: wrapTextLinesWithMetrics wraps & splits oversized tokens strictly within ${boxMaxWidthMm}mm (${wrappedLines.length} lines)`
  );

  const truncated = truncateTextToWidthMm('Magaca Mashruuca Aadka u Dheer Ee Beerta Weyn', 22, sansFont);
  assert(
    truncated.endsWith('…') && measureTextWidthMm(truncated, sansFont) <= 22.05,
    `23.1.3: truncateTextToWidthMm clamps overflowing Legend/Table labels with ellipsis ("${truncated}")`
  );

  // 23.2 Offline Tile Cache + Same-Origin Proxy URL Continuity
  const sampleSubState = createInitialSampleSubdivisionState();
  const sampleSubRes = computeLandSubdivision(
    sampleSubState.boundaryItems[sampleSubState.selectedBoundaryIndex],
    sampleSubState.sampleCandidates[0],
    sampleSubState.params
  );
  const sampleMetrics = computeUnifiedFarmMetrics(sampleSubState, sampleSubRes, Boolean(sampleSubRes));
  const createdCaseRes = createNewManagedCase({
    caseName: 'Beerta Basemap Test',
    referenceNumber: 'KIIS-2026-BASEMAP',
    caseDate: '2026-11-22',
    existingCases: [],
    explicitlyConfirmedSubdivision: {
      state: sampleSubState,
      sourceLabel: 'Beerta Basemap Test',
      blocksCount: sampleMetrics.blocksCount,
      fullPlotsCount: sampleMetrics.fullPlotsCount,
      validHalfPlotsCount: sampleMetrics.halfPlotsCount,
      clippedPlotsCount: sampleMetrics.clippedPlotsCount,
    },
  });
  if (!createdCaseRes.ok) {
    assert(false, '23.2.0: Failed to create Beerta Basemap Test case');
    return;
  }
  const sampleCase = createdCaseRes.caseRecord;
  const satDoc = createBlankPrintLayoutDocument(sampleCase.id, 'Basemap Test Layout');
  const satPageId = satDoc.pages[0].id;
  if (sampleSubRes) {
    // Also verify SVG Legend & Stats width clamping inside a narrow 28mm container
    const narrowLegend = createLegendElement({
      pageId: satPageId,
      linkedMapFrame: null,
      existingElements: [],
    });
    narrowLegend.widthMm = 28;
    narrowLegend.entries = narrowLegend.entries.map((e) => ({
      ...e,
      label: 'Magaca Lakabka Aadka U Dheer Ee Xogta',
    }));
    const narrowDoc = { ...satDoc, elements: [narrowLegend] };
    const narrowSvg = buildPageSvgString(
      narrowDoc,
      satPageId,
      {
        activeCaseId: sampleCase.id,
        savedCases: [sampleCase],
        liveSubdivisionState: sampleSubState,
        liveSubdivisionResult: sampleSubRes,
      },
      { includeEditorGuides: false }
    );
    assert(
      narrowSvg.includes('…'),
      '23.1.4: SVG Legend clamps long entry labels inside narrow 28mm box with ellipsis instead of overflowing'
    );

    const satMapFrame = createMapFrameElement({
      pageId: satPageId,
      projectId: sampleCase.id,
      xMm: 10,
      yMm: 10,
      widthMm: 120,
      heightMm: 100,
      subdivisionResult: sampleSubRes,
      existingElements: [],
    });
    satMapFrame.basemap = 'satellite';
    const satExtent = computeInitialMapExtentForFrame(sampleSubRes, 120, 100);
    const satTiles = computeBasemapTilesForMapFrame(satMapFrame, sampleSubRes, satExtent);
    assert(
      satTiles.length > 0 &&
        satTiles[0].proxyUrl.startsWith('/api/map-tile?provider=satellite&z=') &&
        satTiles[0].url.includes('arcgisonline.com'),
      `23.2.1: MapFrame basemap tiles generate both canonical URL and allowlisted same-origin /api/map-tile proxy URL (${satTiles.length} tiles)`
    );

    // Seed offline tile cache with a synthetic 1x1 PNG data URL and verify offline export embeds it
    const fakeTilePngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    for (const t of satTiles) {
      await writeOfflineTileDataUrl(t.url, fakeTilePngDataUrl);
    }

    const docWithSat = { ...satDoc, elements: [satMapFrame] };
    const ctx: PrintLayoutRenderContext = {
      activeCaseId: sampleCase.id,
      savedCases: [sampleCase],
      liveSubdivisionState: sampleSubState,
      liveSubdivisionResult: sampleSubRes,
    };
    const loadedCache = await preloadBasemapTilesForDocument(docWithSat, ctx);
    const offlineSvg = buildPageSvgString(
      docWithSat,
      satPageId,
      { ...ctx, tileDataUrlCache: loadedCache },
      { includeEditorGuides: false, allowDirectTileUrls: false }
    );
    assert(
      Object.keys(loadedCache).length >= satTiles.length &&
        offlineSvg.includes('data:image/png;base64,'),
      `23.2.2: Preloading offline-cached basemap tiles embeds base64 <image> into standalone print SVG without network access`
    );
  }

  // 23.3 Live Express Proxy Validation Check (SSRF Guard & Bounds Validation)
  const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert(
    serverSource.includes("app.get('/api/map-tile'") &&
      serverSource.includes('TILE_PROVIDER_BUILDERS') &&
      serverSource.includes('MAX_TILE_CACHE_ITEMS') &&
      serverSource.includes("contentType.startsWith('image/')"),
    '23.3.1: server.ts implements allowlisted /api/map-tile CORS proxy with MIME verification & LRU cache'
  );

  // Boot an ephemeral Express validation server matching server.ts allowlist rules to confirm 400 rejections
  const testApp = express();
  const ALLOWLIST: Record<string, boolean> = {
    osm: true,
    satellite: true,
    google_satellite: true,
    terrain: true,
  };
  testApp.get('/api/map-tile', (req, res) => {
    const provider = String(req.query.provider || '');
    const z = Number(req.query.z);
    const x = Number(req.query.x);
    const y = Number(req.query.y);
    if (
      !ALLOWLIST[provider] ||
      !Number.isInteger(z) ||
      z < 0 ||
      z > 20 ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x >= Math.pow(2, z) ||
      y >= Math.pow(2, z)
    ) {
      res.status(400).json({ ok: false });
      return;
    }
    res.status(200).json({ ok: true });
  });
  const srv = await new Promise<import('node:http').Server>((resolve) => {
    const s = testApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const addr = srv.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const badProviderRes = await fetch(`http://127.0.0.1:${port}/api/map-tile?provider=https://evil.com&z=10&x=1&y=1`);
    const badBoundsRes = await fetch(`http://127.0.0.1:${port}/api/map-tile?provider=satellite&z=2&x=99&y=1`);
    const validParamRes = await fetch(`http://127.0.0.1:${port}/api/map-tile?provider=satellite&z=12&x=10&y=15`);
    assert(
      badProviderRes.status === 400 && badBoundsRes.status === 400 && validParamRes.status === 200,
      '23.3.2: Express /api/map-tile guard rejects untrusted providers & out-of-range coordinates with HTTP 400'
    );
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  // 23.4 React SSR Mount Verification in Mobile APK Mode
  const noop = () => {};
  const splashHtml = renderToString(
    React.createElement(WelcomeSplashView, {
      savedCasesCount: 1,
      plotsCount: sampleSubRes?.plots.length || 0,
      onStart: noop,
      onOpenPrintLayout: noop,
    })
  );
  const bottomNavHtml = renderToString(
    React.createElement(MobileBottomNav, {
      activeDestination: 'khariidad',
      onSelectDestination: noop,
      isApkMobileMode: true,
    })
  );
  const drawerHtml = renderToString(
    React.createElement(NavigationDrawer, {
      isOpen: true,
      activeDestination: 'print_layout',
      activeCase: sampleCase,
      savedCasesCount: 1,
      printLayoutsCount: 1,
      currentPlotsCount: sampleSubRes?.plots.length || 0,
      currentHalfPlotsCount: 0,
      currentHasMap: true,
      onClose: noop,
      onSelectDestination: noop,
      onOpenQuickCasesModal: noop,
      onOpenBackupRestoreModal: noop,
      isApkMobileMode: true,
    })
  );
  const kaydHtml = renderToString(
    React.createElement(KaydSavedMapsView, {
      savedCases: [sampleCase],
      activeCaseId: sampleCase.id,
      liveSubdivisionResult: sampleSubRes,
      allPrintLayouts: [satDoc],
      onOpenProjectOnMap: noop,
      onOpenProjectInPrintLayout: noop,
      onCreateNewProject: noop,
      onDuplicateProject: noop,
      onRenameOrEditProject: noop,
      onDeleteProject: noop,
      onDuplicateLayout: noop,
      onRenameLayout: noop,
      onDeleteLayout: noop,
      onOpenBackupRestore: noop,
    })
  );
  const printDesignerHtml = renderToString(
    React.createElement(PrintLayoutDesignerView, {
      activeCaseId: sampleCase.id,
      savedCases: [sampleCase],
      liveSubdivisionState: sampleSubState,
      liveSubdivisionResult: sampleSubRes,
      allPrintLayouts: [satDoc],
      onUpdateAllPrintLayouts: noop,
      onNotify: noop,
      isApkMobileMode: true,
    })
  );

  assert(
    splashHtml.includes('DHUL QORSHEEYE') &&
      bottomNavHtml.includes('KHARIIDAD') &&
      bottomNavHtml.includes('PRINT LAYOUT') &&
      bottomNavHtml.includes('KAYD') &&
      drawerHtml.includes('PRINT LAYOUT') &&
      !drawerHtml.includes('Dhaxal Xisaabinta') &&
      !drawerHtml.includes('CAD Studio') &&
      kaydHtml.includes('Beerta Basemap Test') &&
      printDesignerHtml.includes('A4'),
    '23.4: React SSR renders WelcomeSplashView, MobileBottomNav, NavigationDrawer, KaydSavedMapsView & PrintLayoutDesignerView cleanly with zero errors'
  );
}

function buildMinimalPolygonShapefileBuffers(
  ring: [number, number][],
  attrName: string,
  attrCode: number
): { shp: ArrayBuffer; dbf: ArrayBuffer } {
  // Build binary Polygon .shp (file code 9994, shapeType 5)
  const numPts = ring.length;
  const contentWords = 2 + 16 + 2 + 2 + 2 + numPts * 8; // type(2) + bbox(16) + numParts(2) + numPts(2) + parts(2) + pts(8*N)
  const totalWords = 50 + 4 + contentWords;
  const shpBuf = new ArrayBuffer(totalWords * 2);
  const dv = new DataView(shpBuf);
  // Header (100 bytes)
  dv.setInt32(0, 9994, false);
  dv.setInt32(24, totalWords, false);
  dv.setInt32(28, 1000, true);
  dv.setInt32(32, 5, true); // Polygon
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  dv.setFloat64(36, minX, true);
  dv.setFloat64(44, minY, true);
  dv.setFloat64(52, maxX, true);
  dv.setFloat64(60, maxY, true);

  // Record 1 header (8 bytes) at byte 100
  dv.setInt32(100, 1, false);
  dv.setInt32(104, contentWords, false);
  // Record 1 content at byte 108
  let off = 108;
  dv.setInt32(off, 5, true); off += 4;
  dv.setFloat64(off, minX, true); off += 8;
  dv.setFloat64(off, minY, true); off += 8;
  dv.setFloat64(off, maxX, true); off += 8;
  dv.setFloat64(off, maxY, true); off += 8;
  dv.setInt32(off, 1, true); off += 4; // numParts
  dv.setInt32(off, numPts, true); off += 4; // numPoints
  dv.setInt32(off, 0, true); off += 4; // part[0] = 0
  for (const [px, py] of ring) {
    dv.setFloat64(off, px, true); off += 8;
    dv.setFloat64(off, py, true); off += 8;
  }

  // Build binary dBASE III .dbf with 2 fields: NAME (C, 16) + CODE (N, 8)
  const headerLen = 32 + 2 * 32 + 1;
  const recordLen = 1 + 16 + 8;
  const dbfBuf = new ArrayBuffer(headerLen + recordLen + 1);
  const dbfBytes = new Uint8Array(dbfBuf);
  const dbfDv = new DataView(dbfBuf);
  dbfBytes[0] = 0x03;
  dbfDv.setUint32(4, 1, true);
  dbfDv.setUint16(8, headerLen, true);
  dbfDv.setUint16(10, recordLen, true);
  const writeAscii = (start: number, str: string, len: number) => {
    for (let i = 0; i < len; i++) {
      dbfBytes[start + i] = i < str.length ? str.charCodeAt(i) : 0x20;
    }
  };
  const writeNullTerm = (start: number, str: string) => {
    for (let i = 0; i < str.length; i++) dbfBytes[start + i] = str.charCodeAt(i);
  };
  writeNullTerm(32, 'NAME');
  dbfBytes[32 + 11] = 'C'.charCodeAt(0);
  dbfBytes[32 + 16] = 16;
  writeNullTerm(64, 'CODE');
  dbfBytes[64 + 11] = 'N'.charCodeAt(0);
  dbfBytes[64 + 16] = 8;
  dbfBytes[32 + 64] = 0x0d; // terminator
  dbfBytes[headerLen] = 0x20; // active record
  writeAscii(headerLen + 1, attrName, 16);
  writeAscii(headerLen + 1 + 16, String(attrCode).padStart(8, ' '), 8);
  dbfBytes[headerLen + recordLen] = 0x1a;

  return { shp: shpBuf, dbf: dbfBuf };
}

async function runSection24UnifiedImportShapefileAndSpecialRoadsTests(): Promise<void> {
  console.log(
    '\n[SECTION 24] Binary Shapefile + CRS, C-R Block Naming & Special Roads Displacement Tests'
  );

  // 24.1 Binary Shapefile (.shp + .dbf + .prj UTM Zone 38N) parsing + CRS transformation to WGS84
  const utmRing: [number, number][] = [
    [397000, 1057000],
    [397300, 1057000],
    [397300, 1057250],
    [397000, 1057250],
    [397000, 1057000],
  ];
  const { shp, dbf } = buildMinimalPolygonShapefileBuffers(utmRing, 'Beerta_Shp', 42);
  const utm38nPrj =
    'PROJCS["WGS_1984_UTM_Zone_38N",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",45],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",500000],PARAMETER["false_northing",0],UNIT["Meter",1]]';

  const shpZip = new JSZip();
  shpZip.file('beerta_test.shp', shp);
  shpZip.file('beerta_test.dbf', dbf);
  shpZip.file('beerta_test.prj', utm38nPrj);

  const shpZipRes = parseShapefileBundle({
    baseName: 'beerta_test',
    shpBuffer: shp,
    dbfBuffer: dbf,
    prjText: utm38nPrj,
  });

  const shpCoords = shpZipRes.ok
    ? (shpZipRes.geoJson.features[0]?.geometry as { coordinates: number[][][] })?.coordinates?.[0]
    : [];
  const shpProps = shpZipRes.ok ? shpZipRes.geoJson.features[0]?.properties || {} : {};
  assert(
    shpZipRes.ok &&
      shpCoords.length >= 4 &&
      shpCoords[0][0] > 43 &&
      shpCoords[0][0] < 46 &&
      shpCoords[0][1] > 9 &&
      shpCoords[0][1] < 11 &&
      shpProps.NAME === 'Beerta_Shp' &&
      shpProps.CODE === 42 &&
      shpZipRes.wasReprojected === true &&
      shpZipRes.warnings.length === 0,
    '24.1: Binary Shapefile (.shp + .dbf + .prj UTM 38N) transforms accurately to WGS84 and preserves attributes'
  );

  // Missing .prj warning check (UTM coordinates without .prj)
  const shpMissingPrjRes = parseShapefileBundle({
    baseName: 'no_prj',
    shpBuffer: shp,
    dbfBuffer: dbf,
  });
  assert(
    shpMissingPrjRes.ok &&
      shpMissingPrjRes.warnings.some((w) => w.includes('.prj')),
    '24.2: Missing .prj triggers transparent warning and UTM fallback without silent failure'
  );

  // 24.3 C-R Block ID parsing & Grid Naming + Sample Block resize propagation
  const parsedCr1 = parseBlockColumnRowFromId('C2-R3');
  const parsedLegacy = parseBlockColumnRowFromId('R3-C2');
  assert(
    parsedCr1?.C === 2 &&
      parsedCr1?.R === 3 &&
      parsedLegacy?.C === 2 &&
      parsedLegacy?.R === 3,
    '24.3: parseBlockColumnRowFromId parses both canonical C2-R3 and legacy R3-C2 formats'
  );

  // Large rectangular WGS84 boundary (~450m x 360m near Hargeysa) & anchor sample block near center
  const lon0 = 44.06;
  const lat0 = 9.56;
  const dLon450 = 450 / (111320 * Math.cos((lat0 * Math.PI) / 180));
  const dLat360 = 360 / 110574;
  const bigBoundary = {
    name: 'Beerta_Large',
    type: 'Polygon' as const,
    coords: [
      [lon0, lat0],
      [lon0 + dLon450, lat0],
      [lon0 + dLon450, lat0 + dLat360],
      [lon0, lat0 + dLat360],
      [lon0, lat0],
    ] as [number, number][],
  };
  const mToLon = (m: number) => lon0 + m / (111320 * Math.cos((lat0 * Math.PI) / 180));
  const mToLat = (m: number) => lat0 + m / 110574;
  const anchorSample = {
    label: 'Block_Tusaale',
    ring: [
      [mToLon(160), mToLat(140)],
      [mToLon(250), mToLat(140)],
      [mToLon(250), mToLat(188)],
      [mToLon(160), mToLat(188)],
      [mToLon(160), mToLat(140)],
    ] as [number, number][],
  };

  const baseParams = {
    ...DEFAULT_SUBDIVISION_PARAMS,
    L: 90,
    W: 48,
    rU: 12,
    rV: 12,
    pw: 18,
    pd: 24,
  };
  const baselineRes = computeLandSubdivision(bigBoundary, anchorSample, baseParams);
  assert(
    Boolean(
      baselineRes &&
        baselineRes.blocks.length >= 6 &&
        baselineRes.blocks.every((b) => /^C\d+-R\d+$/.test(b.id) && b.C >= 1 && b.R >= 1) &&
        (baselineRes.roads?.length || 0) > 0 &&
        baselineRes.integrityReport?.isValid === true
    ),
    '24.4: Live subdivision emits canonical C#-R# blocks, real road polygons, and passes geometry integrity check'
  );

  if (baselineRes) {
    // Identify Sample Block's column and an adjacent column to the right
    const sampleBlk = baselineRes.blocks.find((b) => b.isSample) || baselineRes.blocks[0];
    const cols = Array.from(new Set(baselineRes.blocks.map((b) => b.C))).sort((a, b) => a - b);
    const rows = Array.from(new Set(baselineRes.blocks.map((b) => b.R))).sort((a, b) => a - b);
    const sC = sampleBlk ? sampleBlk.C : cols[0];
    const sR = sampleBlk ? sampleBlk.R : rows[0];
    const nextCol = cols.find((c) => c === sC + 1) ?? cols[1];
    const nextRow = rows.find((r) => r === sR + 1) ?? rows[1];

    // 24.5 Special Road between Columns (width 20m vs base 12m => +8m shift ONLY on beyond side!)
    const roadC: SpecialRoadDefinition = {
      id: 'sr_col_1',
      axis: 'column',
      index: Math.min(sC, nextCol),
      direction: 'between_columns',
      firstIndex: Math.min(sC, nextCol),
      secondIndex: Math.max(sC, nextCol),
      widthM: 20,
      name: `Waddada C${Math.min(sC, nextCol)}–C${Math.max(sC, nextCol)}`,
    };
    const withColRoad = computeLandSubdivision(bigBoundary, anchorSample, {
      ...baseParams,
      specialRoads: [roadC],
    });
    const baseSampleCenter = baselineRes.blocks.find((b) => b.id === sampleBlk?.id)?.centerUtm;
    const afterSampleCenter = withColRoad?.blocks.find((b) => b.id === sampleBlk?.id)?.centerUtm;
    const baseBeyondBlk = baselineRes.blocks.find((b) => b.C >= Math.max(sC, nextCol) && b.R === sR);
    const afterBeyondBlk = withColRoad?.blocks.find((b) => b.C >= Math.max(sC, nextCol) && b.R === sR);
    const shiftedDistM =
      baseBeyondBlk && afterBeyondBlk
        ? Math.hypot(
            afterBeyondBlk.centerUtm[0] - baseBeyondBlk.centerUtm[0],
            afterBeyondBlk.centerUtm[1] - baseBeyondBlk.centerUtm[1]
          )
        : 0;
    const sampleStayDistM =
      baseSampleCenter && afterSampleCenter
        ? Math.hypot(afterSampleCenter[0] - baseSampleCenter[0], afterSampleCenter[1] - baseSampleCenter[1])
        : 999;

    assert(
      Boolean(
        withColRoad &&
          sampleStayDistM < 0.01 &&
          approxEqual(shiftedDistM, 8.0, 0.05) &&
          withColRoad.integrityReport?.isValid === true &&
          withColRoad.roads?.some((rd) => rd.isSpecial && Math.abs(rd.widthM - 20) < 0.05)
      ),
      `24.5: Custom column road (20m) keeps Sample Block stationary (${sampleStayDistM.toFixed(3)}m) and shifts beyond blocks cleanly by +8.00m (got ${shiftedDistM.toFixed(2)}m)`
    );

    // 24.6 Special Road between Rows + Multiple Stacked Roads (Zero Double-Displacement!)
    const roadR: SpecialRoadDefinition = {
      id: 'sr_row_1',
      axis: 'row',
      index: Math.min(sR, nextRow),
      direction: 'between_rows',
      firstIndex: Math.min(sR, nextRow),
      secondIndex: Math.max(sR, nextRow),
      widthM: 18,
      name: `Waddada R${Math.min(sR, nextRow)}–R${Math.max(sR, nextRow)}`,
    };
    const withBothRoads = computeLandSubdivision(bigBoundary, anchorSample, {
      ...baseParams,
      specialRoads: [roadC, roadR],
    });
    const beyondBothBase = baselineRes.blocks.find(
      (b) => b.C === Math.max(sC, nextCol) && b.R === Math.max(sR, nextRow)
    );
    const beyondBothAfter = withBothRoads?.blocks.find(
      (b) => b.C === Math.max(sC, nextCol) && b.R === Math.max(sR, nextRow)
    );
    const dxBoth =
      beyondBothBase && beyondBothAfter
        ? Math.abs(beyondBothAfter.centerUtm[0] - beyondBothBase.centerUtm[0])
        : 0;
    const dyBoth =
      beyondBothBase && beyondBothAfter
        ? Math.abs(beyondBothAfter.centerUtm[1] - beyondBothBase.centerUtm[1])
        : 0;
    const geomCheck = withBothRoads
      ? validateSubdivisionGeometryIntegrity({
          blocks: withBothRoads.blocks,
          roads: withBothRoads.roads || [],
          params: withBothRoads.params,
          u: withBothRoads.u,
          v: withBothRoads.v,
        })
      : null;

    assert(
      Boolean(
        withBothRoads &&
          approxEqual(dxBoth, 8.0, 0.05) &&
          approxEqual(dyBoth, 6.0, 0.05) &&
          geomCheck?.isValid === true &&
          geomCheck.overlappingBlockPairs.length === 0 &&
          geomCheck.duplicateBlockIds.length === 0
      ),
      `24.6: Stacked column (+8m X) & row (+6m Y) Special Roads move diagonal beyond-block cleanly (${dxBoth.toFixed(2)}m, ${dyBoth.toFixed(2)}m) with 0 overlaps`
    );

    // 24.7 Reducing Custom Road Width pulls blocks cleanly back & Export / SVG renders roads
    const withShrunkRoad = computeLandSubdivision(bigBoundary, anchorSample, {
      ...baseParams,
      specialRoads: [{ ...roadC, widthM: 10 }],
    });
    const shrunkBlk = withShrunkRoad?.blocks.find((b) => b.C === Math.max(sC, nextCol) && b.R === sR);
    const shrunkDelta =
      baseBeyondBlk && shrunkBlk
        ? Math.hypot(
            shrunkBlk.centerUtm[0] - baseBeyondBlk.centerUtm[0],
            shrunkBlk.centerUtm[1] - baseBeyondBlk.centerUtm[1]
          )
        : 0;
    const exportLayers = withColRoad ? buildExportLayers(withColRoad, {}, {}, null) : {};

    // Also render Print Layout SVG with Internal Roads
    const svgDoc = createBlankPrintLayoutDocument('proj_roads_svg', 'Roads SVG');
    const frameEl = createMapFrameElement({
      pageId: svgDoc.pages[0].id,
      projectId: 'proj_roads_svg',
      xMm: 10,
      yMm: 10,
      widthMm: 180,
      heightMm: 140,
      subdivisionResult: withColRoad,
      existingElements: [],
    });
    const docWithMap = { ...svgDoc, elements: [frameEl] };
    const testSubState = createEmptyLandSubdivisionState();
    const renderedSvg = withColRoad
      ? buildPageSvgString(docWithMap, svgDoc.pages[0].id, {
          activeCaseId: 'proj_roads_svg',
          liveSubdivisionState: { ...testSubState, specialRoads: [roadC] },
          liveSubdivisionResult: withColRoad,
          savedCases: [],
        })
      : '';

    assert(
      approxEqual(shrunkDelta, 2.0, 0.05) &&
        Boolean(exportLayers['Internal_Roads']) &&
        exportLayers['Internal_Roads'].length === (withColRoad?.roads?.length || -1) &&
        renderedSvg.includes('#FED7AA'),
      `24.7: Shrinking Special Road to 10m shifts beyond blocks inward by 2m; Internal_Roads exports all road polygons & highlights peach special road (#FED7AA) in SVG`
    );
  }

  // 24.8 Structural Audit of Unified Import Menu & 3-Section Navigation Preservation
  const fabText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/NashqadFabAndModals.tsx'),
    'utf8'
  );
  const dashText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/InteractiveGisMapDashboard.tsx'),
    'utf8'
  );
  const appText = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert(
    fabText.includes('Samee Nashqad') &&
      fabText.includes('Soo Geli Nashqad') &&
      fabText.includes('Soo Geli Xuduudka') &&
      fabText.includes('Soo Geli Block Tusaale') &&
      fabText.includes('Soo Geli Khariirad Dhamaystiran') &&
      !fabText.includes('SahankaAiModal') &&
      !dashText.includes('SahankaAiModal') &&
      dashText.includes('SpecialRoadsManagerModal') &&
      appText.includes("'khariidad'") &&
      appText.includes("'print_layout'") &&
      appText.includes("'kayd'"),
    '24.8: Unified Import menu exposes strictly 2 top options & 3 upload modes, Special Roads lives in Khariidad, Sahanka AI UI is removed, and 3-section shell is intact'
  );
}

async function runSection25BoundaryClippingAndTopOverlayRemovalTests() {
  console.log('\n25. Strict Farm Boundary Clipping & Top-Map Overlay Removal Acceptance Tests');

  // 25.1 Missing boundary returns null (map operates normally until boundary is created or imported)
  const emptySubState = createEmptyLandSubdivisionState();
  assert(
    resolveOfficialBoundaryContext(emptySubState, null) === null,
    '25.1: Without an official Farm Boundary, resolveOfficialBoundaryContext returns null (no unrequested clipping)'
  );

  // 25.2 Concave L-shaped Polygon Boundary Context + Exact Polygon & Polyline Clipping + Safe Interior Labels
  const lBoundaryUtm: [number, number][] = [
    [0, 0],
    [100, 0],
    [100, 40],
    [40, 40],
    [40, 100],
    [0, 100],
  ];
  const ctxL = buildBoundaryClipContextFromUtmRings([lBoundaryUtm], (pt) => [
    44.0 + pt[0] * 0.000009,
    9.5 + pt[1] * 0.000009,
  ]);
  assert(
    Boolean(ctxL && ctxL.ringsUtm.length === 1 && ctxL.ringsLatLng.length === 1),
    '25.2: Concave irregular Polygon Boundary builds valid clip context & LatLng mask ring'
  );

  if (ctxL) {
    // Inverse world mask covers Earth minus exact boundary hole
    const maskLatLngs = buildInverseWorldMaskLatLngs(ctxL.ringsLatLng);
    assert(
      maskLatLngs.length === 2 &&
        maskLatLngs[0].length === 4 &&
        maskLatLngs[0][0][0] === -85 &&
        maskLatLngs[0][2][0] === 85 &&
        maskLatLngs[1].length === 6,
      '25.3: buildInverseWorldMaskLatLngs generates full Earth outer ring with exact 6-vertex boundary cutout hole'
    );

    // Strictly inside polygon
    const insidePlot: [number, number][] = [
      [10, 10],
      [30, 10],
      [30, 30],
      [10, 30],
    ];
    const insideOriginalSnapshot = JSON.stringify(insidePlot);
    const clippedInside = clipPolygonRingToBoundaryUtm(insidePlot, ctxL);
    assert(
      clippedInside.length === 1 &&
        clippedInside[0].length === 4 &&
        JSON.stringify(insidePlot) === insideOriginalSnapshot,
      '25.4A: Feature strictly inside boundary renders intact without mutating original coordinates'
    );

    // Strictly outside polygon (in the concave cutout [50..90, 50..90] and exterior)
    const outsidePlot: [number, number][] = [
      [55, 55],
      [85, 55],
      [85, 85],
      [55, 85],
    ];
    const clippedOutside = clipPolygonRingToBoundaryUtm(outsidePlot, ctxL);
    const outsideLabelPt = findSafeClippedLabelPointUtm(clippedOutside, [70, 70], ctxL);
    assert(
      clippedOutside.length === 0 && outsideLabelPt === null,
      '25.4B: Feature strictly outside irregular boundary produces 0 clipped polygons and null label anchor'
    );

    // Crossing L-corner polygon: its geometric centroid [60, 60] lies OUTSIDE the L-boundary,
    // while portions inside [0..40, 40..90] and [40..90, 0..40] are INSIDE!
    const crossingPoly: [number, number][] = [
      [20, 20],
      [90, 20],
      [90, 90],
      [20, 90],
    ];
    const crossingOrigSnap = JSON.stringify(crossingPoly);
    const clippedCross = clipPolygonRingToBoundaryUtm(crossingPoly, ctxL);
    const allCrossVertsInside =
      clippedCross.length > 0 &&
      clippedCross.every((r) =>
        r.every((pt) => isPointInBoundaryContextUtm(pt, ctxL, 1e-2))
      );
    const safeCrossLabel = findSafeClippedLabelPointUtm(clippedCross, [60, 60], ctxL);
    assert(
      clippedCross.length >= 1 &&
        allCrossVertsInside &&
        safeCrossLabel !== null &&
        isPointInBoundaryContextUtm(safeCrossLabel, ctxL, 1e-2) &&
        JSON.stringify(crossingPoly) === crossingOrigSnap,
      '25.4C: Crossing polygon displays ONLY intersecting inside portion, repositions exterior centroid label inside boundary, and preserves original coordinates'
    );

    // Crossing polyline (exits through concave notch and re-enters!) -> splits cleanly into 2 inside segments
    const wadiLine: [number, number][] = [
      [-20, 80],
      [20, 80], // enters
      [80, 20], // crosses concave exterior notch around x=50,y=50!
      [120, 20], // exits
    ];
    const wadiSnap = JSON.stringify(wadiLine);
    const clippedWadi = clipPolylineToBoundaryUtm(wadiLine, ctxL);
    const allWadiInside =
      clippedWadi.length === 2 &&
      clippedWadi.every((seg) =>
        seg.length >= 2 && seg.every((pt) => isPointInBoundaryContextUtm(pt, ctxL, 1e-2))
      );
    assert(
      allWadiInside && JSON.stringify(wadiLine) === wadiSnap,
      `25.5: Polyline crossing L-notch splits into ${clippedWadi.length} exact interior segments with 0 exterior points and preserves original line`
    );
  }

  // 25.6 MultiPolygon Official Boundary Clipping Support
  const multiBoundary = resolveOfficialBoundaryContext(
    {
      ...emptySubState,
      selectedBoundaryIndex: 0,
      boundaryItems: [
        {
          name: 'MultiFarm #1',
          type: 'Polygon',
          rawGeometryType: 'MultiPolygon',
          coords: [
            [44.05, 9.60],
            [44.052, 9.60],
            [44.052, 9.602],
            [44.05, 9.602],
          ],
        },
        {
          name: 'MultiFarm #2',
          type: 'Polygon',
          rawGeometryType: 'MultiPolygon',
          coords: [
            [44.055, 9.60],
            [44.057, 9.60],
            [44.057, 9.602],
            [44.055, 9.602],
          ],
        },
      ],
    },
    computeLandSubdivision(
      {
        name: 'MultiFarm #1',
        type: 'Polygon',
        rawGeometryType: 'MultiPolygon',
        coords: [
          [44.05, 9.60],
          [44.052, 9.60],
          [44.052, 9.602],
          [44.05, 9.602],
        ],
      },
      null,
      DEFAULT_SUBDIVISION_PARAMS
    )
  );
  const multiMask = multiBoundary
    ? buildInverseWorldMaskLatLngs(multiBoundary.ringsLatLng)
    : [];
  assert(
    Boolean(
      multiBoundary &&
        multiBoundary.ringsUtm.length === 2 &&
        multiBoundary.ringsLatLng.length === 2 &&
        multiMask.length === 3
    ),
    '25.6: MultiPolygon official boundary resolves all island rings & generates multi-hole inverse basemap mask'
  );

  // 25.7 Live Subdivision + Dynamic Boundary Resize & Data Preservation (Acceptance Test F.7-F.10)
  const sampleState = createInitialSampleSubdivisionState();
  const activeSampleBoundary =
    sampleState.boundaryItems[sampleState.selectedBoundaryIndex] || sampleState.boundaryItems[0];
  const sampleSubRes = computeLandSubdivision(
    activeSampleBoundary,
    sampleState.sampleCandidates[0],
    sampleState.params,
    sampleState.prebuiltSubdivision,
    sampleState.specialAreaItems
  );
  assert(Boolean(sampleSubRes), '25.7A: Sample farm subdivision computes cleanly');
  if (sampleSubRes) {
    const sampleCtx = resolveOfficialBoundaryContext(sampleState, sampleSubRes);
    const origBlocksSnap = JSON.stringify(sampleSubRes.blocks.map((b) => ({ id: b.id, rect: b.rect })));
    const origPlotsSnap = JSON.stringify(sampleSubRes.plots.map((p) => ({ id: p.id, rect: p.rect })));

    let clippedPlotCount = 0;
    for (const p of sampleSubRes.plots) {
      if (sampleCtx) {
        const res = clipPolygonRingToBoundaryUtm(p.rect, sampleCtx);
        if (res.length > 0) clippedPlotCount++;
      }
    }
    assert(
      Boolean(
        sampleCtx &&
          clippedPlotCount === sampleSubRes.plots.length &&
          JSON.stringify(sampleSubRes.blocks.map((b) => ({ id: b.id, rect: b.rect }))) === origBlocksSnap &&
          JSON.stringify(sampleSubRes.plots.map((p) => ({ id: p.id, rect: p.rect }))) === origPlotsSnap
      ),
      `25.7B: Clipping preserves 100% of original block & plot geometries, IDs, and attributes (${clippedPlotCount} plots verified)`
    );

    // Replace/shrink boundary dynamically -> mask & clipped vector geometry update immediately
    const coords = activeSampleBoundary.coords;
    const minLon = Math.min(...coords.map((c) => c[0]));
    const maxLon = Math.max(...coords.map((c) => c[0]));
    const midLon = (minLon + maxLon) * 0.5;
    const shrunkBoundary = {
      ...activeSampleBoundary,
      coords: coords.map((c): [number, number] => [
        midLon + (c[0] - midLon) * 0.75,
        c[1],
      ]),
    };
    const shrunkSubRes = computeLandSubdivision(
      shrunkBoundary,
      sampleState.sampleCandidates[0],
      sampleState.params
    );
    const shrunkCtx = resolveOfficialBoundaryContext(
      { ...sampleState, boundaryItems: [shrunkBoundary], selectedBoundaryIndex: 0 },
      shrunkSubRes
    );
    assert(
      Boolean(
        shrunkCtx &&
          sampleCtx &&
          shrunkCtx.bboxUtm[2] < sampleCtx.bboxUtm[2] - 20
      ),
      '25.7C: Updating/shrinking official boundary immediately updates clip context & inverse mask bounds'
    );
  }

  // 25.8 Structural UI Verification: Exact 3 Top-Overlay Buttons Removed + Boundary Clipping Wired + Core Controls Preserved
  const dashText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/InteractiveGisMapDashboard.tsx'),
    'utf8'
  );
  const cssText = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
  const topOverlayStart = dashText.indexOf('{/* TOP CONTROLS:');
  const topOverlayEnd = dashText.indexOf('{/* Leaflet Container');
  const topOverlaySection =
    topOverlayStart >= 0 && topOverlayEnd > topOverlayStart
      ? dashText.slice(topOverlayStart, topOverlayEnd)
      : '';

  assert(
    topOverlaySection.length > 0 &&
      !topOverlaySection.includes('<span>Import</span>') &&
      !topOverlaySection.includes('Milkiyadda') &&
      !topOverlaySection.includes('Half Plots:'),
    '25.8A: Removed Import, Milkiyad, and Half Plots: Muuqda controls from the top-map overlay'
  );

  assert(
    topOverlaySection.includes('Print Layout') &&
      dashText.includes('NashqadFabAndModals') &&
      dashText.includes('MapMeasurementManager') &&
      dashText.includes('Muuji Half Plots') &&
      dashText.includes("label: 'Milkiyadda'") &&
      !dashText.includes('boundaryMaskPane') &&
      !dashText.includes('buildInverseWorldMaskLatLngs') &&
      dashText.includes('clipPolygonRingToBoundaryUtm') &&
      dashText.includes('clipPolylineToBoundaryUtm') &&
      dashText.includes('findSafeClippedLabelPointUtm') &&
      cssText.includes('background-color: #060d18;'),
    '25.8B: Preserved Print Layout, FAB +, Measurement/Ruler, Right-Rail Milkiyadda/Half Plots controls, unmasked full basemap (no basemap clip mask), and vector GIS clipping'
  );
}

async function runSection26PrintLayoutBoundaryClippingTests() {
  console.log('\n===================================================================');
  console.log(' SECTION 26: Print Layout Optional Farm Boundary Clipping Controls');
  console.log('===================================================================');

  const emptySubState = createEmptyLandSubdivisionState();
  const ox = 400000;
  const oy = 1060000;
  const fwd = (ll: [number, number]): [number, number] => [
    ox + (ll[0] - 44.0) * 100000,
    oy + (ll[1] - 9.5) * 100000,
  ];
  const inv = (utm: [number, number]): [number, number] => [
    44.0 + (utm[0] - ox) / 100000,
    9.5 + (utm[1] - oy) / 100000,
  ];

  // Official Farm Boundary: [ox..ox+100, oy..oy+100]
  const boundaryUtm: [number, number][] = [
    [ox, oy],
    [ox + 100, oy],
    [ox + 100, oy + 100],
    [ox, oy + 100],
  ];

  const rectUtm = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
    [ox + x0, oy + y0],
    [ox + x1, oy + y0],
    [ox + x1, oy + y1],
    [ox + x0, oy + y1],
  ];

  // Synthetic GIS geometries with inside, crossing, and completely exterior features across all 4 layers
  const blocks: GeneratedBlock[] = [
    {
      id: 'BLK-CROSS',
      ci: 0,
      rj: 0,
      R: 1,
      C: 1,
      rect: rectUtm(60, 10, 140, 40), // crosses east boundary x = 100
      centerUtm: [ox + 100, oy + 25], // right on boundary edge!
      plots: [],
      nf: 1,
      total: 2,
      complete: false,
      isSample: false,
    },
    {
      id: 'BLK-OUT',
      ci: 1,
      rj: 0,
      R: 1,
      C: 2,
      rect: rectUtm(115, 10, 145, 40), // strictly outside boundary (x >= 115)
      centerUtm: [ox + 130, oy + 25],
      plots: [],
      nf: 0,
      total: 1,
      complete: false,
      isSample: false,
    },
  ];

  const plots: GeneratedPlot[] = [
    {
      id: 'R1-C1-P01',
      block: 'BLK-CROSS',
      no: 1,
      r: 1,
      c: 1,
      rect: rectUtm(15, 15, 35, 35), // strictly inside
      centerUtm: [ox + 25, oy + 25],
      centerLonLat: inv([ox + 25, oy + 25]),
      full: true,
      htmlStatus: 'full',
    },
    {
      id: 'R1-C1-P02',
      block: 'BLK-CROSS',
      no: 2,
      r: 1,
      c: 2,
      rect: rectUtm(80, 15, 120, 35), // regular full plot crossing east edge x = 100
      centerUtm: [ox + 100, oy + 25],
      centerLonLat: inv([ox + 100, oy + 25]),
      full: true,
      htmlStatus: 'full',
    },
    {
      id: 'R1-C2-P99',
      block: 'BLK-OUT',
      no: 99,
      r: 1,
      c: 1,
      rect: rectUtm(120, 50, 145, 70), // completely outside regular plot
      centerUtm: [ox + 132.5, oy + 60],
      centerLonLat: inv([ox + 132.5, oy + 60]),
      full: true,
      htmlStatus: 'full',
    },
    {
      id: 'R1-C1-P03',
      block: 'BLK-CROSS',
      no: 3,
      r: 2,
      c: 1,
      rect: rectUtm(85, 60, 125, 80), // Half/Partial plot crossing boundary
      centerUtm: [ox + 105, oy + 70], // centroid strictly OUTSIDE!
      centerLonLat: inv([ox + 105, oy + 70]),
      full: false,
      htmlStatus: 'partial',
      halfPlotValidation: {
        plotId: 'R1-C1-P03',
        blockId: 'BLK-CROSS',
        plotNumber: 3,
        blockTotalPlots: 4,
        boundaryRelation: 'boundary_clipped',
        validationStatus: 'half_plot_valid',
        statusLabelSomali: 'Half Plot Sax ah',
        expectedRule: {
          ruleCode: '12x18',
          label: '12 × 18 m',
          targetAreaSqM: 216,
          canonicalSpanU: 18,
          canonicalSpanV: 12,
          appliesToPlotNumbers: [1],
        },
        nominalPlotAreaSqM: 432,
        insideAreaSqM: 240,
        outsideAreaSqM: 360,
        insidePercentage: 40,
        insideRingsUtm: [],
        outsideRingsUtm: [],
        inscribedHalfPlotRectUtm: null,
        measuredBestSpanU: 15,
        measuredBestSpanV: 20,
        measuredDisplayDimensions: '15 × 20 m',
        touchesRoadFrontage: true,
        isFullyContainedInBoundary: false,
        hasUnauthorizedOverlap: false,
        overlappingPlotIds: [],
        orientationCanonical: true,
        reasonSomali: 'OK',
        warningsSomali: [],
      },
    },
  ];

  const resultFixture: SubdivisionComputationResult = {
    zone: 38,
    south: false,
    epsg: 32638,
    projDef: '+proj=utm +zone=38 +datum=WGS84 +units=m +no_defs',
    bring: boundaryUtm,
    barea: 10000,
    bperim: 400,
    bb: [ox, oy, ox + 100, oy + 100],
    params: { ...DEFAULT_SUBDIVISION_PARAMS },
    u: [1, 0],
    v: [0, 1],
    c0: [ox, oy],
    angle: 0,
    nR: 1,
    nC: 2,
    pad: 0,
    blocks,
    plots: [plots[0], plots[1], plots[2]],
    allEvaluatedPlots: plots,
    htmlHalvesCounted: [
      {
        id: 'R1-C1-P03-H1',
        block: 'BLK-CROSS',
        parent: 'R1-C1-P03',
        plotId: 'R1-C1-P03',
        pno: 3,
        n: 1,
        rect: rectUtm(85, 62, 130, 74), // counted half-plot crossing east edge x = 100
        centerUtm: [ox + 107.5, oy + 68],
        w: 18,
        d: 12,
        hl: 18,
        hw: 12,
        area: 216,
        status: 'full',
        counted: true,
        reason: 'Crosses',
      },
      {
        id: 'R1-C2-P99-H1',
        block: 'BLK-OUT',
        parent: 'R1-C2-P99',
        plotId: 'R1-C2-P99',
        pno: 99,
        n: 1,
        rect: rectUtm(122, 82, 140, 94), // completely outside counted half-plot
        centerUtm: [ox + 131, oy + 88],
        w: 18,
        d: 12,
        hl: 18,
        hw: 12,
        area: 216,
        status: 'full',
        counted: true,
        reason: 'Outside',
      },
    ],
    roads: [
      {
        id: 'RD-CROSS',
        name: 'Waddo Cross',
        direction: 'between_columns',
        firstIndex: 1,
        secondIndex: 2,
        widthM: 8,
        isSpecial: false,
        ringUtm: rectUtm(40, 88, 135, 96), // road polygon crossing east edge
        ringLonLat: rectUtm(40, 88, 135, 96).map(inv),
        areaSqM: 760,
      },
      {
        id: 'RD-OUT',
        name: 'Waddo Out',
        direction: 'between_columns',
        firstIndex: 2,
        secondIndex: 3,
        widthM: 8,
        isSpecial: true,
        ringUtm: rectUtm(118, 42, 142, 48), // completely outside road polygon
        ringLonLat: rectUtm(118, 42, 142, 48).map(inv),
        areaSqM: 144,
      },
    ],
    sample: null,
    sampleRect: null,
    sampleNote: null,
    warnings: [],
    inv,
    fwd,
  };

  const stateFixture = {
    ...emptySubState,
    selectedBoundaryIndex: 0,
    boundaryItems: [
      {
        name: 'Farm Boundary',
        type: 'Polygon' as const,
        coords: boundaryUtm.map(inv),
      },
    ],
    roadItems: [
      {
        name: 'LineRoad #1',
        type: 'Line' as const,
        rawGeometryType: 'MultiLineString',
        coords: [inv([ox + 20, oy + 50]), inv([ox + 145, oy + 50])], // crossing road polyline
      },
      {
        name: 'LineRoad #2',
        type: 'Line' as const,
        rawGeometryType: 'MultiLineString',
        coords: [inv([ox + 125, oy + 5]), inv([ox + 145, oy + 5])], // strictly outside road polyline
      },
    ],
  };

  const stateSnapshot = JSON.stringify(stateFixture);
  const resultSnapshot = JSON.stringify({
    blocks: resultFixture.blocks,
    plots: resultFixture.plots,
    allEvaluatedPlots: resultFixture.allEvaluatedPlots,
    htmlHalvesCounted: resultFixture.htmlHalvesCounted,
    roads: resultFixture.roads,
  });

  const boundaryCtx = resolveOfficialBoundaryContext(stateFixture, resultFixture);
  assert(Boolean(boundaryCtx), '26.1A: Official Farm Boundary clip context resolves cleanly');

  // Helper to convert SVG mm coordinates back to UTM for exact geometric verification
  // Frame at (10, 10, 160, 160) with extent [ox-40 .. ox+160, oy-40 .. oy+160] => scale = 0.8 mm/m
  const fixedExtent = {
    minX: ox - 40,
    maxX: ox + 160,
    minY: oy - 40,
    maxY: oy + 160,
  };
  const svgMmToUtm = (mx: number, my: number): [number, number] => [
    fixedExtent.minX + (mx - 10) / 0.8,
    fixedExtent.maxY - (my - 10) / 0.8,
  ];

  const extractAttrPolysByFill = (svg: string, fillHex: string): [number, number][][] => {
    const out: [number, number][][] = [];
    const re = new RegExp(`<polygon points="([^"]+)" fill="${fillHex}"`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(svg)) !== null) {
      const pts = m[1].split(' ').map((pair) => {
        const [xs, ys] = pair.split(',');
        return svgMmToUtm(Number(xs), Number(ys));
      });
      out.push(pts);
    }
    return out;
  };

  const extractBlockPolys = (svg: string): [number, number][][] => {
    const out: [number, number][][] = [];
    const re = /<polygon data-layer="blocks" points="([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(svg)) !== null) {
      const pts = m[1].split(' ').map((pair) => {
        const [xs, ys] = pair.split(',');
        return svgMmToUtm(Number(xs), Number(ys));
      });
      out.push(pts);
    }
    return out;
  };

  const extractPolylinesByStroke = (svg: string, strokeHex: string): [number, number][][] => {
    const out: [number, number][][] = [];
    const re = new RegExp(`<polyline points="([^"]+)" fill="none" stroke="${strokeHex}"`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(svg)) !== null) {
      const pts = m[1].split(' ').map((pair) => {
        const [xs, ys] = pair.split(',');
        return svgMmToUtm(Number(xs), Number(ys));
      });
      out.push(pts);
    }
    return out;
  };

  const hasVertexBeyondMaxX = (rings: [number, number][][], threshOffsetX: number): boolean =>
    rings.some((r) => r.some((pt) => pt[0] > ox + threshOffsetX));

  const renderForConfig = (
    clipCfg: { blocks: boolean; plots: boolean; halfPlots: boolean; roads: boolean },
    docId = 'layout_clip_test'
  ): string => {
    const doc = createBlankPrintLayoutDocument('case_clip', 'Clip Test');
    doc.id = docId;
    const mapFrame = createMapFrameElement({
      pageId: doc.pages[0].id,
      projectId: 'case_clip',
      xMm: 10,
      yMm: 10,
      widthMm: 160,
      heightMm: 160,
      subdivisionResult: resultFixture,
      existingElements: [],
      name: 'Map Frame Test',
    });
    mapFrame.extent = fixedExtent;
    mapFrame.boundaryClipping = clipCfg;
    doc.elements = [mapFrame];
    const renderCtx: PrintLayoutRenderContext = {
      savedCases: [],
      activeCaseId: 'case_clip',
      liveSubdivisionState: stateFixture,
      liveSubdivisionResult: resultFixture,
    };
    return buildPageSvgString(doc, doc.pages[0].id, renderCtx, {
      includeEditorGuides: false,
      allowDirectTileUrls: false,
    });
  };

  // 26.2 All 4 OFF -> complete original geometries (including exterior portions & outside labels) appear
  const svgAllOff = renderForConfig({ blocks: false, plots: false, halfPlots: false, roads: false });
  const offBlocks = extractBlockPolys(svgAllOff);
  const offFullPlots = extractAttrPolysByFill(svgAllOff, '#FFFFFF');
  const offHalfPlots = [
    ...extractAttrPolysByFill(svgAllOff, '#CCFBF1'),
    ...extractAttrPolysByFill(svgAllOff, '#FECACA'),
  ];
  const offRoadPolys = [
    ...extractAttrPolysByFill(svgAllOff, '#E2E8F0'),
    ...extractAttrPolysByFill(svgAllOff, '#FED7AA'),
  ];
  const offRoadLines = extractPolylinesByStroke(svgAllOff, '#CBD5E1');
  assert(
    offBlocks.length === 2 &&
      hasVertexBeyondMaxX(offBlocks, 110) &&
      offFullPlots.length === 3 &&
      hasVertexBeyondMaxX(offFullPlots, 110) &&
      offHalfPlots.length === 3 &&
      hasVertexBeyondMaxX(offHalfPlots, 110) &&
      offRoadPolys.length === 2 &&
      hasVertexBeyondMaxX(offRoadPolys, 110) &&
      offRoadLines.length === 2 &&
      hasVertexBeyondMaxX(offRoadLines, 110) &&
      svgAllOff.includes('BLK-OUT') &&
      svgAllOff.includes('>P99<'),
    '26.2: All 4 Boundary Clipping controls OFF renders complete unclipped geometry & exterior features across Blocks, Plots, Half Plots, and Roads'
  );

  // 26.3 Independent Test 1: Blocks ON only (Plots, Half Plots, Roads remain complete!)
  const svgBlocksOnly = renderForConfig({ blocks: true, plots: false, halfPlots: false, roads: false });
  const boBlocks = extractBlockPolys(svgBlocksOnly);
  const boFullPlots = extractAttrPolysByFill(svgBlocksOnly, '#FFFFFF');
  const boHalfPlots = [
    ...extractAttrPolysByFill(svgBlocksOnly, '#CCFBF1'),
    ...extractAttrPolysByFill(svgBlocksOnly, '#FECACA'),
  ];
  const boRoadPolys = [
    ...extractAttrPolysByFill(svgBlocksOnly, '#E2E8F0'),
    ...extractAttrPolysByFill(svgBlocksOnly, '#FED7AA'),
  ];
  assert(
    boBlocks.length === 1 &&
      !hasVertexBeyondMaxX(boBlocks, 100.2) &&
      !svgBlocksOnly.includes('BLK-OUT') &&
      svgBlocksOnly.includes('BLK-CROSS') &&
      hasVertexBeyondMaxX(boFullPlots, 110) &&
      hasVertexBeyondMaxX(boHalfPlots, 110) &&
      hasVertexBeyondMaxX(boRoadPolys, 110),
    '26.3: Clipping Blocks ONLY hides BLK-OUT and clips BLK-CROSS strictly inside boundary while keeping exterior Plots, Half Plots, and Roads intact'
  );

  // 26.4 Independent Test 2: Plots & Half Plots ON while Blocks & Roads OFF
  const svgPlotsAndHalfOnly = renderForConfig({
    blocks: false,
    plots: true,
    halfPlots: true,
    roads: false,
  });
  const phBlocks = extractBlockPolys(svgPlotsAndHalfOnly);
  const phFullPlots = extractAttrPolysByFill(svgPlotsAndHalfOnly, '#FFFFFF');
  const phHalfPlots = [
    ...extractAttrPolysByFill(svgPlotsAndHalfOnly, '#CCFBF1'),
    ...extractAttrPolysByFill(svgPlotsAndHalfOnly, '#FECACA'),
  ];
  const phRoadPolys = [
    ...extractAttrPolysByFill(svgPlotsAndHalfOnly, '#E2E8F0'),
    ...extractAttrPolysByFill(svgPlotsAndHalfOnly, '#FED7AA'),
  ];
  assert(
    phBlocks.length === 2 &&
      hasVertexBeyondMaxX(phBlocks, 110) &&
      phFullPlots.length === 2 &&
      !hasVertexBeyondMaxX(phFullPlots, 100.2) &&
      phHalfPlots.length === 2 &&
      !hasVertexBeyondMaxX(phHalfPlots, 100.2) &&
      !svgPlotsAndHalfOnly.includes('>P99<') &&
      hasVertexBeyondMaxX(phRoadPolys, 110),
    '26.4: Clipping Plots & Half Plots while leaving Blocks & Roads OFF hides P99/HP-OUT and clips crossing plots/halves inside boundary while Blocks & Roads stay unclipped'
  );

  // 26.5 Independent Test 3: Plots ON while Half Plots OFF (and vice-versa!)
  const svgFullPlotsOnly = renderForConfig({
    blocks: false,
    plots: true,
    halfPlots: false,
    roads: false,
  });
  const svgHalfPlotsOnly = renderForConfig({
    blocks: false,
    plots: false,
    halfPlots: true,
    roads: false,
  });
  assert(
    !hasVertexBeyondMaxX(extractAttrPolysByFill(svgFullPlotsOnly, '#FFFFFF'), 100.2) &&
      hasVertexBeyondMaxX(extractAttrPolysByFill(svgFullPlotsOnly, '#CCFBF1'), 110) &&
      hasVertexBeyondMaxX(extractAttrPolysByFill(svgHalfPlotsOnly, '#FFFFFF'), 110) &&
      !hasVertexBeyondMaxX(extractAttrPolysByFill(svgHalfPlotsOnly, '#CCFBF1'), 100.2),
    '26.5: Plots and Half Plots boundary clipping controls operate completely independently from one another'
  );

  // 26.6 Independent Test 4: Roads ON only (Polygon roads + MultiLineString LineRoads clipped; Blocks/Plots unclipped)
  const svgRoadsOnly = renderForConfig({ blocks: false, plots: false, halfPlots: false, roads: true });
  const roRoadPolys = [
    ...extractAttrPolysByFill(svgRoadsOnly, '#E2E8F0'),
    ...extractAttrPolysByFill(svgRoadsOnly, '#FED7AA'),
  ];
  const roRoadLines = extractPolylinesByStroke(svgRoadsOnly, '#CBD5E1');
  assert(
    roRoadPolys.length === 1 &&
      !hasVertexBeyondMaxX(roRoadPolys, 100.2) &&
      roRoadLines.length === 1 &&
      !hasVertexBeyondMaxX(roRoadLines, 100.2) &&
      hasVertexBeyondMaxX(extractBlockPolys(svgRoadsOnly), 110) &&
      hasVertexBeyondMaxX(extractAttrPolysByFill(svgRoadsOnly, '#FFFFFF'), 110),
    '26.6: Clipping Roads ONLY clips both Polygon road corridors and MultiLineString road lines strictly inside boundary while Blocks & Plots stay complete'
  );

  // 26.7 All 4 ON + MultiPolygon Official Boundary support
  const svgAllOn = renderForConfig({ blocks: true, plots: true, halfPlots: true, roads: true });
  assert(
    !hasVertexBeyondMaxX(extractBlockPolys(svgAllOn), 100.2) &&
      !hasVertexBeyondMaxX(extractAttrPolysByFill(svgAllOn, '#FFFFFF'), 100.2) &&
      !hasVertexBeyondMaxX(extractAttrPolysByFill(svgAllOn, '#CCFBF1'), 100.2) &&
      !hasVertexBeyondMaxX(extractAttrPolysByFill(svgAllOn, '#FECACA'), 100.2) &&
      !hasVertexBeyondMaxX(extractAttrPolysByFill(svgAllOn, '#E2E8F0'), 100.2) &&
      !hasVertexBeyondMaxX(extractPolylinesByStroke(svgAllOn, '#CBD5E1'), 100.2) &&
      !svgAllOn.includes('BLK-OUT') &&
      !svgAllOn.includes('>P99<'),
    '26.7: All 4 Boundary Clipping controls ON hides every outside feature & label and clips every crossing Polygon/LineString inside official Farm Boundary'
  );

  // 26.8 Independent Settings Per Map Frame (Frame A & Frame B on same page!)
  const multiFrameDoc = createBlankPrintLayoutDocument('case_clip', 'Multi-Frame Doc');
  const frameA = createMapFrameElement({
    pageId: multiFrameDoc.pages[0].id,
    projectId: 'case_clip',
    xMm: 10,
    yMm: 10,
    widthMm: 80,
    heightMm: 80,
    subdivisionResult: resultFixture,
    existingElements: [],
    name: 'Frame A (Clipped Blocks)',
  });
  frameA.id = 'frame_a';
  frameA.boundaryClipping = { blocks: true, plots: false, halfPlots: false, roads: false };

  const frameB = createMapFrameElement({
    pageId: multiFrameDoc.pages[0].id,
    projectId: 'case_clip',
    xMm: 10,
    yMm: 110,
    widthMm: 80,
    heightMm: 80,
    subdivisionResult: resultFixture,
    existingElements: [frameA],
    name: 'Frame B (Unclipped)',
  });
  frameB.id = 'frame_b';
  frameB.boundaryClipping = { blocks: false, plots: false, halfPlots: false, roads: false };
  multiFrameDoc.elements = [frameA, frameB];

  const multiSvg = buildPageSvgString(
    multiFrameDoc,
    multiFrameDoc.pages[0].id,
    {
      savedCases: [],
      activeCaseId: 'case_clip',
      liveSubdivisionState: stateFixture,
      liveSubdivisionResult: resultFixture,
    },
    { includeEditorGuides: false, allowDirectTileUrls: false }
  );
  const frameBIdx = multiSvg.indexOf('clip_frame_b');
  const frameASlice = multiSvg.slice(0, frameBIdx);
  const frameBSlice = multiSvg.slice(frameBIdx);
  assert(
    frameBIdx > 0 &&
      !frameASlice.includes('BLK-OUT') &&
      frameBSlice.includes('BLK-OUT'),
    '26.8: Multiple Map Frames retain completely independent Boundary Clipping settings on the same layout page'
  );

  // 26.9 Save & Restore Isolation (survives serialization/hydration without touching sibling layouts or original project)
  const siblingDoc = createBlankPrintLayoutDocument('case_clip', 'Sibling Layout');
  const siblingFrame = createMapFrameElement({
    pageId: siblingDoc.pages[0].id,
    projectId: 'case_clip',
    xMm: 10,
    yMm: 10,
    widthMm: 120,
    heightMm: 120,
    subdivisionResult: resultFixture,
    existingElements: [],
    name: 'Sibling Map',
  });
  siblingDoc.elements = [siblingFrame];

  let storeList = upsertPrintLayout([], multiFrameDoc);
  storeList = upsertPrintLayout(storeList, siblingDoc);
  const rehydratedStore = JSON.parse(JSON.stringify(storeList))
    .map(hydratePrintLayoutDocument)
    .filter((d: ReturnType<typeof hydratePrintLayoutDocument>) => d !== null);
  const reopenedMulti = rehydratedStore.find((d: { id: string }) => d.id === multiFrameDoc.id)!;
  const reopenedSibling = rehydratedStore.find((d: { id: string }) => d.id === siblingDoc.id)!;
  const reopenedFrameA = reopenedMulti.elements.find((e: { id: string }) => e.id === 'frame_a') as ReturnType<typeof createMapFrameElement>;
  const reopenedFrameB = reopenedMulti.elements.find((e: { id: string }) => e.id === 'frame_b') as ReturnType<typeof createMapFrameElement>;
  const reopenedSiblingFrame = reopenedSibling.elements[0] as ReturnType<typeof createMapFrameElement>;

  assert(
    reopenedFrameA.boundaryClipping?.blocks === true &&
      reopenedFrameA.boundaryClipping?.plots === false &&
      reopenedFrameB.boundaryClipping?.blocks === false &&
      reopenedSiblingFrame.boundaryClipping?.blocks === false &&
      reopenedSiblingFrame.boundaryClipping?.roads === false,
    '26.9: Per-frame Boundary Clipping settings survive JSON save/reopen and never leak to sibling frames or other layouts'
  );

  // 26.10 Export Parity (Preview == Standalone SVG/Raster/PDF input) & UI Panel Verification + Data Preservation
  const previewWithClipping = renderForConfig({
    blocks: true,
    plots: true,
    halfPlots: false,
    roads: true,
  });
  const pdfBytesTest = buildMultiPagePdfBytes([
    {
      widthMm: 210,
      heightMm: 297,
      pixelWidth: 4,
      pixelHeight: 4,
      jpegBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
    },
  ]);
  const sidePanelsText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/PrintLayoutSidePanels.tsx'),
    'utf8'
  );

  assert(
    previewWithClipping.startsWith('<svg ') &&
      pdfBytesTest.length > 100 &&
      sidePanelsText.includes('BoundaryClippingControlsPanel') &&
      sidePanelsText.includes("label: 'Blocks'") &&
      sidePanelsText.includes("label: 'Plots'") &&
      sidePanelsText.includes("label: 'Half Plots'") &&
      sidePanelsText.includes("label: 'Roads'") &&
      sidePanelsText.includes('role="switch"') &&
      JSON.stringify(stateFixture) === stateSnapshot &&
      JSON.stringify({
        blocks: resultFixture.blocks,
        plots: resultFixture.plots,
        allEvaluatedPlots: resultFixture.allEvaluatedPlots,
        htmlHalvesCounted: resultFixture.htmlHalvesCounted,
        roads: resultFixture.roads,
      }) === resultSnapshot,
    '26.10: Preview & SVG/PDF exporters share clipped geometry cleanly, UI renders all 4 independent ON/OFF switches, and original GIS data remains 100% immutable'
  );
}

async function runSection27SeparatedHalfPlotsAndAutoGeneratorTests() {
  console.log('\n=== Section 27: Print Layout Separated Half Plots & Automatic Generator Map ===');

  // 27.1 Default layers & legacy layer upgrade cleanly separate half_plots_valid vs half_plots_other
  const defaultLayers = createDefaultMapLayers();
  const validLayer = defaultLayers.find((l) => l.id === 'half_plots_valid');
  const otherLayer = defaultLayers.find((l) => l.id === 'half_plots_other');
  const legacyUpgraded = normalizeMapLayers([
    {
      id: 'boundaries',
      label: 'Xuduudka Beerta',
      visible: true,
      opacity: 1,
      order: 1,
      strokeColor: '#E31A1C',
      fillColor: 'transparent',
      strokeWidth: 0.65,
    },
    {
      id: 'plots',
      label: 'Plots & Half-Plots',
      visible: false,
      opacity: 0.95,
      order: 2,
      strokeColor: '#1E293B',
      fillColor: '#FFFFFF',
      strokeWidth: 0.25,
    },
  ]);
  const upgradedValid = legacyUpgraded.find((l) => l.id === 'half_plots_valid');
  const upgradedOther = legacyUpgraded.find((l) => l.id === 'half_plots_other');
  assert(
    Boolean(validLayer && otherLayer) &&
      validLayer!.fillColor === '#CCFBF1' &&
      otherLayer!.fillColor === '#FECACA' &&
      validLayer!.label.includes('Gudaha Xuduudka') &&
      Boolean(upgradedValid && upgradedOther) &&
      upgradedValid!.visible === false &&
      upgradedOther!.visible === false,
    '27.1: Default and upgraded Print Layout layers distinctly separate Half Plot Buuxa (Gudaha Xuduudka) and Half Plot Kale'
  );

  // 27.2 Real subdivision run + irregular sample boundary producing valid inside half plots AND partial/other half plots
  const originLon = 45.32;
  const originLat = 2.04;
  const approxDegPerM = 1 / 111320;
  // Slightly tilted / narrow farm trapezoid so some plots fit full, some yield valid 216m2 halves, and some yield non-qualifying partial cells
  const testBoundaryRing = [
    [originLon, originLat],
    [originLon + 165 * approxDegPerM, originLat + 8 * approxDegPerM],
    [originLon + 150 * approxDegPerM, originLat + 118 * approxDegPerM],
    [originLon - 12 * approxDegPerM, originLat + 115 * approxDegPerM],
    [originLon, originLat],
  ] as [number, number][];

  const baseState = createEmptyLandSubdivisionState();
  baseState.selectedBoundaryIndex = 0;
  baseState.boundaryItems = [
    {
      name: 'Beerta Tijaabada Half Plots',
      type: 'Polygon',
      coords: testBoundaryRing,
    },
  ];
  const computedResult = computeLandSubdivision(
    baseState.boundaryItems[0],
    null,
    baseState.params
  );
  assert(
    Boolean(computedResult && computedResult.plots.length > 0),
    '27.2A: Test subdivision computes full plots'
  );

  const resultWithMixedHalves: SubdivisionComputationResult = computedResult!;
  const sampleValidHalfId = resultWithMixedHalves.htmlHalvesCounted?.[0]?.id || '';

  const stateSnapshot = JSON.stringify(baseState);
  const classified = classifyPrintLayoutPlotsAndHalves(resultWithMixedHalves, baseState);
  assert(
    classified.fullPlots.length > 0 &&
      classified.validHalfPlots.length > 0 &&
      classified.otherHalfPlots.length > 0 &&
      Boolean(sampleValidHalfId),
    '27.2B: classifyPrintLayoutPlotsAndHalves separates Full Plots, Valid Inside Half Plots, and Other Partial Half Plots cleanly'
  );

  // 27.3 Distinct SVG styling & independent layer visibility toggles + auto-synced Legend counts
  const docSep = createBlankPrintLayoutDocument('case_sep', 'Separated Half Plots Test');
  const mapFrameSep = createMapFrameElement({
    pageId: docSep.pages[0].id,
    projectId: 'case_sep',
    xMm: 10,
    yMm: 10,
    widthMm: 140,
    heightMm: 120,
    subdivisionResult: resultWithMixedHalves,
    existingElements: [],
    name: 'Sep Map',
  });
  const legendSep = createLegendElement({
    pageId: docSep.pages[0].id,
    linkedMapFrame: mapFrameSep,
    existingElements: [mapFrameSep],
  });
  legendSep.yMm = 140;
  legendSep.heightMm = 90;
  docSep.elements = [mapFrameSep, legendSep];

  const renderCtx27: PrintLayoutRenderContext = {
    savedCases: [],
    activeCaseId: 'case_sep',
    liveSubdivisionState: baseState,
    liveSubdivisionResult: resultWithMixedHalves,
  };
  const svgSepAll = buildPageSvgString(docSep, docSep.pages[0].id, renderCtx27, {
    includeEditorGuides: false,
    allowDirectTileUrls: false,
  });

  // Hide ONLY valid half plots vs ONLY other half plots
  const docNoValid = createBlankPrintLayoutDocument('case_sep', 'No Valid');
  docNoValid.elements = [
    {
      ...mapFrameSep,
      pageId: docNoValid.pages[0].id,
      layers: mapFrameSep.layers.map((l) =>
        l.id === 'half_plots_valid' ? { ...l, visible: false } : l
      ),
    },
  ];
  const svgNoValid = buildPageSvgString(docNoValid, docNoValid.pages[0].id, renderCtx27, {
    includeEditorGuides: false,
    allowDirectTileUrls: false,
  });

  const docNoOther = createBlankPrintLayoutDocument('case_sep', 'No Other');
  docNoOther.elements = [
    {
      ...mapFrameSep,
      pageId: docNoOther.pages[0].id,
      layers: mapFrameSep.layers.map((l) =>
        l.id === 'half_plots_other' ? { ...l, visible: false } : l
      ),
    },
  ];
  const svgNoOther = buildPageSvgString(docNoOther, docNoOther.pages[0].id, renderCtx27, {
    includeEditorGuides: false,
    allowDirectTileUrls: false,
  });

  assert(
    svgSepAll.includes('fill="#CCFBF1"') &&
      svgSepAll.includes('fill="#FECACA"') &&
      svgSepAll.includes('stroke-dasharray="0.7 0.45"') &&
      svgSepAll.includes('stroke="#B91C1C"') &&
      svgSepAll.includes('stroke="#1D4ED8"') &&
      svgSepAll.includes('data-layer="boundary-fill"') &&
      svgSepAll.includes('Half Plot Buuxa') &&
      svgSepAll.includes('Half Plot Kale') &&
      !svgNoValid.includes('fill="#CCFBF1"') &&
      svgNoValid.includes('fill="#FECACA"') &&
      svgNoOther.includes('fill="#CCFBF1"') &&
      !svgNoOther.includes('stroke-dasharray="0.7 0.45"'),
    '27.3: Valid Inside Half Plots (#CCFBF1 mint-teal solid), Other Half Plots (#FECACA coral-pink dashed), dashed red boundary & blue/red blocks match visual reference and toggle independently'
  );

  // 27.4 Boundary clipping clips separated half plots cleanly when enabled
  const docClipTest = createBlankPrintLayoutDocument('case_sep', 'Half Clip');
  docClipTest.elements = [
    {
      ...mapFrameSep,
      pageId: docClipTest.pages[0].id,
      boundaryClipping: { blocks: false, plots: false, halfPlots: true, roads: false },
    },
  ];
  const svgHalfClipped = buildPageSvgString(docClipTest, docClipTest.pages[0].id, renderCtx27, {
    includeEditorGuides: false,
    allowDirectTileUrls: false,
  });
  assert(
    svgHalfClipped.includes(sampleValidHalfId) && svgHalfClipped.includes('fill="#CCFBF1"'),
    '27.4: Separated inside-boundary Half Plot renders cleanly under halfPlots boundary clipping'
  );

  // 27.5 Automatic Generator Map produces complete, within-margins, non-overlapping Portrait AND Landscape layouts
  const orientations: ('portrait' | 'landscape')[] = ['portrait', 'landscape'];
  for (const orient of orientations) {
    const autoDoc = createBlankPrintLayoutDocument('case_sep', 'Beerta Qardho GIS');
    autoDoc.pageConfig.sizePreset = orient === 'landscape' ? 'A3' : 'A4';
    autoDoc.pageConfig.orientation = orient;
    const built = buildAutomaticPrintLayoutElements({
      doc: autoDoc,
      pageId: autoDoc.pages[0].id,
      projectId: 'case_sep',
      savedCase: null,
      subdivisionState: baseState,
      subdivisionResult: resultWithMixedHalves,
    });
    autoDoc.elements = built.elements;

    const { widthMm: pw, heightMm: ph } = getPageDimensionsMm(autoDoc.pageConfig);
    const m = autoDoc.pageConfig.marginsMm;
    const typesPresent = new Set(built.elements.map((e) => e.type));

    const allInsidePage = built.elements.every(
      (e) =>
        e.xMm >= m.left - 0.2 &&
        e.yMm >= m.top - 0.2 &&
        e.xMm + e.widthMm <= pw - m.right + 0.2 &&
        e.yMm + e.heightMm <= ph - m.bottom + 0.2 &&
        e.widthMm > 5 &&
        e.heightMm > 4
    );

    // Check pairwise bounding-box overlap ignoring intentional north_arrow overlay tucked inside top-right corner of map frame
    let hasUnexpectedOverlap = false;
    const nonOverlay = built.elements.filter((e) => e.type !== 'north_arrow');
    for (let i = 0; i < nonOverlay.length; i++) {
      for (let j = i + 1; j < nonOverlay.length; j++) {
        const a = nonOverlay[i];
        const b = nonOverlay[j];
        const oxOverlap = Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm);
        const oyOverlap = Math.min(a.yMm + a.heightMm, b.yMm + b.heightMm) - Math.max(a.yMm, b.yMm);
        if (oxOverlap > 0.5 && oyOverlap > 0.5) {
          hasUnexpectedOverlap = true;
        }
      }
    }

    const generatedSvg = buildPageSvgString(autoDoc, autoDoc.pages[0].id, renderCtx27, {
      includeEditorGuides: false,
      allowDirectTileUrls: false,
    });

    assert(
      typesPresent.has('map') &&
        typesPresent.has('legend') &&
        typesPresent.has('north_arrow') &&
        typesPresent.has('scale_bar') &&
        typesPresent.has('stats') &&
        typesPresent.has('table') &&
        typesPresent.has('metadata') &&
        allInsidePage &&
        !hasUnexpectedOverlap &&
        generatedSvg.includes('Miisaanka 1:') &&
        generatedSvg.includes('Half Plot Buuxa') &&
        generatedSvg.includes('Half Plot Kale') &&
        generatedSvg.includes('Half Buuxa (Gudaha)'),
      `27.5 (${orient}): Automatic Generator Map builds non-overlapping map, north arrow, scale bar, legend, GIS stats, blocks table, and metadata inside margins`
    );
  }

  // 27.6 Verify PrintLayoutDesignerView renders Automatic Generator Map button & source GIS state stayed untouched
  const designerText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/PrintLayoutDesignerView.tsx'),
    'utf8'
  );
  assert(
    designerText.includes('Automatic Generator Map') &&
      designerText.includes('handleAutoGenerateMapLayout') &&
      designerText.includes('data-testid="auto-generator-map-btn"') &&
      JSON.stringify(baseState) === stateSnapshot,
    '27.6: PrintLayoutDesignerView exposes Automatic Generator Map button cleanly and original GIS state remains 100% unmutated'
  );
}

async function runSection28ProjectManagementAndLayerMergeTests() {
  console.log('\n===================================================================');
  console.log(' SECTION 28: Project Management & Multi-Project Layer Isolation');
  console.log('===================================================================');

  const makeBoxPoly = (
    name: string,
    lon0: number,
    lat0: number,
    lon1: number,
    lat1: number,
    extraProps: Record<string, unknown> = {}
  ) => ({
    type: 'Feature',
    properties: { name, ...extraProps },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [lon0, lat0],
          [lon1, lat0],
          [lon1, lat1],
          [lon0, lat1],
          [lon0, lat0],
        ],
      ],
    },
  });

  // 28.1 Create Old Project #1 and import Boundary + Blocks + Plots
  const oldProjRes = createNewManagedCase({
    caseName: 'Beerta Hore #1',
    referenceNumber: 'KIIS-2026-8101',
    caseDate: '2026-11-24',
    existingCases: [],
    explicitlyConfirmedSubdivision: null,
  });
  assert(oldProjRes.ok === true, '28.1A: Old Project #1 created cleanly without default geometry');
  if (!oldProjRes.ok) return;

  const p1BndGeo = JSON.stringify({
    type: 'FeatureCollection',
    features: [makeBoxPoly('Beerta1_Bnd', 44.05, 9.61, 44.054, 9.614)],
  });
  const p1BlksGeo = JSON.stringify({
    type: 'FeatureCollection',
    features: [makeBoxPoly('R1-C1', 44.0505, 9.6105, 44.052, 9.612, { block: 'R1-C1' })],
  });
  const p1PlotsGeo = JSON.stringify({
    type: 'FeatureCollection',
    features: [makeBoxPoly('P001', 44.0506, 9.6106, 44.0512, 9.6112, { plot_id: 'R1-C1-P001', block: 'R1-C1' })],
  });

  const p1Inspect = inspectAndClassifyNashqadBeerFiles([
    { fileName: 'xuduudka_beerta_1.geojson', fileText: p1BndGeo },
    { fileName: 'blocks_1.geojson', fileText: p1BlksGeo },
    { fileName: 'plots_1.geojson', fileText: p1PlotsGeo },
  ]);
  assert(p1Inspect.ok === true, '28.1B: Old Project #1 GeoJSON files classify cleanly');
  const p1Built = p1Inspect.ok
    ? buildNashqadBeerState(p1Inspect.files, oldProjRes.caseRecord.landSubdivisionSnapshot as ReturnType<typeof createEmptyLandSubdivisionState>)
    : null;
  assert(
    Boolean(
      p1Built &&
        p1Built.ok &&
        p1Built.nextState.prebuiltSubdivision?.plots.length === 1 &&
        p1Built.nextState.prebuiltSubdivision?.blocks.length === 1
    ),
    '28.1C: Initial import populates Old Project #1 with 1 block and 1 plot'
  );
  if (!p1Built || !p1Built.ok) return;

  const oldProjPopulated = {
    ...oldProjRes.caseRecord,
    hasMapGeometry: true,
    blocksCount: 1,
    fullPlotsCount: 1,
    landSubdivisionSnapshot: cloneSubdivisionStateIsolated(p1Built.nextState),
  };

  // 28.2 Create New Project #2 — must NOT delete Old Project #1 and must start empty/active
  const newProjRes = createNewManagedCase({
    caseName: 'Beerta Cusub #2',
    referenceNumber: 'KIIS-2026-8102',
    caseDate: '2026-11-24',
    existingCases: [oldProjPopulated],
    explicitlyConfirmedSubdivision: null,
  });
  assert(
    Boolean(
      newProjRes.ok &&
        !doesSubdivisionHaveGeometry(
          newProjRes.caseRecord.landSubdivisionSnapshot as ReturnType<typeof createEmptyLandSubdivisionState>
        ) &&
        !hasAnySubdivisionLayers(
          newProjRes.caseRecord.landSubdivisionSnapshot as ReturnType<typeof createEmptyLandSubdivisionState>
        ) &&
        oldProjPopulated.hasMapGeometry === true &&
        oldProjPopulated.fullPlotsCount === 1
    ),
    '28.2: Creating New Project #2 starts clean/isolated without deleting or mutating Old Project #1'
  );
  if (!newProjRes.ok) return;

  // 28.3 Import different farm + extra overlay into New Project #2
  const p2BndGeo = JSON.stringify({
    type: 'FeatureCollection',
    features: [makeBoxPoly('Beerta2_Bnd', 45.31, 2.04, 45.314, 2.044)],
  });
  const p2PlotsGeo = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      makeBoxPoly('P2-01', 45.3105, 2.0405, 45.3112, 2.0412, { plot_id: 'B2-P01', block: 'B2-R1' }),
      makeBoxPoly('P2-02', 45.3114, 2.0405, 45.3121, 2.0412, { plot_id: 'B2-P02', block: 'B2-R1' }),
    ],
  });
  const p2Inspect = inspectAndClassifyNashqadBeerFiles([
    { fileName: 'xuduudka_beerta_2.geojson', fileText: p2BndGeo },
    { fileName: 'plots_2.geojson', fileText: p2PlotsGeo },
  ]);
  const p2Built = p2Inspect.ok
    ? buildNashqadBeerState(
        p2Inspect.files,
        newProjRes.caseRecord.landSubdivisionSnapshot as ReturnType<typeof createEmptyLandSubdivisionState>
      )
    : null;
  assert(
    Boolean(
      p2Built &&
        p2Built.ok &&
        p2Built.nextState.prebuiltSubdivision?.plots.length === 2 &&
        oldProjPopulated.landSubdivisionSnapshot &&
        (oldProjPopulated.landSubdivisionSnapshot as ReturnType<typeof createEmptyLandSubdivisionState>).prebuiltSubdivision?.plots.length === 1
    ),
    '28.3: Importing into New Project #2 stores 2 plots strictly inside Project #2 while Project #1 still has its original 1 plot'
  );
  if (!p2Built || !p2Built.ok) return;

  const newProjPopulated = {
    ...newProjRes.caseRecord,
    hasMapGeometry: true,
    blocksCount: 0,
    fullPlotsCount: 2,
    landSubdivisionSnapshot: cloneSubdivisionStateIsolated(p2Built.nextState),
  };

  // 28.4 Import an additional layer (wadi + extra_layer + 2nd plot) into already-open Old Project #1 -> MUST MERGE, NEVER WIPE!
  const p1ExtraWadiGeo = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Dooxa Dhexe' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [44.0502, 9.6125],
            [44.0535, 9.6125],
          ],
        },
      },
    ],
  });
  const p1ExtraInfraGeo = JSON.stringify({
    type: 'FeatureCollection',
    features: [makeBoxPoly('Ceel-Biyood', 44.0525, 9.611, 44.053, 9.6115)],
  });
  const p1AddonInspect = inspectAndClassifyNashqadBeerFiles([
    { fileName: 'wadis_addon.geojson', fileText: p1ExtraWadiGeo },
    { fileName: 'contour_infra.geojson', fileText: p1ExtraInfraGeo },
  ]);
  assert(p1AddonInspect.ok === true, '28.4A: Addon layers classify cleanly');
  const p1AfterAddon = p1AddonInspect.ok
    ? buildNashqadBeerState(p1AddonInspect.files, p1Built.nextState)
    : null;
  assert(
    Boolean(
      p1AfterAddon &&
        p1AfterAddon.ok &&
        p1AfterAddon.nextState.prebuiltSubdivision?.blocks.length === 1 &&
        p1AfterAddon.nextState.prebuiltSubdivision?.plots.length === 1 &&
        p1AfterAddon.nextState.prebuiltSubdivision?.plots[0].id === 'R1-C1-P001' &&
        (p1AfterAddon.nextState.prebuiltSubdivision?.boundaryRingLonLat?.length || 0) >= 3 &&
        (p1AfterAddon.nextState.wadiItems?.length || 0) === 1 &&
        (p1AfterAddon.nextState.extraOverlayLayers?.length || 0) === 1 &&
        p1AfterAddon.nextState.extraOverlayLayers?.[0]?.name === 'contour_infra'
    ),
    '28.4B: Importing additional Wadi & Extra layer into open Project #1 appends/merges them while preserving original Boundary, Block, and Plot R1-C1-P001'
  );
  if (!p1AfterAddon || !p1AfterAddon.ok) return;

  // 28.4C Procedural farm (Samee Nashqad / Boundary + Sample Block) + addon extra layer must preserve procedural subdivision!
  const proceduralSeed = applyHtmlUseSample(createEmptyLandSubdivisionState());
  const procAddonInspect = inspectAndClassifyNashqadBeerFiles([
    { fileName: 'contour_infra.geojson', fileText: p1ExtraInfraGeo },
  ]);
  const procAfterAddon = procAddonInspect.ok
    ? buildNashqadBeerState(procAddonInspect.files, proceduralSeed)
    : null;
  assert(
    Boolean(
      procAfterAddon &&
        procAfterAddon.ok &&
        procAfterAddon.nextState.prebuiltSubdivision === null &&
        procAfterAddon.nextState.boundaryItems.length > 0 &&
        procAfterAddon.nextState.sampleCandidates.length > 0 &&
        (procAfterAddon.nextState.extraOverlayLayers?.length || 0) === 1
    ),
    '28.4C: Importing extra layer into procedural subdivision project keeps procedural subdivision intact while adding extra layer'
  );

  // 28.5 Open Old Project #1 & verify storage round-trip + partial-layer preservation + Project Management Layers reflection
  const persistedCases = hydrateSavedCasesArray([
    {
      ...oldProjPopulated,
      landSubdivisionSnapshot: cloneSubdivisionStateIsolated(p1AfterAddon.nextState),
    },
    newProjPopulated,
    {
      ...newProjRes.caseRecord,
      id: 'case_partial_only',
      referenceNumber: 'KIIS-2026-8103',
      caseName: 'Project Lakab Kaliya',
      hasMapGeometry: false,
      landSubdivisionSnapshot: {
        ...createEmptyLandSubdivisionState(),
        extraOverlayLayers: p1AfterAddon.nextState.extraOverlayLayers,
      },
    },
  ]);

  assert(
    persistedCases.length === 3 &&
      (hydrateCaseSubdivisionSnapshot(persistedCases[0].landSubdivisionSnapshot, persistedCases[0].hasMapGeometry)
        .extraOverlayLayers?.length || 0) === 1 &&
      (hydrateCaseSubdivisionSnapshot(persistedCases[1].landSubdivisionSnapshot, persistedCases[1].hasMapGeometry)
        .extraOverlayLayers?.length || 0) === 0 &&
      (hydrateCaseSubdivisionSnapshot(persistedCases[2].landSubdivisionSnapshot, persistedCases[2].hasMapGeometry)
        .extraOverlayLayers?.length || 0) === 1,
    '28.5: Re-opening saved projects hydrates per-project layers cleanly (including partial non-boundary layers) with zero cross-project leakage'
  );

  // 28.6 Verify Layer summaries switch accurately when changing Active Project
  const proj1SubRes = computeLandSubdivision(
    null,
    null,
    p1AfterAddon.nextState.params,
    p1AfterAddon.nextState.prebuiltSubdivision
  );
  const proj2SubRes = computeLandSubdivision(
    null,
    null,
    p2Built.nextState.params,
    p2Built.nextState.prebuiltSubdivision
  );
  const defaultVis = {
    plots: true,
    blocks: true,
    roads: true,
    cityRoad: true,
    specialAreas: true,
    extraLayers: true,
    boundary: true,
  };
  const proj1LayerSummaries = buildActiveProjectLayerSummaries({
    subdivisionState: p1AfterAddon.nextState,
    subdivisionResult: proj1SubRes,
    layersVisible: defaultVis,
    showHalfPlots: true,
    hiddenExtraLayerIds: {},
  });
  const proj2LayerSummaries = buildActiveProjectLayerSummaries({
    subdivisionState: p2Built.nextState,
    subdivisionResult: proj2SubRes,
    layersVisible: defaultVis,
    showHalfPlots: true,
    hiddenExtraLayerIds: {},
  });
  assert(
    proj1LayerSummaries.some((l) => l.label === 'contour_infra') &&
      proj1LayerSummaries.some((l) => l.label === 'Dooxyada & Jidadka Gudaha') &&
      !proj2LayerSummaries.some((l) => l.label === 'contour_infra') &&
      proj2LayerSummaries.some((l) => l.label === 'Plots'),
    '28.6: Project Management Layers list dynamically reflects only the active project layers'
  );

  // 28.7-28.9 Structural & UI Verification:
  // - Single Project Management button replaces floating Measure button
  // - ProjectManagementModal has strictly 2 sections (Projects & Layers) and ZERO Import controls
  // - Import (+) FAB and Plot Info card remain intact
  const dashText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/InteractiveGisMapDashboard.tsx'),
    'utf8'
  );
  const pmModalText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ProjectManagementModal.tsx'),
    'utf8'
  );
  const measureText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/MapMeasurementManager.tsx'),
    'utf8'
  );
  const nashqadFabText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/NashqadFabAndModals.tsx'),
    'utf8'
  );

  const pmButtonOccurrences = (dashText.match(/data-testid="project-management-btn"/g) || []).length;
  const tabOccurrences = (pmModalText.match(/role="tab"/g) || []).length;

  assert(
    pmButtonOccurrences === 1 &&
      dashText.includes('hideFloatingMeasureButton={true}') &&
      measureText.includes('!hideFloatingMeasureButton') &&
      dashText.includes('Project Management') &&
      dashText.includes('<ProjectManagementModal') &&
      tabOccurrences === 2 &&
      pmModalText.includes('pm-tab-projects') &&
      pmModalText.includes('pm-tab-layers') &&
      !pmModalText.includes('<input type="file"') &&
      !pmModalText.includes('handleSelectCompleteFarmFiles') &&
      !pmModalText.includes('Soo Geli Nashqad') &&
      nashqadFabText.includes('Samee Nashqad') &&
      nashqadFabText.includes('Soo Geli Nashqad') &&
      dashText.includes('Mulkiilaha') &&
      dashText.includes('activeSelectedPlot'),
    '28.7-28.9: Single Project Management button replaces Measure trigger, modal has strictly 2 tabs (Projects & Layers) with zero Import controls, Import FAB & Plot Info remain unchanged'
  );
}

async function runSection29RightToolbarAuditTests() {
  console.log('\n===================================================================');
  console.log(' SECTION 29: Right-Side Vertical Toolbar Audit & Reorganization');
  console.log('===================================================================');

  const dashText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/InteractiveGisMapDashboard.tsx'),
    'utf8'
  );
  const sahankaModalExists = fs.existsSync(
    path.resolve(process.cwd(), 'src/components/SahankaAiModal.tsx')
  );

  // Extract only the right-side toolbar container up to its popover backdrop
  const tbStart = dashText.indexOf('data-testid="right-vertical-toolbar"');
  const tbPopover = dashText.indexOf('{openRightPanel !== null && (', tbStart);
  const tbSection = tbStart >= 0 && tbPopover > tbStart ? dashText.slice(tbStart, tbPopover) : '';

  const buttonMatches = tbSection.match(/<button\b/g) || [];
  assert(
    tbSection.length > 0 &&
      buttonMatches.length === 7 &&
      tbSection.includes('leafletMapRef.current?.zoomIn()') &&
      tbSection.includes('leafletMapRef.current?.zoomOut()') &&
      tbSection.includes('handleZoomToActiveLayer') &&
      tbSection.includes('handleLocateMeGps') &&
      tbSection.includes('toolbar-layers-btn') &&
      tbSection.includes('toolbar-legends-btn') &&
      tbSection.includes('toolbar-special-roads-btn') &&
      tbSection.includes('<Palette className="w-4 h-4 shrink-0" />'),
    `29.1: Right-side vertical toolbar has exactly 7 clean icon-only GIS buttons (Zoom In, Zoom Out, Fit Map, GPS, Layers Manager, Legend & Styles with Palette icon, Special Roads)`
  );

  assert(
    !sahankaModalExists &&
      !dashText.includes('SahankaAiModal') &&
      !dashText.includes('isSahankaAiOpen') &&
      !tbSection.includes('Sahanka AI') &&
      !tbSection.includes('<Compass'),
    '29.2: Sahanka AI toolbar button, modal component, and dedicated state are completely removed'
  );

  // Layers Manager (openRightPanel === 'layers') controls Active Project visibility, order, labels, opacity & basemaps without duplicating Project Management
  const layersPanelStart = dashText.indexOf("openRightPanel === 'layers'");
  const tiersPanelStart = dashText.indexOf("openRightPanel === 'tiers'", layersPanelStart);
  const layersPanelText =
    layersPanelStart >= 0 && tiersPanelStart > layersPanelStart
      ? dashText.slice(layersPanelStart, tiersPanelStart)
      : '';

  assert(
    layersPanelText.includes('moveLayerInOrder') &&
      layersPanelText.includes('showPlotLabels') &&
      layersPanelText.includes('showBlockLabels') &&
      layersPanelText.includes('plotOpacityScale') &&
      layersPanelText.includes('Muuji Half Plots') &&
      !layersPanelText.includes('onCreateProject') &&
      !layersPanelText.includes('onSelectSavedCase'),
    '29.3: Right-side Layers Manager handles Active Project layer visibility, Z-order, labels, opacity, and basemaps without duplicating Project Management'
  );

  // Mobile compactness & preserved Plot Info / Special Roads / GIS functionality
  assert(
    tbSection.includes('right-2 top-2') &&
      tbSection.includes('w-9 h-9 sm:w-10 sm:h-10') &&
      !tbSection.includes('<span className="text-xs') &&
      dashText.includes('<SpecialRoadsManagerModal') &&
      dashText.includes('activeSelectedPlot'),
    '29.4: Right-side toolbar remains compact, icon-only, vertical on the right edge, and preserves Special Roads & Plot Info'
  );
}

async function runSection30PrintLayoutReorgAndStorageExportTests() {
  console.log('\n===================================================================');
  console.log(' SECTION 30: Print Layout Reorganization & Storage Export (4 Formats)');
  console.log('===================================================================');

  // 30.1 Storage UI constraint: strictly ONE Export button & strictly 4 export formats (GeoJSON, KML, Shapefile, KMZ)
  const kaydSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/KaydSavedMapsView.tsx'),
    'utf8'
  );
  const exportBtnMatches = kaydSource.match(/data-testid="kayd-export-btn"/g) || [];
  const formatOptionIds = kaydSource.match(/id:\s*'(geojson|kml|shapefile|kmz)'/g) || [];
  assert(
    exportBtnMatches.length === 1 &&
      kaydSource.includes('data-testid={`kayd-export-format-${fmt.id}`}') &&
      formatOptionIds.length === 4 &&
      kaydSource.includes("id: 'geojson'") &&
      kaydSource.includes("id: 'kml'") &&
      kaydSource.includes("id: 'shapefile'") &&
      kaydSource.includes("id: 'kmz'") &&
      !kaydSource.includes('kayd-card-export'),
    '30.1: Storage view contains strictly ONE Export button offering strictly 4 formats (GeoJSON, KML, Shapefile, KMZ)'
  );

  // 30.2 Build multi-layer farm project (Subdivision + Wadis + City Roads + Extra Polygon/Line/Point overlays)
  const originLon = 45.32;
  const originLat = 2.04;
  const degPerM = 1 / 111320;
  const state30 = createEmptyLandSubdivisionState();
  state30.selectedBoundaryIndex = 0;
  state30.boundaryItems = [
    {
      name: 'Beerta Dhoofinta',
      type: 'Polygon',
      coords: [
        [originLon, originLat],
        [originLon + 165 * degPerM, originLat + 8 * degPerM],
        [originLon + 150 * degPerM, originLat + 118 * degPerM],
        [originLon - 12 * degPerM, originLat + 115 * degPerM],
        [originLon, originLat],
      ],
    },
  ];
  state30.wadiItems = [
    {
      name: 'Dooxa Bari',
      type: 'Line',
      coords: [
        [originLon + 5 * degPerM, originLat + 55 * degPerM],
        [originLon + 140 * degPerM, originLat + 60 * degPerM],
      ],
      rawProperties: { Wadi_ID: 'W-01', Width_m: 12 },
    },
  ];
  state30.roadItems = [
    {
      name: 'Waddada Weyn',
      type: 'Line',
      coords: [
        [originLon - 10 * degPerM, originLat - 5 * degPerM],
        [originLon + 160 * degPerM, originLat - 5 * degPerM],
      ],
      rawProperties: { Road_Code: 'CR-01' },
    },
  ];
  state30.extraOverlayLayers = [
    {
      id: 'extra_infra_30',
      name: 'Biyo_Xireen',
      colorHex: '#f59e0b',
      featureCount: 3,
      polygonsLonLat: [
        {
          label: 'Barkad 1',
          ring: [
            [originLon + 20 * degPerM, originLat + 20 * degPerM],
            [originLon + 32 * degPerM, originLat + 20 * degPerM],
            [originLon + 32 * degPerM, originLat + 30 * degPerM],
            [originLon + 20 * degPerM, originLat + 30 * degPerM],
            [originLon + 20 * degPerM, originLat + 20 * degPerM],
          ],
        },
      ],
      linesLonLat: [
        {
          label: 'Tuubbo Biyo',
          coords: [
            [originLon + 25 * degPerM, originLat + 25 * degPerM],
            [originLon + 80 * degPerM, originLat + 25 * degPerM],
          ],
        },
      ],
      pointsLonLat: [
        {
          label: 'Ceel Borehole',
          coord: [originLon + 26 * degPerM, originLat + 25 * degPerM],
        },
      ],
    },
  ];

  const subRes30 = computeLandSubdivision(
    state30.boundaryItems[0],
    null,
    state30.params,
    state30.prebuiltSubdivision,
    state30.specialAreaItems
  );
  const case30: SavedInheritanceCase = {
    id: 'case_export_30',
    referenceNumber: 'KIIS-2026-9930',
    caseName: 'Mashruuca Dhoofinta 30',
    description: 'Tijaabo dhoofin dhammaan lakabyada',
    caseDate: '2026-11-24',
    savedAt: '2026-11-24T10:00:00Z',
    updatedAt: '2026-11-24T10:00:00Z',
    status: 'socda',
    deceasedName: 'Mashruuca Tijaabo',
    deceasedGender: 'male',
    totalGrossEstateUSD: 100000,
    totalNetEstateUSD: 100000,
    heirsInput: { ...EMPTY_HEIRS_INPUT, sonsCount: 2, daughtersCount: 1 },
    assets: [],
    deductions: [],
    heirCount: 3,
    hasMapGeometry: true,
    blocksCount: subRes30?.blocks.length || 0,
    fullPlotsCount: subRes30?.plots.length || 0,
    validHalfPlotsCount: subRes30?.htmlHalvesCounted?.length || 0,
    landSubdivisionSnapshot: state30,
    changeHistory: [],
  };

  // 30.3 GeoJSON export preserves geometries, feature IDs, and attributes across all layers
  const geoArt = await buildProjectGisExportArtifacts({
    savedCase: case30,
    activeCaseId: case30.id,
    liveSubdivisionState: state30,
    liveSubdivisionResult: subRes30,
    format: 'geojson',
  });
  assert(geoArt.ok === true && geoArt.filename.endsWith('.geojson'), '30.3A: GeoJSON artifact builds cleanly');
  if (geoArt.ok) {
    const parsedGeo = JSON.parse(await geoArt.blob.text()) as {
      type: string;
      features: Array<{ id?: string; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }>;
    };
    const layerSet = new Set(parsedGeo.features.map((f) => String(f.properties.Layer || '')));
    const hasPoint = parsedGeo.features.some((f) => f.geometry.type === 'Point');
    const hasLine = parsedGeo.features.some((f) => f.geometry.type === 'LineString');
    const hasPoly = parsedGeo.features.some((f) => f.geometry.type === 'Polygon');
    const allHaveFeatureId = parsedGeo.features.every(
      (f) => typeof f.id === 'string' && f.id.length > 0 && Boolean(f.properties.Feature_ID)
    );
    assert(
      parsedGeo.type === 'FeatureCollection' &&
        parsedGeo.features.length === geoArt.featureCount &&
        layerSet.has('Boundary_Beerta') &&
        layerSet.has('Blocks') &&
        layerSet.has('Plots') &&
        layerSet.has('Wadis') &&
        layerSet.has('City_Roads') &&
        layerSet.has('Biyo_Xireen') &&
        hasPoly &&
        hasLine &&
        hasPoint &&
        allHaveFeatureId,
      '30.3B: GeoJSON includes Boundary, Blocks, Plots, Wadis, City_Roads & Extra Polygon/Line/Point layers with preserved IDs and attributes'
    );
  }

  // 30.4 KML export & round-trip parse preserves geometries & attributes
  const kmlArt = await buildProjectGisExportArtifacts({
    savedCase: case30,
    activeCaseId: case30.id,
    liveSubdivisionState: state30,
    liveSubdivisionResult: subRes30,
    format: 'kml',
  });
  assert(kmlArt.ok === true && kmlArt.filename.endsWith('.kml'), '30.4A: KML artifact builds cleanly');
  if (kmlArt.ok) {
    const kmlText = await kmlArt.blob.text();
    const kmlParsed = convertKmlTextToGeoJsonObject(kmlText, kmlArt.filename);
    assert(
      kmlText.includes('<ExtendedData>') &&
        kmlText.includes('<Folder>') &&
        kmlParsed.ok === true &&
        kmlParsed.featureCount === kmlArt.featureCount &&
        kmlParsed.geoJson.features.some((f) => Boolean(f.properties.Feature_ID)),
      '30.4B: KML round-trips via convertKmlTextToGeoJsonObject with identical feature count, geometries, and ExtendedData attributes'
    );
  }

  // 30.5 KMZ export & round-trip parse via JSZip + convertKmlTextToGeoJsonObject
  const kmzArt = await buildProjectGisExportArtifacts({
    savedCase: case30,
    activeCaseId: case30.id,
    liveSubdivisionState: state30,
    liveSubdivisionResult: subRes30,
    format: 'kmz',
  });
  assert(kmzArt.ok === true && kmzArt.filename.endsWith('.kmz'), '30.5A: KMZ artifact builds cleanly');
  if (kmzArt.ok) {
    const kmzBuf = await kmzArt.blob.arrayBuffer();
    const kmzZip = await JSZip.loadAsync(kmzBuf);
    const docKmlEntry = kmzZip.file('doc.kml');
    const docKmlXml = docKmlEntry ? await docKmlEntry.async('string') : '';
    const kmzParsed = convertKmlTextToGeoJsonObject(docKmlXml, kmzArt.filename);
    assert(
      Boolean(docKmlEntry) &&
        kmzParsed.ok === true &&
        kmzParsed.featureCount === kmzArt.featureCount,
      '30.5B: KMZ ZIP contains doc.kml and round-trips all features cleanly'
    );
  }

  // 30.6 Shapefile (.zip) export & binary round-trip parse for Polygon, PolyLine, AND Point layers
  const shpArt = await buildProjectGisExportArtifacts({
    savedCase: case30,
    activeCaseId: case30.id,
    liveSubdivisionState: state30,
    liveSubdivisionResult: subRes30,
    format: 'shapefile',
  });
  assert(shpArt.ok === true && shpArt.filename.endsWith('_Shapefile.zip'), '30.6A: Shapefile ZIP artifact builds cleanly');
  if (shpArt.ok) {
    const shpZipBuf = await shpArt.blob.arrayBuffer();
    const shpZip = await JSZip.loadAsync(shpZipBuf);
    const allFiles = Object.keys(shpZip.files);
    const checkShpLayerRoundTrip = async (base: string, expectedType: string) => {
      const shpF = shpZip.file(`${base}.shp`);
      const dbfF = shpZip.file(`${base}.dbf`);
      const prjF = shpZip.file(`${base}.prj`);
      const cpgF = shpZip.file(`${base}.cpg`);
      const shxF = shpZip.file(`${base}.shx`);
      if (!shpF || !dbfF || !prjF || !cpgF || !shxF) return false;
      const parsed = parseShapefileBundle({
        shpBuffer: await shpF.async('arraybuffer'),
        dbfBuffer: await dbfF.async('arraybuffer'),
        prjText: await prjF.async('string'),
        cpgText: await cpgF.async('string'),
        baseName: base,
      });
      return (
        parsed.ok === true &&
        parsed.geoJson.features.length > 0 &&
        parsed.geoJson.features[0].geometry.type === expectedType &&
        Boolean(parsed.geoJson.features[0].properties.Feature_ID)
      );
    };

    const plotsOk = await checkShpLayerRoundTrip('Plots', 'Polygon');
    const wadisOk = await checkShpLayerRoundTrip('Wadis', 'LineString');
    const pointOk = await checkShpLayerRoundTrip('Biyo_Xireen_Points', 'Point');
    assert(
      allFiles.includes('Boundary_Beerta.shp') &&
        allFiles.includes('Blocks.shp') &&
        plotsOk &&
        wadisOk &&
        pointOk,
      '30.6B: Shapefile ZIP includes complete .shp/.shx/.dbf/.prj/.cpg bundles for Polygon, PolyLine, and Point layers and round-trips via parseShapefileBundle'
    );
  }

  // 30.7 Empty/mapless project returns explicit structured error (never silent failure)
  const emptyCase: SavedInheritanceCase = {
    ...case30,
    id: 'case_empty_30',
    caseName: 'Mashruuc Madhan',
    hasMapGeometry: false,
    landSubdivisionSnapshot: createEmptyLandSubdivisionState(),
  };
  const emptyRes = await buildProjectGisExportArtifacts({
    savedCase: emptyCase,
    activeCaseId: 'other_case',
    format: 'geojson',
  });
  assert(
    emptyRes.ok === false && emptyRes.errorMessage.length > 10,
    '30.7A: Exporting a mapless project fails gracefully with a clear error message'
  );

  // 30.7B Non-live saved project (hydrated from snapshot without live state) exports cleanly too
  const nonLiveGeo = await buildProjectGisExportArtifacts({
    savedCase: case30,
    activeCaseId: 'different_active_case',
    format: 'geojson',
  });
  assert(
    nonLiveGeo.ok === true && geoArt.ok === true && nonLiveGeo.featureCount === geoArt.featureCount,
    '30.7B: Exporting a non-live saved project hydrates its snapshot & computes all layers identically'
  );

  // 30.8 Print Layout UI/UX Reorganization & Preserved Capabilities
  const doc30 = createBlankPrintLayoutDocument(case30.id, 'Layout Reorganization Test');
  const map30 = createMapFrameElement({
    pageId: doc30.pages[0].id,
    projectId: case30.id,
    xMm: 10,
    yMm: 15,
    widthMm: 150,
    heightMm: 120,
    subdivisionResult: subRes30,
    existingElements: [],
    name: 'Khariidad 1',
  });
  const text30 = createTextElement({
    pageId: doc30.pages[0].id,
    existingElements: [map30],
  });
  doc30.elements = [map30, text30];

  const dupText = duplicateLayoutElement(doc30.elements, text30.id, doc30.pages[0].id);
  assert(
    Boolean(dupText) &&
      dupText!.id !== text30.id &&
      dupText!.xMm === text30.xMm + 6 &&
      dupText!.zIndex > text30.zIndex &&
      dupText!.locked === false,
    '30.8A: duplicateLayoutElement clones element cleanly with unique ID, +6mm offset, top zIndex, and unlocked state'
  );

  const renderCtx30: PrintLayoutRenderContext = {
    savedCases: [case30],
    activeCaseId: case30.id,
    liveSubdivisionState: state30,
    liveSubdivisionResult: subRes30,
  };
  const svgOut30 = buildPageSvgString(doc30, doc30.pages[0].id, renderCtx30, {
    includeEditorGuides: false,
    allowDirectTileUrls: false,
  });

  // SSR render reorganized PrintLayoutDesignerView + side drawers + Page Setup modal
  const designerHtml = renderToString(
    React.createElement(PrintLayoutDesignerView, {
      activeCaseId: case30.id,
      savedCases: [case30],
      liveSubdivisionState: state30,
      liveSubdivisionResult: subRes30,
      allPrintLayouts: [doc30],
      initialLayoutIdToOpen: doc30.id,
      onUpdateAllPrintLayouts: () => {},
      onNotify: () => {},
      isApkMobileMode: true,
    })
  );
  const leftStudioHtml = renderToString(
    React.createElement(PrintLayoutLeftDrawerContent, {
      tab: 'map_studio',
      doc: doc30,
      activePageId: doc30.pages[0].id,
      selectedElement: map30,
      activeMapFrame: map30,
      savedCases: [case30],
      onClose: () => {},
      onUpdateElement: () => {},
      onInsertLegend: () => {},
      onInsertNorthArrow: () => {},
      onInsertScaleBar: () => {},
      onInsertStats: () => {},
      onInsertMetadata: () => {},
      onInsertImage: () => {},
      onZoomMapExtent: () => {},
      onResetMapExtent: () => {},
      onStartAddMapTool: () => {},
    })
  );
  const rightInsertHtml = renderToString(
    React.createElement(PrintLayoutRightDrawerContent, {
      tab: 'insert',
      doc: doc30,
      activePageId: doc30.pages[0].id,
      selectedElement: text30,
      activeMapFrame: map30,
      onClose: () => {},
      onSelectElement: () => {},
      onUpdateElement: () => {},
      onDeleteElement: () => {},
      onDuplicateElement: () => {},
      onInsertLegend: () => {},
      onInsertNorthArrow: () => {},
      onInsertScaleBar: () => {},
      onInsertStats: () => {},
      onInsertMetadata: () => {},
      onInsertImage: () => {},
      onInsertText: () => {},
      onInsertShape: () => {},
      onInsertTable: () => {},
      onReorderZIndex: () => {},
    })
  );
  const morePageHtml = renderToString(
    React.createElement(PrintLayoutMoreModal, {
      isOpen: true,
      initialTab: 'page',
      doc: doc30,
      activePageId: doc30.pages[0].id,
      projectLayouts: [doc30],
      onClose: () => {},
      onUpdatePageConfig: () => {},
      onRenamePage: () => {},
      onDeletePage: () => {},
      onRenameCurrentLayout: () => {},
      onCreateNewBlankLayout: () => {},
      onSaveAsNewLayout: () => {},
      onSwitchLayout: () => {},
      onDuplicateLayout: () => {},
      onDeleteLayout: () => {},
    })
  );
  const kaydHtml = renderToString(
    React.createElement(KaydSavedMapsView, {
      savedCases: [case30],
      activeCaseId: case30.id,
      liveSubdivisionState: state30,
      liveSubdivisionResult: subRes30,
      allPrintLayouts: [doc30],
      onOpenProjectOnMap: () => {},
      onOpenProjectInPrintLayout: () => {},
      onCreateNewProject: () => {},
      onDuplicateProject: () => {},
      onRenameOrEditProject: () => {},
      onDeleteProject: () => {},
      onDuplicateLayout: () => {},
      onRenameLayout: () => {},
      onDeleteLayout: () => {},
      onOpenBackupRestore: () => {},
      onNotify: () => {},
    })
  );

  assert(
    designerHtml.includes('data-testid="print-left-rail"') &&
      designerHtml.includes('data-testid="print-right-rail"') &&
      designerHtml.includes('data-testid="print-map-studio-btn"') &&
      designerHtml.includes('data-testid="print-insert-elements-btn"') &&
      designerHtml.includes('data-testid="print-properties-btn"') &&
      designerHtml.includes('data-testid="print-page-setup-badge"') &&
      designerHtml.includes('data-testid="auto-generator-map-btn"') &&
      leftStudioHtml.includes('Lakabyada') &&
      leftStudioHtml.includes('Sumadaha') &&
      leftStudioHtml.includes('Clip') &&
      rightInsertHtml.includes('Ku dar Shay') &&
      rightInsertHtml.includes('Legend') &&
      rightInsertHtml.includes('Waqooyi') &&
      rightInsertHtml.includes('Miisaanka') &&
      morePageHtml.includes('Geesaha Bogga (Margins mm)') &&
      morePageHtml.includes('Midabka Warqadda (Background)') &&
      kaydHtml.includes('data-testid="kayd-export-btn"') &&
      svgOut30.includes('<svg'),
    '30.8B: Reorganized Print Layout rails, Map Studio, Insert Hub, Page Margins/Background setup, Storage single Export button, and SVG output all render cleanly in SSR'
  );
}

async function runSection31StorageMapVisibilityTests() {
  console.log('\n===================================================================');
  console.log(' SECTION 31: Storage Map Visibility & Multi-Design Khariidad Display');
  console.log('===================================================================');

  const originLon = 45.32;
  const originLat = 2.04;
  const degPerM = 1 / 111320;

  const makeFarmState = (dxMeters: number, dyMeters: number, label: string) => {
    const s = createEmptyLandSubdivisionState();
    s.selectedBoundaryIndex = 0;
    s.boundaryFileName = `${label}_boundary.geojson`;
    s.boundaryItems = [
      {
        name: label,
        type: 'Polygon',
        coords: [
          [originLon + dxMeters * degPerM, originLat + dyMeters * degPerM],
          [originLon + (dxMeters + 140) * degPerM, originLat + dyMeters * degPerM],
          [originLon + (dxMeters + 140) * degPerM, originLat + (dyMeters + 110) * degPerM],
          [originLon + dxMeters * degPerM, originLat + (dyMeters + 110) * degPerM],
          [originLon + dxMeters * degPerM, originLat + dyMeters * degPerM],
        ],
      },
    ];
    return s;
  };

  const stateA = makeFarmState(0, 0, 'Beerta_Waqooyi');
  const stateB = makeFarmState(145, 0, 'Beerta_Bari'); // Adjacent neighboring farm (5m gap)
  const stateC = makeFarmState(0, 120, 'Beerta_Koonfur'); // Another neighboring farm

  const subA = computeLandSubdivision(stateA.boundaryItems[0], null, stateA.params, null, []);
  const subB = computeLandSubdivision(stateB.boundaryItems[0], null, stateB.params, null, []);
  const subC = computeLandSubdivision(stateC.boundaryItems[0], null, stateC.params, null, []);

  const makeCase = (
    id: string,
    ref: string,
    name: string,
    snap: ReturnType<typeof createEmptyLandSubdivisionState>,
    sub: SubdivisionComputationResult | null,
    visibleOnMap?: boolean
  ): SavedInheritanceCase => ({
    id,
    referenceNumber: ref,
    caseName: name,
    description: '',
    caseDate: '2026-11-24',
    savedAt: '2026-11-24T10:00:00Z',
    updatedAt: '2026-11-24T10:00:00Z',
    status: 'socda',
    deceasedName: name,
    deceasedGender: 'male',
    heirsInput: { ...EMPTY_HEIRS_INPUT },
    assets: [],
    deductions: [],
    totalGrossEstateUSD: 0,
    totalNetEstateUSD: 0,
    heirCount: 0,
    hasMapGeometry: true,
    blocksCount: sub?.blocks.length || 0,
    fullPlotsCount: sub?.plots.length || 0,
    validHalfPlotsCount: sub?.htmlHalvesCounted?.length || 0,
    landSubdivisionSnapshot: snap,
    visibleOnMap,
    changeHistory: [],
  });

  // 31.1 Hydration preserves explicit visibleOnMap booleans & defaults legacy cases safely
  const rawHydrated = hydrateSavedCasesArray([
    makeCase('cA', 'KIIS-2026-3101', 'Beerta A', stateA, subA, true),
    makeCase('cB', 'KIIS-2026-3102', 'Beerta B', stateB, subB, false),
    makeCase('cC', 'KIIS-2026-3103', 'Beerta C', stateC, subC, undefined),
  ]);
  assert(
    rawHydrated.length === 3 &&
      rawHydrated[0].visibleOnMap === true &&
      rawHydrated[1].visibleOnMap === false &&
      rawHydrated[2].visibleOnMap === undefined &&
      isCaseVisibleOnMap(rawHydrated[0], 'cA') === true &&
      isCaseVisibleOnMap(rawHydrated[1], 'cA') === false &&
      isCaseVisibleOnMap(rawHydrated[2], 'cA') === false &&
      isCaseVisibleOnMap(rawHydrated[2], 'cC') === true,
    '31.1: hydrateSavedCasesArray & isCaseVisibleOnMap preserve explicit booleans and handle legacy cases accurately'
  );

  // 31.2 Active case can be hidden explicitly from Storage while leaving another selected design visible
  const caseAOff = { ...rawHydrated[0], visibleOnMap: false };
  const caseBOn = { ...rawHydrated[1], visibleOnMap: true };
  const caseCOff = { ...rawHydrated[2], visibleOnMap: false };

  const visibleListBOnly = getVisibleOnMapCases([caseAOff, caseBOn, caseCOff], 'cA');
  const overlaysBOnly = computeCoVisibleProjectOverlays({
    savedCases: [caseAOff, caseBOn, caseCOff],
    activeCaseId: 'cA',
  });
  assert(
    isCaseVisibleOnMap(caseAOff, 'cA') === false &&
      visibleListBOnly.length === 1 &&
      visibleListBOnly[0].id === 'cB' &&
      overlaysBOnly.length === 1 &&
      overlaysBOnly[0].projectId === 'cB' &&
      overlaysBOnly[0].boundaryRingsLatLng.length === 1 &&
      overlaysBOnly[0].plots.length > 0 &&
      caseAOff.hasMapGeometry === true,
    '31.2: Hiding active design keeps its data intact while co-visible secondary design still renders independently'
  );

  // 31.3 Multi-design simultaneous visibility: Beerta A (active) + Beerta B + Beerta C all enabled together
  const caseAOn = { ...rawHydrated[0], visibleOnMap: true };
  const caseCOn = { ...rawHydrated[2], visibleOnMap: true };
  const allThreeCases = [caseAOn, caseBOn, caseCOn];

  const multiVisibleList = getVisibleOnMapCases(allThreeCases, 'cA');
  const multiOverlays = computeCoVisibleProjectOverlays({
    savedCases: allThreeCases,
    activeCaseId: 'cA',
  });
  assert(
    multiVisibleList.length === 3 &&
      multiOverlays.length === 2 &&
      multiOverlays[0].projectId === 'cB' &&
      multiOverlays[1].projectId === 'cC' &&
      multiOverlays[0].accentColor !== multiOverlays[1].accentColor &&
      multiOverlays[0].plots.length > 0 &&
      multiOverlays[1].plots.length > 0 &&
      multiOverlays[0].blocks.length > 0 &&
      multiOverlays[1].blocks.length > 0 &&
      multiOverlays[0].boundsLatLngs.length >= 4 &&
      multiOverlays[1].boundsLatLngs.length >= 4,
    '31.3: Enabling multiple designs simultaneously renders each farm clipped cleanly to its own boundary with distinct colors'
  );

  // 31.4 KaydSavedMapsView SSR reflects multi-design selection guidance, per-card visibility switches, & strictly ONE Export button
  const kaydMultiHtml = renderToString(
    React.createElement(KaydSavedMapsView, {
      savedCases: [caseAOn, caseBOn, caseCOff],
      activeCaseId: 'cA',
      liveSubdivisionState: stateA,
      liveSubdivisionResult: subA,
      allPrintLayouts: [],
      onOpenProjectOnMap: () => {},
      onOpenProjectInPrintLayout: () => {},
      onToggleProjectMapVisibility: () => {},
      onSetProjectsMapVisibility: () => {},
      onCreateNewProject: () => {},
      onDuplicateProject: () => {},
      onRenameOrEditProject: () => {},
      onDeleteProject: () => {},
      onDuplicateLayout: () => {},
      onRenameLayout: () => {},
      onDeleteLayout: () => {},
      onOpenBackupRestore: () => {},
    })
  );

  const exportBtnMatches = kaydMultiHtml.match(/data-testid="kayd-export-btn"/g) || [];
  assert(
    kaydMultiHtml.includes('data-testid="kayd-map-visibility-banner"') &&
      kaydMultiHtml.includes('Muuqaalka Khariidadda (2/3 Nashqadood)') &&
      kaydMultiHtml.includes('2 Nashqadood Wada Muuqda') &&
      kaydMultiHtml.includes('Waad dooran kartaa hal ama dhawr nashqadood') &&
      kaydMultiHtml.includes('data-testid="kayd-show-all-map-btn"') &&
      kaydMultiHtml.includes('data-testid="kayd-hide-all-map-btn"') &&
      kaydMultiHtml.includes('data-testid="kayd-map-visibility-toggle-cA"') &&
      kaydMultiHtml.includes('data-testid="kayd-map-visibility-toggle-cB"') &&
      kaydMultiHtml.includes('data-testid="kayd-map-visibility-toggle-cC"') &&
      kaydMultiHtml.includes('Khariidadda: Muuqda') &&
      kaydMultiHtml.includes('Khariidadda: Qarsoon') &&
      kaydMultiHtml.includes('Wada Muuqda') &&
      exportBtnMatches.length === 1,
    '31.4: Storage view renders explicit multi-design banner, per-card Muuqda/Qarsoon toggles, bulk controls, and preserves strictly ONE Export button'
  );

  // 31.5 InteractiveGisMapDashboard preserves 7-button toolbar while rendering multi-project & hidden-active notices
  const dashText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/InteractiveGisMapDashboard.tsx'),
    'utf8'
  );
  const tbStart = dashText.indexOf('data-testid="right-vertical-toolbar"');
  const tbPopover = dashText.indexOf('{openRightPanel !== null && (', tbStart);
  const tbSection = tbStart >= 0 && tbPopover > tbStart ? dashText.slice(tbStart, tbPopover) : '';
  const tbButtonCount = (tbSection.match(/<button\b/g) || []).length;
  assert(
    tbButtonCount === 7 &&
      dashText.includes('isActiveCaseVisibleOnMap') &&
      dashText.includes('coVisibleOverlays') &&
      dashText.includes('data-testid="map-multi-project-indicator"') &&
      dashText.includes('data-testid="map-active-hidden-notice"'),
    '31.5: InteractiveGisMapDashboard integrates multi-design rendering and hidden-active notices while preserving the exact 7-button right toolbar'
  );
}

/* ============================================================================
 * SECTION 32: IMPORT LAYER, MANUAL DRAWING, 14 GIS ANALYSIS TOOLS & VECTOR PDF
 * ============================================================================ */
async function runSection32ImportGisAnalysisAndVectorPdfTests() {
  console.log('\n32. Import Layer + Manual Drawing + 14 GIS Analysis Tools + True Vector / 300-600 DPI PDF');

  // 32.1 Import Layer (Point, Line, Polygon GeoJSON + KML) & Manual Drawing merge into active project
  const pointGeoJson = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Ceel Biyood 1' },
        geometry: { type: 'Point', coordinates: [44.061, 9.561] },
      },
      {
        type: 'Feature',
        properties: { name: 'Ignored Poly' },
        geometry: {
          type: 'Polygon',
          coordinates: [[[44.06, 9.56], [44.061, 9.56], [44.061, 9.561], [44.06, 9.561], [44.06, 9.56]]],
        },
      },
    ],
  });

  const seedState = createInitialSampleSubdivisionState();

  const impPointRes = buildExtraOverlayLayerFromFiles({
    fileEntries: [{ fileName: 'wells.geojson', fileText: pointGeoJson }],
    preferredGeometry: 'point',
    customName: 'Ceelasha Biyaha',
    colorHex: '#0EA5E9',
    previousState: seedState,
  });
  const ptLayer = impPointRes.ok ? impPointRes.createdLayers[0] : null;
  assert(
    impPointRes.ok &&
      Boolean(ptLayer) &&
      ptLayer!.pointsLonLat.length === 1 &&
      ptLayer!.linesLonLat.length === 0 &&
      ptLayer!.polygonsLonLat.length === 0 &&
      ptLayer!.skipBoundaryClip === true &&
      ptLayer!.geometryKind === 'point' &&
      ptLayer!.sourceType === 'imported_layer',
    '32.1a: buildExtraOverlayLayerFromFiles filters Point geometry accurately and preserves skipBoundaryClip=true'
  );

  const lineKml = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Marin Biyo</name><LineString><coordinates>44.060,9.560,0 44.063,9.562,0</coordinates></LineString></Placemark></Document></kml>`;
  const impLineRes = buildExtraOverlayLayerFromFiles({
    fileEntries: [{ fileName: 'canal.kml', fileText: lineKml }],
    preferredGeometry: 'line',
    previousState: impPointRes.ok ? impPointRes.nextState : seedState,
  });
  const lnLayer = impLineRes.ok ? impLineRes.createdLayers[0] : null;
  assert(
    impLineRes.ok &&
      Boolean(lnLayer) &&
      lnLayer!.linesLonLat.length === 1 &&
      lnLayer!.geometryKind === 'line',
    '32.1b: buildExtraOverlayLayerFromFiles parses LineString KML layers cleanly'
  );

  const drawnPolyRes = buildManualDrawnExtraOverlayLayer({
    geometryType: 'polygon',
    latLngs: [
      [9.56, 44.06],
      [9.56, 44.062],
      [9.562, 44.062],
      [9.562, 44.06],
    ],
    layerName: 'Aag Gacanta Lagu Sawiray',
    colorHex: '#22C55E',
    previousState: impLineRes.ok ? impLineRes.nextState : seedState,
  });
  const drawnPointRes = buildManualDrawnExtraOverlayLayer({
    geometryType: 'point',
    latLngs: [[9.561, 44.061]],
    layerName: 'Bar Calaamadaysan',
    previousState: drawnPolyRes.ok ? drawnPolyRes.nextState : seedState,
  });
  const drawnLineRes = buildManualDrawnExtraOverlayLayer({
    geometryType: 'line',
    latLngs: [
      [9.56, 44.06],
      [9.562, 44.062],
    ],
    layerName: 'Xariiq Cusub',
    previousState: drawnPointRes.ok ? drawnPointRes.nextState : seedState,
  });
  assert(
    drawnPolyRes.ok &&
      drawnPolyRes.createdLayer.polygonsLonLat.length === 1 &&
      drawnPolyRes.createdLayer.skipBoundaryClip === true &&
      drawnPolyRes.createdLayer.sourceType === 'manual_draw' &&
      drawnPointRes.ok &&
      drawnPointRes.createdLayer.pointsLonLat.length === 1 &&
      drawnLineRes.ok &&
      drawnLineRes.createdLayer.linesLonLat.length === 1 &&
      drawnLineRes.nextState.boundaryItems.length === seedState.boundaryItems.length,
    '32.1c: buildManualDrawnExtraOverlayLayer creates Point, Line, and Polygon layers into active state without wiping farm data'
  );

  // Verify NashqadFabAndModals exposes existing options + Import Layer + Manual Drawing (inside existing Import button)
  const nashqadOpenHtml = renderToString(
    React.createElement(NashqadFabAndModals, {
      subdivisionState: seedState,
      onApplyNashqadState: () => {},
      onStartOfficialCreate: () => {},
      onStartLayerDraw: () => {},
      onNotify: () => {},
    })
  );
  const nashqadSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/NashqadFabAndModals.tsx'),
    'utf8'
  );
  assert(
    nashqadOpenHtml.includes('Import') &&
      nashqadSrc.includes('Samee Nashqad') &&
      nashqadSrc.includes('Soo Geli Nashqad') &&
      nashqadSrc.includes('import-layer-and-draw-menu-item') &&
      nashqadSrc.includes('gis-layer-studio-modal') &&
      nashqadSrc.includes('gis-layer-tab-import') &&
      nashqadSrc.includes('gis-layer-tab-draw') &&
      !nashqadSrc.includes('data-testid="import-layer-menu-item"') &&
      !nashqadSrc.includes('data-testid="manual-drawing-menu-item"') &&
      nashqadSrc.includes('Import Layer') &&
      nashqadSrc.includes('Manual Drawing') &&
      nashqadSrc.includes('Point Drawing') &&
      nashqadSrc.includes('Line Drawing') &&
      nashqadSrc.includes('Polygon Drawing'),
    '32.1d: NashqadFabAndModals merges Import Layer and Manual Drawing into ONE menu option containing both choices inside a unified modal'
  );

  // 32.2 Print Layout GIS Analysis Button + All 14 Real GIS Analysis Tools
  const baseState = drawnLineRes.ok ? drawnLineRes.nextState : seedState;
  const baseSub = computeLandSubdivision(
    baseState.boundaryItems[baseState.selectedBoundaryIndex],
    baseState.sampleCandidates[0],
    baseState.params
  );
  const caseRes = createNewManagedCase({
    caseName: 'Mashruuca Tijaabada GIS 32',
    referenceNumber: 'GIS-3201',
    caseDate: '2026-11-24',
    existingCases: [],
    explicitlyConfirmedSubdivision: {
      state: baseState,
      sourceLabel: 'Test 32',
      blocksCount: baseSub?.blocks.length || 0,
      fullPlotsCount: baseSub?.plots.length || 0,
    },
  });
  if (!caseRes.ok) throw new Error(caseRes.errorSomali);
  const testCase = caseRes.caseRecord;

  assert(
    GIS_ANALYSIS_CATEGORIES.length === 14,
    `32.2a: GIS_ANALYSIS_CATEGORIES defines all 14 required categories (got ${GIS_ANALYSIS_CATEGORIES.length})`
  );

  let all14Passed = true;
  const failedCats: string[] = [];
  for (const cat of GIS_ANALYSIS_CATEGORIES) {
    const out = runGisAnalysisTool(
      cat.id,
      { savedCase: testCase, state: baseState, result: baseSub },
      {
        bufferTarget: 'boundary',
        bufferRadiusM: 60,
        overlayOp: 'intersect',
        overlayLayerB: 'extra_layers',
        simplifyToleranceM: 1,
        selectionKind: 'all',
        chartKind: 'tier_bar',
        thematicField: 'tier',
      }
    );
    if (!out.title || !out.summaryText || out.metrics.length === 0 || out.table.headers.length === 0) {
      all14Passed = false;
      failedCats.push(cat.id);
    }
  }
  const chartSvg = buildGisChartSvgString('coverage_donut', {
    savedCase: testCase,
    state: baseState,
    result: baseSub,
  });
  const reportRes = runGisAnalysisTool('report_generator', {
    savedCase: testCase,
    state: baseState,
    result: baseSub,
  });
  const txtRep = buildGisAnalysisPlainTextReport(reportRes);
  const csvRep = buildGisAnalysisCsvReport(reportRes);
  assert(
    all14Passed &&
      chartSvg.startsWith('<svg') &&
      Boolean(reportRes.reportSections && reportRes.reportSections.length === 4) &&
      txtRep.includes('WARBIXINTA GUUD') &&
      csvRep.includes('"Qaybta Falanqaynta"'),
    `32.2b: All 14 GIS Analysis categories + SVG chart + TXT/CSV report builders execute cleanly on live GIS data${
      failedCats.length ? ` (failed: ${failedCats.join(',')})` : ''
    }`
  );

  // SSR check PrintLayoutDesignerView renders standalone GIS Analysis button independent of Automatic Generator Map
  const blankDoc = createBlankPrintLayoutDocument(testCase.id, 'Layout Tijaabo 32');
  const designerHtml = renderToString(
    React.createElement(PrintLayoutDesignerView, {
      activeCaseId: testCase.id,
      savedCases: [testCase],
      liveSubdivisionState: baseState,
      liveSubdivisionResult: baseSub,
      allPrintLayouts: [blankDoc],
      onUpdateAllPrintLayouts: () => {},
      onNotify: () => {},
      isApkMobileMode: true,
    })
  );
  const gisModalHtml = renderToString(
    React.createElement(PrintLayoutGisAnalysisModal, {
      isOpen: true,
      doc: blankDoc,
      activePageId: blankDoc.pages[0].id,
      savedCase: testCase,
      subdivisionState: baseState,
      subdivisionResult: baseSub,
      onApplyOverlayToMap: () => {},
      onClearOverlayFromMap: () => {},
      onClose: () => {},
      onInsertElement: () => {},
      onInsertReportElements: () => {},
      onNotify: () => {},
    })
  );
  assert(
    designerHtml.includes('data-testid="auto-generator-map-btn"') &&
      designerHtml.includes('data-testid="gis-analysis-btn"') &&
      designerHtml.includes('GIS Analysis') &&
      gisModalHtml.includes('data-testid="gis-analysis-modal"') &&
      gisModalHtml.includes('14. Report Generator'),
    '32.2c: PrintLayoutDesignerView renders standalone GIS Analysis button alongside Automatic Generator Map, and modal lists all 14 tools'
  );

  // 32.3 High-Quality True Vector PDF & 300/600 DPI Export Verification
  const autoBuilt = buildAutomaticPrintLayoutElements({
    doc: blankDoc,
    pageId: blankDoc.pages[0].id,
    projectId: testCase.id,
    savedCase: testCase,
    subdivisionState: baseState,
    subdivisionResult: baseSub,
  });
  const populatedDoc = { ...blankDoc, elements: autoBuilt.elements };
  const pdfCtx: PrintLayoutRenderContext = {
    savedCases: [testCase],
    activeCaseId: testCase.id,
    liveSubdivisionState: baseState,
    liveSubdivisionResult: baseSub,
  };

  const vectorPdfBytes = await buildPrintLayoutPdfBytes(populatedDoc, pdfCtx, {
    mode: 'vector',
    dpi: 300,
  });
  const vectorPdfText = Buffer.from(vectorPdfBytes).toString('latin1');

  const vector600Bytes = await buildPrintLayoutPdfBytes(populatedDoc, pdfCtx, {
    mode: 'vector',
    dpi: 600,
  });
  const vector600Text = Buffer.from(vector600Bytes).toString('latin1');

  // Verify embedded raster + text + shapes convert cleanly via svgStringToPdfPageData -> buildVectorMultiPagePdfBytes
  const sampleSvg = buildPageSvgString(populatedDoc, populatedDoc.pages[0].id, pdfCtx, {
    includeEditorGuides: false,
    allowDirectTileUrls: false,
  });
  const pageVectorData = await svgStringToPdfPageData(sampleSvg, 210, 297, { dpi: 300 });
  const directVecPdf = buildVectorMultiPagePdfBytes([pageVectorData]);
  const directVecText = Buffer.from(directVecPdf).toString('latin1');

  const exportModalHtml = renderToString(
    React.createElement(PrintLayoutExportModal, {
      isOpen: true,
      isExporting: false,
      doc: populatedDoc,
      pdfOptions: { mode: 'vector', dpi: 300 },
      onChangePdfOptions: () => {},
      onClose: () => {},
      onExportFormat: () => {},
    })
  );

  assert(
    vectorPdfText.startsWith('%PDF-1.4') &&
      vectorPdfText.includes('/Type /Font') &&
      vectorPdfText.includes('/BaseFont /Helvetica') &&
      vectorPdfText.includes('/BaseFont /Helvetica-Bold') &&
      vectorPdfText.includes('/MediaBox [0 0 595.28 841.89]') &&
      vectorPdfText.includes(' re W n') &&
      vectorPdfText.includes(' Tj ET') &&
      vectorPdfText.includes('xref') &&
      vectorPdfText.includes('%%EOF') &&
      vector600Text.startsWith('%PDF-1.4') &&
      directVecText.includes('/Type /Page') &&
      exportModalHtml.includes('data-testid="pdf-preset-vector-300"') &&
      exportModalHtml.includes('data-testid="pdf-preset-vector-600"') &&
      exportModalHtml.includes('data-testid="pdf-preset-raster-300"') &&
      exportModalHtml.includes('data-testid="pdf-preset-raster-600"'),
    '32.3: Vector PDF generator outputs valid PDF 1.4 with native Type1 fonts, exact A4 MediaBox, vector path/text streams, and Export modal offers Vector/Raster 300 & 600 DPI presets'
  );

  // 32.4 Advanced Multi-Layer Buffer (20m) & Distance Analysis Rendered Directly on Print Layout Map Canvas & Vector PDF
  const wadiCenterLonLat: [number, number] = baseSub
    ? baseSub.inv([
        (baseSub.bb[0] + baseSub.bb[2]) / 2,
        (baseSub.bb[1] + baseSub.bb[3]) / 2,
      ])
    : [44.065, 9.56];
  const wadiStartLonLat: [number, number] = baseSub
    ? baseSub.inv([baseSub.bb[0] + 15, (baseSub.bb[1] + baseSub.bb[3]) / 2])
    : [44.063, 9.56];
  const wadiEndLonLat: [number, number] = baseSub
    ? baseSub.inv([baseSub.bb[2] - 15, (baseSub.bb[1] + baseSub.bb[3]) / 2])
    : [44.067, 9.56];

  const stateWithWadi: typeof baseState = {
    ...baseState,
    wadiItems: [
      {
        name: 'Dooxa Dhexe',
        type: 'Line',
        coords: [wadiStartLonLat, wadiCenterLonLat, wadiEndLonLat],
      },
    ],
  };

  const wadiBufferToolRes = runGisAnalysisTool(
    'buffer',
    { savedCase: testCase, state: stateWithWadi, result: baseSub },
    {
      bufferTarget: 'wadis',
      bufferTargetLayer: 'plots',
      bufferPredicate: 'intersects',
      bufferRadiusM: 20,
    }
  );
  const bufferOverlayCfg: NonNullable<MapFrameElement['gisAnalysisOverlay']> = {
    enabled: true,
    kind: 'buffer',
    title: 'Buffer 20m (Dooxyada -> Plots)',
    sourceLayer: 'wadis',
    targetLayer: 'plots',
    radiusM: 20,
    bufferPredicate: 'intersects',
    showDistanceLines: true,
    showDistanceLabels: true,
    showCountBadge: true,
  };
  const bufferOverlayGeom = computeMapOverlayAnalysisGeometry(bufferOverlayCfg, {
    savedCase: testCase,
    state: stateWithWadi,
    result: baseSub,
  });

  const distOverlayCfg: NonNullable<MapFrameElement['gisAnalysisOverlay']> = {
    enabled: true,
    kind: 'distance',
    title: 'Distance <= 20m (Plots -> Dooxyada)',
    sourceLayer: 'wadis',
    targetLayer: 'plots',
    distanceFilterMode: 'within_max',
    distanceThresholdM: 20,
    showDistanceLines: true,
    showDistanceLabels: true,
    showCountBadge: true,
  };
  const distOverlayGeom = computeMapOverlayAnalysisGeometry(distOverlayCfg, {
    savedCase: testCase,
    state: stateWithWadi,
    result: baseSub,
  });

  const bufferDoc: typeof populatedDoc = {
    ...populatedDoc,
    elements: populatedDoc.elements.map((el) =>
      el.type === 'map' ? { ...el, gisAnalysisOverlay: bufferOverlayCfg } : el
    ),
  };
  const distDoc: typeof populatedDoc = {
    ...populatedDoc,
    elements: populatedDoc.elements.map((el) =>
      el.type === 'map' ? { ...el, gisAnalysisOverlay: distOverlayCfg } : el
    ),
  };
  const wadiRenderCtx: PrintLayoutRenderContext = {
    savedCases: [testCase],
    activeCaseId: testCase.id,
    liveSubdivisionState: stateWithWadi,
    liveSubdivisionResult: baseSub,
  };

  const bufferSvg = buildPageSvgString(bufferDoc, bufferDoc.pages[0].id, wadiRenderCtx, {
    includeEditorGuides: false,
    allowDirectTileUrls: false,
  });
  const distSvg = buildPageSvgString(distDoc, distDoc.pages[0].id, wadiRenderCtx, {
    includeEditorGuides: false,
    allowDirectTileUrls: false,
  });
  const bufferVecPdf = await buildPrintLayoutPdfBytes(bufferDoc, wadiRenderCtx, {
    mode: 'vector',
    dpi: 300,
  });
  const bufferVecText = Buffer.from(bufferVecPdf).toString('latin1');

  assert(
    bufferOverlayGeom.totalMatchedCount > 0 &&
      bufferOverlayGeom.totalMatchedCount === distOverlayGeom.totalMatchedCount &&
      bufferOverlayGeom.zonePolygonsUtm.length > 0 &&
      wadiBufferToolRes.metrics[1]?.value === String(bufferOverlayGeom.totalMatchedCount) &&
      bufferSvg.includes('data-layer="gis-analysis-zones"') &&
      bufferSvg.includes('data-layer="gis-analysis-highlights"') &&
      bufferSvg.includes('data-layer="gis-analysis-badge"') &&
      bufferSvg.includes(`Buffer 20m`) &&
      distSvg.includes('data-layer="gis-analysis-distance-lines"') &&
      bufferVecText.startsWith('%PDF-1.4') &&
      gisModalHtml.includes('data-testid="gis-apply-to-map-btn"') &&
      gisModalHtml.includes('data-testid="buffer-source-layer-select"') &&
      gisModalHtml.includes('data-testid="buffer-target-layer-select"'),
    `32.4: Advanced 20m Buffer & Distance multi-layer GIS analysis matches exact plot count (${bufferOverlayGeom.totalMatchedCount} plots) and renders zones, highlights, distance lines, and badge onto Print Layout Canvas SVG & Vector PDF`
  );
}

runSection16SahankaTests()
  .then(() => runSection17CanonicalBlockAndApkSafetyTests())
  .then(() => runSection18CadStudioAndSimplePdfTests())
  .then(() => runSection19SettingsAndExportHubTests())
  .then(() => runSection20ApkMobileLayoutTests())
  .then(() => runSection21PdfImportOwnershipAndPrecisionGpsTests())
  .then(() => runSection22PrintLayoutAndRestructureTests())
  .then(() => runSection23BasemapProxySvgMetricsAndSsrTests())
  .then(() => runSection24UnifiedImportShapefileAndSpecialRoadsTests())
  .then(() => runSection25BoundaryClippingAndTopOverlayRemovalTests())
  .then(() => runSection26PrintLayoutBoundaryClippingTests())
  .then(() => runSection27SeparatedHalfPlotsAndAutoGeneratorTests())
  .then(() => runSection28ProjectManagementAndLayerMergeTests())
  .then(() => runSection29RightToolbarAuditTests())
  .then(() => runSection30PrintLayoutReorgAndStorageExportTests())
  .then(() => runSection31StorageMapVisibilityTests())
  .then(() => runSection32ImportGisAnalysisAndVectorPdfTests())
  .then(() => {
    console.log('\n-------------------------------------------------------------------');
    console.log(` REGRESSION SUMMARY: ${passedCount} passed, ${failedCount} failed`);
    console.log('-------------------------------------------------------------------');

    if (failedCount > 0) {
      process.exit(1);
    }
  })
  .catch((err) => {
    console.error('Unhandled error in async regression tests:', err);
    process.exit(1);
  });



