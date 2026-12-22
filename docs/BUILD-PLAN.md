# Build plan

## Phase 1 — Audit foundation

Goal: make the evidence model deterministic before connecting it to a network.

Deliverables:

- Versioned manifest, keeper inventory, observation, coverage, and report
  types.
- Actionable structural validation errors.
- Canonical key identity preserving network, contract, durability, and typed
  key bytes.
- Deterministic reconciliation across declared, observed, and keeper sets.
- Independent TTL state and policy evaluation.
- Explicit incomplete-audit handling and documented CLI exit decisions.
- Synthetic fixtures and unit tests.

Exit criteria:

- Equality is stable across input order and base64 formatting.
- Required drift classifications are distinct.
- Missing event evidence never becomes proof that a key is absent.
- Unknown TTL never becomes healthy.
- Tests, typecheck, and build pass.

## Phase 2 — Live Stellar product core

Goal: turn the shared engine into a complete command-line audit against
testnet without adding a frontend.

Deliverables:

- Pinned current Stellar JavaScript SDK and verified RPC compatibility.
- Network and contract validation using real StrKey/XDR decoding.
- Rust Soroban demo contract with a versioned `#[contractevent]` key event.
- Bounded `getEvents` ingestion, pagination, cursor checkpoints, coverage
  accounting, and partial-history states.
- Batched `getLedgerEntries` TTL reads with per-batch error preservation.
- Thin CLI, JSON report export, and documented exit codes.
- Reproducible testnet seed/audit flow with contract ID, ledgers, and
  transaction evidence.

Build gate:

- A real testnet spike must verify sparse/empty event pages, bounded cursor
  exhaustion, provider retention, absent ledger-entry behavior, and inclusive
  TTL calculations before the adapter API is frozen.

Current status:

- Implemented and tested locally: StrKey/XDR validation, event decoding,
  bounded pagination, explicit coverage gaps, batched known-key TTL reads,
  report export, CLI exit decisions, and the instrumented Rust contract.
- Verified against public testnet without mutation: protocol 30, provider
  retention metadata, and a bounded sparse query returning an empty event page
  with a cursor. See `evidence/testnet/rpc-probe.json`.
- Built with Stellar CLI 30.1.0: optimized demo Wasm at
  `contracts/demo/artifacts/storage_key_demo.wasm`.
- Gate closed on 2026-12-20: the demo contract was deployed and seeded on
  testnet, three compatible events were ingested across two ledgers, existing
  known keys returned live TTLs, an unwritten known key remained explicitly
  unavailable, and the CLI exported the complete-coverage report.
- The live spike corrected an implementation assumption: a three-topic Stellar
  event requires a three-position RPC topic filter (`storage_key_v1`, `*`,
  `*`). Filtering only the first position returned no matches. A regression
  assertion now preserves the verified filter shape.
- The seeded audit intentionally returns exit code 3 because `DormantPolicy`
  was declared but never written, so its live state is unknown. This is the
  expected safe behavior, not a failed RPC query.

## Phase 3 — Web delivery and submission

Goal: make the proven audit workflow approachable and deployable.

Deliverables:

- React onboarding for network, RPC endpoint, contract, range, manifest, and
  keeper inventory.
- Audit summary, filters, per-key evidence, suggested actions, loading, empty,
  invalid, partial-history, CORS, and failed-RPC states.
- Browser-local configuration and audit state; no accounts or database.
- Static deployment with browser-direct HTTPS RPC access.
- Report download matching CLI output.
- Architecture, limitations, setup, CI example, demo script, public repository,
  deployment, and submission evidence.

Exit criteria:

- Web and CLI produce the same findings from the same evidence.
- A missing event is never presented as exhaustive safety.
- The deployed demo and clean-machine instructions are independently usable.
