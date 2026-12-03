import React from 'react';
import {
  Menu,
  Undo2,
  Redo2,
  Printer,
  Cloud,
  ArrowLeft,
} from 'lucide-react';
import { BrandCubeLogo } from './BrandCubeLogo';

export type PrimaryDestination = 'khariidad' | 'print_layout' | 'kayd';

interface MobileTopAppBarProps {
  activeDestination: PrimaryDestination;
  sectionTitle: string;
  sectionSubtitle: string;
  caseReference: string;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;
  redoLabel?: string;
  showBackButton?: boolean;
  onBack?: () => void;
  onOpenDrawer: () => void;
  onOpenWelcomeSplash?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenPrintLayout: () => void;
  onOpenBackupRestore: () => void;
  isApkMobileMode?: boolean;
}

export const MobileTopAppBar: React.FC<MobileTopAppBarProps> = ({
  activeDestination,
  sectionTitle,
  sectionSubtitle,
  caseReference,
  canUndo,
  canRedo,
  undoLabel,
  redoLabel,
  showBackButton = false,
  onBack,
  onOpenDrawer,
  onOpenWelcomeSplash,
  onUndo,
  onRedo,
  onOpenPrintLayout,
  onOpenBackupRestore,
  isApkMobileMode = false,
}) => {
  return (
    <header className="md-appbar sticky top-0 z-30 pt-safe no-print">
      <div
        className={`h-16 px-1 ${
          isApkMobileMode ? '' : 'sm:px-3 lg:px-6 '
        }flex items-center justify-between gap-1`}
      >
        <div className="flex items-center gap-1 min-w-0">
          {showBackButton && onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="md-iconbtn min-h-[48px] min-w-[48px] flex items-center justify-center cursor-pointer shrink-0"
              aria-label="Dib u noqo"
            >
              <ArrowLeft className="w-6 h-6" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenDrawer}
              className={`${
                isApkMobileMode ? '' : 'lg:hidden '
              }md-iconbtn min-h-[48px] min-w-[48px] flex items-center justify-center cursor-pointer shrink-0`}
              aria-label="Fur liiska Hagidda"
            >
              <Menu className="w-6 h-6" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenWelcomeSplash}
            title="DHUL QORSHEEYE"
            className="hidden sm:inline-flex items-center justify-center rounded-xl focus:outline-none cursor-pointer shrink-0"
          >
            <BrandCubeLogo size="sm" />
          </button>

          <div className="min-w-0 pl-1">
            <h1 className="text-[22px] font-normal truncate leading-7" style={{ color: 'var(--md-on-surface)' }}>
              {sectionTitle}
            </h1>
            <div
              className="flex items-center gap-1.5 text-xs truncate leading-4"
              style={{ color: 'var(--md-on-surface-variant)' }}
            >
              <span className="truncate">{sectionSubtitle}</span>
              <span className="hidden sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden sm:inline font-mono-numbers tabular-nums font-medium shrink-0">
                {caseReference}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center shrink-0">
          {activeDestination === 'khariidad' && (
            <>
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                title={
                  canUndo
                    ? `Dib u celi: ${undoLabel || 'Tallaabadii hore'}`
                    : 'Ma jiro wax dib loo celiyo'
                }
                aria-label="Dib u celi"
                className={`md-iconbtn min-h-[48px] min-w-[48px] flex items-center justify-center ${
                  canUndo ? 'cursor-pointer' : 'cursor-not-allowed'
                }`}
              >
                <Undo2 className="w-6 h-6" />
              </button>

              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                title={
                  canRedo
                    ? `Horay u soco: ${redoLabel || 'Tallaabada xigta'}`
                    : 'Ma jiro wax horay loo celiyo'
                }
                aria-label="Horay u soco"
                className={`hidden sm:flex md-iconbtn min-h-[48px] min-w-[48px] items-center justify-center ${
                  canRedo ? 'cursor-pointer' : 'cursor-not-allowed'
                }`}
              >
                <Redo2 className="w-6 h-6" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onOpenBackupRestore}
            title="Google Drive & Kaydka Guud"
            aria-label="Google Drive & Kaydka Guud"
            className="md-iconbtn min-h-[48px] min-w-[48px] flex items-center justify-center cursor-pointer"
          >
            <Cloud className="w-6 h-6" />
          </button>

          {!isApkMobileMode && activeDestination !== 'print_layout' && (
            <button
              type="button"
              onClick={onOpenPrintLayout}
              title="Fur Naqshadeeyaha Daabacaadda (Print Layout)"
              className="hidden lg:inline-flex md-btn md-btn-text gap-2 ml-1"
            >
              <Printer className="w-5 h-5" />
              <span>Print Layout</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
