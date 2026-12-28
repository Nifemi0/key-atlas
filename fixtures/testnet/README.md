# Live testnet fixture

This fixture targets the refreshed public testnet contract deployed on 2026-12-28. It is
live data, not a synthetic fixture.

The manifest declares `Admin`, `Config`, and `DormantPolicy`. The separately
supplied keeper inventory intentionally contains only `Admin`, so `Config` is
an intended missing-in-keeper finding. The contract emitted compatible events
for `Admin`, `Config`, and `Balance(admin)`; `Balance(admin)` is intentionally
observed but undeclared, while `DormantPolicy` is intentionally declared but
unobserved and has no live ledger entry.

The audit range begins at ledger 6,479,158, where `initialize` emitted the
first compatible events. The range end is resolved once from the current RPC
ledger by the CLI. This does not make event evidence an exhaustive record of
all contract writes.
