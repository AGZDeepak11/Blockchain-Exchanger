import { z } from 'zod';
import { RoleType } from '../enums.js';

export const RegisterRequestSchema = z.object({
  email: z.string().email().max(255),
  username: z
    .string()
    .min(3)
    .max(32)
    .regex(/^[a-zA-Z0-9_]+$/, 'Username may contain only letters, numbers, and underscores'),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(128),
});

export const LoginRequestSchema = z.object({
  emailOrUsername: z.string().min(3).max(255),
  password: z.string().min(1).max(128),
  totpCode: z.string().length(6).optional(),
});

export const RefreshTokenRequestSchema = z.object({
  refreshToken: z.string().min(16),
});

export const VerifyEmailRequestSchema = z.object({
  token: z.string().min(6),
});

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().email(),
});

export const ResetPasswordRequestSchema = z.object({
  email: z.string().email().optional(),
  token: z.string().min(6, 'Enter the 6-digit OTP code or reset token'),
  newPassword: z.string().min(10, 'Password must be at least 10 characters').max(128),
});

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(10).max(128),
});

export const TotpCodeSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter a 6-digit authentication code'),
});

export const MailOtpRequestSchema = z.object({
  emailOrUsername: z.string().min(3).max(255),
});

export const MailOtpLoginSchema = z.object({
  emailOrUsername: z.string().min(3).max(255),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit mail verification code'),
  totpCode: z.string().regex(/^\d{6}$/, 'Enter a 6-digit authenticator code').optional(),
});

export const PasskeyRegisterOptionsSchema = z.object({
  label: z.string().trim().min(1).max(64).optional(),
});

export const PasskeyRegisterVerifySchema = z.object({
  label: z.string().trim().min(1).max(64).optional(),
  credentialId: z.string().min(8).max(512),
  rawId: z.string().min(8).max(512),
  attestationObject: z.string().min(16),
  clientDataJSON: z.string().min(16),
  transports: z.array(z.string().max(32)).max(8).optional(),
});

export const PasskeyLoginOptionsSchema = z.object({
  emailOrUsername: z.string().trim().max(255).optional(),
});

export const PasskeyLoginVerifySchema = z.object({
  challengeToken: z.string().min(12).max(128),
  credentialId: z.string().min(8).max(512),
  rawId: z.string().min(8).max(512),
  authenticatorData: z.string().min(16),
  clientDataJSON: z.string().min(16),
  signature: z.string().min(16),
  userHandle: z.string().nullable().optional(),
});

export const GoogleExchangeCodeSchema = z.object({
  code: z.string().min(8).max(256),
  totpCode: z.string().regex(/^\d{6}$/, 'Enter a 6-digit authenticator code').optional(),
});

export const GoogleIdTokenLoginSchema = z.object({
  credential: z.string().min(20).max(8192),
  totpCode: z.string().regex(/^\d{6}$/, 'Enter a 6-digit authenticator code').optional(),
});

export interface GoogleOAuthStatusResponse {
  configured: boolean;
  idTokenFlowConfigured: boolean;
  oauthCodeFlowConfigured: boolean;
  clientId?: string;
  gmailSmtpConfigured: boolean;
  callbackUrl: string;
}

export interface PasskeyDto {
  id: string;
  label: string;
  credentialId: string;
  transports: string[];
  createdAt: string;
  lastUsedAt: string | null;
}

export interface AuthenticatedUserDto {
  id: string;
  email: string;
  username: string;
  status: string;
  emailVerifiedAt: string | null;
  twoFactorEnabled: boolean;
  passkeyCount?: number;
  isSimulatedAccount: boolean;
  roles: RoleType[];
  kycStatus: string;
  createdAt: string;
}

export interface AuthSessionResponse {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  user: AuthenticatedUserDto;
}

export interface SessionDto {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}
