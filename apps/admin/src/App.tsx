import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AdminMarketTelemetryDto,
  LedgerReconciliationReportDto,
  MarketProviderId,
  ServiceHealthState,
} from '@visionx/shared';
import {
  Activity,
  CheckCircle2,
  FileSearch,
  Layers,
  Lock,
  LogOut,
  Radio,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  ADMIN_ALLOWED_ROLES,
  adminApi,
  fetchAdminSystemHealth,
  loadAdminToken,
  saveAdminTokens,
} from './lib/api';

type AdminTab = 'overview' | 'users' | 'markets' | 'activity' | 'audit';

function formatDecimalUsd(value: string | null | undefined): string {
  if (value == null || value.trim() === '') return '—';
  const trimmed = value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return trimmed;
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [intPart, fracPart] = unsigned.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}$${formattedInt}${fracPart !== undefined ? `.${fracPart}` : ''}`;
}

function formatPercentChange(value: string | null | undefined): {
  text: string;
  className: string;
} {
  if (value == null || value.trim() === '') {
    return { text: '—', className: 'text-slate-500' };
  }
  const trimmed = value.trim();
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { text: trimmed, className: 'text-slate-600' };
  }
  if (num > 0) {
    return { text: `+${trimmed.replace(/^\+/, '')}%`, className: 'text-emerald-600 font-semibold' };
  }
  if (num < 0) {
    return { text: `${trimmed}%`, className: 'text-rose-600 font-semibold' };
  }
  return { text: `${trimmed}%`, className: 'text-slate-600' };
}

function getProviderBadgeClass(provider: MarketProviderId | 'MIXED' | undefined): string {
  if (provider === 'SYNTHETIC') {
    return 'border-amber-300/70 bg-amber-50/90 text-amber-800';
  }
  if (provider === 'MIXED') {
    return 'border-blue-200 bg-blue-50 text-blue-700';
  }
  if (provider) {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  }
  return 'border-slate-900/[0.10] bg-[#E8EEF6]/80 text-slate-600';
}

function getTelemetryStatusBadge(telemetry?: AdminMarketTelemetryDto): {
  label: string;
  className: string;
} {
  if (!telemetry) {
    return {
      label: 'TELEMETRY ABSENT',
      className: 'border-slate-900/[0.10] bg-[#E8EEF6]/80 text-slate-600',
    };
  }
  if (telemetry.fallbackActive || telemetry.activeProvider === 'SYNTHETIC') {
    return {
      label: telemetry.activeProvider === 'MIXED' ? 'MIXED · FALLBACK ACTIVE' : 'FALLBACK ACTIVE',
      className: 'border-amber-300/70 bg-amber-50/90 text-amber-800',
    };
  }
  if (telemetry.activeProvider === 'MIXED') {
    return {
      label: 'MIXED LIVE FEEDS',
      className: 'border-blue-200 bg-blue-50 text-blue-700',
    };
  }
  return {
    label: 'LIVE EXTERNAL FEED',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  };
}

function AdminAmbientBackdrop() {
  return (
    <div className="vx-ambient-canvas" aria-hidden="true">
      <div className="vx-orb-primary" />
      <div className="vx-orb-secondary" />
      <div className="vx-ambient-grid" />
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [authenticated, setAuthenticated] = useState<boolean>(Boolean(loadAdminToken()));
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [auditFilter, setAuditFilter] = useState('');
  const [reconcileReport, setReconcileReport] = useState<LedgerReconciliationReportDto | null>(
    null,
  );

  const { data: me, isError: meError } = useQuery({
    queryKey: ['admin-me'],
    queryFn: adminApi.getMe,
    enabled: authenticated,
    retry: false,
  });

  useEffect(() => {
    if (meError) {
      saveAdminTokens(null);
      setAuthenticated(false);
    }
  }, [meError]);

  useEffect(() => {
    if (me && !me.roles.some((r) => ADMIN_ALLOWED_ROLES.has(r))) {
      saveAdminTokens(null);
      setAuthenticated(false);
      setAuthError('Access denied: Administrative role required.');
    }
  }, [me]);

  const { data: health } = useQuery({
    queryKey: ['admin-system-health'],
    queryFn: fetchAdminSystemHealth,
    refetchInterval: 15000,
  });

  const { data: overview, refetch: refetchOverview } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: adminApi.getOverview,
    enabled: authenticated,
    refetchInterval: 15000,
  });

  const { data: users = [] } = useQuery({
    queryKey: ['admin-users', userSearch],
    queryFn: () => adminApi.listUsers(userSearch || undefined),
    enabled: authenticated && tab === 'users',
  });

  const { data: kycRecords = [] } = useQuery({
    queryKey: ['admin-kyc'],
    queryFn: adminApi.listKyc,
    enabled: authenticated && tab === 'users',
  });

  const { data: pairs = [] } = useQuery({
    queryKey: ['admin-pairs'],
    queryFn: adminApi.listPairs,
    enabled: authenticated && tab === 'markets',
  });

  const { data: assets = [] } = useQuery({
    queryKey: ['admin-assets'],
    queryFn: adminApi.listAssets,
    enabled: authenticated && tab === 'markets',
  });

  const { data: orders = [] } = useQuery({
    queryKey: ['admin-orders'],
    queryFn: adminApi.listOrders,
    enabled: authenticated && tab === 'activity',
  });

  const { data: trades = [] } = useQuery({
    queryKey: ['admin-trades'],
    queryFn: adminApi.listTrades,
    enabled: authenticated && tab === 'activity',
  });

  const { data: transfers } = useQuery({
    queryKey: ['admin-transfers'],
    queryFn: adminApi.listTransfers,
    enabled: authenticated && tab === 'activity',
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ['admin-audit', auditFilter],
    queryFn: () => adminApi.listAuditLogs(auditFilter || undefined),
    enabled: authenticated && tab === 'audit',
  });

  const loginMutation = useMutation({
    mutationFn: () => adminApi.login(emailInput, passwordInput),
    onSuccess: () => {
      setAuthError(null);
      setAuthenticated(true);
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setAuthError(err instanceof Error ? err.message : 'Admin login failed');
    },
  });

  const reconcileMutation = useMutation({
    mutationFn: adminApi.runReconciliation,
    onSuccess: (res) => {
      setReconcileReport(res);
      void refetchOverview();
    },
  });

  const liquidityMutation = useMutation({
    mutationFn: (enabled: boolean) => adminApi.toggleSandboxLiquidity(enabled),
    onSuccess: () => void refetchOverview(),
  });

  const userStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'SUSPENDED' | 'LOCKED' }) =>
      adminApi.updateUserStatus(id, status),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-users'] }),
  });

  const kycMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      adminApi.reviewKyc(id, decision),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-kyc'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      void refetchOverview();
    },
  });

  const pairStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'HALTED' }) =>
      adminApi.updatePair(id, { status }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-pairs'] }),
  });

  const assetToggleMutation = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: { depositEnabled?: boolean; withdrawalEnabled?: boolean };
    }) => adminApi.updateAsset(id, patch),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-assets'] }),
  });

  if (!authenticated) {
    return (
      <div className="relative min-h-screen bg-[#DFE6F0] text-[#0F172A]">
        <AdminAmbientBackdrop />
        <div className="relative z-10 flex min-h-screen flex-col">
          <div className="border-b border-slate-900/[0.08] bg-[#DCE4F0]/80 px-6 py-2 text-center font-mono text-xs font-medium tracking-wider text-blue-700 backdrop-blur-md">
            RESTRICTED ADMINISTRATIVE CONTROL CENTER — RBAC PROTECTED
          </div>
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-14">
            <div className="glass-panel vx-blur-in rounded-2xl p-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-blue-700">
                <Lock className="h-3.5 w-3.5" />
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider">
                  Operator Sign In
                </span>
              </div>
              <h1 className="mt-3 text-xl font-semibold text-slate-900">EXCHANGER ADMIN OPS</h1>
              <p className="mt-1 text-xs text-slate-500">
                Requires ADMIN, SUPER_ADMIN, RISK_OFFICER, or COMPLIANCE_OFFICER role.
              </p>

              <form
                className="mt-6 space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  loginMutation.mutate();
                }}
              >
                <input
                  type="text"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="admin@visionx.local"
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-900"
                />
                <input
                  type="password"
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Password"
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-900"
                />
                {authError && (
                  <div className="vx-blur-in rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                    {authError}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={loginMutation.isPending}
                  className="h-10 w-full rounded-xl bg-blue-600 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
                >
                  {loginMutation.isPending ? 'Verifying...' : 'Sign In to Admin Plane'}
                </button>
              </form>

              <div className="glass-inset mt-5 flex items-center justify-between rounded-xl p-3.5 font-mono text-[11px]">
                <span className="text-slate-600">Seeded Admin: admin@visionx.local</span>
                <button
                  type="button"
                  onClick={() => {
                    setEmailInput('admin@visionx.local');
                    setPasswordInput('AdminOps!2026');
                  }}
                  className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-medium text-blue-700 transition hover:bg-blue-100"
                >
                  Fill Dev Admin
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-[#DFE6F0] text-[#0F172A]">
      <AdminAmbientBackdrop />

      <div className="relative z-10 flex min-h-screen flex-col">
        <div className="border-b border-slate-900/[0.08] bg-[#DCE4F0]/80 px-6 py-1.5 text-center font-mono text-[11px] font-medium tracking-wider text-blue-700 backdrop-blur-md">
          EXCHANGER ADMINISTRATIVE CONTROL CENTER — ALL ACTIONS AUDITED
        </div>

        <header className="glass-header sticky top-0 z-30">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-6 py-3">
            <div className="flex flex-wrap items-center gap-5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-blue-600">
                  <Lock className="h-4 w-4" />
                </div>
                <span className="text-sm font-semibold text-slate-900">EXCHANGER ADMIN OPS</span>
              </div>

              <nav className="flex flex-wrap gap-1 rounded-xl border border-slate-900/[0.08] bg-[#E8EEF6]/70 p-1">
                {[
                  { id: 'overview', label: 'Overview & Health', icon: Activity },
                  { id: 'users', label: 'Users & KYC', icon: Users },
                  { id: 'markets', label: 'Pairs & Assets', icon: Sliders },
                  { id: 'activity', label: 'Orders & Trades', icon: Layers },
                  { id: 'audit', label: 'Audit Logs', icon: FileSearch },
                ].map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id as AdminTab)}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition ${
                      tab === id
                        ? 'border border-blue-200 bg-[#F1F5FB]/95 font-semibold text-blue-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </nav>
            </div>

            <div className="flex items-center gap-3">
              <span className="font-mono text-xs font-medium text-slate-700">{me?.email}</span>
              <button
                type="button"
                onClick={() => {
                  void adminApi.logout().then(() => setAuthenticated(false));
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-900/[0.10] bg-[#EDF2F8]/80 px-3 text-xs font-medium text-slate-700 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </header>

        <main key={tab} className="vx-blur-in mx-auto w-full max-w-[1440px] flex-1 space-y-6 px-6 py-8">
          {tab === 'overview' && (() => {
            const telemetry = overview?.marketTelemetry;
            const telemetryPairs = Array.isArray(telemetry?.pairs) ? telemetry.pairs : [];
            const telemetryStatus = getTelemetryStatusBadge(telemetry);

            return (
              <>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  {[
                    { label: 'Total Accounts', value: overview?.totalUsers ?? '—', subtext: null },
                    { label: 'Open Book Orders', value: overview?.openOrdersCount ?? '—', subtext: null },
                    { label: 'Total Executed Trades', value: overview?.totalTradesCount ?? '—', subtext: null },
                    {
                      label: '24H Simulated Volume',
                      value: overview ? `$${Number(overview.volume24hUsdt).toLocaleString()}` : '—',
                      subtext: null,
                    },
                    {
                      label: 'Sandbox Liquidity',
                      value: overview
                        ? overview.sandboxLiquidity.enabled
                          ? 'ACTIVE'
                          : 'PAUSED'
                        : '—',
                      subtext: overview
                        ? `${overview.sandboxLiquidity.activeQuotesCount} resting quotes`
                        : null,
                    },
                  ].map((card) => (
                    <div key={card.label} className="glass-panel rounded-2xl p-5">
                      <div className="text-xs font-medium text-slate-500">{card.label}</div>
                      <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                        {card.value}
                      </div>
                      {card.subtext && (
                        <div className="mt-1 font-mono text-[11px] text-slate-500">
                          {card.subtext}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Market Feed & Liquidity Telemetry */}
                <div className="glass-panel space-y-4 rounded-2xl p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Radio className="h-4 w-4 text-blue-600" />
                        <h2 className="text-sm font-semibold text-slate-900">
                          Market Feed &amp; Liquidity Telemetry
                        </h2>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Active market data feed provenance, reference prices, and internal order book spread.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                      <span
                        className={`inline-flex items-center rounded-lg border px-2.5 py-1 font-semibold ${getProviderBadgeClass(
                          telemetry?.activeProvider,
                        )}`}
                      >
                        Provider: {telemetry?.activeProvider ?? 'UNAVAILABLE'}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-lg border px-2.5 py-1 font-semibold ${telemetryStatus.className}`}
                      >
                        {telemetryStatus.label}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-lg border px-2.5 py-1 font-medium ${
                          overview?.sandboxLiquidity.enabled
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-900/[0.10] bg-[#E8EEF6]/80 text-slate-600'
                        }`}
                      >
                        Sandbox: {overview?.sandboxLiquidity.enabled ? 'ENABLED' : 'PAUSED'} ·{' '}
                        {overview?.sandboxLiquidity.activeQuotesCount ?? 0} quotes
                      </span>
                      {telemetry?.updatedAt && (
                        <span className="text-slate-500">
                          Updated {new Date(telemetry.updatedAt).toLocaleTimeString()}
                        </span>
                      )}
                    </div>
                  </div>

                  {!telemetry ? (
                    <div className="glass-inset rounded-xl p-4 font-mono text-xs text-slate-600">
                      Market feed telemetry is unavailable in the current overview payload. Sandbox liquidity
                      status ({overview?.sandboxLiquidity.enabled ? 'ENABLED' : 'PAUSED'},{' '}
                      {overview?.sandboxLiquidity.activeQuotesCount ?? 0} resting quotes) remains active.
                    </div>
                  ) : telemetryPairs.length === 0 ? (
                    <div className="glass-inset rounded-xl p-4 font-mono text-xs text-slate-600">
                      No configured trading pairs reported in market telemetry.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left font-mono text-xs tabular-nums">
                        <thead className="border-b border-slate-900/[0.08] text-[10px] uppercase text-slate-500">
                          <tr>
                            <th className="px-3 py-2.5">Pair</th>
                            <th className="px-3 py-2.5 text-right">Ref Price</th>
                            <th className="px-3 py-2.5 text-right">24h %</th>
                            <th className="px-3 py-2.5 text-right">Best Bid</th>
                            <th className="px-3 py-2.5 text-right">Best Ask</th>
                            <th className="px-3 py-2.5 text-right">Spread</th>
                            <th className="px-3 py-2.5 text-right">Internal Last</th>
                            <th className="px-3 py-2.5">Source</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-900/[0.06]">
                          {telemetryPairs.map((pair) => {
                            const change = formatPercentChange(pair.priceChangePercent24h);
                            return (
                              <tr key={pair.symbol} className="transition-colors hover:bg-slate-900/[0.03]">
                                <td className="px-3 py-2.5 font-semibold text-slate-900">{pair.symbol}</td>
                                <td className="px-3 py-2.5 text-right font-medium text-slate-900">
                                  {formatDecimalUsd(pair.lastPrice)}
                                </td>
                                <td className={`px-3 py-2.5 text-right ${change.className}`}>
                                  {change.text}
                                </td>
                                <td className="px-3 py-2.5 text-right font-medium text-emerald-700">
                                  {formatDecimalUsd(pair.bestBid)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-medium text-rose-700">
                                  {formatDecimalUsd(pair.bestAsk)}
                                </td>
                                <td className="px-3 py-2.5 text-right text-blue-700">
                                  {formatDecimalUsd(pair.spread)}
                                </td>
                                <td className="px-3 py-2.5 text-right text-slate-700">
                                  {formatDecimalUsd(pair.internalLastPrice)}
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold ${getProviderBadgeClass(
                                        pair.provider,
                                      )}`}
                                    >
                                      {pair.provider}
                                    </span>
                                    <span className="text-[11px] text-slate-600">
                                      {pair.sourceLabel}
                                    </span>
                                    {pair.isStale && (
                                      <span className="inline-flex rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                        STALE
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="grid items-stretch gap-6 lg:grid-cols-2">
                {/* Ledger Reconciliation & Fee Revenue */}
                <div className="glass-panel flex flex-col justify-between space-y-4 rounded-2xl p-5">
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-semibold text-slate-900">
                          Double-Entry Ledger Integrity
                        </h2>
                        <p className="text-xs text-slate-500">
                          Verifies SUM(DEBIT) == SUM(CREDIT) and Wallet-to-Ledger parity.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => reconcileMutation.mutate()}
                        disabled={reconcileMutation.isPending}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white transition hover:bg-blue-700"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            reconcileMutation.isPending ? 'animate-spin' : ''
                          }`}
                        />
                        Run Reconciliation
                      </button>
                    </div>

                    <div className="glass-inset rounded-xl p-3.5 font-mono text-xs">
                      <div className="flex items-center gap-2">
                        {(reconcileReport?.isBalanced ??
                          overview?.reconciliationSummary.isBalanced) ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <ShieldAlert className="h-4 w-4 text-rose-600" />
                        )}
                        <span className="font-semibold text-slate-900">
                          Balanced:{' '}
                          {(reconcileReport?.isBalanced ??
                            overview?.reconciliationSummary.isBalanced)
                            ? 'YES (100%)'
                            : 'MISMATCH'}
                        </span>
                      </div>
                      <div className="mt-1.5 text-slate-600">
                        Transactions verified:{' '}
                        {reconcileReport?.totalTransactionsChecked ??
                          overview?.reconciliationSummary.totalTransactionsChecked ??
                          0}{' '}
                        · Wallet mismatches:{' '}
                        {reconcileReport?.walletMismatchCount ??
                          overview?.reconciliationSummary.walletMismatchCount ??
                          0}
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 text-xs font-semibold text-slate-600">
                      System Fee Revenue Accounts
                    </h3>
                    <div className="grid grid-cols-2 gap-2 font-mono text-xs sm:grid-cols-4">
                      {(overview?.feeRevenueByAsset ?? []).map((f) => (
                        <div key={f.assetSymbol} className="glass-inset rounded-xl px-3 py-2.5">
                          <div className="text-[10px] text-slate-500">{f.assetSymbol}</div>
                          <div className="mt-0.5 font-semibold text-slate-900">{f.balance}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Sandbox Liquidity & System Health */}
                <div className="glass-panel flex flex-col justify-between space-y-4 rounded-2xl p-5">
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-semibold text-slate-900">
                          Sandbox Liquidity Counterparty
                        </h2>
                        <p className="text-xs text-slate-500">
                          Explicitly labeled simulated counterparty posting funded limit quotes.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          liquidityMutation.mutate(!(overview?.sandboxLiquidity.enabled ?? true))
                        }
                        className={`h-9 rounded-xl px-3.5 text-xs font-semibold transition ${
                          overview?.sandboxLiquidity.enabled
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'border border-slate-900/[0.12] bg-[#EDF2F8]/85 text-slate-800 hover:bg-[#F3F6FB]'
                        }`}
                      >
                        {overview?.sandboxLiquidity.enabled ? 'Enabled (Pause)' : 'Paused (Enable)'}
                      </button>
                    </div>

                    <div className="glass-inset space-y-1 rounded-xl p-3.5 font-mono text-xs text-slate-700">
                      <div>
                        Account:{' '}
                        {overview?.sandboxLiquidity.botEmail ?? 'liquidity-bot@visionx.local'}
                      </div>
                      <div>
                        Active Resting Quotes: {overview?.sandboxLiquidity.activeQuotesCount ?? 0}
                      </div>
                      <div>
                        Last Rebalance:{' '}
                        {overview?.sandboxLiquidity.lastTickAt
                          ? new Date(overview.sandboxLiquidity.lastTickAt).toLocaleTimeString()
                          : 'Pending'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 font-mono text-xs">
                    <div className="glass-inset rounded-xl p-3.5">
                      <div className="text-slate-500">PostgreSQL</div>
                      <div className="mt-1 font-semibold text-slate-900">
                        {health?.dependencies.postgresql.status ?? ServiceHealthState.DOWN}
                      </div>
                    </div>
                    <div className="glass-inset rounded-xl p-3.5">
                      <div className="text-slate-500">Redis</div>
                      <div className="mt-1 font-semibold text-slate-900">
                        {health?.dependencies.redis.status ?? ServiceHealthState.DOWN}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              </>
            );
          })()}

          {tab === 'users' && (
            <div className="space-y-6">
              <div className="glass-panel rounded-2xl p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
                  <h2 className="text-sm font-semibold text-slate-900">User Accounts &amp; Controls</h2>
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search email or username..."
                    className="glass-input h-9 rounded-xl px-3.5 text-xs text-slate-900"
                  />
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="border-b border-slate-900/[0.08] text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">User</th>
                        <th className="px-3 py-2.5">Roles</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5">KYC</th>
                        <th className="px-3 py-2.5">2FA</th>
                        <th className="px-3 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/[0.06]">
                      {users.map((u) => (
                        <tr key={u.id} className="transition-colors hover:bg-slate-900/[0.03]">
                          <td className="px-3 py-3">
                            <div className="font-medium text-slate-900">{u.email}</div>
                            <div className="text-[10px] text-slate-500">@{u.username}</div>
                          </td>
                          <td className="px-3 py-3 text-slate-700">{u.roles.join(', ')}</td>
                          <td className="px-3 py-3 font-semibold text-blue-600">{u.status}</td>
                          <td className="px-3 py-3 text-slate-900">{u.kycStatus}</td>
                          <td className="px-3 py-3 text-slate-500">
                            {u.twoFactorEnabled ? 'ON' : 'OFF'}
                          </td>
                          <td className="px-3 py-3 text-right">
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  userStatusMutation.mutate({ id: u.id, status: 'ACTIVE' })
                                }
                                className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100"
                              >
                                Activate
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  userStatusMutation.mutate({ id: u.id, status: 'SUSPENDED' })
                                }
                                className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                              >
                                Suspend
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-5">
                <h2 className="mb-3 text-sm font-semibold text-slate-900">KYC Review Queue</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="border-b border-slate-900/[0.08] text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">User</th>
                        <th className="px-3 py-2.5">Legal Name</th>
                        <th className="px-3 py-2.5">Document</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5 text-right">Review</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/[0.06]">
                      {kycRecords.map((k) => (
                        <tr key={k.id} className="transition-colors hover:bg-slate-900/[0.03]">
                          <td className="px-3 py-3 font-medium text-slate-900">{k.user.email}</td>
                          <td className="px-3 py-3 text-slate-700">
                            {k.fullName ?? '—'} ({k.countryCode ?? '—'})
                          </td>
                          <td className="px-3 py-3 text-slate-500">
                            {k.documentType ?? '—'} · {k.documentRef ?? '—'}
                          </td>
                          <td className="px-3 py-3 font-semibold text-blue-600">{k.status}</td>
                          <td className="px-3 py-3 text-right">
                            {k.status === 'PENDING' && (
                              <div className="inline-flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    kycMutation.mutate({ id: k.id, decision: 'APPROVED' })
                                  }
                                  className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    kycMutation.mutate({ id: k.id, decision: 'REJECTED' })
                                  }
                                  className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'markets' && (
            <div className="grid items-stretch gap-6 lg:grid-cols-2">
              <div className="glass-panel rounded-2xl p-5">
                <h2 className="mb-3 text-sm font-semibold text-slate-900">Trading Pair Controls</h2>
                <div className="space-y-3">
                  {pairs.map((p) => (
                    <div
                      key={p.id}
                      className="glass-inset flex items-center justify-between rounded-xl p-3.5 font-mono text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{p.symbol}</div>
                        <div className="text-[11px] text-slate-500">
                          Maker {(Number(p.makerFeeRate) * 100).toFixed(2)}% · Taker{' '}
                          {(Number(p.takerFeeRate) * 100).toFixed(2)}% · Min Qty {p.minOrderQty}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          pairStatusMutation.mutate({
                            id: p.id,
                            status: p.status === 'ACTIVE' ? 'HALTED' : 'ACTIVE',
                          })
                        }
                        className={`rounded-lg border px-3 py-1.5 text-[11px] font-semibold ${
                          p.status === 'ACTIVE'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-rose-200 bg-rose-50 text-rose-700'
                        }`}
                      >
                        {p.status} (Toggle)
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-5">
                <h2 className="mb-3 text-sm font-semibold text-slate-900">Simulated Asset Controls</h2>
                <div className="space-y-3">
                  {assets.map((a) => (
                    <div
                      key={a.id}
                      className="glass-inset flex items-center justify-between rounded-xl p-3.5 font-mono text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{a.symbol}</div>
                        <div className="text-[11px] text-slate-500">{a.name}</div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            assetToggleMutation.mutate({
                              id: a.id,
                              patch: { depositEnabled: !a.depositEnabled },
                            })
                          }
                          className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                            a.depositEnabled
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-rose-200 bg-rose-50 text-rose-700'
                          }`}
                        >
                          Deposit: {a.depositEnabled ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            assetToggleMutation.mutate({
                              id: a.id,
                              patch: { withdrawalEnabled: !a.withdrawalEnabled },
                            })
                          }
                          className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                            a.withdrawalEnabled
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-rose-200 bg-rose-50 text-rose-700'
                          }`}
                        >
                          Withdraw: {a.withdrawalEnabled ? 'ON' : 'OFF'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'activity' && (
            <div className="space-y-6">
              <div className="glass-panel rounded-2xl p-5">
                <h2 className="mb-3 text-sm font-semibold text-slate-900">Recent Platform Orders</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead className="border-b border-slate-900/[0.08] text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">User</th>
                        <th className="px-3 py-2.5">Pair</th>
                        <th className="px-3 py-2.5">Side / Type</th>
                        <th className="px-3 py-2.5 text-right">Price</th>
                        <th className="px-3 py-2.5 text-right">Qty / Filled</th>
                        <th className="px-3 py-2.5 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/[0.06]">
                      {orders.map((o) => (
                        <tr key={o.id} className="transition-colors hover:bg-slate-900/[0.03]">
                          <td className="px-3 py-2.5 font-medium text-slate-900">{o.userEmail}</td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900">{o.symbol}</td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {o.side} {o.type}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-900">
                            {o.price ?? 'MARKET'}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-900">
                            {o.quantity} / {o.filledQuantity}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-blue-600">
                            {o.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-5">
                <h2 className="mb-3 text-sm font-semibold text-slate-900">Recent Executed Trades</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead className="border-b border-slate-900/[0.08] text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">Pair</th>
                        <th className="px-3 py-2.5">Maker</th>
                        <th className="px-3 py-2.5">Taker</th>
                        <th className="px-3 py-2.5 text-right">Price</th>
                        <th className="px-3 py-2.5 text-right">Qty</th>
                        <th className="px-3 py-2.5 text-right">Quote</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/[0.06]">
                      {trades.map((t) => (
                        <tr key={t.id} className="transition-colors hover:bg-slate-900/[0.03]">
                          <td className="px-3 py-2.5 font-semibold text-slate-900">{t.symbol}</td>
                          <td className="px-3 py-2.5 text-slate-600">{t.makerEmail}</td>
                          <td className="px-3 py-2.5 text-slate-600">{t.takerEmail}</td>
                          <td className="px-3 py-2.5 text-right font-medium text-slate-900">
                            {t.price}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-900">{t.quantity}</td>
                          <td className="px-3 py-2.5 text-right font-semibold text-blue-600">
                            {t.quoteAmount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-5">
                <h2 className="mb-3 text-sm font-semibold text-slate-900">
                  Simulated Deposits ({transfers?.deposits.length ?? 0}) &amp; Withdrawals (
                  {transfers?.withdrawals.length ?? 0})
                </h2>
                <div className="grid gap-4 font-mono text-xs md:grid-cols-2">
                  <div className="space-y-1.5">
                    {(transfers?.deposits ?? []).slice(0, 10).map((d) => (
                      <div
                        key={d.id}
                        className="glass-inset flex justify-between rounded-xl px-3.5 py-2.5"
                      >
                        <span className="text-slate-600">{d.userEmail}</span>
                        <span className="font-semibold text-emerald-700">
                          +{d.amount} {d.assetSymbol}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1.5">
                    {(transfers?.withdrawals ?? []).slice(0, 10).map((w) => (
                      <div
                        key={w.id}
                        className="glass-inset flex justify-between rounded-xl px-3.5 py-2.5"
                      >
                        <span className="text-slate-600">{w.userEmail}</span>
                        <span className="font-semibold text-rose-700">
                          -{w.amount} {w.assetSymbol}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'audit' && (
            <div className="glass-panel rounded-2xl p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
                <h2 className="text-sm font-semibold text-slate-900">Immutable Platform Audit Logs</h2>
                <input
                  type="text"
                  value={auditFilter}
                  onChange={(e) => setAuditFilter(e.target.value)}
                  placeholder="Filter by action (e.g. ORDER, ADMIN)..."
                  className="glass-input h-9 rounded-xl px-3.5 font-mono text-xs text-slate-900"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="border-b border-slate-900/[0.08] text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Timestamp</th>
                      <th className="px-3 py-2.5">Severity</th>
                      <th className="px-3 py-2.5">Action</th>
                      <th className="px-3 py-2.5">Actor</th>
                      <th className="px-3 py-2.5">Target</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/[0.06]">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="transition-colors hover:bg-slate-900/[0.03]">
                        <td className="px-3 py-2.5 text-slate-500">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td
                          className={`px-3 py-2.5 font-semibold ${
                            log.severity === 'CRITICAL'
                              ? 'text-rose-700'
                              : log.severity === 'WARNING'
                                ? 'text-amber-700'
                                : 'text-blue-600'
                          }`}
                        >
                          {log.severity}
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-900">{log.action}</td>
                        <td className="px-3 py-2.5 text-slate-600">{log.actorEmail ?? 'SYSTEM'}</td>
                        <td className="px-3 py-2.5 text-slate-500">
                          {log.targetType} {log.targetId ? `(${log.targetId.slice(0, 8)}...)` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
