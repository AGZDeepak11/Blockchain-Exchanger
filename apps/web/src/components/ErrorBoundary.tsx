import { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('[ErrorBoundary]', error, info.componentStack);
    }
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, message: '' });
    window.location.assign(`${import.meta.env.BASE_URL}exchange/BTC-USDT`);
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#050814] p-4 text-[#F9FAFB]">
        <div className="w-full max-w-md space-y-4 rounded-xl border border-[#1F2937] bg-[#101522] p-6">
          <div className="space-y-1">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#F6465D]">
              Runtime Recovery
            </div>
            <h1 className="text-lg font-bold text-[#F9FAFB]">Something went wrong</h1>
            <p className="text-xs leading-relaxed text-[#9CA3AF]">
              A view encountered an unexpected error. Your account data and wallets are safe.
            </p>
          </div>

          {this.state.message && (
            <div className="rounded-lg border border-[#1F2937] bg-[#050814] p-3 font-mono text-[11px] text-[#9CA3AF] break-words">
              {this.state.message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-lg bg-[#F9FAFB] px-4 py-2 text-xs font-semibold text-[#050814] transition-colors hover:bg-[#E5E7EB]"
            >
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="rounded-lg border border-[#1F2937] bg-[#050814] px-4 py-2 text-xs font-semibold text-[#F9FAFB] transition-colors hover:border-[#6B7280]"
            >
              Back to Exchange
            </button>
          </div>
        </div>
      </div>
    );
  }
}
