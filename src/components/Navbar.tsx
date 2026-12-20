import React from 'react';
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
  incomingRequestCount?: number;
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
  incomingRequestCount = 0,
}) => {
  const isFullyOnboarded = registrationCompleted && questionnaireCompleted;

  // Üyeliğini tamamlamış kullanıcı için kurulum sihirbazı kilitleri/tikleri yerine sakin kalıcı gezinme
  const memberNavItems: {
    id: 'eslesmeler' | 'sorular' | 'kayit';
    label: string;
    mobileLabel: string;
    unlocked: boolean;
  }[] = isFullyOnboarded
    ? [
        {
          id: 'eslesmeler',
          label:
            incomingRequestCount > 0
              ? `Adaylar (${incomingRequestCount})`
              : 'Adaylar',
          mobileLabel:
            incomingRequestCount > 0
              ? `Adaylar (${incomingRequestCount})`
              : 'Adaylar',
          unlocked: true,
        },
        {
          id: 'sorular',
          label: '9 Soru',
          mobileLabel: '9 Soru',
          unlocked: true,
        },
        {
          id: 'kayit',
          label: 'Profilim',
          mobileLabel: 'Profilim',
          unlocked: true,
        },
      ]
    : [
        {
          id: 'kayit',
          label: registrationCompleted ? 'Profilim' : 'Kayıt',
          mobileLabel: registrationCompleted ? 'Profilim' : 'Kayıt',
          unlocked: true,
        },
        {
          id: 'sorular',
          label: registrationCompleted
            ? `9 Soru (${completedQuestionsCount}/${totalQuestionsCount})`
            : '9 Soru',
          mobileLabel: registrationCompleted
            ? `Sorular (${completedQuestionsCount}/${totalQuestionsCount})`
            : '9 Soru',
          unlocked: registrationCompleted,
        },
        {
          id: 'eslesmeler',
          label: 'Adaylar',
          mobileLabel: 'Adaylar',
          unlocked: false,
        },
      ];

  const showNavTabs = registrationCompleted || activeSection === 'kayit';

  return (
    <header className="sticky top-0 z-40 w-full bg-paper/95 backdrop-blur-sm border-b border-hairline">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-[68px] sm:h-[72px] flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => {
            if (!registrationCompleted && onGoHome) {
              onGoHome();
              return;
            }
            onNavigate(
              isFullyOnboarded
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

        {/* Masaüstü Gezinme */}
        {showNavTabs && (
          <nav
            aria-label="Ana gezinme"
            className="hidden md:flex items-center gap-8 h-full"
          >
            {memberNavItems.map((item) => {
              const isActive = activeSection === item.id;
              const isDisabled = !item.unlocked;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isDisabled}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    if (!isDisabled) onNavigate(item.id);
                  }}
                  title={
                    isDisabled
                      ? 'Bu bölüme geçmek için önceki adımı tamamlamalısın.'
                      : item.label
                  }
                  className={`h-full inline-flex items-center text-[15px] whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    isActive
                      ? 'border-cherry text-cherry font-semibold'
                      : isDisabled
                      ? 'border-transparent text-stone/40 cursor-not-allowed select-none font-normal'
                      : 'border-transparent text-stone hover:text-ink font-medium'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        )}

        {/* Sağ Aksiyonlar */}
        <div className="flex items-center gap-3 sm:gap-5 shrink-0">
          {!registrationCompleted && (
            <button
              type="button"
              onClick={() =>
                onNavigate(activeSection === 'giris' ? 'kayit' : 'giris')
              }
              className="text-sm font-semibold text-cherry hover:text-cherry-hover whitespace-nowrap shrink-0 transition-colors py-2"
            >
              {activeSection === 'giris' ? 'Üye ol' : 'Giriş yap'}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenKvkkModal}
            className="text-sm font-medium text-stone hover:text-ink whitespace-nowrap shrink-0 transition-colors py-2"
          >
            KVKK
          </button>

          {hasAnySessionData && (
            <button
              type="button"
              onClick={onOpenAccountModal}
              aria-label="Hesap ayarları, oturumu kapat veya hesabı sil"
              className="px-3.5 py-2 rounded-md border border-hairline bg-elevated hover:border-ink text-ink text-sm font-medium whitespace-nowrap shrink-0 transition-colors"
            >
              Hesap
            </button>
          )}
        </div>
      </div>

      {/* Mobil Gezinme Şeridi */}
      {showNavTabs && (
        <nav
          aria-label="Mobil gezinme"
          className="flex md:hidden border-t border-hairline bg-paper px-2"
        >
          {memberNavItems.map((item) => {
            const isActive = activeSection === item.id;
            const isDisabled = !item.unlocked;
            return (
              <button
                key={item.id}
                type="button"
                disabled={isDisabled}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  if (!isDisabled) onNavigate(item.id);
                }}
                className={`flex-1 min-w-0 py-3 px-2 text-sm whitespace-nowrap border-b-2 transition-colors text-center ${
                  isActive
                    ? 'border-cherry text-cherry font-semibold'
                    : isDisabled
                    ? 'border-transparent text-stone/40 cursor-not-allowed select-none font-normal'
                    : 'border-transparent text-stone font-medium'
                }`}
              >
                {item.mobileLabel}
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
};
