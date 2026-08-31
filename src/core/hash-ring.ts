import type { NodeConfig } from './types.js';

export function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

interface RingPoint {
  hash: number;
  nodeId: string;
}

export class ConsistentHashRing {
  private readonly points: RingPoint[];

  constructor(nodes: NodeConfig[], virtualNodes = 96) {
    this.points = nodes
      .flatMap((node) =>
        Array.from({ length: virtualNodes }, (_, index) => ({
          hash: fnv1a(`${node.id}:${index}`),
          nodeId: node.id
        }))
      )
      .sort((left, right) => left.hash - right.hash);
  }

  route(key: string, excluded = new Set<string>()): string | null {
    if (this.points.length === 0) return null;

    const target = fnv1a(key);
    let low = 0;
    let high = this.points.length;

    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (this.points[middle].hash < target) low = middle + 1;
      else high = middle;
    }

    for (let offset = 0; offset < this.points.length; offset += 1) {
      const point = this.points[(low + offset) % this.points.length];
      if (!excluded.has(point.nodeId)) return point.nodeId;
    }

    return null;
  }

  distribution(keys: string[], excluded = new Set<string>()): Map<string, number> {
    const result = new Map<string, number>();
    for (const key of keys) {
      const nodeId = this.route(key, excluded);
      if (nodeId) result.set(nodeId, (result.get(nodeId) ?? 0) + 1);
    }
    return result;
  }
}
