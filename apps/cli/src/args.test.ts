import { describe, expect, it } from "vitest";
import { CliUsageError, parseArgs } from "./args.js";

describe("CLI arguments", () => {
  it("parses latest as an unresolved end ledger", () => {
    expect(
      parseArgs([
        "audit",
        "--manifest",
        "manifest.json",
        "--keeper",
        "keeper.json",
        "--rpc-url",
        "https://example.test",
        "--start-ledger",
        "100",
        "--end-ledger",
        "latest",
        "--out",
        "report.json",
      ]),
    ).toMatchObject({ startLedger: 100, outputPath: "report.json" });
  });

  it("rejects a non-increasing range", () => {
    expect(() =>
      parseArgs([
        "--manifest",
        "manifest.json",
        "--keeper",
        "keeper.json",
        "--rpc-url",
        "https://example.test",
        "--start-ledger",
        "100",
        "--end-ledger",
        "100",
        "--out",
        "report.json",
      ]),
    ).toThrow(CliUsageError);
  });
});
