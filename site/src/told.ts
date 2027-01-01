import { useSyncExternalStore } from "react";

export interface Told {
  readonly get: () => boolean;
  readonly subscribe: (tell: () => void) => () => void;
}

export class Flag implements Told {
  private readonly listeners = new Set<() => void>();
  constructor(private on: boolean) {}
  readonly get = () => this.on;
  readonly subscribe = (tell: () => void) => {
    this.listeners.add(tell);
    return () => void this.listeners.delete(tell);
  };
  readonly set = (on: boolean) => {
    if (on === this.on) return;
    this.on = on;
    for (const tell of this.listeners) tell();
  };
}

export function follow(told: Told, tell: (on: boolean) => void) {
  let was = told.get();
  tell(was);
  return told.subscribe(() => {
    if (told.get() === was) return;
    was = told.get();
    tell(was);
  });
}
export const useTold = (told: Told) => useSyncExternalStore(told.subscribe, told.get, told.get);
