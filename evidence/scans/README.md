# Mainnet contract scan evidence

These read-only scans were captured on December 28, 2026 using the public
Gateway.fm Stellar RPC. The addresses come from the projects' published
deployments. The capture ledger reflects the instance read. Individual
key reads can have a later checked ledger in the report.

| Deployment | Capture ledger | Results |
|---|---:|---|
| [Soroswap Factory](https://github.com/soroswap) | 66,233,253 | [4 instance fields](soroswap-factory.json), no matching events in 6,000 ledgers |
| [Blend Emitter](https://github.com/blend-capital/docs-v2/blob/main/mainnet-deployments.md) | 66,233,253 | [4 instance fields](blend-emitter.json), no matching events in 6,000 ledgers |
| [Blend Token](https://github.com/blend-capital/docs-v2/blob/main/mainnet-deployments.md) | 66,233,253 | [3 instance fields and 3 footprint keys](blend-token.json), with TTLs. The scan found 51 transactions and decoded 20 before the cap. |

Run the same query against the latest retained ledger window after installing
dependencies and building the workspaces. Use the `contractId` from any
report in place of `CONTRACT_ID`.

```sh
node apps/cli/dist/main.js scan --network mainnet --contract CONTRACT_ID --lookback 6000 --max-transactions 20
```

Ledger numbers, discovered keys and TTLs can change between runs. Transaction
hashes in the reports identify the envelopes that exposed the footprint keys.
Empty event results describe only the selected window and event filter. The
scanner uses no keeper inventory or retention policies.

## Blend Backstop v2.1 renewal

The [unedited Mainnet CLI report](backstop-renewal-2026-12-29.json) was captured
at `2026-12-29T10:33:08.603Z` using the public Gateway.fm Stellar RPC.
`BEmisData` has a `lastRenewal` at ledger 66,245,016 with a change from
67,016,322 to 67,039,896, an extension of 23,574 ledgers.
[Backstop transaction](https://stellar.expert/explorer/public/tx/60d56502e94bd1381a50d6f8d69dd4adf7009acf66e5d4e6d341d764926b3601)

The capture used these exact PowerShell commands from the repository root.
Use a different `--out` path when reproducing the scan to preserve this report.

```powershell
$txFile = Join-Path ([System.IO.Path]::GetTempPath()) ('key-atlas-backstop-' + [guid]::NewGuid().ToString('N') + '.txt')
Set-Content -LiteralPath $txFile -Value '60d56502e94bd1381a50d6f8d69dd4adf7009acf66e5d4e6d341d764926b3601'
node apps/cli/dist/main.js scan --network mainnet --contract CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ --lookback 1 --transactions-file $txFile --out evidence/scans/backstop-renewal-2026-12-29.json
```

The public RPC keeps about seven days of transaction history. This live lookup
is expected to stop working around January 5, 2027, depending on ledger cadence.
[Stellar RPC retention](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction)

The RPC behavior follows Stellar's
[`getHealth`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getHealth),
[`getEvents`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents),
[`getTransaction`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction)
and [`getLedgerEntries`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getLedgerEntries)
documentation.
