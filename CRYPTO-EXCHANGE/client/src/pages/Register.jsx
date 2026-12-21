import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await register({ name, email, password });
      navigate('/trading', { replace: true });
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
          <UserPlus className="h-3.5 w-3.5" />
          NEW ACCOUNT
        </div>
        <h1 className="mt-3 text-xl font-bold text-[#F1F5F9]">Create Your Exchange Account</h1>
        <p className="mt-1 text-xs text-[#94A3B8]">
          All wallet balances initialize at 0.00 across USDT, BTC, ETH, SOL, BNB, XRP, ADA, and DOGE.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#F1F5F9]">Full Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Alex Mercer"
              className="cx-input w-full rounded-md px-3.5 py-2.5 text-sm"
            />
          </div>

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
            <label className="mb-1.5 block text-xs font-semibold text-[#F1F5F9]">
              Password (minimum 8 characters)
            </label>
            <input
              type="password"
              required
              minLength={8}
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
            {submitting ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <div className="mt-5 text-center text-xs text-[#94A3B8]">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-[#3B82F6] hover:underline">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
