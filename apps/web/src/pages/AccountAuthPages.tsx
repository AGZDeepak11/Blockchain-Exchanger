import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Mail,
  Play,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ExchangerLogo } from '../components/ExchangerLogo';
import { ApiError, exchangeApi, getApiBaseUrl } from '../lib/exchange-api';
import { useAuth } from '../lib/auth-context';
import {
  getBrowserPasskeyAssertion,
  getLocalhostOriginUrl,
  isIpHostnameForWebAuthn,
  isWebAuthnSupported,
} from '../lib/passkey';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            ux_mode?: 'popup' | 'redirect';
            callback: (resp: { credential?: string }) => void;
            auto_select?: boolean;
          }) => void;
          renderButton: (
            el: HTMLElement,
            opts: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill';
              width?: number;
            },
          ) => void;
        };
      };
    };
  }
}

const SLIDES = [
  { line1: 'Precision Trading,', line2: 'Built for Clarity' },
  { line1: 'Real-Time Markets,', line2: 'Zero Guesswork' },
  { line1: 'Verified Security,', line2: 'Passkeys & 2FA Ready' },
];

function AuthSplitShell({ children }: { children: ReactNode }) {
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % SLIDES.length);
    }, 5500);
    return () => window.clearInterval(id);
  }, []);

  const currentSlide = SLIDES[slideIdx];

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#050814] p-4 sm:p-6">
      <div className="grid w-full max-w-[980px] grid-cols-1 gap-4 rounded-2xl border border-[#1F2937] bg-[#101522] p-3 sm:p-4 lg:grid-cols-12 lg:gap-6">
        {/* Left Atmospheric Visual Panel */}
        <div className="relative hidden min-h-[560px] overflow-hidden rounded-xl bg-[#050814] lg:col-span-6 lg:block">
          <img
            src={`${import.meta.env.BASE_URL}auth-visual.jpg?v=4`}
            alt="EXCHANGER metallic orbital diamond emblem"
            className="absolute inset-0 h-full w-full object-contain object-center"
            style={{
              WebkitMaskImage:
                'radial-gradient(ellipse 92% 48% at center, rgba(0,0,0,1) 50%, rgba(0,0,0,0) 98%)',
              maskImage:
                'radial-gradient(ellipse 92% 48% at center, rgba(0,0,0,1) 50%, rgba(0,0,0,0) 98%)',
              filter: 'contrast(1.18) brightness(0.95)',
              mixBlendMode: 'lighten',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(5,8,20,0.45) 0%, rgba(5,8,20,0) 30%, rgba(5,8,20,0) 70%, rgba(5,8,20,0.85) 100%)',
            }}
          />

          <div className="relative z-10 flex h-full flex-col justify-between p-6">
            <div className="flex items-center justify-between gap-3">
              <Link to="/" className="flex items-center">
                <ExchangerLogo size="sm" />
              </Link>

              <Link
                to="/"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#F9FAFB]/25 bg-[#050814]/45 px-3 py-1.5 text-[11px] font-medium text-[#F9FAFB] transition-colors hover:border-[#F9FAFB]/50 hover:bg-[#050814]/70"
              >
                <span>Back to website</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            <div className="space-y-4 text-center">
              <div className="text-2xl font-medium leading-snug tracking-tight text-[#F9FAFB]">
                <div>{currentSlide.line1}</div>
                <div>{currentSlide.line2}</div>
              </div>
              <div className="flex items-center justify-center gap-2">
                {SLIDES.map((slide, idx) => (
                  <button
                    key={slide.line1}
                    type="button"
                    aria-label={`Show slide ${idx + 1}`}
                    onClick={() => setSlideIdx(idx)}
                    className={`h-1 rounded-full transition-colors ${
                      idx === slideIdx ? 'w-7 bg-[#F9FAFB]' : 'w-4 bg-[#F9FAFB]/30 hover:bg-[#F9FAFB]/50'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="flex flex-col justify-center px-3 py-6 sm:px-6 lg:col-span-6 lg:px-8">
          <div className="mb-5 flex items-center justify-between lg:hidden">
            <Link to="/" className="flex items-center">
              <ExchangerLogo size="sm" />
            </Link>
            <Link
              to="/"
              className="inline-flex items-center gap-1 rounded-full border border-[#6B7280]/40 px-3 py-1 text-[11px] text-[#F9FAFB]"
            >
              <span>Back</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function loadGoogleGsiScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No browser window'));
  if (window.google?.accounts?.id) return Promise.resolve();
  const existing = document.querySelector<HTMLScriptElement>(
    'script[src="https://accounts.google.com/gsi/client"]',
  );
  if (existing) {
    return new Promise((resolve, reject) => {
      if (window.google?.accounts?.id) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google script')), {
        once: true,
      });
    });
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Sign-In script'));
    document.head.appendChild(script);
  });
}

type LoginMethod = 'password' | 'mail_otp';

function GoogleLogoIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

const PUBLIC_GOOGLE_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || '';

function decodeGoogleJwtClaims(credential: string): { email?: string; name?: string } | null {
  try {
    const parts = credential.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '='));
    return JSON.parse(json) as { email?: string; name?: string };
  } catch {
    return null;
  }
}

function ContinueWithGoogleButton({
  onCredential,
  compact = false,
}: {
  onCredential: (credential: string) => void;
  compact?: boolean;
}) {
  const gsiContainerRef = useRef<HTMLDivElement | null>(null);
  const [gsiReady, setGsiReady] = useState(false);
  const [gsiUnavailable, setGsiUnavailable] = useState(false);
  const [originBlockedByGoogle, setOriginBlockedByGoogle] = useState(false);
  const [showSetupHint, setShowSetupHint] = useState(false);
  const [showLocalhostPrompt, setShowLocalhostPrompt] = useState(false);

  const onCredentialRef = useRef(onCredential);
  onCredentialRef.current = onCredential;

  const { data: googleConfig } = useQuery({
    queryKey: ['google-oauth-config'],
    queryFn: exchangeApi.getGoogleOAuthStatus,
    enabled: Boolean(getApiBaseUrl()),
    staleTime: 60000,
    retry: false,
  });

  const effectiveClientId = googleConfig?.clientId || PUBLIC_GOOGLE_CLIENT_ID;
  const effectiveConfigured = Boolean(googleConfig?.configured || effectiveClientId);
  const effectiveIdTokenFlow = Boolean(googleConfig?.idTokenFlowConfigured || effectiveClientId);

  const isIpHost = isIpHostnameForWebAuthn();
  const localhostUrl = getLocalhostOriginUrl();

  useEffect(() => {
    if (!effectiveClientId || isIpHost) return;
    let cancelled = false;
    let verifyTimer: number | undefined;

    setOriginBlockedByGoogle(false);
    loadGoogleGsiScript()
      .then(() => {
        if (cancelled || !window.google?.accounts?.id || !gsiContainerRef.current) return;
        window.google.accounts.id.initialize({
          client_id: effectiveClientId,
          ux_mode: 'popup',
          callback: (resp) => {
            if (resp.credential) {
              onCredentialRef.current(resp.credential);
            }
          },
        });
        gsiContainerRef.current.innerHTML = '';
        const width = Math.min(380, Math.max(180, gsiContainerRef.current.clientWidth || 200));
        window.google.accounts.id.renderButton(gsiContainerRef.current, {
          theme: 'filled_black',
          size: 'large',
          text: compact ? 'signin' : 'continue_with',
          shape: 'rectangular',
          width,
        });
        setGsiReady(true);
        setGsiUnavailable(false);

        verifyTimer = window.setTimeout(() => {
          if (cancelled || !gsiContainerRef.current) return;
          const frame = gsiContainerRef.current.querySelector('iframe');
          const frameSrc = frame?.getAttribute('src') ?? '';
          const frameRect = frame?.getBoundingClientRect();
          if (!frame || !frameSrc || !frameRect || frameRect.height < 10) {
            setOriginBlockedByGoogle(true);
          }
        }, 1400);
      })
      .catch(() => {
        if (!cancelled) setGsiUnavailable(true);
      });
    return () => {
      cancelled = true;
      if (verifyTimer !== undefined) window.clearTimeout(verifyTimer);
    };
  }, [effectiveClientId, isIpHost, compact]);

  const handleFallbackClick = () => {
    if (!effectiveConfigured) {
      setShowSetupHint((prev) => !prev);
      return;
    }
    if (googleConfig?.oauthCodeFlowConfigured) {
      const redirectOrigin = encodeURIComponent(window.location.origin);
      window.location.href = `${getApiBaseUrl()}/auth/google?redirectOrigin=${redirectOrigin}`;
      return;
    }
    if (isIpHost) {
      setShowLocalhostPrompt(true);
    } else {
      setShowSetupHint((prev) => !prev);
    }
  };

  return (
    <div className="w-full space-y-2">
      {effectiveIdTokenFlow && !isIpHost && !gsiUnavailable && !originBlockedByGoogle ? (
        <div className="relative">
          <div
            ref={gsiContainerRef}
            className="flex min-h-[42px] w-full items-center justify-center overflow-hidden rounded-lg"
          />
          {!gsiReady && (
            <div className="flex h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#6B7280]/35 bg-[#050814] text-xs font-medium text-[#9CA3AF]">
              <GoogleLogoIcon />
              <span>Google</span>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={handleFallbackClick}
          className="flex h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#6B7280]/35 bg-[#050814] px-3 text-xs font-medium text-[#F9FAFB] transition-colors hover:border-[#F9FAFB]/60 hover:bg-[#1F2937]"
        >
          <GoogleLogoIcon />
          <span>{compact ? 'Google' : 'Continue with Google'}</span>
        </button>
      )}

      {showLocalhostPrompt && isIpHost && (
        <div className="rounded-lg border border-[#6B7280]/35 bg-[#050814] p-2.5 text-center text-[11px] text-[#9CA3AF]">
          Google OAuth requires localhost:{' '}
          <a href={localhostUrl} className="font-semibold text-[#F9FAFB] underline">
            Switch to localhost
          </a>
        </div>
      )}

      {(originBlockedByGoogle || (showSetupHint && !isIpHost)) && (
        <div className="rounded-lg border border-[#6B7280]/35 bg-[#050814] p-2.5 font-mono text-[10px] leading-relaxed text-[#9CA3AF]">
          {effectiveConfigured ? (
            <>
              Authorize <code className="text-[#F9FAFB]">{window.location.origin}</code> in Google
              Cloud Console → OAuth Authorized JavaScript origins.
            </>
          ) : (
            <>
              Set <code className="text-[#F9FAFB]">GOOGLE_CLIENT_ID</code> in{' '}
              <code className="text-[#F9FAFB]">apps/api/.env</code> or{' '}
              <code className="text-[#F9FAFB]">VITE_GOOGLE_CLIENT_ID</code> to enable Google OAuth.
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { applySession, applyPreviewSession } = useAuth();
  const postLoginTarget = '/exchange/BTC-USDT';

  const [method, setMethod] = useState<LoginMethod>('password');
  const [emailOrUsername, setEmailOrUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mailOtpCode, setMailOtpCode] = useState('');
  const [mailPreview, setMailPreview] = useState<{
    maskedEmail: string;
    deliveredVia: 'smtp' | 'dev_preview';
    devOtpCode?: string;
    subject?: string;
    body?: string;
  } | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [pendingGoogleCode, setPendingGoogleCode] = useState<string | null>(null);
  const [pendingGoogleCredential, setPendingGoogleCredential] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [needs2fa, setNeeds2fa] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [passkeyHostNotice, setPasskeyHostNotice] = useState(false);

  const { data: googleStatus } = useQuery({
    queryKey: ['google-oauth-config'],
    queryFn: exchangeApi.getGoogleOAuthStatus,
    enabled: Boolean(getApiBaseUrl()),
    staleTime: 60000,
    retry: false,
  });

  const googleExchangeMutation = useMutation({
    mutationFn: (payload: { code: string; totpCode?: string }) =>
      exchangeApi.exchangeGoogleCode(payload),
    onSuccess: (session) => {
      setPendingGoogleCode(null);
      applySession(session);
      navigate('/trade/BTC-USDT', { replace: true });
    },
    onError: (err, vars) => {
      if (err instanceof ApiError && err.code === 'TWO_FACTOR_REQUIRED') {
        setPendingGoogleCode(vars.code);
        setNeeds2fa(true);
        setErrorMsg('Enter the 6-digit Authenticator code to finish Google sign-in.');
        return;
      }
      setPendingGoogleCode(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Google sign-in failed');
    },
  });

  const googleIdTokenMutation = useMutation({
    mutationFn: async (payload: { credential: string; totpCode?: string }) => {
      if (!getApiBaseUrl()) {
        // Static hosting (GitHub Pages) with no backend API configured:
        // avoid sending a POST request that returns 405 Method Not Allowed.
        return null;
      }
      return exchangeApi.loginWithGoogleIdToken(payload);
    },
    onSuccess: (session, vars) => {
      setPendingGoogleCredential(null);
      if (session) {
        applySession(session);
        navigate(postLoginTarget, { replace: true });
        return;
      }
      const claims = decodeGoogleJwtClaims(vars.credential);
      if (claims?.email) {
        applyPreviewSession({ email: claims.email, displayName: claims.name });
        navigate(postLoginTarget, { replace: true });
        return;
      }
      setErrorMsg('Unable to read Google profile claims.');
    },
    onError: (err, vars) => {
      if (err instanceof ApiError && err.code === 'TWO_FACTOR_REQUIRED') {
        setPendingGoogleCredential(vars.credential);
        setNeeds2fa(true);
        setErrorMsg('Enter the 6-digit Authenticator code to finish Google sign-in.');
        return;
      }
      // Static hosting (GitHub Pages) fallback when backend API is unreachable or rejects POST (405/404):
      // allow entering the app cleanly using Google ID token profile claims.
      const isStaticOrOffline =
        !(err instanceof ApiError) || err.status === 0 || err.status === 404 || err.status === 405;
      if (isStaticOrOffline) {
        const claims = decodeGoogleJwtClaims(vars.credential);
        if (claims?.email) {
          setPendingGoogleCredential(null);
          applyPreviewSession({ email: claims.email, displayName: claims.name });
          navigate(postLoginTarget, { replace: true });
          return;
        }
      }
      setPendingGoogleCredential(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Google sign-in failed');
    },
  });

  useEffect(() => {
    const gCode = searchParams.get('google_code');
    const gErr = searchParams.get('google_error');
    if (gErr) {
      setErrorMsg(`Google sign-in: ${gErr}`);
      setSearchParams({}, { replace: true });
      return;
    }
    if (gCode) {
      setSearchParams({}, { replace: true });
      googleExchangeMutation.mutate({ code: gCode });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setTimeout(() => setResendCooldown((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [resendCooldown]);

  const demoLoginMutation = useMutation({
    mutationFn: async () => {
      if (!getApiBaseUrl()) return null;
      return exchangeApi.demoLogin();
    },
    onSuccess: (session) => {
      setErrorMsg(null);
      if (session) {
        applySession(session);
      } else {
        applyPreviewSession({ email: 'demo@exchanger.local', displayName: 'demo_trader' });
      }
      navigate('/exchange/BTC-USDT', { replace: true });
    },
    onError: (err) => {
      const isStaticOrOffline =
        !(err instanceof ApiError) || err.status === 0 || err.status === 404 || err.status === 405;
      if (isStaticOrOffline) {
        applyPreviewSession({ email: 'demo@exchanger.local', displayName: 'demo_trader' });
        navigate('/exchange/BTC-USDT', { replace: true });
        return;
      }
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to start demo session');
    },
  });

  const sendMailOtpMutation = useMutation({
    mutationFn: () => {
      if (!getApiBaseUrl()) {
        throw new ApiError(
          0,
          'STATIC_HOST',
          'Gmail OTP login requires a running backend API.',
        );
      }
      return exchangeApi.requestMailOtp(emailOrUsername.trim());
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      setMailOtpCode('');
      setResendCooldown(30);
      setMailPreview({
        maskedEmail: res.maskedEmail,
        deliveredVia: res.deliveredVia,
        devOtpCode: res.devOtpCode,
        subject: res.devInboxPreview?.subject,
        body: res.smtpWarning
          ? `Gmail SMTP rejected login (needs 16-letter App Password). Dev preview code shown above.`
          : res.devInboxPreview?.body,
      });
    },
    onError: (err) => {
      setMailPreview(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to send verification mail');
    },
  });

  const loginMutation = useMutation({
    mutationFn: async () => {
      if (pendingGoogleCode) {
        return exchangeApi.exchangeGoogleCode({
          code: pendingGoogleCode,
          ...(totpCode ? { totpCode: totpCode.trim() } : {}),
        });
      }
      if (pendingGoogleCredential) {
        return exchangeApi.loginWithGoogleIdToken({
          credential: pendingGoogleCredential,
          ...(totpCode ? { totpCode: totpCode.trim() } : {}),
        });
      }
      if (method === 'mail_otp') {
        return exchangeApi.loginWithMailOtp({
          emailOrUsername,
          code: mailOtpCode.trim(),
          ...(needs2fa && totpCode ? { totpCode: totpCode.trim() } : {}),
        });
      }
      return exchangeApi.login({
        emailOrUsername,
        password,
        ...(needs2fa && totpCode ? { totpCode: totpCode.trim() } : {}),
      });
    },
    onSuccess: (session) => {
      setPendingGoogleCode(null);
      setPendingGoogleCredential(null);
      applySession(session);
      navigate('/trade/BTC-USDT');
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'TWO_FACTOR_REQUIRED') {
        setNeeds2fa(true);
        setErrorMsg('Enter the 6-digit code from your Authenticator app to complete sign in.');
        return;
      }
      setErrorMsg(err instanceof ApiError ? err.message : 'Sign in failed');
    },
  });

  const passkeyMutation = useMutation({
    mutationFn: async () => {
      if (isIpHostnameForWebAuthn()) {
        setPasskeyHostNotice(true);
        throw new Error('Passkeys require http://localhost instead of 127.0.0.1.');
      }
      if (!isWebAuthnSupported()) {
        throw new Error('WebAuthn Passkeys are not supported in this browser.');
      }
      const opts = await exchangeApi.getPasskeyLoginOptions(emailOrUsername.trim() || undefined);
      const assertion = await getBrowserPasskeyAssertion(opts.publicKey);
      return exchangeApi.verifyPasskeyLogin({
        challengeToken: opts.challengeToken,
        ...assertion,
      });
    },
    onSuccess: (session) => {
      applySession(session);
      navigate('/trade/BTC-USDT');
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Passkey sign-in failed',
      );
    },
  });

  const switchMethod = (next: LoginMethod) => {
    setMethod(next);
    setNeeds2fa(false);
    setTotpCode('');
    setErrorMsg(null);
  };

  return (
    <AuthSplitShell>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight text-[#F9FAFB]">
          {needs2fa ? 'Two-factor check' : 'Sign in'}
        </h1>
        <p className="mt-2 text-xs text-[#9CA3AF]">
          Don&apos;t have an account?{' '}
          <Link to="/register" className="font-medium text-[#F9FAFB] underline hover:text-[#E5E7EB]">
            Create account
          </Link>
        </p>

        {!needs2fa && (
          <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-lg border border-[#1F2937] bg-[#050814] p-1">
            <button
              type="button"
              onClick={() => switchMethod('password')}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors ${
                method === 'password'
                  ? 'bg-[#1F2937] text-[#F9FAFB]'
                  : 'text-[#6B7280] hover:text-[#F9FAFB]'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Password
            </button>
            <button
              type="button"
              onClick={() => switchMethod('mail_otp')}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors ${
                method === 'mail_otp'
                  ? 'bg-[#1F2937] text-[#F9FAFB]'
                  : 'text-[#6B7280] hover:text-[#F9FAFB]'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              Mail OTP
            </button>
          </div>
        )}

        <form
          className="mt-5 space-y-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            setErrorMsg(null);
            loginMutation.mutate();
          }}
        >
          {!needs2fa ? (
            <>
              <input
                type="text"
                required
                aria-label="Email or Username"
                value={emailOrUsername}
                onChange={(e) => setEmailOrUsername(e.target.value)}
                className="h-11 w-full rounded-lg border border-[#1F2937] bg-[#1F2937]/55 px-3.5 text-sm text-[#F9FAFB] placeholder:text-[#6B7280] focus:border-[#F9FAFB] focus:outline-none"
                placeholder="Email or username"
              />

              {method === 'password' ? (
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    aria-label="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#1F2937] bg-[#1F2937]/55 px-3.5 pr-10 text-sm text-[#F9FAFB] placeholder:text-[#6B7280] focus:border-[#F9FAFB] focus:outline-none"
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#F9FAFB]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      aria-label="6-Digit Mail Verification Code"
                      value={mailOtpCode}
                      onChange={(e) => setMailOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="h-11 min-w-0 flex-1 rounded-lg border border-[#1F2937] bg-[#1F2937]/55 px-3 font-mono text-sm tracking-[0.2em] text-[#F9FAFB] placeholder:tracking-normal placeholder:text-[#6B7280] focus:border-[#F9FAFB] focus:outline-none"
                      placeholder="6-digit code"
                    />
                    <button
                      type="button"
                      disabled={
                        !emailOrUsername.trim() ||
                        sendMailOtpMutation.isPending ||
                        resendCooldown > 0
                      }
                      onClick={() => sendMailOtpMutation.mutate()}
                      className="h-11 shrink-0 whitespace-nowrap rounded-lg border border-[#6B7280]/40 bg-[#050814] px-3 font-mono text-[11px] font-semibold text-[#F9FAFB] transition-colors hover:border-[#F9FAFB] disabled:opacity-45"
                    >
                      {sendMailOtpMutation.isPending
                        ? 'Sending...'
                        : resendCooldown > 0
                          ? `${resendCooldown}s`
                          : mailPreview
                            ? 'Resend'
                            : 'Send code'}
                    </button>
                  </div>

                  {!getApiBaseUrl() ? (
                    <div className="font-mono text-[10px] text-[#6B7280]">
                      Gmail OTP requires a deployed backend API. Use Continue with Google on GitHub Pages.
                    </div>
                  ) : googleStatus?.gmailSmtpConfigured ? (
                    <div className="font-mono text-[10px] text-[#10B981]">
                      Live Gmail SMTP active — 6-digit OTP will be sent to your inbox.
                    </div>
                  ) : googleStatus !== undefined ? (
                    <div className="font-mono text-[10px] text-[#6B7280]">
                      Dev mail preview mode active (configure GMAIL_USER for live SMTP).
                    </div>
                  ) : null}

                  {mailPreview && (
                    <div className="space-y-1.5 rounded-lg border border-[#1F2937] bg-[#050814] p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-[#10B981]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {mailPreview.deliveredVia === 'smtp'
                            ? `Sent to ${mailPreview.maskedEmail}`
                            : `Code ready for ${mailPreview.maskedEmail}`}
                        </span>
                        {mailPreview.devOtpCode && (
                          <button
                            type="button"
                            onClick={() => setMailOtpCode(mailPreview.devOtpCode ?? '')}
                            className="rounded border border-[#6B7280]/40 px-2 py-0.5 font-mono text-[10px] text-[#F9FAFB] hover:border-[#F9FAFB]"
                          >
                            Fill {mailPreview.devOtpCode}
                          </button>
                        )}
                      </div>
                      {mailPreview.body && (
                        <p className="font-mono text-[10px] text-[#9CA3AF]">{mailPreview.body}</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2.5 rounded-lg border border-[#1F2937] bg-[#050814] p-3 text-xs text-[#9CA3AF]">
                <Smartphone className="h-4 w-4 shrink-0 text-[#F9FAFB]" />
                <span>
                  Enter the 6-digit Authenticator code for{' '}
                  <strong className="font-mono text-[#F9FAFB]">
                    {emailOrUsername || 'your account'}
                  </strong>
                  .
                </span>
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                autoFocus
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="h-11 w-full rounded-lg border border-[#6B7280]/50 bg-[#050814] px-3.5 font-mono text-base tracking-[0.3em] text-[#F9FAFB] focus:border-[#F9FAFB] focus:outline-none"
                placeholder="000000"
              />
              <button
                type="button"
                onClick={() => {
                  setNeeds2fa(false);
                  setPendingGoogleCode(null);
                  setPendingGoogleCredential(null);
                  setTotpCode('');
                  setErrorMsg(null);
                }}
                className="text-[11px] text-[#9CA3AF] underline hover:text-[#F9FAFB]"
              >
                ← Back to sign in
              </button>
            </div>
          )}

          {!needs2fa && method === 'password' && (
            <div className="flex justify-end">
              <Link
                to="/forgot-password"
                className="text-xs text-[#9CA3AF] hover:text-[#F9FAFB] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#EF4444]">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={
              loginMutation.isPending ||
              googleExchangeMutation.isPending ||
              googleIdTokenMutation.isPending
            }
            className="h-11 w-full rounded-lg bg-[#F9FAFB] text-sm font-semibold text-[#050814] transition-colors hover:bg-[#E5E7EB] disabled:opacity-50"
          >
            {loginMutation.isPending ||
            googleExchangeMutation.isPending ||
            googleIdTokenMutation.isPending
              ? 'Signing in...'
              : needs2fa
                ? 'Verify & Sign in'
                : method === 'mail_otp'
                  ? 'Verify code & Sign in'
                  : 'Sign in'}
          </button>
        </form>

        {!needs2fa && (
          <div className="mt-5 space-y-3">
            <div className="flex items-center gap-3 text-[11px] text-[#6B7280]">
              <span className="h-px flex-1 bg-[#1F2937]" />
              <span>Or sign in with</span>
              <span className="h-px flex-1 bg-[#1F2937]" />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <ContinueWithGoogleButton
                compact
                onCredential={(credential) => {
                  setErrorMsg(null);
                  googleIdTokenMutation.mutate({ credential });
                }}
              />

              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setPasskeyHostNotice(false);
                  passkeyMutation.mutate();
                }}
                disabled={passkeyMutation.isPending}
                className="flex h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#6B7280]/35 bg-[#050814] px-3 text-xs font-medium text-[#F9FAFB] transition-colors hover:border-[#F9FAFB]/60 hover:bg-[#1F2937] disabled:opacity-50"
              >
                <Fingerprint className="h-4 w-4 text-[#F9FAFB]" />
                <span>{passkeyMutation.isPending ? 'Waiting...' : 'Passkey'}</span>
              </button>
            </div>

            {passkeyHostNotice && (
              <div className="rounded-lg border border-[#6B7280]/35 bg-[#050814] p-2.5 text-center">
                <a
                  href={getLocalhostOriginUrl()}
                  className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#F9FAFB] underline"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Open localhost:5173/login for Passkey →
                </a>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                demoLoginMutation.mutate();
              }}
              disabled={demoLoginMutation.isPending}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#F0B90B]/40 bg-[#F0B90B]/10 px-4 py-3 text-left transition-colors hover:border-[#F0B90B] hover:bg-[#F0B90B]/15 disabled:opacity-50"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#F0B90B]">
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>{demoLoginMutation.isPending ? 'Loading Demo Account...' : 'Try Demo Account'}</span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[10px] text-[#9CA3AF]">
                  $25,000 USDT · 0.25 BTC · 3 ETH · 25 SOL (paper funds)
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-[#F0B90B]" />
            </button>
          </div>
        )}
      </div>
    </AuthSplitShell>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const { applySession, applyPreviewSession } = useAuth();
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const registerMutation = useMutation({
    mutationFn: () => {
      if (!getApiBaseUrl()) {
        throw new ApiError(
          0,
          'STATIC_HOST',
          'Email registration requires a running backend API. Use "Continue with Google" for preview access on GitHub Pages.',
        );
      }
      return exchangeApi.register({
        email: email.trim().toLowerCase(),
        username: username.trim(),
        password,
      });
    },
    onSuccess: (session) => {
      applySession(session);
      if (session.devEmailVerificationToken) {
        sessionStorage.setItem('vx_dev_verify_token', session.devEmailVerificationToken);
      }
      navigate('/exchange/BTC-USDT', { replace: true });
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        return;
      }
      setErrorMsg('Registration failed. Please check your details and try again.');
    },
  });

  return (
    <AuthSplitShell>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight text-[#F9FAFB]">
          Create an account
        </h1>
        <p className="mt-2 text-xs text-[#9CA3AF]">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-[#F9FAFB] underline hover:text-[#E5E7EB]">
            Log in
          </Link>
        </p>

        <form
          className="mt-6 space-y-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!acceptedTerms) {
              setErrorMsg('Please agree to the Terms & Conditions to continue.');
              return;
            }
            const cleanUser = username.trim();
            if (!/^[a-zA-Z0-9_]{3,32}$/.test(cleanUser)) {
              setErrorMsg('Username must be 3–32 characters using letters, numbers, or underscores.');
              return;
            }
            if (password.length < 10) {
              setErrorMsg('Password must be at least 10 characters long.');
              return;
            }
            setErrorMsg(null);
            registerMutation.mutate();
          }}
        >
          <input
            type="text"
            required
            minLength={3}
            maxLength={32}
            aria-label="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="h-11 w-full rounded-lg border border-[#1F2937] bg-[#1F2937]/55 px-3.5 text-sm text-[#F9FAFB] placeholder:text-[#6B7280] focus:border-[#F9FAFB] focus:outline-none"
            placeholder="Username (letters, numbers, _)"
          />

          <input
            type="email"
            required
            aria-label="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-11 w-full rounded-lg border border-[#1F2937] bg-[#1F2937]/55 px-3.5 text-sm text-[#F9FAFB] placeholder:text-[#6B7280] focus:border-[#F9FAFB] focus:outline-none"
            placeholder="Email"
          />

          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              required
              minLength={10}
              aria-label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-11 w-full rounded-lg border border-[#1F2937] bg-[#1F2937]/55 px-3.5 pr-10 text-sm text-[#F9FAFB] placeholder:text-[#6B7280] focus:border-[#F9FAFB] focus:outline-none"
              placeholder="Password (min 10 chars)"
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#F9FAFB]"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs text-[#9CA3AF]">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="h-4 w-4 rounded border-[#6B7280] accent-[#F9FAFB]"
            />
            <span>
              I agree to the{' '}
              <span className="text-[#F9FAFB] underline">Paper-Trading Terms &amp; Disclaimer</span>
            </span>
          </label>

          {errorMsg && (
            <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#EF4444]">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={registerMutation.isPending}
            className="h-11 w-full rounded-lg bg-[#F9FAFB] text-sm font-semibold text-[#050814] transition-colors hover:bg-[#E5E7EB] disabled:opacity-50"
          >
            {registerMutation.isPending ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <div className="mt-5 space-y-3">
          <div className="flex items-center gap-3 text-[11px] text-[#6B7280]">
            <span className="h-px flex-1 bg-[#1F2937]" />
            <span>Or register with</span>
            <span className="h-px flex-1 bg-[#1F2937]" />
          </div>

          <ContinueWithGoogleButton
            onCredential={(credential) => {
              setErrorMsg(null);
              if (!getApiBaseUrl()) {
                const claims = decodeGoogleJwtClaims(credential);
                if (claims?.email) {
                  applyPreviewSession({ email: claims.email, displayName: claims.name });
                  navigate('/exchange/BTC-USDT', { replace: true });
                  return;
                }
                setErrorMsg('Unable to read Google profile claims.');
                return;
              }
              exchangeApi
                .loginWithGoogleIdToken({ credential })
                .then((session) => {
                  applySession(session);
                  navigate('/exchange/BTC-USDT', { replace: true });
                })
                .catch((err) => {
                  if (err instanceof ApiError && err.code === 'TWO_FACTOR_REQUIRED') {
                    navigate('/login');
                    return;
                  }
                  const isStaticOrOffline =
                    !(err instanceof ApiError) ||
                    err.status === 0 ||
                    err.status === 404 ||
                    err.status === 405;
                  if (isStaticOrOffline) {
                    const claims = decodeGoogleJwtClaims(credential);
                    if (claims?.email) {
                      applyPreviewSession({ email: claims.email, displayName: claims.name });
                      navigate('/exchange/BTC-USDT', { replace: true });
                      return;
                    }
                  }
                  setErrorMsg(err instanceof ApiError ? err.message : 'Google sign-in failed');
                });
            }}
          />
        </div>
      </div>
    </AuthSplitShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [otpInfo, setOtpInfo] = useState<{
    maskedEmail: string;
    deliveredVia: 'smtp' | 'dev_preview';
    devCode?: string;
    body?: string;
  } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resetDone, setResetDone] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setTimeout(() => setResendCooldown((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [resendCooldown]);

  const requestMutation = useMutation({
    mutationFn: () => {
      if (!getApiBaseUrl()) {
        throw new ApiError(
          0,
          'STATIC_HOST',
          'Password reset OTP requires a running backend API.',
        );
      }
      return exchangeApi.forgotPassword(email.trim().toLowerCase());
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      setResetDone(false);
      setResendCooldown(30);
      setOtpInfo({
        maskedEmail: res.maskedEmail ?? email.trim().toLowerCase(),
        deliveredVia: res.deliveredVia ?? 'dev_preview',
        devCode: res.devResetToken,
        body: res.devInboxPreview?.body,
      });
      if (res.deliveredVia === 'smtp') {
        setStatus(`6-digit reset OTP sent to ${res.maskedEmail ?? email}. Check your Gmail inbox.`);
      } else {
        setStatus(
          res.smtpWarning
            ? `Gmail SMTP unavailable — dev preview code generated for ${res.maskedEmail ?? email}.`
            : `Reset OTP ready for ${res.maskedEmail ?? email}.`,
        );
      }
    },
    onError: (err) => {
      setStatus(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to send reset OTP.');
    },
  });

  const resetMutation = useMutation({
    mutationFn: () =>
      exchangeApi.resetPassword({
        email: email.trim().toLowerCase(),
        token: otpCode.trim(),
        newPassword,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setResetDone(true);
      setStatus('Password updated and all prior sessions revoked. You can now sign in.');
    },
    onError: (err) => {
      setStatus(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to reset password.');
    },
  });

  return (
    <AuthSplitShell>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight text-[#F9FAFB]">Password recovery</h1>
        <p className="mt-2 text-xs text-[#9CA3AF]">
          Remembered your password?{' '}
          <Link to="/login" className="font-medium text-[#F9FAFB] underline hover:text-[#E5E7EB]">
            Back to login
          </Link>
        </p>

        <form
          className="mt-6 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setErrorMsg(null);
            requestMutation.mutate();
          }}
        >
          <input
            type="email"
            required
            aria-label="Account email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Gmail / account email"
            className="h-11 w-full rounded-lg border border-[#1F2937] bg-[#1F2937]/55 px-3.5 text-sm text-[#F9FAFB] placeholder:text-[#6B7280] focus:border-[#F9FAFB] focus:outline-none"
          />
          <button
            type="submit"
            disabled={requestMutation.isPending || resendCooldown > 0}
            className="h-11 w-full rounded-lg bg-[#F9FAFB] text-sm font-semibold text-[#050814] transition-colors hover:bg-[#E5E7EB] disabled:opacity-50"
          >
            {requestMutation.isPending
              ? 'Sending Gmail OTP...'
              : resendCooldown > 0
                ? `Resend OTP in ${resendCooldown}s`
                : otpInfo
                  ? 'Resend 6-digit OTP'
                  : 'Send 6-digit Gmail OTP'}
          </button>
        </form>

        {otpInfo && (
          <div className="mt-4 space-y-1.5 rounded-lg border border-[#1F2937] bg-[#050814] p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-[#10B981]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {otpInfo.deliveredVia === 'smtp'
                  ? `Sent to ${otpInfo.maskedEmail}`
                  : `Code ready for ${otpInfo.maskedEmail}`}
              </span>
              {otpInfo.devCode && (
                <button
                  type="button"
                  onClick={() => setOtpCode(otpInfo.devCode ?? '')}
                  className="rounded border border-[#6B7280]/40 px-2 py-0.5 font-mono text-[10px] text-[#F9FAFB] hover:border-[#F9FAFB]"
                >
                  Fill {otpInfo.devCode}
                </button>
              )}
            </div>
            {otpInfo.body && (
              <p className="font-mono text-[10px] leading-relaxed text-[#9CA3AF]">{otpInfo.body}</p>
            )}
          </div>
        )}

        <form
          className="mt-5 space-y-3 border-t border-[#1F2937] pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            setErrorMsg(null);
            if (!/^\d{6}$/.test(otpCode.trim())) {
              setErrorMsg('Enter the 6-digit OTP code from your email.');
              return;
            }
            if (newPassword.length < 10) {
              setErrorMsg('New password must be at least 10 characters.');
              return;
            }
            resetMutation.mutate();
          }}
        >
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            required
            aria-label="6-digit OTP code"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="6-digit Gmail OTP"
            className="h-11 w-full rounded-lg border border-[#1F2937] bg-[#1F2937]/55 px-3.5 font-mono text-sm tracking-[0.2em] text-[#F9FAFB] placeholder:tracking-normal placeholder:text-[#6B7280] focus:border-[#F9FAFB] focus:outline-none"
          />
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              required
              minLength={10}
              aria-label="New password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 10 chars)"
              className="h-11 w-full rounded-lg border border-[#1F2937] bg-[#1F2937]/55 px-3.5 pr-10 text-sm text-[#F9FAFB] placeholder:text-[#6B7280] focus:border-[#F9FAFB] focus:outline-none"
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#F9FAFB]"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={resetMutation.isPending}
            className="h-11 w-full rounded-lg border border-[#6B7280]/40 bg-[#050814] text-xs font-semibold text-[#F9FAFB] transition-colors hover:border-[#F9FAFB] disabled:opacity-50"
          >
            {resetMutation.isPending ? 'Updating password...' : 'Verify OTP & Reset Password'}
          </button>
        </form>

        {errorMsg && (
          <div className="mt-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#EF4444]">
            {errorMsg}
          </div>
        )}
        {status && (
          <div className="mt-3 space-y-2 text-xs font-medium text-[#10B981]">
            <p>{status}</p>
            {resetDone && (
              <Link to="/login" className="inline-block text-[#F9FAFB] underline">
                Sign in with your new password →
              </Link>
            )}
          </div>
        )}
      </div>
    </AuthSplitShell>
  );
}
