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
  { id: 'khariidad', label: 'KHARIIDAD', icon: MapIcon },
  { id: 'print_layout', label: 'PRINT LAYOUT', icon: Printer },
  { id: 'kayd', label: 'KAYD', icon: Archive },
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
      <div className="grid grid-cols-3 items-center h-14">
        {NAV_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeDestination === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectDestination(tab.id)}
              className={`min-h-[48px] h-14 flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                isActive ? 'text-[#81C784]' : 'text-[#B0B0B0] hover:text-white'
              }`}
            >
              <span
                className={`w-16 h-7 rounded-full flex items-center justify-center transition-colors ${
                  isActive ? 'bg-[#81C784]/16' : 'bg-transparent'
                }`}
              >
                <Icon className="w-[22px] h-[22px]" strokeWidth={isActive ? 2.4 : 1.9} />
              </span>
              <span className={`text-xs leading-none ${isActive ? 'font-semibold' : 'font-medium'}`}>
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
