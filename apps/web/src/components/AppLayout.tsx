import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RoleType } from '@visionx/shared';
import {
  Activity,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Bell,
  Briefcase,
  CandlestickChart as ChartIcon,
  ChevronDown,
  Droplets,
  Globe,
  History,
  KeyRound,
  LogOut,
  Menu,
  Network,
  Search,
  Shield,
  ShieldAlert,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ExchangerLogo } from './ExchangerLogo';
import { CommandPalette } from './CommandPalette';
import {
  exchangeApi,
  formatPriceWithPrecision,
  getWsBaseUrl,
  resolveQuotePrecision,
} from '../lib/exchange-api';
import { useAuth } from '../lib/auth-context';
import { useExchangeSocket } from '../lib/realtime-socket';
import { shortenWalletAddress, useWeb3Wallet } from '../lib/web3-wallet-context';

export interface ExchangeOutletContext {
  wsConnected: boolean;
}

interface SubMenuItem {
  to: string;
  label: string;
  desc: string;
  icon: typeof Globe;
  badge?: string;
}

interface TopNavMenu {
  key: string;
  label: string;
  to?: string;
  items?: SubMenuItem[];
  match: (pathname: string) => boolean;
}

const ADMIN_CONSOLE_URL =
  (import.meta.env.VITE_ADMIN_CONSOLE_URL as string | undefined)?.trim() ||
  (typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'http://127.0.0.1:5174'
    : '');

const TOP_MENUS: TopNavMenu[] = [
  {
    key: 'markets',
    label: 'Markets',
    to: '/markets',
    match: (p) => p.startsWith('/markets'),
  },
  {
    key: 'trade',
    label: 'Trade',
    match: (p) => p.startsWith('/trade') || p.startsWith('/exchange') || p === '/exchanger' || p === '/convert' || p === '/trading-history',
    items: [
      { to: '/exchange/BTC-USDT', label: 'Dual Exchange', desc: 'Binance/Bybit buy & sell spot view', icon: ArrowLeftRight },
      { to: '/trade/BTC-USDT', label: 'Spot Terminal', desc: 'Pro order book, chart & limit orders', icon: ChartIcon },
      { to: '/exchanger', label: 'Convert', desc: 'Instant pair swap with live quotes', icon: ArrowLeftRight },
      { to: '/trading-history', label: 'Order & Trade History', desc: 'Executed fills and historical orders', icon: History },
    ],
  },
  {
    key: 'futures',
    label: 'Derivatives',
    match: (p) => p.startsWith('/margin'),
    items: [
      { to: '/margin', label: 'USDT-M Perpetuals', desc: 'Isolated / Cross simulator up to 25x', icon: Activity, badge: 'SIM' },
    ],
  },
  {
    key: 'earn',
    label: 'Earn',
    to: '/liquidity',
    match: (p) => p.startsWith('/liquidity'),
  },
  {
    key: 'web3',
    label: 'Web3',
    match: (p) => p.startsWith('/dex'),
    items: [
      { to: '/dex', label: 'DEX Aggregator', desc: 'Live ParaSwap v5 multi-chain quotes', icon: Network, badge: 'LIVE' },
      { to: '/liquidity', label: 'Liquidity Pools', desc: 'DeFiLlama verified on-chain APY', icon: Droplets },
    ],
  },
  {
    key: 'assets',
    label: 'Assets',
    match: (p) => p.startsWith('/portfolio') || p.startsWith('/wallet'),
    items: [
      { to: '/portfolio', label: 'Portfolio Overview', desc: 'Balances, allocation & P&L', icon: Briefcase },
      { to: '/wallet?tab=deposit', label: 'Deposit', desc: 'Simulated fiat/crypto funding', icon: ArrowDownToLine },
      { to: '/wallet?tab=withdraw', label: 'Withdraw', desc: 'Validated withdrawal requests', icon: ArrowUpFromLine },
      { to: '/wallet?tab=history', label: 'Transaction History', desc: 'Auditable ledger activity', icon: History },
    ],
  },
  {
    key: 'api',
    label: 'API',
    to: '/api-management',
    match: (p) => p.startsWith('/api-management'),
  },
];

export function AppLayout() {
  const { user, isAuthenticated, logout } = useAuth();
  const { connected: web3Wallet, openModal: openWalletModal } = useWeb3Wallet();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const navRef = useRef<HTMLDivElement | null>(null);

  const isAdmin = Boolean(
    user?.roles?.some((r) => r === RoleType.ADMIN || r === RoleType.SUPER_ADMIN),
  );
  const tradeMatch = location.pathname.match(/^\/(?:trade|exchange)\/([^/]+)/i);
  const isWideWorkspace = Boolean(tradeMatch) || location.pathname === '/margin';
  const activeTradeSymbol = tradeMatch ? tradeMatch[1].replace('-', '/').toUpperCase() : null;
  const { connected: wsConnected } = useExchangeSocket(activeTradeSymbol, isAuthenticated);

  useEffect(() => {
    setOpenDropdown(null);
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        setOpenDropdown(null);
        setUserMenuOpen(false);
        setMobileMenuOpen(false);
        setCommandOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: exchangeApi.getNotifications,
    enabled: isAuthenticated,
    refetchInterval: wsConnected ? 60000 : 20000,
  });

  const { data: pairs = [] } = useQuery({
    queryKey: ['trading-pairs'],
    queryFn: exchangeApi.getTradingPairs,
    staleTime: 60000,
  });

  const { data: tickers = [] } = useQuery({
    queryKey: ['tickers'],
    queryFn: exchangeApi.getTickers,
    refetchInterval: wsConnected ? 30000 : 12000,
  });

  const handleLogout = async () => {
    await logout();
    queryClient.clear();
    navigate('/login');
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0E11] text-[#EAECEF]">
      {/* Authentic Binance / Bybit Full-Width Horizontal Topbar */}
      <header
        ref={navRef}
        className="sticky top-0 z-40 h-14 border-b border-[#2B3139] bg-[#181A20]/95 backdrop-blur"
      >
        <div className="flex h-full items-center justify-between gap-3 px-3 sm:px-5">
          {/* Left: Logo + Horizontal Mega Nav */}
          <div className="flex min-w-0 items-center gap-5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="flex h-9 w-9 items-center justify-center rounded-md border border-[#2B3139] bg-[#0B0E11] text-[#EAECEF] hover:border-[#F0B90B] lg:hidden"
                aria-label="Toggle navigation"
                aria-expanded={mobileMenuOpen}
              >
                {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>

              <Link to="/" className="flex shrink-0 items-center gap-2">
                <ExchangerLogo size="md" />
              </Link>
            </div>

            <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary navigation">
              {TOP_MENUS.map((menu) => {
                const active = menu.match(location.pathname);
                if (menu.to && !menu.items) {
                  return (
                    <NavLink
                      key={menu.key}
                      to={menu.to}
                      className={`rounded-md px-3 py-2 text-[13px] font-medium transition-colors ${
                        active
                          ? 'text-[#F0B90B]'
                          : 'text-[#EAECEF] hover:text-[#F0B90B]'
                      }`}
                    >
                      {menu.label}
                    </NavLink>
                  );
                }

                const isOpen = openDropdown === menu.key;
                return (
                  <div
                    key={menu.key}
                    className="relative"
                    onMouseEnter={() => setOpenDropdown(menu.key)}
                    onMouseLeave={() => setOpenDropdown((cur) => (cur === menu.key ? null : cur))}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenDropdown((cur) => (cur === menu.key ? null : menu.key))}
                      className={`inline-flex items-center gap-1 rounded-md px-3 py-2 text-[13px] font-medium transition-colors ${
                        active || isOpen
                          ? 'text-[#F0B90B]'
                          : 'text-[#EAECEF] hover:text-[#F0B90B]'
                      }`}
                    >
                      <span>{menu.label}</span>
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {isOpen && menu.items && (
                      <div className="absolute left-0 top-full z-50 w-72 pt-1.5">
                        <div className="rounded-xl border border-[#2B3139] bg-[#1E2329] p-2 shadow-2xl">
                          {menu.items.map(({ to, label, desc, icon: Icon, badge }) => (
                            <Link
                              key={to}
                              to={to}
                              onClick={() => setOpenDropdown(null)}
                              className="flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-[#2B3139]/70"
                            >
                              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#0B0E11] text-[#F0B90B]">
                                <Icon className="h-3.5 w-3.5" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 text-[13px] font-semibold text-[#EAECEF]">
                                  <span>{label}</span>
                                  {badge && (
                                    <span className="rounded bg-[#F0B90B]/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#F0B90B]">
                                      {badge}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 text-[11px] text-[#848E9C]">{desc}</div>
                              </div>
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          </div>

          {/* Right: Quick Search, Deposit CTA, Wallet, Notifications, Profile */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="hidden h-8 items-center gap-2 rounded-md border border-[#2B3139] bg-[#0B0E11] px-2.5 font-mono text-[11px] text-[#848E9C] transition-colors hover:border-[#F0B90B] hover:text-[#EAECEF] md:inline-flex"
              aria-label="Open quick search"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Search</span>
              <kbd className="rounded border border-[#2B3139] bg-[#161A1E] px-1 py-0.5 text-[9px] text-[#5E6673]">
                Ctrl K
              </kbd>
            </button>

            <Link
              to="/wallet?tab=deposit"
              className="hidden h-8 items-center gap-1.5 rounded-md bg-[#F0B90B] px-3.5 text-xs font-bold text-[#0B0E11] transition-colors hover:bg-[#FCD535] sm:inline-flex"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              Deposit
            </Link>

            <button
              type="button"
              onClick={openWalletModal}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 font-mono text-[11px] font-semibold transition-colors ${
                web3Wallet
                  ? 'border-[#0ECB81]/50 bg-[#0ECB81]/10 text-[#0ECB81] hover:border-[#0ECB81]'
                  : 'border-[#2B3139] bg-[#0B0E11] text-[#EAECEF] hover:border-[#F0B90B]'
              }`}
              title={web3Wallet ? `Connected: ${web3Wallet.walletName}` : 'Connect Web3 Wallet'}
            >
              <Wallet className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">
                {web3Wallet ? shortenWalletAddress(web3Wallet.address) : 'Wallet'}
              </span>
            </button>

            {isAuthenticated ? (
              <>
                <Link
                  to="/notifications"
                  className="relative flex h-8 w-8 items-center justify-center rounded-md border border-[#2B3139] bg-[#0B0E11] text-[#EAECEF] transition-colors hover:border-[#F0B90B]"
                  aria-label="Notifications"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {(notifData?.unreadCount ?? 0) > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F6465D] px-1 font-mono text-[10px] font-bold text-white">
                      {notifData!.unreadCount}
                    </span>
                  )}
                </Link>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setUserMenuOpen((v) => !v)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#2B3139] bg-[#0B0E11] px-2.5 text-xs font-medium text-[#EAECEF] transition-colors hover:border-[#F0B90B]"
                  >
                    <User className="h-3.5 w-3.5 text-[#F0B90B]" />
                    <span className="hidden max-w-[100px] truncate sm:inline">{user?.username}</span>
                    <ChevronDown className="h-3 w-3 text-[#848E9C]" />
                  </button>

                  {userMenuOpen && (
                    <div className="absolute right-0 top-full z-50 mt-1.5 w-52 rounded-xl border border-[#2B3139] bg-[#1E2329] p-1.5 shadow-2xl">
                      <div className="border-b border-[#2B3139] px-3 py-2">
                        <div className="truncate text-xs font-bold text-[#EAECEF]">{user?.username}</div>
                        <div className="truncate font-mono text-[10px] text-[#848E9C]">{user?.email}</div>
                      </div>
                      <Link
                        to="/portfolio"
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-[#EAECEF] hover:bg-[#2B3139]"
                      >
                        <Briefcase className="h-3.5 w-3.5 text-[#848E9C]" />
                        Assets &amp; Portfolio
                      </Link>
                      <Link
                        to="/settings"
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-[#EAECEF] hover:bg-[#2B3139]"
                      >
                        <Shield className="h-3.5 w-3.5 text-[#848E9C]" />
                        Security &amp; 2FA
                      </Link>
                      <Link
                        to="/api-management"
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-[#EAECEF] hover:bg-[#2B3139]"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-[#848E9C]" />
                        API Management
                      </Link>
                      {isAdmin && ADMIN_CONSOLE_URL && (
                        <a
                          href={ADMIN_CONSOLE_URL}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-[#F0B90B] hover:bg-[#2B3139]"
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Admin Console
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleLogout()}
                        className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-[#2B3139] px-3 py-2 text-left text-xs text-[#F6465D] hover:bg-[#2B3139]"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Log Out
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="inline-flex h-8 items-center rounded-md px-3 text-xs font-semibold text-[#EAECEF] hover:text-[#F0B90B]"
                >
                  Log In
                </Link>
                <Link
                  to="/register"
                  className="inline-flex h-8 items-center rounded-md bg-[#F0B90B] px-3.5 text-xs font-bold text-[#0B0E11] hover:bg-[#FCD535]"
                >
                  Sign Up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-x-0 bottom-0 top-14 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="absolute bottom-0 left-0 top-0 w-72 max-w-[85vw] overflow-y-auto border-r border-[#2B3139] bg-[#181A20] p-4">
            <div className="space-y-4">
              {TOP_MENUS.map((menu) => (
                <div key={menu.key} className="space-y-1">
                  {menu.to && !menu.items ? (
                    <Link
                      to={menu.to}
                      onClick={() => setMobileMenuOpen(false)}
                      className="block rounded-lg px-3 py-2.5 text-sm font-semibold text-[#EAECEF] hover:bg-[#2B3139] hover:text-[#F0B90B]"
                    >
                      {menu.label}
                    </Link>
                  ) : (
                    <>
                      <div className="px-3 pt-1 font-mono text-[10px] font-bold uppercase tracking-wider text-[#848E9C]">
                        {menu.label}
                      </div>
                      {menu.items?.map(({ to, label, icon: Icon }) => (
                        <Link
                          key={to}
                          to={to}
                          onClick={() => setMobileMenuOpen(false)}
                          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#EAECEF] hover:bg-[#2B3139] hover:text-[#F0B90B]"
                        >
                          <Icon className="h-4 w-4 text-[#F0B90B]" />
                          {label}
                        </Link>
                      ))}
                    </>
                  )}
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}

      {/* Edge-to-Edge Main Workspace (Zero wasted left sidebar!) */}
      <main className="min-w-0 flex-1 bg-[#0B0E11] pb-14">
        <div className={`ex-container ${isWideWorkspace ? 'ex-container-wide' : ''}`}>
          <Outlet context={{ wsConnected } satisfies ExchangeOutletContext} />
        </div>
      </main>

      {/* Binance-Style Sticky Bottom Live Ticker Status Bar */}
      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
      <footer className="fixed bottom-0 left-0 right-0 z-30 flex h-8 items-center justify-between gap-4 border-t border-[#2B3139] bg-[#161A1E] px-3 font-mono text-[10px]">
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              wsConnected ? 'bg-[#0ECB81]' : !getWsBaseUrl() ? 'bg-[#0ECB81]' : 'bg-[#F0B90B]'
            }`}
          />
          <span className={wsConnected ? 'text-[#0ECB81]' : 'text-[#848E9C]'}>
            {wsConnected
              ? 'Stable Connection'
              : !getWsBaseUrl()
                ? 'Public Live Feed'
                : 'Reconnecting...'}
          </span>
          <span className="hidden text-[#5E6673] sm:inline">|</span>
          <span className="hidden text-[#848E9C] sm:inline">Paper Trading Simulation</span>
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-4 overflow-hidden whitespace-nowrap sm:justify-start sm:gap-5">
          {tickers.slice(0, 5).map((t, idx) => {
            const pair = pairs.find((p) => p.symbol === t.symbol);
            const precision = resolveQuotePrecision(pair);
            const pct = Number(t.priceChangePercent24h);
            const up = pct >= 0;
            return (
              <Link
                key={t.symbol}
                to={`/exchange/${t.symbol.replace('/', '-')}`}
                className={`shrink-0 items-center gap-1.5 hover:opacity-80 ${
                  idx === 0
                    ? 'inline-flex'
                    : idx === 1
                      ? 'hidden sm:inline-flex'
                      : 'hidden md:inline-flex'
                }`}
              >
                <span className="font-semibold text-[#EAECEF]">{t.symbol}</span>
                <span className={up ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                  {up ? '+' : ''}
                  {pct.toFixed(2)}%
                </span>
                <span className="hidden tabular-nums text-[#848E9C] sm:inline">
                  {Number(t.lastPrice) > 0 ? `$${formatPriceWithPrecision(t.lastPrice, precision)}` : '—'}
                </span>
              </Link>
            );
          })}
        </div>
      </footer>
    </div>
  );
}
