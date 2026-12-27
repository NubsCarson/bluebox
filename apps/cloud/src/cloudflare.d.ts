declare module "cloudflare:workers" {
  import type { DurableObjectState } from "@cloudflare/workers-types";
  export class DurableObject<E = unknown> {
    protected readonly ctx: DurableObjectState;
    protected readonly env: E;
    constructor(ctx: DurableObjectState, env: E);
  }
}
