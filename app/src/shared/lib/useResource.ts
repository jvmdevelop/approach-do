import { useCallback, useEffect, useRef, useState } from "react";

type Entry = { value?: unknown; promise?: Promise<unknown>; at: number };

const cache = new Map<string, Entry>();
const TTL_MS = 60_000;

export function invalidate(prefix: string) {
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key);
}

const refreshListeners = new Set<() => void>();

export function clearCache() {
  cache.clear();
}

export function refreshAll() {
  cache.clear();
  refreshListeners.forEach((listener) => listener());
}

function load<T>(key: string, fetcher: () => Promise<T>, force: boolean): Promise<T> {
  const entry = cache.get(key);
  if (!force && entry?.promise) return entry.promise as Promise<T>;
  if (!force && entry && "value" in entry && Date.now() - entry.at < TTL_MS) return Promise.resolve(entry.value as T);
  const promise = fetcher().then(
    (value) => {
      cache.set(key, { value, at: Date.now() });
      return value;
    },
    (error) => {
      cache.delete(key);
      throw error;
    },
  );
  cache.set(key, { ...entry, promise, at: entry?.at ?? 0 });
  return promise;
}

export type ResourceState<T> = { data: T | undefined; error: Error | null; loading: boolean; reload: () => void };

export function useResource<T>(key: string | null, fetcher: () => Promise<T>): ResourceState<T> {
  const cached = key ? cache.get(key) : undefined;
  const [state, setState] = useState<{ data: T | undefined; error: Error | null; loading: boolean }>({
    data: cached && "value" in cached ? (cached.value as T) : undefined,
    error: null,
    loading: Boolean(key) && !(cached && "value" in cached),
  });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const [version, setVersion] = useState(0);
  const forceRef = useRef(false);

  useEffect(() => {
    if (!key) {
      setState({ data: undefined, error: null, loading: false });
      return;
    }
    let active = true;
    const force = forceRef.current;
    forceRef.current = false;
    const entry = cache.get(key);
    setState((current) => ({
      data: entry && "value" in entry && !force ? (entry.value as T) : current.data,
      error: null,
      loading: true,
    }));
    load(key, () => fetcherRef.current(), force).then(
      (data) => {
        if (active) setState({ data, error: null, loading: false });
      },
      (error: Error) => {
        if (active) setState((current) => ({ data: current.data, error, loading: false }));
      },
    );
    return () => {
      active = false;
    };
  }, [key, version]);

  const reload = useCallback(() => {
    forceRef.current = true;
    setVersion((value) => value + 1);
  }, []);

  useEffect(() => {
    const refetch = () => setVersion((value) => value + 1);
    refreshListeners.add(refetch);
    return () => {
      refreshListeners.delete(refetch);
    };
  }, []);
  return { ...state, reload };
}
