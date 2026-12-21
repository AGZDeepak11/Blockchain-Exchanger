import { Link } from 'react-router-dom';

export function NotFound() {
  return (
    <div className="flex min-h-[calc(100vh-10rem)] flex-col items-center justify-center px-4 text-center">
      <div className="cx-panel-elevated max-w-md space-y-4 p-8">
        <div className="font-mono text-4xl font-bold text-blue-500">404</div>
        <h1 className="text-lg font-bold text-white">Exchange Route Not Found</h1>
        <p className="text-xs text-slate-400">
          The requested page does not exist on this CRYPTO EXCHANGE client.
        </p>
        <Link to="/" className="cx-btn-blue inline-block rounded-lg px-5 py-2.5 text-xs">
          Return to Dashboard
        </Link>
      </div>
    </div>
  );
}
