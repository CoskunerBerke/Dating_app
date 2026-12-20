import React, { useState, useEffect, useRef } from 'react';
import { KvkkConsentRecord } from '../types/domain';
import { ArrowRight, ChevronDown, ChevronUp, X } from 'lucide-react';
import { BuDevirLogo } from './BuDevirLogo';

interface KvkkConsentSectionProps {
  consent: KvkkConsentRecord;
  isServerRecorded?: boolean;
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
  isServerRecorded = false,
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
  const modalDialogRef = useRef<HTMLDivElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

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
  const isLocallyAcceptedOnly =
    !isServerRecorded &&
    consent.generalIlluminationAccepted &&
    consent.specialCategoryExplicitConsent &&
    consent.trServerTransferAccepted;

  const commitConsentRecord = (): KvkkConsentRecord => {
    // Sunucu kayıt kodu ve zaman damgası asla istemcide uydurulmaz; yalnızca /api/register, /api/login veya /api/me ile gelir
    const record: KvkkConsentRecord = {
      generalIlluminationAccepted: true,
      specialCategoryExplicitConsent: true,
      trServerTransferAccepted: true,
      consentTimestamp: consent.consentTimestamp,
      consentId: consent.consentId,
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

  // 6698 Sayılı KVKK Madde 10 & Aydınlatma Tebliği Zorunlu Başlıkları
  const legalItems = [
    {
      num: '01',
      title: 'Veri sorumlusunun kimliği ve iletişim',
      body: 'BuDevir (budevir.com) platformu kapsamında işlenen kişisel verilerinizin veri sorumlusu BuDevir Platform Yönetimi’dir. KVKK kapsamındaki tüm bilgi, düzeltme, itiraz ve imha başvurularınızı kvkk@budevir.com e-posta adresine iletebilirsiniz.',
    },
    {
      num: '02',
      title: 'İşlenen kişisel veri kategorileri ve toplama yöntemi',
      body: 'Üyelik formu ve 6 haneli e-posta doğrulaması aracılığıyla elektronik ortamda; kimlik (ad, soyad, doğum tarihi, cinsiyet), iletişim (e-posta adresi ile yalnızca tercih etmeniz halinde cep telefonu veya Instagram kullanıcı adı), profil bilgileri (şehir, memleket, boy, fiziksel yapı, ilgi alanları), işlem güvenliği kayıtları (anahtarlı IP özeti, açık rıza zaman damgası) ve kendi tercihinizle paylaştığınız özel nitelikli kişisel veriler (yaşam tarzı, ilişki beklentisi ve dünya görüşü tercihleri) işlenir. Tüm sorularda ve alt sorularda “Bahsetmek istemiyorum” seçeneği mevcuttur.',
    },
    {
      num: '03',
      title: 'İşleme amaçları ve hukuki sebepleri (KVKK m.5 ve m.6)',
      body: 'Kimlik, iletişim ve profil verileriniz üyelik sözleşmesinin kurulması ve ifası (KVKK m.5/2-c), 18+ yaş ve tekil hesap güvenliği ile yasal yükümlülüklerin yerine getirilmesi (m.5/2-ç) ve kötüye kullanım önleme meşru menfaati (m.5/2-f) kapsamında işlenir. Yaşam tarzı, ilişki beklentisi ve dünya görüşü yanıtlarınız ise yalnızca ayrı olarak verdiğiniz açık rızanıza (KVKK m.6/3-a) dayanarak uyum puanı hesaplamak ve kırmızı çizgi filtresi uygulamak amacıyla işlenir; kimlik tablonuzdan ayrı izole tabloda saklanır.',
    },
    {
      num: '04',
      title: 'Yurt içi barındırma, güvenlik ve çerez beyanı (KVKK m.9)',
      body: 'Verileriniz yurt dışına aktarılmaz; fiziksel olarak Türkiye sınırları içinde (İstanbul veri merkezi) TLS aktarımı ve sunucu taraflı AES-256-GCM şifreleme ile (sunucuda etkinleştirildiğinde RSA-2048 hibrit anahtar zarfıyla) barındırılır. Tek kullanımlık 6 haneli doğrulama kodları Türkiye merkezli budevir.com e-posta sunucusu üzerinden şifreli TLS bağlantısıyla gönderilir; yasal zorunluluk halinde yetkili adli makamlara aktarım yapılabilir. Platformda yalnızca oturum güvenliği için zorunlu HttpOnly oturum çerezi kullanılır; reklam veya takip çerezi, üçüncü taraf analitik aracı, tarayıcı depolaması (localStorage) veya yurt dışı yazı tipi bağlantısı kullanılmaz.',
    },
    {
      num: '05',
      title: 'Karşılıklı iletişim, şeffaflık ve saklama/imha süreleri (TCK m.138)',
      body: 'Seçtiğiniz tek iletişim kanalı yalnızca iki taraf da tanışmak istediğini onayladığında açılır; karşılıklı eşleşmede tarafların “Bahsetmek istemiyorum” seçtiği başlıklar şeffaflık gereği diğer tarafa bildirilir. Verileriniz hesabınız aktif olduğu sürece saklanır. “Hesabımı kalıcı olarak sil” komutuyla profiliniz, 9 soru yanıtlarınız ve eşleşme onaylarınız canlı veritabanından anında ve geri döndürülemez biçimde silinir. Yasal ispat yükümlülüğü (KVKK 2018/10 ve TCK m.138) gereği kimlikten ayrıştırılmış açık rıza, erişim denetimi ve imha kayıtları muhafaza edilir; şifreli sistem yedekleri ise en geç 14 gün içinde otomatik olarak imha edilir.',
    },
    {
      num: '06',
      title: 'İlgili kişinin hakları ve başvuru usulü (KVKK m.11)',
      body: 'KVKK m.11 uyarınca kişisel verilerinizin işlenip işlenmediğini öğrenme, bilgi talep etme, işlenme amacını ve aktarıldığı tarafları öğrenme, eksik veya yanlış işlenmişse düzeltilmesini isteme, silinmesini/yok edilmesini talep etme ve zarara uğramanız halinde tazminat isteme haklarına sahipsiniz. Başvurularınız kvkk@budevir.com üzerinden en geç 30 gün içinde sonuçlandırılır.',
    },
  ];

  const consentCheckboxes = [
    {
      id: 'kvkk-c1',
      checked: c1,
      onChange: setC1,
      title:
        'KVKK Madde 10 Aydınlatma Metni’ni okudum ve 18+ üyelik şartlarını kabul ediyorum.',
      desc: '18 yaşından büyüğüm. Yukarıdaki 6 maddelik aydınlatma metnini inceledim ve BuDevir üyelik kurallarını kabul ediyorum.',
    },
    {
      id: 'kvkk-c2',
      checked: c2,
      onChange: setC2,
      title:
        'Özel nitelikli kişisel verilerimin işlenmesine açık rıza veriyorum.',
      desc: 'Her soruda ve alt soruda “Bahsetmek istemiyorum” seçeneğini kullanabileceğimi bilerek; kendi irademle paylaşacağım yaşam tarzı, ilişki beklentisi ve dünya görüşü tercihlerimin yalnızca uyum analizi ve kırmızı çizgi elemesi amacıyla işlenmesine açık rıza veriyorum.',
    },
    {
      id: 'kvkk-c3',
      checked: c3,
      onChange: setC3,
      title:
        'Yurt içi saklama, karşılıklı iletişim paylaşımı ve şeffaflık bildirimini onaylıyorum.',
      desc: 'Verilerimin Türkiye sınırları içinde işlenmesini, seçtiğim iletişim kanalının yalnızca karşılıklı onay sonrası açılmasını ve “Bahsetmek istemiyorum” olarak işaretlediğim başlıkların yalnızca karşılıklı eşleştiğim kişiye şeffaf biçimde bildirilmesini kabul ediyorum.',
    },
  ];

  useEffect(() => {
    if (mode !== 'modal' || !onClose) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    const dialogEl = modalDialogRef.current;
    dialogEl?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogEl) {
        const focusable = Array.from(
          dialogEl.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (
          e.shiftKey &&
          (document.activeElement === first || document.activeElement === dialogEl)
        ) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      prevFocusRef.current?.focus();
    };
  }, [mode, onClose]);

  // SALT OKUNUR GİZLİLİK VE ONAY MODALI (yalnızca onay durumu ve Kapat düğmesi)
  if (mode === 'modal') {
    return (
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget && onClose) onClose();
        }}
        className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="kvkk-modal-title"
      >
        <div
          ref={modalDialogRef}
          tabIndex={-1}
          className="bg-paper rounded-lg border border-hairline shadow-sm w-full max-w-2xl modal-max-h overflow-y-auto animate-section-enter focus:outline-none"
        >
          <div className="px-6 py-5 border-b border-hairline flex items-start justify-between gap-4 sticky top-0 bg-paper z-10">
            <div>
              <p className="text-sm text-stone">6698 Sayılı KVKK · Madde 10 ve 11</p>
              <h2
                id="kvkk-modal-title"
                className="font-serif text-2xl font-medium text-ink mt-1"
              >
                Gizlilik ve onaylar
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="p-2 rounded-md border border-hairline text-stone hover:text-ink hover:border-ink transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 space-y-6">
            {isServerRecorded && (
              <div className="px-4 py-3.5 rounded-md bg-forest-soft border border-[#C9DBD1] text-sm text-forest space-y-1">
                <p className="font-semibold">
                  Aydınlatma metni, açık rıza ve iletişim şeffaflık onayın sunucuda kayıtlıdır.
                </p>
                {(consent.consentId || consent.consentTimestamp) && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-forest/90">
                    {consent.consentId && (
                      <span>
                        Kayıt kodu:{' '}
                        <span className="font-mono font-medium">{consent.consentId}</span>
                      </span>
                    )}
                    {consent.consentTimestamp && (
                      <span>
                        Tarih: {formatConsentTimestampDisplay(consent.consentTimestamp)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {isLocallyAcceptedOnly && (
              <div className="px-4 py-3.5 rounded-md bg-surface border border-hairline text-sm text-stone">
                Onay kutucuklarını bu kayıt adımı için işaretledin. Kaydını tamamladığında onay kaydın sunucuda oluşturulacaktır.
              </div>
            )}

            <div className="divide-y divide-hairline border-y border-hairline">
              {legalItems.map((item) => (
                <div key={item.num} className="py-4 flex items-start gap-4">
                  <span className="font-serif text-sm font-medium text-cherry pt-0.5 shrink-0">
                    {item.num}
                  </span>
                  <div className="text-sm leading-[1.65] text-stone space-y-1">
                    <h3 className="text-[15px] font-semibold text-ink">
                      {item.title}
                    </h3>
                    <p>{item.body}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-4 pt-1">
              <span className="text-[13px] text-stone">
                KVKK başvuruları: kvkk@budevir.com
              </span>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-5 rounded-md border border-ink text-ink hover:bg-ink hover:text-paper text-sm font-semibold transition-colors"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // YENİ ÜYELİK ÖNCESİ ZORUNLU KVKK ONAY EKRANI
  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col justify-between animate-section-enter">
      <header className="w-full border-b border-hairline bg-paper">
        <div className="max-w-2xl mx-auto px-5 sm:px-6 h-[68px] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onBackToWelcome?.()}
            className="flex items-center shrink-0"
            aria-label="BuDevir Başlangıç"
          >
            <BuDevirLogo size="md" />
          </button>
          <button
            type="button"
            onClick={() => onGoToLoginDirect?.()}
            className="text-sm font-medium text-cherry hover:text-cherry-hover underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            Zaten üyeyim
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto px-5 sm:px-6 py-10 sm:py-14">
        <div className="space-y-9">
          <div className="space-y-3 border-b border-hairline pb-7">
            <p className="text-sm text-stone">6698 Sayılı KVKK · Yeni üyelik</p>
            <h1 className="font-serif font-medium text-[30px] sm:text-[38px] tracking-[-0.02em] text-ink leading-[1.15]">
              Kayıt olmadan önce
            </h1>
            <p className="text-[15px] sm:text-base text-stone leading-[1.65]">
              Devam etmeden önce bilgilerinin nasıl işlendiğini inceleyebilir ve aşağıdaki üç onayı verebilirsin. Mevcut bir hesabın varsa doğrudan giriş yapabilirsin.
            </p>
          </div>

          {/* 6 Maddelik Aydınlatma Metni */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h2 className="font-serif font-medium text-[20px] text-ink">
                KVKK Aydınlatma Metni
              </h2>
              <button
                type="button"
                aria-expanded={showFullLegalText}
                onClick={() => setShowFullLegalText((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-cherry hover:text-cherry-hover whitespace-nowrap"
              >
                <span>
                  {showFullLegalText ? 'Metni daralt' : 'Tam metni oku (6 madde)'}
                </span>
                {showFullLegalText ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
            </div>

            {showFullLegalText ? (
              <div className="divide-y divide-hairline border-y border-hairline">
                {legalItems.map((item) => (
                  <div key={item.num} className="py-4 flex items-start gap-4">
                    <span className="font-serif text-sm font-medium text-cherry pt-0.5 shrink-0">
                      {item.num}
                    </span>
                    <div className="text-sm sm:text-[15px] leading-[1.65] text-stone space-y-1">
                      <h3 className="text-[15px] font-semibold text-ink">
                        {item.title}
                      </h3>
                      <p>{item.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm sm:text-[15px] text-stone leading-[1.65] border-y border-hairline py-4">
                Verilerin yalnızca Türkiye sınırları içindeki sunucularda şifreli olarak saklanır; reklam veya takip çerezi kullanılmaz. Her soruda “Bahsetmek istemiyorum” seçebilir, hesabını dilediğin an kalıcı olarak silebilirsin.
              </p>
            )}
          </div>

          {/* 3 Ayrı Hukuki Onay */}
          <div className="space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-serif font-medium text-[20px] text-ink">
                Gerekli onaylar
              </h2>
              <span className="text-sm text-stone">
                {[c1, c2, c3].filter(Boolean).length} / 3
              </span>
            </div>

            <div className="divide-y divide-hairline border-y border-hairline">
              {consentCheckboxes.map((box) => (
                <label
                  key={box.id}
                  htmlFor={box.id}
                  className={`flex items-start gap-3.5 py-4 px-3 -mx-3 rounded-md cursor-pointer transition-colors ${
                    box.checked ? 'bg-cherry-soft' : 'hover:bg-surface/60'
                  }`}
                >
                  <input
                    id={box.id}
                    type="checkbox"
                    checked={box.checked}
                    onChange={(e) => box.onChange(e.target.checked)}
                    className="mt-1 w-4 h-4 accent-[#982E3B] cursor-pointer shrink-0"
                  />
                  <span className="text-sm leading-[1.6] text-stone space-y-1">
                    <strong className="text-[15px] text-ink font-semibold block">
                      {box.title}
                    </strong>
                    <span className="block">{box.desc}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Devam / Geri Dön */}
          <div className="pt-2 space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
              <button
                type="button"
                disabled={!allChecked}
                onClick={() => handleContinue('register')}
                className={`min-h-[48px] px-7 rounded-md text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                  allChecked
                    ? 'bg-cherry hover:bg-cherry-hover text-white'
                    : 'bg-[#E6E0D6] text-[#9A938A] cursor-not-allowed'
                }`}
              >
                <span>Onayla ve devam et</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => onBackToWelcome?.()}
                className="min-h-[48px] px-3 text-[15px] font-medium text-stone hover:text-ink underline underline-offset-4 decoration-hairline inline-flex items-center justify-center transition-colors"
              >
                Geri dön
              </button>
            </div>

            {!allChecked && (
              <p className="text-sm text-stone">
                Devam etmek için yukarıdaki üç onayı ayrı ayrı işaretlemen gerekiyor.
              </p>
            )}
          </div>
        </div>
      </main>

      <footer className="border-t border-hairline bg-paper py-6">
        <div className="max-w-2xl mx-auto px-5 sm:px-6 flex flex-wrap items-center justify-between gap-2 text-sm text-stone">
          <span>BuDevir · Bu devirde bulmak zor.</span>
          <span>kvkk@budevir.com</span>
        </div>
      </footer>
    </div>
  );
};
