import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Algorithm, hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import {
  AuditSeverity,
  LedgerAccountType,
  LedgerEntryDirection,
  LedgerTransactionType,
  NotificationType,
  RoleType as PrismaRoleType,
  UserStatus,
} from '@prisma/client';
import {
  AuthenticatedUserDto,
  AuthSessionResponse,
  GoogleOAuthStatusResponse,
  PasskeyDto,
  RoleType,
} from '@visionx/shared';
import { authenticator } from 'otplib';
import * as QRCode from 'qrcode';

// Allow ±2 thirty-second steps (±60s) of clock skew between mobile Authenticator apps and server clock.
authenticator.options = { window: 2 };
import { PrismaService } from '../../common/prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { AuditService } from '../audit/audit.module';
import { LedgerService } from '../ledger/ledger.module';
import { NotificationsService } from '../notifications/notifications.module';
import {
  dispatchOtpMail,
  generateSixDigitOtp,
  maskEmailAddress,
  resolveEffectiveSmtpConfig,
  SmtpConfig,
} from './mail-otp.util';
import {
  toBase64Url,
  verifyPasskeyAssertion,
  verifyPasskeyRegistration,
} from './webauthn.util';

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const REFRESH_TTL_DAYS = 7;
const ACCESS_TTL_SECONDS = 900;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
    private readonly ledgerService: LedgerService,
  ) {}

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private readPositiveIntEnv(key: string, fallback: number): number {
    const raw = this.configService.get<unknown>(key);
    const parsed = typeof raw === 'number' ? raw : Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  }

  private async hashPassword(password: string): Promise<string> {
    return argon2Hash(password, {
      algorithm: Algorithm.Argon2id,
      memoryCost: this.readPositiveIntEnv('ARGON2_MEMORY_COST', 65536),
      timeCost: this.readPositiveIntEnv('ARGON2_TIME_COST', 3),
      parallelism: this.readPositiveIntEnv('ARGON2_PARALLELISM', 1),
    });
  }

  private verifyTotpToken(rawCode: string | undefined, secret: string): boolean {
    const token = String(rawCode ?? '').replace(/\D/g, '');
    if (token.length !== 6 || !secret) return false;
    return authenticator.verify({ token, secret: secret.trim() });
  }

  private toUserDto(user: {
    id: string;
    email: string;
    username: string;
    status: UserStatus;
    emailVerifiedAt: Date | null;
    twoFactorEnabled: boolean;
    isSimulatedAccount: boolean;
    createdAt: Date;
    roles: Array<{ role: PrismaRoleType }>;
    kycRecords?: Array<{ status: string }>;
    _count?: { passkeys: number };
  }): AuthenticatedUserDto {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      twoFactorEnabled: user.twoFactorEnabled,
      passkeyCount: user._count?.passkeys ?? 0,
      isSimulatedAccount: user.isSimulatedAccount,
      roles: user.roles.map((r) => r.role as unknown as RoleType),
      kycStatus: user.kycRecords?.[0]?.status ?? 'NOT_STARTED',
      createdAt: user.createdAt.toISOString(),
    };
  }

  private async issueSessionTokens(
    user: {
      id: string;
      email: string;
      username: string;
      status: UserStatus;
      emailVerifiedAt: Date | null;
      twoFactorEnabled: boolean;
      isSimulatedAccount: boolean;
      createdAt: Date;
      roles: Array<{ role: PrismaRoleType }>;
      kycRecords?: Array<{ status: string }>;
      _count?: { passkeys: number };
    },
    meta: { ipAddress?: string; userAgent?: string },
  ): Promise<AuthSessionResponse> {
    const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
    const refreshSecretToken = randomBytes(48).toString('hex');

    const session = await this.prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: this.hashToken(refreshSecretToken),
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        expiresAt,
      },
    });

    const roles = user.roles.map((r) => r.role as unknown as RoleType);

    const accessToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        sid: session.id,
        email: user.email,
        roles,
      },
      {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
        expiresIn: `${ACCESS_TTL_SECONDS}s`,
      },
    );

    const refreshToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        sid: session.id,
        jti: refreshSecretToken,
      },
      {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
        expiresIn: `${REFRESH_TTL_DAYS}d`,
      },
    );

    return {
      accessToken,
      refreshToken,
      expiresInSeconds: ACCESS_TTL_SECONDS,
      user: this.toUserDto(user),
    };
  }

  private async createTraderAccountWithWallets(params: {
    email: string;
    username: string;
    passwordHash: string;
    emailVerifiedAt?: Date | null;
    googleSub?: string | null;
  }) {
    const defaultFeeTier = await this.prisma.feeTier.findFirst({
      where: { isDefault: true },
    });
    const activeAssets = await this.prisma.asset.findMany({
      where: { isActive: true },
    });

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: params.email,
          username: params.username,
          passwordHash: params.passwordHash,
          emailVerifiedAt: params.emailVerifiedAt ?? null,
          googleSub: params.googleSub ?? null,
          status: UserStatus.ACTIVE,
          isSimulatedAccount: true,
          feeTierId: defaultFeeTier?.id ?? null,
          roles: {
            create: { role: PrismaRoleType.TRADER },
          },
          kycRecords: {
            create: { status: 'NOT_STARTED', level: 0 },
          },
        },
        include: {
          roles: true,
          kycRecords: true,
        },
      });

      for (const asset of activeAssets) {
        await tx.wallet.create({
          data: {
            userId: user.id,
            assetId: asset.id,
            availableBalance: '0',
            lockedBalance: '0',
            isSimulated: true,
          },
        });

        await tx.ledgerAccount.createMany({
          data: [
            {
              userId: user.id,
              assetId: asset.id,
              accountType: LedgerAccountType.USER_AVAILABLE,
              code: `USR:${user.id}:${asset.symbol}:AVAILABLE`,
              balance: '0',
            },
            {
              userId: user.id,
              assetId: asset.id,
              accountType: LedgerAccountType.USER_LOCKED,
              code: `USR:${user.id}:${asset.symbol}:LOCKED`,
              balance: '0',
            },
          ],
        });
      }

      return user;
    });
  }

  async register(
    input: { email: string; username: string; password: string },
    meta: { ipAddress?: string; userAgent?: string },
  ) {
    const email = input.email.trim().toLowerCase();
    const username = input.username.trim();

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [{ email }, { username }],
      },
    });

    if (existing) {
      throw new ConflictException({
        code: 'ACCOUNT_EXISTS',
        message:
          existing.email === email
            ? 'An account with this email already exists'
            : 'This username is already taken',
      });
    }

    const passwordHash = await this.hashPassword(input.password);
    const createdUser = await this.createTraderAccountWithWallets({
      email,
      username,
      passwordHash,
    });

    const emailVerifyToken = randomBytes(24).toString('hex');
    await this.redis.setTransient(`email-verify:${emailVerifyToken}`, createdUser.id, 86400);

    await this.auditService.record({
      actorId: createdUser.id,
      action: 'USER_REGISTERED',
      targetType: 'USER',
      targetId: createdUser.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { email, username, isSimulatedAccount: true },
    });

    await this.notifications.create({
      userId: createdUser.id,
      type: NotificationType.SYSTEM_ANNOUNCEMENT,
      title: 'Welcome to Exchanger (Simulation)',
      message:
        'Your paper-trading account is ready. Visit Simulated Wallet to credit simulated USDT or crypto balances before placing spot orders.',
    });

    const session = await this.issueSessionTokens(createdUser, meta);

    return {
      ...session,
      devEmailVerificationToken:
        this.configService.get<string>('NODE_ENV') !== 'production' ? emailVerifyToken : undefined,
    };
  }

  async login(
    input: { emailOrUsername: string; password: string; totpCode?: string },
    meta: { ipAddress?: string; userAgent?: string },
  ): Promise<AuthSessionResponse> {
    const identifier = input.emailOrUsername.trim();
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: identifier.toLowerCase() }, { username: identifier }],
      },
      include: {
        roles: true,
        kycRecords: { orderBy: { createdAt: 'desc' }, take: 1 },
        _count: { select: { passkeys: true } },
      },
    });

    if (!user) {
      await this.auditService.record({
        action: 'LOGIN_FAILED_UNKNOWN_USER',
        targetType: 'AUTH',
        severity: AuditSeverity.WARNING,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        details: { identifier },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials',
      });
    }

    if (user.status === UserStatus.SUSPENDED || user.status === UserStatus.CLOSED) {
      throw new ForbiddenException({
        code: 'ACCOUNT_RESTRICTED',
        message: `Account is currently ${user.status}`,
      });
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: `Too many failed attempts. Account locked until ${user.lockedUntil.toISOString()}`,
      });
    }

    const passwordValid = await argon2Verify(user.passwordHash, input.password);
    if (!passwordValid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS;
      const lockedUntil = shouldLock
        ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000)
        : null;

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil,
        },
      });

      await this.auditService.record({
        actorId: user.id,
        action: shouldLock ? 'ACCOUNT_LOCKED_FAILED_LOGINS' : 'LOGIN_FAILED_BAD_PASSWORD',
        targetType: 'USER',
        targetId: user.id,
        severity: shouldLock ? AuditSeverity.CRITICAL : AuditSeverity.WARNING,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        details: { attempts: nextAttempts },
      });

      if (shouldLock) {
        await this.notifications.create({
          userId: user.id,
          type: NotificationType.SECURITY_ALERT,
          title: 'Security Alert: Account Temporarily Locked',
          message: `Your account was temporarily locked for ${LOCKOUT_MINUTES} minutes after ${MAX_FAILED_LOGIN_ATTEMPTS} failed login attempts.`,
        });
      }

      throw new UnauthorizedException({
        code: shouldLock ? 'ACCOUNT_LOCKED' : 'INVALID_CREDENTIALS',
        message: shouldLock
          ? `Account locked for ${LOCKOUT_MINUTES} minutes due to repeated failed attempts`
          : 'Invalid credentials',
      });
    }

    if (user.twoFactorEnabled) {
      if (!input.totpCode) {
        throw new UnauthorizedException({
          code: 'TWO_FACTOR_REQUIRED',
          message: 'Two-factor authentication code is required',
        });
      }
      if (!user.twoFactorSecretEnc) {
        throw new UnauthorizedException({
          code: 'TWO_FACTOR_MISCONFIGURED',
          message: 'Two-factor secret missing',
        });
      }
      const isTotpValid = this.verifyTotpToken(input.totpCode, user.twoFactorSecretEnc);
      if (!isTotpValid) {
        await this.auditService.record({
          actorId: user.id,
          action: 'LOGIN_FAILED_INVALID_2FA',
          targetType: 'USER',
          targetId: user.id,
          severity: AuditSeverity.WARNING,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new UnauthorizedException({
          code: 'INVALID_TWO_FACTOR_CODE',
          message: 'Invalid two-factor authentication code',
        });
      }
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil !== null) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
    }

    await this.auditService.record({
      actorId: user.id,
      action: 'USER_LOGGED_IN',
      targetType: 'USER',
      targetId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.issueSessionTokens(user, meta);
  }

  async refresh(
    refreshToken: string,
    meta: { ipAddress?: string; userAgent?: string },
  ): Promise<AuthSessionResponse> {
    let payload: { sub: string; sid: string; jti: string };
    try {
      payload = await this.jwtService.verifyAsync(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Invalid or expired refresh token',
      });
    }

    const session = await this.prisma.session.findUnique({
      where: { id: payload.sid },
      include: {
        user: {
          include: {
            roles: true,
            kycRecords: { orderBy: { createdAt: 'desc' }, take: 1 },
            _count: { select: { passkeys: true } },
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt < new Date() ||
      session.refreshTokenHash !== this.hashToken(payload.jti)
    ) {
      throw new UnauthorizedException({
        code: 'SESSION_REVOKED',
        message: 'Refresh session is no longer valid',
      });
    }

    // Rotate refresh token by revoking current session and issuing a fresh one
    await this.prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    return this.issueSessionTokens(session.user, meta);
  }

  async logout(userId: string, sessionId: string): Promise<{ loggedOut: boolean }> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.auditService.record({
      actorId: userId,
      action: 'USER_LOGGED_OUT',
      targetType: 'SESSION',
      targetId: sessionId,
    });

    return { loggedOut: true };
  }

  async verifyEmail(tokenOrCode: string, userId?: string) {
    let resolvedUserId = await this.redis.getTransient(`email-verify:${tokenOrCode}`);
    let usedOtpKey: string | null = null;

    if (!resolvedUserId && userId && /^\d{6}$/.test(tokenOrCode)) {
      const otpKey = `email-verify-otp:${userId}`;
      const storedHash = await this.redis.getTransient(otpKey);
      if (storedHash && this.hashesMatch(storedHash, this.hashToken(tokenOrCode))) {
        resolvedUserId = userId;
        usedOtpKey = otpKey;
      }
    }

    if (!resolvedUserId) {
      throw new BadRequestException({
        code: 'INVALID_VERIFICATION_TOKEN',
        message: 'Verification code or token is invalid or expired',
      });
    }

    await this.prisma.user.update({
      where: { id: resolvedUserId },
      data: { emailVerifiedAt: new Date() },
    });
    await this.redis.deleteTransient(`email-verify:${tokenOrCode}`);
    if (usedOtpKey) {
      await this.redis.deleteTransient(usedOtpKey);
    }

    await this.auditService.record({
      actorId: resolvedUserId,
      action: 'EMAIL_VERIFIED',
      targetType: 'USER',
      targetId: resolvedUserId,
    });

    return { verified: true };
  }

  private getSmtpConfig(): SmtpConfig {
    const rawSecure = this.configService.get<string>('SMTP_SECURE');
    return {
      smtpHost: this.configService.get<string>('SMTP_HOST'),
      smtpPort: this.readPositiveIntEnv('SMTP_PORT', 587),
      smtpUser: this.configService.get<string>('SMTP_USER'),
      smtpPass: this.configService.get<string>('SMTP_PASS'),
      smtpFrom: this.configService.get<string>('SMTP_FROM'),
      smtpSecure: rawSecure === 'true' ? true : rawSecure === 'false' ? false : undefined,
      gmailUser: this.configService.get<string>('GMAIL_USER'),
      gmailAppPassword: this.configService.get<string>('GMAIL_APP_PASSWORD'),
    };
  }

  async requestEmailVerification(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const code = generateSixDigitOtp();
    await this.redis.setTransient(`email-verify-otp:${userId}`, this.hashToken(code), 600);

    const dispatch = await dispatchOtpMail({
      to: user.email,
      subject: 'Exchanger Email Verification Code',
      code,
      purpose: 'verify_email',
      ...this.getSmtpConfig(),
    });

    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    return {
      sent: true,
      deliveredVia: dispatch.deliveredVia,
      maskedEmail: maskEmailAddress(user.email),
      expiresInSeconds: 600,
      devEmailVerificationToken: !isProd ? code : undefined,
      devInboxPreview: !isProd ? dispatch.preview : undefined,
    };
  }

  private hashesMatch(expectedHex: string, candidateHex: string): boolean {
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(candidateHex, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private resolveAllowedWebAuthnOrigins(): string[] {
    const raw =
      this.configService.get<string>('CORS_ORIGINS') ??
      'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5174,http://localhost:5174';
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  private resolveWebAuthnRpId(originHeader?: string): string {
    const configured = this.configService.get<string>('WEBAUTHN_RP_ID')?.trim();
    if (configured) return configured;

    if (originHeader) {
      try {
        const hostname = new URL(originHeader).hostname;
        if (hostname === 'localhost' || !/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
          return hostname;
        }
      } catch {
        // Fallback below
      }
    }
    return 'localhost';
  }

  async requestMailOtp(emailOrUsername: string) {
    const identifier = emailOrUsername.trim();
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: identifier.toLowerCase() }, { username: identifier }],
      },
    });

    if (!user || user.status === UserStatus.SUSPENDED || user.status === UserStatus.CLOSED) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_NOT_FOUND',
        message: 'No active account found for this email. Create an account first or continue with Google.',
      });
    }

    const code = generateSixDigitOtp();
    await this.redis.setTransient(
      `mail-otp:${user.id}`,
      JSON.stringify({ codeHash: this.hashToken(code), attempts: 0 }),
      300,
    );

    const dispatch = await dispatchOtpMail({
      to: user.email,
      subject: 'Your Exchanger Sign-In Verification Code',
      code,
      purpose: 'login',
      ...this.getSmtpConfig(),
    });

    await this.auditService.record({
      actorId: user.id,
      action: 'MAIL_OTP_REQUESTED',
      targetType: 'USER',
      targetId: user.id,
      details: { deliveredVia: dispatch.deliveredVia },
    });

    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    const sentViaSmtp = dispatch.deliveredVia === 'smtp';
    return {
      sent: true,
      maskedEmail: maskEmailAddress(user.email),
      expiresInSeconds: 300,
      deliveredVia: dispatch.deliveredVia,
      // Only return inline dev OTP when SMTP did not deliver to a real inbox
      devOtpCode: !isProd && !sentViaSmtp ? code : undefined,
      devInboxPreview: !isProd ? dispatch.preview : undefined,
      smtpWarning: !isProd ? dispatch.smtpError : undefined,
    };
  }

  async loginWithMailOtp(
    input: { emailOrUsername: string; code: string; totpCode?: string },
    meta: { ipAddress?: string; userAgent?: string },
  ): Promise<AuthSessionResponse> {
    const identifier = input.emailOrUsername.trim();
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: identifier.toLowerCase() }, { username: identifier }],
      },
      include: {
        roles: true,
        kycRecords: { orderBy: { createdAt: 'desc' }, take: 1 },
        _count: { select: { passkeys: true } },
      },
    });

    if (!user) {
      throw new UnauthorizedException({
        code: 'INVALID_MAIL_OTP',
        message: 'Invalid or expired mail verification code',
      });
    }

    if (user.status === UserStatus.SUSPENDED || user.status === UserStatus.CLOSED) {
      throw new ForbiddenException({
        code: 'ACCOUNT_RESTRICTED',
        message: `Account is currently ${user.status}`,
      });
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: `Too many failed attempts. Account locked until ${user.lockedUntil.toISOString()}`,
      });
    }

    const otpKey = `mail-otp:${user.id}`;
    const rawState = await this.redis.getTransient(otpKey);
    if (!rawState) {
      throw new UnauthorizedException({
        code: 'INVALID_MAIL_OTP',
        message: 'Mail code expired or not requested. Request a fresh code.',
      });
    }

    const state = JSON.parse(rawState) as { codeHash: string; attempts: number };
    const candidateHash = this.hashToken(input.code.trim());
    if (!this.hashesMatch(state.codeHash, candidateHash)) {
      const nextAttempts = state.attempts + 1;
      if (nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
        await this.redis.deleteTransient(otpKey);
      } else {
        await this.redis.setTransient(
          otpKey,
          JSON.stringify({ codeHash: state.codeHash, attempts: nextAttempts }),
          300,
        );
      }
      throw new UnauthorizedException({
        code: 'INVALID_MAIL_OTP',
        message: 'Incorrect 6-digit mail verification code',
      });
    }

    if (user.twoFactorEnabled) {
      if (!input.totpCode) {
        throw new UnauthorizedException({
          code: 'TWO_FACTOR_REQUIRED',
          message: 'Two-factor authenticator code is required',
        });
      }
      if (
        !user.twoFactorSecretEnc ||
        !this.verifyTotpToken(input.totpCode, user.twoFactorSecretEnc)
      ) {
        throw new UnauthorizedException({
          code: 'INVALID_TWO_FACTOR_CODE',
          message:
            'Invalid authenticator code. Wait for the latest 6-digit code and ensure your device clock is set to automatic.',
        });
      }
    }

    await this.redis.deleteTransient(otpKey);

    const refreshedUser =
      !user.emailVerifiedAt || user.failedLoginAttempts > 0 || user.lockedUntil !== null
        ? await this.prisma.user.update({
            where: { id: user.id },
            data: {
              emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
              failedLoginAttempts: 0,
              lockedUntil: null,
            },
            include: {
              roles: true,
              kycRecords: { orderBy: { createdAt: 'desc' }, take: 1 },
              _count: { select: { passkeys: true } },
            },
          })
        : user;

    await this.auditService.record({
      actorId: user.id,
      action: 'USER_LOGGED_IN_MAIL_OTP',
      targetType: 'USER',
      targetId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.issueSessionTokens(refreshedUser, meta);
  }

  async listPasskeys(userId: string): Promise<PasskeyDto[]> {
    const rows = await this.prisma.passkeyCredential.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      credentialId: row.credentialId,
      transports: row.transports,
      createdAt: row.createdAt.toISOString(),
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    }));
  }

  async deletePasskey(userId: string, passkeyId: string) {
    const deleted = await this.prisma.passkeyCredential.deleteMany({
      where: { id: passkeyId, userId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException({
        code: 'PASSKEY_NOT_FOUND',
        message: 'Passkey not found',
      });
    }
    await this.auditService.record({
      actorId: userId,
      action: 'PASSKEY_REMOVED',
      targetType: 'PASSKEY',
      targetId: passkeyId,
      severity: AuditSeverity.WARNING,
    });
    return { deleted: true };
  }

  async getPasskeyRegistrationOptions(userId: string, originHeader?: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { passkeys: true },
    });

    const rpId = this.resolveWebAuthnRpId(originHeader);
    const challenge = toBase64Url(randomBytes(32));
    await this.redis.setTransient(
      `passkey-reg:${userId}`,
      JSON.stringify({ challenge, rpId }),
      300,
    );

    return {
      rp: { name: 'Exchanger', id: rpId },
      user: {
        id: toBase64Url(Buffer.from(user.id, 'utf8')),
        name: user.email,
        displayName: user.username,
      },
      challenge,
      pubKeyCredParams: [
        { type: 'public-key' as const, alg: -7 },
        { type: 'public-key' as const, alg: -257 },
        { type: 'public-key' as const, alg: -8 },
      ],
      timeout: 60000,
      attestation: 'none' as const,
      excludeCredentials: user.passkeys.map((pk) => ({
        id: pk.credentialId,
        type: 'public-key' as const,
        transports: pk.transports,
      })),
      authenticatorSelection: {
        residentKey: 'preferred' as const,
        requireResidentKey: false,
        userVerification: 'preferred' as const,
      },
    };
  }

  async verifyPasskeyRegistration(
    userId: string,
    input: {
      label?: string;
      credentialId: string;
      rawId: string;
      attestationObject: string;
      clientDataJSON: string;
      transports?: string[];
    },
  ): Promise<PasskeyDto> {
    const rawPending = await this.redis.getTransient(`passkey-reg:${userId}`);
    if (!rawPending) {
      throw new BadRequestException({
        code: 'PASSKEY_CHALLENGE_EXPIRED',
        message: 'Passkey registration session expired. Please try again.',
      });
    }

    const { challenge, rpId } = JSON.parse(rawPending) as { challenge: string; rpId: string };
    const verified = verifyPasskeyRegistration({
      attestationObject: input.attestationObject,
      clientDataJSON: input.clientDataJSON,
      expectedChallenge: challenge,
      expectedRpId: rpId,
      allowedOrigins: this.resolveAllowedWebAuthnOrigins(),
    });

    await this.redis.deleteTransient(`passkey-reg:${userId}`);

    const duplicate = await this.prisma.passkeyCredential.findUnique({
      where: { credentialId: verified.credentialId },
    });
    if (duplicate) {
      throw new ConflictException({
        code: 'PASSKEY_ALREADY_REGISTERED',
        message: 'This passkey is already registered.',
      });
    }

    const created = await this.prisma.passkeyCredential.create({
      data: {
        userId,
        credentialId: verified.credentialId,
        publicKeyPem: verified.publicKeyPem,
        algorithm: verified.algorithm,
        signCount: verified.signCount,
        transports: input.transports ?? [],
        label: input.label?.trim() || 'Device Passkey',
      },
    });

    await this.auditService.record({
      actorId: userId,
      action: 'PASSKEY_REGISTERED',
      targetType: 'PASSKEY',
      targetId: created.id,
      details: { label: created.label, algorithm: created.algorithm },
    });

    await this.notifications.create({
      userId,
      type: NotificationType.SECURITY_ALERT,
      title: 'Passkey Added',
      message: `A new hardware/device passkey ("${created.label}") was added to your account.`,
    });

    return {
      id: created.id,
      label: created.label,
      credentialId: created.credentialId,
      transports: created.transports,
      createdAt: created.createdAt.toISOString(),
      lastUsedAt: null,
    };
  }

  async getPasskeyLoginOptions(emailOrUsername?: string, originHeader?: string) {
    const rpId = this.resolveWebAuthnRpId(originHeader);
    const challenge = toBase64Url(randomBytes(32));
    const challengeToken = randomBytes(24).toString('hex');

    let allowCredentials: Array<{ id: string; type: 'public-key'; transports?: string[] }> = [];
    const identifier = emailOrUsername?.trim();
    if (identifier) {
      const user = await this.prisma.user.findFirst({
        where: {
          OR: [{ email: identifier.toLowerCase() }, { username: identifier }],
        },
        include: { passkeys: true },
      });
      if (user && user.passkeys.length > 0) {
        allowCredentials = user.passkeys.map((pk) => ({
          id: pk.credentialId,
          type: 'public-key' as const,
          transports: pk.transports,
        }));
      }
    }

    await this.redis.setTransient(
      `passkey-login:${challengeToken}`,
      JSON.stringify({ challenge, rpId }),
      300,
    );

    return {
      challengeToken,
      publicKey: {
        challenge,
        timeout: 60000,
        rpId,
        userVerification: 'preferred' as const,
        allowCredentials,
      },
    };
  }

  async verifyPasskeyLogin(
    input: {
      challengeToken: string;
      credentialId: string;
      rawId: string;
      authenticatorData: string;
      clientDataJSON: string;
      signature: string;
      userHandle?: string | null;
    },
    meta: { ipAddress?: string; userAgent?: string },
  ): Promise<AuthSessionResponse> {
    const rawState = await this.redis.getTransient(`passkey-login:${input.challengeToken}`);
    if (!rawState) {
      throw new UnauthorizedException({
        code: 'PASSKEY_CHALLENGE_EXPIRED',
        message: 'Passkey sign-in challenge expired. Please try again.',
      });
    }

    const { challenge, rpId } = JSON.parse(rawState) as { challenge: string; rpId: string };
    const passkey = await this.prisma.passkeyCredential.findUnique({
      where: { credentialId: input.credentialId },
      include: {
        user: {
          include: {
            roles: true,
            kycRecords: { orderBy: { createdAt: 'desc' }, take: 1 },
            _count: { select: { passkeys: true } },
          },
        },
      },
    });

    if (!passkey) {
      throw new UnauthorizedException({
        code: 'UNKNOWN_PASSKEY',
        message: 'No account matches this passkey. Register your passkey inside Security & KYC first.',
      });
    }

    if (
      passkey.user.status === UserStatus.SUSPENDED ||
      passkey.user.status === UserStatus.CLOSED
    ) {
      throw new ForbiddenException({
        code: 'ACCOUNT_RESTRICTED',
        message: `Account is currently ${passkey.user.status}`,
      });
    }

    const { nextSignCount } = verifyPasskeyAssertion({
      authenticatorData: input.authenticatorData,
      clientDataJSON: input.clientDataJSON,
      signature: input.signature,
      expectedChallenge: challenge,
      expectedRpId: rpId,
      allowedOrigins: this.resolveAllowedWebAuthnOrigins(),
      publicKeyPem: passkey.publicKeyPem,
      algorithm: passkey.algorithm,
      previousSignCount: passkey.signCount,
    });

    await this.redis.deleteTransient(`passkey-login:${input.challengeToken}`);

    await this.prisma.$transaction([
      this.prisma.passkeyCredential.update({
        where: { id: passkey.id },
        data: { signCount: nextSignCount, lastUsedAt: new Date() },
      }),
      ...(passkey.user.failedLoginAttempts > 0 || passkey.user.lockedUntil !== null
        ? [
            this.prisma.user.update({
              where: { id: passkey.user.id },
              data: { failedLoginAttempts: 0, lockedUntil: null },
            }),
          ]
        : []),
    ]);

    await this.auditService.record({
      actorId: passkey.user.id,
      action: 'USER_LOGGED_IN_PASSKEY',
      targetType: 'USER',
      targetId: passkey.user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { passkeyId: passkey.id, label: passkey.label },
    });

    return this.issueSessionTokens(passkey.user, meta);
  }

  async forgotPassword(email: string) {
    const normalized = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalized } });
    if (!user) {
      return {
        requested: true,
        maskedEmail: maskEmailAddress(normalized),
        deliveredVia: 'dev_preview' as const,
        expiresInSeconds: 600,
      };
    }

    const code = generateSixDigitOtp();
    await this.redis.setTransient(
      `pw-reset-otp:${normalized}`,
      JSON.stringify({ userId: user.id, codeHash: this.hashToken(code), attempts: 0 }),
      600,
    );

    const dispatch = await dispatchOtpMail({
      to: user.email,
      subject: 'Your Exchanger Password Reset Code',
      code,
      purpose: 'reset_password',
      ...this.getSmtpConfig(),
    });

    await this.auditService.record({
      actorId: user.id,
      action: 'PASSWORD_RESET_REQUESTED',
      targetType: 'USER',
      targetId: user.id,
      details: { deliveredVia: dispatch.deliveredVia },
    });

    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    return {
      requested: true,
      maskedEmail: maskEmailAddress(user.email),
      deliveredVia: dispatch.deliveredVia,
      expiresInSeconds: 600,
      devResetToken: !isProd ? code : undefined,
      devInboxPreview: !isProd ? dispatch.preview : undefined,
      smtpWarning: !isProd ? dispatch.smtpError : undefined,
    };
  }

  async resetPassword(token: string, newPassword: string, email?: string) {
    const cleanedToken = token.trim();
    let userId: string | null = null;
    let otpKeyToDelete: string | null = null;
    let legacyKeyToDelete: string | null = null;

    if (email && /^\d{6}$/.test(cleanedToken)) {
      const normalized = email.trim().toLowerCase();
      const otpKey = `pw-reset-otp:${normalized}`;
      const raw = await this.redis.getTransient(otpKey);
      if (!raw) {
        throw new BadRequestException({
          code: 'INVALID_RESET_OTP',
          message: 'Password reset code is invalid or expired. Request a new code.',
        });
      }
      const parsed = JSON.parse(raw) as { userId: string; codeHash: string; attempts: number };
      if (parsed.attempts >= 5) {
        await this.redis.deleteTransient(otpKey);
        throw new BadRequestException({
          code: 'RESET_OTP_LOCKED',
          message: 'Too many invalid attempts. Please request a new 6-digit code.',
        });
      }
      if (!this.hashesMatch(parsed.codeHash, this.hashToken(cleanedToken))) {
        await this.redis.setTransient(
          otpKey,
          JSON.stringify({ ...parsed, attempts: parsed.attempts + 1 }),
          600,
        );
        throw new BadRequestException({
          code: 'INVALID_RESET_OTP',
          message: 'Invalid 6-digit password reset code.',
        });
      }
      userId = parsed.userId;
      otpKeyToDelete = otpKey;
    } else {
      const legacyKey = `pw-reset:${cleanedToken}`;
      userId = await this.redis.getTransient(legacyKey);
      legacyKeyToDelete = legacyKey;
    }

    if (!userId) {
      throw new BadRequestException({
        code: 'INVALID_RESET_TOKEN',
        message: 'Password reset code/token is invalid or expired',
      });
    }

    const passwordHash = await this.hashPassword(newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      }),
      this.prisma.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    if (otpKeyToDelete) await this.redis.deleteTransient(otpKeyToDelete);
    if (legacyKeyToDelete) await this.redis.deleteTransient(legacyKeyToDelete);

    await this.auditService.record({
      actorId: userId,
      action: 'PASSWORD_RESET_COMPLETED',
      targetType: 'USER',
      targetId: userId,
      severity: AuditSeverity.WARNING,
    });

    return { reset: true };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const valid = await argon2Verify(user.passwordHash, currentPassword);
    if (!valid) {
      throw new UnauthorizedException({
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect',
      });
    }

    const passwordHash = await this.hashPassword(newPassword);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });

    await this.auditService.record({
      actorId: userId,
      action: 'PASSWORD_CHANGED',
      targetType: 'USER',
      targetId: userId,
      severity: AuditSeverity.WARNING,
    });

    return { changed: true };
  }

  async setupTotp(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const secret = authenticator.generateSecret();
    const otpauthUrl = authenticator.keyuri(user.email, 'Exchanger', secret);
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl);

    await this.redis.setTransient(`totp-pending:${userId}`, secret, 600);

    return {
      secret,
      otpauthUrl,
      qrCodeDataUrl,
    };
  }

  async enableTotp(userId: string, code: string) {
    const pendingSecret = await this.redis.getTransient(`totp-pending:${userId}`);
    if (!pendingSecret) {
      throw new BadRequestException({
        code: 'TOTP_SETUP_EXPIRED',
        message: 'Please initiate 2FA setup again',
      });
    }

    const valid = this.verifyTotpToken(code, pendingSecret);
    if (!valid) {
      throw new BadRequestException({
        code: 'INVALID_TOTP_CODE',
        message: 'Verification code did not match',
      });
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: true,
        twoFactorSecretEnc: pendingSecret,
      },
    });
    await this.redis.deleteTransient(`totp-pending:${userId}`);

    await this.auditService.record({
      actorId: userId,
      action: 'TWO_FACTOR_ENABLED',
      targetType: 'USER',
      targetId: userId,
    });

    await this.notifications.create({
      userId,
      type: NotificationType.SECURITY_ALERT,
      title: 'Two-Factor Authentication Enabled',
      message: 'TOTP two-factor authentication is now protecting your Exchanger account.',
    });

    return { twoFactorEnabled: true };
  }

  async disableTotp(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.twoFactorEnabled || !user.twoFactorSecretEnc) {
      throw new BadRequestException({
        code: 'TOTP_NOT_ENABLED',
        message: 'Two-factor authentication is not enabled',
      });
    }

    const valid = this.verifyTotpToken(code, user.twoFactorSecretEnc);
    if (!valid) {
      throw new BadRequestException({
        code: 'INVALID_TOTP_CODE',
        message: 'Invalid two-factor authentication code',
      });
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: false,
        twoFactorSecretEnc: null,
      },
    });

    await this.auditService.record({
      actorId: userId,
      action: 'TWO_FACTOR_DISABLED',
      targetType: 'USER',
      targetId: userId,
      severity: AuditSeverity.WARNING,
    });

    return { twoFactorEnabled: false };
  }

  private resolveGoogleCallbackUrl(): string {
    const configured = this.configService.get<string>('GOOGLE_CALLBACK_URL')?.trim();
    if (configured) return configured;
    const host = this.configService.get<string>('API_HOST') ?? '127.0.0.1';
    const port = this.readPositiveIntEnv('API_PORT', 4000);
    const prefix = this.configService.get<string>('API_PREFIX') ?? 'api/v1';
    return `http://${host}:${port}/${prefix}/auth/google/callback`;
  }

  getGoogleOAuthConfig(): GoogleOAuthStatusResponse {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID')?.trim() || undefined;
    const clientSecret = this.configService.get<string>('GOOGLE_CLIENT_SECRET')?.trim();
    const smtp = resolveEffectiveSmtpConfig(this.getSmtpConfig());
    return {
      configured: Boolean(clientId),
      idTokenFlowConfigured: Boolean(clientId),
      oauthCodeFlowConfigured: Boolean(clientId && clientSecret),
      clientId,
      gmailSmtpConfigured: smtp.configured,
      callbackUrl: this.resolveGoogleCallbackUrl(),
    };
  }

  private resolveSafeRedirectOrigin(requestedOrigin?: string): string {
    const allowed = this.resolveAllowedWebAuthnOrigins();
    if (requestedOrigin) {
      try {
        const origin = new URL(requestedOrigin).origin;
        if (allowed.includes(origin)) return origin;
      } catch {
        // Fallback below
      }
    }
    return allowed[0] ?? 'http://localhost:5173';
  }

  async buildGoogleAuthorizeUrl(requestedOrigin?: string): Promise<string> {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID')?.trim();
    const clientSecret = this.configService.get<string>('GOOGLE_CLIENT_SECRET')?.trim();
    if (!clientId || !clientSecret) {
      throw new BadRequestException({
        code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
        message:
          'Google OAuth redirect code flow requires GOOGLE_CLIENT_SECRET in apps/api/.env (or sign in using the Google Sign-In Client ID button).',
      });
    }

    const state = randomBytes(24).toString('hex');
    const redirectOrigin = this.resolveSafeRedirectOrigin(requestedOrigin);
    await this.redis.setTransient(
      `google-oauth-state:${state}`,
      JSON.stringify({ redirectOrigin }),
      300,
    );

    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', this.resolveGoogleCallbackUrl());
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('access_type', 'online');
    url.searchParams.set('prompt', 'select_account');
    url.searchParams.set('state', state);
    return url.toString();
  }

  private async pickUniqueGoogleUsername(email: string): Promise<string> {
    const rawPrefix = email.split('@')[0] ?? 'trader';
    const base =
      rawPrefix.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'trader';
    const candidate = base.length >= 3 ? base : `${base}_vx`;
    const taken = await this.prisma.user.findUnique({ where: { username: candidate } });
    if (!taken) return candidate;
    return `${candidate.slice(0, 18)}_${randomBytes(2).toString('hex')}`;
  }

  private async upsertGoogleUser(profile: { sub: string; email: string }) {
    const email = profile.email.trim().toLowerCase();
    let user = await this.prisma.user.findFirst({
      where: {
        OR: [{ googleSub: profile.sub }, { email }],
      },
    });

    if (!user) {
      const username = await this.pickUniqueGoogleUsername(email);
      const randomSecret = await this.hashPassword(randomBytes(32).toString('hex'));
      user = await this.createTraderAccountWithWallets({
        email,
        username,
        passwordHash: randomSecret,
        emailVerifiedAt: new Date(),
        googleSub: profile.sub,
      });

      await this.auditService.record({
        actorId: user.id,
        action: 'USER_REGISTERED_GOOGLE',
        targetType: 'USER',
        targetId: user.id,
        details: { email, username },
      });
      return user;
    }

    if (user.status === UserStatus.SUSPENDED || user.status === UserStatus.CLOSED) {
      throw new ForbiddenException({
        code: 'ACCOUNT_RESTRICTED',
        message: `Account is ${user.status}`,
      });
    }

    if (!user.googleSub || !user.emailVerifiedAt) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleSub: user.googleSub ?? profile.sub,
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        },
      });
    }
    return user;
  }

  private async completeGoogleSessionForUser(
    userId: string,
    totpCode: string | undefined,
    meta: { ipAddress?: string; userAgent?: string },
  ): Promise<AuthSessionResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        roles: true,
        kycRecords: { orderBy: { createdAt: 'desc' }, take: 1 },
        _count: { select: { passkeys: true } },
      },
    });

    if (!user || user.status === UserStatus.SUSPENDED || user.status === UserStatus.CLOSED) {
      throw new ForbiddenException({
        code: 'ACCOUNT_RESTRICTED',
        message: 'Account cannot sign in right now',
      });
    }

    if (user.twoFactorEnabled) {
      if (!totpCode) {
        throw new UnauthorizedException({
          code: 'TWO_FACTOR_REQUIRED',
          message: 'Enter the 6-digit code from your Authenticator app to complete Google sign-in',
        });
      }
      if (
        !user.twoFactorSecretEnc ||
        !this.verifyTotpToken(totpCode, user.twoFactorSecretEnc)
      ) {
        throw new UnauthorizedException({
          code: 'INVALID_TWO_FACTOR_CODE',
          message:
            'Invalid authenticator code. Wait for the latest 6-digit code and ensure your device clock is set to automatic.',
        });
      }
    }

    await this.auditService.record({
      actorId: user.id,
      action: 'USER_LOGGED_IN_GOOGLE',
      targetType: 'USER',
      targetId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.issueSessionTokens(user, meta);
  }

  async handleGoogleCallback(
    query: { code?: string; state?: string; error?: string },
  ): Promise<{ redirectUrl: string }> {
    const rawState = query.state
      ? await this.redis.getTransient(`google-oauth-state:${query.state}`)
      : null;
    const stateData = rawState ? (JSON.parse(rawState) as { redirectOrigin: string }) : null;
    const frontendOrigin = stateData?.redirectOrigin ?? 'http://localhost:5173';

    if (query.state) {
      await this.redis.deleteTransient(`google-oauth-state:${query.state}`);
    }

    if (query.error) {
      return {
        redirectUrl: `${frontendOrigin}/login?google_error=${encodeURIComponent(query.error)}`,
      };
    }

    if (!rawState || !query.code) {
      return {
        redirectUrl: `${frontendOrigin}/login?google_error=${encodeURIComponent('Google sign-in state expired or invalid')}`,
      };
    }

    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID')?.trim() ?? '';
    const clientSecret = this.configService.get<string>('GOOGLE_CLIENT_SECRET')?.trim() ?? '';
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: query.code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: this.resolveGoogleCallbackUrl(),
        grant_type: 'authorization_code',
      }).toString(),
    });

    if (!tokenRes.ok) {
      return {
        redirectUrl: `${frontendOrigin}/login?google_error=${encodeURIComponent('Google token exchange failed')}`,
      };
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return {
        redirectUrl: `${frontendOrigin}/login?google_error=${encodeURIComponent('Missing Google access token')}`,
      };
    }

    const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!profileRes.ok) {
      return {
        redirectUrl: `${frontendOrigin}/login?google_error=${encodeURIComponent('Could not read Google account profile')}`,
      };
    }

    const profile = (await profileRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
    };

    if (!profile.sub || !profile.email || !profile.email_verified) {
      return {
        redirectUrl: `${frontendOrigin}/login?google_error=${encodeURIComponent('Google account email must be verified')}`,
      };
    }

    try {
      const user = await this.upsertGoogleUser({ sub: profile.sub, email: profile.email });
      const handoffCode = randomBytes(24).toString('hex');
      await this.redis.setTransient(`google-handoff:${handoffCode}`, user.id, 180);

      return {
        redirectUrl: `${frontendOrigin}/login?google_code=${encodeURIComponent(handoffCode)}`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google account sign-in blocked';
      return {
        redirectUrl: `${frontendOrigin}/login?google_error=${encodeURIComponent(msg)}`,
      };
    }
  }

  async exchangeGoogleCode(
    input: { code: string; totpCode?: string },
    meta: { ipAddress?: string; userAgent?: string },
  ): Promise<AuthSessionResponse> {
    const handoffKey = `google-handoff:${input.code}`;
    const userId = await this.redis.getTransient(handoffKey);
    if (!userId) {
      throw new UnauthorizedException({
        code: 'GOOGLE_HANDOFF_EXPIRED',
        message: 'Google sign-in session expired. Please click Continue with Google again.',
      });
    }

    const session = await this.completeGoogleSessionForUser(userId, input.totpCode, meta);
    await this.redis.deleteTransient(handoffKey);
    return session;
  }

  async loginWithGoogleIdToken(
    input: { credential: string; totpCode?: string },
    meta: { ipAddress?: string; userAgent?: string },
  ): Promise<AuthSessionResponse> {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID')?.trim();
    if (!clientId) {
      throw new BadRequestException({
        code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
        message: 'GOOGLE_CLIENT_ID is not configured in apps/api/.env',
      });
    }

    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(input.credential)}`,
    );
    if (!verifyRes.ok) {
      throw new UnauthorizedException({
        code: 'INVALID_GOOGLE_TOKEN',
        message: 'Google identity token could not be verified.',
      });
    }

    const info = (await verifyRes.json()) as {
      aud?: string;
      iss?: string;
      exp?: string | number;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
    };

    const validIssuers = ['accounts.google.com', 'https://accounts.google.com'];
    const expMs = Number(info.exp) * 1000;
    const isVerifiedEmail = info.email_verified === true || info.email_verified === 'true';

    if (
      info.aud !== clientId ||
      !info.iss ||
      !validIssuers.includes(info.iss) ||
      !Number.isFinite(expMs) ||
      expMs <= Date.now() ||
      !info.sub ||
      !info.email ||
      !isVerifiedEmail
    ) {
      throw new UnauthorizedException({
        code: 'INVALID_GOOGLE_TOKEN',
        message: 'Google token audience, issuer, expiration, or email verification failed.',
      });
    }

    const user = await this.upsertGoogleUser({ sub: info.sub, email: info.email });
    return this.completeGoogleSessionForUser(user.id, input.totpCode, meta);
  }

  /**
   * Dedicated paper-trading Demo Account login (simulation mode only).
   * Regular /register, Google OAuth, and Mail OTP accounts always start at 0.00.
   * Credits balanced double-entry demo funds only for zero-balance demo assets.
   */
  async demoLogin(meta: { ipAddress?: string; userAgent?: string }): Promise<AuthSessionResponse> {
    const demoEmail = 'demo@exchanger.local';
    const demoUsername = 'demo_trader';
    const demoGrants: Array<{ symbol: string; amount: string }> = [
      { symbol: 'USDT', amount: '25000' },
      { symbol: 'BTC', amount: '0.25' },
      { symbol: 'ETH', amount: '3' },
      { symbol: 'SOL', amount: '25' },
      { symbol: 'BNB', amount: '5' },
      { symbol: 'XRP', amount: '2000' },
    ];

    let user = await this.prisma.user.findUnique({
      where: { email: demoEmail },
      include: { roles: true, kycRecords: { take: 1, orderBy: { createdAt: 'desc' } }, _count: { select: { passkeys: true } } },
    });

    if (!user) {
      const randomPassword = randomBytes(32).toString('hex');
      const passwordHash = await this.hashPassword(randomPassword);
      user = await this.prisma.user.create({
        data: {
          email: demoEmail,
          username: demoUsername,
          passwordHash,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
          isSimulatedAccount: true,
          roles: {
            create: { role: PrismaRoleType.TRADER },
          },
        },
        include: { roles: true, kycRecords: { take: 1, orderBy: { createdAt: 'desc' } }, _count: { select: { passkeys: true } } },
      });
    } else if (user.status !== UserStatus.ACTIVE) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { status: UserStatus.ACTIVE, failedLoginAttempts: 0, lockedUntil: null },
        include: { roles: true, kycRecords: { take: 1, orderBy: { createdAt: 'desc' } }, _count: { select: { passkeys: true } } },
      });
    }

    const demoUserId = user.id;

    // Fund zero-balance demo assets atomically via double-entry SIMULATED_DEPOSIT
    await this.prisma.$transaction(async (tx) => {
      const assets = await tx.asset.findMany({
        where: { symbol: { in: demoGrants.map((g) => g.symbol) } },
      });
      const assetBySymbol = new Map(assets.map((a) => [a.symbol, a]));

      for (const grant of demoGrants) {
        const asset = assetBySymbol.get(grant.symbol);
        if (!asset) continue;

        const { available, locked } = await this.ledgerService.getOrCreateUserAccounts(
          tx,
          demoUserId,
          asset.id,
          asset.symbol,
        );

        const totalBal = Number(available.balance) + Number(locked.balance);
        if (totalBal > 0) continue;

        const sysPool = await this.ledgerService.getSystemAccount(
          tx,
          asset.id,
          asset.symbol,
          LedgerAccountType.SIMULATED_DEPOSIT_POOL,
        );

        await this.ledgerService.postBalancedTransaction(tx, {
          idempotencyKey: `demo-seed:${demoUserId}:${asset.symbol}`,
          txType: LedgerTransactionType.SIMULATED_DEPOSIT,
          referenceType: 'DEMO_ACCOUNT_SEED',
          referenceId: `${demoUserId}:${asset.symbol}`,
          description: `Demo paper-trading starting grant (${grant.amount} ${asset.symbol})`,
          metadata: { isDemoGrant: true, noRealValue: true },
          postings: [
            {
              accountId: sysPool.id,
              assetId: asset.id,
              direction: LedgerEntryDirection.DEBIT,
              amount: grant.amount,
            },
            {
              accountId: available.id,
              assetId: asset.id,
              direction: LedgerEntryDirection.CREDIT,
              amount: grant.amount,
            },
          ],
        });
      }
    });

    await this.auditService.record({
      actorId: demoUserId,
      action: 'AUTH_DEMO_LOGIN',
      targetType: 'User',
      targetId: demoUserId,
      severity: AuditSeverity.INFO,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      details: { email: demoEmail, isSimulatedAccount: true },
    });

    return this.issueSessionTokens(user, meta);
  }
}
