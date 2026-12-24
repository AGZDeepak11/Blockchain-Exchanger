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
  Droplets,
  Globe,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  Shield,
  ShieldAlert,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ExchangerLogo } from './ExchangerLogo';
import { exchangeApi, getWsBaseUrl } from '../lib/exchange-api';
import { useAuth } from '../lib/auth-context';
import { useExchangeSocket } from '../lib/realtime-socket';
import { shortenWalletAddress, useWeb3Wallet } from '../lib/web3-wallet-context';

export interface ExchangeOutletContext {
  wsConnected: boolean;
}

interface NavItem {
  to: string;
  label: string;
  icon: typeof Globe;
  match?: (pathname: string, search: string) => boolean;
  badge?: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const ADMIN_CONSOLE_URL =
  (import.meta.env.VITE_ADMIN_CONSOLE_URL as string | undefined)?.trim() ||
  (typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'http://127.0.0.1:5174'
    : '');

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'TRADE',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard, match: (p) => p === '/' },
      { to: '/exchange/BTC-USDT', label: 'Exchange', icon: ArrowLeftRight, match: (p) => p.startsWith('/exchange') },
      { to: '/trade/BTC-USDT', label: 'Spot', icon: ChartIcon, match: (p) => p.startsWith('/trade') },
      { to: '/margin', label: 'Margin', icon: Activity, badge: 'SIM', match: (p) => p === '/margin' },
      { to: '/markets', label: 'Markets', icon: Globe, match: (p) => p.startsWith('/markets') },
    ],
  },
  {
    title: 'WEB3',
    items: [
      { to: '/wallet', label: 'Wallet', icon: Wallet, match: (p, s) => p === '/wallet' && !s.includes('tab=') },
      { to: '/exchanger', label: 'Swap', icon: ArrowLeftRight, match: (p) => p === '/exchanger' || p === '/convert' },
      { to: '/dex', label: 'DEX Aggregator', icon: Network, match: (p) => p === '/dex' },
      { to: '/liquidity', label: 'Earn & Pools', icon: Droplets, match: (p) => p === '/liquidity' },
    ],
  },
  {
    title: 'ASSETS',
    items: [
      { to: '/portfolio', label: 'Portfolio', icon: Briefcase, match: (p) => p.startsWith('/portfolio') },
      { to: '/wallet?tab=deposit', label: 'Deposit', icon: ArrowDownToLine, match: (p, s) => p === '/wallet' && s.includes('tab=deposit') },
      { to: '/wallet?tab=withdraw', label: 'Withdraw', icon: ArrowUpFromLine, match: (p, s) => p === '/wallet' && s.includes('tab=withdraw') },
      { to: '/wallet?tab=history', label: 'Transaction History', icon: History, match: (p, s) => p === '/wallet' && s.includes('tab=history') },
      { to: '/trading-history', label: 'Trading History', icon: History, match: (p) => p === '/trading-history' },
    ],
  },
  {
    title: 'ACCOUNT',
    items: [
      { to: '/api-management', label: 'API Management', icon: KeyRound, match: (p) => p === '/api-management' },
      { to: '/settings', label: 'Security', icon: Shield, match: (p) => p === '/settings' },
      { to: '/settings#profile', label: 'Profile', icon: User, match: () => false },
    ],
  },
];

function SidebarContent({
  isAdmin,
  onNavigate,
}: {
  isAdmin: boolean;
  onNavigate?: () => void;
}) {
  const location = useLocation();

  return (
    <div className="flex h-full flex-col justify-between overflow-y-auto px-3 py-4">
      <div className="space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <div className="mb-1.5 px-2.5 font-mono text-[10px] font-semibold tracking-wider text-[#6B7280]">
              {group.title}
            </div>
            <div className="space-y-0.5">
              {group.items.map(({ to, label, icon: Icon, match, badge }) => {
                const active = match ? match(location.pathname, location.search) : location.pathname === to;
                return (
                  <NavLink
                    key={to}
                    to={to}
                    onClick={onNavigate}
                    className={`flex min-h-[44px] items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium transition-colors lg:min-h-0 ${
                      active
                        ? 'bg-[#1F2937] text-[#F9FAFB]'
                        : 'text-[#9CA3AF] hover:bg-[#1F2937]/60 hover:text-[#F9FAFB]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </span>
                    {badge && (
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                          active
                            ? 'border-[#6B7280]/50 bg-[#101522] text-[#F9FAFB]'
                            : 'border-[#1F2937] bg-[#050814] text-[#6B7280]'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}

        {isAdmin && ADMIN_CONSOLE_URL && (
          <div>
            <div className="mb-1.5 px-2.5 font-mono text-[10px] font-semibold tracking-wider text-[#F9FAFB]">
              ADMIN
            </div>
            <a
              href={ADMIN_CONSOLE_URL}
              target="_blank"
              rel="noreferrer"
              onClick={onNavigate}
              className="flex items-center gap-2.5 rounded-md border border-[#6B7280]/40 bg-[#1F2937] px-2.5 py-2 text-xs font-semibold text-[#F9FAFB] transition-colors hover:border-[#F9FAFB]"
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span>Admin Dashboard</span>
            </a>
          </div>
        )}
      </div>

      <div className="mt-6 rounded-md border border-[#1F2937] bg-[#050814] p-3 text-[10px] leading-relaxed text-[#6B7280]">
        <div className="font-mono font-semibold text-[#F9FAFB]">PAPER / TESTNET MODE</div>
        <div className="mt-1">
          Simulated trading and read-only market feeds only. No real funds or custody.
        </div>
      </div>
    </div>
  );
}

export function AppLayout() {
  const { user, isAuthenticated, logout } = useAuth();
  const { connected: web3Wallet, openModal: openWalletModal } = useWeb3Wallet();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAdmin = Boolean(
    user?.roles?.some((r) => r === RoleType.ADMIN || r === RoleType.SUPER_ADMIN),
  );
  const tradeMatch = location.pathname.match(/^\/(?:trade|exchange)\/([^/]+)/i);
  const isWideWorkspace = Boolean(tradeMatch) || location.pathname === '/margin';
  const activeTradeSymbol = tradeMatch ? tradeMatch[1].replace('-', '/').toUpperCase() : null;
  const { connected: wsConnected } = useExchangeSocket(activeTradeSymbol, isAuthenticated);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: exchangeApi.getNotifications,
    enabled: isAuthenticated,
    refetchInterval: 20000,
  });

  const handleLogout = async () => {
    await logout();
    queryClient.clear();
    navigate('/login');
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#050814] text-[#F9FAFB]">
      {/* Top Header */}
      <header className="glass-header sticky top-0 z-30 h-14">
        <div className="flex h-full items-center justify-between gap-3 px-4 sm:px-5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="flex h-10 w-10 items-center justify-center rounded-md border border-[#1F2937] bg-[#050814] text-[#F9FAFB] transition-colors hover:border-[#6B7280] lg:hidden"
              aria-label="Toggle navigation"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>

            <Link to="/" className="flex items-center gap-2">
              <ExchangerLogo size="md" />
              <span className="hidden rounded border border-[#1F2937] bg-[#050814] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#6B7280] sm:inline-block">
                DEV
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <div
              className={`hidden items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[10px] sm:inline-flex ${
                wsConnected
                  ? 'border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]'
                  : !getWsBaseUrl()
                    ? 'border-[#6B7280]/40 bg-[#050814] text-[#9CA3AF]'
                    : 'border-[#1F2937] bg-[#050814] text-[#6B7280]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  wsConnected ? 'bg-[#10B981]' : !getWsBaseUrl() ? 'bg-[#10B981]/70' : 'bg-[#6B7280]'
                }`}
              />
              <span>
                {wsConnected
                  ? 'Stream Connected'
                  : !getWsBaseUrl()
                    ? 'Public Feed'
                    : 'Disconnected'}
              </span>
            </div>

            <button
              type="button"
              onClick={openWalletModal}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 font-mono text-[11px] font-semibold transition-colors ${
                web3Wallet
                  ? 'border-[#10B981]/45 bg-[#10B981]/10 text-[#10B981] hover:border-[#10B981]'
                  : 'border-[#6B7280]/40 bg-[#050814] text-[#F9FAFB] hover:border-[#F9FAFB]'
              }`}
              title={web3Wallet ? `Connected: ${web3Wallet.walletName} (${web3Wallet.chainName})` : 'Connect EVM, Solana, or Bitcoin wallet'}
            >
              <Wallet className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">
                {web3Wallet ? shortenWalletAddress(web3Wallet.address) : 'Connect Wallet'}
              </span>
            </button>

            {isAuthenticated ? (
              <>
                <Link
                  to="/notifications"
                  className="relative flex h-8 w-8 items-center justify-center rounded-md border border-[#1F2937] bg-[#050814] text-[#F9FAFB] transition-colors hover:border-[#6B7280]"
                  title="Notifications"
                  aria-label="Notifications"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {(notifData?.unreadCount ?? 0) > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F9FAFB] px-1 font-mono text-[10px] font-bold text-[#050814]">
                      {notifData!.unreadCount}
                    </span>
                  )}
                </Link>

                <Link
                  to="/settings"
                  className="hidden h-8 items-center gap-2 rounded-md border border-[#1F2937] bg-[#050814] px-2.5 font-mono text-xs text-[#F9FAFB] transition-colors hover:border-[#6B7280] sm:flex"
                >
                  <User className="h-3.5 w-3.5 text-[#9CA3AF]" />
                  <span className="max-w-[120px] truncate">{user?.username}</span>
                </Link>

                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#1F2937] bg-[#050814] px-2.5 text-xs font-medium text-[#9CA3AF] transition-colors hover:border-[#6B7280] hover:text-[#F9FAFB]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="inline-flex h-8 items-center rounded-md border border-[#6B7280]/40 bg-[#101522] px-3 text-xs font-semibold text-[#F9FAFB] transition-colors hover:border-[#F9FAFB]"
                >
                  Log In
                </Link>
                <Link
                  to="/register"
                  className="vx-btn-gold inline-flex h-8 items-center rounded-md px-3.5 text-xs"
                >
                  Register
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Desktop 224px Sidebar */}
        <aside className="hidden w-56 shrink-0 border-r border-[#1F2937] bg-[#101522] lg:block">
          <div className="sticky top-14 h-[calc(100vh-3.5rem)]">
            <SidebarContent isAdmin={isAdmin} />
          </div>
        </aside>

        {/* Mobile Drawer Sidebar */}
        {mobileMenuOpen && (
          <div className="fixed inset-x-0 bottom-0 top-14 z-40 lg:hidden">
            <div
              className="absolute inset-0 bg-[#050814]/75"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="absolute bottom-0 left-0 top-0 w-64 max-w-[85vw] border-r border-[#1F2937] bg-[#101522]">
              <SidebarContent isAdmin={isAdmin} onNavigate={() => setMobileMenuOpen(false)} />
            </aside>
          </div>
        )}

        {/* Centered Workspace */}
        <main className="min-w-0 flex-1 bg-[#050814]">
          <div className={`ex-container ${isWideWorkspace ? 'ex-container-wide' : ''}`}>
            <Outlet context={{ wsConnected } satisfies ExchangeOutletContext} />
          </div>
        </main>
      </div>
    </div>
  );
}
