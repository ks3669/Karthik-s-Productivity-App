import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  onResetHome: () => void;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unable to load this workspace view.'
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled gracefully in UI.
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="service-shell max-w-[460px] text-center">
          <h2 className="text-xl font-bold text-white mb-2">Something went wrong</h2>
          <p className="text-sm text-[#b9dce8] mb-5">{this.state.message}</p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                this.props.onResetHome();
              }}
              className="back-home-btn"
            >
              Back to Home
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="reminder-add-btn"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
