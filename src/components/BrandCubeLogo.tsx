import React from 'react';

interface BrandCubeLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const BrandCubeLogo: React.FC<BrandCubeLogoProps> = ({
  size = 'md',
  className = '',
}) => {
  const dims =
    size === 'lg'
      ? 'w-28 h-28'
      : size === 'sm'
      ? 'w-8 h-8'
      : 'w-10 h-10';

  return (
    <div className={`relative inline-flex items-center justify-center shrink-0 ${dims} ${className}`}>
      {size === 'lg' && (
        <div
          aria-hidden="true"
          className="absolute inset-1 rounded-3xl bg-[#0284C7]/25 blur-2xl pointer-events-none"
        />
      )}
      <img
        src="/dhul-qorsheeye-logo.png"
        alt="DHUL QORSHEEYE"
        className="w-full h-full object-contain relative z-10 drop-shadow-[0_6px_16px_rgba(2,132,199,0.28)] select-none"
        draggable={false}
      />
    </div>
  );
};
