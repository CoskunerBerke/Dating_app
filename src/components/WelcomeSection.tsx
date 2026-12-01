import React from 'react';
import { ArrowRight } from 'lucide-react';
import { BuDevirLogo } from './BuDevirLogo';

interface WelcomeSectionProps {
  onStartRegister: () => void;
  onStartLogin: () => void;
  onOpenKvkkModal: () => void;
}

export const WelcomeSection: React.FC<WelcomeSectionProps> = ({
  onStartRegister,
  onStartLogin,
  onOpenKvkkModal,
}) => {
  const pillars = [
    {
      num: '01',
      title: '9 Net Soru ve Kırmızı Çizgiler',
      desc: 'İnanç, yaşam tarzı ve ilişki sınırlarını baştan netleştir; kırmızı çizgilerinle uyuşmayan profilleri hiç görme.',
    },
    {
      num: '02',
      title: 'Karşılıklı Onayla İletişim',
      desc: 'Seçtiğin tek iletişim kanalı (WhatsApp, Instagram veya E-posta) yalnızca iki taraf da onay verdiğinde açılır.',
    },
    {
      num: '03',
      title: 'Kontrol Tamamen Sende',
      desc: 'İstemediğin sorularda “Bahsetmek İstemiyorum” seçeneğini kullanabilir, hesabını dilediğin an tek tıkla silebilirsin.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#141413] flex flex-col justify-between animate-section-enter">
      <header className="w-full border-b border-[#E2DDD3] bg-[#F7F5F0]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <BuDevirLogo size="md" />
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onStartLogin}
              className="px-3.5 py-2 rounded-md border border-[#141413] text-[#141413] hover:bg-[#141413] hover:text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              Giriş Yap
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-20 flex flex-col justify-center">
        <div className="space-y-10">
          {/* Editoryal Ana Başlık & Aksiyonlar */}
          <div className="space-y-5 max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#1B4D3E]">
              BuDevir · Bu devirde bulmak zor.
            </p>
            <h1 className="font-serif text-4xl sm:text-5xl font-bold tracking-tight text-[#141413] leading-[1.1]">
              Bu devirde iyi bir insan bulmak zor.
            </h1>
            <p className="text-sm sm:text-base text-[#524D46] leading-relaxed">
              Değerlerinle uyumlu, güvenilir birini bulmak da tanımak da zor. 9 net soru ve kırmızı çizgi filtresiyle baştan uyuşmadığın profilleri ele; yalnızca temel çizginde buluştuğun kişilerle tanış.
            </p>

            <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={onStartRegister}
                className="py-3.5 px-6 rounded-md bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
              >
                <span>Yeni Üyelik Oluştur</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={onStartLogin}
                className="py-3.5 px-6 rounded-md border border-[#141413] bg-transparent text-[#141413] hover:bg-[#141413] hover:text-white text-sm font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors"
              >
                Zaten Üyeyim — Giriş Yap
              </button>
            </div>
          </div>

          {/* 01-03 Sade Mimari İlkeler */}
          <div className="grid grid-cols-1 md:grid-cols-3 border-t border-[#DED8CC] pt-8 gap-6 md:gap-8">
            {pillars.map((item) => (
              <div key={item.num} className="space-y-2">
                <span className="font-mono text-xs font-semibold text-[#1B4D3E] block">
                  {item.num}
                </span>
                <h2 className="text-sm font-semibold text-[#141413]">
                  {item.title}
                </h2>
                <p className="text-xs text-[#5C574F] leading-relaxed">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </main>

      <footer className="border-t border-[#E2DDD3] bg-[#F7F5F0] py-5">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B665D]">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-serif font-bold text-sm text-[#141413]">
              BuDevir
            </span>
            <span>·</span>
            <span className="font-medium text-[#433F39]">
              Bu devirde bulmak zor.
            </span>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onOpenKvkkModal}
              className="text-[#1B4D3E] font-semibold hover:underline"
            >
              KVKK ve Gizlilik
            </button>
            <span>budevir.com · 18+</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
