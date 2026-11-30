import React from 'react';
import { Lock, CheckCircle2, Shield, RotateCcw } from 'lucide-react';

interface NavbarProps {
  activeSection: 'kayit' | 'sorular' | 'sabika' | 'eslesmeler';
  onNavigate: (section: 'kayit' | 'sorular' | 'sabika' | 'eslesmeler') => void;
  onOpenKvkkModal: () => void;
  onResetSession: () => void;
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
  onResetSession,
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
    unlocked: boolean;
    completed: boolean;
  }[] = [
    {
      id: 'kayit',
      stepNum: '1',
      label: 'Kayıt Ol',
      unlocked: true,
      completed: registrationCompleted,
    },
    {
      id: 'sorular',
      stepNum: '2',
      label: `9 Soru (${completedQuestionsCount}/${totalQuestionsCount})`,
      unlocked: registrationCompleted,
      completed: questionnaireCompleted,
    },
    {
      id: 'sabika',
      stepNum: '3',
      label: 'Adli Sicil',
      unlocked: registrationCompleted && questionnaireCompleted,
      completed: criminalStepCompleted,
    },
    {
      id: 'eslesmeler',
      stepNum: '4',
      label: 'Eşleşmeler',
      unlocked:
        registrationCompleted && questionnaireCompleted && criminalStepCompleted,
      completed: false,
    },
  ];

  return (
    <header className="sticky top-0 z-40 w-full bg-[#FAF8F5]/95 backdrop-blur-md border-b border-zinc-200/80">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Sol: Logo */}
        <button
          type="button"
          onClick={() => onNavigate('kayit')}
          className="flex items-center gap-2.5 shrink-0 group"
        >
          <div className="w-9 h-9 rounded-xl bg-[#0F6E45] text-white flex items-center justify-center font-serif text-base font-bold shadow-sm transition-transform group-hover:scale-[1.03]">
            M
          </div>
          <div className="text-left">
            <span className="font-serif text-lg font-bold tracking-tight text-zinc-900 block leading-none">
              Mizan
            </span>
            <span className="text-[10px] font-medium text-zinc-500 block mt-0.5 whitespace-nowrap">
              Güvenli Tanışma
            </span>
          </div>
        </button>

        {/* Orta: Masaüstü Sıralı Adım Sekmeleri (Önceki adım bitmeden tıklanamaz) */}
        <nav
          aria-label="Uygulama adımları"
          className="hidden md:flex items-center gap-1 bg-zinc-200/65 p-1 rounded-2xl"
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
                    ? 'Bu adıma geçebilmek için önce bir önceki adımı tamamlamalısın.'
                    : `${item.stepNum}. ${item.label}`
                }
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap flex items-center gap-1.5 shrink-0 ${
                  isActive
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : isDisabled
                    ? 'text-zinc-400 opacity-55 cursor-not-allowed select-none'
                    : 'text-zinc-700 hover:text-zinc-900'
                }`}
              >
                {isDisabled ? (
                  <Lock className="w-3 h-3 text-zinc-400 shrink-0" />
                ) : item.completed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#0F6E45] shrink-0" />
                ) : (
                  <span
                    className={`w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${
                      isActive
                        ? 'bg-[#0F6E45] text-white'
                        : 'bg-zinc-300/80 text-zinc-700'
                    }`}
                  >
                    {item.stepNum}
                  </span>
                )}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sağ: KVKK Modal & Güvenli Oturum Sıfırlama */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenKvkkModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-white hover:border-zinc-400 text-zinc-700 text-xs font-semibold whitespace-nowrap transition-colors shrink-0"
          >
            <Shield className="w-3.5 h-3.5 text-[#0F6E45]" />
            <span className="hidden sm:inline">KVKK & TR Kasa</span>
            <span className="sm:hidden">KVKK</span>
          </button>

          {hasAnySessionData && (
            <button
              type="button"
              onClick={onResetSession}
              title="Tüm oturum verilerini tarayıcı belleğinden sil ve sıfırla"
              className="p-2 rounded-xl border border-zinc-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-[#B90E0A] text-zinc-500 transition-colors shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Mobil Sıralı Adım Çubuğu */}
      <div className="flex md:hidden border-t border-zinc-200/80 bg-white px-2 py-1.5 overflow-x-auto gap-1">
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
              className={`flex-1 py-2 px-2.5 rounded-xl text-[11px] font-semibold whitespace-nowrap transition-colors flex items-center justify-center gap-1 shrink-0 ${
                isActive
                  ? 'bg-zinc-900 text-white'
                  : isDisabled
                  ? 'text-zinc-400 opacity-50 cursor-not-allowed select-none bg-zinc-50'
                  : 'text-zinc-700 bg-zinc-50'
              }`}
            >
              {isDisabled ? (
                <Lock className="w-3 h-3 shrink-0" />
              ) : item.completed ? (
                <CheckCircle2 className="w-3 h-3 text-[#0F6E45] shrink-0" />
              ) : null}
              <span>
                {item.stepNum}. {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </header>
  );
};
