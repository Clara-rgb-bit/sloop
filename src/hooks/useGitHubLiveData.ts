import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEMO_GITHUB_SNAPSHOT,
  fetchGitHubLiveSnapshot,
  readGitHubCache,
} from '../services/github';
import type {
  GitHubDataSource,
  GitHubFallbackReason,
  GitHubLiveSnapshot,
} from '../types/github';

export interface UseGitHubLiveDataResult {
  source: GitHubDataSource;
  loading: boolean;
  data: GitHubLiveSnapshot;
  fallbackReason: GitHubFallbackReason;
  errorMessage?: string;
  lastSyncedAt: number | null;
  refresh: (forceRefresh?: boolean) => Promise<GitHubDataSource>;
}

export function useGitHubLiveData(): UseGitHubLiveDataResult {
  const initialCached = readGitHubCache();
  const [source, setSource] = useState<GitHubDataSource>(
    initialCached ? 'live' : 'demo',
  );
  const [loading, setLoading] = useState<boolean>(!initialCached);
  const [data, setData] = useState<GitHubLiveSnapshot>(
    initialCached ?? DEMO_GITHUB_SNAPSHOT,
  );
  const [fallbackReason, setFallbackReason] =
    useState<GitHubFallbackReason>(null);
  const [errorMessage, setErrorMessage] = useState<string | undefined>(
    undefined,
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(
    initialCached ? initialCached.fetchedAt : null,
  );

  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const load = useCallback(async (forceRefresh = false) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    try {
      const result = await fetchGitHubLiveSnapshot({
        forceRefresh,
        signal: controller.signal,
      });

      if (!mountedRef.current || controller.signal.aborted) {
        return result.source;
      }

      setSource(result.source);
      setData(result.data);
      setFallbackReason(result.reason);
      setErrorMessage(result.errorMessage);
      if (result.source === 'live') {
        setLastSyncedAt(result.data.fetchedAt);
      }
      setLoading(false);
      return result.source;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'demo';
      }
      if (mountedRef.current) {
        setSource('demo');
        setData(DEMO_GITHUB_SNAPSHOT);
        setFallbackReason('network_error');
        setLoading(false);
      }
      return 'demo';
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load(false);

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, [load]);

  return {
    source,
    loading,
    data,
    fallbackReason,
    errorMessage,
    lastSyncedAt,
    refresh: load,
  };
}
