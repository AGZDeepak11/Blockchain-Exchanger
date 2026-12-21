import { useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Footer } from './components/Footer.jsx';
import { Navbar } from './components/Navbar.jsx';
import { Notification } from './components/Notification.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { SocketProvider } from './context/SocketContext.jsx';
import { Dashboard } from './pages/Dashboard.jsx';
import { Login } from './pages/Login.jsx';
import { Markets } from './pages/Markets.jsx';
import { NotFound } from './pages/NotFound.jsx';
import { Orders } from './pages/Orders.jsx';
import { Portfolio } from './pages/Portfolio.jsx';
import { Profile } from './pages/Profile.jsx';
import { Register } from './pages/Register.jsx';
import { RiskNetwork } from './pages/RiskNetwork.jsx';
import { Settings } from './pages/Settings.jsx';
import { Trading } from './pages/Trading.jsx';
import { TransactionHistory } from './pages/TransactionHistory.jsx';

function AppShell() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0E11] text-[#F1F5F9]">
      <Navbar
        mobileOpen={mobileMenuOpen}
        onToggleMobile={() => setMobileMenuOpen((prev) => !prev)}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <main className="min-w-0 flex-1">
        <div className="cx-container py-5">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/markets" element={<Markets />} />
            <Route path="/trading" element={<Trading />} />
            <Route path="/trading/:symbol" element={<Trading />} />
            <Route path="/risk" element={<RiskNetwork />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route
              path="/portfolio"
              element={
                <ProtectedRoute>
                  <Portfolio />
                </ProtectedRoute>
              }
            />
            <Route
              path="/orders"
              element={
                <ProtectedRoute>
                  <Orders />
                </ProtectedRoute>
              }
            />
            <Route
              path="/transactions"
              element={
                <ProtectedRoute>
                  <TransactionHistory />
                </ProtectedRoute>
              }
            />
            <Route
              path="/profile"
              element={
                <ProtectedRoute>
                  <Profile />
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute>
                  <Settings />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </div>
      </main>

      <Footer />
      <Notification />
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <SocketProvider>
        <BrowserRouter>
          <AppShell />
        </BrowserRouter>
      </SocketProvider>
    </AuthProvider>
  );
}
