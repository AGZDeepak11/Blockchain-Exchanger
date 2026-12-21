import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AssetTable } from '../components/AssetTable.jsx';
import { useWallet } from '../hooks/useWallet.js';
import { walletService } from '../services/walletService.js';
import { formatUsdt } from '../utils/formatCurrency.js';

export function Portfolio() {
  const { portfolio, refreshWallet } = useWallet();
  const [performance, setPerformance] = useState([]);
  const [supportedAssets, setSupportedAssets] = useState([]);
  const [mode, setMode] = useState('deposit');
  const [assetSymbol, setAssetSymbol] = useState('USDT');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    walletService
      .getAssets()
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) {
          setSupportedAssets(list);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    walletService
      .getPortfolioPerformance()
      .then((res) => setPerformance(res.points || []))
      .catch(() => setPerformance([]));
  }, [portfolio]);

  const handleSimulatedTransfer = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      if (mode === 'deposit') {
        await walletService.simulateDeposit({ assetSymbol, amount, note });
        setFeedback({ ok: true, text: `Simulated +${amount} ${assetSymbol} deposit credited.` });
      } else {
        await walletService.simulateWithdraw({
          assetSymbol,
          amount,
          destination: note || 'Simulated paper exit',
        });
        setFeedback({ ok: true, text: `Simulated -${amount} ${assetSymbol} withdrawal recorded.` });
      }
      setAmount('');
      await refreshWallet();
    } catch (err) {
      setFeedback({ ok: false, text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const holdings = portfolio?.holdings || [];
  const pnlNum = Number(portfolio?.totalProfitAndLoss || 0);
  const assetOptions =
    supportedAssets.length > 0
      ? supportedAssets.map((a) => a.symbol)
      : holdings.map((h) => h.assetSymbol);

  const maxEq = Math.max(1, ...performance.map((p) => Number(p.equityUsdt || 0)));
  const minEq = Math.min(0, ...performance.map((p) => Number(p.equityUsdt || 0)));
  const rangeEq = Math.max(1, maxEq - minEq);
  const chartPoints = performance
    .map((p, idx) => {
      const x = performance.length <= 1 ? 0 : (idx / (performance.length - 1)) * 560;
      const y = 110 - ((Number(p.equityUsdt) - minEq) / rangeEq) * 90;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#F1F5F9]">Portfolio &amp; Wallet</h1>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Database-backed paper balances starting at 0.00 across all supported assets.
          </p>
        </div>
        <Link to="/transactions" className="cx-btn-blue rounded-md px-3.5 py-2 text-xs">
          Transaction History
        </Link>
      </div>

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="cx-stat-card">
          <div className="text-xs text-[#94A3B8]">Portfolio Value</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#F1F5F9]">
            {formatUsdt(portfolio?.totalPortfolioBalance)}
          </div>
        </div>
        <div className="cx-stat-card">
          <div className="text-xs text-[#94A3B8]">Available Balance</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#F1F5F9]">
            {formatUsdt(portfolio?.availableBalance)}
          </div>
        </div>
        <div className="cx-stat-card">
          <div className="text-xs text-[#94A3B8]">Locked Balance</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#F1F5F9]">
            {formatUsdt(portfolio?.lockedBalance)}
          </div>
        </div>
        <div className="cx-stat-card">
          <div className="text-xs text-[#94A3B8]">Profit and Loss</div>
          <div
            className={`mt-2 font-mono text-2xl font-bold ${
              pnlNum === 0
                ? 'text-[#94A3B8]'
                : pnlNum > 0
                  ? 'text-[#16C784]'
                  : 'text-[#EA3943]'
            }`}
          >
            {pnlNum > 0 ? '+' : ''}
            {formatUsdt(pnlNum)}
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Portfolio Performance Curve */}
        <div className="cx-panel p-5 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Portfolio Performance</h2>
            <span className="font-mono text-xs text-[#94A3B8]">
              {performance.length} checkpoints
            </span>
          </div>
          {performance.length < 2 ? (
            <div className="flex h-36 items-center justify-center rounded-md border border-[#262D3A] bg-[#131722] font-mono text-xs text-[#94A3B8]">
              No transactions yet.
            </div>
          ) : (
            <div className="rounded-md border border-[#262D3A] bg-[#131722] p-3">
              <svg viewBox="0 0 560 125" className="h-32 w-full overflow-visible">
                <polyline
                  fill="none"
                  stroke="#3B82F6"
                  strokeWidth="2.5"
                  points={chartPoints}
                />
              </svg>
            </div>
          )}
        </div>

        {/* Manual Simulated Deposit / Withdrawal Panel */}
        <div className="cx-panel p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Simulated Deposit / Withdraw</h2>
            <span className="rounded border border-[#262D3A] bg-[#131722] px-2 py-0.5 font-mono text-[9px] font-bold text-[#94A3B8]">
              PAPER ONLY
            </span>
          </div>
          <p className="mb-3 text-[11px] text-[#94A3B8]">
            Manually fund or debit simulated balances for testing spot orders. Never real funds.
          </p>

          <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-md border border-[#262D3A] bg-[#0B0E11] p-1">
            {['deposit', 'withdraw'].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`h-8 rounded font-mono text-xs font-semibold capitalize ${
                  mode === m ? 'bg-[#3B82F6] text-white' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                Simulated {m}
              </button>
            ))}
          </div>

          <form onSubmit={handleSimulatedTransfer} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={assetSymbol}
                onChange={(e) => setAssetSymbol(e.target.value)}
                className="cx-input rounded-md px-3 py-2 font-mono text-xs"
              >
                {(assetOptions.length > 0 ? assetOptions : ['USDT']).map((sym) => (
                  <option key={sym} value={sym}>
                    {sym}
                  </option>
                ))}
              </select>
              <input
                type="text"
                inputMode="decimal"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Amount (0.00)"
                className="cx-input rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>

            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={mode === 'deposit' ? 'Optional memo' : 'Destination label'}
              className="cx-input w-full rounded-md px-3 py-2 text-xs"
            />

            {feedback && (
              <div
                className={`rounded-md border px-3 py-2 text-xs ${
                  feedback.ok
                    ? 'border-[#16C784]/40 bg-[#16C784]/10 text-[#16C784]'
                    : 'border-[#EA3943]/40 bg-[#EA3943]/10 text-[#EA3943]'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="cx-btn-blue h-9 w-full rounded-md text-xs disabled:opacity-50"
            >
              {submitting
                ? 'Processing...'
                : mode === 'deposit'
                  ? 'Credit Paper Deposit'
                  : 'Debit Paper Withdrawal'}
            </button>
          </form>
        </div>
      </div>

      {/* Asset Balances */}
      <div>
        <h2 className="mb-3 text-sm font-semibold text-[#F1F5F9]">Assets</h2>
        <AssetTable holdings={holdings} onSelectAsset={(sym) => setAssetSymbol(sym)} />
      </div>
    </div>
  );
}
