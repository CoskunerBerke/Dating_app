import React, { useState, useEffect, useRef } from 'react';
import { ArrowRight, Clock, AlertCircle, CheckCircle2, Mail } from 'lucide-react';
import { isValidEmail, sanitizeEmail } from '../utils/security';
import {
  EmailOtpChallenge,
  issueSecureEmailOtpChallenge,
  verifyEmailOtpCode,
} from '../utils/verificationSecurity';
import {
  LiveLoginResult,
  loginOnTurkiyeServer,
} from '../services/turkiyeApiClient';

interface LoginSectionProps {
  initialEmail?: string;
  onLoginSuccess: (result: LiveLoginResult) => void;
  onSwitchToRegister: (prefill?: { email: string }) => void;
}

export const LoginSection: React.FC<LoginSectionProps> = ({
  initialEmail,
  onLoginSuccess,
  onSwitchToRegister,
}) => {
  const [email, setEmail] = useState(() => sanitizeEmail(initialEmail || ''));
  const [emailChallenge, setEmailChallenge] = useState<EmailOtpChallenge | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [sandboxPreviewCode, setSandboxPreviewCode] = useState<string | null>(null);
  const [otpExpiresAtMs, setOtpExpiresAtMs] = useState<number>(0);
  const [otpCooldownUntilMs, setOtpCooldownUntilMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const cooldownByEmailRef = useRef<Record<string, number>>({});
  const isDispatchingRef = useRef(false);
  const isVerifyingRef = useRef(false);
  const otpInputRef = useRef<HTMLInputElement | null>(null);
  const [isDispatchingOtp, setIsDispatchingOtp] = useState(false);
  const [isVerifyingAndLoggingIn, setIsVerifyingAndLoggingIn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notRegisteredOnSend, setNotRegisteredOnSend] = useState(false);
  const [unregisteredVerified, setUnregisteredVerified] = useState<{
    email: string;
  } | null>(null);

  const otpCooldownSec = Math.max(0, Math.ceil((otpCooldownUntilMs - nowMs) / 1000));
  const otpExpirySec = Math.max(0, Math.ceil((otpExpiresAtMs - nowMs) / 1000));

  useEffect(() => {
    if (initialEmail) {
      const clean = sanitizeEmail(initialEmail);
      setEmail(clean);
      setEmailChallenge(null);
      setOtpInput('');
      setSandboxPreviewCode(null);
      setOtpExpiresAtMs(0);
      setOtpCooldownUntilMs(cooldownByEmailRef.current[clean] || 0);
      setNowMs(Date.now());
      setErrorMessage(null);
      setNotRegisteredOnSend(false);
      setUnregisteredVerified(null);
    }
  }, [initialEmail]);

  // Gerçek saat (wall-clock) tabanlı sayaç: mobilde Mail uygulamasına geçilince donmaz ve süre bitince kendiliğinden durur
  useEffect(() => {
    if (otpExpiresAtMs <= Date.now() && otpCooldownUntilMs <= Date.now()) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const syncNow = () => {
      const current = Date.now();
      setNowMs(current);
      if (current >= otpExpiresAtMs && current >= otpCooldownUntilMs && timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    syncNow();
    timer = setInterval(syncNow, 1000);
    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', syncNow);
    return () => {
      if (timer !== null) clearInterval(timer);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', syncNow);
    };
  }, [otpExpiresAtMs, otpCooldownUntilMs]);

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isDispatchingRef.current || isVerifyingRef.current) return;
    setErrorMessage(null);
    setNotRegisteredOnSend(false);
    setUnregisteredVerified(null);

    const cleanEmail = sanitizeEmail(email);
    if (!isValidEmail(cleanEmail)) {
      setErrorMessage('Lütfen geçerli bir e-posta adresi gir.');
      return;
    }

    const activeCooldown = cooldownByEmailRef.current[cleanEmail] || 0;
    if (activeCooldown > Date.now()) {
      setOtpCooldownUntilMs(activeCooldown);
      setNowMs(Date.now());
      return;
    }

    isDispatchingRef.current = true;
    setIsDispatchingOtp(true);
    try {
      const resp = await issueSecureEmailOtpChallenge(cleanEmail, 'login');
      if (!resp.ok || !resp.challenge) {
        if (resp.notRegistered) {
          setNotRegisteredOnSend(true);
        }
        setErrorMessage(resp.errorMessage || 'Doğrulama kodu gönderilemedi.');
        return;
      }
      const nextCooldown = Date.now() + 45_000;
      cooldownByEmailRef.current[cleanEmail] = nextCooldown;
      setEmail(cleanEmail);
      setEmailChallenge(resp.challenge);
      setSandboxPreviewCode(resp.sandboxPreviewCode || null);
      setOtpInput('');
      setOtpCooldownUntilMs(nextCooldown);
      setOtpExpiresAtMs(resp.challenge.expiresAtMs);
      setNowMs(Date.now());
      window.setTimeout(() => otpInputRef.current?.focus(), 60);
    } finally {
      isDispatchingRef.current = false;
      setIsDispatchingOtp(false);
    }
  };

  const handleVerifyAndLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVerifyingRef.current || isDispatchingRef.current) return;
    setErrorMessage(null);
    if (!emailChallenge) {
      setErrorMessage('Önce e-posta doğrulama kodu göndermelisin.');
      return;
    }

    const cleanEmail = sanitizeEmail(email);
    isVerifyingRef.current = true;
    setIsVerifyingAndLoggingIn(true);
    try {
      const verifyResult = await verifyEmailOtpCode(
        emailChallenge,
        otpInput,
        cleanEmail
      );
      setEmailChallenge(verifyResult.updatedChallenge);

      if (!verifyResult.verified) {
        if (verifyResult.updatedChallenge.lockedOut) {
          setSandboxPreviewCode(null);
          setOtpExpiresAtMs(0);
        }
        setErrorMessage(verifyResult.errorMessage || 'Doğrulama kodu hatalı.');
        return;
      }

      if (!verifyResult.verificationProof) {
        setErrorMessage(
          'Yerel geliştirme modunda sunucu oturumu aktif değil. Yeni kayıt ekranından devam edebilirsin.'
        );
        setUnregisteredVerified({
          email: cleanEmail,
        });
        return;
      }

      const loginResp = await loginOnTurkiyeServer(
        cleanEmail,
        verifyResult.verificationProof
      );

      if (loginResp.ok) {
        onLoginSuccess(loginResp);
        return;
      }

      if (loginResp.notRegistered) {
        // Güvenlik: Giriş (purpose='login') kanıtı kayıt uç noktasına aktarılmaz; sadece e-posta önceden doldurulur
        setUnregisteredVerified({
          email: cleanEmail,
        });
        setSandboxPreviewCode(null);
        return;
      }

      if (loginResp.proofExpired) {
        setEmailChallenge(null);
        setOtpInput('');
        setSandboxPreviewCode(null);
        setOtpExpiresAtMs(0);
      }

      setErrorMessage(loginResp.errorMessage || 'Giriş yapılamadı.');
    } finally {
      isVerifyingRef.current = false;
      setIsVerifyingAndLoggingIn(false);
    }
  };

  return (
    <section className="max-w-lg mx-auto px-4 sm:px-6 py-10 sm:py-16 animate-section-enter">
      <div className="bg-white border border-neutral-200/90 rounded-2xl shadow-sm p-6 sm:p-8 space-y-6">
        <div className="border-b border-neutral-100 pb-5">
          <p className="text-xs font-semibold text-[#B91C3C]">
            Bu devirde bulmak zor.
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-[-0.025em] text-[#111113] mt-1">
            Hesabına devam et
          </h1>
          <p className="text-xs sm:text-sm text-neutral-500 mt-1.5 leading-relaxed">
            BuDevir’de şifre gerekmez ve şifre unutma derdi yoktur. Kayıtlı e-posta adresini gir, gelen 6 haneli tek kullanımlık doğrulama koduyla kaldığın yerden güvenle devam et.
          </p>
        </div>

        {/* Kayıt Bulunamadı — Doğrulanmış E-posta ile Hemen Kayıt Seçeneği */}
        {unregisteredVerified ? (
          <div className="space-y-4 animate-section-enter">
            <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#047857]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>E-posta adresin doğrulandı: {unregisteredVerified.email}</span>
              </div>
              <p className="text-xs text-neutral-600 leading-relaxed">
                Bu e-posta adresiyle kayıtlı bir hesap bulunamadı. Yeni üyelik ekranına geçip kayıt doğrulama koduyla hemen hesabını oluşturabilirsin.
              </p>
            </div>

            <button
              type="button"
              onClick={() => onSwitchToRegister(unregisteredVerified)}
              className="w-full py-3.5 px-5 rounded-xl bg-[#B91C3C] hover:bg-[#9F1239] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <span>Bu E-posta ile Yeni Üyelik Oluştur</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                setUnregisteredVerified(null);
                setEmailChallenge(null);
                setOtpInput('');
              }}
              className="w-full py-2.5 text-xs font-semibold text-neutral-500 hover:text-[#111113]"
            >
              Farklı bir e-posta adresi dene
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {/* E-posta Adresi */}
            <form onSubmit={handleSendOtp} className="space-y-2">
              <label
                htmlFor="login-email"
                className="block text-xs font-semibold text-[#111113]"
              >
                E-posta Adresin
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  id="login-email"
                  type="email"
                  maxLength={100}
                  autoComplete="email"
                  disabled={isDispatchingOtp || isVerifyingAndLoggingIn}
                  value={email}
                  onChange={(e) => {
                    const nextEmail = sanitizeEmail(e.target.value);
                    setErrorMessage(null);
                    setNotRegisteredOnSend(false);
                    setEmail(nextEmail);
                    setOtpCooldownUntilMs(cooldownByEmailRef.current[nextEmail] || 0);
                    setNowMs(Date.now());
                    if (emailChallenge && nextEmail !== emailChallenge.normalizedEmail) {
                      setEmailChallenge(null);
                      setOtpInput('');
                      setSandboxPreviewCode(null);
                      setOtpExpiresAtMs(0);
                    }
                  }}
                  placeholder="ornek@eposta.com"
                  className="flex-1 px-3.5 py-3 text-base sm:text-sm rounded-xl border border-neutral-300 bg-neutral-50 font-medium text-[#111113] focus:outline-none focus:border-[#111113] focus:bg-white transition-colors"
                />
                <button
                  type="submit"
                  disabled={
                    isDispatchingOtp ||
                    isVerifyingAndLoggingIn ||
                    otpCooldownSec > 0 ||
                    !isValidEmail(email)
                  }
                  className="px-4 py-3 rounded-xl bg-[#111113] hover:bg-neutral-800 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap transition-colors shrink-0"
                >
                  {isDispatchingOtp
                    ? 'Gönderiliyor...'
                    : otpCooldownSec > 0
                    ? `Tekrar Gönder (${otpCooldownSec}s)`
                    : emailChallenge
                    ? 'Yeni Kod Gönder'
                    : 'Kod Gönder'}
                </button>
              </div>
            </form>

            {/* Sandbox Test Bildirimi */}
            {sandboxPreviewCode && emailChallenge && !emailChallenge.lockedOut && (
              <div className="p-3.5 rounded-xl bg-[#111113] text-white flex flex-wrap items-center justify-between gap-3 text-xs animate-section-enter">
                <div>
                  <span className="text-[10px] uppercase tracking-[0.12em] text-neutral-400 block">
                    Test Doğrulama Kodu
                  </span>
                  <span className="font-mono text-sm font-semibold tracking-widest">
                    {sandboxPreviewCode}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setOtpInput(sandboxPreviewCode)}
                  className="px-3 py-1.5 rounded-lg border border-white/25 hover:bg-white/10 text-white text-xs font-medium shrink-0"
                >
                  Kodu Doldur
                </button>
              </div>
            )}

            {/* 6 Haneli E-posta Doğrulama Kodu */}
            {emailChallenge && !emailChallenge.lockedOut && (
              <form
                onSubmit={handleVerifyAndLogin}
                className="space-y-3 pt-2 border-t border-neutral-100 animate-section-enter"
              >
                {!sandboxPreviewCode && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
                    <Mail className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      6 haneli kod <strong>{emailChallenge.normalizedEmail}</strong> adresine gönderildi. Gelen kutusu veya Gereksiz/Spam klasörünü kontrol et.
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between text-xs text-neutral-500">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Kalan süre: {otpExpirySec} sn</span>
                  </span>
                  <span>
                    Kalan hak:{' '}
                    {Math.max(0, emailChallenge.maxAttempts - emailChallenge.attempts)} /{' '}
                    {emailChallenge.maxAttempts}
                  </span>
                </div>

                <input
                  ref={otpInputRef}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-label="6 haneli doğrulama kodu"
                  maxLength={6}
                  disabled={isVerifyingAndLoggingIn || isDispatchingOtp}
                  value={otpInput}
                  onChange={(e) => {
                    setErrorMessage(null);
                    setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                  }}
                  placeholder="6 Haneli Kod"
                  className="w-full px-4 py-3 rounded-xl border border-neutral-300 bg-white font-mono text-base tracking-[0.3em] font-semibold text-center text-[#111113] focus:outline-none focus:border-[#B91C3C] disabled:opacity-60"
                />

                {otpExpirySec === 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    Bu kodun süresi doldu. Yukarıdan <strong>Yeni Kod Gönder</strong> butonuna tıklayarak yeni kod isteyebilirsin.
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    isVerifyingAndLoggingIn ||
                    isDispatchingOtp ||
                    otpInput.length !== 6 ||
                    otpExpirySec === 0
                  }
                  className="w-full py-3.5 px-5 rounded-xl bg-[#B91C3C] hover:bg-[#9F1239] disabled:opacity-45 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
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
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-2.5"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
                {notRegisteredOnSend && (
                  <button
                    type="button"
                    onClick={() => onSwitchToRegister({ email: sanitizeEmail(email) })}
                    className="px-3.5 py-2 rounded-lg bg-[#B91C3C] hover:bg-[#9F1239] text-white text-xs font-semibold transition-colors"
                  >
                    Bu E-posta ile Yeni Üyelik Oluştur →
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="pt-4 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-500">
          <span>Henüz hesabın yok mu?</span>
          <button
            type="button"
            onClick={() => onSwitchToRegister()}
            className="font-semibold text-[#B91C3C] hover:underline"
          >
            Yeni Üyelik Oluştur
          </button>
        </div>
      </div>
    </section>
  );
};
