import type { NodeConfig, NodeSnapshot } from './types.js';

interface CacheEntry {
  value: string;
  expiresAt: number;
  staleUntil: number;
}

export type LookupResult =
  | { state: 'fresh'; value: string }
  | { state: 'stale'; value: string }
  | { state: 'miss'; value: null };

export class CacheNode {
  readonly config: NodeConfig;
  status: 'up' | 'down' = 'up';
  requests = 0;
  hits = 0;
  evictions = 0;
  private readonly entries = new Map<string, CacheEntry>();

  constructor(config: NodeConfig) {
    this.config = config;
  }

  lookup(key: string, now: number): LookupResult {
    this.requests += 1;
    const entry = this.entries.get(key);
    if (!entry) return { state: 'miss', value: null };

    if (now > entry.staleUntil) {
      this.entries.delete(key);
      return { state: 'miss', value: null };
    }

    this.entries.delete(key);
    this.entries.set(key, entry);

    if (now > entry.expiresAt) return { state: 'stale', value: entry.value };
    this.hits += 1;
    return { state: 'fresh', value: entry.value };
  }

  store(key: string, value: string, now: number, ttlMs: number, staleMs: number): void {
    if (this.entries.has(key)) this.entries.delete(key);

    while (this.entries.size >= this.config.capacity) {
      const oldestKey = this.entries.keys().next().value as string | undefined;
      if (!oldestKey) break;
      this.entries.delete(oldestKey);
      this.evictions += 1;
    }

    this.entries.set(key, {
      value,
      expiresAt: now + ttlMs,
      staleUntil: now + ttlMs + staleMs
    });
  }

  snapshot(): NodeSnapshot {
    return {
      ...this.config,
      status: this.status,
      entries: this.entries.size,
      utilization: this.config.capacity === 0 ? 0 : this.entries.size / this.config.capacity,
      requests: this.requests,
      hits: this.hits,
      evictions: this.evictions,
      keys: [...this.entries.keys()]
    };
  }
}
