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
  const editorialNotes = [
    {
      num: '01',
      title: 'Kırmızı çizgini baştan koy',
      desc: 'İlişki beklentini, alışkanlıklarını ve vazgeçilmez sınırlarını en başta belirt. Temel konularda uyuşmayan profiller karşına çıkmaz.',
    },
    {
      num: '02',
      title: 'Dokuz soruda gerçek uyum',
      desc: 'Kaydırma yorgunluğu olmadan; yaşam ritmin, iletişim tarzın ve hayata bakışın üzerinden ortak noktalarınızı gör.',
    },
    {
      num: '03',
      title: 'İkiniz de isterseniz iletişim açılır',
      desc: 'WhatsApp, Instagram ya da e-posta — seçtiğin tek iletişim kanalı yalnızca iki taraf da tanışmak istediğinde paylaşılır.',
    },
  ];

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col animate-section-enter">
      {/* Üst Menü */}
      <header className="sticky top-0 z-40 w-full bg-paper border-b border-hairline">
        <div className="max-w-5xl mx-auto px-4 sm:px-8 h-[68px] sm:h-[72px] flex items-center justify-between gap-2 sm:gap-4">
          <BuDevirLogo size="sm" className="sm:hidden shrink-0" />
          <BuDevirLogo size="md" className="hidden sm:inline-flex shrink-0" />

          <nav
            aria-label="Sayfa bölümleri"
            className="hidden md:flex items-center gap-8 text-sm font-medium text-stone"
          >
            <a
              href="#nasil-tanisiyoruz"
              className="hover:text-ink transition-colors whitespace-nowrap"
            >
              Nasıl çalışır?
            </a>
            <button
              type="button"
              onClick={onOpenKvkkModal}
              className="hover:text-ink transition-colors whitespace-nowrap"
            >
              Gizlilik
            </button>
          </nav>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            <button
              type="button"
              onClick={onStartLogin}
              className="text-[13px] sm:text-sm font-medium text-ink hover:text-cherry whitespace-nowrap shrink-0 transition-colors py-2 px-1"
            >
              Giriş yap
            </button>
            <button
              type="button"
              onClick={onStartRegister}
              className="px-3 sm:px-4 py-2 sm:py-2.5 rounded-md bg-cherry hover:bg-cherry-hover text-white text-[13px] sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <span className="sm:hidden">Başla</span>
              <span className="hidden sm:inline">Tanışmaya başla</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Editoryal Hero */}
        <section className="max-w-5xl mx-auto px-5 sm:px-8 pt-12 pb-16 sm:pt-16 sm:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-7 space-y-6">
              <h1 className="font-serif font-medium text-[40px] sm:text-[56px] lg:text-[64px] tracking-[-0.025em] text-ink leading-[1.08]">
                Bu devirde
                <br />
                bulmak zor.
              </h1>

              <p className="text-[16px] sm:text-[18px] text-stone leading-[1.65] max-w-xl">
                Birbirinizi tanımaya başlamadan önce, hayattan ne beklediğinizi konuşun. Dokuz soruyla ve kırmızı çizgilerinizle başlayın.
              </p>

              <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-4 sm:gap-6">
                <button
                  type="button"
                  onClick={onStartRegister}
                  className="min-h-[48px] px-7 rounded-md bg-cherry hover:bg-cherry-hover text-white text-[15px] sm:text-base font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
                >
                  <span>Tanışmaya başla</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={onStartLogin}
                  className="min-h-[48px] px-2 text-[15px] sm:text-base font-medium text-ink hover:text-cherry underline underline-offset-4 decoration-hairline hover:decoration-cherry inline-flex items-center justify-center whitespace-nowrap transition-colors"
                >
                  Zaten üyeyim
                </button>
              </div>
            </div>

            {/* Sade İstanbul Fotoğrafı — Üzerinde Hiçbir Yapay Kart Yok */}
            <div className="lg:col-span-5">
              <figure className="space-y-2.5">
                <div className="rounded-lg overflow-hidden border border-hairline bg-surface aspect-[4/5] max-h-[500px] w-full">
                  <img
                    src="/hero-istanbul.jpg"
                    alt="İstanbul'da bir kafede sohbet eden iki kişi"
                    className="w-full h-full object-cover object-top"
                  />
                </div>
                <figcaption className="text-[13px] text-stone">
                  İstanbul · Fotoğraf yarışı olmadan, samimi ve sakin bir başlangıç.
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* Nasıl Tanışıyoruz — İnce Çizgili Editoryal Anlatım */}
        <section
          id="nasil-tanisiyoruz"
          className="scroll-mt-20 border-t border-hairline py-16 sm:py-24"
        >
          <div className="max-w-5xl mx-auto px-5 sm:px-8">
            <div className="max-w-2xl space-y-3">
              <h2 className="font-serif font-medium text-[28px] sm:text-[36px] text-ink leading-[1.2] tracking-[-0.015em]">
                Nasıl tanışıyoruz?
              </h2>
              <p className="text-base text-stone leading-[1.65]">
                Haftalarca konuşup en temel konularda anlaşamadığını sonradan fark etmek yorucu. Her soruda “Bahsetmek istemiyorum” seçeneği açıktır; karşılıklı eşleşme olduğunda bu tercih şeffafça paylaşılır.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 sm:gap-10 mt-12">
              {editorialNotes.map((item) => (
                <div
                  key={item.num}
                  className="border-t border-hairline pt-6 space-y-2.5"
                >
                  <span className="font-serif text-sm font-medium text-cherry block">
                    {item.num}
                  </span>
                  <h3 className="font-serif font-medium text-[20px] text-ink leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-[15px] text-stone leading-[1.65]">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Sakin İstanbul Kapanış Bölümü */}
        <section className="border-t border-hairline bg-surface py-16 sm:py-24">
          <div className="max-w-5xl mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-6">
              <div className="rounded-lg overflow-hidden border border-hairline bg-paper aspect-[4/3] w-full">
                <img
                  src="/vibe-bosphorus.jpg"
                  alt="İstanbul sahilinde gün batımında yürüyen iki kişi"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-6 space-y-5">
              <h2 className="font-serif font-medium text-[28px] sm:text-[36px] text-ink leading-[1.2] tracking-[-0.015em]">
                Doğru yerden başlamak daha sakin.
              </h2>
              <p className="text-base text-stone leading-[1.65]">
                Profilini birkaç dakikada oluştur, dokuz soruyu kendi temponda yanıtla. E-posta doğrulamasıyla tekil üyelik, karşılıklı onayla açılan iletişim ve dilediğin an kalıcı hesap silme hakkı her zaman elinde.
              </p>
              <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-4 sm:gap-6">
                <button
                  type="button"
                  onClick={onStartRegister}
                  className="min-h-[48px] px-7 rounded-md bg-cherry hover:bg-cherry-hover text-white text-[15px] sm:text-base font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
                >
                  <span>Tanışmaya başla</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={onStartLogin}
                  className="min-h-[48px] px-2 text-[15px] sm:text-base font-medium text-ink hover:text-cherry underline underline-offset-4 decoration-hairline hover:decoration-cherry inline-flex items-center justify-center whitespace-nowrap transition-colors"
                >
                  Zaten üyeyim
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Alt Bilgi */}
      <footer className="border-t border-hairline bg-paper py-7">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-sm text-stone">
          <div className="flex flex-wrap items-center gap-3">
            <BuDevirLogo size="sm" />
            <span className="text-hairline">·</span>
            <span>Bu devirde bulmak zor.</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={onOpenKvkkModal}
              className="text-ink hover:text-cherry underline underline-offset-4 decoration-hairline hover:decoration-cherry transition-colors"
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
