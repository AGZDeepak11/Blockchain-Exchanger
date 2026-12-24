import { createHash, generateKeyPairSync, randomBytes, sign as cryptoSign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AuthService } from './auth.service';
import { resolveEffectiveSmtpConfig } from './mail-otp.util';
import {
  toBase64Url,
  verifyPasskeyAssertion,
  verifyPasskeyRegistration,
} from './webauthn.util';

describe('AuthService Registration & Env Coercion', () => {
  it('registers a new user cleanly even when ConfigService returns string ARGON2_* values', async () => {
    const configService = {
      get: (key: string) => {
        if (key === 'ARGON2_MEMORY_COST') return '4096'; // string from .env
        if (key === 'ARGON2_TIME_COST') return '2';
        if (key === 'ARGON2_PARALLELISM') return '1';
        if (key === 'JWT_ACCESS_SECRET') return 'test-access-secret-min-32-chars-ok';
        if (key === 'JWT_REFRESH_SECRET') return 'test-refresh-secret-min-32-chars-ok';
        if (key === 'NODE_ENV') return 'test';
        return undefined;
      },
    } as never;

    const createdUser = {
      id: 'user-new-1',
      email: 'newtrader@visionx.local',
      username: 'newtrader_1',
      status: 'ACTIVE',
      emailVerifiedAt: null,
      twoFactorEnabled: false,
      isSimulatedAccount: true,
      createdAt: new Date('2026-12-14T10:00:00.000Z'),
      roles: [{ role: 'TRADER' }],
      kycRecords: [{ status: 'NOT_STARTED' }],
      _count: { passkeys: 0 },
    };

    const prisma = {
      user: {
        findFirst: async () => null,
      },
      feeTier: {
        findFirst: async () => ({ id: 'tier-0' }),
      },
      asset: {
        findMany: async () => [{ id: 'asset-usdt', symbol: 'USDT' }],
      },
      session: {
        create: async () => ({ id: 'sess-1' }),
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          user: { create: async () => createdUser },
          wallet: { create: async () => ({}) },
          ledgerAccount: { createMany: async () => ({ count: 2 }) },
        }),
    } as never;

    const redis = { setTransient: async () => undefined } as never;
    const jwtService = { signAsync: async () => 'signed.jwt.token' } as never;
    const auditService = { record: async () => undefined } as never;
    const notifications = { create: async () => undefined } as never;

    const auth = new AuthService(
      prisma,
      redis,
      jwtService,
      configService,
      auditService,
      notifications,
      {} as never,
    );

    const res = await auth.register(
      {
        email: 'NewTrader@visionx.local',
        username: 'newtrader_1',
        password: 'StrongPassword!2026',
      },
      { ipAddress: '127.0.0.1', userAgent: 'vitest' },
    );

    expect(res.user.email).toBe('newtrader@visionx.local');
    expect(res.user.username).toBe('newtrader_1');
    expect(res.accessToken).toBe('signed.jwt.token');
    expect(res.devEmailVerificationToken).toBeTruthy();
  });

  it('issues 6-digit Mail OTP, signs in, and enforces TOTP if 2FA is enabled', async () => {
    const transientStore = new Map<string, string>();
    const configService = {
      get: (key: string) => {
        if (key === 'JWT_ACCESS_SECRET') return 'test-access-secret-min-32-chars-ok';
        if (key === 'JWT_REFRESH_SECRET') return 'test-refresh-secret-min-32-chars-ok';
        if (key === 'NODE_ENV') return 'test';
        return undefined;
      },
    } as never;

    let twoFactorEnabled = false;
    const prisma = {
      user: {
        findFirst: async () => ({
          id: 'user-mail-1',
          email: 'trader@visionx.local',
          username: 'demo_trader',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
          twoFactorEnabled,
          twoFactorSecretEnc: 'JBSWY3DPEHPK3PXP',
          failedLoginAttempts: 0,
          lockedUntil: null,
          isSimulatedAccount: true,
          createdAt: new Date('2026-12-14T10:00:00.000Z'),
          roles: [{ role: 'TRADER' }],
          kycRecords: [{ status: 'APPROVED' }],
          _count: { passkeys: 0 },
        }),
      },
      session: {
        create: async () => ({ id: 'sess-mail-1' }),
      },
    } as never;

    const redis = {
      setTransient: async (k: string, v: string) => {
        transientStore.set(k, v);
      },
      getTransient: async (k: string) => transientStore.get(k) ?? null,
      deleteTransient: async (k: string) => {
        transientStore.delete(k);
      },
    } as never;

    const auth = new AuthService(
      prisma,
      redis,
      { signAsync: async () => 'jwt.mail.token' } as never,
      configService,
      { record: async () => undefined } as never,
      { create: async () => undefined } as never,
      {} as never,
    );

    const otpRes = await auth.requestMailOtp('trader@visionx.local');
    expect(otpRes.sent).toBe(true);
    expect(otpRes.devOtpCode).toMatch(/^\d{6}$/);

    // Verify TWO_FACTOR_REQUIRED enforcement when 2FA enabled without code
    twoFactorEnabled = true;
    await expect(
      auth.loginWithMailOtp(
        { emailOrUsername: 'trader@visionx.local', code: otpRes.devOtpCode! },
        { ipAddress: '127.0.0.1' },
      ),
    ).rejects.toMatchObject({ response: { code: 'TWO_FACTOR_REQUIRED' } });

    // Disable 2FA and succeed cleanly
    twoFactorEnabled = false;
    const session = await auth.loginWithMailOtp(
      { emailOrUsername: 'trader@visionx.local', code: otpRes.devOtpCode! },
      { ipAddress: '127.0.0.1' },
    );
    expect(session.accessToken).toBe('jwt.mail.token');
    expect(session.user.email).toBe('trader@visionx.local');
  });

  it('verifies real ES256 WebAuthn registration attestation and login assertion', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
    const xBuf = Buffer.from(jwk.x, 'base64url');
    const yBuf = Buffer.from(jwk.y, 'base64url');

    // Encode minimal COSE EC2 P-256 map: {1: 2, 3: -7, -1: 1, -2: x, -3: y}
    const coseMap = Buffer.concat([
      Buffer.from([0xa5]), // map(5)
      Buffer.from([0x01, 0x02]), // 1: 2
      Buffer.from([0x03, 0x26]), // 3: -7
      Buffer.from([0x20, 0x01]), // -1: 1
      Buffer.from([0x21, 0x58, xBuf.length]),
      xBuf,
      Buffer.from([0x22, 0x58, yBuf.length]),
      yBuf,
    ]);

    const credId = randomBytes(16);
    const credIdLen = Buffer.alloc(2);
    credIdLen.writeUInt16BE(credId.length, 0);
    const rpHash = createHash('sha256').update('localhost').digest();
    const regAuthData = Buffer.concat([
      rpHash,
      Buffer.from([0x41]), // UP + AT flags
      Buffer.from([0, 0, 0, 1]), // signCount = 1
      Buffer.alloc(16), // AAGUID
      credIdLen,
      credId,
      coseMap,
    ]);

    // Encode minimal CBOR attestationObject: {"authData": regAuthData}
    const authDataKey = Buffer.from('authData', 'utf8');
    const lenHdr = Buffer.from([0x58, regAuthData.length]);
    const attestationObject = Buffer.concat([
      Buffer.from([0xa1, 0x60 + authDataKey.length]),
      authDataKey,
      lenHdr,
      regAuthData,
    ]);

    const regChallenge = toBase64Url(randomBytes(32));
    const regClientData = Buffer.from(
      JSON.stringify({
        type: 'webauthn.create',
        challenge: regChallenge,
        origin: 'http://localhost:5173',
      }),
    );

    const registered = verifyPasskeyRegistration({
      attestationObject: toBase64Url(attestationObject),
      clientDataJSON: toBase64Url(regClientData),
      expectedChallenge: regChallenge,
      expectedRpId: 'localhost',
      allowedOrigins: ['http://localhost:5173'],
    });

    expect(registered.credentialId).toBe(toBase64Url(credId));
    expect(registered.algorithm).toBe(-7);
    expect(registered.signCount).toBe(1);

    // Login assertion signed by privateKey
    const loginChallenge = toBase64Url(randomBytes(32));
    const loginClientData = Buffer.from(
      JSON.stringify({
        type: 'webauthn.get',
        challenge: loginChallenge,
        origin: 'http://localhost:5173',
      }),
    );
    const loginAuthData = Buffer.concat([
      rpHash,
      Buffer.from([0x05]), // UP + UV
      Buffer.from([0, 0, 0, 2]), // signCount = 2
    ]);
    const signedPayload = Buffer.concat([
      loginAuthData,
      createHash('sha256').update(loginClientData).digest(),
    ]);
    const signature = cryptoSign('sha256', signedPayload, privateKey);

    const assertion = verifyPasskeyAssertion({
      authenticatorData: toBase64Url(loginAuthData),
      clientDataJSON: toBase64Url(loginClientData),
      signature: toBase64Url(signature),
      expectedChallenge: loginChallenge,
      expectedRpId: 'localhost',
      allowedOrigins: ['http://localhost:5173'],
      publicKeyPem: registered.publicKeyPem,
      algorithm: registered.algorithm,
      previousSignCount: registered.signCount,
    });

    expect(assertion.nextSignCount).toBe(2);
  });

  it('resolves Gmail SMTP config and builds Google OAuth 2.0 authorization URL + TOTP handoff', async () => {
    const smtpCfg = resolveEffectiveSmtpConfig({
      gmailUser: 'trader@gmail.com',
      gmailAppPassword: 'abcd efgh ijkl mnop',
    });
    expect(smtpCfg.configured).toBe(true);
    expect(smtpCfg.host).toBe('smtp.gmail.com');
    expect(smtpCfg.port).toBe(465);
    expect(smtpCfg.secure).toBe(true);
    expect(smtpCfg.pass).toBe('abcdefghijklmnop');

    const transientStore = new Map<string, string>();
    const configService = {
      get: (key: string) => {
        if (key === 'GOOGLE_CLIENT_ID') return 'test-google-client-id.apps.googleusercontent.com';
        if (key === 'GOOGLE_CLIENT_SECRET') return 'test-google-secret';
        if (key === 'GMAIL_USER') return 'trader@gmail.com';
        if (key === 'GMAIL_APP_PASSWORD') return 'abcd-efgh-ijkl-mnop';
        if (key === 'JWT_ACCESS_SECRET') return 'test-access-secret-min-32-chars-ok';
        if (key === 'JWT_REFRESH_SECRET') return 'test-refresh-secret-min-32-chars-ok';
        return undefined;
      },
    } as never;

    const redis = {
      setTransient: async (k: string, v: string) => {
        transientStore.set(k, v);
      },
      getTransient: async (k: string) => transientStore.get(k) ?? null,
      deleteTransient: async (k: string) => {
        transientStore.delete(k);
      },
    } as never;

    const prisma = {
      user: {
        findUnique: async () => ({
          id: 'user-google-1',
          email: 'user@gmail.com',
          username: 'gmail_user',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
          twoFactorEnabled: false,
          twoFactorSecretEnc: null,
          isSimulatedAccount: true,
          createdAt: new Date('2026-12-16T10:00:00.000Z'),
          roles: [{ role: 'TRADER' }],
          kycRecords: [{ status: 'NOT_STARTED' }],
          _count: { passkeys: 0 },
        }),
      },
      session: {
        create: async () => ({ id: 'sess-google-1' }),
      },
    } as never;

    const auth = new AuthService(
      prisma,
      redis,
      { signAsync: async () => 'jwt.google.token' } as never,
      configService,
      { record: async () => undefined } as never,
      { create: async () => undefined } as never,
      {} as never,
    );

    const status = auth.getGoogleOAuthConfig();
    expect(status.configured).toBe(true);
    expect(status.idTokenFlowConfigured).toBe(true);
    expect(status.oauthCodeFlowConfigured).toBe(true);
    expect(status.clientId).toBe('test-google-client-id.apps.googleusercontent.com');
    expect(status.gmailSmtpConfigured).toBe(true);
    expect(status.callbackUrl).toBe('http://127.0.0.1:4000/api/v1/auth/google/callback');

    const authorizeUrl = await auth.buildGoogleAuthorizeUrl('http://localhost:5173');
    const parsedUrl = new URL(authorizeUrl);
    expect(parsedUrl.origin).toBe('https://accounts.google.com');
    expect(parsedUrl.searchParams.get('client_id')).toBe(
      'test-google-client-id.apps.googleusercontent.com',
    );
    expect(parsedUrl.searchParams.get('scope')).toBe('openid email profile');

    transientStore.set('google-handoff:handoff123456', 'user-google-1');
    const session = await auth.exchangeGoogleCode(
      { code: 'handoff123456' },
      { ipAddress: '127.0.0.1' },
    );
    expect(session.accessToken).toBe('jwt.google.token');
    expect(session.user.email).toBe('user@gmail.com');
  });

  it('verifies Google Identity ID tokens when only GOOGLE_CLIENT_ID is configured', async () => {
    const configService = {
      get: (key: string) => {
        if (key === 'GOOGLE_CLIENT_ID') return '35398465509-q6bn1cd1kpeiu248js2jfnc0si1t1lni.apps.googleusercontent.com';
        if (key === 'JWT_ACCESS_SECRET') return 'test-access-secret-min-32-chars-ok';
        if (key === 'JWT_REFRESH_SECRET') return 'test-refresh-secret-min-32-chars-ok';
        return undefined;
      },
    } as never;

    const userRecord = {
      id: 'user-gis-1',
      email: 'gisuser@gmail.com',
      username: 'gisuser',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      googleSub: 'google-sub-12345',
      twoFactorEnabled: false,
      twoFactorSecretEnc: null,
      isSimulatedAccount: true,
      createdAt: new Date('2026-12-17T10:00:00.000Z'),
      roles: [{ role: 'TRADER' }],
      kycRecords: [{ status: 'NOT_STARTED' }],
      _count: { passkeys: 0 },
    };

    const auth = new AuthService(
      {
        user: {
          findFirst: async () => userRecord,
          findUnique: async () => userRecord,
        },
        session: {
          create: async () => ({ id: 'sess-gis-1' }),
        },
      } as never,
      { setTransient: async () => undefined } as never,
      { signAsync: async () => 'jwt.gis.token' } as never,
      configService,
      { record: async () => undefined } as never,
      { create: async () => undefined } as never,
      {} as never,
    );

    const status = auth.getGoogleOAuthConfig();
    expect(status.configured).toBe(true);
    expect(status.idTokenFlowConfigured).toBe(true);
    expect(status.oauthCodeFlowConfigured).toBe(false);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          aud: '35398465509-q6bn1cd1kpeiu248js2jfnc0si1t1lni.apps.googleusercontent.com',
          iss: 'https://accounts.google.com',
          exp: Math.floor(Date.now() / 1000) + 3600,
          sub: 'google-sub-12345',
          email: 'gisuser@gmail.com',
          email_verified: 'true',
        }),
        { status: 200 },
      )) as typeof fetch;

    try {
      const session = await auth.loginWithGoogleIdToken(
        { credential: 'header.payload.signature-token-value' },
        { ipAddress: '127.0.0.1' },
      );
      expect(session.accessToken).toBe('jwt.gis.token');
      expect(session.user.email).toBe('gisuser@gmail.com');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
