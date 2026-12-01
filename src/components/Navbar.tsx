import React from 'react';
import { Lock, Check, LogOut } from 'lucide-react';
import { BuDevirLogo } from './BuDevirLogo';

export type AppSection = 'giris' | 'kayit' | 'sorular' | 'sabika' | 'eslesmeler';

interface NavbarProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  onOpenKvkkModal: () => void;
  onOpenAccountModal: () => void;
  hasAnySessionData: boolean;
  registrationCompleted: boolean;
  questionnaireCompleted: boolean;
  criminalStepCompleted: boolean;
  completedQuestionsCount: number;
  totalQuestionsCount: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeSection,
  onNavigate,
  onOpenKvkkModal,
  onOpenAccountModal,
  hasAnySessionData,
  registrationCompleted,
  questionnaireCompleted,
  criminalStepCompleted,
  completedQuestionsCount,
  totalQuestionsCount,
}) => {
  const navItems: {
    id: 'kayit' | 'sorular' | 'sabika' | 'eslesmeler';
    stepNum: string;
    label: string;
    mobileLabel: string;
    unlocked: boolean;
    completed: boolean;
  }[] = [
    {
      id: 'kayit',
      stepNum: '01',
      label: 'Kayıt',
      mobileLabel: 'Kayıt',
      unlocked: true,
      completed: registrationCompleted,
    },
    {
      id: 'sorular',
      stepNum: '02',
      label: `Sorular (${completedQuestionsCount}/${totalQuestionsCount})`,
      mobileLabel: `Sorular`,
      unlocked: registrationCompleted,
      completed: questionnaireCompleted,
    },
    {
      id: 'sabika',
      stepNum: '03',
      label: 'Adli Sicil',
      mobileLabel: 'Sicil',
      unlocked: registrationCompleted && questionnaireCompleted,
      completed: criminalStepCompleted,
    },
    {
      id: 'eslesmeler',
      stepNum: '04',
      label: 'Adaylar',
      mobileLabel: 'Adaylar',
      unlocked:
        registrationCompleted && questionnaireCompleted && criminalStepCompleted,
      completed: false,
    },
  ];

  return (
    <header className="sticky top-0 z-40 w-full bg-[#F7F5F0]/95 backdrop-blur-sm border-b border-[#E2DDD3]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Sol: Editoryal budevir. Logosu */}
        <button
          type="button"
          onClick={() => onNavigate(registrationCompleted ? 'eslesmeler' : 'kayit')}
          className="flex items-center shrink-0"
          aria-label="BuDevir Ana Sayfa"
        >
          <BuDevirLogo size="md" />
        </button>

        {/* Orta: Masaüstü Sıralı Adımlar (Tek satır, net alt çizgili editoryal menü) */}
        <nav
          aria-label="Uygulama adımları"
          className="hidden lg:flex items-center gap-7 h-full"
        >
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            const isDisabled = !item.unlocked;
            return (
              <button
                key={item.id}
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  if (!isDisabled) onNavigate(item.id);
                }}
                title={
                  isDisabled
                    ? 'Bu adıma geçmek için önceki adımı tamamlamalısın.'
                    : `${item.stepNum} · ${item.label}`
                }
                className={`h-full inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  isActive
                    ? 'border-[#141413] text-[#141413]'
                    : isDisabled
                    ? 'border-transparent text-[#A8A296] cursor-not-allowed select-none'
                    : 'border-transparent text-[#5C574F] hover:text-[#141413]'
                }`}
              >
                <span className="font-mono text-[11px] opacity-70">{item.stepNum}</span>
                <span>{item.label}</span>
                {isDisabled ? (
                  <Lock className="w-3 h-3 opacity-60 shrink-0" />
                ) : item.completed ? (
                  <Check className="w-3.5 h-3.5 text-[#1B4D3E] shrink-0" />
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Sağ: Giriş Yap / KVKK / Oturum & Hesap Silme */}
        <div className="flex items-center gap-2 shrink-0">
          {!registrationCompleted && (
            <button
              type="button"
              onClick={() => onNavigate(activeSection === 'giris' ? 'kayit' : 'giris')}
              className="px-3.5 py-2 rounded-md border border-[#141413] bg-transparent hover:bg-[#141413] hover:text-white text-[#141413] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              {activeSection === 'giris' ? 'Kayıt Ol' : 'Giriş Yap'}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenKvkkModal}
            className="px-3 py-2 rounded-md border border-[#D8D2C7] bg-white hover:border-[#141413] text-[#433F39] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            KVKK
          </button>

          {hasAnySessionData && (
            <button
              type="button"
              onClick={onOpenAccountModal}
              title="Oturumu kapat veya hesabını kalıcı olarak sil"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#D8D2C7] bg-white hover:border-[#991B1B] hover:text-[#991B1B] text-[#5C574F] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Hesap</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobil / Tablet Sıralı Adım Şeridi */}
      <div className="flex lg:hidden border-t border-[#E2DDD3] bg-white px-2">
        {navItems.map((item) => {
          const isActive = activeSection === item.id;
          const isDisabled = !item.unlocked;
          return (
            <button
              key={item.id}
              type="button"
              disabled={isDisabled}
              onClick={() => {
                if (!isDisabled) onNavigate(item.id);
              }}
              className={`flex-1 py-2.5 px-2 text-[11px] font-semibold whitespace-nowrap border-b-2 transition-colors flex items-center justify-center gap-1 shrink-0 ${
                isActive
                  ? 'border-[#141413] text-[#141413]'
                  : isDisabled
                  ? 'border-transparent text-[#B2ACA0] cursor-not-allowed select-none'
                  : 'border-transparent text-[#5C574F]'
              }`}
            >
              {isDisabled ? (
                <Lock className="w-3 h-3 shrink-0" />
              ) : item.completed ? (
                <Check className="w-3 h-3 text-[#1B4D3E] shrink-0" />
              ) : (
                <span className="font-mono text-[10px] opacity-70">{item.stepNum}</span>
              )}
              <span>{item.mobileLabel}</span>
            </button>
          );
        })}
      </div>
    </header>
  );
};
