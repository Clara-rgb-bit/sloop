import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEMO_GITHUB_SNAPSHOT,
  fetchGitHubLiveSnapshot,
  readGitHubCache,
  shouldUseGitHubProxy,
} from '../services/github';
import type {
  GitHubDataSource,
  GitHubFallbackReason,
  GitHubLiveSnapshot,
} from '../types/github';

// State changes are driven by Clara pushing updates when Loops report to her.
// Frontend stays passive: initial load + tab focus/visibility when stale + manual refresh + 3m passive fallback.
export const GITHUB_POLL_INTERVAL_MS = 180_000;

export interface UseGitHubLiveDataOptions {
  enableAutoPolling?: boolean;
  pollIntervalMs?: number;
}

export interface UseGitHubLiveDataResult {
  source: GitHubDataSource;
  loading: boolean;
  initialLoadComplete: boolean;
  data: GitHubLiveSnapshot;
  fallbackReason: GitHubFallbackReason;
  errorMessage?: string;
  lastSyncedAt: number | null;
  refresh: (forceRefresh?: boolean) => Promise<GitHubDataSource>;
}

function getGitHubSnapshotSignature(snapshot: GitHubLiveSnapshot): string {
  const topPrs = snapshot.pulls
    .slice(0, 5)
    .map((p) => `${p.number}:${p.state}:${p.isDraft}:${p.updatedAt}`)
    .join(',');
  const topRuns = snapshot.workflowRuns
    .slice(0, 5)
    .map((r) => `${r.id}:${r.status}:${r.conclusion}:${r.updatedAt}`)
    .join(',');
  return `${snapshot.repo.pushedAt}|${snapshot.latestCommit?.sha ?? ''}|${topPrs}|${topRuns}`;
}

export function useGitHubLiveData(
  options: UseGitHubLiveDataOptions = {},
): UseGitHubLiveDataResult {
  const {
    enableAutoPolling,
    pollIntervalMs = GITHUB_POLL_INTERVAL_MS,
  } = options;
  const [initialBootstrap] = useState(() => {
    const cached = readGitHubCache();
    const snapshot = cached ?? DEMO_GITHUB_SNAPSHOT;
    return {
      source: (cached ? 'live' : 'demo') as GitHubDataSource,
      loading: !cached,
      data: snapshot,
      lastSyncedAt: cached ? cached.fetchedAt : null,
      lastPollAt: cached ? cached.fetchedAt : 0,
      lastSignature: getGitHubSnapshotSignature(snapshot),
    };
  });
  const [source, setSource] = useState<GitHubDataSource>(initialBootstrap.source);
  const [loading, setLoading] = useState<boolean>(initialBootstrap.loading);
  const [initialLoadComplete, setInitialLoadComplete] = useState<boolean>(
    !initialBootstrap.loading,
  );
  const [data, setData] = useState<GitHubLiveSnapshot>(initialBootstrap.data);
  const [fallbackReason, setFallbackReason] =
    useState<GitHubFallbackReason>(null);
  const [errorMessage, setErrorMessage] = useState<string | undefined>(
    undefined,
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(
    initialBootstrap.lastSyncedAt,
  );

  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const sourceRef = useRef<GitHubDataSource>(initialBootstrap.source);
  const nextRequestIdRef = useRef<number>(0);
  const activeManualRequestIdRef = useRef<number | null>(null);
  const lastPollAtRef = useRef<number>(initialBootstrap.lastPollAt);
  const lastSignatureRef = useRef<string>(initialBootstrap.lastSignature);

  const load = useCallback(
    async (forceRefresh = false, silent = false) => {
      if (silent && activeManualRequestIdRef.current !== null) {
        return sourceRef.current;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const requestId = ++nextRequestIdRef.current;

      if (!silent) {
        activeManualRequestIdRef.current = requestId;
        setLoading(true);
      }

      const releaseManualLoadingIfOwner = () => {
        if (
          !silent &&
          mountedRef.current &&
          activeManualRequestIdRef.current === requestId
        ) {
          activeManualRequestIdRef.current = null;
          setLoading(false);
        }
      };

      try {
        const result = await fetchGitHubLiveSnapshot({
          forceRefresh,
          signal: controller.signal,
        });

        if (!mountedRef.current || controller.signal.aborted) {
          releaseManualLoadingIfOwner();
          return result.source;
        }

        // Preserve existing live data when a refresh or background poll degrades to demo fallback
        if (result.source === 'demo' && sourceRef.current === 'live') {
          setFallbackReason(result.reason ?? 'network_error');
          setErrorMessage(result.errorMessage);
          setInitialLoadComplete(true);
          releaseManualLoadingIfOwner();
          return sourceRef.current;
        }

        lastPollAtRef.current = Date.now();
        const nextSig = getGitHubSnapshotSignature(result.data);
        const hasChanged = nextSig !== lastSignatureRef.current;
        const sourceChanged = sourceRef.current !== result.source;
        sourceRef.current = result.source;
        setSource(result.source);
        setFallbackReason(result.reason);
        setErrorMessage(result.errorMessage);
        if (hasChanged || !silent || sourceChanged) {
          lastSignatureRef.current = nextSig;
          setData(result.data);
        }
        if (result.source === 'live' && (hasChanged || !silent || sourceChanged)) {
          setLastSyncedAt(result.data.fetchedAt);
        } else if (result.source === 'live') {
          setLastSyncedAt((prev) => prev ?? result.data.fetchedAt);
        }
        setInitialLoadComplete(true);
        releaseManualLoadingIfOwner();
        return result.source;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          releaseManualLoadingIfOwner();
          return sourceRef.current;
        }
        if (mountedRef.current) {
          setInitialLoadComplete(true);
          if (!silent) {
            if (sourceRef.current === 'live') {
              setFallbackReason('network_error');
              setErrorMessage(
                error instanceof Error && error.message
                  ? error.message
                  : '网络请求失败，已保留当前实时数据',
              );
            } else {
              sourceRef.current = 'demo';
              lastSignatureRef.current = getGitHubSnapshotSignature(DEMO_GITHUB_SNAPSHOT);
              setSource('demo');
              setData(DEMO_GITHUB_SNAPSHOT);
              setFallbackReason('network_error');
              setErrorMessage(
                error instanceof Error && error.message ? error.message : undefined,
              );
            }
            releaseManualLoadingIfOwner();
          }
        }
        return sourceRef.current;
      }
    },
    [],
  );

  const refresh = useCallback(
    (forceRefresh = false) => load(forceRefresh, false),
    [load],
  );

  useEffect(() => {
    mountedRef.current = true;
    void load(false, false);

    const shouldEnablePassiveSync = enableAutoPolling ?? shouldUseGitHubProxy();
    if (!shouldEnablePassiveSync) {
      return () => {
        mountedRef.current = false;
        abortRef.current?.abort();
      };
    }

    const refreshIfStale = () => {
      if (
        typeof document !== 'undefined' &&
        !document.hidden &&
        Date.now() - lastPollAtRef.current >= pollIntervalMs
      ) {
        void load(true, true);
      }
    };

    const intervalId = window.setInterval(() => {
      if (
        (typeof document !== 'undefined' && document.hidden) ||
        activeManualRequestIdRef.current !== null ||
        Date.now() - lastPollAtRef.current < pollIntervalMs
      ) {
        return;
      }
      void load(true, true);
    }, pollIntervalMs);

    document.addEventListener('visibilitychange', refreshIfStale);
    window.addEventListener('focus', refreshIfStale);

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshIfStale);
      window.removeEventListener('focus', refreshIfStale);
    };
  }, [load, enableAutoPolling, pollIntervalMs]);

  return {
    source,
    loading,
    initialLoadComplete,
    data,
    fallbackReason,
    errorMessage,
    lastSyncedAt,
    refresh,
  };
}
