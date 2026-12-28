# Testing status

| Capability | Status | Evidence |
|---|---|---|
| Audit-core automated tests | Yes — 7 passing | `npm test` on 2026-12-20 |
| Stellar-adapter automated tests | Yes — 6 passing | XDR identity, event decoding, pagination, retention gaps, omitted entry |
| CLI automated tests | Yes — 2 passing | Argument parsing and required-input behavior |
| Typecheck | Yes | `npm run typecheck` on 2026-12-20 |
| Production build | Yes | `npm run build` on 2026-12-20 |
| Rust contract unit test | Yes — 1 passing | Emitted event snapshot verifies topic/data shape |
| Optimized contract build | Yes | Stellar CLI 30.1.0; 2,561-byte Wasm; SHA-256 `37990a0321eafce63f3bc70c914bbe2c04298d4dbe7053caa0b4161ed0f824e7` |
| Public testnet RPC probe | Yes — read-only | `evidence/testnet/rpc-probe.json`; protocol, retention and sparse empty-page cursor captured |
| CLI | Yes — local | Live adapter, JSON report export and documented exit codes |
| Rust contract on testnet | Yes | Refreshed contract `CCM3MFCDKXAV67YEWH3BAD3EDXCLT74ZPLWY6SQFZIBD6XGVA6BIL3A3`; deployment and seed transactions in `evidence/testnet/deployment.json` |
| End-to-end live audit | Yes | Complete event-range coverage, 4 keys compared, live TTLs for existing keys, explicit unknown for unwritten key; `evidence/testnet/audit-report.json` |
| Web application | Yes, local | React console, seeded live audit, findings filters, and JSON export |
| Production deployment | Yes | [Hosted web app](https://nifemi0.github.io/key-atlas/) returned two actionable keys with complete event coverage on December 22, 2026. |
| External users | No | Developer demand remains a hypothesis |

This table is intentionally explicit about unfinished work. Synthetic fixtures
remain separate from the live testnet fixture. The live report intentionally
exits 3 because the unwritten `DormantPolicy` entry is unavailable; it is never
silently treated as healthy.
