// The little of Cloudflare's runtime that worker.ts uses.

declare module 'cloudflare:workers' {
  export interface Storage {
    get<T>(key: string): Promise<T | undefined>;
    put<T>(key: string, value: T): Promise<void>;
    deleteAll(): Promise<void>;
    setAlarm(at: number): Promise<void>;
  }
  export class DurableObject<Env = unknown> {
    protected ctx: { storage: Storage };
    protected env: Env;
    constructor(ctx: { storage: Storage }, env: Env);
  }
}
