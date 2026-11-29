export interface PdfPositionedTextToken {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfExtractedAssignmentDraft {
  plotId: string;
  assigneeName: string;
  confidence: number;
}

export interface PdfImportHeirOption {
  heirKey: string;
  displayName: string;
}

export function matchAssigneeNameToHeirOrSpecial() {
  return null;
}

export function analyzePdfInheritanceImport() {
  return { ok: false };
}
