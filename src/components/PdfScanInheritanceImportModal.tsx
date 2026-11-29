import React from 'react';

export interface PdfScanInheritanceImportModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  subdivisionResult?: any;
  subdivisionState?: any;
  fairAllocation?: any;
  isApkMobileMode?: boolean;
  onApplyImportedState?: (nextState: any, summary: any) => void;
  [key: string]: any;
}

export const PdfScanInheritanceImportModal: React.FC<PdfScanInheritanceImportModalProps> = () => {
  return null;
};
