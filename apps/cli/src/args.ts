export interface CliOptions {
  manifestPath: string;
  keeperPath: string;
  rpcUrl: string;
  startLedger: number;
  endLedgerExclusive?: number;
  outputPath: string;
  allowHttp: boolean;
}

export class CliUsageError extends Error {}

const HELP = `Usage:
  soroban-key-auditor audit \\
    --manifest <manifest.json> \\
    --keeper <keeper-inventory.json> \\
    --rpc-url <https://...> \\
    --start-ledger <number> \\
    [--end-ledger <exclusive-number|latest>] \\
    --out <report.json> [--allow-http]

The end ledger is exclusive. Omitting it or passing latest freezes the audit at
the RPC's latest closed ledger when the run begins.`;

export function usage(): string {
  return HELP;
}

export function parseArgs(argv: string[]): CliOptions {
  const args = argv[0] === "audit" ? argv.slice(1) : argv;
  if (args.includes("--help") || args.includes("-h")) throw new CliUsageError(HELP);
  const values = new Map<string, string>();
  let allowHttp = false;
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index]!;
    if (token === "--allow-http") {
      allowHttp = true;
      continue;
    }
    if (!token.startsWith("--")) throw new CliUsageError(`Unexpected argument ${token}\n\n${HELP}`);
    const value = args[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new CliUsageError(`Missing value for ${token}\n\n${HELP}`);
    }
    values.set(token, value);
    index += 1;
  }

  const required = (name: string): string => {
    const value = values.get(name);
    if (value === undefined) throw new CliUsageError(`Missing ${name}\n\n${HELP}`);
    return value;
  };
  const startLedger = Number(required("--start-ledger"));
  if (!Number.isSafeInteger(startLedger) || startLedger < 1) {
    throw new CliUsageError("--start-ledger must be a positive integer");
  }
  const rawEnd = values.get("--end-ledger");
  const endLedgerExclusive =
    rawEnd === undefined || rawEnd === "latest" ? undefined : Number(rawEnd);
  if (
    endLedgerExclusive !== undefined &&
    (!Number.isSafeInteger(endLedgerExclusive) || endLedgerExclusive <= startLedger)
  ) {
    throw new CliUsageError("--end-ledger must be an integer greater than --start-ledger");
  }

  return {
    manifestPath: required("--manifest"),
    keeperPath: required("--keeper"),
    rpcUrl: required("--rpc-url"),
    startLedger,
    ...(endLedgerExclusive === undefined ? {} : { endLedgerExclusive }),
    outputPath: required("--out"),
    allowHttp,
  };
}
