# Key Atlas submission draft

Key Atlas is a read-only Soroban storage-key inventory auditor for contract developers and keeper operators. It compares a versioned expected-key manifest, compatible Testnet events, and a separately supplied keeper inventory. It flags drift and reports remaining TTL for known keys when live evidence is available.

The seeded Testnet audit shows a critical Config key omitted from the keeper inventory, a Balance key seen in events but absent from the manifest, and a declared DormantPolicy key with unknown live state. Developers get per-key evidence, recommended next steps, and a JSON report. The CLI runs the same audit with exit codes suitable for CI.

The [README](../../README.md) has a quickstart, the deployed Testnet contract, and transaction evidence. The [captured audit report](../../evidence/testnet/audit-report.json) documents the seeded run.

## Demo walkthrough

1. Open the hosted page and show how the manifest, events, and keeper inventory feed the audit.
2. Open the audit console, show the seeded sources, and run the live Testnet audit.
3. Open Config and point to the required retention policy and the missing keeper entry. Show the undeclared observed key and the explicit unknown state for DormantPolicy.
4. Export the JSON report and point reviewers to the CLI instructions for CI.

## Submission links

- Source repository: https://github.com/Nifemi0/key-atlas
- Hosted demo: https://nifemi0.github.io/key-atlas/
- Recorded demo and its exported JSON report: https://nifemi0.github.io/key-atlas/demo/
- Testnet contract: `CCM3MFCDKXAV67YEWH3BAD3EDXCLT74ZPLWY6SQFZIBD6XGVA6BIL3A3`. Seeded audit starts at ledger 6,479,158.

The [official DoraHacks rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) show a deadline of December 29, 2026 at 20:00 UTC (21:00 at UTC+1). Verified December 22, 2026.
