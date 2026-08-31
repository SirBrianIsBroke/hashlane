# Hashlane

[![Verify](https://github.com/SirBrianIsBroke/hashlane/actions/workflows/ci.yml/badge.svg)](https://github.com/SirBrianIsBroke/hashlane/actions/workflows/ci.yml)

Hashlane is a distributed cache and traffic control lab.

I built it around the part of caching that matters once the diagram meets production: keys get hot, data expires at the worst moment, one tenant gets loud, nodes disappear, and every “simple” miss wants to become a new origin request.

Hashlane makes those mechanics inspectable. It uses a consistent hash ring to place keys, per-node LRU storage to enforce capacity, TTL and stale windows to model freshness, request coalescing to stop stampedes, failure-aware rerouting to contain node loss, and admission controls to isolate noisy tenants. Every scenario runs against both the protected system and the raw path so the result is evidence instead of a flattering dashboard number.

![Hashlane distributed cache workbench](docs/hashlane-dashboard.jpg)

**Project started:** August 2026  
**Current status:** Working MVP

## What this project proves

- Deterministic key placement with a 32-bit FNV-1a hash and virtual-node ring
- Bounded in-memory storage with observable LRU eviction
- Fresh, stale, and expired cache states with explicit timing contracts
- Single-flight request coalescing during concurrent misses
- Stale-while-revalidate behavior without making clients wait on refreshes
- Failure rerouting that keeps a dead cache lane from becoming a full outage
- Per-tenant admission control that contains high-cardinality traffic
- Reproducible workload evaluation with availability, tail latency, origin load, and release gates
- A typed Fastify API and responsive React operations workbench

## The short version

If somebody asks me what Hashlane does:

> It is a distributed cache simulator that shows what happens under a hot-key burst, node failure, or noisy tenant. The important part is that it runs the same traffic through a protected and unprotected path, then leaves a request-level trace explaining the difference.

## Architecture

```mermaid
flowchart LR
    UI[React workbench] --> API[Fastify simulation API]
    API --> CONTRACT[Typed workload contract]
    CONTRACT --> LIMIT[Per-tenant admission control]
    LIMIT --> RING[Consistent hash ring]
    RING --> C1[Cache lane 01]
    RING --> C2[Cache lane 02]
    RING --> C3[Cache lane 03]
    RING --> C4[Cache lane 04]
    C1 --> ORIGIN[(Origin)]
    C2 --> ORIGIN
    C3 --> ORIGIN
    C4 --> ORIGIN
    CONTRACT --> TRACE[Request evidence + release gate]
```

The simulation is deterministic. A workload contract contains timestamped requests and node-state events. Both the protected and raw engines receive that exact contract, so their results are directly comparable.

## Scenario matrix

| Scenario | Failure being reproduced | Protection under test |
| --- | --- | --- |
| Steady state | Cache churn and avoidable misses | Stable placement, TTL, LRU behavior |
| Hot key stampede | Dozens of requests arrive when one key expires | Single flight and stale-while-revalidate |
| Node loss | A primary cache owner drops after warmup | Consistent-hash rerouting and fault containment |
| Noisy tenant | One tenant floods high-cardinality keys | Tenant admission control and shared-capacity protection |

## Why a hash ring

Modulo routing is easy until the node count changes. Adding or removing a node can move most of the keyspace at once, which creates a cold-cache event on top of the infrastructure event that caused the change.

Hashlane uses virtual nodes on a consistent ring. When a lane becomes unavailable, only the affected ranges walk forward to their next healthy owner. That is the system-design point the ring visualization is exposing.

## Cache lifecycle

```text
fresh ── TTL elapsed ──> stale ── stale window elapsed ──> expired
  │                        │                                │
  └─ serve immediately     └─ serve + one refresh          └─ bounded origin fetch
```

Each cache lane uses JavaScript's insertion-ordered `Map` as the backing hash map. Reads promote the key to the newest position. A capacity breach removes the oldest entry, giving the simulator deterministic LRU behavior without hiding the data-structure choice behind a library.

## API surface

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Service health contract |
| `GET` | `/api/lab` | Default protected and raw report |
| `GET` | `/api/scenarios/:scenarioId` | One workload definition |
| `GET` | `/api/nodes` | Cache-lane topology |
| `POST` | `/api/run` | Execute a scenario with policy and failure overrides |

Example request:

```json
{
  "scenarioId": "node-loss",
  "policy": {
    "requestCoalescing": true,
    "staleWhileRevalidate": true,
    "failureRerouting": true,
    "tenantRateLimits": true
  },
  "downNodes": ["cache-01"]
}
```

Unknown scenarios and invalid timing contracts are rejected at the boundary with Zod. The API does not guess its way through malformed experiments.

## Run it locally

Requirements: Node.js 22.12 or newer.

```bash
npm install
npm run dev
```

The workbench runs at `http://127.0.0.1:5178` and the API at `http://127.0.0.1:3009`.

## Verify it

```bash
npm run verify
```

That command runs ESLint, 17 tests, all four deterministic workload evaluations, TypeScript validation, and the production build. The evaluation writes `artifacts/latest-report.json`; CI uploads that report with the compiled client so a green check has reviewable evidence behind it.

## Project structure

```text
src/
├── client/          React operations workbench
├── core/            Hash ring, LRU node, scenarios, and simulator
├── server/          Fastify API and production static server
└── demo.ts          Deterministic verification report
tests/               Ring, cache, simulator, and API contracts
docs/                Repository media
artifacts/           Generated verification evidence
```

## Deliberate tradeoffs

- This is a deterministic systems lab, not a Redis replacement.
- Origin latency is modeled rather than produced by a live external dependency. That keeps regression results repeatable.
- The fixed-window tenant limiter is intentionally simple and inspectable. A production deployment may choose token bucket or sliding-window semantics based on burst tolerance.
- The simulator keeps node state in process. A production control plane would persist topology, policy revisions, and audit events.
- The ring uses one replica per key for clarity. Replication factor, quorum reads, and cross-region consistency are natural next layers, but they would change the project from one focused proof into a broader database exercise.

## Security boundary

Hashlane contains synthetic tenants, keys, and traffic only. It does not include client code, production topology, credentials, copied infrastructure, or confidential data. See [SECURITY.md](SECURITY.md) for the reporting policy.

## Stack

TypeScript · React 19 · Fastify 5 · Zod 4 · Vite 8 · Vitest 4 · ESLint 10 · GitHub Actions

## License

MIT. See [LICENSE](LICENSE).
