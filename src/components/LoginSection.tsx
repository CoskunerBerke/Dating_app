import React, { useState, useEffect, useRef } from 'react';
import { ArrowRight, Clock, AlertCircle, RefreshCw } from 'lucide-react';
import { BuDevirLogo } from './BuDevirLogo';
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
  const [emailChallenge, setEmailChallenge] = useState<EmailOtpChallenge | null>(
    null
  );
  const [otpInput, setOtpInput] = useState('');
  const [sandboxPreviewCode, setSandboxPreviewCode] = useState<string | null>(
    null
  );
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
  // OTP doğrulaması başarılı olduktan sonra /api/login geçici ağ/5xx hatası verirse
  // tek kullanımlık kanıtı yeniden denemek üzere bellekte tut
  const [pendingRetryProof, setPendingRetryProof] = useState<{
    email: string;
    proof: string;
  } | null>(null);

  const otpCooldownSec = Math.max(
    0,
    Math.ceil((otpCooldownUntilMs - nowMs) / 1000)
  );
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
      setPendingRetryProof(null);
    }
  }, [initialEmail]);

  useEffect(() => {
    if (otpExpiresAtMs <= Date.now() && otpCooldownUntilMs <= Date.now()) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const syncNow = () => {
      const current = Date.now();
      setNowMs(current);
      if (
        current >= otpExpiresAtMs &&
        current >= otpCooldownUntilMs &&
        timer !== null
      ) {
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

  const executeServerLoginWithProof = async (
    targetEmail: string,
    proof: string
  ) => {
    const loginResp = await loginOnTurkiyeServer(targetEmail, proof);

    if (loginResp.ok) {
      setPendingRetryProof(null);
      onLoginSuccess(loginResp);
      return;
    }

    if (loginResp.notRegistered) {
      setPendingRetryProof(null);
      setUnregisteredVerified({ email: targetEmail });
      setSandboxPreviewCode(null);
      return;
    }

    if (loginResp.proofExpired) {
      setPendingRetryProof(null);
      setEmailChallenge(null);
      setOtpInput('');
      setSandboxPreviewCode(null);
      setOtpExpiresAtMs(0);
      setErrorMessage(
        loginResp.errorMessage ||
          'Doğrulama kanıtının süresi doldu. Lütfen yeni bir kod iste.'
      );
      return;
    }

    if (loginResp.retryable) {
      setPendingRetryProof({ email: targetEmail, proof });
    } else {
      setPendingRetryProof(null);
    }
    setErrorMessage(loginResp.errorMessage || 'Giriş yapılamadı.');
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isDispatchingRef.current || isVerifyingRef.current) return;
    setErrorMessage(null);
    setNotRegisteredOnSend(false);
    setUnregisteredVerified(null);
    setPendingRetryProof(null);

    if (!isValidEmail(email)) {
      setErrorMessage('Lütfen geçerli bir e-posta adresi gir.');
      return;
    }
    const cleanEmail = sanitizeEmail(email);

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

  const handleRetryLoginWithProof = async () => {
    if (!pendingRetryProof || isVerifyingRef.current || isDispatchingRef.current) {
      return;
    }
    setErrorMessage(null);
    isVerifyingRef.current = true;
    setIsVerifyingAndLoggingIn(true);
    try {
      await executeServerLoginWithProof(
        pendingRetryProof.email,
        pendingRetryProof.proof
      );
    } finally {
      isVerifyingRef.current = false;
      setIsVerifyingAndLoggingIn(false);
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
          'Yerel geliştirme modunda sunucu oturumu aktif değil. Yeni üyelik ekranından devam edebilirsin.'
        );
        setUnregisteredVerified({ email: cleanEmail });
        return;
      }

      await executeServerLoginWithProof(
        cleanEmail,
        verifyResult.verificationProof
      );
    } finally {
      isVerifyingRef.current = false;
      setIsVerifyingAndLoggingIn(false);
    }
  };

  return (
    <section className="max-w-4xl mx-auto px-5 sm:px-6 py-10 sm:py-16 animate-section-enter">
      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-lg overflow-hidden border border-hairline bg-elevated">
        {/* Sol: Atmosferik Koyu İstanbul Davet Paneli (Masaüstü) */}
        <aside className="hidden lg:flex lg:col-span-5 bg-noir text-[#F7F3EC] flex-col justify-between p-8 border-r border-white/10">
          <div className="space-y-6">
            <BuDevirLogo size="md" inverted />
            <div className="rounded-md overflow-hidden border border-white/15 aspect-[4/3] w-full">
              <img
                src="/hero-istanbul.jpg"
                alt="İstanbul'da bir kafede sohbet eden iki kişi"
                className="w-full h-full object-cover object-top"
              />
            </div>
          </div>
          <div className="space-y-2 pt-6 border-t border-white/10">
            <p className="font-serif italic text-[20px] leading-snug text-[#F7F3EC]">
              “Bu devirde doğru insanı bulmak zor; ama acele etmeden, doğru yerden başlamak mümkün.”
            </p>
            <p className="text-[13px] text-[#A89F95]">
              Şifre yok · Tek kullanımlık 6 haneli e-posta koduyla güvenli giriş.
            </p>
          </div>
        </aside>

        {/* Sağ: Sakin Giriş Formu */}
        <div className="lg:col-span-7 p-6 sm:p-10 space-y-8">
          <div className="space-y-2.5 border-b border-hairline pb-6">
            <h1 className="font-serif font-medium text-[32px] sm:text-[38px] tracking-[-0.02em] text-ink leading-[1.12]">
            Tekrar hoş geldin.
          </h1>
          <p className="text-[15px] text-stone leading-[1.6]">
            Kayıtlı e-posta adresine gelen 6 haneli tek kullanımlık kodla kaldığın yerden devam edebilirsin.
          </p>
        </div>

        {/* Kayıt Bulunamadı */}
        {unregisteredVerified ? (
          <div className="space-y-5 animate-section-enter">
            <div className="p-4 rounded-md bg-surface border border-hairline space-y-1.5">
              <p className="text-sm font-semibold text-forest [overflow-wrap:anywhere]">
                E-posta adresin doğrulandı: {unregisteredVerified.email}
              </p>
              <p className="text-sm text-stone leading-relaxed">
                Bu e-posta adresiyle kayıtlı bir hesap bulunamadı. Yeni üyelik ekranına geçerek hesabını oluşturabilirsin.
              </p>
            </div>

            <button
              type="button"
              onClick={() => onSwitchToRegister(unregisteredVerified)}
              className="w-full min-h-[48px] px-5 rounded-md bg-cherry hover:bg-cherry-hover text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <span>Bu e-posta ile üye ol</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                setUnregisteredVerified(null);
                setEmailChallenge(null);
                setPendingRetryProof(null);
                setOtpInput('');
              }}
              className="w-full py-2 text-sm font-medium text-stone hover:text-ink underline underline-offset-4 decoration-hairline"
            >
              Farklı bir e-posta adresi dene
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* E-posta Adresi */}
            <form onSubmit={handleSendOtp} noValidate className="space-y-2.5">
              <label
                htmlFor="login-email"
                className="block text-sm font-medium text-ink"
              >
                E-posta adresin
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
                    const rawNext = e.target.value;
                    const normalizedNext = sanitizeEmail(rawNext);
                    setErrorMessage(null);
                    setNotRegisteredOnSend(false);
                    setPendingRetryProof(null);
                    setEmail(rawNext);
                    setOtpCooldownUntilMs(
                      cooldownByEmailRef.current[normalizedNext] || 0
                    );
                    setNowMs(Date.now());
                    if (
                      emailChallenge &&
                      normalizedNext !== emailChallenge.normalizedEmail
                    ) {
                      setEmailChallenge(null);
                      setOtpInput('');
                      setSandboxPreviewCode(null);
                      setOtpExpiresAtMs(0);
                    }
                  }}
                  placeholder="ornek@eposta.com"
                  className="flex-1 min-w-0 min-h-[48px] px-4 text-base rounded-md border border-[#8F857A] bg-elevated text-ink placeholder:text-stone/90 focus:outline-none focus:border-ink transition-colors"
                />
                <button
                  type="submit"
                  disabled={
                    isDispatchingOtp ||
                    isVerifyingAndLoggingIn ||
                    otpCooldownSec > 0 ||
                    !isValidEmail(email)
                  }
                  className="min-h-[48px] px-5 rounded-md border border-ink bg-ink hover:bg-ink/90 disabled:opacity-40 text-paper text-sm font-semibold whitespace-nowrap transition-colors shrink-0"
                >
                  {isDispatchingOtp
                    ? 'Gönderiliyor...'
                    : otpCooldownSec > 0
                    ? `Tekrar (${otpCooldownSec}s)`
                    : emailChallenge
                    ? 'Yeni kod gönder'
                    : 'Kod gönder'}
                </button>
              </div>
            </form>

            {/* Doğrulanmış Kanıt ile Hızlı Yeniden Deneme (Ağ/5xx Hatası Sonrası) */}
            {pendingRetryProof && (
              <div className="p-4 rounded-md bg-elevated border border-hairline space-y-3 animate-section-enter">
                <p className="text-sm text-ink leading-relaxed">
                  Doğrulama kodun onaylandı ancak sunucuya geçici olarak ulaşılamadı. Yeni kod istemeden girişi tekrar deneyebilirsin.
                </p>
                <button
                  type="button"
                  disabled={isVerifyingAndLoggingIn}
                  onClick={() => void handleRetryLoginWithProof()}
                  className="w-full min-h-[48px] px-5 rounded-md bg-cherry hover:bg-cherry-hover disabled:opacity-50 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <RefreshCw
                    className={`w-4 h-4 shrink-0 ${
                      isVerifyingAndLoggingIn ? 'animate-spin' : ''
                    }`}
                  />
                  <span>
                    {isVerifyingAndLoggingIn
                      ? 'Giriş yapılıyor...'
                      : 'Girişi tekrar dene'}
                  </span>
                </button>
              </div>
            )}

            {/* Yerel Test Kodu */}
            {sandboxPreviewCode &&
              emailChallenge &&
              !emailChallenge.lockedOut &&
              !pendingRetryProof && (
                <div className="p-4 rounded-md bg-surface border border-hairline flex flex-wrap items-center justify-between gap-3 text-sm animate-section-enter">
                  <div>
                    <span className="text-[13px] text-stone block">
                      Test doğrulama kodu
                    </span>
                    <span className="font-mono text-base font-semibold tracking-widest text-ink">
                      {sandboxPreviewCode}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOtpInput(sandboxPreviewCode)}
                    className="px-3.5 py-2 rounded-md border border-hairline bg-elevated hover:border-ink text-ink text-sm font-medium shrink-0"
                  >
                    Kodu doldur
                  </button>
                </div>
              )}

            {/* 6 Haneli Kod Girişi */}
            {emailChallenge &&
              !emailChallenge.lockedOut &&
              !pendingRetryProof && (
                <form
                  onSubmit={handleVerifyAndLogin}
                  className="space-y-4 pt-5 border-t border-hairline animate-section-enter"
                >
                  {!sandboxPreviewCode && (
                    <p className="text-sm text-forest bg-forest-soft border border-[#C9DBD1] rounded-md px-4 py-3 leading-relaxed [overflow-wrap:anywhere]">
                      6 haneli kod <strong className="[overflow-wrap:anywhere]">{emailChallenge.normalizedEmail}</strong> adresine gönderildi. Gelen kutusu veya Gereksiz/Spam klasörünü kontrol et.
                    </p>
                  )}

                  <div className="flex items-center justify-between text-[13px] text-stone">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Kalan süre: {otpExpirySec} sn</span>
                    </span>
                    <span>
                      Kalan hak:{' '}
                      {Math.max(
                        0,
                        emailChallenge.maxAttempts - emailChallenge.attempts
                      )}{' '}
                      / {emailChallenge.maxAttempts}
                    </span>
                  </div>

                  <div>
                    <label
                      htmlFor="login-otp"
                      className="block text-sm font-medium text-ink mb-2"
                    >
                      6 haneli doğrulama kodu
                    </label>
                    <input
                      id="login-otp"
                      ref={otpInputRef}
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      disabled={isVerifyingAndLoggingIn || isDispatchingOtp}
                      value={otpInput}
                      onChange={(e) => {
                        setErrorMessage(null);
                        setOtpInput(
                          e.target.value.replace(/\D/g, '').slice(0, 6)
                        );
                      }}
                      placeholder="000000"
                      className="w-full min-h-[50px] px-4 rounded-md border border-[#8F857A] bg-elevated font-mono text-lg tracking-[0.28em] font-semibold text-center text-ink placeholder:text-stone/90 focus:outline-none focus:border-cherry disabled:opacity-60"
                    />
                  </div>

                  {otpExpirySec === 0 && (
                    <p className="text-sm text-stone bg-surface border border-hairline rounded-md px-4 py-3">
                      Bu kodun süresi doldu. Yukarıdan <strong>Yeni kod gönder</strong> düğmesiyle yeni kod isteyebilirsin.
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={
                      isVerifyingAndLoggingIn ||
                      isDispatchingOtp ||
                      otpInput.length !== 6 ||
                      otpExpirySec === 0
                    }
                    className="w-full min-h-[48px] px-5 rounded-md bg-cherry hover:bg-cherry-hover disabled:opacity-45 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>
                      {isVerifyingAndLoggingIn
                        ? 'Giriş yapılıyor...'
                        : 'Giriş yap'}
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </form>
              )}

            {errorMessage && (
              <div
                role="alert"
                className="p-4 rounded-md bg-cherry-soft border border-[#E3C5C9] text-sm text-cherry-hover space-y-3"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-1" />
                  <span>{errorMessage}</span>
                </div>
                {notRegisteredOnSend && (
                  <button
                    type="button"
                    onClick={() =>
                      onSwitchToRegister({ email: sanitizeEmail(email) })
                    }
                    className="px-4 py-2 rounded-md bg-cherry hover:bg-cherry-hover text-white text-sm font-semibold transition-colors"
                  >
                    Bu e-posta ile üye ol →
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="pt-6 border-t border-hairline flex items-center justify-between gap-3 text-sm text-stone">
          <span>İlk kez mi buradasın?</span>
          <button
            type="button"
            onClick={() => onSwitchToRegister()}
            className="font-semibold text-cherry hover:text-cherry-hover underline underline-offset-4"
          >
            Üye ol
          </button>
        </div>
        </div>
      </div>
    </section>
  );
};
