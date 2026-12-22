import type { LedgerRead, LivePolicyResult } from "./domain.js";

export function evaluateLivePolicy(
  read: LedgerRead | undefined,
  threshold: number | undefined,
): LivePolicyResult {
  if (read === undefined) {
    return { status: "unknown", reason: "No live ledger read was supplied." };
  }
  if (read.status !== "available") {
    return {
      status: "unknown",
      reason: `${read.status}: ${read.reason}`,
      ...(read.status === "unavailable"
        ? { checkedAtLedger: read.checkedAtLedger }
        : {}),
    };
  }

  const remainingLedgers = read.liveUntilLedger - read.checkedAtLedger;
  const evidence = {
    remainingLedgers,
    checkedAtLedger: read.checkedAtLedger,
    liveUntilLedger: read.liveUntilLedger,
    ...(threshold === undefined ? {} : { threshold }),
  };

  if (remainingLedgers < 0) {
    return {
      status: "not-live-at-read-ledger",
      ...evidence,
      reason: "The reported live-until ledger precedes the RPC read ledger.",
    };
  }
  if (threshold !== undefined && remainingLedgers <= threshold) {
    return { status: "below-threshold", ...evidence };
  }
  return { status: "healthy", ...evidence };
}
