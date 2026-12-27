import { useSyncExternalStore } from "react";

export interface Resource<T> {
  readonly get: () => T;
  readonly set: (next: T) => void;
  readonly reload: () => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createResource<T>(empty: T, load: (signal: AbortSignal) => Promise<T>): Resource<T> {
  const listeners = new Set<() => void>();
  let value = empty;
  let loading: AbortController | undefined;

  const show = (next: T) => {
    value = next;
    for (const listener of listeners) listener();
  };

  const stop = () => {
    loading?.abort();
    loading = undefined;
  };

  const start = () => {
    stop();
    const mine = new AbortController();
    loading = mine;
    void load(mine.signal).then((next) => {
      if (loading === mine) show(next);
    });
  };

  return {
    get: () => value,
    set: (next) => {
      stop();
      show(next);
    },
    reload: () => {
      show(empty);
      start();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          stop();
          value = empty;
        }
      };
    },
  };
}

export function useResource<T>(resource: Resource<T>): T {
  return useSyncExternalStore(resource.subscribe, resource.get, resource.get);
}
