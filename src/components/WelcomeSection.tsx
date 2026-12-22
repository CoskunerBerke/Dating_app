import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { BuDevirLogo } from './BuDevirLogo';

interface WelcomeSectionProps {
  onStartRegister: () => void;
  onStartLogin: () => void;
  onOpenKvkkModal: () => void;
}

const PREVIEW_RHYTHMS = [
  {
    id: 'sakin',
    label: 'Evde sakinlik, kahve ve baş başa yürüyüş',
    note: 'Sakin akşamları ve derin sohbeti seven profiller öne çıkarılır.',
  },
  {
    id: 'sehir',
    label: 'Yeni kafeler, sergiler ve akşam şehir gezisi',
    note: 'Şehrin ritmini ve birlikte yeni yerler keşfetmeyi sevenlerle eşleşirsin.',
  },
  {
    id: 'doga',
    label: 'Hafta sonu şehirden kaçış, sahil veya doğa rotası',
    note: 'Hafta sonunu açık havada ve yolda geçirmeyi seven adaylar üst sıraya gelir.',
  },
] as const;

const PREVIEW_BOUNDARIES = [
  {
    id: 'sigara',
    label: 'Düzenli sigara kullanımı',
    effect: 'Düzenli sigara kullanan profiller havuzunda hiç görünmez.',
  },
  {
    id: 'gece',
    label: 'Yoğun gece hayatı ve alkol',
    effect: 'Gece hayatı odaklı profiller iki yönlü olarak baştan elenir.',
  },
  {
    id: 'niyet',
    label: 'Yalnızca arkadaşlık veya sohbet arayanlar',
    effect: 'Yalnızca arkadaşlık veya sohbet arayan profiller karşına çıkmadan filtrelenir.',
  },
] as const;

export const WelcomeSection: React.FC<WelcomeSectionProps> = ({
  onStartRegister,
  onStartLogin,
  onOpenKvkkModal,
}) => {
  const [selectedRhythmId, setSelectedRhythmId] = useState<string>('sakin');
  const [selectedBoundaryId, setSelectedBoundaryId] = useState<string>('sigara');

  const activeRhythm =
    PREVIEW_RHYTHMS.find((r) => r.id === selectedRhythmId) || PREVIEW_RHYTHMS[0];
  const activeBoundary =
    PREVIEW_BOUNDARIES.find((b) => b.id === selectedBoundaryId) ||
    PREVIEW_BOUNDARIES[0];

  const chapters = [
    {
      num: '01',
      title: 'Kırmızı çizgini ilk günden koy',
      desc: 'İlişki beklentini, alışkanlıklarını ve vazgeçilmez sınırlarını en başta belirt. Temel konularda uyuşmayan profiller iki yönlü olarak elenir; zaman kaybetmezsin.',
    },
    {
      num: '02',
      title: 'Kaydırma yorgunluğu değil, dokuz net soru',
      desc: 'Saniyelik fotoğraf yarışı yerine; yaşam ritmin, iletişim dilin, sosyal enerjin ve hayata bakışın üzerinden gerçek ortak zeminini gör.',
    },
    {
      num: '03',
      title: 'İkiniz de isterseniz iletişim açılır',
      desc: 'WhatsApp, Instagram ya da e-posta — seçtiğin tek iletişim kanalı yalnızca iki taraf da karşılıklı tanışmak istediğinde paylaşılır.',
    },
  ];

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col animate-section-enter">
      {/* Koyu Espresso Üst Menü — İki Halka Logomuzla */}
      <header className="sticky top-0 z-40 w-full bg-noir border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-[68px] sm:h-[74px] flex items-center justify-between gap-2 sm:gap-4">
          <BuDevirLogo size="sm" inverted className="sm:hidden shrink-0" />
          <BuDevirLogo size="md" inverted className="hidden sm:inline-flex shrink-0" />

          <nav
            aria-label="Sayfa bölümleri"
            className="hidden md:flex items-center gap-8 text-sm font-medium text-[#C5BCB3]"
          >
            <a
              href="#kirmizi-cizgi-dene"
              className="hover:text-[#F7F3EC] transition-colors whitespace-nowrap"
            >
              9 Sorudan Kesit
            </a>
            <a
              href="#nasil-tanisiyoruz"
              className="hover:text-[#F7F3EC] transition-colors whitespace-nowrap"
            >
              Nasıl işler?
            </a>
            <button
              type="button"
              onClick={onOpenKvkkModal}
              className="hover:text-[#F7F3EC] transition-colors whitespace-nowrap"
            >
              Gizlilik
            </button>
          </nav>

          <div className="flex items-center gap-2.5 sm:gap-5 shrink-0">
            <button
              type="button"
              onClick={onStartLogin}
              className="text-[13px] sm:text-sm font-medium text-[#EAE3D9] hover:text-white whitespace-nowrap shrink-0 transition-colors py-2 px-1"
            >
              Giriş yap
            </button>
            <button
              type="button"
              onClick={onStartRegister}
              className="px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-md bg-cherry hover:bg-cherry-hover text-white text-[13px] sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <span className="sm:hidden">Başla</span>
              <span className="hidden sm:inline">Tanışmaya başla</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Bölüm 1: Sinematik Koyu İstanbul Hero */}
        <section className="bg-noir text-[#F7F3EC] relative overflow-hidden">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-12 pb-16 sm:pt-16 sm:pb-24 lg:pt-20 lg:pb-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
              {/* Sol: Güçlü Editoryal Tipografi & Çağrı */}
              <div className="lg:col-span-7 space-y-7">
                <p className="text-sm font-medium text-champagne tracking-[0.04em]">
                  İstanbul · 18+ · Sakin ve net tanışma
                </p>

                <h1 className="font-serif font-medium text-[42px] sm:text-[58px] lg:text-[68px] tracking-[-0.025em] text-[#F7F3EC] leading-[1.06]">
                  Bu devirde
                  <br />
                  <em className="italic font-normal text-[#E5A0AA]">iyi birini</em>{' '}
                  bulmak zor.
                </h1>

                <p className="text-[16px] sm:text-[18px] text-[#C8BFB5] leading-[1.7] max-w-xl">
                  Haftalarca mesajlaşıp en temel konuda anlaşamadığını sonradan fark etmek yorucu. Dokuz soruda duruşunu ve kırmızı çizgini en baştan koy; yalnızca seninle aynı ritimdeki insanlarla tanış.
                </p>

                <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 sm:gap-5">
                  <button
                    type="button"
                    onClick={onStartRegister}
                    className="min-h-[52px] px-8 rounded-md bg-cherry hover:bg-cherry-hover text-white text-[15px] sm:text-base font-semibold inline-flex items-center justify-center gap-2.5 whitespace-nowrap transition-colors"
                  >
                    <span>Tanışmaya başla</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={onStartLogin}
                    className="min-h-[52px] px-6 rounded-md border border-white/25 hover:border-white/55 text-[#F7F3EC] hover:bg-white/5 text-[15px] sm:text-base font-medium inline-flex items-center justify-center whitespace-nowrap transition-colors"
                  >
                    Zaten üyeyim
                  </button>
                </div>

                {/* Mimari Alt Şerit — Yapay Tikler Yerine Net Ürün Gerçekleri */}
                <div className="pt-7 mt-2 border-t border-white/10 grid grid-cols-3 gap-3 sm:gap-8 max-w-lg">
                  <div className="min-w-0">
                    <span className="font-serif text-[18px] sm:text-[26px] text-[#F7F3EC] block leading-none">
                      09
                    </span>
                    <span className="text-[12px] sm:text-[13px] text-[#A89F95] mt-1.5 block leading-snug">
                      Derinlikli soru
                    </span>
                  </div>
                  <div className="min-w-0 border-l border-white/10 pl-3 sm:pl-6">
                    <span className="font-serif text-[18px] sm:text-[26px] text-[#F7F3EC] block leading-none">
                      2 yönlü
                    </span>
                    <span className="text-[12px] sm:text-[13px] text-[#A89F95] mt-1.5 block leading-snug">
                      Kırmızı çizgi filtresi
                    </span>
                  </div>
                  <div className="min-w-0 border-l border-white/10 pl-3 sm:pl-6">
                    <span className="font-serif text-[18px] sm:text-[26px] text-[#F7F3EC] block leading-none">
                      Karşılıklı
                    </span>
                    <span className="text-[12px] sm:text-[13px] text-[#A89F95] mt-1.5 block leading-snug">
                      Onayla iletişim
                    </span>
                  </div>
                </div>
              </div>

              {/* Sağ: Çerçeveli Sinematik İstanbul Portresi — Sıfır Sahte Arayüz Kartı */}
              <div className="lg:col-span-5">
                <figure className="space-y-3">
                  <div className="relative rounded-lg overflow-hidden border border-white/15 bg-[#1F1B19] aspect-[4/5] max-h-[540px] w-full">
                    <img
                      src="/hero-istanbul.jpg"
                      alt="İstanbul'da bir kafede sohbet eden iki kişi"
                      fetchPriority="high"
                      decoding="async"
                      className="w-full h-full object-cover object-top"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-noir/65 via-noir/15 to-transparent" />
                  </div>
                  <figcaption className="text-[13px] text-[#A89F95] flex items-center justify-between gap-2">
                    <span>İstanbul · Bir akşam kahvesi kadar sade ve gerçek.</span>
                  </figcaption>
                </figure>
              </div>
            </div>
          </div>
        </section>

        {/* Bölüm 2: İnteraktif Merak Alanı — "9 Sorudan Bir Kesit" */}
        <section
          id="kirmizi-cizgi-dene"
          className="scroll-mt-20 bg-paper border-b border-hairline py-16 sm:py-24"
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="max-w-2xl space-y-3 mb-10 sm:mb-12">
              <p className="text-sm font-medium text-cherry">
                Üye olmadan önce nasıl işlediğini gör
              </p>
              <h2 className="font-serif font-medium text-[30px] sm:text-[40px] text-ink leading-[1.15] tracking-[-0.02em]">
                Dokuz sorudan küçük bir kesit.
              </h2>
              <p className="text-base text-stone leading-[1.7]">
                Bir seçeneğe ve bir kırmızı çizgiye dokun; BuDevir’in aday listeni senin için nasıl süzdüğünü anında gör.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
              {/* Sol: Gerçek Tıklanabilir Örnek Seçimler */}
              <div className="lg:col-span-7 space-y-8">
                <div className="space-y-3">
                  <h3 className="font-serif text-[20px] font-medium text-ink">
                    1. Hafta sonu seni en çok hangisi mutlu eder?
                  </h3>
                  <div className="divide-y divide-hairline border-y border-hairline bg-elevated rounded-lg overflow-hidden">
                    {PREVIEW_RHYTHMS.map((opt) => {
                      const active = selectedRhythmId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedRhythmId(opt.id)}
                          className={`w-full text-left px-5 py-4 flex items-center gap-3.5 transition-colors ${
                            active
                              ? 'bg-cherry-soft text-ink font-medium'
                              : 'hover:bg-surface/70 text-ink'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                              active ? 'border-cherry bg-cherry' : 'border-stone/70'
                            }`}
                          >
                            {active && (
                              <span className="w-1.5 h-1.5 rounded-full bg-white" />
                            )}
                          </span>
                          <span className="text-[15px] leading-snug">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="font-serif text-[20px] font-medium text-ink">
                    2. Karşı tarafta kesinlikle istemediğin hangisi?
                  </h3>
                  <div className="flex flex-wrap gap-2.5">
                    {PREVIEW_BOUNDARIES.map((b) => {
                      const active = selectedBoundaryId === b.id;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedBoundaryId(b.id)}
                          className={`min-h-[44px] px-4 py-2.5 rounded-md border text-sm font-medium transition-colors ${
                            active
                              ? 'border-cherry bg-cherry text-white'
                              : 'border-hairline bg-elevated text-ink hover:border-ink'
                          }`}
                        >
                          {b.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Sağ: Canlı Editoryal Kesişim Özeti */}
              <div className="lg:col-span-5 bg-elevated border border-hairline rounded-lg p-6 sm:p-8 space-y-6">
                <div className="flex items-center justify-between gap-3 border-b border-hairline pb-4">
                  <span className="font-serif text-lg font-medium text-ink">
                    Senin için nasıl çalışır?
                  </span>
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 44 28"
                    fill="none"
                    className="w-8 h-5 shrink-0"
                    aria-hidden="true"
                  >
                    <circle cx="15" cy="14" r="10.2" stroke="#181513" strokeWidth="2.6" />
                    <circle cx="29" cy="14" r="10.2" stroke="#A62038" strokeWidth="2.6" />
                    <path
                      d="M22 5.7C24.8 7.7 26.5 10.6 26.5 14C26.5 17.4 24.8 20.3 22 22.3C19.2 20.3 17.5 17.4 17.5 14C17.5 10.6 19.2 7.7 22 5.7Z"
                      fill="#A62038"
                    />
                  </svg>
                </div>

                <div className="space-y-4" aria-live="polite" aria-atomic="true">
                  <div className="border-l-2 border-ink pl-4 space-y-1">
                    <span className="text-[13px] font-medium text-stone block">
                      Yaşam ritmin
                    </span>
                    <p className="text-[15px] text-ink leading-relaxed">
                      {activeRhythm.note}
                    </p>
                  </div>

                  <div className="border-l-2 border-cherry pl-4 space-y-1">
                    <span className="text-[13px] font-medium text-cherry block">
                      Kırmızı çizgi filtren
                    </span>
                    <p className="text-[15px] text-ink leading-relaxed">
                      {activeBoundary.effect}
                    </p>
                  </div>
                </div>

                <p className="text-sm text-stone leading-relaxed pt-2 border-t border-hairline">
                  Üstelik her soruda <strong className="font-medium text-ink">“Bahsetmek istemiyorum”</strong> seçeneği açıktır; karşılıklı eşleşme olduğunda bu tercih şeffafça paylaşılır.
                </p>

                <button
                  type="button"
                  onClick={onStartRegister}
                  className="w-full min-h-[48px] px-6 rounded-md bg-cherry hover:bg-cherry-hover text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>9 sorunun tamamını yanıtla</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Bölüm 3: Sıcak Taş Zemin — Boğaz Fotoğrafı & 3 Editoryal İlke */}
        <section
          id="nasil-tanisiyoruz"
          className="scroll-mt-20 bg-surface py-16 sm:py-24"
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-6">
              <figure className="space-y-3">
                <div className="rounded-lg overflow-hidden border border-hairline bg-paper aspect-[4/3] w-full">
                  <img
                    src="/vibe-bosphorus.jpg"
                    alt="İstanbul sahilinde gün batımında yürüyen iki kişi"
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                </div>
                <figcaption className="text-[13px] text-stone">
                  Boğaz hattında gün batımı · Gerçek tanışmalar aceleye gelmez.
                </figcaption>
              </figure>
            </div>

            <div className="lg:col-span-6 space-y-8">
              <div className="space-y-3">
                <h2 className="font-serif font-medium text-[30px] sm:text-[38px] text-ink leading-[1.18] tracking-[-0.015em]">
                  Neden BuDevir?
                </h2>
                <p className="text-base text-stone leading-[1.7]">
                  Reklam yok, takip çerezi yok, bitmeyen kaydırma döngüsü yok. Yalnızca birbirini gerçekten tanımak isteyen insanlar için sade bir kesişim alanı.
                </p>
              </div>

              <div className="divide-y divide-hairline border-t border-hairline">
                {chapters.map((item) => (
                  <div
                    key={item.num}
                    className="py-5 flex items-start gap-4 sm:gap-5"
                  >
                    <span className="font-serif text-base font-semibold text-cherry pt-0.5 shrink-0">
                      {item.num}
                    </span>
                    <div className="space-y-1.5">
                      <h3 className="font-serif font-medium text-[20px] text-ink leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-[15px] text-stone leading-[1.65]">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Bölüm 4: Tam Genişlik Koyu Espresso Kapanış Daveti */}
        <section className="bg-noir text-[#F7F3EC] border-t border-white/10 py-16 sm:py-24">
          <div className="max-w-3xl mx-auto px-5 sm:px-8 text-center space-y-6">
            <div className="flex justify-center">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 44 28"
                fill="none"
                className="w-11 h-7"
                aria-hidden="true"
              >
                <circle cx="15" cy="14" r="10.2" stroke="#F7F3EC" strokeWidth="2.4" />
                <circle cx="29" cy="14" r="10.2" stroke="#D1435B" strokeWidth="2.4" />
                <path
                  d="M22 5.7C24.8 7.7 26.5 10.6 26.5 14C26.5 17.4 24.8 20.3 22 22.3C19.2 20.3 17.5 17.4 17.5 14C17.5 10.6 19.2 7.7 22 5.7Z"
                  fill="#D1435B"
                />
              </svg>
            </div>

            <h2 className="font-serif font-medium text-[32px] sm:text-[44px] leading-[1.12] tracking-[-0.02em] text-[#F7F3EC]">
              Doğru kişiyle tanışmak
              <br />
              <em className="italic font-normal text-[#E5A0AA]">tesadüfe</em> kalmasın.
            </h2>

            <p className="text-base text-[#C8BFB5] leading-[1.7] max-w-xl mx-auto">
              Profilini birkaç dakikada oluştur, dokuz soruyu kendi temponda yanıtla. E-posta doğrulamalı tekil üyelik ve dilediğin an kalıcı hesap silme hakkı her zaman elinde.
            </p>

            <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3.5 sm:gap-5">
              <button
                type="button"
                onClick={onStartRegister}
                className="min-h-[52px] px-8 rounded-md bg-cherry hover:bg-cherry-hover text-white text-[15px] sm:text-base font-semibold inline-flex items-center justify-center gap-2.5 whitespace-nowrap transition-colors"
              >
                <span>Tanışmaya başla</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={onStartLogin}
                className="min-h-[52px] px-6 rounded-md border border-white/25 hover:border-white/55 text-[#F7F3EC] hover:bg-white/5 text-[15px] sm:text-base font-medium inline-flex items-center justify-center whitespace-nowrap transition-colors"
              >
                Zaten üyeyim
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Koyu Alt Bilgi */}
      <footer className="border-t border-white/10 bg-noir py-7">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm text-[#A89F95]">
          <div className="flex flex-wrap items-center gap-3">
            <BuDevirLogo size="sm" inverted />
            <span className="text-white/20">·</span>
            <span>Bu devirde bulmak zor.</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={onOpenKvkkModal}
              className="text-[#EAE3D9] hover:text-white underline underline-offset-4 decoration-white/25 hover:decoration-white transition-colors"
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
