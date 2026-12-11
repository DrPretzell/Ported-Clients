import { Component, type ReactNode } from "react";

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="fatal">
          <h1>OneClient hit an error</h1>
          <p>{this.state.error.message}</p>
          <button type="button" className="btn btn-primary btn-md" onClick={() => window.location.reload()}>
            <span className="btn-label">Reload the client</span>
          </button>
          <pre>{this.state.error.stack}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}
