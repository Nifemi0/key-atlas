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

The RPC behavior follows Stellar's
[`getHealth`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getHealth),
[`getEvents`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents),
[`getTransaction`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction)
and [`getLedgerEntries`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getLedgerEntries)
documentation.
