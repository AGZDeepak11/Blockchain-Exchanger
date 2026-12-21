import { Lock } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = location.state?.from?.pathname || '/trading';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login({ email, password });
      navigate(fromPath, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-10rem)] max-w-md flex-col justify-center py-8">
      <div className="cx-panel-elevated p-6 sm:p-8">
        <div className="inline-flex items-center gap-2 rounded-md border border-[#262D3A] bg-[#131722] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#3B82F6]">
          <Lock className="h-3.5 w-3.5" />
          ACCOUNT SIGN IN
        </div>
        <h1 className="mt-3 text-xl font-bold text-[#F1F5F9]">Sign in to CRYPTO EXCHANGE</h1>
        <p className="mt-1 text-xs text-[#94A3B8]">
          Access your wallet balances, order book terminal, and transaction ledger.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#F1F5F9]">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="cx-input w-full rounded-md px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#F1F5F9]">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="cx-input w-full rounded-md px-3.5 py-2.5 text-sm"
            />
          </div>

          {error && (
            <div className="rounded-md border border-[#EA3943]/40 bg-[#EA3943]/10 px-3.5 py-2.5 text-xs text-[#EA3943]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="cx-btn-blue h-10 w-full rounded-md text-sm disabled:opacity-50"
          >
            {submitting ? 'Signing In...' : 'Log In'}
          </button>
        </form>

        <div className="mt-5 text-center text-xs text-[#94A3B8]">
          New to CRYPTO EXCHANGE?{' '}
          <Link to="/register" className="font-semibold text-[#3B82F6] hover:underline">
            Create an account
          </Link>
        </div>
      </div>
    </div>
  );
}
