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
  Check,
  AlertTriangle,
  XCircle,
  Search,
  ArrowRight,
  ExternalLink,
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
    <section className="max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-10 animate-section-enter">
      <div className="bg-white rounded-lg border border-[#E2DDD3] p-6 sm:p-8 space-y-6">
        <div className="border-b border-[#EBE6DD] pb-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#1B4D3E]">
            Adım 03 · İsteğe Bağlı Doğrulama
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] mt-1">
            e-Devlet Adli Sicil Belgesi
          </h1>
          <p className="text-xs sm:text-sm text-[#5C574F] mt-1.5 leading-relaxed">
            PDF belgeni yüklersen profilinde{' '}
            <strong className="text-[#1B4D3E]">Adli Sicil Belgesi: Yüklendi</strong>{' '}
            yazar; belge cihazında okunup anında temizlenir ve sunucuya kaydedilmez.
            Yüklemeden geçersen profilinde{' '}
            <strong className="text-[#141413]">Adli Sicil Belgesi: Yüklenmedi</strong>{' '}
            görünür.
          </p>
        </div>

        {/* Mevcut Durum Satırı */}
        <div
          className={`px-4 py-3.5 rounded-md border flex items-center justify-between gap-3 text-xs sm:text-sm ${
            analysis.uploaded
              ? 'bg-[#F3F8F5] border-[#C5DCD0] text-[#1B4D3E]'
              : 'bg-[#FAF8F4] border-[#E2DDD3] text-[#433F39]'
          }`}
        >
          <span className="font-semibold">
            {analysis.uploaded
              ? 'Adli Sicil Belgesi: Yüklendi'
              : 'Adli Sicil Belgesi: Yüklenmedi'}
          </span>
          <span className="font-mono text-[11px] uppercase tracking-wider opacity-80 shrink-0">
            {analysis.uploaded ? 'Doğrulandı' : 'İsteğe Bağlı'}
          </span>
        </div>

        {/* 30 Saniyede e-Devlet PDF Rehberi */}
        <div className="rounded-md border border-[#E2DDD3] bg-[#FAF8F4] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowHowToGuide((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-[#141413] hover:bg-[#F3EFE7] transition-colors"
          >
            <span>e-Devlet’ten Adli Sicil PDF’ini 30 saniyede nasıl alırım?</span>
            {showHowToGuide ? (
              <ChevronUp className="w-4 h-4 text-[#6B665D] shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#6B665D] shrink-0" />
            )}
          </button>

          {showHowToGuide && (
            <div className="px-4 pb-4 pt-3 text-xs text-[#4F4A43] space-y-2.5 border-t border-[#E2DDD3]">
              <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                <li>
                  e-Devlet Kapısı’nda <strong>Adli Sicil Kaydı Sorgulama</strong>{' '}
                  hizmetini aç.
                </li>
                <li>
                  Kurum türü olarak <strong>Özel</strong> seçip belgeyi oluştur ve{' '}
                  <strong>Dosyayı İndir (PDF)</strong> seçeneğine dokun.
                </li>
                <li>İndirdiğin PDF dosyasını aşağıdaki alana seç veya bırak.</li>
              </ol>
              <a
                href="https://www.turkiye.gov.tr/adli-sicil-kaydi"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[#1B4D3E] font-semibold hover:underline"
              >
                <span>e-Devlet Adli Sicil Sayfasına Git</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </div>

        {/* PDF Seç / Sürükle-Bırak Alanı */}
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-md border border-dashed p-8 text-center cursor-pointer transition-colors ${
            isDragging
              ? 'border-[#1B4D3E] bg-[#F3F8F5]'
              : 'border-[#C6BFB2] hover:border-[#141413] bg-[#FAF8F4]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleFileChange}
            className="hidden"
          />
          <Upload className="w-6 h-6 text-[#1B4D3E] mx-auto mb-3" />
          <p className="text-sm font-semibold text-[#141413]">
            {isAnalyzing
              ? 'PDF belgesi okunuyor...'
              : 'e-Devlet Adli Sicil PDF dosyasını seç veya buraya bırak'}
          </p>
          <p className="text-xs text-[#6B665D] mt-1">
            Yalnızca gerçek PDF (en fazla 5 MB) · Okuma sonrası bellekten silinir
          </p>
        </div>

        {/* Doğrulama Sonucu */}
        {showResultBox && (
          <div
            className={`p-4 rounded-md border text-xs animate-section-enter ${
              analysis.status === 'clean'
                ? 'bg-[#F3F8F5] border-[#C5DCD0] text-[#1B4D3E]'
                : analysis.status === 'has_record'
                ? 'bg-[#FDF2F2] border-[#F2CACA] text-[#991B1B]'
                : 'bg-[#FAF5EB] border-[#E6D6B5] text-[#784F14]'
            }`}
          >
            <div className="flex items-start gap-3">
              {analysis.status === 'clean' && (
                <Check className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              {analysis.status === 'has_record' && (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              {analysis.status === 'invalid_document' && (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <h3 className="font-semibold text-sm">{analysis.summaryTitle}</h3>
                <p className="leading-relaxed opacity-90">{analysis.summaryDetail}</p>
                {analysis.maskedBarcode && (
                  <p className="font-mono text-[11px] pt-1 opacity-80">
                    Barkod: {analysis.maskedBarcode} · Ham PDF kaydedilmedi
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* İsteğe Bağlı Barkod Ön-Kontrolü */}
        <div className="rounded-md border border-[#E2DDD3] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowBarcodeCheck((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-[#5C574F] hover:text-[#141413] hover:bg-[#FAF8F4] transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="w-3.5 h-3.5" />
              <span>Barkod Format Ön-Kontrolü</span>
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
              className="p-4 border-t border-[#E2DDD3] space-y-3 bg-[#FAF8F4]"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#433F39] mb-1">
                    Belge Barkod Kodu
                  </label>
                  <input
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(sanitizeBarcode(e.target.value))}
                    placeholder="Örn: ADB00000000000"
                    className="w-full px-3 py-2 rounded-md border border-[#D4CEC3] bg-white font-mono text-xs focus:outline-none focus:border-[#141413]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#433F39] mb-1">
                    T.C. Kimlik No (Saklanmaz)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={11}
                    value={tcInput}
                    onChange={(e) => setTcInput(sanitizeTcKimlik(e.target.value))}
                    placeholder="11 Haneli T.C. No"
                    className="w-full px-3 py-2 rounded-md border border-[#D4CEC3] bg-white font-mono text-xs focus:outline-none focus:border-[#141413]"
                  />
                </div>
              </div>

              {barcodeFeedback && (
                <div
                  className={`p-3 rounded-md border text-xs flex items-start gap-2 ${
                    barcodeFeedback.ok
                      ? 'bg-[#F3F8F5] border-[#C5DCD0] text-[#1B4D3E]'
                      : 'bg-[#FDF2F2] border-[#F2CACA] text-[#991B1B]'
                  }`}
                >
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{barcodeFeedback.message}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isAnalyzing}
                className="w-full py-2.5 px-4 rounded-md bg-[#141413] hover:bg-[#2A2A28] text-white text-xs font-semibold transition-colors"
              >
                {isAnalyzing ? 'Kontrol Ediliyor...' : 'Barkod Formatını Kontrol Et'}
              </button>
            </form>
          )}
        </div>

        {/* Devam Butonları */}
        <div className="pt-4 border-t border-[#EBE6DD]">
          {analysis.uploaded ? (
            <button
              type="button"
              onClick={onContinueToMatches}
              className="w-full py-3.5 px-5 rounded-md bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <span>Belgem Doğrulandı · Adayları Gör</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSkipWithoutUploading}
              className="w-full py-3.5 px-5 rounded-md border border-[#141413] bg-transparent hover:bg-[#141413] hover:text-white text-[#141413] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <span>Şimdilik Yüklemeden Adaylara Geç</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
