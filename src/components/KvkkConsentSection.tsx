import React, { useState } from 'react';
import { KvkkConsentRecord } from '../types/domain';
import { FileCheck2, ArrowRight, X, ShieldCheck } from 'lucide-react';
import { generateSecureId } from '../utils/cryptoVault';

interface KvkkConsentSectionProps {
  consent: KvkkConsentRecord;
  onSaveConsent: (updated: KvkkConsentRecord) => void;
  onClose: () => void;
  isModal?: boolean;
}

export const KvkkConsentSection: React.FC<KvkkConsentSectionProps> = ({
  consent,
  onSaveConsent,
  onClose,
  isModal = false,
}) => {
  const [c1, setC1] = useState(consent.generalIlluminationAccepted);
  const [c2, setC2] = useState(consent.specialCategoryExplicitConsent);
  const [c3, setC3] = useState(consent.zeroRetentionPdfAccepted);
  const [c4, setC4] = useState(consent.trServerTransferAccepted);

  const allChecked = c1 && c2 && c3 && c4;

  const handleApproveAll = (e: React.FormEvent) => {
    e.preventDefault();
    if (!allChecked) return;
    const now = new Date();
    const record: KvkkConsentRecord = {
      generalIlluminationAccepted: true,
      specialCategoryExplicitConsent: true,
      zeroRetentionPdfAccepted: true,
      trServerTransferAccepted: true,
      consentTimestamp: now.toLocaleString('tr-TR'),
      consentId: generateSecureId(`KVKK-TR-${now.getFullYear()}`, 4),
    };
    onSaveConsent(record);
    onClose();
  };

  const content = (
    <div className="bg-white rounded-[28px] border border-zinc-200/90 p-6 sm:p-8 shadow-xl space-y-5 relative max-w-xl w-full max-h-[90vh] overflow-y-auto">
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0F6E45] mb-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>6698 Sayılı KVKK • Türkiye İçi Veri Yerleşikliği</span>
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-900">
            KVKK Aydınlatma ve Açık Rıza Metni
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 mt-1">
            Tüm verileriniz Türkiye sınırları içindeki sunucularda AES-256-GCM şifrelemesiyle saklanır; ham PDF ve kamera görüntüsü hiçbir zaman kaydedilmez.
          </p>
        </div>

        {isModal && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="p-2 rounded-xl border border-zinc-200 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-50 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Özlü Sözleşme Metni */}
      <div className="h-44 overflow-y-auto p-4 rounded-2xl bg-[#FAF8F5] border border-zinc-200 text-xs text-zinc-700 space-y-2.5 leading-relaxed">
        <p>
          <strong>1. Türkiye İçi Sunucu Yerleşikliği (KVKK m.9):</strong> Kimlik ve iletişim verileriniz yurt dışına aktarılmaz; fiziksel olarak Türkiye sınırları içindeki (İstanbul TIER-III Veri Merkezi) sunucularda şifreli olarak saklanır.
        </p>
        <p>
          <strong>2. Özel Nitelikli Kişisel Veriler (KVKK m.6):</strong> Kendi iradenizle yanıtladığınız inanç, mezhep, topluluk, siyasi görüş ve yaşam tarzı tercihleriniz kimlik tablonuzdan ayrı tutularak yalnızca uyum yüzdesi hesaplamak ve kırmızı çizgi elemesi yapmak için işlenir.
        </p>
        <p>
          <strong>3. Canlı Kamera & e-Devlet PDF Sıfır Kayıt (Zero-Retention):</strong> Canlı kamera doğrulamasında hiçbir fotoğraf/biyometrik şablon kaydedilmez; piksel belleği tarayıcıda anında sıfırlanır. Yüklenen e-Devlet Adli Sicil PDF dosyası ve T.C. Kimlik Numarası saklanmaz; sadece doğrulama durumu profilinize yansıtılır.
        </p>
        <p>
          <strong>4. Şifreli İletişim & Veri Silme Hakkı:</strong> Telefon numaranız, e-posta adresiniz ve Instagram hesabınız yalnızca karşılıklı eşleşme onaylandığında seçtiğiniz tek bir kanal üzerinden paylaşılır. Dilediğiniz an tüm oturum ve verilerinizi sıfırlayabilirsiniz.
        </p>
      </div>

      {/* Onay Kutuları */}
      <form onSubmit={handleApproveAll} className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-zinc-800">Zorunlu Onay Beyanları</span>
          <button
            type="button"
            onClick={() => {
              setC1(true);
              setC2(true);
              setC3(true);
              setC4(true);
            }}
            className="text-xs font-semibold text-[#0F6E45] hover:underline"
          >
            Tümünü İşaretle
          </button>
        </div>

        <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 bg-[#FAF8F5] cursor-pointer text-xs text-zinc-800">
          <input
            type="checkbox"
            checked={c1}
            onChange={(e) => setC1(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#0F6E45] shrink-0"
          />
          <span>KVKK Aydınlatma Metni’ni okudum ve anladım.</span>
        </label>

        <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 bg-[#FAF8F5] cursor-pointer text-xs text-zinc-800">
          <input
            type="checkbox"
            checked={c2}
            onChange={(e) => setC2(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#0F6E45] shrink-0"
          />
          <span>
            İnanç, mezhep, siyasi görüş ve yaşam tarzı tercihlerimin yalnızca eşleşme uyumu hesaplamak amacıyla işlenmesine açık rıza veriyorum.
          </span>
        </label>

        <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 bg-[#FAF8F5] cursor-pointer text-xs text-zinc-800">
          <input
            type="checkbox"
            checked={c3}
            onChange={(e) => setC3(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#0F6E45] shrink-0"
          />
          <span>
            Canlı kamera doğrulamasında görüntü kaydedilmemesini ve e-Devlet Adli Sicil doğrulama sonucunun profilime işlenmesini onaylıyorum.
          </span>
        </label>

        <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 bg-[#FAF8F5] cursor-pointer text-xs text-zinc-800">
          <input
            type="checkbox"
            checked={c4}
            onChange={(e) => setC4(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#0F6E45] shrink-0"
          />
          <span>
            Verilerimin Türkiye’deki şifreli sunucularda tutulmasını ve iletişim kanallarımın yalnızca karşılıklı onayda açılmasını kabul ediyorum.
          </span>
        </label>

        {consent.specialCategoryExplicitConsent && consent.consentId && (
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F6E45] bg-[#E6F4EC] px-3.5 py-2.5 rounded-xl">
            <FileCheck2 className="w-4 h-4 shrink-0" />
            <span>Kayıtlı Onay Kodu: {consent.consentId}</span>
          </div>
        )}

        <div className="pt-2 flex items-center gap-2.5">
          {isModal && (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-3.5 rounded-2xl border border-zinc-300 text-zinc-700 hover:bg-zinc-50 text-xs sm:text-sm font-semibold"
            >
              Vazgeç
            </button>
          )}
          <button
            type="submit"
            disabled={!allChecked}
            className={`flex-1 py-3.5 px-5 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
              allChecked
                ? 'bg-[#0F6E45] hover:bg-[#0b5736] text-white'
                : 'bg-zinc-200 text-zinc-400 cursor-not-allowed'
            }`}
          >
            <span>Onayla ve Devam Et</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );

  if (isModal) {
    return (
      <div
        className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-sm flex items-center justify-center p-4 animate-section-enter"
        role="dialog"
        aria-modal="true"
      >
        {content}
      </div>
    );
  }

  return (
    <section className="max-w-xl mx-auto px-4 sm:px-6 py-8 sm:py-12 animate-section-enter">
      {content}
    </section>
  );
};
