import { Trash2, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { authService } from '../services/authService.js';
import { formatDateTime } from '../utils/formatDate.js';

export function Profile() {
  const { user, sessions, refreshProfile } = useAuth();
  const { pushToast } = useSocket();

  const handleRevoke = async (sessionId) => {
    try {
      await authService.revokeSession(sessionId);
      pushToast({ title: 'Session Revoked', message: 'Selected session invalidated.' });
      await refreshProfile();
    } catch (err) {
      pushToast({ title: 'Revoke Failed', message: err.message });
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="cx-panel p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#262D3A] bg-[#131722] text-[#3B82F6]">
            <User className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold text-[#F1F5F9]">{user?.name}</h1>
            <p className="truncate font-mono text-xs text-[#94A3B8]">{user?.email}</p>
          </div>
        </div>

        <div className="cx-inset mt-5 grid gap-3 rounded-md p-4 font-mono text-xs sm:grid-cols-3">
          <div>
            <div className="text-[#94A3B8]">Role</div>
            <div className="mt-1 font-semibold text-[#F1F5F9]">{user?.role}</div>
          </div>
          <div>
            <div className="text-[#94A3B8]">Status</div>
            <div className="mt-1 font-semibold text-[#16C784]">{user?.accountStatus}</div>
          </div>
          <div>
            <div className="text-[#94A3B8]">Member Since</div>
            <div className="mt-1 text-[#F1F5F9]">{formatDateTime(user?.createdAt)}</div>
          </div>
        </div>
      </div>

      <div className="cx-panel overflow-hidden">
        <div className="border-b border-[#262D3A] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">
            Active Sessions ({sessions.length})
          </h2>
        </div>
        {sessions.length === 0 ? (
          <div className="p-6 text-center font-mono text-xs text-[#94A3B8]">
            No active sessions found.
          </div>
        ) : (
          <div className="divide-y divide-[#262D3A]">
            {sessions.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="font-mono font-semibold text-[#F1F5F9]">
                    {s.ipAddress || 'N/A'}{' '}
                    {s.isCurrent && (
                      <span className="ml-2 rounded bg-[#16C784]/15 px-1.5 py-0.5 text-[10px] text-[#16C784]">
                        CURRENT
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 break-all font-mono text-[11px] text-[#94A3B8]">
                    {s.userAgent} · Expires {formatDateTime(s.expiresAt)}
                  </div>
                </div>
                {!s.isCurrent && (
                  <button
                    type="button"
                    onClick={() => void handleRevoke(s.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-[#EA3943]/40 bg-[#EA3943]/10 px-2.5 py-1 font-mono text-[11px] text-[#EA3943] hover:bg-[#EA3943]/20"
                  >
                    <Trash2 className="h-3 w-3" />
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
