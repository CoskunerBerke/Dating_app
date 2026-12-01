import React, { useState, useEffect } from 'react';
import { ArrowRight, Clock, AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  formatTurkishMobileInput,
  isValidTurkishMobile,
} from '../utils/security';
import {
  SmsOtpChallenge,
  issueSecureSmsOtpChallenge,
  verifySmsOtpCode,
} from '../utils/verificationSecurity';
import {
  LiveLoginResult,
  loginOnTurkiyeServer,
} from '../services/turkiyeApiClient';

interface LoginSectionProps {
  onLoginSuccess: (result: LiveLoginResult) => void;
  onSwitchToRegister: (prefill?: {
    phoneNumber: string;
    smsVerificationId?: string;
    smsVerificationProof?: string;
  }) => void;
}

export const LoginSection: React.FC<LoginSectionProps> = ({
  onLoginSuccess,
  onSwitchToRegister,
}) => {
  const [phoneNumber, setPhoneNumber] = useState('');
  const [smsChallenge, setSmsChallenge] = useState<SmsOtpChallenge | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [sandboxPreviewCode, setSandboxPreviewCode] = useState<string | null>(null);
  const [smsCooldownSec, setSmsCooldownSec] = useState(0);
  const [otpExpirySec, setOtpExpirySec] = useState(0);
  const [isDispatchingSms, setIsDispatchingSms] = useState(false);
  const [isVerifyingAndLoggingIn, setIsVerifyingAndLoggingIn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [unregisteredVerified, setUnregisteredVerified] = useState<{
    phoneNumber: string;
    verificationId?: string;
    verificationProof?: string;
  } | null>(null);

  useEffect(() => {
    if (smsCooldownSec <= 0 && otpExpirySec <= 0) return;
    const timer = setInterval(() => {
      setSmsCooldownSec((prev) => Math.max(0, prev - 1));
      setOtpExpirySec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [smsCooldownSec, otpExpirySec]);

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMessage(null);
    setUnregisteredVerified(null);

    if (!isValidTurkishMobile(phoneNumber)) {
      setErrorMessage(
        'Geçerli bir Türkiye cep telefonu numarası gir (05XX XXX XX XX).'
      );
      return;
    }

    if (smsCooldownSec > 0) return;

    setIsDispatchingSms(true);
    try {
      const resp = await issueSecureSmsOtpChallenge(phoneNumber);
      if (!resp.ok || !resp.challenge) {
        setErrorMessage(resp.errorMessage || 'SMS doğrulama kodu gönderilemedi.');
        return;
      }
      setSmsChallenge(resp.challenge);
      setSandboxPreviewCode(resp.sandboxPreviewCode || null);
      setOtpInput('');
      setSmsCooldownSec(45);
      setOtpExpirySec(120);
    } finally {
      setIsDispatchingSms(false);
    }
  };

  const handleVerifyAndLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!smsChallenge) {
      setErrorMessage('Önce SMS doğrulama kodu göndermelisin.');
      return;
    }

    setIsVerifyingAndLoggingIn(true);
    try {
      const verifyResult = await verifySmsOtpCode(
        smsChallenge,
        otpInput,
        phoneNumber
      );
      setSmsChallenge(verifyResult.updatedChallenge);

      if (!verifyResult.verified) {
        setErrorMessage(verifyResult.errorMessage || 'SMS kodu doğrulanamadı.');
        return;
      }

      if (!verifyResult.verificationProof) {
        setErrorMessage(
          'Yerel geliştirme modunda sunucu oturumu aktif değil. Yeni kayıt ekranından devam edebilirsin.'
        );
        setUnregisteredVerified({
          phoneNumber,
          verificationId: verifyResult.verificationId,
        });
        return;
      }

      const loginResp = await loginOnTurkiyeServer(
        phoneNumber,
        verifyResult.verificationProof
      );

      if (loginResp.ok) {
        onLoginSuccess(loginResp);
        return;
      }

      if (loginResp.notRegistered) {
        setUnregisteredVerified({
          phoneNumber,
          verificationId: verifyResult.verificationId,
          verificationProof: verifyResult.verificationProof,
        });
        setSandboxPreviewCode(null);
        return;
      }

      setErrorMessage(loginResp.errorMessage || 'Giriş yapılamadı.');
    } finally {
      setIsVerifyingAndLoggingIn(false);
    }
  };

  return (
    <section className="max-w-lg mx-auto px-4 sm:px-6 py-8 sm:py-14 animate-section-enter">
      <div className="bg-white border border-[#E2DDD3] rounded-lg p-6 sm:p-8 space-y-6">
        <div className="border-b border-[#EBE6DD] pb-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#1B4D3E]">
            Üye Girişi
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] mt-1">
            Hesabına devam et
          </h1>
          <p className="text-xs sm:text-sm text-[#5C574F] mt-1.5 leading-relaxed">
            Kayıtlı cep telefonu numaranı gir, 6 haneli tek kullanımlık SMS koduyla kaldığın yerden devam et.
          </p>
        </div>

        {/* Kayıt Bulunamadı — Doğrulanmış Numarayla Hemen Kayıt Seçeneği */}
        {unregisteredVerified ? (
          <div className="space-y-4 animate-section-enter">
            <div className="p-4 rounded-md bg-[#FAF8F4] border border-[#DED8CC] space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1B4D3E]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Telefon numaran doğrulandı: {unregisteredVerified.phoneNumber}</span>
              </div>
              <p className="text-xs text-[#4F4A43] leading-relaxed">
                Bu numarayla kayıtlı bir hesap bulunamadı. Doğruladığın numarayla tekrar SMS beklemeden hemen yeni üyelik oluşturabilirsin.
              </p>
            </div>

            <button
              type="button"
              onClick={() => onSwitchToRegister(unregisteredVerified)}
              className="w-full py-3.5 px-5 rounded-md bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <span>Bu Numarayla Yeni Üyelik Oluştur</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                setUnregisteredVerified(null);
                setSmsChallenge(null);
                setOtpInput('');
              }}
              className="w-full py-2.5 text-xs font-semibold text-[#5C574F] hover:text-[#141413]"
            >
              Farklı bir telefon numarası dene
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Telefon Numarası */}
            <form onSubmit={handleSendOtp} className="space-y-2">
              <label
                htmlFor="login-phone"
                className="block text-xs font-semibold text-[#141413]"
              >
                Cep Telefonu Numaran
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  id="login-phone"
                  type="tel"
                  inputMode="tel"
                  maxLength={16}
                  autoComplete="tel"
                  value={phoneNumber}
                  onChange={(e) => {
                    setErrorMessage(null);
                    setPhoneNumber(formatTurkishMobileInput(e.target.value));
                  }}
                  placeholder="0532 123 45 67"
                  className="flex-1 px-3.5 py-3 text-sm rounded-md border border-[#D4CEC3] bg-[#FAF8F4] font-mono font-medium text-[#141413] focus:outline-none focus:border-[#141413] focus:bg-white transition-colors"
                />
                <button
                  type="submit"
                  disabled={
                    isDispatchingSms ||
                    smsCooldownSec > 0 ||
                    !isValidTurkishMobile(phoneNumber)
                  }
                  className="px-4 py-3 rounded-md bg-[#141413] hover:bg-[#2A2A28] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap transition-colors shrink-0"
                >
                  {isDispatchingSms
                    ? 'Gönderiliyor...'
                    : smsCooldownSec > 0
                    ? `Tekrar Gönder (${smsCooldownSec}s)`
                    : smsChallenge
                    ? 'Yeni Kod Gönder'
                    : 'SMS Kodu Gönder'}
                </button>
              </div>
            </form>

            {/* Sandbox Test Bildirimi (Yalnızca Netgsm aktif değilse) */}
            {sandboxPreviewCode && (
              <div className="p-3.5 rounded-md bg-[#141413] text-[#F7F5F0] flex flex-wrap items-center justify-between gap-3 text-xs animate-section-enter">
                <div>
                  <span className="text-[10px] uppercase tracking-[0.12em] text-[#A8A296] block">
                    Test Doğrulama Kodu
                  </span>
                  <span className="font-mono text-sm font-semibold tracking-widest">
                    {sandboxPreviewCode}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setOtpInput(sandboxPreviewCode)}
                  className="px-3 py-1.5 rounded border border-white/25 hover:bg-white/10 text-white text-xs font-medium shrink-0"
                >
                  Kodu Doldur
                </button>
              </div>
            )}

            {/* 6 Haneli SMS Kodu Doğrulama */}
            {smsChallenge && !smsChallenge.lockedOut && (
              <form
                onSubmit={handleVerifyAndLogin}
                className="space-y-3 pt-2 border-t border-[#EBE6DD] animate-section-enter"
              >
                <div className="flex items-center justify-between text-xs text-[#6B665D]">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Kalan süre: {otpExpirySec} sn</span>
                  </span>
                  <span>
                    Kalan hak:{' '}
                    {Math.max(0, smsChallenge.maxAttempts - smsChallenge.attempts)} /{' '}
                    {smsChallenge.maxAttempts}
                  </span>
                </div>

                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) => {
                    setErrorMessage(null);
                    setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                  }}
                  placeholder="6 Haneli Kod"
                  className="w-full px-4 py-3 rounded-md border border-[#D4CEC3] bg-white font-mono text-base tracking-[0.3em] font-semibold text-center text-[#141413] focus:outline-none focus:border-[#1B4D3E]"
                />

                <button
                  type="submit"
                  disabled={isVerifyingAndLoggingIn || otpInput.length !== 6}
                  className="w-full py-3.5 px-5 rounded-md bg-[#1B4D3E] hover:bg-[#143B2F] disabled:opacity-45 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>
                    {isVerifyingAndLoggingIn
                      ? 'Giriş Yapılıyor...'
                      : 'Doğrula ve Giriş Yap'}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </form>
            )}

            {errorMessage && (
              <div className="p-3.5 rounded-md bg-[#FDF2F2] border border-[#F2CACA] text-xs text-[#991B1B] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>
        )}

        <div className="pt-4 border-t border-[#EBE6DD] flex items-center justify-between text-xs text-[#5C574F]">
          <span>Henüz hesabın yok mu?</span>
          <button
            type="button"
            onClick={() => onSwitchToRegister()}
            className="font-semibold text-[#1B4D3E] hover:underline"
          >
            Yeni Üyelik Oluştur
          </button>
        </div>
      </div>
    </section>
  );
};
