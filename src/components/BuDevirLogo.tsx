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
  const emblemSize =
    size === 'sm' ? 'w-7 h-5' : size === 'lg' ? 'w-11 h-7' : 'w-9 h-6';
  const titleSize =
    size === 'sm'
      ? 'text-[19px]'
      : size === 'lg'
      ? 'text-[28px]'
      : 'text-[22px]';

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
      className={`${displayClass} items-center gap-2.5 select-none shrink-0 ${className}`.trim()}
    >
      {/* Kesişen İki Halka — BuDevir İmzası (İki Kişinin Ortak Değer Kesişimi) */}
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 44 28"
        fill="none"
        className={`${emblemSize} shrink-0`}
        aria-hidden="true"
      >
        <circle
          cx="15"
          cy="14"
          r="10.2"
          stroke={inverted ? '#F7F3EC' : '#181513'}
          strokeWidth="2.8"
        />
        <circle
          cx="29"
          cy="14"
          r="10.2"
          stroke={inverted ? '#D1435B' : '#A62038'}
          strokeWidth="2.8"
        />
        <path
          d="M22 5.7C24.8 7.7 26.5 10.6 26.5 14C26.5 17.4 24.8 20.3 22 22.3C19.2 20.3 17.5 17.4 17.5 14C17.5 10.6 19.2 7.7 22 5.7Z"
          fill={inverted ? '#D1435B' : '#A62038'}
        />
      </svg>

      <span
        className={`font-serif ${titleSize} font-semibold tracking-[-0.025em] leading-none whitespace-nowrap ${
          inverted ? 'text-[#F7F3EC]' : 'text-ink'
        }`}
      >
        BuDevir
        <span className={inverted ? 'text-[#D1435B]' : 'text-cherry'}>.</span>
      </span>
    </span>
  );
};
