# Contributing

Hashlane is intentionally focused: make distributed cache behavior easier to inspect, reproduce, and explain.

## Before opening a pull request

1. Open an issue for changes that alter the workload contract, routing model, or release criteria.
2. Keep scenarios deterministic. Tests and CI must produce the same metrics on repeated runs.
3. Add a focused test for behavior changes.
4. Run `npm run verify`.
5. Explain the production failure mode the change addresses, not just the code that changed.

## Code style

- Prefer small typed modules with explicit boundaries.
- Add comments only when they explain a non-obvious decision or invariant.
- Reject invalid contracts at the API boundary.
- Keep synthetic examples free of client or confidential data.
- Preserve the mobile layout and keyboard-accessible controls.

## Commit messages

Use a short imperative summary. Add context in the body when a systems tradeoff would otherwise be easy to miss.
