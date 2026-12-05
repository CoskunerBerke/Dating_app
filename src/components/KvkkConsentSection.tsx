import React, { useState, useEffect } from 'react';
import { KvkkConsentRecord } from '../types/domain';
import { ArrowRight, Check, ChevronDown, ChevronUp, X } from 'lucide-react';
import { generateSecureId } from '../utils/cryptoVault';
import { BuDevirLogo } from './BuDevirLogo';

interface KvkkConsentSectionProps {
  consent: KvkkConsentRecord;
  onSaveConsent: (updated: KvkkConsentRecord) => void;
  onApproveAndContinue?: (destination: 'register' | 'login') => void;
  onGoToLoginDirect?: () => void;
  onBackToWelcome?: () => void;
  onClose?: () => void;
  mode?: 'entry_gate' | 'modal';
}

function formatConsentTimestampDisplay(raw?: string): string {
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleString('tr-TR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }
  return raw;
}

export const KvkkConsentSection: React.FC<KvkkConsentSectionProps> = ({
  consent,
  onSaveConsent,
  onApproveAndContinue,
  onGoToLoginDirect,
  onBackToWelcome,
  onClose,
  mode = 'entry_gate',
}) => {
  const [c1, setC1] = useState(consent.generalIlluminationAccepted);
  const [c2, setC2] = useState(consent.specialCategoryExplicitConsent);
  const [c3, setC3] = useState(consent.trServerTransferAccepted);
  const [showFullLegalText, setShowFullLegalText] = useState(mode === 'modal');

  useEffect(() => {
    setC1(consent.generalIlluminationAccepted);
    setC2(consent.specialCategoryExplicitConsent);
    setC3(consent.trServerTransferAccepted);
  }, [
    consent.generalIlluminationAccepted,
    consent.specialCategoryExplicitConsent,
    consent.trServerTransferAccepted,
  ]);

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

  // 6698 Sayılı KVKK Madde 10 & Aydınlatma Tebliği Zorunlu Başlıkları
  const legalItems = [
    {
      num: '01',
      title: 'Veri Sorumlusunun Kimliği ve İletişim',
      body: 'BuDevir (budevir.com) platformu kapsamında işlenen kişisel verilerinizin veri sorumlusu BuDevir Platform Yönetimi’dir. KVKK kapsamındaki tüm bilgi, düzeltme, itiraz ve imha başvurularınızı kvkk@budevir.com e-posta adresine iletebilirsiniz.',
    },
    {
      num: '02',
      title: 'İşlenen Kişisel Veri Kategorileri ve Toplama Yöntemi',
      body: 'Üyelik formu ve 6 haneli e-posta doğrulaması aracılığıyla elektronik ortamda; kimlik (ad, soyad, doğum tarihi, cinsiyet), iletişim (e-posta adresi ile yalnızca tercih etmeniz halinde cep telefonu veya Instagram kullanıcı adı), profil bilgileri (şehir, memleket, boy, fiziksel yapı, ilgi alanları), işlem güvenliği kayıtları (anahtarlı IP özeti, açık rıza zaman damgası) ve kendi tercihinizle paylaştığınız özel nitelikli kişisel veriler (yaşam tarzı, ilişki beklentisi ve dünya görüşü tercihleri) işlenir. Tüm sorularda ve alt sorularda "Bahsetmek İstemiyorum" seçeneği mevcuttur.',
    },
    {
      num: '03',
      title: 'İşleme Amaçları ve Hukuki Sebepleri (KVKK m.5 ve m.6)',
      body: 'Kimlik, iletişim ve profil verileriniz üyelik sözleşmesinin kurulması ve ifası (KVKK m.5/2-c), 18+ yaş ve tekil hesap güvenliği ile yasal yükümlülüklerin yerine getirilmesi (m.5/2-ç) ve kötüye kullanım/saldırı önleme meşru menfaati (m.5/2-f) kapsamında işlenir. Yaşam tarzı, ilişki beklentisi ve dünya görüşü yanıtlarınız ise yalnızca ayrı olarak verdiğiniz açık rızanıza (KVKK m.6/3-a) dayanarak uyum puanı hesaplamak ve kırmızı çizgi filtresi uygulamak amacıyla işlenir; kimlik tablonuzdan ayrı izole tabloda saklanır.',
    },
    {
      num: '04',
      title: 'Yurt İçi Alıcı Grupları, Yurt Dışına Aktarım ve Çerez Beyanı (KVKK m.9)',
      body: 'Verileriniz yurt dışına aktarılmaz; fiziksel olarak Türkiye sınırları içinde (İstanbul veri merkezi) RSA-2048 hibrit (RSA-2048-OAEP + AES-256-GCM) şifreleme ile barındırılır. Tek kullanımlık 6 haneli doğrulama kodları yalnızca Türkiye merkezli budevir.com kurumsal e-posta sunucusu (İsimtescil TR) üzerinden şifreli TLS bağlantısıyla gönderilir; yasal zorunluluk halinde yetkili adli makamlara aktarım yapılabilir. Platformda yalnızca oturum güvenliği için zorunlu, tarayıcı kodunun erişemediği HttpOnly oturum çerezi kullanılır; reklam/takip çerezi, üçüncü taraf analitik aracı, tarayıcı depolaması (localStorage) veya yurt dışı yazı tipi (Google Fonts vb.) bağlantısı kullanılmaz.',
    },
    {
      num: '05',
      title: 'Karşılıklı İletişim, Şeffaflık ve Saklama/İmha Süreleri (TCK m.138)',
      body: 'Seçtiğiniz tek iletişim kanalı yalnızca iki taraf da "İlgileniyorum" onayı verdiğinde açılır; karşılıklı eşleşmede tarafların "Bahsetmek İstemiyorum" seçtiği başlıklar şeffaflık gereği diğer tarafa bildirilir. Verileriniz hesabınız aktif olduğu sürece saklanır. "Hesabımı Kalıcı Sil" komutuyla tüm verileriniz canlı veritabanından anında silinir; şifreli yedeklerden ise en geç 14 gün içinde geri döndürülemez biçimde imha edilir.',
    },
    {
      num: '06',
      title: 'İlgili Kişinin Hakları ve Başvuru Usulü (KVKK m.11)',
      body: 'KVKK m.11 uyarınca kişisel verilerinizin işlenip işlenmediğini öğrenme, bilgi talep etme, işlenme amacını ve aktarıldığı tarafları öğrenme, eksik veya yanlış işlenmişse düzeltilmesini isteme, silinmesini/yok edilmesini talep etme ve zarara uğramanız halinde tazminat isteme haklarına sahipsiniz. Başvurularınız kvkk@budevir.com üzerinden en geç 30 gün içinde sonuçlandırılır.',
    },
  ];

  // Aydınlatma Bilgilendirmesi ile KVKK m.6 Açık Rızası Hukuken Ayrı Kutulardadır
  const consentCheckboxes = [
    {
      id: 'kvkk-c1',
      checked: c1,
      onChange: setC1,
      tag: 'Aydınlatma & 18+ Üyelik',
      title: 'KVKK Madde 10 Aydınlatma Metni’ni Okudum ve 18+ Üyelik Şartlarını Kabul Ediyorum',
      desc: '18 yaşından büyüğüm. Yukarıdaki 6 maddelik KVKK Aydınlatma Metni’ni okuyup bilgilendirildim ve BuDevir Üyelik ve Kullanım Kuralları’nı kabul ediyorum.',
    },
    {
      id: 'kvkk-c2',
      checked: c2,
      onChange: setC2,
      tag: 'KVKK m.6 Açık Rıza',
      title: 'Özel Nitelikli Kişisel Verilerimin İşlenmesine Açık Rıza Veriyorum',
      desc: 'Her soruda ve alt soruda "Bahsetmek İstemiyorum" seçeneğini kullanabileceğimi bilerek; kendi irademle paylaşacağım yaşam tarzı, ilişki beklentisi ve dünya görüşü tercihlerimin yalnızca uyum analizi ve kırmızı çizgi elemesi amacıyla işlenmesine açık rıza veriyorum.',
    },
    {
      id: 'kvkk-c3',
      checked: c3,
      onChange: setC3,
      tag: 'İletişim & Şeffaflık',
      title: 'Karşılıklı İletişim Paylaşımı ve Şeffaflık Bildirimini Onaylıyorum',
      desc: 'Seçtiğim iletişim kanalının yalnızca karşılıklı onay sonrası açılmasını ve "Bahsetmek İstemiyorum" olarak işaretlediğim başlıkların yalnızca karşılıklı eşleştiğim kişiye şeffaf biçimde bildirilmesini kabul ediyorum.',
    },
  ];

  useEffect(() => {
    if (mode !== 'modal' || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, onClose]);

  if (mode === 'modal') {
    return (
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget && onClose) onClose();
        }}
        className="fixed inset-0 z-50 bg-[#111113]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="kvkk-modal-title"
      >
        <div className="bg-white rounded-lg border border-[#D4D4D8] w-full max-w-2xl modal-max-h overflow-y-auto animate-section-enter">
          <div className="px-6 py-5 border-b border-[#E5E7EB] flex items-start justify-between gap-4 sticky top-0 bg-white z-10">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#71717A]">
                6698 Sayılı KVKK · Madde 10 & 11
              </p>
              <h2
                id="kvkk-modal-title"
                className="font-serif text-xl sm:text-2xl font-bold text-[#111113] mt-1"
              >
                Aydınlatma Metni ve Açık Rıza Beyanları
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="p-2 rounded-md border border-[#E4E4E7] text-[#52525B] hover:text-[#111113] hover:border-[#111113] transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 space-y-6">
            <div className="divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-md bg-[#F8F8FA]">
              {legalItems.map((item) => (
                <div key={item.num} className="p-4 flex items-start gap-3.5">
                  <span className="font-mono text-xs font-semibold text-[#B91C3C] pt-0.5 shrink-0">
                    {item.num}
                  </span>
                  <div className="text-xs leading-relaxed text-[#3F3F46]">
                    <strong className="text-[#111113] block mb-0.5">
                      {item.title}
                    </strong>
                    {item.body}
                  </div>
                </div>
              ))}
            </div>

            {consent.consentId && (
              <div className="px-4 py-3 rounded-md bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#B91C3C] flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  Onay Kayıt Kodu: <span className="font-mono">{consent.consentId}</span>
                </span>
                {consent.consentTimestamp && (
                  <span className="text-[#9F1239]">
                    {formatConsentTimestampDisplay(consent.consentTimestamp)}
                  </span>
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
                      ? 'border-[#B91C3C] bg-[#FFF1F2]'
                      : 'border-[#E4E4E7] bg-white hover:border-[#A1A1AA]'
                  }`}
                >
                  <input
                    id={`modal-${box.id}`}
                    type="checkbox"
                    checked={box.checked}
                    onChange={(e) => box.onChange(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#B91C3C] cursor-pointer shrink-0"
                  />
                  <span className="text-xs leading-relaxed text-[#3F3F46]">
                    <strong className="text-[#111113] block mb-0.5">{box.title}</strong>
                    {box.desc}
                  </span>
                </label>
              ))}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-md border border-[#D4D4D8] text-[#3F3F46] hover:border-[#111113] text-xs font-semibold transition-colors"
                >
                  Kapat
                </button>
                <button
                  type="submit"
                  disabled={!allChecked}
                  className={`px-5 py-2.5 rounded-md text-xs font-semibold transition-colors ${
                    allChecked
                      ? 'bg-[#B91C3C] hover:bg-[#9F1239] text-white'
                      : 'bg-[#E5E7EB] text-[#A1A1AA] cursor-not-allowed'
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

  // YENİ ÜYELİK ÖNCESİ ZORUNLU KVKK ONAY ADIMI
  return (
    <div className="min-h-screen bg-[#F7F7F9] text-[#111113] flex flex-col justify-between animate-section-enter">
      <header className="w-full border-b border-[#E4E4E7] bg-[#F7F7F9]">
        <div className="max-w-3xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => onBackToWelcome?.()}
            className="flex items-center shrink-0"
            aria-label="BuDevir Başlangıç"
          >
            <BuDevirLogo size="sm" className="sm:hidden" />
            <BuDevirLogo size="md" className="hidden sm:inline-flex" />
          </button>
          <button
            type="button"
            onClick={() => onGoToLoginDirect?.()}
            className="text-xs font-semibold text-[#B91C3C] hover:underline whitespace-nowrap shrink-0"
          >
            <span className="sm:hidden">Giriş Yap →</span>
            <span className="hidden sm:inline">Zaten üyeyim — Giriş Yap →</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="space-y-8">
          {/* Editoryal Giriş Başlığı */}
          <div className="space-y-3 border-b border-[#E4E4E7] pb-7">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B91C3C]">
              Yeni Üyelik · 6698 Sayılı KVKK Aydınlatma ve Açık Rıza
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-[#111113] leading-[1.15]">
              Kayıt olmadan önce gizlilik onayları
            </h1>
            <p className="text-sm sm:text-[15px] text-[#52525B] leading-relaxed max-w-2xl">
              Yeni üyelik oluşturmadan önce KVKK Aydınlatma Metni’ni inceleyip aşağıdaki 3 onayı tamamlaman gerekir. Mevcut bir hesabın varsa onay adımını geçip doğrudan giriş yapabilirsin.
            </p>
          </div>

          {/* 6 Maddelik Tam KVKK Aydınlatma Metni */}
          <div className="bg-white border border-[#E4E4E7] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[#111113]">
                KVKK Madde 10 Aydınlatma Metni (6 Madde)
              </span>
              <button
                type="button"
                aria-expanded={showFullLegalText}
                onClick={() => setShowFullLegalText((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C3C] hover:underline whitespace-nowrap"
              >
                <span>
                  {showFullLegalText ? 'Tam Metni Daralt' : 'Tam Metni Oku (6 Madde)'}
                </span>
                {showFullLegalText ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {showFullLegalText ? (
              <div className="divide-y divide-[#E5E7EB]">
                {legalItems.map((item) => (
                  <div key={item.num} className="px-5 py-4 flex items-start gap-4">
                    <span className="font-mono text-xs font-semibold text-[#B91C3C] pt-0.5 shrink-0">
                      {item.num}
                    </span>
                    <div className="text-xs sm:text-[13px] leading-relaxed text-[#52525B]">
                      <strong className="text-[#111113] font-semibold block mb-0.5">
                        {item.title}
                      </strong>
                      {item.body}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E5E7EB]">
                <div className="p-4 text-xs text-[#52525B] leading-relaxed">
                  <strong className="text-[#111113] block mb-0.5">
                    Gizlilik ve Güvenlik
                  </strong>
                  Bilgilerin üçüncü taraflarla paylaşılmaz; reklam veya takip çerezi kullanılmaz.
                </div>
                <div className="p-4 text-xs text-[#52525B] leading-relaxed">
                  <strong className="text-[#111113] block mb-0.5">
                    İsteğe Bağlı Paylaşım
                  </strong>
                  Her soruda “Bahsetmek İstemiyorum” seçilebilir; karşılıklı eşleşmede şeffafça gösterilir.
                </div>
                <div className="p-4 text-xs text-[#52525B] leading-relaxed">
                  <strong className="text-[#111113] block mb-0.5">
                    Başvuru & Kalıcı Silme
                  </strong>
                  Hesabını dilediğin an kalıcı silebilir, tüm hakların için kvkk@budevir.com’a yazabilirsin.
                </div>
              </div>
            )}
          </div>

          {/* 3 Ayrı Hukuki Onay Kutusu (Başlangıçta İşaretsiz) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#52525B]">
                Ayrı Zorunlu Onaylar ({[c1, c2, c3].filter(Boolean).length} / 3)
              </h2>
              {allChecked && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C3C]">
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
                    ? 'border-[#B91C3C] bg-white'
                    : 'border-[#E4E4E7] bg-white hover:border-[#A1A1AA]'
                }`}
              >
                <input
                  id={box.id}
                  type="checkbox"
                  checked={box.checked}
                  onChange={(e) => box.onChange(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-[#B91C3C] cursor-pointer shrink-0"
                />
                <span className="text-xs sm:text-[13px] leading-relaxed text-[#52525B]">
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#B91C3C] block mb-0.5">
                    {box.tag}
                  </span>
                  <strong className="text-[#111113] font-semibold block mb-0.5">
                    {box.title}
                  </strong>
                  {box.desc}
                </span>
              </label>
            ))}
          </div>

          {/* Kayıt Onayı & Doğrudan Giriş Seçeneği */}
          <div className="pt-2 space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                disabled={!allChecked}
                onClick={() => handleContinue('register')}
                className={`flex-1 py-3.5 px-5 rounded-md text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                  allChecked
                    ? 'bg-[#B91C3C] hover:bg-[#9F1239] text-white'
                    : 'bg-[#E5E7EB] text-[#A1A1AA] cursor-not-allowed'
                }`}
              >
                <span>Onayla ve Kayda Devam Et</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => onGoToLoginDirect?.()}
                className="py-3.5 px-5 rounded-md border border-[#111113] bg-transparent text-[#111113] hover:bg-[#111113] hover:text-white text-sm font-semibold flex items-center justify-center whitespace-nowrap transition-colors"
              >
                Zaten Üyeyim — Giriş Yap
              </button>
            </div>

            {!allChecked && (
              <p className="text-xs text-[#71717A]">
                Yeni üyelik oluşturabilmek için yukarıdaki 3 onay kutusunu ayrı ayrı işaretlemen gerekiyor.
              </p>
            )}
          </div>
        </div>
      </main>

      <footer className="border-t border-[#E4E4E7] bg-[#F7F7F9] py-5">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-2 text-xs text-[#71717A]">
          <span>BuDevir · Bu devirde bulmak zor.</span>
          <span>budevir.com · KVKK: kvkk@budevir.com</span>
        </div>
      </footer>
    </div>
  );
};
