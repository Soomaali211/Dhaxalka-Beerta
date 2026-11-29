export type AssetQualityTier = 'tier_1_prime' | 'tier_2_standard' | 'tier_3_basic';

export type Currency = 'USD' | 'SOS' | 'SAR' | 'AED' | 'EUR' | 'SLSH';

export type CaseLifecycleStatus = 'cusub' | 'socda' | 'la_ansixiyay' | 'loo_baahan_sahan' | 'la_xaqiijiyey' | 'la_xidhay';

export interface HeirsInput {
  deceasedName?: string;
  deceasedGender?: 'male' | 'female';
  sonsCount?: number;
  daughtersCount?: number;
  [key: string]: any;
}

export const EMPTY_HEIRS_INPUT: HeirsInput = {
  deceasedName: '',
  deceasedGender: 'male',
};

export interface EstateAssetItem {
  id: string;
  name?: string;
  title?: string;
  estimatedValueUSD: number;
  [key: string]: any;
}

export interface EstateDeductionItem {
  id: string;
  name?: string;
  title?: string;
  amountUSD: number;
  [key: string]: any;
}

export interface CaseChangeLogEntry {
  id: string;
  changedAt: string;
  fieldSomali: string;
  previousValue: string;
  newValue: string;
  reason: string;
  caseStatus: CaseLifecycleStatus;
  [key: string]: any;
}

export interface InheritanceCalculationResult {
  grossEstateUSD: number;
  netDistributableEstateUSD: number;
  heirShares: any[];
  heirCount: number;
  [key: string]: any;
}

export interface SavedInheritanceCase {
  id: string;
  caseName: string;
  referenceNumber: string;
  caseDate: string;
  description?: string;
  status: CaseLifecycleStatus;
  savedAt: string;
  updatedAt: string;
  deceasedName?: string;
  deceasedGender?: 'male' | 'female';
  heirsInput: HeirsInput;
  assets: EstateAssetItem[];
  deductions: EstateDeductionItem[];
  currency: Currency;
  totalGrossEstateUSD: number;
  totalNetEstateUSD: number;
  heirCount: number;
  hasMapGeometry: boolean;
  linkedGeometrySourceLabel: string;
  blocksCount: number;
  fullPlotsCount: number;
  validHalfPlotsCount: number;
  clippedPlotsCount: number;
  landSubdivisionSnapshot: any;
  visibleOnMap?: boolean;
  changeHistory?: CaseChangeLogEntry[];
  [key: string]: any;
}

// PDF Import stubs & Heir types with index signatures
export interface PdfPositionedTextToken {
  str?: string;
  text?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  [key: string]: any;
}

export interface PdfExtractedAssignmentDraft {
  plotId: string;
  assigneeName: string;
  confidence: number;
  rowId?: string;
  [key: string]: any;
}

export interface PdfImportHeirOption {
  heirKey: string;
  displayName: string;
  personName?: string;
  colorHex?: string;
  [key: string]: any;
}

export interface IndividualHeirPlotAllocation {
  heirKey: string;
  heirGroupId?: string;
  personIndex?: number;
  personName?: string;
  roleTitleSomali?: string;
  roleTitleArabic?: string;
  quranicFractionGroup?: string;
  individualPercentage?: number;
  colorHex?: string;
  totalEstimatedValueUSD?: number;
  tierBreakdown?: any;
  [key: string]: any;
}

export interface PlotAssignmentRecord {
  plotId: string;
  blockId: string;
  [key: string]: any;
}

export function matchAssigneeNameToHeirOrSpecial() {
  return null;
}
