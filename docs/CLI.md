# Command-line audit

The CLI reads Stellar RPC for manifest audits and contract scans.

```bash
npm run build
node apps/cli/dist/main.js audit \
  --manifest fixtures/testnet/manifest.json \
  --keeper fixtures/testnet/keeper-inventory.json \
  --rpc-url https://soroban-testnet.stellar.org \
  --start-ledger 6479158 \
  --end-ledger latest \
  --out outputs/key-atlas-live-audit.json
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

## Scan a contract

```sh
node apps/cli/dist/main.js scan --contract CD25MNVTZDL4Y3XBCPCJXGXATV5WUHHOWMYFF4YBEGU5FCPGMYTVG5JY --network mainnet --lookback 6000 --max-transactions 20 --out outputs/blend-scan.json --manifest-out outputs/blend-manifest.json
```

Mainnet is the scanner default. Use `--network testnet` for Testnet and
`--rpc-url` to choose an HTTPS endpoint. The scanner
checks the endpoint's network passphrase. The public Mainnet default supports
cross-origin browser requests and may throttle or be unavailable.

The scanner reads the live instance and looks for matching storage keys in
the footprints of transactions that emitted contract events. The scanner
requires no custom topics. It reports the range actually scanned and any RPC
or cap limits it encountered. A live RPC can omit archived or missing
entries, including the contract instance. Each live TTL is relative to the
ledger returned with that entry. Instance storage fields share their
instance's TTL.

By default, the CLI requests 2,000 recent ledgers and decodes at most 30
transactions. Pass a positive ledger count or `--lookback retained` to request
the full history held by the RPC. The scanner divides the effective window
into queries of at most 8,640 ledgers, newest chunk first. It selects the
newest transactions from fully scanned chunks up to the cap and reports the
fully scanned ledger range.
The transaction cap can be 1–100. The scan also caps cursor requests at 20
and checks at most 500 distinct
addressable keys. Supply additional keys using `--extra-keys-file`. Each line
contains `persistent` or `temporary` followed by a base64 ScVal XDR or a
literal such as `symbol:Admin`. Press Ctrl+C to cancel.

### Renewal evidence

The scan JSON includes `lastRenewal` when V3 or V4 metadata from a successful
transaction proves a TTL change for a known contract key or the shared instance.
The report labels it `renewed`, `created`, or `restored` and records the old
and new live-until ledger, transaction hash, application order, and source account.
The old ledger is `null` when the metadata does not report a prior TTL.
Unchanged TTLs are excluded. The account is the operation source when set or
the transaction source otherwise. For a fee bump, the fallback is the inner
transaction source. A contract can renew keys during a user's normal
transaction, so the source account alone cannot identify a keeper.
The scanner reuses the metadata from its existing transaction reads.

Use `--transactions-file PATH` to inspect up to 20 transaction hashes, one
per line. This can include `ExtendFootprintTTL` transactions that emitted no
events, within the RPC's retained transaction history. A supplied hash that
also appears in the event scan is fetched once. Results from these transactions
are marked `supplied-transaction`, and the JSON reports the outcome for each
submitted hash separately from the event-window coverage.

Without `--out`, JSON goes to stdout and progress goes to stderr. Exit 0
means the scan finished within its bounds. Exit 3 means some evidence was
incomplete, a cap was reached, a supplied hash could not be inspected for
the contract, or the instance was found on the other network.
Exit 2 means invalid input or usage,
exit 4 means startup failed, and exit 130 means canceled.

`--manifest-out` exports individually addressable keys as informational
entries with no keeper requirement. Review the keys and assign retention
policies before use. Instance fields are excluded because they share the
instance entry. Run the advanced audit with your own keeper inventory and
compatible key events for undeclared-key findings. See the
[captured Mainnet scans](../evidence/scans/README.md).
