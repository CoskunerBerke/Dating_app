import React from 'react';

interface BuDevirLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
}

export const BuDevirLogo: React.FC<BuDevirLogoProps> = ({
  size = 'md',
  showSubtitle = false,
}) => {
  const emblemSize =
    size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';
  const titleSize =
    size === 'sm'
      ? 'text-[19px]'
      : size === 'lg'
      ? 'text-[28px]'
      : 'text-[22px]';

  return (
    <div className="inline-flex items-center gap-2.5 select-none shrink-0">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 48 48"
        fill="none"
        className={`${emblemSize} shrink-0`}
        aria-hidden="true"
      >
        <rect width="48" height="48" rx="9" fill="#141413" />
        <rect
          x="2"
          y="2"
          width="44"
          height="44"
          rx="7.2"
          stroke="#F7F5F0"
          strokeOpacity="0.14"
          strokeWidth="1"
        />
        <path
          d="M10 13.5H16.6C19.3 13.5 20.6 15 20.6 17.7C20.6 20.3 19.3 22.2 16.6 22.2H10V13.5ZM10 22.2H17.3C20.1 22.2 21.4 24.2 21.4 28.3C21.4 32.4 20.1 34.5 17.3 34.5H10V22.2Z"
          stroke="#F7F5F0"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M26.5 13.5H30.8C35.3 13.5 38 17 38 24C38 31 35.3 34.5 30.8 34.5H26.5V13.5Z"
          stroke="#34A073"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      <div className="flex flex-col items-start leading-none">
        <span
          className={`font-serif ${titleSize} font-bold tracking-[-0.025em] text-[#141413] leading-none whitespace-nowrap`}
        >
          BuDevir
        </span>
        {showSubtitle && (
          <span className="text-[9.5px] font-medium uppercase tracking-[0.16em] text-[#6B665D] mt-1 whitespace-nowrap">
            budevir.com
          </span>
        )}
      </div>
    </div>
  );
};
