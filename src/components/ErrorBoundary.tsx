import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react';
import { clearGitHubCache } from '../services/github';
import {
  CLARA_CHAT_HISTORY_STORAGE_KEY,
  CLARA_LLM_CONFIG_STORAGE_KEY,
  CLARA_MEMORY_STORAGE_KEY,
  CLARA_PERSONA_PREFS_STORAGE_KEY,
} from '../services/claraLlm';
import { SINGLE_KEY_SHORTCUTS_STORAGE_KEY } from '../utils/shortcutPreference';
import { clearTasksStorage, clearUserTasksStorage } from '../utils/storage';

export type ErrorBoundaryMode = 'root' | 'card';

export interface ErrorBoundaryFallbackProps {
  error: Error | null;
  retry: () => void;
  resetLocalCache: () => void;
}

export interface ErrorBoundaryProps {
  mode?: ErrorBoundaryMode;
  cardTitle?: string;
  className?: string;
  testId?: string;
  fallback?: ReactNode;
  fallbackRender?: (props: ErrorBoundaryFallbackProps) => ReactNode;
  onError?: (error: Error, info: ErrorInfo) => void;
  onRetry?: () => void;
  onResetCache?: () => void;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

const EXTRA_SLOOP_STORAGE_KEYS: readonly string[] = [
  CLARA_CHAT_HISTORY_STORAGE_KEY,
  CLARA_LLM_CONFIG_STORAGE_KEY,
  CLARA_MEMORY_STORAGE_KEY,
  CLARA_PERSONA_PREFS_STORAGE_KEY,
  SINGLE_KEY_SHORTCUTS_STORAGE_KEY,
];

export function clearAllSloopLocalCache(): void {
  clearTasksStorage();
  clearUserTasksStorage();
  clearGitHubCache();
  for (const key of EXTRA_SLOOP_STORAGE_KEYS) {
    try {
      window.localStorage?.removeItem(key);
    } catch {
      // Ignore per-key storage errors in private browsing / restricted environments
    }
  }
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onRetry?.();
  };

  private handleResetLocalCache = (): void => {
    clearAllSloopLocalCache();
    if (this.props.onResetCache) {
      this.props.onResetCache();
      return;
    }
    if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      window.location.reload();
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.fallbackRender) {
      return this.props.fallbackRender({
        error: this.state.error,
        retry: this.handleRetry,
        resetLocalCache: this.handleResetLocalCache,
      });
    }

    if (this.props.fallback !== undefined) {
      return this.props.fallback;
    }

    const mode = this.props.mode ?? 'card';
    const errorMessage =
      this.state.error?.message?.trim() || '渲染过程中发生意外异常';

    if (mode === 'root') {
      return (
        <div
          className="error-boundary-root"
          role="alert"
          aria-live="assertive"
          data-testid={this.props.testId ?? 'root-error-boundary-fallback'}
        >
          <div className="error-boundary-root-panel">
            <div className="error-boundary-badge">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>AI OFFICE RECOVERY</span>
            </div>
            <h1 className="error-boundary-root-title">
              看板遇到意外错误，已进入安全恢复模式
            </h1>
            <p className="error-boundary-root-desc">
              你可以直接重试渲染，或清理损坏的本地缓存后刷新页面以恢复正常视图。
            </p>
            <p className="error-boundary-detail mono-value" title={errorMessage}>
              {errorMessage}
            </p>
            <div className="error-boundary-actions">
              <button
                type="button"
                className="error-boundary-btn error-boundary-btn-primary"
                onClick={this.handleRetry}
                data-testid="root-error-retry-btn"
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>重试</span>
              </button>
              <button
                type="button"
                className="error-boundary-btn error-boundary-btn-secondary"
                onClick={this.handleResetLocalCache}
                data-testid="root-error-reset-cache-btn"
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>重置本地缓存并刷新</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    const cardClassName = this.props.className
      ? `bento-card error-boundary-card ${this.props.className}`
      : 'bento-card error-boundary-card';

    return (
      <article
        className={cardClassName}
        role="alert"
        aria-live="polite"
        data-testid={this.props.testId ?? 'card-error-boundary-fallback'}
      >
        <div className="bento-card-content error-boundary-card-content">
          <div className="error-boundary-badge">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>模块异常隔离</span>
          </div>
          <h2 className="error-boundary-card-title">
            {this.props.cardTitle ?? '当前模块'} 暂时无法渲染
          </h2>
          <p className="error-boundary-card-desc">
            其它看板模块仍可正常交互，点击下方按钮可重新加载该卡片。
          </p>
          <p className="error-boundary-detail mono-value" title={errorMessage}>
            {errorMessage}
          </p>
          <div className="error-boundary-actions">
            <button
              type="button"
              className="error-boundary-btn error-boundary-btn-primary"
              onClick={this.handleRetry}
              data-testid={
                this.props.testId
                  ? `${this.props.testId}-retry`
                  : 'card-error-retry-btn'
              }
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>重试加载</span>
            </button>
          </div>
        </div>
      </article>
    );
  }
}
