import React from 'react';

interface BuDevirLogoProps {
  size?: 'sm' | 'md' | 'lg';
  inverted?: boolean;
  className?: string;
}

export const BuDevirLogo: React.FC<BuDevirLogoProps> = ({
  size = 'md',
  inverted = false,
  className = '',
}) => {
  const titleSize =
    size === 'sm'
      ? 'text-[22px]'
      : size === 'lg'
      ? 'text-[30px]'
      : 'text-[26px]';

  const tokens = className.trim().split(/\s+/).filter(Boolean);
  const hasBaseDisplay = tokens.some(
    (t) =>
      t === 'hidden' ||
      t === 'flex' ||
      t === 'inline-flex' ||
      t === 'block' ||
      t === 'inline-block' ||
      t === 'grid'
  );
  const displayClass = hasBaseDisplay ? '' : 'inline-flex';

  return (
    <span
      aria-label="BuDevir"
      className={`${displayClass} items-baseline select-none shrink-0 font-serif ${titleSize} font-semibold tracking-[-0.025em] leading-none whitespace-nowrap ${className}`.trim()}
    >
      <span className={inverted ? 'text-[#F8F6F1]' : 'text-[#24211E]'}>Bu</span>
      <span className={inverted ? 'text-[#E07A86]' : 'text-[#982E3B]'}>
        Devir
      </span>
    </span>
  );
};
