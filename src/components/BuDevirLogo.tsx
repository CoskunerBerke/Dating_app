import React from 'react';

interface BuDevirLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
}

export const BuDevirLogo: React.FC<BuDevirLogoProps> = ({
  size = 'md',
  showSubtitle = false,
}) => {
  const titleSize =
    size === 'sm'
      ? 'text-[22px]'
      : size === 'lg'
      ? 'text-[34px]'
      : 'text-[26px]';

  return (
    <div className="inline-flex flex-col items-start select-none shrink-0">
      <span
        className={`font-serif ${titleSize} font-bold tracking-[-0.035em] leading-none text-[#141413] whitespace-nowrap`}
      >
        budevir<span className="text-[#1B4D3E]">.</span>
      </span>
      {showSubtitle && (
        <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-[#6B665D] mt-1 whitespace-nowrap">
          Ciddi Tanışma
        </span>
      )}
    </div>
  );
};
