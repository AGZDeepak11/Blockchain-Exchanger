import {
  AuthenticatedUserDto,
  AuthSessionResponse,
  CandleSeriesDto,
  ConversionReceiptDto,
  ConvertAssetsInput,
  CreateOrderInput,
  DepositDto,
  GoogleOAuthStatusResponse,
  HotWalletOverviewDto,
  LedgerEntryDto,
  MarketDataSource,
  MarketProviderId,
  MarketTickerDto,
  NotificationDto,
  OrderBookSnapshotDto,
  OrderDto,
  PasskeyDto,
  PortfolioSummaryDto,
  PublicTradeDto,
  ReferenceSyncInput,
  SessionDto,
  SystemHealthResponse,
  TradingPairDto,
  UserTradeDto,
  WalletBalanceDto,
  WithdrawalDto,
} from '@visionx/shared';
import {
  fetchPublicCandles,
  fetchPublicTickers,
  getPublicTradingPairs,
} from './public-market-fallback';

const rawApiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
const rawWsBase = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
const isLocalOrigin =
  typeof window === 'undefined' ||
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1';

const API_BASE_URL = rawApiBase
  ? rawApiBase.replace(/\/$/, '')
  : isLocalOrigin
    ? 'http://127.0.0.1:4000/api/v1'
    : '';

const WS_BASE_URL = rawWsBase
  ? rawWsBase.replace(/\/$/, '')
  : isLocalOrigin
    ? 'http://127.0.0.1:4000'
    : '';

const TOKEN_STORAGE_KEY = 'visionx_web_tokens_v1';

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
}

export function getApiBaseUrl(): string {
  return API_BASE_URL;
}

export function getWsBaseUrl(): string {
  return WS_BASE_URL;
}

export function getSwaggerDocsUrl(): string {
  return `${new URL(API_BASE_URL).origin}/api/docs`;
}

export function loadStoredTokens(): StoredTokens | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTokens>;
    if (parsed.accessToken && parsed.refreshToken) {
      return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStoredTokens(tokens: StoredTokens | null): void {
  if (!tokens) {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    return;
  }
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

let refreshInFlight: Promise<StoredTokens | null> | null = null;

async function refreshSessionTokens(): Promise<StoredTokens | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const current = loadStoredTokens();
    if (!current?.refreshToken) return null;

    const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });

    if (!res.ok) {
      saveStoredTokens(null);
      return null;
    }

    const data = (await res.json()) as AuthSessionResponse;
    const nextTokens = { accessToken: data.accessToken, refreshToken: data.refreshToken };
    saveStoredTokens(nextTokens);
    return nextTokens;
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    auth?: boolean;
  } = {},
): Promise<T> {
  const { method = 'GET', body, auth = false } = options;
  const tokens = loadStoredTokens();

  const makeHeaders = (accessToken?: string): Record<string, string> => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (auth && accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    return headers;
  };

  let res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: makeHeaders(tokens?.accessToken),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401 && auth && tokens?.refreshToken) {
    const refreshed = await refreshSessionTokens();
    if (refreshed) {
      res = await fetch(`${API_BASE_URL}${path}`, {
        method,
        headers: makeHeaders(refreshed.accessToken),
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    }
  }

  if (!res.ok) {
    let errBody: { code?: string; message?: string } = {};
    try {
      errBody = (await res.json()) as { code?: string; message?: string };
    } catch {
      // Ignore parse error
    }
    throw new ApiError(
      res.status,
      errBody.code ?? `HTTP_${res.status}`,
      errBody.message ?? `Request failed (${res.status})`,
    );
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const exchangeApi = {
  getHealth: () => apiRequest<SystemHealthResponse>('/health'),

  // Auth
  register: (payload: { email: string; username: string; password: string }) =>
    apiRequest<AuthSessionResponse & { devEmailVerificationToken?: string }>('/auth/register', {
      method: 'POST',
      body: payload,
    }),
  login: (payload: { emailOrUsername: string; password: string; totpCode?: string }) =>
    apiRequest<AuthSessionResponse>('/auth/login', {
      method: 'POST',
      body: payload,
    }),
  demoLogin: () =>
    apiRequest<AuthSessionResponse>('/auth/demo-login', {
      method: 'POST',
    }),
  logout: () => apiRequest<{ loggedOut: boolean }>('/auth/logout', { method: 'POST', auth: true }),
  verifyEmail: (token: string) =>
    apiRequest<{ verified: boolean }>('/auth/verify-email', { method: 'POST', body: { token } }),
  verifyEmailCode: (code: string) =>
    apiRequest<{ verified: boolean }>('/auth/verify-email/code', {
      method: 'POST',
      body: { code },
      auth: true,
    }),
  requestEmailVerification: () =>
    apiRequest<{
      sent: boolean;
      deliveredVia?: 'smtp' | 'dev_preview';
      maskedEmail?: string;
      expiresInSeconds?: number;
      devEmailVerificationToken?: string;
      devInboxPreview?: { to: string; subject: string; code: string; body: string };
    }>('/auth/request-verification', { method: 'POST', auth: true }),
  requestMailOtp: (emailOrUsername: string) =>
    apiRequest<{
      sent: boolean;
      maskedEmail: string;
      expiresInSeconds: number;
      deliveredVia: 'smtp' | 'dev_preview';
      devOtpCode?: string;
      smtpWarning?: string;
      devInboxPreview?: { to: string; subject: string; code: string; body: string };
    }>('/auth/mail-otp/request', {
      method: 'POST',
      body: { emailOrUsername },
    }),
  loginWithMailOtp: (payload: { emailOrUsername: string; code: string; totpCode?: string }) =>
    apiRequest<AuthSessionResponse>('/auth/mail-otp/login', {
      method: 'POST',
      body: payload,
    }),
  listPasskeys: () => apiRequest<PasskeyDto[]>('/auth/passkeys', { auth: true }),
  getPasskeyRegisterOptions: () =>
    apiRequest<{
      rp: { name: string; id: string };
      user: { id: string; name: string; displayName: string };
      challenge: string;
      pubKeyCredParams: Array<{ type: 'public-key'; alg: number }>;
      timeout: number;
      attestation: 'none';
      excludeCredentials: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>;
      authenticatorSelection: AuthenticatorSelectionCriteria;
    }>('/auth/passkeys/register/options', { method: 'POST', auth: true }),
  verifyPasskeyRegistration: (payload: {
    label?: string;
    credentialId: string;
    rawId: string;
    attestationObject: string;
    clientDataJSON: string;
    transports?: string[];
  }) =>
    apiRequest<PasskeyDto>('/auth/passkeys/register/verify', {
      method: 'POST',
      body: payload,
      auth: true,
    }),
  deletePasskey: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/auth/passkeys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      auth: true,
    }),
  getPasskeyLoginOptions: (emailOrUsername?: string) =>
    apiRequest<{
      challengeToken: string;
      publicKey: {
        challenge: string;
        timeout: number;
        rpId: string;
        userVerification: 'preferred';
        allowCredentials: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>;
      };
    }>('/auth/passkeys/login/options', {
      method: 'POST',
      body: emailOrUsername ? { emailOrUsername } : {},
    }),
  verifyPasskeyLogin: (payload: {
    challengeToken: string;
    credentialId: string;
    rawId: string;
    authenticatorData: string;
    clientDataJSON: string;
    signature: string;
    userHandle?: string | null;
  }) =>
    apiRequest<AuthSessionResponse>('/auth/passkeys/login/verify', {
      method: 'POST',
      body: payload,
    }),
  getGoogleOAuthStatus: () => apiRequest<GoogleOAuthStatusResponse>('/auth/google/config'),
  exchangeGoogleCode: (payload: { code: string; totpCode?: string }) =>
    apiRequest<AuthSessionResponse>('/auth/google/exchange', {
      method: 'POST',
      body: payload,
    }),
  loginWithGoogleIdToken: (payload: { credential: string; totpCode?: string }) =>
    apiRequest<AuthSessionResponse>('/auth/google/id-token', {
      method: 'POST',
      body: payload,
    }),
  forgotPassword: (email: string) =>
    apiRequest<{
      requested: boolean;
      maskedEmail?: string;
      deliveredVia?: 'smtp' | 'dev_preview';
      expiresInSeconds?: number;
      devResetToken?: string;
      smtpWarning?: string;
      devInboxPreview?: { to: string; subject: string; code: string; body: string };
    }>('/auth/forgot-password', {
      method: 'POST',
      body: { email },
    }),
  resetPassword: (payload: { email?: string; token: string; newPassword: string }) =>
    apiRequest<{ reset: boolean }>('/auth/reset-password', { method: 'POST', body: payload }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    apiRequest<{ changed: boolean }>('/auth/change-password', {
      method: 'POST',
      body: payload,
      auth: true,
    }),
  setup2fa: () =>
    apiRequest<{ secret: string; otpauthUrl: string; qrCodeDataUrl: string }>('/auth/2fa/setup', {
      method: 'POST',
      auth: true,
    }),
  enable2fa: (code: string) =>
    apiRequest<{ twoFactorEnabled: boolean }>('/auth/2fa/enable', {
      method: 'POST',
      body: { code },
      auth: true,
    }),
  disable2fa: (code: string) =>
    apiRequest<{ twoFactorEnabled: boolean }>('/auth/2fa/disable', {
      method: 'POST',
      body: { code },
      auth: true,
    }),

  // Users & Security
  getMe: () =>
    apiRequest<
      AuthenticatedUserDto & {
        feeTier: { name: string; makerFeeRate: string; takerFeeRate: string } | null;
        kycRecord: { status: string; rejectionReason?: string | null } | null;
      }
    >('/users/me', { auth: true }),
  getSessions: () => apiRequest<SessionDto[]>('/users/me/sessions', { auth: true }),
  revokeSession: (id: string) =>
    apiRequest<{ revoked: boolean }>(`/users/me/sessions/${id}`, { method: 'DELETE', auth: true }),
  submitKyc: (payload: {
    fullName: string;
    countryCode: string;
    documentType: 'PASSPORT' | 'NATIONAL_ID' | 'DRIVERS_LICENSE';
    documentRef: string;
  }) => apiRequest('/users/me/kyc', { method: 'POST', body: payload, auth: true }),
  getWatchlist: () =>
    API_BASE_URL
      ? apiRequest<string[]>('/users/me/watchlist', { auth: true })
      : Promise.resolve([]),
  toggleWatchlist: (symbol: string) => {
    const [base, quote] = symbol.split('/');
    return apiRequest<{ symbol: string; watchlisted: boolean }>(
      `/users/me/watchlist/${base}/${quote}`,
      { method: 'POST', auth: true },
    );
  },

  // Markets & Pairs (falls back cleanly to Binance Vision / Coinbase public feeds on static hosting)
  getTradingPairs: () =>
    API_BASE_URL
      ? apiRequest<TradingPairDto[]>('/trading-pairs')
      : Promise.resolve(getPublicTradingPairs()),
  getTickers: () =>
    API_BASE_URL
      ? apiRequest<MarketTickerDto[]>('/markets/tickers')
      : fetchPublicTickers(),
  getCandles: (symbol: string, interval: string) => {
    if (!API_BASE_URL) {
      return fetchPublicCandles(symbol, interval);
    }
    const [base, quote] = symbol.split('/');
    return apiRequest<CandleSeriesDto>(
      `/markets/candles/${base}/${quote}?interval=${interval}&limit=180`,
    );
  },
  syncReferenceAnchor: (payload: ReferenceSyncInput) =>
    API_BASE_URL
      ? apiRequest<{ synced: boolean; ticker: MarketTickerDto }>('/markets/reference-sync', {
          method: 'POST',
          body: payload,
        })
      : Promise.resolve({
          synced: false,
          ticker: (() => {
            const open = payload.openPrice24h ?? payload.lastPrice;
            const change = payload.lastPrice - open;
            const pct = open > 0 ? (change / open) * 100 : 0;
            return {
              symbol: payload.symbol,
              source: MarketDataSource.EXTERNAL_REFERENCE,
              sourceLabel: 'PUBLIC FEED · READ-ONLY',
              provider: (payload.provider ?? 'BINANCE_VISION') as MarketProviderId,
              isSynthetic: false,
              lastPrice: String(payload.lastPrice),
              openPrice24h: String(open),
              priceChange24h: String(change),
              priceChangePercent24h: pct.toFixed(2),
              high24h: String(payload.high24h ?? payload.lastPrice),
              low24h: String(payload.low24h ?? payload.lastPrice),
              volume24h: String(payload.volume24h ?? 0),
              quoteVolume24h: String(payload.quoteVolume24h ?? 0),
              bestBid: null,
              bestAsk: null,
              internalLastPrice: null,
              isStale: false,
              updatedAt: new Date().toISOString(),
            };
          })(),
        }),

  // Order Book & Orders
  getOrderBook: (symbol: string) => {
    if (!API_BASE_URL) {
      return Promise.resolve({
        symbol,
        source: MarketDataSource.VISIONX_INTERNAL,
        bids: [],
        asks: [],
        spread: null,
        sequence: 0,
        updatedAt: new Date().toISOString(),
      } as OrderBookSnapshotDto);
    }
    const [base, quote] = symbol.split('/');
    return apiRequest<OrderBookSnapshotDto>(`/orders/book/${base}/${quote}?depth=16`);
  },
  getPublicTrades: (symbol: string) => {
    if (!API_BASE_URL) return Promise.resolve([]);
    const [base, quote] = symbol.split('/');
    return apiRequest<PublicTradeDto[]>(`/orders/trades/${base}/${quote}?limit=40`);
  },
  placeOrder: (payload: CreateOrderInput) =>
    apiRequest<OrderDto>('/orders', { method: 'POST', body: payload, auth: true }),
  convertAssets: (payload: ConvertAssetsInput) =>
    apiRequest<ConversionReceiptDto>('/orders/convert', {
      method: 'POST',
      body: payload,
      auth: true,
    }),
  cancelOrder: (orderId: string) =>
    apiRequest<OrderDto>(`/orders/${orderId}`, { method: 'DELETE', auth: true }),
  cancelAllOrders: (symbol?: string) => {
    const qs = symbol ? `?symbol=${encodeURIComponent(symbol)}` : '';
    return apiRequest<{ cancelledCount: number; cancelledIds: string[] }>(`/orders${qs}`, {
      method: 'DELETE',
      auth: true,
    });
  },
  getOrders: (scope: 'open' | 'history' | 'all', symbol?: string) => {
    if (!API_BASE_URL) return Promise.resolve([]);
    const qs = new URLSearchParams({ scope });
    if (symbol) qs.set('symbol', symbol);
    return apiRequest<OrderDto[]>(`/orders?${qs.toString()}`, { auth: true });
  },
  getMyTrades: (symbol?: string) => {
    if (!API_BASE_URL) return Promise.resolve([]);
    const qs = symbol ? `?symbol=${encodeURIComponent(symbol)}` : '';
    return apiRequest<UserTradeDto[]>(`/orders/my-trades${qs}`, { auth: true });
  },

  // Wallets, Ledger & Portfolio
  getWallets: () => {
    if (API_BASE_URL) return apiRequest<WalletBalanceDto[]>('/wallets', { auth: true });
    // Static hosting (GitHub Pages): expose demo wallets ONLY for the explicit demo account preview.
    try {
      const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('exchanger_preview_user') : null;
      if (raw && raw.includes('demo@exchanger.local')) {
        const now = new Date().toISOString();
        const items: Array<[string, string, number, string]> = [
          ['USDT', 'Tether USD', 6, '25000'],
          ['BTC', 'Bitcoin', 8, '0.25'],
          ['ETH', 'Ethereum', 8, '3'],
          ['SOL', 'Solana', 6, '25'],
          ['BNB', 'BNB', 6, '5'],
          ['XRP', 'XRP', 4, '2000'],
        ];
        return Promise.resolve(
          items.map(([sym, name, dec, amt]) => ({
            assetId: `demo-${sym.toLowerCase()}`,
            assetSymbol: sym,
            assetName: name,
            decimals: dec,
            availableBalance: amt,
            lockedBalance: '0',
            totalBalance: amt,
            estimatedUsdtValue: sym === 'USDT' ? amt : '0',
            isSimulated: true,
            updatedAt: now,
          })),
        );
      }
    } catch {
      // ignore storage failure
    }
    return Promise.resolve([]);
  },
  getHotWalletOverview: () =>
    API_BASE_URL
      ? apiRequest<HotWalletOverviewDto>('/wallets/hot-wallet', { auth: true })
      : Promise.resolve({
          custodyModel: 'Static Preview (Connect Backend API for Live SQL Custody)',
          userTotalValueUsdt: '0.00',
          userAvailableValueUsdt: '0.00',
          userLockedValueUsdt: '0.00',
          omnibusTotalValueUsdt: '0.00',
          solvencyRatioPct: '100.00',
          vaults: [],
        } as unknown as HotWalletOverviewDto),
  simulateDeposit: (payload: {
    assetSymbol: string;
    amount: string;
    referenceNote?: string;
    idempotencyKey?: string;
  }) =>
    apiRequest<DepositDto>('/wallets/simulated-deposit', {
      method: 'POST',
      body: payload,
      auth: true,
    }),
  simulateWithdrawal: (payload: {
    assetSymbol: string;
    amount: string;
    destinationLabel: string;
    idempotencyKey?: string;
  }) =>
    apiRequest<WithdrawalDto>('/wallets/simulated-withdrawal', {
      method: 'POST',
      body: payload,
      auth: true,
    }),
  getTransfers: () =>
    API_BASE_URL
      ? apiRequest<{ deposits: DepositDto[]; withdrawals: WithdrawalDto[] }>('/wallets/transfers', {
          auth: true,
        })
      : Promise.resolve({ deposits: [], withdrawals: [] }),
  getLedgerEntries: () =>
    API_BASE_URL
      ? apiRequest<LedgerEntryDto[]>('/wallets/ledger', { auth: true })
      : Promise.resolve([]),
  getPortfolio: () =>
    API_BASE_URL
      ? apiRequest<PortfolioSummaryDto>('/wallets/portfolio', { auth: true })
      : Promise.resolve({
          totalValueUsdt: '0.00',
          availableValueUsdt: '0.00',
          lockedValueUsdt: '0.00',
          realizedPnlUsdt: '0.00',
          unrealizedPnlUsdt: '0.00',
          assets: [],
        } as unknown as PortfolioSummaryDto),

  // Notifications
  getNotifications: () =>
    API_BASE_URL
      ? apiRequest<{ unreadCount: number; items: NotificationDto[] }>('/notifications', { auth: true })
      : Promise.resolve({ unreadCount: 0, items: [] }),
  markNotificationRead: (id: string) =>
    apiRequest<{ updated: boolean }>(`/notifications/${id}/read`, { method: 'PATCH', auth: true }),
  markAllNotificationsRead: () =>
    apiRequest<{ updatedCount: number }>('/notifications/read-all', { method: 'POST', auth: true }),
};

function countTickDecimals(tickSize?: string): number | null {
  if (!tickSize) return null;
  const trimmed = tickSize.trim();
  if (!trimmed) return null;
  const sciMatch = /^[\d.]+[eE]-(\d+)$/.exec(trimmed);
  if (sciMatch) {
    const mantissaFrac = trimmed.split(/[eE]/)[0].split('.')[1] ?? '';
    return Number(sciMatch[1]) + mantissaFrac.replace(/0+$/, '').length;
  }
  const parts = trimmed.split('.');
  if (parts.length === 2) {
    return parts[1].replace(/0+$/, '').length;
  }
  return 0;
}

export function resolveQuotePrecision(
  pair?: { quotePrecision?: number; tickSize?: string } | null,
): number {
  const hasConfigured =
    pair?.quotePrecision !== undefined &&
    Number.isInteger(pair.quotePrecision) &&
    pair.quotePrecision >= 0;
  const tickDecimals = countTickDecimals(pair?.tickSize);

  if (!hasConfigured && tickDecimals === null) {
    return 2;
  }

  const configured = hasConfigured ? pair!.quotePrecision! : 0;
  return Math.min(12, Math.max(configured, tickDecimals ?? 0));
}

export function formatPriceWithPrecision(
  value: string | number | null | undefined,
  precision = 2,
): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return '—';
  }
  const safePrecision = Math.max(0, Math.min(12, Math.trunc(precision)));
  return num.toFixed(safePrecision);
}

export function formatSourceBadge(meta: {
  provider?: MarketProviderId;
  source?: MarketDataSource;
  sourceLabel?: string;
  isSynthetic?: boolean;
}): { shortLabel: string; fullLabel: string; isSynthetic: boolean } {
  const upperLabel = meta.sourceLabel?.toUpperCase() ?? '';
  const isSynthetic =
    meta.provider === 'SYNTHETIC' ||
    meta.isSynthetic === true ||
    meta.source === MarketDataSource.SYNTHETIC ||
    upperLabel.includes('SYNTHETIC');

  if (isSynthetic) {
    return {
      shortLabel: 'SYNTHETIC',
      fullLabel: meta.sourceLabel ?? 'SYNTHETIC (VISIONX Simulated Feed)',
      isSynthetic: true,
    };
  }
  if (
    meta.provider === 'BINANCE_VISION' ||
    meta.provider === 'BINANCE_PUBLIC' ||
    upperLabel.includes('BINANCE')
  ) {
    return {
      shortLabel: 'BINANCE',
      fullLabel: meta.sourceLabel ?? 'EXTERNAL_REFERENCE (BINANCE)',
      isSynthetic: false,
    };
  }
  if (meta.provider === 'COINBASE' || upperLabel.includes('COINBASE')) {
    return {
      shortLabel: 'COINBASE',
      fullLabel: meta.sourceLabel ?? 'EXTERNAL_REFERENCE (COINBASE)',
      isSynthetic: false,
    };
  }
  if (meta.provider === 'KRAKEN' || upperLabel.includes('KRAKEN')) {
    return {
      shortLabel: 'KRAKEN',
      fullLabel: meta.sourceLabel ?? 'EXTERNAL_REFERENCE (KRAKEN)',
      isSynthetic: false,
    };
  }
  return {
    shortLabel: meta.provider ?? 'EXTERNAL',
    fullLabel: meta.sourceLabel ?? 'EXTERNAL_REFERENCE',
    isSynthetic: false,
  };
}
