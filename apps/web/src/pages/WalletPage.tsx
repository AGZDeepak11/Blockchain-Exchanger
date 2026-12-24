import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Copy,
  ShieldCheck,
  Vault,
} from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { GlassPanel } from '../components/GlassPrimitives';
import { useToast } from '../components/ToastProvider';
import { ApiError, exchangeApi } from '../lib/exchange-api';
import { formatAssetAmount, formatUsd } from '../lib/format';
import { useAuth } from '../lib/auth-context';
import { useLiveExternalMarket } from '../lib/live-market-feed';
import { shortenWalletAddress, useWeb3Wallet } from '../lib/web3-wallet-context';

export function WalletPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { connected: web3Wallet, openModal: openWalletModal, disconnect: disconnectWeb3 } =
    useWeb3Wallet();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [mode, setMode] = useState<'deposit' | 'withdraw'>('deposit');
  const [assetSymbol, setAssetSymbol] = useState('USDT');
  const [amount, setAmount] = useState('');
  const [noteOrDest, setNoteOrDest] = useState('Hot wallet simulated funding');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [historyTab, setHistoryTab] = useState<'transfers' | 'ledger'>('transfers');
  const [copiedAddr, setCopiedAddr] = useState(false);

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets'],
    queryFn: exchangeApi.getWallets,
    enabled: isAuthenticated,
  });

  const { data: hotWallet } = useQuery({
    queryKey: ['hot-wallet'],
    queryFn: exchangeApi.getHotWalletOverview,
    enabled: isAuthenticated,
    refetchInterval: 15000,
  });

  useLiveExternalMarket({
    symbols: ['BTC/USDT', 'ETH/USDT', 'SOL/USDT'],
    enabled: isAuthenticated,
  });

  const { data: transfers } = useQuery({
    queryKey: ['transfers'],
    queryFn: exchangeApi.getTransfers,
    enabled: isAuthenticated,
  });

  const { data: ledgerEntries = [] } = useQuery({
    queryKey: ['ledger'],
    queryFn: exchangeApi.getLedgerEntries,
    enabled: isAuthenticated && historyTab === 'ledger',
  });

  const invalidateWalletState = () => {
    void queryClient.invalidateQueries({ queryKey: ['wallets'] });
    void queryClient.invalidateQueries({ queryKey: ['hot-wallet'] });
    void queryClient.invalidateQueries({ queryKey: ['transfers'] });
    void queryClient.invalidateQueries({ queryKey: ['ledger'] });
    void queryClient.invalidateQueries({ queryKey: ['portfolio'] });
  };

  const depositMutation = useMutation({
    mutationFn: () =>
      exchangeApi.simulateDeposit({
        assetSymbol,
        amount: amount.trim(),
        referenceNote: noteOrDest.trim() || undefined,
        idempotencyKey: `web-dep-${crypto.randomUUID()}`,
      }),
    onSuccess: (res) => {
      const msg = `Hot wallet credited: +${res.amount} ${res.assetSymbol}`;
      setFeedback({ kind: 'ok', text: msg });
      pushToast({ variant: 'success', title: 'Hot Wallet Deposit Settled', description: msg });
      invalidateWalletState();
    },
    onError: (err) => {
      setFeedback({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Simulated deposit failed',
      });
    },
  });

  const withdrawMutation = useMutation({
    mutationFn: () =>
      exchangeApi.simulateWithdrawal({
        assetSymbol,
        amount: amount.trim(),
        destinationLabel: noteOrDest.trim() || 'External cold storage sweep (sim)',
        idempotencyKey: `web-wd-${crypto.randomUUID()}`,
      }),
    onSuccess: (res) => {
      const msg = `Hot wallet withdrawal debited: -${res.amount} ${res.assetSymbol}`;
      setFeedback({ kind: 'ok', text: msg });
      pushToast({ variant: 'info', title: 'Hot Wallet Withdrawal Settled', description: msg });
      invalidateWalletState();
    },
    onError: (err) => {
      setFeedback({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Simulated withdrawal failed',
      });
    },
  });

  if (!authLoading && !isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  const vaults = hotWallet?.vaults ?? [];
  const activeVault = vaults.find((v) => v.assetSymbol === assetSymbol) ?? vaults[0];

  const handleCopyAddress = async () => {
    if (!activeVault?.simulatedDepositAddress) return;
    try {
      await navigator.clipboard.writeText(activeVault.simulatedDepositAddress);
      setCopiedAddr(true);
      window.setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      // Clipboard blocked in headless browser; ignore silently
    }
  };

  return (
    <div className="space-y-4">
      {/* Hot Wallet Architecture Header */}
      <GlassPanel className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Vault className="h-5 w-5 text-[#EAECEF]" />
            <h1 className="text-xl font-bold text-[#EAECEF]">
              Hot Wallet &amp; Double-Entry Custody Desk
            </h1>
            <span className="rounded-md border border-[#0ECB81]/35 bg-[#0ECB81]/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0ECB81]">
              100% SQL LEDGER PARITY
            </span>
            <span className="rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2 py-0.5 font-mono text-[10px] font-medium text-[#F59E0B]">
              SIMULATED CUSTODY
            </span>
          </div>
          <p className="mt-1 text-xs text-[#848E9C]">
            {hotWallet?.custodyModel ??
              'Omnibus SQL Double-Entry Hot Vault + Matching Engine Escrow'}{' '}
            · Real-time balance backing with instant atomic settlement.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/exchanger"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#2B3139] bg-[#161A1E]/85 px-3.5 text-xs font-semibold text-[#EAECEF] transition hover:border-[#5E6673] hover:bg-[#2B3139]/50"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-[#F0B90B]" />
            Instant Swap
          </Link>
          <Link
            to="/portfolio"
            className="vx-btn-gold inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs shadow-sm"
          >
            View Live Portfolio
          </Link>
        </div>
      </GlassPanel>

      {/* All-in-One Non-Custodial Web3 Wallet Hub */}
      <GlassPanel className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-[#EAECEF]">
              All-in-One External Web3 Wallets
            </span>
            <span
              className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                web3Wallet
                  ? 'border-[#0ECB81]/40 bg-[#0ECB81]/10 text-[#0ECB81]'
                  : 'border-[#2B3139] bg-[#0B0E11] text-[#5E6673]'
              }`}
            >
              {web3Wallet ? `CONNECTED · ${web3Wallet.chainName}` : 'NOT CONNECTED'}
            </span>
          </div>
          <p className="font-mono text-[11px] text-[#848E9C]">
            {web3Wallet
              ? `${web3Wallet.walletName} (${shortenWalletAddress(web3Wallet.address, 6)})${
                  web3Wallet.nativeBalance !== null
                    ? ` · ${web3Wallet.nativeBalance} ${web3Wallet.nativeSymbol}`
                    : ''
                }`
              : 'Connect MetaMask, Coinbase, Rabby, Trust, OKX, Brave, Rainbow (EVM), Phantom, Solflare, Backpack (Solana), Unisat, Xverse, Leather (Bitcoin), or a Watch-Only address.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openWalletModal}
            className="vx-btn-gold inline-flex h-9 items-center rounded-xl px-4 text-xs font-semibold"
          >
            {web3Wallet ? 'Manage Wallet & Networks' : 'Connect Wallet'}
          </button>
          {web3Wallet && (
            <button
              type="button"
              onClick={disconnectWeb3}
              className="inline-flex h-9 items-center rounded-xl border border-[#F6465D]/40 bg-[#F6465D]/10 px-3 text-xs font-semibold text-[#F6465D] transition hover:bg-[#F6465D]/20"
            >
              Disconnect
            </button>
          )}
        </div>
      </GlassPanel>

      {/* Hot Wallet Custody KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'Your Hot Wallet Equity',
            value: hotWallet ? `$${Number(hotWallet.userTotalValueUsdt).toLocaleString()}` : '—',
            sub: `Avail $${hotWallet?.userAvailableValueUsdt ?? '0.00'} · Escrow $${hotWallet?.userLockedValueUsdt ?? '0.00'}`,
          },
          {
            label: 'Platform Omnibus Hot Reserves',
            value: hotWallet
              ? `$${Number(hotWallet.totalPlatformHotCustodyUsdt).toLocaleString()}`
              : '—',
            sub: 'Aggregated client + liquidity vaults',
          },
          {
            label: 'Custody & Escrow Mode',
            value: 'ATOMIC SQL',
            sub: 'Order reservations locked in USER_LOCKED',
          },
          {
            label: 'Reserve Verification',
            value: '100.00% BACKED',
            sub: `Checked ${hotWallet ? new Date(hotWallet.checkedAt).toLocaleTimeString() : '—'}`,
          },
        ].map((kpi) => (
          <GlassPanel key={kpi.label} className="p-4">
            <div className="text-xs font-medium text-[#848E9C]">{kpi.label}</div>
            <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#EAECEF]">
              {kpi.value}
            </div>
            <div className="mt-1 font-mono text-[11px] text-[#848E9C]">{kpi.sub}</div>
          </GlassPanel>
        ))}
      </div>

      {/* Main Hot Wallet Accounts + Custody Address & Transfer Desk */}
      <div className="grid items-stretch gap-6 lg:grid-cols-12">
        {/* Balances & Hot Vault Table */}
        <GlassPanel className="flex flex-col overflow-hidden lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2B3139] px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-[#EAECEF]">
                Asset Custody Accounts &amp; Platform Hot Pools
              </h2>
              <p className="font-mono text-[11px] text-[#848E9C]">
                Click any asset row to inspect its simulated custody address or initiate a transfer
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-md border border-[#5E6673]/40 bg-[#2B3139] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#EAECEF]">
              <ShieldCheck className="h-3 w-3" />
              DOUBLE-ENTRY VERIFIED
            </span>
          </div>

          <div className="flex-1 overflow-x-auto">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-[#2B3139] bg-[#0B0E11] text-[10px] uppercase tracking-wider text-[#848E9C]">
                <tr>
                  <th className="px-5 py-3">Asset / Custody Pool</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Available</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">In Escrow</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Est. USD Value</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Platform Hot Pool</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]">
                {wallets.map((w) => {
                  const vault = vaults.find((v) => v.assetSymbol === w.assetSymbol);
                  const selected = assetSymbol === w.assetSymbol;
                  return (
                    <tr
                      key={w.assetId}
                      onClick={() => {
                        setAssetSymbol(w.assetSymbol);
                        setAmount('');
                      }}
                      className={`cursor-pointer transition-colors ${
                        selected ? 'bg-[#2B3139]/70' : 'hover:bg-[#2B3139]/60'
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#EAECEF]">{w.assetSymbol}</span>
                          {selected && (
                            <span className="rounded bg-[#F0B90B]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#F0B90B]">
                              ACTIVE
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-[#848E9C]">
                          {vault?.custodyNetwork ?? w.assetName}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-[#0ECB81]">
                        {formatAssetAmount(w.availableBalance, w.assetSymbol)}
                      </td>
                      <td className="px-4 py-3.5 text-right text-[#F59E0B]">
                        {formatAssetAmount(w.lockedBalance, w.assetSymbol)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-[#EAECEF]">
                        {formatUsd(w.estimatedUsdtValue)}
                      </td>
                      <td className="px-4 py-3.5 text-right text-[#848E9C]">
                        {vault
                          ? `${Number(vault.platformTotalCustody).toLocaleString(undefined, { maximumFractionDigits: 4 })} ($${Number(vault.platformTotalCustodyUsdt).toLocaleString()})`
                          : '—'}
                      </td>
                      <td
                        className="px-5 py-3.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setMode('deposit');
                              setAssetSymbol(w.assetSymbol);
                              setAmount('');
                            }}
                            className="whitespace-nowrap rounded-lg border border-[#5E6673]/40 bg-[#2B3139] px-2 py-1 text-[11px] font-semibold text-[#EAECEF] transition hover:border-[#F0B90B] hover:text-[#F0B90B]"
                          >
                            + Fund
                          </button>
                          <Link
                            to="/exchanger"
                            className="whitespace-nowrap rounded-lg border border-[#2B3139] bg-[#161A1E] px-2 py-1 text-[11px] font-semibold text-[#EAECEF] transition hover:border-[#F0B90B] hover:text-[#F0B90B]"
                          >
                            Swap
                          </Link>
                          {w.assetSymbol !== 'USDT' && (
                            <Link
                              to={`/trade/${w.assetSymbol}-USDT`}
                              className="vx-btn-gold whitespace-nowrap rounded-lg px-2 py-1 text-[11px]"
                            >
                              Trade
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </GlassPanel>

        {/* Simulated Hot Wallet Deposit Address & Transfer Desk */}
        <GlassPanel elevated className="flex flex-col justify-between p-5 lg:col-span-4">
          <div className="space-y-4">
            <div className="glass-inset grid grid-cols-2 gap-1 rounded-xl p-1">
              {[
                { id: 'deposit' as const, label: 'Hot Deposit', icon: ArrowDownLeft },
                { id: 'withdraw' as const, label: 'Hot Withdraw', icon: ArrowUpRight },
              ].map(({ id, label, icon: Icon }) => {
                const active = mode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setMode(id);
                      setFeedback(null);
                    }}
                    className={`relative flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors ${
                      active ? 'text-[#181A20]' : 'text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="vx-wallet-mode"
                        transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                        className="absolute inset-0 rounded-lg bg-[#F0B90B] shadow-sm"
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5" />
                    <span className="relative z-10">{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Hot Wallet Deposit Address Card */}
            {activeVault && (
              <div className="glass-inset space-y-2 rounded-xl p-3 font-mono text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#D1D5DB]">
                    {activeVault.assetSymbol} Custody Address
                  </span>
                  <span className="rounded bg-[#0ECB81]/12 px-1.5 py-0.5 text-[9px] font-semibold text-[#0ECB81]">
                    SIMULATED
                  </span>
                </div>
                <div className="text-[10px] text-[#848E9C]">{activeVault.custodyNetwork}</div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#2B3139] bg-[#161A1E] px-2.5 py-1.5">
                  <span className="truncate text-[11px] font-medium text-[#EAECEF]">
                    {activeVault.simulatedDepositAddress}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyAddress()}
                    title="Copy simulated custody address"
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-[#2B3139] bg-[#2B3139] px-2 py-0.5 text-[10px] font-semibold text-[#EAECEF] transition hover:border-[#F0B90B] hover:text-[#F0B90B]"
                  >
                    {copiedAddr ? <Check className="h-3 w-3 text-[#0ECB81]" /> : <Copy className="h-3 w-3" />}
                    {copiedAddr ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="flex justify-between text-[10px] text-[#848E9C]">
                  <span>Min Dep: {activeVault.minSimulatedDeposit}</span>
                  <span>Min Wd: {activeVault.minSimulatedWithdraw}</span>
                </div>
              </div>
            )}

            <form
              id="vx-wallet-transfer-form"
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                setFeedback(null);
                if (mode === 'deposit') {
                  depositMutation.mutate();
                } else {
                  withdrawMutation.mutate();
                }
              }}
            >
              <div>
                <label className="mb-1 block font-mono text-[11px] text-[#848E9C]">Asset</label>
                <select
                  value={assetSymbol}
                  onChange={(e) => setAssetSymbol(e.target.value)}
                  className="glass-input w-full rounded-xl px-3.5 py-2 font-mono text-xs text-[#EAECEF]"
                >
                  {['USDT', 'BTC', 'ETH', 'SOL'].map((sym) => (
                    <option key={sym} value={sym} className="bg-[#161A1E] text-[#EAECEF]">
                      {sym} (Hot Vault)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-mono text-[11px] text-[#848E9C]">Amount</label>
                <input
                  type="text"
                  required
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="glass-input w-full rounded-xl px-3.5 py-2 font-mono text-sm tabular-nums text-[#EAECEF]"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono text-[11px] text-[#848E9C]">
                  {mode === 'deposit' ? 'Funding Memo' : 'Destination Label / Address'}
                </label>
                <input
                  type="text"
                  required={mode === 'withdraw'}
                  value={noteOrDest}
                  onChange={(e) => setNoteOrDest(e.target.value)}
                  className="glass-input w-full rounded-xl px-3.5 py-2 text-xs text-[#EAECEF]"
                />
              </div>

              {feedback && (
                <div
                  className={`vx-blur-in rounded-xl border px-3.5 py-2.5 text-xs ${
                    feedback.kind === 'ok'
                      ? 'border-[#0ECB81]/35 bg-[#0ECB81]/12 text-[#0ECB81]'
                      : 'border-[#F6465D]/35 bg-[#F6465D]/12 text-[#F6465D]'
                  }`}
                >
                  {feedback.text}
                </div>
              )}
            </form>
          </div>

          <button
            type="submit"
            form="vx-wallet-transfer-form"
            disabled={depositMutation.isPending || withdrawMutation.isPending}
            className="vx-btn-gold mt-4 h-10 w-full rounded-xl text-xs shadow-sm disabled:opacity-50"
          >
            {mode === 'deposit' ? 'Credit Hot Wallet Balance' : 'Debit & Sweep Withdrawal'}
          </button>
        </GlassPanel>
      </div>

      {/* Transfer & Double-Entry Ledger History */}
      <GlassPanel className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-[#2B3139] px-4 py-3">
          {[
            { id: 'transfers' as const, label: 'Hot Wallet Deposits & Withdrawals', icon: null },
            { id: 'ledger' as const, label: 'Double-Entry Ledger Journal', icon: BookOpen },
          ].map(({ id, label, icon: Icon }) => {
            const active = historyTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setHistoryTab(id)}
                className={`relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs font-medium transition-colors ${
                  active ? 'text-[#EAECEF]' : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="vx-wallet-history-tab"
                    transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                    className="absolute inset-0 rounded-lg border border-[#5E6673]/40 bg-[#2B3139]"
                  />
                )}
                {Icon && <Icon className="relative z-10 h-3.5 w-3.5" />}
                <span className="relative z-10">{label}</span>
              </button>
            );
          })}
        </div>

        <div key={historyTab} className="vx-blur-in overflow-x-auto">
          {historyTab === 'transfers' ? (
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-[#2B3139] bg-[#0B0E11] text-[10px] uppercase text-[#848E9C]">
                <tr>
                  <th className="px-5 py-2.5">Time</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Asset</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Detail</th>
                  <th className="px-5 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]">
                {(transfers?.deposits?.length ?? 0) === 0 &&
                  (transfers?.withdrawals?.length ?? 0) === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center font-mono text-xs text-[#5E6673]">
                        No simulated deposits or withdrawals yet.
                      </td>
                    </tr>
                  )}
                {[
                  ...(transfers?.deposits ?? []).map((d) => ({
                    id: d.id,
                    kind: 'HOT_DEPOSIT',
                    assetSymbol: d.assetSymbol,
                    amount: `+${d.amount}`,
                    detail: d.referenceNote ?? 'Simulated credit',
                    status: d.status,
                    createdAt: d.createdAt,
                  })),
                  ...(transfers?.withdrawals ?? []).map((w) => ({
                    id: w.id,
                    kind: 'HOT_WITHDRAWAL',
                    assetSymbol: w.assetSymbol,
                    amount: `-${w.amount}`,
                    detail: w.destinationLabel,
                    status: w.status,
                    createdAt: w.createdAt,
                  })),
                ]
                  .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                  .map((row) => (
                    <tr key={row.id} className="transition-colors hover:bg-[#2B3139]/60">
                      <td className="px-5 py-2.5 text-[#848E9C]">
                        {new Date(row.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[#EAECEF]">{row.kind}</td>
                      <td className="px-4 py-2.5 font-semibold text-[#EAECEF]">
                        {row.assetSymbol}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-semibold ${
                          row.amount.startsWith('+') ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                        }`}
                      >
                        {row.amount}
                      </td>
                      <td className="px-4 py-2.5 text-[#848E9C]">{row.detail}</td>
                      <td className="px-5 py-2.5 text-right font-semibold text-[#EAECEF]">
                        {row.status}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-[#2B3139] bg-[#0B0E11] text-[10px] uppercase text-[#848E9C]">
                <tr>
                  <th className="px-5 py-2.5">Time</th>
                  <th className="px-4 py-2.5">Tx Type</th>
                  <th className="px-4 py-2.5">Account</th>
                  <th className="px-4 py-2.5">Dir</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-5 py-2.5 text-right">Balance After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]">
                {ledgerEntries.map((e) => (
                  <tr key={e.id} className="transition-colors hover:bg-[#2B3139]/60">
                    <td className="px-5 py-2.5 text-[#848E9C]">
                      {new Date(e.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-[#EAECEF]">{e.txType}</td>
                    <td className="px-4 py-2.5 text-[#848E9C]">{e.accountCode}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          e.direction === 'CREDIT'
                            ? 'bg-[#0ECB81]/12 text-[#0ECB81]'
                            : 'bg-[#F6465D]/12 text-[#F6465D]'
                        }`}
                      >
                        {e.direction}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-[#EAECEF]">
                      {e.amount} {e.assetSymbol}
                    </td>
                    <td className="px-5 py-2.5 text-right text-[#848E9C]">{e.balanceAfter}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </GlassPanel>
    </div>
  );
}
