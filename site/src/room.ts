import type { Told } from "./told.ts";

export interface Stand {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly a: number;
  readonly drawn?: boolean;
}

export interface House {
  readonly sound: Told;
  readonly resting: Told;
  readonly lifted: Told;
  readonly natural: () => void;
  readonly stand: (where: () => Stand | null) => void;
  readonly ring: (on: boolean) => void;
  readonly lamp: (level: number) => void;
}
