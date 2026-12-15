import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Đã xảy ra lỗi không mong muốn khi hiển thị giao diện.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[MINA AI UI Error]:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-slate-100">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-xl">
            <h1 className="text-lg font-bold text-white">MINA AI gặp sự cố hiển thị</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Ứng dụng vừa gặp lỗi ngoài ý muốn nên tạm dừng hiển thị để tránh treo trang.
            </p>
            {this.state.errorMessage && (
              <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-950/30 px-3 py-2 font-mono text-xs text-rose-200">
                {this.state.errorMessage}
              </div>
            )}
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-4 inline-flex items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500"
            >
              Tải lại trang
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
