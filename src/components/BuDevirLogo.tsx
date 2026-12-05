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
    size === 'sm' ? 'w-7 h-5' : size === 'lg' ? 'w-11 h-8' : 'w-9 h-6';
  const titleSize =
    size === 'sm'
      ? 'text-[19px]'
      : size === 'lg'
      ? 'text-[27px]'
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
    <div className={`${displayClass} items-center gap-2 select-none shrink-0 ${className}`.trim()}>
      {/* Kesişen İki Halka — İki Kişinin Ortak Değer Kesişimi */}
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
          r="10.5"
          stroke={inverted ? '#FFFFFF' : '#111113'}
          strokeWidth="3.2"
        />
        <circle
          cx="29"
          cy="14"
          r="10.5"
          stroke="#B91C3C"
          strokeWidth="3.2"
        />
        <path
          d="M22 5.4C24.9 7.5 26.7 10.5 26.7 14C26.7 17.5 24.9 20.5 22 22.6C19.1 20.5 17.3 17.5 17.3 14C17.3 10.5 19.1 7.5 22 5.4Z"
          fill="#B91C3C"
        />
      </svg>

      <span
        className={`font-display ${titleSize} font-extrabold tracking-[-0.04em] leading-none whitespace-nowrap ${
          inverted ? 'text-white' : 'text-[#111113]'
        }`}
      >
        BuDevir<span className="text-[#B91C3C]">.</span>
      </span>
    </div>
  );
};
