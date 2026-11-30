import React, { useState, useRef } from 'react';
import { CriminalRecordAnalysis } from '../types/domain';
import {
  checkBarcodeFormatAndEdevletGateway,
  createNotUploadedCriminalRecordState,
  parseUploadedCriminalRecordPdf,
} from '../services/criminalRecordParser';
import { sanitizeBarcode, sanitizeTcKimlik } from '../utils/security';
import {
  Upload,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Search,
  ArrowRight,
  FileWarning,
  ShieldCheck,
  ExternalLink,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Info,
} from 'lucide-react';

interface CriminalRecordSectionProps {
  analysis: CriminalRecordAnalysis;
  onUpdateAnalysis: (result: CriminalRecordAnalysis) => void;
  onContinueToMatches: () => void;
}

export const CriminalRecordSection: React.FC<CriminalRecordSectionProps> = ({
  analysis,
  onUpdateAnalysis,
  onContinueToMatches,
}) => {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showHowToGuide, setShowHowToGuide] = useState(false);
  const [showBarcodeCheck, setShowBarcodeCheck] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [tcInput, setTcInput] = useState('');
  const [barcodeFeedback, setBarcodeFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const processPdfFile = async (file: File) => {
    setBarcodeFeedback(null);
    setIsAnalyzing(true);
    try {
      const result = await parseUploadedCriminalRecordPdf(file);
      if (result.barcodeNumber) {
        setBarcodeInput(result.barcodeNumber);
      }
      onUpdateAnalysis(result);
    } finally {
      setIsAnalyzing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processPdfFile(file);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processPdfFile(file);
  };

  const handleBarcodePreCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setBarcodeFeedback(null);
    setIsAnalyzing(true);
    try {
      const check = await checkBarcodeFormatAndEdevletGateway(barcodeInput, tcInput);
      setBarcodeFeedback({ ok: check.ok, message: check.message });
    } finally {
      setIsAnalyzing(false);
      // T.C. Kimlik numarasını ön-kontrol sonrasında bellekten hemen temizle
      setTcInput('');
    }
  };

  const handleSkipWithoutUploading = () => {
    const notUploadedState = createNotUploadedCriminalRecordState();
    onUpdateAnalysis(notUploadedState);
    onContinueToMatches();
  };

  const showResultBox =
    analysis.status === 'clean' ||
    analysis.status === 'has_record' ||
    analysis.status === 'invalid_document';

  return (
    <section className="max-w-xl mx-auto px-4 sm:px-6 py-6 sm:py-10 animate-section-enter">
      <div className="bg-white rounded-[28px] border border-zinc-200/90 p-6 sm:p-8 shadow-sm space-y-6">
        <div className="border-b border-zinc-100 pb-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F6E45]">
            ADIM 3 / 4 • GÜVEN DOĞRULAMASI (OPSİYONEL)
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-900 mt-0.5">
            e-Devlet Adli Sicil Belgeni Yükle
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 mt-1 leading-relaxed">
            PDF belgeni yüklediğinde profilinde{' '}
            <strong className="text-[#0F6E45]">"Adli Sicil Belgesi: Yüklendi"</strong> yazar ve ham PDF belgen doğrulamanın ardından tarayıcı RAM'inden kalıcı olarak silinir. Yüklemeden geçersen profilinde{' '}
            <strong className="text-amber-800">"Adli Sicil Belgesi: Yüklenmedi"</strong> yazar.
          </p>
        </div>

        {/* Mevcut Profil Durumu */}
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
            analysis.uploaded
              ? 'bg-[#E6F4EC] border-emerald-300 text-[#0F6E45]'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold">
            {analysis.uploaded ? (
              <ShieldCheck className="w-5 h-5 shrink-0" />
            ) : (
              <FileWarning className="w-5 h-5 shrink-0" />
            )}
            <span>
              {analysis.uploaded
                ? 'Adli Sicil Belgesi: Yüklendi'
                : 'Adli Sicil Belgesi: Yüklenmedi'}
            </span>
          </div>
          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white/80 shrink-0">
            {analysis.uploaded ? 'Doğrulandı' : 'İsteğe Bağlı'}
          </span>
        </div>

        {/* 30 Saniyede e-Devlet PDF Alma Rehberi (Açılır Kutu) */}
        <div className="rounded-2xl border border-zinc-200 bg-[#FAF8F5] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowHowToGuide((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-zinc-800 hover:bg-zinc-100/60 transition-colors"
          >
            <span className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-[#0F6E45]" />
              <span>e-Devlet’ten Adli Sicil PDF’ini 30 saniyede nasıl alırım?</span>
            </span>
            {showHowToGuide ? (
              <ChevronUp className="w-4 h-4 text-zinc-500" />
            ) : (
              <ChevronDown className="w-4 h-4 text-zinc-500" />
            )}
          </button>

          {showHowToGuide && (
            <div className="px-4 pb-4 pt-1 text-xs text-zinc-600 space-y-2 border-t border-zinc-200/70">
              <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                <li>
                  e-Devlet Kapısı’nda <strong>"Adli Sicil Kaydı Sorgulama"</strong> hizmetini aç.
                </li>
                <li>
                  Verilecek kurum türü olarak <strong>"Özel"</strong> seçip belgeyi oluştur ve <strong>"Dosyayı İndir (PDF)"</strong> butonuna bas.
                </li>
                <li>İndirdiğin PDF dosyasını aşağıdaki alana sürükle veya seç.</li>
              </ol>
              <a
                href="https://www.turkiye.gov.tr/adli-sicil-kaydi"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 mt-1 text-[#0F6E45] font-bold hover:underline"
              >
                <span>e-Devlet Adli Sicil Sayfasına Git</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </div>

        {/* 1. Sürükle-Bırak / Tıkla PDF Yükleme Kutusu */}
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-2xl border-2 border-dashed p-7 text-center cursor-pointer transition-all ${
            isDragging
              ? 'border-[#0F6E45] bg-[#E6F4EC]/60 scale-[1.01]'
              : 'border-zinc-300 hover:border-[#0F6E45] bg-[#FAF8F5]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleFileChange}
            className="hidden"
          />
          <Upload className="w-8 h-8 text-[#0F6E45] mx-auto mb-2.5" />
          <p className="text-sm font-bold text-zinc-900">
            {isAnalyzing
              ? 'PDF Belgesi Güvenle Analiz Ediliyor...'
              : 'e-Devlet Adli Sicil PDF Dosyasını Seç veya Buraya Bırak'}
          </p>
          <p className="text-xs text-zinc-500 mt-1">
            Yalnızca gerçek PDF (%PDF- imzalı, en fazla 5 MB) kabul edilir • Belge okunur okunmaz RAM’den silinir
          </p>
        </div>

        {/* Analiz Sonucu (Yalnızca yükleme denemesi yapıldıktan sonra gösterilir) */}
        {showResultBox && (
          <div className="animate-section-enter">
            <div
              className={`p-4 rounded-2xl border ${
                analysis.status === 'clean'
                  ? 'bg-[#E6F4EC] border-emerald-300 text-[#0F6E45]'
                  : analysis.status === 'has_record'
                  ? 'bg-red-50 border-red-300 text-[#B90E0A]'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <div className="flex items-start gap-3">
                {analysis.status === 'clean' && (
                  <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                )}
                {analysis.status === 'has_record' && (
                  <XCircle className="w-5 h-5 shrink-0 mt-0.5" />
                )}
                {analysis.status === 'invalid_document' && (
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <h3 className="font-bold text-sm">{analysis.summaryTitle}</h3>
                  <p className="text-xs opacity-90 leading-relaxed">
                    {analysis.summaryDetail}
                  </p>
                  {analysis.maskedBarcode && (
                    <p className="text-[11px] font-mono pt-1 opacity-80">
                      Barkod: {analysis.maskedBarcode} • Ham PDF İmha Edildi
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Opsiyonel Barkod Ön-Kontrol Paneli (Açılır) */}
        <div className="rounded-2xl border border-zinc-200 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowBarcodeCheck((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-zinc-600 hover:bg-zinc-50 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5" />
              <span>Barkod Format & e-Devlet Kapısı Ön-Kontrolü</span>
            </span>
            {showBarcodeCheck ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>

          {showBarcodeCheck && (
            <form
              onSubmit={handleBarcodePreCheck}
              className="p-4 border-t border-zinc-200 space-y-3 bg-[#FAF8F5]"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Sağ Üst Barkod Kodu
                  </label>
                  <input
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(sanitizeBarcode(e.target.value))}
                    placeholder="Örn: ADB00000000000"
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-300 bg-white font-mono text-xs focus:outline-none focus:border-zinc-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    T.C. Kimlik Numaran (Saklanmaz)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={11}
                    value={tcInput}
                    onChange={(e) => setTcInput(sanitizeTcKimlik(e.target.value))}
                    placeholder="11 Haneli T.C. No"
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-300 bg-white font-mono text-xs focus:outline-none focus:border-zinc-900"
                  />
                </div>
              </div>

              {barcodeFeedback && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    barcodeFeedback.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{barcodeFeedback.message}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isAnalyzing}
                className="w-full py-2.5 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold transition-colors"
              >
                {isAnalyzing ? 'Kontrol Ediliyor...' : 'Barkod Formatını Kontrol Et'}
              </button>
            </form>
          )}
        </div>

        {/* Alt Aksiyon Butonları */}
        <div className="pt-3 border-t border-zinc-100 space-y-2.5">
          {analysis.uploaded ? (
            <button
              type="button"
              onClick={onContinueToMatches}
              className="w-full py-4 px-5 rounded-2xl bg-[#0F6E45] hover:bg-[#0b5736] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <span>Belgem Doğrulandı → Eşleşmeleri Gör</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSkipWithoutUploading}
              className="w-full py-3.5 px-5 rounded-2xl border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 text-zinc-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <span>
                Şimdilik Yüklemeden Eşleşmelere Geç (Profilde "Yüklenmedi" Yazar)
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
