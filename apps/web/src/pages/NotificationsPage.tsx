import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import { GlassPanel } from '../components/GlassPrimitives';
import { exchangeApi } from '../lib/exchange-api';
import { useAuth } from '../lib/auth-context';

export function NotificationsPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: exchangeApi.getNotifications,
    enabled: isAuthenticated,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => exchangeApi.markNotificationRead(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAllMutation = useMutation({
    mutationFn: () => exchangeApi.markAllNotificationsRead(),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  if (!authLoading && !isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  const items = data?.items ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <GlassPanel className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-blue-600">
            <Bell className="h-4 w-4" />
          </div>
          <h1 className="text-xl font-semibold text-slate-900">Notifications</h1>
        </div>
        <button
          type="button"
          onClick={() => markAllMutation.mutate()}
          disabled={markAllMutation.isPending || (data?.unreadCount ?? 0) === 0}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-900/[0.11] bg-[#EDF2F8]/85 px-3.5 text-xs font-medium text-slate-800 transition hover:border-blue-500/45 hover:bg-[#F3F6FB] disabled:opacity-50"
        >
          <CheckCheck className="h-3.5 w-3.5 text-blue-600" />
          Mark All Read
        </button>
      </GlassPanel>

      <GlassPanel className="divide-y divide-slate-900/[0.08] overflow-hidden">
        {items.length === 0 ? (
          <div className="p-10 text-center font-mono text-xs text-slate-500">
            No notifications yet.
          </div>
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className={`flex items-start justify-between gap-4 p-4 transition-colors ${
                n.readAt ? 'opacity-70' : 'bg-[#EDF2F8]/65'
              }`}
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  {!n.readAt && (
                    <span className="h-2 w-2 rounded-full bg-[#F0B90B] shadow-[0_0_8px_rgba(240,185,11,0.55)]" />
                  )}
                  <span className="text-sm font-medium text-slate-900">{n.title}</span>
                  <span className="rounded-md border border-slate-900/[0.09] bg-[#E8EEF6]/80 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                    {n.type}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">{n.message}</p>
                <p className="mt-1.5 font-mono text-[10px] text-slate-500">
                  {new Date(n.createdAt).toLocaleString()}
                </p>
              </div>
              {!n.readAt && (
                <button
                  type="button"
                  onClick={() => markReadMutation.mutate(n.id)}
                  className="shrink-0 rounded-lg border border-slate-900/[0.10] bg-[#EDF2F8]/85 px-3 py-1 font-mono text-[11px] font-medium text-blue-700 transition hover:border-blue-500/45 hover:bg-[#F3F6FB]"
                >
                  Mark Read
                </button>
              )}
            </div>
          ))
        )}
      </GlassPanel>
    </div>
  );
}
