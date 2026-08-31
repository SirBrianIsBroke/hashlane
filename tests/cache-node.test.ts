import { describe, expect, it } from 'vitest';
import { CacheNode } from '../src/core/cache-node.js';

const config = { id: 'cache-test', label: 'TEST', zone: 'local', capacity: 2, latencyMs: 1 };

describe('cache node', () => {
  it('returns a miss before a key is stored', () => {
    const node = new CacheNode(config);
    expect(node.lookup('missing', 0).state).toBe('miss');
  });

  it('separates fresh, stale, and expired states', () => {
    const node = new CacheNode(config);
    node.store('key', 'value', 0, 100, 50);
    expect(node.lookup('key', 100).state).toBe('fresh');
    expect(node.lookup('key', 101).state).toBe('stale');
    expect(node.lookup('key', 151).state).toBe('miss');
  });

  it('evicts the least recently used key at capacity', () => {
    const node = new CacheNode(config);
    node.store('first', 'one', 0, 1000, 0);
    node.store('second', 'two', 0, 1000, 0);
    node.lookup('first', 10);
    node.store('third', 'three', 20, 1000, 0);
    expect(node.lookup('first', 30).state).toBe('fresh');
    expect(node.lookup('second', 30).state).toBe('miss');
    expect(node.snapshot().evictions).toBe(1);
  });

  it('reports capacity and request evidence', () => {
    const node = new CacheNode(config);
    node.store('key', 'value', 0, 100, 0);
    node.lookup('key', 5);
    const snapshot = node.snapshot();
    expect(snapshot.entries).toBe(1);
    expect(snapshot.utilization).toBe(0.5);
    expect(snapshot.requests).toBe(1);
    expect(snapshot.hits).toBe(1);
  });
});
