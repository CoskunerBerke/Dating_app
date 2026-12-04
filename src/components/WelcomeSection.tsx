import React from 'react';
import { ArrowRight, Check } from 'lucide-react';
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
  const steps = [
    {
      title: 'Kırmızı çizgini baştan çiz',
      desc: 'İlişki beklentin, alışkanlıkların, yaşam tarzın ve sınırlarını ilk gün netleştir. Anlaşamayacağın profiller karşına hiç çıkmaz.',
    },
    {
      title: 'Kaydırmak yok, net uyum var',
      desc: 'Yalnızca fotoğraf değil; 9 sorudaki duruşuna ve ortak ilgi alanlarına göre sıralanan gerçek adaylar.',
    },
    {
      title: 'Karşılıklı onay olmadan iletişim açılmaz',
      desc: 'WhatsApp, Instagram veya e-posta — seçtiğin tek iletişim kanalı yalnızca iki taraf da onay verdiğinde paylaşılır.',
    },
  ];

  return (
    <div className="min-h-screen bg-white text-[#111113] flex flex-col animate-section-enter">
      {/* Sade Beyaz Üst Menü */}
      <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md border-b border-neutral-200/80">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <BuDevirLogo size="sm" className="sm:hidden shrink-0" />
          <BuDevirLogo size="md" className="hidden sm:inline-flex shrink-0" />

          <nav
            aria-label="Sayfa bölümleri"
            className="hidden md:flex items-center gap-8 text-sm font-medium text-neutral-600"
          >
            <a
              href="#nasil-calisir"
              className="hover:text-[#111113] transition-colors whitespace-nowrap"
            >
              Nasıl Çalışır?
            </a>
            <a
              href="#neden-budevir"
              className="hover:text-[#111113] transition-colors whitespace-nowrap"
            >
              Neden BuDevir?
            </a>
            <button
              type="button"
              onClick={onOpenKvkkModal}
              className="hover:text-[#111113] transition-colors whitespace-nowrap"
            >
              Gizlilik
            </button>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onStartLogin}
              className="px-2.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold text-[#111113] hover:bg-neutral-100 whitespace-nowrap shrink-0 transition-colors"
            >
              Giriş Yap
            </button>
            <button
              type="button"
              onClick={onStartRegister}
              className="px-3 sm:px-4 py-2 rounded-lg bg-[#B91C3C] hover:bg-[#9F1239] text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              Üye Ol
            </button>
          </div>
        </div>
      </header>

      {/* Ana Hero: Bölünmüş Gerçek Fotoğraflı Tanışma Ekranı */}
      <main className="flex-1">
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-16 sm:pt-14 sm:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Sol: Net Tipografi & Aksiyon */}
            <div className="lg:col-span-6 space-y-6">
              <p className="text-sm font-semibold text-[#B91C3C]">
                Bu devirde bulmak zor.
              </p>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-[56px] font-extrabold tracking-[-0.035em] text-[#111113] leading-[1.06]">
                Bu devirde iyi bir insan bulmak zor.
              </h1>

              <p className="text-base sm:text-lg text-neutral-600 leading-relaxed max-w-xl">
                Haftalarca konuşup en temel konularda anlaşamadığını sonradan fark etmek yorucu. 9 net soruda kırmızı çizgilerini baştan koy; yalnızca gerçekten uyuştuğun insanlarla tanış.
              </p>

              <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <button
                  type="button"
                  onClick={onStartRegister}
                  className="py-3.5 px-7 rounded-xl bg-[#B91C3C] hover:bg-[#9F1239] text-white text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-sm transition-colors"
                >
                  <span>Yeni Üyelik Oluştur</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={onStartLogin}
                  className="py-3.5 px-6 rounded-xl bg-neutral-100 hover:bg-neutral-200/80 text-[#111113] text-sm sm:text-base font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors"
                >
                  Zaten Üyeyim, Giriş Yap
                </button>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-neutral-500">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-[#047857] shrink-0" />
                  <span>E-posta doğrulamalı üyelik</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-[#047857] shrink-0" />
                  <span>Karşılıklı onayla iletişim</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-[#047857] shrink-0" />
                  <span>İstediğin an hesap silme</span>
                </span>
              </div>
            </div>

            {/* Sağ: İstanbul Gerçek Yaşam Fotoğrafı + Uyum Kartı Önizlemesi */}
            <div className="lg:col-span-6">
              <div className="relative rounded-3xl overflow-hidden bg-neutral-100 aspect-[4/5] max-h-[560px] w-full shadow-[0_20px_50px_rgba(17,17,19,0.10)]">
                <img
                  src="/hero-istanbul.jpg"
                  alt="İstanbul'da bir kafede sohbet eden iki kişi"
                  className="w-full h-full object-cover object-top"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />

                {/* Gerçek Uygulama Uyum Kartı Önizlemesi */}
                <div className="absolute left-4 right-4 bottom-4 sm:left-6 sm:right-6 sm:bottom-6 bg-white/95 backdrop-blur-md rounded-2xl p-4 sm:p-5 shadow-lg border border-white/80">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-display text-base sm:text-lg font-bold text-[#111113]">
                        Zeynep, 27
                      </div>
                      <div className="text-xs text-neutral-500 mt-0.5">
                        İstanbul · 9 soruda yaşam ritmi ve beklenti örtüşüyor
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-display text-xl sm:text-2xl font-extrabold text-[#B91C3C] leading-none block">
                        %92
                      </span>
                      <span className="text-[11px] font-medium text-neutral-500">
                        uyum
                      </span>
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-neutral-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
                    <span>Ortak ilgi: Kahve, Sinema, Seyahat</span>
                    <span className="font-semibold text-[#047857]">
                      Kırmızı çizgi uyumlu
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Bölüm 2: Nasıl Çalışır? (Fotoğraflı Doğal Anlatım) */}
        <section
          id="nasil-calisir"
          className="scroll-mt-16 bg-[#F7F7F9] border-y border-neutral-200/80 py-16 sm:py-24"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
              <div className="lg:col-span-6 order-2 lg:order-1">
                <div className="rounded-3xl overflow-hidden bg-neutral-200 aspect-[4/3] w-full shadow-[0_14px_36px_rgba(17,17,19,0.08)]">
                  <img
                    src="/vibe-bosphorus.jpg"
                    alt="İstanbul sahilinde gün batımında yürüyen iki kişi"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>

              <div className="lg:col-span-6 order-1 lg:order-2 space-y-7">
                <div className="space-y-3">
                  <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-[-0.03em] text-[#111113] leading-tight">
                    Doğru kişiyle tanışmak tesadüfe kalmasın.
                  </h2>
                  <p className="text-sm sm:text-base text-neutral-600 leading-relaxed">
                    Her soruda “Bahsetmek İstemiyorum” seçeneği her zaman açıktır; karşılıklı eşleşme olduğunda bu şeffafça paylaşılır.
                  </p>
                </div>

                <div className="space-y-5">
                  {steps.map((item, idx) => (
                    <div
                      key={item.title}
                      className="flex items-start gap-4 bg-white rounded-2xl p-5 border border-neutral-200/80"
                    >
                      <span className="w-8 h-8 rounded-full bg-[#FFF1F2] text-[#B91C3C] font-display text-sm font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <div className="space-y-1">
                        <h3 className="font-display text-base font-bold text-[#111113]">
                          {item.title}
                        </h3>
                        <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                          {item.desc}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Bölüm 3: Net Kapanış Çağrısı */}
        <section id="neden-budevir" className="scroll-mt-16 py-16 sm:py-24 px-4 sm:px-6 bg-white">
          <div className="max-w-5xl mx-auto rounded-3xl bg-[#111113] text-white px-6 py-12 sm:px-12 sm:py-16 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
            <div className="space-y-3 max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#FB7185]">
                BuDevir · 18+
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-[-0.03em] leading-tight">
                Bu devirde bulmak zor, ama doğru yerden başlamak kolay.
              </h2>
              <p className="text-sm sm:text-base text-neutral-300 leading-relaxed">
                Profilini birkaç dakikada oluştur, 9 soruyu yanıtla ve kriterlerine gerçekten uyan insanlarla tanış.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto shrink-0">
              <button
                type="button"
                onClick={onStartRegister}
                className="py-3.5 px-7 rounded-xl bg-white hover:bg-neutral-100 text-[#111113] text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
              >
                <span>Hemen Üye Ol</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={onStartLogin}
                className="py-3.5 px-6 rounded-xl border border-white/25 hover:bg-white/10 text-white text-sm font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors"
              >
                Giriş Yap
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Minimal Alt Bilgi */}
      <footer className="border-t border-neutral-200 bg-white py-6">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-neutral-500">
          <div className="flex flex-wrap items-center gap-3">
            <BuDevirLogo size="sm" />
            <span className="text-neutral-300">|</span>
            <span className="font-medium text-neutral-700">
              Bu devirde bulmak zor.
            </span>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onOpenKvkkModal}
              className="text-neutral-700 hover:text-[#B91C3C] font-semibold transition-colors"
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
