import React from 'react';

interface BuDevirLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
}

export const BuDevirLogo: React.FC<BuDevirLogoProps> = ({
  size = 'md',
  showSubtitle = true,
}) => {
  const boxSize =
    size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-11 h-11' : 'w-9 h-9';
  const titleSize =
    size === 'sm'
      ? 'text-base'
      : size === 'lg'
      ? 'text-xl'
      : 'text-lg';

  return (
    <div className="flex items-center gap-2.5 shrink-0 select-none">
      <div
        className={`${boxSize} rounded-xl overflow-hidden shadow-sm shrink-0 transition-transform group-hover:scale-[1.03]`}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 64 64"
          fill="none"
          className="w-full h-full"
          aria-hidden="true"
        >
          <rect width="64" height="64" rx="16" fill="#0F6E45" />
          <rect
            x="2.5"
            y="2.5"
            width="59"
            height="59"
            rx="13.5"
            stroke="#FFFFFF"
            strokeOpacity="0.16"
            strokeWidth="1.5"
          />
          <circle cx="25.5" cy="32" r="13" stroke="#FFFFFF" strokeWidth="3.2" />
          <circle
            cx="38.5"
            cy="32"
            r="13"
            stroke="#FFFFFF"
            strokeWidth="3.2"
            strokeOpacity="0.92"
          />
          <circle cx="32" cy="32" r="3.4" fill="#E2C275" />
        </svg>
      </div>

      <div className="text-left leading-none">
        <span
          className={`font-serif ${titleSize} font-bold tracking-tight block leading-none whitespace-nowrap`}
        >
          <span className="text-zinc-900">Bu</span>
          <span className="text-[#0F6E45]">Devir</span>
        </span>
        {showSubtitle && (
          <span className="text-[10px] font-medium text-zinc-500 block mt-0.5 whitespace-nowrap">
            Güvenli Tanışma
          </span>
        )}
      </div>
    </div>
  );
};
