import { expect, it } from "vitest";
import { daysToLedgers, summarizeScan, type ScanKey } from "./scan.js";

function entry(name: string, durability: ScanKey["durability"], days?: number): ScanKey {
  return {
    name, durability, keyScValXdr: name,
    source: durability === "instance" ? "instance" : "footprint",
    status: days === undefined ? "archived-or-not-found" : "live",
    ...(days === undefined ? {} : { remainingLedgers: daysToLedgers(days) }),
  };
}

it("counts the instance TTL once and excludes temporary TTLs from all expiry metrics", () => {
  const result = summarizeScan({
    instance: { status: "live", remainingLedgers: daysToLedgers(7) },
    keys: [
      entry("first field", "instance", 7),
      entry("second field", "instance", 7),
      entry("persistent in month", "persistent", 30),
      entry("persistent later", "persistent", 31),
      entry("temporary soon", "temporary", 0.25),
      entry("missing", "persistent"),
    ],
  });
  expect(result).toEqual({
    keysFound: 6, soonestExpiryLedgers: daysToLedgers(7), within7Days: 1, within30Days: 2, archivedOrNotFound: 1,
  });
});

it("does not turn an unknown TTL into an expiry", () => {
  expect(summarizeScan({ instance: { status: "unknown" }, keys: [] })).toMatchObject({
    soonestExpiryLedgers: undefined, within7Days: 0, within30Days: 0, archivedOrNotFound: 0,
  });
});
