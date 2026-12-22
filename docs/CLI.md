# Command-line audit

The Phase 2 CLI performs a read-only audit. It never signs or submits a
transaction.

```bash
npm run build
node apps/cli/dist/main.js audit \
  --manifest fixtures/testnet/manifest.json \
  --keeper fixtures/testnet/keeper-inventory.json \
  --rpc-url https://soroban-testnet.stellar.org \
  --start-ledger 6351628 \
  --end-ledger latest \
  --out evidence/testnet/audit-report.json
```

Run the executable directly in CI when the exact exit code matters. The
`npm run audit -- ...` convenience wrapper runs the same command, but some npm
versions collapse nonzero lifecycle statuses to a generic process failure.

`--end-ledger` is exclusive. `latest` is resolved once at the start of the
audit. Arbitrary HTTP endpoints are rejected unless `--allow-http` is supplied,
which is intended only for local development.

Exit codes:

| Code | Meaning |
|---:|---|
| 0 | Complete audit with no configured policy failures |
| 1 | Complete audit with policy failures |
| 2 | Invalid input or command usage |
| 3 | Incomplete audit evidence |
| 4 | Unexpected internal or RPC failure before a report could be produced |

The checked-in seeded example intentionally exits 3. `DormantPolicy` is known
to the manifest but was never written, so the RPC correctly omits the ledger
entry and the audit preserves that state as unknown/incomplete.
