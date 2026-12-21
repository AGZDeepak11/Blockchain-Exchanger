import {
  AdminMarketTelemetryDto,
  AuditLogDto,
  AuthSessionResponse,
  LedgerReconciliationReportDto,
  RoleType,
  SystemHealthResponse,
  SystemHealthResponseSchema,
} from '@visionx/shared';

export interface AdminOverview {
  totalUsers: number;
  activeUsers: number;
  pendingKycCount: number;
  openOrdersCount: number;
  totalTradesCount: number;
  volume24hUsdt: string;
  feeRevenueByAsset: Array<{ assetSymbol: string; balance: string }>;
  reconciliationSummary: {
    isBalanced: boolean;
    totalTransactionsChecked: number;
    walletMismatchCount: number;
  };
  sandboxLiquidity: {
    enabled: boolean;
    botEmail: string;
    label: string;
    activeQuotesCount: number;
    lastTickAt: string | null;
  };
  marketTelemetry?: AdminMarketTelemetryDto;
}

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') ?? 'http://127.0.0.1:4000/api/v1';

const ADMIN_TOKEN_KEY = 'visionx_admin_tokens_v1';

export const ADMIN_ALLOWED_ROLES = new Set<RoleType>([
  RoleType.ADMIN,
  RoleType.SUPER_ADMIN,
  RoleType.RISK_OFFICER,
  RoleType.COMPLIANCE_OFFICER,
]);

export function getAdminApiBaseUrl(): string {
  return API_BASE_URL;
}

export function loadAdminToken(): string | null {
  try {
    const raw = localStorage.getItem(ADMIN_TOKEN_KEY);
    if (!raw) return null;
    return (JSON.parse(raw) as { accessToken?: string }).accessToken ?? null;
  } catch {
    return null;
  }
}

export function saveAdminTokens(tokens: { accessToken: string; refreshToken: string } | null): void {
  if (!tokens) {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    return;
  }
  localStorage.setItem(ADMIN_TOKEN_KEY, JSON.stringify(tokens));
}

async function adminFetch<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = loadAdminToken();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { message?: string };
      if (err.message) msg = err.message;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export async function fetchAdminSystemHealth(): Promise<SystemHealthResponse> {
  const payload = await adminFetch<unknown>('/health');
  return SystemHealthResponseSchema.parse(payload);
}

export const adminApi = {
  login: async (emailOrUsername: string, password: string, totpCode?: string) => {
    const session = await adminFetch<AuthSessionResponse>('/auth/login', {
      method: 'POST',
      body: { emailOrUsername, password, ...(totpCode ? { totpCode } : {}) },
    });
    const hasAdminRole = session.user.roles.some((r) => ADMIN_ALLOWED_ROLES.has(r));
    if (!hasAdminRole) {
      throw new Error('Access denied: Account does not hold an administrative role.');
    }
    saveAdminTokens({
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
    });
    return session;
  },
  logout: async () => {
    try {
      await adminFetch('/auth/logout', { method: 'POST' });
    } finally {
      saveAdminTokens(null);
    }
  },
  getMe: () => adminFetch<AuthSessionResponse['user']>('/users/me'),
  getOverview: () => adminFetch<AdminOverview>('/admin/overview'),
  runReconciliation: () =>
    adminFetch<LedgerReconciliationReportDto>('/admin/reconciliation', { method: 'POST' }),
  toggleSandboxLiquidity: (enabled: boolean) =>
    adminFetch('/admin/sandbox-liquidity', { method: 'POST', body: { enabled } }),
  listUsers: (search?: string) =>
    adminFetch<
      Array<{
        id: string;
        email: string;
        username: string;
        status: string;
        twoFactorEnabled: boolean;
        roles: string[];
        kycStatus: string;
        wallets: Array<{ assetSymbol: string; availableBalance: string; lockedBalance: string }>;
      }>
    >(`/admin/users${search ? `?search=${encodeURIComponent(search)}` : ''}`),
  updateUserStatus: (id: string, status: 'ACTIVE' | 'SUSPENDED' | 'LOCKED') =>
    adminFetch(`/admin/users/${id}/status`, { method: 'PATCH', body: { status } }),
  listKyc: () =>
    adminFetch<
      Array<{
        id: string;
        status: string;
        fullName: string | null;
        countryCode: string | null;
        documentType: string | null;
        documentRef: string | null;
        createdAt: string;
        user: { email: string; username: string };
      }>
    >('/admin/kyc'),
  reviewKyc: (id: string, decision: 'APPROVED' | 'REJECTED', rejectionReason?: string) =>
    adminFetch(`/admin/kyc/${id}`, { method: 'PATCH', body: { decision, rejectionReason } }),
  listPairs: () =>
    adminFetch<
      Array<{
        id: string;
        symbol: string;
        status: 'ACTIVE' | 'HALTED' | 'DELISTED';
        makerFeeRate: string;
        takerFeeRate: string;
        minOrderQty: string;
        maxOrderQty: string;
        minNotional: string;
      }>
    >('/admin/pairs'),
  updatePair: (
    id: string,
    patch: { status?: 'ACTIVE' | 'HALTED'; makerFeeRate?: string; takerFeeRate?: string },
  ) => adminFetch(`/admin/pairs/${id}`, { method: 'PATCH', body: patch }),
  listAssets: () =>
    adminFetch<
      Array<{
        id: string;
        symbol: string;
        name: string;
        isActive: boolean;
        depositEnabled: boolean;
        withdrawalEnabled: boolean;
      }>
    >('/admin/assets'),
  updateAsset: (id: string, patch: { depositEnabled?: boolean; withdrawalEnabled?: boolean }) =>
    adminFetch(`/admin/assets/${id}`, { method: 'PATCH', body: patch }),
  listOrders: () =>
    adminFetch<
      Array<{
        id: string;
        userEmail: string;
        symbol: string;
        side: string;
        type: string;
        status: string;
        price: string | null;
        quantity: string;
        filledQuantity: string;
        placedAt: string;
      }>
    >('/admin/orders'),
  listTrades: () =>
    adminFetch<
      Array<{
        id: string;
        symbol: string;
        makerEmail: string;
        takerEmail: string;
        takerSide: string;
        price: string;
        quantity: string;
        quoteAmount: string;
        executedAt: string;
      }>
    >('/admin/trades'),
  listTransfers: () =>
    adminFetch<{
      deposits: Array<{
        id: string;
        userEmail: string;
        assetSymbol: string;
        amount: string;
        status: string;
        createdAt: string;
      }>;
      withdrawals: Array<{
        id: string;
        userEmail: string;
        assetSymbol: string;
        amount: string;
        destinationLabel: string;
        status: string;
        createdAt: string;
      }>;
    }>('/admin/transfers'),
  listAuditLogs: (action?: string) =>
    adminFetch<AuditLogDto[]>(
      `/admin/audit-logs${action ? `?action=${encodeURIComponent(action)}` : ''}`,
    ),
};
