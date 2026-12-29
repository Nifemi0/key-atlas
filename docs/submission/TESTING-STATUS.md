# Testing status

| Capability | Status | Evidence |
|---|---|---|
| Audit-core automated tests | 9 passing | Audit findings, TTL policies, scanner expiry summary |
| Stellar-adapter automated tests | 28 passing | XDR and fee-bump decoding, network detection, newest-first pagination, retained-range retry, RPC error handling |
| CLI automated tests | Yes — 2 passing | Argument parsing and required-input behavior |
| Web automated tests | 2 passing | Result summary and recorded report loading |
| Typecheck | Passed | `npm run typecheck` on 2026-12-29 |
| Production build | Passed | `npm ci` and `npm run build` from a fresh clone on 2026-12-29 |
| Rust contract unit test | Yes — 1 passing | Emitted event snapshot verifies topic/data shape |
| Optimized contract build | Yes | Stellar CLI 30.1.0; 2,561-byte Wasm; SHA-256 `37990a0321eafce63f3bc70c914bbe2c04298d4dbe7053caa0b4161ed0f824e7` |
| Public testnet RPC probe | Yes — read-only | `evidence/testnet/rpc-probe.json`; protocol, retention and sparse empty-page cursor captured |
| CLI | Verified locally | Live audit and scanner JSON exports and documented exit codes |
| Contract scanner | Verified against public Mainnet RPC | Blend Backstop v2.1, Blend Token, and Comet v1.1 returned persistent keys. Coverage reports completed ledger ranges and transaction caps. |
| Rust contract on testnet | Yes | Refreshed contract `CCM3MFCDKXAV67YEWH3BAD3EDXCLT74ZPLWY6SQFZIBD6XGVA6BIL3A3`; deployment and seed transactions in `evidence/testnet/deployment.json` |
| End-to-end live audit | Yes | Complete event-range coverage, 4 keys compared, live TTLs for existing keys, explicit unknown for unwritten key; `evidence/testnet/audit-report.json` |
| Web application | Deployed | Browser scanner, live and recorded advanced audits, findings filters, and JSON export |
| Production deployment | GitHub Pages | [Hosted scanner and audit console](https://nifemi0.github.io/key-atlas/) and [recorded walkthrough](https://nifemi0.github.io/key-atlas/demo/) |
| External users | No | Developer demand remains a hypothesis |

This table is intentionally explicit about unfinished work. Synthetic fixtures
remain separate from the live testnet fixture. The live report intentionally
exits 3 because the unwritten `DormantPolicy` entry is unavailable; it is never
silently treated as healthy.
