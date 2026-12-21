import { KeyRound, LogOut, Shield } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { authService } from '../services/authService.js';

export function Settings() {
  const { user, logout, refreshProfile } = useAuth();
  const { pushToast } = useSocket();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);
  const [pwFeedback, setPwFeedback] = useState(null);

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setSavingPw(true);
    setPwFeedback(null);
    try {
      await authService.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setPwFeedback({ ok: true, text: 'Password updated and secondary sessions revoked.' });
      await refreshProfile();
    } catch (err) {
      setPwFeedback({ ok: false, text: err.message });
    } finally {
      setSavingPw(false);
    }
  };

  const toggleConfirmations = async () => {
    try {
      await authService.updateSecuritySettings({
        tradeConfirmationsEnabled: !user?.tradeConfirmationsEnabled,
      });
      await refreshProfile();
      pushToast({
        title: 'Security Preference Saved',
        message: `Order confirmation prompts ${
          !user?.tradeConfirmationsEnabled ? 'enabled' : 'disabled'
        }.`,
      });
    } catch (err) {
      pushToast({ title: 'Update Failed', message: err.message });
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-xl font-bold text-[#F1F5F9]">Settings</h1>
        <p className="mt-1 text-xs text-[#94A3B8]">
          Manage your password, order confirmation prompt, and session sign-out.
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div className="cx-panel p-5">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-[#F1F5F9]">
            <KeyRound className="h-4 w-4 text-[#3B82F6]" />
            Password Management
          </div>

          <form onSubmit={handlePasswordChange} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="cx-input w-full rounded-md px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">
                New Password (min 8 chars)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="cx-input w-full rounded-md px-3 py-2 text-xs"
              />
            </div>

            {pwFeedback && (
              <div
                className={`rounded-md border px-3 py-2 text-xs ${
                  pwFeedback.ok
                    ? 'border-[#16C784]/40 bg-[#16C784]/10 text-[#16C784]'
                    : 'border-[#EA3943]/40 bg-[#EA3943]/10 text-[#EA3943]'
                }`}
              >
                {pwFeedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={savingPw}
              className="cx-btn-blue h-9 w-full rounded-md text-xs disabled:opacity-50"
            >
              {savingPw ? 'Updating Password...' : 'Update Password'}
            </button>
          </form>
        </div>

        <div className="cx-panel flex flex-col justify-between p-5">
          <div>
            <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-[#F1F5F9]">
              <Shield className="h-4 w-4 text-[#3B82F6]" />
              Security Preferences
            </div>

            <div className="cx-inset flex items-center justify-between gap-4 rounded-md p-3.5 text-xs">
              <div>
                <div className="font-semibold text-[#F1F5F9]">Order Confirmation Modal</div>
                <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                  Require explicit review before submitting orders.
                </div>
              </div>
              <button
                type="button"
                onClick={() => void toggleConfirmations()}
                className={`rounded-md px-3 py-1.5 font-mono text-[11px] font-bold ${
                  user?.tradeConfirmationsEnabled
                    ? 'border border-[#16C784]/40 bg-[#16C784]/15 text-[#16C784]'
                    : 'border border-[#262D3A] bg-[#131722] text-[#94A3B8]'
                }`}
              >
                {user?.tradeConfirmationsEnabled ? 'ENABLED' : 'DISABLED'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void logout()}
            className="mt-6 flex h-10 w-full items-center justify-center gap-2 rounded-md border border-[#EA3943]/40 bg-[#EA3943]/10 text-xs font-semibold text-[#EA3943] hover:bg-[#EA3943]/20"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
