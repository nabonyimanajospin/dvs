"use client";

import { Component, ErrorInfo, ReactNode } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

interface Props {
  children?: ReactNode;
  fallback?: ReactNode;
  /** When any value in this array changes, the boundary resets automatically. */
  resetKeys?: unknown[];
  /** Human-readable section name shown in the error UI. */
  sectionName?: string;
}

interface State {
  hasError: boolean;
  error?: Error;
  resetKeySnapshot: unknown[];
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    resetKeySnapshot: this.props.resetKeys ?? [],
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    const keys = props.resetKeys ?? [];
    if (state.hasError && keys.some((k, i) => k !== state.resetKeySnapshot[i])) {
      return { hasError: false, error: undefined, resetKeySnapshot: keys };
    }
    return null;
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(`[ErrorBoundary${this.props.sectionName ? ` / ${this.props.sectionName}` : ""}]`, error, errorInfo);
  }

  private handleReset = () => {
    this.setState({
      hasError: false,
      error: undefined,
      resetKeySnapshot: this.props.resetKeys ?? [],
    });
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div className="flex flex-col items-center justify-center p-8 text-center min-h-[400px] animate-fade-in">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-red-100 text-red-600 mb-4">
            <AlertCircle className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 mb-1">
            {this.props.sectionName ? `"${this.props.sectionName}" failed to load` : "Something went wrong"}
          </h2>
          <p className="text-sm text-slate-500 mb-5 max-w-sm">
            An unexpected error occurred. Other parts of the page are unaffected.
          </p>
          <div className="flex gap-3">
            <button
              className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 transition-colors"
              onClick={this.handleReset}
            >
              <RefreshCw className="w-4 h-4" />
              Try again
            </button>
            <button
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              onClick={() => window.location.reload()}
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

interface AdminTabErrorBoundaryProps {
  children?: ReactNode;
  tabName?: string;
  onRetry?: () => void;
}

interface AdminTabErrorBoundaryState {
  hasError: boolean;
  error?: Error;
}

export class AdminTabErrorBoundary extends Component<AdminTabErrorBoundaryProps, AdminTabErrorBoundaryState> {
  public state: AdminTabErrorBoundaryState = {
    hasError: false,
  };

  public static getDerivedStateFromError(error: Error): AdminTabErrorBoundaryState {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(`Error in admin tab [${this.props.tabName || "unknown"}]:`, error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: undefined });
    if (this.props.onRetry) {
      this.props.onRetry();
    }
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="card border-red-200 bg-red-50/40 p-6 sm:p-8">
          <div className="flex items-start gap-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <h3 className="text-base font-semibold text-red-900">
                Failed to load {this.props.tabName ? `"${this.props.tabName}"` : "this section"}
              </h3>
              <p className="mt-1 text-sm text-red-700">
                An unexpected error occurred while rendering this tab. Other sections of the admin dashboard remain accessible.
              </p>
              {this.state.error?.message && (
                <div className="mt-3 rounded-lg bg-red-100/60 p-2.5 font-mono text-xs text-red-800 break-all">
                  {this.state.error.message}
                </div>
              )}
              <div className="mt-4 flex items-center gap-3">
                <button
                  type="button"
                  onClick={this.handleReset}
                  className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-red-700 transition-colors"
                >
                  Retry tab
                </button>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="rounded-lg border border-red-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors"
                >
                  Reload page
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
