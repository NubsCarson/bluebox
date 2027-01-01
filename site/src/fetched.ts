import { after } from "./clock.ts";

export function fetched<T>(get: () => Promise<T>, patience: number): () => Promise<T> {
  let known: Promise<T> | null = null;
  return () => {
    if (known) return known;
    const asked = new Promise<T>((done, fail) => {
      const callOff = after(patience, () => fail(new Error("It did not come in time.")));
      get().then(done, fail).finally(callOff);
    });
    known = asked;
    asked.catch(() => {
      known = null;
    });
    return asked;
  };
}
