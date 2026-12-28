#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  validateKeeperInventory,
  validateManifest,
  type ValidationIssue,
} from "@soroban-key-auditor/audit-core";
import {
  runLiveAudit,
  StellarKeyError,
} from "@soroban-key-auditor/stellar-adapter";
import { CliUsageError, parseArgs } from "./args.js";
import { runScanCommand } from "./scan.js";

function formatIssues(kind: string, issues: ValidationIssue[]): string {
  return [
    `${kind} validation failed:`,
    ...issues.map((issue) => `  ${issue.path}: ${issue.message}`),
  ].join("\n");
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new CliUsageError(
      `Could not read JSON from ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args[0] === "scan") return runScanCommand(args.slice(1));
  const options = parseArgs(args);
  const manifestResult = validateManifest(await readJson(options.manifestPath));
  if (!manifestResult.ok) {
    throw new CliUsageError(formatIssues("Manifest", manifestResult.issues));
  }
  const keeperResult = validateKeeperInventory(await readJson(options.keeperPath));
  if (!keeperResult.ok) {
    throw new CliUsageError(formatIssues("Keeper inventory", keeperResult.issues));
  }

  const report = await runLiveAudit({
    rpcUrl: options.rpcUrl,
    manifest: manifestResult.value,
    keeperInventory: keeperResult.value,
    startLedger: options.startLedger,
    ...(options.endLedgerExclusive === undefined
      ? {}
      : { endLedgerExclusive: options.endLedgerExclusive }),
    allowHttp: options.allowHttp,
  });
  const outputPath = resolve(options.outputPath);
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  const counts = report.findings.reduce<Record<string, number>>((result, finding) => {
    result[finding.severity] = (result[finding.severity] ?? 0) + 1;
    return result;
  }, {});
  console.log(`Audit coverage: ${report.coverage.status}`);
  console.log(`Keys compared: ${report.keyResults.length}`);
  console.log(`Findings: ${JSON.stringify(counts)}`);
  console.log(`Report: ${outputPath}`);
  console.log(`Exit ${report.exitDecision.code}: ${report.exitDecision.reason}`);
  return report.exitDecision.code;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    if (error instanceof CliUsageError || error instanceof StellarKeyError) {
      console.error(error.message);
      process.exitCode = 2;
      return;
    }
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exitCode = 4;
  });
