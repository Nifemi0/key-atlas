import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { scanToManifest } from "@soroban-key-auditor/audit-core";
import { scanContract, STORAGE_KEY_EVENT_SCHEMA } from "@soroban-key-auditor/stellar-adapter";
import { CliUsageError } from "./args.js";

const HELP = "npm run audit -- scan --contract CONTRACT_ID [--network mainnet|testnet] [--rpc-url HTTPS_URL] [--lookback 2000|retained] [--max-transactions 30] [--extra-keys-file PATH] [--transactions-file PATH] [--out PATH] [--manifest-out PATH]";

async function saveJson(path: string, data: unknown) {
  const output = resolve(path);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export async function runScanCommand(args: string[]): Promise<number> {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      options: {
        help: { type: "boolean" }, contract: { type: "string" },
        network: { type: "string", default: "mainnet" }, "rpc-url": { type: "string" },
        lookback: { type: "string", default: "2000" }, "max-transactions": { type: "string", default: "30" },
        "extra-keys-file": { type: "string" }, "transactions-file": { type: "string" },
        out: { type: "string" }, "manifest-out": { type: "string" },
      },
    }));
  } catch (error) {
    throw new CliUsageError(`${String(error)}\n${HELP}`);
  }
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  if (!values.contract || (values.network !== "testnet" && values.network !== "mainnet")) throw new CliUsageError(HELP);
  if (values.out && values["manifest-out"] && resolve(values.out) === resolve(values["manifest-out"])) {
    throw new CliUsageError("Use different paths for the scan report and manifest.");
  }
  const abort = new AbortController();
  const cancel = () => abort.abort();
  process.once("SIGINT", cancel);
  try {
    const report = await scanContract({
      contractId: values.contract, network: values.network,
      lookback: values.lookback === "retained" ? "retained" : Number(values.lookback),
      transactionCap: Number(values["max-transactions"]),
      ...(values["rpc-url"] ? { rpcUrl: values["rpc-url"] } : {}),
      ...(values["extra-keys-file"] ? { extraKeys: await readFile(values["extra-keys-file"], "utf8") } : {}),
      ...(values["transactions-file"] ? { suppliedTransactionHashes: await readFile(values["transactions-file"], "utf8") } : {}),
      signal: abort.signal,
      onProgress: (label) => console.error(label),
    });
    if (values.out) await saveJson(values.out, report);
    else console.log(JSON.stringify(report, null, 2));
    if (report.alternateNetwork) {
      console.error(`The contract instance was found on ${report.alternateNetwork.network}. Rerun with --network ${report.alternateNetwork.network}.`);
      return 3;
    }
    if (values["manifest-out"]) await saveJson(values["manifest-out"], scanToManifest(report, STORAGE_KEY_EVENT_SCHEMA));
    return report.coverage.notes.length || report.instance.status === "unknown" ||
      report.coverage.transactionsWithoutRenewalMetadata ||
      report.suppliedTransactions?.some(({ status }) => status !== "inspected") ? 3 : 0;
  } catch (error) {
    if (abort.signal.aborted) return 130;
    throw error;
  } finally {
    process.removeListener("SIGINT", cancel);
  }
}
