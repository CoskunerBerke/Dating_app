import React from 'react';
import { Lock, Check, LogOut } from 'lucide-react';
import { BuDevirLogo } from './BuDevirLogo';

export type AppSection = 'giris' | 'kayit' | 'sorular' | 'eslesmeler';

interface NavbarProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  onGoHome?: () => void;
  onOpenKvkkModal: () => void;
  onOpenAccountModal: () => void;
  hasAnySessionData: boolean;
  registrationCompleted: boolean;
  questionnaireCompleted: boolean;
  completedQuestionsCount: number;
  totalQuestionsCount: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeSection,
  onNavigate,
  onGoHome,
  onOpenKvkkModal,
  onOpenAccountModal,
  hasAnySessionData,
  registrationCompleted,
  questionnaireCompleted,
  completedQuestionsCount,
  totalQuestionsCount,
}) => {
  const navItems: {
    id: 'kayit' | 'sorular' | 'eslesmeler';
    stepNum: string;
    label: string;
    mobileLabel: string;
    unlocked: boolean;
    completed: boolean;
  }[] = [
    {
      id: 'kayit',
      stepNum: '1',
      label: registrationCompleted ? 'Profilim' : 'Kayıt',
      mobileLabel: registrationCompleted ? 'Profilim' : 'Kayıt',
      unlocked: true,
      completed: registrationCompleted,
    },
    {
      id: 'sorular',
      stepNum: '2',
      label: `Sorular (${completedQuestionsCount}/${totalQuestionsCount})`,
      mobileLabel: `Sorular (${completedQuestionsCount}/${totalQuestionsCount})`,
      unlocked: registrationCompleted,
      completed: questionnaireCompleted,
    },
    {
      id: 'eslesmeler',
      stepNum: '3',
      label: 'Adaylar',
      mobileLabel: 'Adaylar',
      unlocked: registrationCompleted && questionnaireCompleted,
      completed: false,
    },
  ];

  return (
    <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md border-b border-neutral-200/80">
      <div className="max-w-5xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
        <button
          type="button"
          onClick={() => {
            if (!registrationCompleted && onGoHome) {
              onGoHome();
              return;
            }
            onNavigate(
              registrationCompleted && questionnaireCompleted
                ? 'eslesmeler'
                : registrationCompleted
                ? 'sorular'
                : 'kayit'
            );
          }}
          className="flex items-center shrink-0"
          aria-label="BuDevir Ana Sayfa"
        >
          <BuDevirLogo size="sm" className="sm:hidden" />
          <BuDevirLogo size="md" className="hidden sm:inline-flex" />
        </button>

        {/* Masaüstü 3 Adımlı Menü */}
        <nav
          aria-label="Uygulama adımları"
          className="hidden md:flex items-center gap-8 h-full"
        >
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            const isDisabled = !item.unlocked;
            return (
              <button
                key={item.id}
                type="button"
                disabled={isDisabled}
                aria-current={isActive ? 'step' : undefined}
                onClick={() => {
                  if (!isDisabled) onNavigate(item.id);
                }}
                title={
                  isDisabled
                    ? 'Bu adıma geçmek için önceki adımı tamamlamalısın.'
                    : item.label
                }
                className={`h-full inline-flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  isActive
                    ? 'border-[#B91C3C] text-[#111113]'
                    : isDisabled
                    ? 'border-transparent text-neutral-300 cursor-not-allowed select-none'
                    : 'border-transparent text-neutral-500 hover:text-[#111113]'
                }`}
              >
                <span>{item.label}</span>
                {isDisabled ? (
                  <Lock className="w-3.5 h-3.5 opacity-60 shrink-0" />
                ) : item.completed ? (
                  <Check className="w-3.5 h-3.5 text-[#047857] shrink-0" />
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Sağ Aksiyonlar */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {!registrationCompleted && (
            <button
              type="button"
              onClick={() => onNavigate(activeSection === 'giris' ? 'kayit' : 'giris')}
              className="px-2.5 sm:px-3.5 py-2 rounded-lg bg-[#111113] hover:bg-neutral-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              {activeSection === 'giris' ? 'Kayıt Ol' : 'Giriş Yap'}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenKvkkModal}
            className="px-2.5 sm:px-3 py-2 rounded-lg border border-neutral-200 bg-white hover:border-neutral-400 text-neutral-600 hover:text-[#111113] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            KVKK
          </button>

          {hasAnySessionData && (
            <button
              type="button"
              onClick={onOpenAccountModal}
              aria-label="Hesap ayarları, oturumu kapat veya hesabı sil"
              title="Oturumu kapat veya hesabını kalıcı olarak sil"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border border-neutral-200 bg-white hover:border-[#B91C3C] hover:text-[#B91C3C] text-neutral-600 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Hesap</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobil 3 Adımlı Şerit */}
      <nav
        aria-label="Uygulama adımları"
        className="flex md:hidden border-t border-neutral-200 bg-white px-1.5"
      >
        {navItems.map((item) => {
          const isActive = activeSection === item.id;
          const isDisabled = !item.unlocked;
          return (
            <button
              key={item.id}
              type="button"
              disabled={isDisabled}
              aria-current={isActive ? 'step' : undefined}
              onClick={() => {
                if (!isDisabled) onNavigate(item.id);
              }}
              className={`flex-auto min-w-0 py-2.5 px-1.5 text-[11px] sm:text-xs font-semibold whitespace-nowrap border-b-2 transition-colors flex items-center justify-center gap-1 ${
                isActive
                  ? 'border-[#B91C3C] text-[#111113]'
                  : isDisabled
                  ? 'border-transparent text-neutral-300 cursor-not-allowed select-none'
                  : 'border-transparent text-neutral-500'
              }`}
            >
              {isDisabled ? (
                <Lock className="w-3 h-3 shrink-0" />
              ) : item.completed ? (
                <Check className="w-3.5 h-3.5 text-[#047857] shrink-0" />
              ) : null}
              <span>{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </header>
  );
};
