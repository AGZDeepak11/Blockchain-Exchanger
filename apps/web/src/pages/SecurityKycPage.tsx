import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fingerprint, KeyRound, Mail, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { GlassPanel } from '../components/GlassPrimitives';
import { ApiError, exchangeApi } from '../lib/exchange-api';
import { useAuth } from '../lib/auth-context';
import {
  createBrowserPasskey,
  getLocalhostOriginUrl,
  isIpHostnameForWebAuthn,
  isWebAuthnSupported,
} from '../lib/passkey';

export function SecurityKycPage() {
  const { user, isAuthenticated, isLoading: authLoading, refreshUser } = useAuth();
  const queryClient = useQueryClient();

  const [totpSetup, setTotpSetup] = useState<{ secret: string; qrCodeDataUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passkeyLabel, setPasskeyLabel] = useState('Mac / Windows Hello Passkey');
  const [verifyToken, setVerifyToken] = useState(
    () => sessionStorage.getItem('vx_dev_verify_token') ?? '',
  );
  const [devEmailCodePreview, setDevEmailCodePreview] = useState<string | null>(null);
  const [kycForm, setKycForm] = useState({
    fullName: '',
    countryCode: 'US',
    documentType: 'PASSPORT' as 'PASSPORT' | 'NATIONAL_ID' | 'DRIVERS_LICENSE',
    documentRef: '',
  });
  const [feedback, setFeedback] = useState<string | null>(null);

  const { data: sessions = [] } = useQuery({
    queryKey: ['sessions'],
    queryFn: exchangeApi.getSessions,
    enabled: isAuthenticated,
  });

  const { data: passkeys = [] } = useQuery({
    queryKey: ['passkeys'],
    queryFn: exchangeApi.listPasskeys,
    enabled: isAuthenticated,
  });

  const addPasskeyMutation = useMutation({
    mutationFn: async () => {
      if (isIpHostnameForWebAuthn()) {
        throw new Error(
          'Passkey creation requires http://localhost:5173/settings instead of 127.0.0.1.',
        );
      }
      if (!isWebAuthnSupported()) {
        throw new Error('This browser does not support WebAuthn Passkeys.');
      }
      const options = await exchangeApi.getPasskeyRegisterOptions();
      const attestation = await createBrowserPasskey(options);
      return exchangeApi.verifyPasskeyRegistration({
        label: passkeyLabel.trim() || 'Device Passkey',
        ...attestation,
      });
    },
    onSuccess: (created) => {
      setFeedback(`Passkey "${created.label}" enrolled cleanly.`);
      void queryClient.invalidateQueries({ queryKey: ['passkeys'] });
      void refreshUser();
    },
    onError: (err) =>
      setFeedback(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to register Passkey',
      ),
  });

  const deletePasskeyMutation = useMutation({
    mutationFn: (id: string) => exchangeApi.deletePasskey(id),
    onSuccess: () => {
      setFeedback('Passkey removed from your account.');
      void queryClient.invalidateQueries({ queryKey: ['passkeys'] });
      void refreshUser();
    },
    onError: (e) => setFeedback(e instanceof ApiError ? e.message : 'Failed to remove passkey'),
  });

  const setup2faMutation = useMutation({
    mutationFn: exchangeApi.setup2fa,
    onSuccess: (res) => setTotpSetup({ secret: res.secret, qrCodeDataUrl: res.qrCodeDataUrl }),
  });

  const enable2faMutation = useMutation({
    mutationFn: () => exchangeApi.enable2fa(totpCode),
    onSuccess: () => {
      setTotpSetup(null);
      setTotpCode('');
      setFeedback('Two-factor authentication enabled.');
      void refreshUser();
    },
    onError: (e) => setFeedback(e instanceof ApiError ? e.message : 'Failed to enable 2FA'),
  });

  const disable2faMutation = useMutation({
    mutationFn: () => exchangeApi.disable2fa(totpCode),
    onSuccess: () => {
      setTotpCode('');
      setFeedback('Two-factor authentication disabled.');
      void refreshUser();
    },
    onError: (e) => setFeedback(e instanceof ApiError ? e.message : 'Failed to disable 2FA'),
  });

  const changePasswordMutation = useMutation({
    mutationFn: () => exchangeApi.changePassword({ currentPassword, newPassword }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setFeedback('Password updated cleanly.');
    },
    onError: (e) => setFeedback(e instanceof ApiError ? e.message : 'Failed to change password'),
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (id: string) => exchangeApi.revokeSession(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['sessions'] }),
  });

  const kycMutation = useMutation({
    mutationFn: () => exchangeApi.submitKyc(kycForm),
    onSuccess: () => {
      setFeedback('KYC submission recorded and queued for compliance review.');
      void refreshUser();
    },
    onError: (e) => setFeedback(e instanceof ApiError ? e.message : 'KYC submission failed'),
  });

  const requestVerifyMutation = useMutation({
    mutationFn: exchangeApi.requestEmailVerification,
    onSuccess: (res) => {
      if (res.devEmailVerificationToken) {
        setDevEmailCodePreview(res.devEmailVerificationToken);
      }
      setFeedback(`6-digit verification code sent to ${res.maskedEmail ?? 'your email'}.`);
    },
  });

  const verifyEmailMutation = useMutation({
    mutationFn: () =>
      /^\d{6}$/.test(verifyToken.trim())
        ? exchangeApi.verifyEmailCode(verifyToken.trim())
        : exchangeApi.verifyEmail(verifyToken.trim()),
    onSuccess: () => {
      sessionStorage.removeItem('vx_dev_verify_token');
      setDevEmailCodePreview(null);
      setVerifyToken('');
      setFeedback('Email verified!');
      void refreshUser();
    },
    onError: (e) => setFeedback(e instanceof ApiError ? e.message : 'Email verification failed'),
  });

  if (!authLoading && !isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <GlassPanel className="p-5">
        <h1 className="text-xl font-semibold text-[#EAECEF]">Account Security, 2FA &amp; KYC</h1>
        <p className="mt-1 text-xs text-[#848E9C]">
          Manage account verification, TOTP two-factor authentication, password security, and active
          sessions.
        </p>
      </GlassPanel>

      {feedback && (
        <div className="vx-blur-in rounded-xl border border-[#5E6673]/40 bg-[#2B3139]/90 px-4 py-3 text-xs font-medium text-blue-900 backdrop-blur-md">
          {feedback}
        </div>
      )}

      <div className="grid items-stretch gap-6 md:grid-cols-2">
        {/* Profile & Email Verification */}
        <GlassPanel className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#EAECEF]">
              <ShieldCheck className="h-4 w-4 text-[#EAECEF]" />
              Profile &amp; Verification Status
            </div>
            <div className="glass-inset mt-4 space-y-2.5 rounded-xl p-3.5 font-mono text-xs">
              <div className="flex justify-between">
                <span className="text-[#848E9C]">Email</span>
                <span className="font-medium text-[#EAECEF]">{user?.email}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848E9C]">Username</span>
                <span className="font-medium text-[#EAECEF]">{user?.username}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848E9C]">Email Verified</span>
                <span
                  className={`font-semibold ${
                    user?.emailVerifiedAt ? 'text-[#0ECB81]' : 'text-[#F59E0B]'
                  }`}
                >
                  {user?.emailVerifiedAt ? 'VERIFIED' : 'PENDING'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848E9C]">KYC Status</span>
                <span className="font-semibold text-[#EAECEF]">{user?.kycStatus}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848E9C]">Fee Tier</span>
                <span className="font-medium text-[#EAECEF]">
                  {user?.feeTier?.name ?? 'VIP_0_STANDARD'}
                </span>
              </div>
            </div>
          </div>

          {!user?.emailVerifiedAt && (
            <div className="mt-4 space-y-2.5 border-t border-[#2B3139] pt-4">
              <div className="flex items-center justify-between text-[11px] font-medium">
                <span className="inline-flex items-center gap-1.5 text-[#848E9C]">
                  <Mail className="h-3.5 w-3.5 text-[#F0B90B]" />
                  Mail OTP Verification
                </span>
                <button
                  type="button"
                  onClick={() => requestVerifyMutation.mutate()}
                  disabled={requestVerifyMutation.isPending}
                  className="font-mono text-[11px] font-semibold text-[#EAECEF] hover:underline"
                >
                  {requestVerifyMutation.isPending ? 'Sending...' : 'Send 6-Digit Mail Code'}
                </button>
              </div>
              {devEmailCodePreview && (
                <div className="glass-inset flex items-center justify-between rounded-lg px-3 py-1.5 font-mono text-[10px]">
                  <span className="text-[#848E9C]">
                    Local Mail Code: <strong className="text-[#EAECEF]">{devEmailCodePreview}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setVerifyToken(devEmailCodePreview)}
                    className="font-semibold text-[#EAECEF] underline"
                  >
                    Fill
                  </button>
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={verifyToken}
                  onChange={(e) => setVerifyToken(e.target.value)}
                  placeholder="6-digit mail code or token"
                  className="glass-input flex-1 rounded-xl px-3 py-2 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => verifyEmailMutation.mutate()}
                  disabled={!verifyToken.trim() || verifyEmailMutation.isPending}
                  className="vx-btn-gold rounded-xl px-3.5 py-2 text-xs disabled:opacity-50"
                >
                  Verify
                </button>
              </div>
            </div>
          )}
        </GlassPanel>

        {/* TOTP 2FA */}
        <GlassPanel className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#EAECEF]">
                <Smartphone className="h-4 w-4 text-[#EAECEF]" />
                Two-Factor Authentication (TOTP)
              </div>
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  user?.twoFactorEnabled
                    ? 'border border-[#0ECB81]/35 bg-[#0ECB81]/12 text-[#0ECB81]'
                    : 'border border-[#2B3139] bg-[#161A1E] text-[#848E9C]'
                }`}
              >
                {user?.twoFactorEnabled ? 'ENABLED' : 'DISABLED'}
              </span>
            </div>

            {!user?.twoFactorEnabled ? (
              <div className="mt-4 space-y-3">
                {!totpSetup ? (
                  <button
                    type="button"
                    onClick={() => setup2faMutation.mutate()}
                    className="vx-btn-gold rounded-xl px-4 py-2 text-xs"
                  >
                    Configure Authenticator App
                  </button>
                ) : (
                  <div className="vx-blur-in space-y-3">
                    <img
                      src={totpSetup.qrCodeDataUrl}
                      alt="2FA QR Code"
                      className="h-32 w-32 rounded-xl border border-[#2B3139] bg-[#0B0E11] p-1.5"
                    />
                    <div className="font-mono text-[11px] text-[#848E9C]">
                      Manual secret: <span className="font-semibold text-[#EAECEF]">{totpSetup.secret}</span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={6}
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        placeholder="6-digit code"
                        className="glass-input flex-1 rounded-xl px-3 py-2 font-mono text-xs text-[#EAECEF]"
                      />
                      <button
                        type="button"
                        onClick={() => enable2faMutation.mutate()}
                        className="vx-btn-buy rounded-xl px-3.5 py-2 text-xs"
                      >
                        Verify &amp; Enable
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="Enter 6-digit code to disable"
                  className="glass-input flex-1 rounded-xl px-3 py-2 font-mono text-xs text-[#EAECEF]"
                />
                <button
                  type="button"
                  onClick={() => disable2faMutation.mutate()}
                  className="rounded-xl border border-[#F6465D]/35 bg-[#F6465D]/12 px-3.5 py-2 text-xs font-medium text-[#F6465D] transition hover:bg-rose-100"
                >
                  Disable 2FA
                </button>
              </div>
            )}
          </div>
        </GlassPanel>

        {/* FIDO2 / WebAuthn Passkeys */}
        <GlassPanel className="flex flex-col justify-between p-5 md:col-span-2">
          <div id="passkeys">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Fingerprint className="h-4 w-4 text-[#F0B90B]" />
                Hardware &amp; Device Passkeys (WebAuthn)
              </div>
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  passkeys.length > 0
                    ? 'border border-[#0ECB81]/30 bg-[#0ECB81]/10 text-[#0ECB81]'
                    : 'border border-[#2B3139] bg-[#0B0E11] text-[#848E9C] dark:border-white/[0.10]'
                }`}
              >
                {passkeys.length} ENROLLED
              </span>
            </div>
            <p className="mt-1 text-xs text-[#848E9C]">
              Register Windows Hello, Touch ID, Face ID, or a FIDO2 security key for instant
              passwordless sign-in.
            </p>

            {isIpHostnameForWebAuthn() && (
              <div className="glass-inset mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border-[#F0B90B]/40 px-3.5 py-2.5 text-xs">
                <span className="text-[#848E9C]">
                  WebAuthn requires <span className="font-mono font-semibold">http://localhost</span>{' '}
                  instead of an IP address.
                </span>
                <a
                  href={getLocalhostOriginUrl()}
                  className="font-mono text-[11px] font-semibold text-[#EAECEF] underline"
                >
                  Open on localhost →
                </a>
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              <input
                type="text"
                value={passkeyLabel}
                onChange={(e) => setPasskeyLabel(e.target.value)}
                placeholder="Passkey device name"
                className="glass-input min-h-[40px] w-full flex-1 rounded-xl px-3.5 py-2 text-xs sm:min-w-[220px]"
              />
              <button
                type="button"
                disabled={addPasskeyMutation.isPending}
                onClick={() => {
                  setFeedback(null);
                  addPasskeyMutation.mutate();
                }}
                className="vx-btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs disabled:opacity-50"
              >
                <Fingerprint className="h-3.5 w-3.5" />
                {addPasskeyMutation.isPending ? 'Waiting for Device...' : 'Add Device Passkey'}
              </button>
            </div>

            {passkeys.length > 0 && (
              <div className="mt-4 divide-y divide-[#2B3139] rounded-xl border border-[#2B3139]">
                {passkeys.map((pk) => (
                  <div key={pk.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                    <div>
                      <div className="font-semibold">{pk.label}</div>
                      <div className="font-mono text-[10px] text-[#848E9C]">
                        Added {new Date(pk.createdAt).toLocaleDateString()}
                        {pk.lastUsedAt
                          ? ` · Last used ${new Date(pk.lastUsedAt).toLocaleDateString()}`
                          : ' · Never used yet'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => deletePasskeyMutation.mutate(pk.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#F6465D]/30 bg-[#F6465D]/10 px-2.5 py-1 text-[11px] font-medium text-[#F6465D] transition hover:bg-[#F6465D]/20"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </GlassPanel>

        {/* KYC Verification */}
        <GlassPanel className="p-5">
          <h2 className="text-sm font-semibold text-[#EAECEF]">Identity Verification (Simulated KYC)</h2>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              kycMutation.mutate();
            }}
          >
            <input
              type="text"
              required
              placeholder="Full Legal Name"
              value={kycForm.fullName}
              onChange={(e) => setKycForm((f) => ({ ...f, fullName: e.target.value }))}
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-xs text-[#EAECEF]"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                maxLength={8}
                placeholder="Country (e.g. US)"
                value={kycForm.countryCode}
                onChange={(e) => setKycForm((f) => ({ ...f, countryCode: e.target.value }))}
                className="glass-input rounded-xl px-3.5 py-2.5 text-xs text-[#EAECEF]"
              />
              <select
                value={kycForm.documentType}
                onChange={(e) =>
                  setKycForm((f) => ({
                    ...f,
                    documentType: e.target.value as typeof kycForm.documentType,
                  }))
                }
                className="glass-input rounded-xl px-3.5 py-2.5 text-xs text-[#EAECEF]"
              >
                <option value="PASSPORT" className="bg-[#161A1E] text-[#EAECEF]">
                  Passport
                </option>
                <option value="NATIONAL_ID" className="bg-[#161A1E] text-[#EAECEF]">
                  National ID
                </option>
                <option value="DRIVERS_LICENSE" className="bg-[#161A1E] text-[#EAECEF]">
                  Driver License
                </option>
              </select>
            </div>
            <input
              type="text"
              required
              placeholder="Simulated Document Reference"
              value={kycForm.documentRef}
              onChange={(e) => setKycForm((f) => ({ ...f, documentRef: e.target.value }))}
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-xs text-[#EAECEF]"
            />
            <button
              type="submit"
              disabled={kycMutation.isPending}
              className="vx-btn-gold h-9 w-full rounded-xl text-xs"
            >
              Submit KYC for Admin Review
            </button>
          </form>
        </GlassPanel>

        {/* Change Password */}
        <GlassPanel className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#EAECEF]">
              <KeyRound className="h-4 w-4 text-[#EAECEF]" />
              Change Password
            </div>
            <form
              id="vx-change-pw-form"
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                changePasswordMutation.mutate();
              }}
            >
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-xs text-[#EAECEF]"
              />
              <input
                type="password"
                required
                minLength={10}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (min 10 chars)"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-xs text-[#EAECEF]"
              />
            </form>
          </div>
          <button
            type="submit"
            form="vx-change-pw-form"
            disabled={changePasswordMutation.isPending}
            className="mt-4 h-9 w-full rounded-lg border border-[#2B3139] bg-[#0B0E11] text-xs font-semibold text-[#EAECEF] transition hover:border-[#F0B90B] hover:text-[#F0B90B]"
          >
            Update Password
          </button>
        </GlassPanel>
      </div>

      {/* Active Sessions */}
      <GlassPanel className="overflow-hidden">
        <div className="border-b border-[#2B3139] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#EAECEF]">Active Sessions</h2>
        </div>
        <div className="divide-y divide-[#2B3139]">
          {sessions.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-4 px-5 py-3.5 text-xs">
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono font-medium text-[#EAECEF]">
                  {s.ipAddress ?? '127.0.0.1'}{' '}
                  {s.isCurrent && (
                    <span className="ml-2 rounded-md border border-[#0ECB81]/35 bg-[#0ECB81]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#0ECB81]">
                      CURRENT
                    </span>
                  )}
                </div>
                <div className="mt-0.5 truncate font-mono text-[11px] text-[#848E9C]">
                  {s.userAgent ?? 'Browser session'}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-[#5E6673]">
                  Expires {new Date(s.expiresAt).toLocaleDateString()}
                </div>
              </div>
              {!s.isCurrent && (
                <button
                  type="button"
                  onClick={() => revokeSessionMutation.mutate(s.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#F6465D]/35 bg-[#F6465D]/12 px-2.5 py-1 text-[11px] font-medium text-[#F6465D] transition hover:bg-[#F6465D]/20"
                >
                  <Trash2 className="h-3 w-3" />
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </GlassPanel>
    </div>
  );
}
