import {
  Activity,
  ArrowDownToLine,
  ArrowLeftRight,
  Briefcase,
  CandlestickChart,
  Droplets,
  Globe,
  History,
  KeyRound,
  Network,
  Search,
  Shield,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

interface CommandItem {
  id: string;
  group: 'Pairs' | 'Modules';
  label: string;
  hint: string;
  to: string;
  icon: typeof Globe;
}

const COMMAND_ITEMS: CommandItem[] = [
  { id: 'pair-btc', group: 'Pairs', label: 'BTC / USDT', hint: 'Dual Exchange', to: '/exchange/BTC-USDT', icon: ArrowLeftRight },
  { id: 'pair-eth', group: 'Pairs', label: 'ETH / USDT', hint: 'Dual Exchange', to: '/exchange/ETH-USDT', icon: ArrowLeftRight },
  { id: 'pair-sol', group: 'Pairs', label: 'SOL / USDT', hint: 'Dual Exchange', to: '/exchange/SOL-USDT', icon: ArrowLeftRight },
  { id: 'pair-bnb', group: 'Pairs', label: 'BNB / USDT', hint: 'Dual Exchange', to: '/exchange/BNB-USDT', icon: ArrowLeftRight },
  { id: 'pair-xrp', group: 'Pairs', label: 'XRP / USDT', hint: 'Dual Exchange', to: '/exchange/XRP-USDT', icon: ArrowLeftRight },
  { id: 'mod-exchange', group: 'Modules', label: 'Dual Exchange', hint: 'Buy & Sell Spot', to: '/exchange/BTC-USDT', icon: ArrowLeftRight },
  { id: 'mod-spot', group: 'Modules', label: 'Spot Terminal', hint: 'Chart & Order Book', to: '/trade/BTC-USDT', icon: CandlestickChart },
  { id: 'mod-margin', group: 'Modules', label: 'USDT-M Perpetuals', hint: 'Margin Simulator 25x', to: '/margin', icon: Activity },
  { id: 'mod-markets', group: 'Modules', label: 'Markets', hint: 'Live Prices & Movers', to: '/markets', icon: Globe },
  { id: 'mod-convert', group: 'Modules', label: 'Instant Convert', hint: 'Fast Asset Swap', to: '/exchanger', icon: ArrowLeftRight },
  { id: 'mod-dex', group: 'Modules', label: 'DEX Aggregator', hint: 'Multi-Chain Quotes', to: '/dex', icon: Network },
  { id: 'mod-pools', group: 'Modules', label: 'Earn & Liquidity Pools', hint: 'DeFiLlama Verified', to: '/liquidity', icon: Droplets },
  { id: 'mod-portfolio', group: 'Modules', label: 'Portfolio', hint: 'Balances & P&L', to: '/portfolio', icon: Briefcase },
  { id: 'mod-wallet', group: 'Modules', label: 'Wallet', hint: 'Custody & Transfers', to: '/wallet', icon: Wallet },
  { id: 'mod-deposit', group: 'Modules', label: 'Deposit', hint: 'Simulated Funding', to: '/wallet?tab=deposit', icon: ArrowDownToLine },
  { id: 'mod-history', group: 'Modules', label: 'Trading History', hint: 'Orders, Fills & CSV', to: '/trading-history', icon: History },
  { id: 'mod-api', group: 'Modules', label: 'API Key Portal', hint: 'Manage Scoped Keys', to: '/api-management', icon: KeyRound },
  { id: 'mod-security', group: 'Modules', label: 'Security & Sessions', hint: '2FA, Passkeys & KYC', to: '/settings', icon: Shield },
];

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COMMAND_ITEMS;
    return COMMAND_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q),
    );
  }, [query]);

  if (!open) return null;

  const pick = (to: string) => {
    navigate(to);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 p-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Quick search command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border border-[#2B3139] bg-[#1E2329] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[#2B3139] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[#F0B90B]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filtered[0]) pick(filtered[0].to);
              if (e.key === 'Escape') onClose();
            }}
            placeholder="Jump to pair (BTC, SOL) or module (Margin, DEX, CSV)..."
            className="min-w-0 flex-1 bg-transparent text-sm text-[#EAECEF] placeholder:text-[#5E6673] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-[#848E9C] hover:bg-[#2B3139] hover:text-[#EAECEF]"
            aria-label="Close search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-8 text-center font-mono text-xs text-[#5E6673]">
              No matching pairs or modules.
            </div>
          ) : (
            (['Pairs', 'Modules'] as const).map((group) => {
              const items = filtered.filter((i) => i.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group} className="mb-2 last:mb-0">
                  <div className="px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#5E6673]">
                    {group}
                  </div>
                  {items.map(({ id, label, hint, to, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => pick(to)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[#2B3139]"
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0B0E11] text-[#F0B90B]">
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="text-xs font-semibold text-[#EAECEF]">{label}</span>
                      </span>
                      <span className="font-mono text-[10px] text-[#848E9C]">{hint}</span>
                    </button>
                  ))}
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#2B3139] bg-[#161A1E] px-4 py-2 font-mono text-[10px] text-[#5E6673]">
          <span>Press Enter to open top match</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
