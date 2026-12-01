import React, { useState } from 'react';
import { KvkkConsentRecord } from '../types/domain';
import { ArrowRight, Check, ChevronDown, ChevronUp, X } from 'lucide-react';
import { generateSecureId } from '../utils/cryptoVault';
import { BuDevirLogo } from './BuDevirLogo';

interface KvkkConsentSectionProps {
  consent: KvkkConsentRecord;
  onSaveConsent: (updated: KvkkConsentRecord) => void;
  onApproveAndContinue?: (destination: 'register' | 'login') => void;
  onClose?: () => void;
  mode?: 'entry_gate' | 'modal';
}

export const KvkkConsentSection: React.FC<KvkkConsentSectionProps> = ({
  consent,
  onSaveConsent,
  onApproveAndContinue,
  onClose,
  mode = 'entry_gate',
}) => {
  const [c1, setC1] = useState(consent.generalIlluminationAccepted);
  const [c2, setC2] = useState(consent.specialCategoryExplicitConsent);
  const [c3, setC3] = useState(
    consent.zeroRetentionPdfAccepted && consent.trServerTransferAccepted
  );
  const [showFullLegalText, setShowFullLegalText] = useState(mode === 'modal');

  const allChecked = c1 && c2 && c3;

  const commitConsentRecord = (): KvkkConsentRecord => {
    const now = new Date();
    const record: KvkkConsentRecord = {
      generalIlluminationAccepted: true,
      specialCategoryExplicitConsent: true,
      zeroRetentionPdfAccepted: true,
      trServerTransferAccepted: true,
      consentTimestamp: consent.consentTimestamp || now.toLocaleString('tr-TR'),
      consentId:
        consent.consentId ||
        generateSecureId(`KVKK-TR-${now.getFullYear()}`, 4),
    };
    onSaveConsent(record);
    return record;
  };

  const handleContinue = (destination: 'register' | 'login') => {
    if (!allChecked) return;
    commitConsentRecord();
    if (onApproveAndContinue) {
      onApproveAndContinue(destination);
    } else if (onClose) {
      onClose();
    }
  };

  const handleModalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!allChecked) return;
    commitConsentRecord();
    onClose?.();
  };

  const legalItems = [
    {
      num: '01',
      title: 'Türkiye İçi Veri Barındırma (KVKK m.9)',
      body: 'Kimlik ve iletişim bilgilerin yurt dışına aktarılmaz; fiziksel olarak İstanbul’daki veri merkezinde şifreli olarak saklanır. Tarayıcı önbelleğine hiçbir kişisel veri yazılmaz.',
    },
    {
      num: '02',
      title: 'Özel Nitelikli Kişisel Veriler (KVKK m.6)',
      body: '9 soruda kendi iradenle yanıtladığın inanç, mezhep, topluluk, siyasi görüş ve yaşam tarzı tercihlerin kimlik kayıtlarından ayrı tabloda tutulur; yalnızca uyum puanı ve kırmızı çizgi elemesi için işlenir.',
    },
    {
      num: '03',
      title: 'Adli Sicil PDF’i Kaydedilmez',
      body: 'İsteğe bağlı yükleyeceğin e-Devlet Adli Sicil PDF belgesi ve T.C. Kimlik Numarası sunucuya gönderilmez; doğrulama işlemi cihazında yapılıp bellekten anında temizlenir.',
    },
    {
      num: '04',
      title: 'Karşılıklı Onay ve Kalıcı Silme (TCK m.138)',
      body: 'Seçtiğin iletişim kanalı (WhatsApp, Instagram veya E-posta) yalnızca iki taraf da onay verdiğinde açılır. Hesabını ve tüm verilerini dilediğin an tek tıkla kalıcı olarak silebilirsin.',
    },
  ];

  const consentCheckboxes = [
    {
      id: 'kvkk-c1',
      checked: c1,
      onChange: setC1,
      title: 'Aydınlatma Metni, 18+ Üyelik Sözleşmesi ve Türkiye Sunucu Onayı',
      desc: '18 yaşından büyüğüm. 6698 sayılı KVKK Aydınlatma Metni’ni ve Üyelik Sözleşmesi’ni okudum; kişisel verilerimin Türkiye sınırları içindeki sunucularda saklanmasını kabul ediyorum.',
    },
    {
      id: 'kvkk-c2',
      checked: c2,
      onChange: setC2,
      title: 'Özel Nitelikli Kişisel Veri Açık Rızası (KVKK m.6)',
      desc: 'İnanç, mezhep, topluluk, siyasi görüş ve yaşam tarzına ilişkin yanıtlarımın yalnızca uyum hesaplaması ve kırmızı çizgi filtresi amacıyla işlenmesine açık rıza veriyorum.',
    },
    {
      id: 'kvkk-c3',
      checked: c3,
      onChange: setC3,
      title: 'Sıfır PDF Kaydı ve Karşılıklı İletişim Onayı',
      desc: 'İsteğe bağlı e-Devlet Adli Sicil belgemin ham PDF olarak saklanmadan doğrulanmasını ve iletişim bilgilerimin yalnızca karşılıklı onay sonrası açılmasını onaylıyorum.',
    },
  ];

  if (mode === 'modal') {
    return (
      <div
        className="fixed inset-0 z-50 bg-[#141413]/55 backdrop-blur-[2px] flex items-center justify-center p-4 animate-section-enter"
        role="dialog"
        aria-modal="true"
        aria-labelledby="kvkk-modal-title"
      >
        <div className="bg-white rounded-lg border border-[#D8D2C7] w-full max-w-2xl max-h-[90vh] overflow-y-auto">
          <div className="px-6 py-5 border-b border-[#E5E0D6] flex items-start justify-between gap-4 sticky top-0 bg-white z-10">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B665D]">
                6698 Sayılı KVKK
              </p>
              <h2
                id="kvkk-modal-title"
                className="font-serif text-xl sm:text-2xl font-bold text-[#141413] mt-1"
              >
                Aydınlatma Metni ve Açık Rıza
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="p-2 rounded-md border border-[#E2DDD3] text-[#5C574F] hover:text-[#141413] hover:border-[#141413] transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 space-y-6">
            <div className="divide-y divide-[#EBE6DD] border border-[#E5E0D6] rounded-md bg-[#FAF8F4]">
              {legalItems.map((item) => (
                <div key={item.num} className="p-4 flex items-start gap-3.5">
                  <span className="font-mono text-xs font-semibold text-[#1B4D3E] pt-0.5 shrink-0">
                    {item.num}
                  </span>
                  <div className="text-xs leading-relaxed text-[#433F39]">
                    <strong className="text-[#141413] block mb-0.5">
                      {item.title}
                    </strong>
                    {item.body}
                  </div>
                </div>
              ))}
            </div>

            {consent.consentId && (
              <div className="px-4 py-3 rounded-md bg-[#EEF5F1] border border-[#C6DDD1] text-xs text-[#1B4D3E] flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  Onay Kayıt Kodu: <span className="font-mono">{consent.consentId}</span>
                </span>
                {consent.consentTimestamp && (
                  <span className="text-[#3C6E5B]">{consent.consentTimestamp}</span>
                )}
              </div>
            )}

            <form onSubmit={handleModalSubmit} className="space-y-3">
              {consentCheckboxes.map((box) => (
                <label
                  key={box.id}
                  htmlFor={`modal-${box.id}`}
                  className={`flex items-start gap-3 p-3.5 rounded-md border cursor-pointer transition-colors ${
                    box.checked
                      ? 'border-[#1B4D3E] bg-[#F4F9F6]'
                      : 'border-[#E2DDD3] bg-white hover:border-[#B8B1A4]'
                  }`}
                >
                  <input
                    id={`modal-${box.id}`}
                    type="checkbox"
                    checked={box.checked}
                    onChange={(e) => box.onChange(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#1B4D3E] cursor-pointer shrink-0"
                  />
                  <span className="text-xs leading-relaxed text-[#433F39]">
                    <strong className="text-[#141413] block mb-0.5">{box.title}</strong>
                    {box.desc}
                  </span>
                </label>
              ))}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-md border border-[#D4CEC3] text-[#433F39] hover:border-[#141413] text-xs font-semibold transition-colors"
                >
                  Kapat
                </button>
                <button
                  type="submit"
                  disabled={!allChecked}
                  className={`px-5 py-2.5 rounded-md text-xs font-semibold transition-colors ${
                    allChecked
                      ? 'bg-[#1B4D3E] hover:bg-[#143B2F] text-white'
                      : 'bg-[#E5E0D6] text-[#9A9488] cursor-not-allowed'
                  }`}
                >
                  Onayı Güncelle
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // ZORUNLU İLK GİRİŞ KVKK ONAY KAPISI (Herhangi bir kullanıcı verisi girilmeden önce)
  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#141413] flex flex-col justify-between animate-section-enter">
      <header className="w-full border-b border-[#E2DDD3] bg-[#F7F5F0]">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <BuDevirLogo size="md" />
          <span className="text-[11px] font-medium text-[#6B665D] whitespace-nowrap">
            budevir.com · 18+
          </span>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="space-y-8">
          {/* Editoryal Giriş Başlığı */}
          <div className="space-y-3 border-b border-[#E2DDD3] pb-7">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#1B4D3E]">
              Başlamadan Önce · Gizlilik ve Açık Rıza
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-[#141413] leading-[1.15]">
              Değerlerinle uyumlu, güvenli tanışma.
            </h1>
            <p className="text-sm sm:text-[15px] text-[#57524A] leading-relaxed max-w-2xl">
              BuDevir’de telefon doğrulaması, 9 soruda kırmızı çizgi filtresi ve isteğe bağlı e-Devlet adli sicil doğrulamasıyla tanışırsın. Herhangi bir bilgi girmeden önce 6698 sayılı KVKK kapsamındaki kuralları inceleyip onaylaman gerekir.
            </p>
          </div>

          {/* 4 Maddelik Net Özet (Mimari Çizgili Liste) */}
          <div className="bg-white border border-[#E2DDD3] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#EBE6DD] flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[#141413]">
                Verilerin Nasıl Korunur?
              </span>
              <button
                type="button"
                onClick={() => setShowFullLegalText((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4D3E] hover:underline whitespace-nowrap"
              >
                <span>{showFullLegalText ? 'Özeti Gizle' : 'Detayları Oku'}</span>
                {showFullLegalText ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {showFullLegalText ? (
              <div className="divide-y divide-[#EBE6DD]">
                {legalItems.map((item) => (
                  <div key={item.num} className="px-5 py-4 flex items-start gap-4">
                    <span className="font-mono text-xs font-semibold text-[#1B4D3E] pt-0.5 shrink-0">
                      {item.num}
                    </span>
                    <div className="text-xs sm:text-[13px] leading-relaxed text-[#4F4A43]">
                      <strong className="text-[#141413] font-semibold block mb-0.5">
                        {item.title}
                      </strong>
                      {item.body}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#EBE6DD]">
                <div className="p-4 text-xs text-[#4F4A43] leading-relaxed">
                  <strong className="text-[#141413] block mb-0.5">
                    Türkiye Sunucusu & Sıfır PDF Kaydı
                  </strong>
                  Veriler İstanbul’da şifreli tutulur; ham adli sicil PDF’i ve T.C. numarası asla saklanmaz.
                </div>
                <div className="p-4 text-xs text-[#4F4A43] leading-relaxed">
                  <strong className="text-[#141413] block mb-0.5">
                    Karşılıklı Onay & Kalıcı Silme
                  </strong>
                  İletişim bilgin yalnızca karşılıklı onayda açılır; hesabını dilediğin an kalıcı olarak silebilirsin.
                </div>
              </div>
            )}
          </div>

          {/* 3 Ayrı Zorunlu Onay Kutusu (Başlangıçta İşaretsiz) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#5C574F]">
                Zorunlu Onaylar ({[c1, c2, c3].filter(Boolean).length} / 3)
              </h2>
              {allChecked && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4D3E]">
                  <Check className="w-3.5 h-3.5" />
                  <span>Tüm onaylar tamam</span>
                </span>
              )}
            </div>

            {consentCheckboxes.map((box) => (
              <label
                key={box.id}
                htmlFor={box.id}
                className={`flex items-start gap-3.5 p-4 rounded-lg border cursor-pointer transition-colors ${
                  box.checked
                    ? 'border-[#1B4D3E] bg-white'
                    : 'border-[#E2DDD3] bg-white hover:border-[#B5AEA1]'
                }`}
              >
                <input
                  id={box.id}
                  type="checkbox"
                  checked={box.checked}
                  onChange={(e) => box.onChange(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-[#1B4D3E] cursor-pointer shrink-0"
                />
                <span className="text-xs sm:text-[13px] leading-relaxed text-[#4F4A43]">
                  <strong className="text-[#141413] font-semibold block mb-0.5">
                    {box.title}
                  </strong>
                  {box.desc}
                </span>
              </label>
            ))}
          </div>

          {/* Giriş / Kayıt Aksiyonları */}
          <div className="pt-2 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={!allChecked}
                onClick={() => handleContinue('register')}
                className={`py-3.5 px-5 rounded-md text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                  allChecked
                    ? 'bg-[#1B4D3E] hover:bg-[#143B2F] text-white'
                    : 'bg-[#E5E0D6] text-[#9A9488] cursor-not-allowed'
                }`}
              >
                <span>Onayla ve Kayıt Ol</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>

              <button
                type="button"
                disabled={!allChecked}
                onClick={() => handleContinue('login')}
                className={`py-3.5 px-5 rounded-md border text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                  allChecked
                    ? 'border-[#141413] bg-transparent text-[#141413] hover:bg-[#141413] hover:text-white'
                    : 'border-[#DCD6CA] bg-transparent text-[#A49E92] cursor-not-allowed'
                }`}
              >
                <span>Zaten Üyeyim — Giriş Yap</span>
              </button>
            </div>

            {!allChecked && (
              <p className="text-xs text-[#6B665D]">
                Devam edebilmek için yukarıdaki 3 onay kutusunu ayrı ayrı işaretlemen gerekiyor.
              </p>
            )}
          </div>
        </div>
      </main>

      <footer className="border-t border-[#E2DDD3] bg-[#F7F5F0] py-5">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B665D]">
          <span>budevir.com · 6698 Sayılı KVKK Uyumlu</span>
          <span>Türkiye Veri Merkezi · Sıfır Tarayıcı Kaydı</span>
        </div>
      </footer>
    </div>
  );
};
