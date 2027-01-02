import { Component, type ReactNode } from "react";
import { Home, RotateCcw } from "lucide-react";
import { Link } from "react-router-dom";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Clears a caught error when it changes, for example on navigation. */
  resetKey?: string;
  /** Runs after the visitor chooses "Try again". */
  onRetry?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps, prevState: ErrorBoundaryState) {
    // prevState guards against clearing an error thrown by the page just navigated to.
    if (this.state.hasError && prevState.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false }, this.props.onRetry);
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <section
        role="alert"
        className="mx-auto my-6 max-w-[640px] border-2 border-[#17213F] bg-[#FFFAF5] p-6 text-[#17213F] shadow-[5px_5px_0_#DFA5F5] sm:p-9"
      >
        <p className="gc-kicker">PAGE ERROR</p>
        <h1 className="gc-heading">Something went wrong on this page.</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#5E6981]">
          The rest of GitCollab still works. Try loading this page again, or go back to the homepage.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" className="gc-button gc-button-orange" onClick={this.handleRetry}>
            <RotateCcw size={16} aria-hidden="true" /> Try again
          </button>
          <Link to="/" className="gc-button gc-button-light">
            <Home size={16} aria-hidden="true" /> Back to home
          </Link>
        </div>
      </section>
    );
  }
}
