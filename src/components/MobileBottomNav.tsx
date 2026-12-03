import React from 'react';
import { Map as MapIcon, Printer, Archive } from 'lucide-react';
import { PrimaryDestination } from './MobileTopAppBar';

interface MobileBottomNavProps {
  activeDestination: PrimaryDestination;
  onSelectDestination: (destination: PrimaryDestination) => void;
  isApkMobileMode?: boolean;
}

const NAV_TABS: {
  id: PrimaryDestination;
  label: string;
  icon: typeof MapIcon;
}[] = [
  { id: 'khariidad', label: 'Khariidad', icon: MapIcon },
  { id: 'print_layout', label: 'Print Layout', icon: Printer },
  { id: 'kayd', label: 'Kayd', icon: Archive },
];

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeDestination,
  onSelectDestination,
  isApkMobileMode = false,
}) => {
  return (
    <nav
      aria-label="Hagidda Hoose"
      className={`${
        isApkMobileMode ? '' : 'lg:hidden '
      }md-bottomnav fixed bottom-0 left-0 right-0 z-30 pb-safe no-print`}
    >
      <div className="grid grid-cols-3 items-center h-16">
        {NAV_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeDestination === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectDestination(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className="min-h-[48px] h-16 flex flex-col items-center justify-center gap-1 cursor-pointer"
            >
              <span
                className="w-16 h-8 rounded-full flex items-center justify-center transition-colors"
                style={{
                  background: isActive ? 'var(--md-secondary-container)' : 'transparent',
                  color: isActive ? 'var(--md-on-secondary-container)' : 'var(--md-on-surface-variant)',
                }}
              >
                <Icon className="w-6 h-6" strokeWidth={isActive ? 2.2 : 1.8} />
              </span>
              <span
                className="text-xs leading-4 font-medium"
                style={{
                  color: isActive ? 'var(--md-on-surface)' : 'var(--md-on-surface-variant)',
                }}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
