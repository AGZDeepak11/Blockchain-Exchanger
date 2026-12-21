import { LogOut, Menu, Settings, User, Wifi, WifiOff, X } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';

const PRIMARY_LINKS = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/markets', label: 'Markets' },
  { to: '/trading', label: 'Trade' },
  { to: '/portfolio', label: 'Portfolio', auth: true },
  { to: '/orders', label: 'Orders', auth: true },
  { to: '/transactions', label: 'Transactions', auth: true },
  { to: '/risk', label: 'Risk & Network' },
];

export function Navbar({ mobileOpen, onToggleMobile, onCloseMobile }) {
  const { user, isAuthenticated, logout } = useAuth();
  const { connected } = useSocket();

  const visibleLinks = PRIMARY_LINKS.filter((item) => !item.auth || isAuthenticated);

  return (
    <header className="sticky top-0 z-30 border-b border-[#262D3A] bg-[#131722]">
      <div className="cx-container flex h-14 items-center justify-between gap-3">
        {/* Left: Brand & Mobile Toggle */}
        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleMobile}
            aria-label="Toggle navigation menu"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#262D3A] bg-[#181D27] text-[#94A3B8] hover:text-[#F1F5F9] lg:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>

          <Link to="/" onClick={onCloseMobile} className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#3B82F6] font-mono text-[11px] font-bold text-white">
              CX
            </div>
            <span className="whitespace-nowrap text-sm font-bold tracking-tight text-[#F1F5F9]">
              CRYPTO EXCHANGE
            </span>
          </Link>
        </div>

        {/* Center: Primary Navigation Links */}
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main navigation">
          {visibleLinks.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  isActive
                    ? 'bg-[#181D27] text-[#F1F5F9] border border-[#262D3A]'
                    : 'text-[#94A3B8] border border-transparent hover:text-[#F1F5F9]'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        {/* Right: Connection Status & Account Controls */}
        <div className="flex shrink-0 items-center gap-2">
          <div
            className={`hidden items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[10px] sm:inline-flex ${
              connected
                ? 'border-[#16C784]/35 bg-[#16C784]/10 text-[#16C784]'
                : 'border-[#EA3943]/35 bg-[#EA3943]/10 text-[#EA3943]'
            }`}
          >
            {connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            <span>{connected ? 'Live' : 'Offline'}</span>
          </div>

          {isAuthenticated ? (
            <>
              <Link
                to="/profile"
                onClick={onCloseMobile}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#262D3A] bg-[#181D27] px-2.5 py-1.5 text-xs font-medium text-[#F1F5F9] hover:border-[#3B82F6]"
              >
                <User className="h-3.5 w-3.5 text-[#3B82F6]" />
                <span className="hidden max-w-[110px] truncate xl:inline">{user?.name}</span>
              </Link>
              <Link
                to="/settings"
                onClick={onCloseMobile}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#262D3A] bg-[#181D27] text-[#94A3B8] hover:border-[#3B82F6] hover:text-[#F1F5F9]"
                title="Settings"
              >
                <Settings className="h-3.5 w-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex items-center gap-1 rounded-md border border-[#262D3A] bg-[#181D27] px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] hover:border-[#EA3943]/50 hover:text-[#EA3943]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Logout</span>
              </button>
            </>
          ) : (
            <div className="flex items-center gap-1.5">
              <Link
                to="/login"
                onClick={onCloseMobile}
                className="rounded-md border border-[#262D3A] bg-[#181D27] px-3 py-1.5 text-xs font-semibold text-[#F1F5F9] hover:border-[#3B82F6]"
              >
                Log In
              </Link>
              <Link
                to="/register"
                onClick={onCloseMobile}
                className="cx-btn-blue rounded-md px-3 py-1.5 text-xs"
              >
                Register
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Drawer Navigation */}
      {mobileOpen && (
        <div className="max-h-[calc(100vh-3.5rem)] overflow-y-auto border-t border-[#262D3A] bg-[#131722] px-4 py-3 lg:hidden">
          <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
            {visibleLinks.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onCloseMobile}
                className={({ isActive }) =>
                  `rounded-md px-3 py-2 text-sm font-medium ${
                    isActive
                      ? 'bg-[#181D27] text-[#F1F5F9] border border-[#262D3A]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            {isAuthenticated && (
              <>
                <NavLink
                  to="/profile"
                  onClick={onCloseMobile}
                  className="rounded-md px-3 py-2 text-sm font-medium text-[#94A3B8] hover:text-[#F1F5F9]"
                >
                  Profile
                </NavLink>
                <NavLink
                  to="/settings"
                  onClick={onCloseMobile}
                  className="rounded-md px-3 py-2 text-sm font-medium text-[#94A3B8] hover:text-[#F1F5F9]"
                >
                  Settings
                </NavLink>
              </>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}
