import { Bell, X } from 'lucide-react';
import { useSocket } from '../context/SocketContext.jsx';

export function Notification() {
  const { notifications, dismissToast } = useSocket();

  if (notifications.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
      {notifications.map((note) => (
        <div
          key={note.id}
          className="cx-panel-elevated flex items-start gap-2.5 p-3 text-xs shadow-xl"
        >
          <Bell className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-white">{note.title}</div>
            <div className="mt-0.5 text-slate-300">{note.message}</div>
          </div>
          <button
            type="button"
            onClick={() => dismissToast(note.id)}
            className="text-slate-400 hover:text-white"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
