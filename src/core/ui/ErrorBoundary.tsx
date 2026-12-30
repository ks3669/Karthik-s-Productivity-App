import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  onResetHome?: () => void;
  /** What stands there instead. Without it: a whole page that says so. */
  instead?: ReactNode;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unable to load this workspace view.'
    };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled gracefully in UI.
  }

  override render() {
    if (this.state.hasError && this.props.instead) return this.props.instead;
    if (this.state.hasError) {
      return (
        <div className="page px-4 pb-10 text-center text-muted" style={{ paddingTop: '20dvh' }}>
          <h2 className="dialog-title text-ink">Something went wrong</h2>
          <p className="mb-5">{this.state.message}</p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                this.props.onResetHome?.();
              }}
              className="btn"
            >
              Back to Home
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn btn-primary"
            >
              Reload app
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
