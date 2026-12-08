import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Top-level React error boundary preventing unexpected render faults from blanking the screen.
 * Recovery reload preserves user-scoped unsaved localStorage drafts.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  declare state: ErrorBoundaryState;
  declare readonly props: { children: React.ReactNode };

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ResumeFlow UI ErrorBoundary caught error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F4F1EA] text-[#121212] flex items-center justify-center p-6">
          <div
            role="alert"
            className="max-w-lg w-full bg-[#FAF8F5] border-2 border-[#121212] shadow-[8px_8px_0px_0px_#121212] p-6 space-y-4"
          >
            <div className="flex items-center gap-3 border-b border-[#121212]/20 pb-3">
              <div className="p-2 bg-[#FEF2F2] border border-[#991B1B] text-[#991B1B]">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <span className="font-sans text-[10px] font-bold uppercase tracking-[0.2em] text-[#991B1B] block">
                  Workspace Recovery
                </span>
                <h1 className="font-serif-display text-xl font-bold italic text-[#121212]">
                  Something interrupted the workspace view
                </h1>
              </div>
            </div>

            <p className="text-xs font-sans text-[#121212]/80 leading-relaxed">
              Any unsaved local edits already written to browser storage have been preserved. Reloading restores your authenticated session and local draft without overwriting committed history.
            </p>

            <div className="bg-[#F4F1EA] border border-[#121212]/40 px-3 py-2 font-mono text-[11px] text-[#991B1B] break-words">
              {this.state.message}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-wider border border-[#121212] flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reload Workspace</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
