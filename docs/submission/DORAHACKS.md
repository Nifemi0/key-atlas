# Key Atlas submission draft

Key Atlas is a read-only Soroban storage scanner for contract developers and keeper operators. Paste a Mainnet or Testnet contract ID to inspect its instance storage and discover keys in recent event-emitting transaction footprints. Results show remaining TTL, the ledger range actually scanned, and the transactions that exposed those keys. When successful transaction metadata records a TTL creation, renewal or restoration, the scanner shows the latest observed change and the operation or transaction source account.

Paste up to 20 known transaction hashes to inspect eventless extensions within RPC retention. The scanner can miss unused keys and TTL changes outside the transactions it inspects. A transaction source may be a user whose normal contract call renewed a key.

The advanced audit compares a versioned manifest, compatible contract events, and a supplied keeper inventory. The seeded Testnet example shows a critical Config key omitted from the inventory, a Balance key seen in events but absent from the manifest, and a declared DormantPolicy key with unknown live state. The CLI supports both scanner and audit, with JSON output and documented exit codes.

The [README](../../README.md) has a quickstart, the deployed Testnet contract, and transaction evidence. The [captured audit report](../../evidence/testnet/audit-report.json) documents the seeded run.

## Demo walkthrough

1. Open the hosted scanner and run Blend Backstop v2.1. The three example IDs come from [Blend's published Mainnet deployments](https://github.com/blend-capital/docs-v2/blob/main/mainnet-deployments.md#v21-mainnet-smart-contract-addresses).
2. Check the shared instance TTL and a persistent key. Expand a key to see its full XDR and follow its transaction link. Until about January 5, 2027, paste `60d56502e94bd1381a50d6f8d69dd4adf7009acf66e5d4e6d341d764926b3601` into **Transaction hashes** to reproduce the scan over public RPC, which keeps about seven days of transaction history. The metadata records a `BEmisData` renewal from ledger 67,016,322 to 67,039,896 and initial TTLs of 68,318,615 for `UserBalance` and `UEmisData`. [Saved scan](../../evidence/scans/backstop-renewal-2026-12-29.json) · [Backstop transaction](https://stellar.expert/explorer/public/tx/60d56502e94bd1381a50d6f8d69dd4adf7009acf66e5d4e6d341d764926b3601)
3. Change the event window, compare the actual scanned range and transaction count, and export a manifest to start an advanced audit.
4. Open **Advanced audit** and run the seeded Testnet audit or choose **View recorded audit** if the Testnet history has aged out. Inspect the Config finding and export the JSON report.

## Submission links

- Source repository: https://github.com/Nifemi0/key-atlas
- Hosted demo: https://nifemi0.github.io/key-atlas/
- Recorded demo and its exported JSON report: https://nifemi0.github.io/key-atlas/demo/
- Testnet contract: `CCM3MFCDKXAV67YEWH3BAD3EDXCLT74ZPLWY6SQFZIBD6XGVA6BIL3A3`. Seeded audit starts at ledger 6,479,158.

The [official DoraHacks rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) show a deadline of December 29, 2026 at 20:00 UTC (21:00 at UTC+1). Verified December 22, 2026.
