import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { SkeletonBlock } from './components/GlassPrimitives';
import { ToastProvider } from './components/ToastProvider';
import { AuthProvider, useAuth } from './lib/auth-context';
import { ThemeProvider } from './lib/theme-context';
import { Web3WalletProvider } from './lib/web3-wallet-context';
import { ConnectWalletModal } from './components/ConnectWalletModal';
import { ErrorBoundary } from './components/ErrorBoundary';

const HomePage = lazy(() =>
  import('./pages/HomePage').then((m) => ({ default: m.HomePage })),
);

const LoginPage = lazy(() =>
  import('./pages/AccountAuthPages').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('./pages/AccountAuthPages').then((m) => ({ default: m.RegisterPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('./pages/AccountAuthPages').then((m) => ({ default: m.ForgotPasswordPage })),
);
const MarketsPage = lazy(() =>
  import('./pages/MarketsPage').then((m) => ({ default: m.MarketsPage })),
);
const ExchangerPage = lazy(() =>
  import('./pages/ExchangerPage').then((m) => ({ default: m.ExchangerPage })),
);
const SpotTerminalPage = lazy(() =>
  import('./pages/SpotTerminalPage').then((m) => ({ default: m.SpotTerminalPage })),
);
const ExchangePage = lazy(() =>
  import('./pages/ExchangePage').then((m) => ({ default: m.ExchangePage })),
);
const TradingHistoryPage = lazy(() =>
  import('./pages/TradingHistoryPage').then((m) => ({ default: m.TradingHistoryPage })),
);
const WalletPage = lazy(() =>
  import('./pages/WalletPage').then((m) => ({ default: m.WalletPage })),
);
const PortfolioPage = lazy(() =>
  import('./pages/PortfolioPage').then((m) => ({ default: m.PortfolioPage })),
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const SecurityKycPage = lazy(() =>
  import('./pages/SecurityKycPage').then((m) => ({ default: m.SecurityKycPage })),
);
const MarginTerminalPage = lazy(() =>
  import('./pages/MarginTerminalPage').then((m) => ({ default: m.MarginTerminalPage })),
);
const DexAggregatorPage = lazy(() =>
  import('./pages/DexAggregatorPage').then((m) => ({ default: m.DexAggregatorPage })),
);
const LiquidityPoolsPage = lazy(() =>
  import('./pages/LiquidityPoolsPage').then((m) => ({ default: m.LiquidityPoolsPage })),
);
const ApiManagementPage = lazy(() =>
  import('./pages/ApiManagementPage').then((m) => ({ default: m.ApiManagementPage })),
);

function RouteLoadingFallback() {
  return (
    <div className="ex-container space-y-4">
      <SkeletonBlock className="h-8 w-56" />
      <SkeletonBlock className="h-44 w-full" />
    </div>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <RouteLoadingFallback />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <>{children}</>;
}

export function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
      <AuthProvider>
        <Web3WalletProvider>
          <ToastProvider>
            <BrowserRouter basename={import.meta.env.BASE_URL}>
              <ConnectWalletModal />
              <Suspense fallback={<RouteLoadingFallback />}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route
                  element={
                    <RequireAuth>
                      <AppLayout />
                    </RequireAuth>
                  }
                >
                  <Route path="/" element={<HomePage />} />
                  <Route path="/markets" element={<MarketsPage />} />
                    <Route path="/convert" element={<ExchangerPage />} />
                    <Route path="/exchanger" element={<ExchangerPage />} />
                    <Route path="/exchange" element={<Navigate to="/exchange/BTC-USDT" replace />} />
                    <Route path="/exchange/:pair" element={<ExchangePage />} />
                    <Route path="/trading-history" element={<TradingHistoryPage />} />
                    <Route path="/trade" element={<Navigate to="/trade/BTC-USDT" replace />} />
                    <Route path="/trade/:pair" element={<SpotTerminalPage />} />
                    <Route path="/wallet" element={<WalletPage />} />
                    <Route path="/portfolio" element={<PortfolioPage />} />
                    <Route path="/notifications" element={<NotificationsPage />} />
                    <Route path="/settings" element={<SecurityKycPage />} />
                    <Route path="/security" element={<Navigate to="/settings" replace />} />
                    <Route path="/margin" element={<MarginTerminalPage />} />
                    <Route path="/dex" element={<DexAggregatorPage />} />
                    <Route path="/liquidity" element={<LiquidityPoolsPage />} />
                    <Route path="/api-management" element={<ApiManagementPage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Route>
              </Routes>
            </Suspense>
          </BrowserRouter>
        </ToastProvider>
        </Web3WalletProvider>
      </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
