import React from "react";
import FatalError from "./FatalError";

type Props = {
  children: React.ReactNode;
};

type State = {
  error: Error | null;
  errorInfo: React.ErrorInfo | null;
};

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, errorInfo: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    this.setState({ errorInfo });
    // Keep logging for development.
    // eslint-disable-next-line no-console
    console.error("Unhandled render error:", error, errorInfo);
  }

  render() {
    const { error, errorInfo } = this.state;
    if (!error) {
      return this.props.children;
    }

    return <FatalError details={`${error.stack ?? error.message}
${errorInfo?.componentStack ?? ""}`} />;
  }
}

