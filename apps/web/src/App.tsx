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
import { HomePage } from './pages/HomePage';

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
const ModulePlaceholderPage = lazy(() =>
  import('./pages/ModulePlaceholderPage').then((m) => ({ default: m.ModulePlaceholderPage })),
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
                    <Route
                      path="/margin"
                      element={
                        <ModulePlaceholderPage
                          title="Simulated Margin Trading"
                          phase="Phase 9"
                          description="Independent simulated cross/isolated margin subsystem with collateral validation, mark price monitoring, liquidation estimation, and risk alerts."
                          capabilities={[
                            'Cross and isolated margin accounts with configurable leverage limits',
                            'Long/short simulated positions with entry price, mark price, and margin ratio',
                            'Unrealized/realized P&L and estimated liquidation price calculation services',
                            'Maintenance margin and risk-event alert pipeline',
                          ]}
                          safetyNote="Real borrowing, lending, and leveraged execution are strictly disabled. Phase 9 implements isolated paper-trading margin simulation only."
                        />
                      }
                    />
                    <Route
                      path="/dex"
                      element={
                        <ModulePlaceholderPage
                          title="DEX Aggregator"
                          phase="Phase 7"
                          description="Provider-independent swap aggregation comparing normalized quotes across officially supported decentralized exchange APIs."
                          capabilities={[
                            'Adapter architecture for 0x, 1inch, Uniswap, and PancakeSwap quotes',
                            'Net expected output comparison after gas estimates and slippage checks',
                            'Price impact warnings, quote expiration, and chain/token validation',
                            'Pre-sign transaction simulation and confirmation hash tracking',
                          ]}
                          safetyNote="Quotes are never presented as executable before passing chain, token address, slippage, and simulation validation."
                          primaryCtaTo="/exchanger"
                          primaryCtaLabel="Open Internal Swap"
                        />
                      }
                    />
                    <Route
                      path="/liquidity"
                      element={
                        <ModulePlaceholderPage
                          title="Liquidity Pools Analytics"
                          phase="Phase 8"
                          description="Multi-chain pool discovery displaying verified liquidity reserves, trading volume, fee tiers, and clearly labeled APR estimates."
                          capabilities={[
                            'Pool discovery by token pair, network, TVL, volume, and fee tier',
                            'Clear separation between verified on-chain metrics and estimated APR',
                            'Read-only LP token balances and position tracking interfaces',
                            'Future add/remove liquidity flows gated behind wallet simulation',
                          ]}
                          safetyNote="EXCHANGER never fabricates TVL, pool volume, or yield APR figures."
                          primaryCtaTo="/markets"
                          primaryCtaLabel="Explore Markets"
                        />
                      }
                    />
                    <Route
                      path="/api-management"
                      element={
                        <ModulePlaceholderPage
                          title="API Key Management"
                          phase="Phase 2"
                          description="Create, scope, rotate, and revoke encrypted exchange API credentials with strict permission boundaries and audit logs."
                          capabilities={[
                            'Read-only vs trade-scoped API credential generation with IP allowlists',
                            'Encryption at rest using KMS-compatible secrets management',
                            'Immediate key revocation and request-level audit logging',
                            'Per-key rate limits and signature replay protection',
                          ]}
                          safetyNote="API credentials are never logged or returned in plaintext after initial creation."
                          primaryCtaTo="/settings"
                          primaryCtaLabel="Open Security Settings"
                        />
                      }
                    />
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
