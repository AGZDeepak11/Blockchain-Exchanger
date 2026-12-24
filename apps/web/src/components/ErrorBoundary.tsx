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
      <div className="flex min-h-screen items-center justify-center bg-[#0B0E11] p-4 text-[#EAECEF]">
        <div className="w-full max-w-md space-y-4 rounded-xl border border-[#2B3139] bg-[#161A1E] p-6">
          <div className="space-y-1">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#F6465D]">
              Runtime Recovery
            </div>
            <h1 className="text-lg font-bold text-[#EAECEF]">Something went wrong</h1>
            <p className="text-xs leading-relaxed text-[#848E9C]">
              A view encountered an unexpected error. Your account data and wallets are safe.
            </p>
          </div>

          {this.state.message && (
            <div className="rounded-lg border border-[#2B3139] bg-[#0B0E11] p-3 font-mono text-[11px] text-[#848E9C] break-words">
              {this.state.message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-lg bg-[#EAECEF] px-4 py-2 text-xs font-semibold text-[#0B0E11] transition-colors hover:bg-[#E5E7EB]"
            >
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="rounded-lg border border-[#2B3139] bg-[#0B0E11] px-4 py-2 text-xs font-semibold text-[#EAECEF] transition-colors hover:border-[#5E6673]"
            >
              Back to Exchange
            </button>
          </div>
        </div>
      </div>
    );
  }
}
