import { useRef, useState, type FormEvent } from "react";
import {
  SCAN_LIMITATION, SECONDS_PER_LEDGER_ESTIMATE, scanToManifest,
  type ContractScanReport, type ScanKey, type ScanNetwork,
} from "@soroban-key-auditor/audit-core";
import { SCAN_ENDPOINTS, scanContract, STORAGE_KEY_EVENT_SCHEMA } from "@soroban-key-auditor/stellar-adapter";

const STATUS: Record<ScanKey["status"], string> = {
  live: "Live",
  "expiring-soon": "Expiring soon",
  "archived-or-not-found": "Archived or not found",
  unknown: "Unknown",
};

function ttlLabel(key: ContractScanReport["instance"]) {
  if (key.remainingLedgers === undefined) return "—";
  const days = key.remainingLedgers * SECONDS_PER_LEDGER_ESTIMATE / 86_400;
  return `${key.remainingLedgers.toLocaleString()} ledgers · ≈ ${days.toFixed(2)} days`;
}

function ScanResults({ report }: { report: ContractScanReport }) {
  const { coverage, instance } = report;
  const exportable = report.keys.some((key) => key.durability !== "instance");
  function exportManifest() {
    const manifest = scanToManifest(report, STORAGE_KEY_EVENT_SCHEMA);
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(manifest, null, 2)}\n`], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `key-atlas-manifest-${report.contractId.slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="scan-results">
      <h2>Scan results</h2>
      <p className="scan-contract-id">{report.network === "mainnet" ? "Mainnet" : "Testnet"} · {report.contractId}</p>
      <p><strong>Contract instance:</strong> {STATUS[instance.status]} · {ttlLabel(instance)}
        {instance.checkedAtLedger !== undefined && ` · checked at ledger ${instance.checkedAtLedger.toLocaleString()}`}
        {instance.reason && ` · ${instance.reason}`}
      </p>
      <p><strong>Event window:</strong> {coverage.startLedger.toLocaleString()}–{coverage.endLedger.toLocaleString()}
        {" · "}{coverage.ledgersScanned.toLocaleString()} ledgers fully scanned
        {" · "}{coverage.transactionsFound} transactions found · {coverage.transactionsDecoded} decoded
        {" · "}{coverage.capHit ? "Scan cap reached" : "Within scan caps"}
      </p>
      {coverage.notes.length > 0 && <details open><summary>Coverage notes</summary>
        <ul>{coverage.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
      </details>}
      {report.keys.length === 0 ? <p>No storage keys were returned by these sources in this scan.</p> : (
        <div className="scan-table" tabIndex={0} aria-label="Discovered storage keys">
          <table>
            <thead><tr><th scope="col">Key</th><th scope="col">Durability</th><th scope="col">State</th><th scope="col">Remaining TTL</th><th scope="col">Last seen</th></tr></thead>
            <tbody>{report.keys.map((key) => (
              <tr key={`${key.durability}:${key.keyScValXdr}`}>
                <th scope="row"><details><summary>{key.name}</summary><code>{key.keyScValXdr}</code></details></th>
                <td>{key.durability}</td>
                <td>{STATUS[key.status]}{key.reason && <small>{key.reason}</small>}</td>
                <td>{ttlLabel(key)}{key.checkedAtLedger !== undefined && <small>Checked at {key.checkedAtLedger.toLocaleString()}</small>}</td>
                <td>{key.lastSeen
                  ? <a href={`https://stellar.expert/explorer/${report.network === "mainnet" ? "public" : "testnet"}/tx/${key.lastSeen.transactionHash}`} target="_blank" rel="noreferrer">Ledger {key.lastSeen.ledger.toLocaleString()}</a>
                  : key.source === "instance" ? "Instance storage" : "Supplied key"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <p>Short TTLs are normal for temporary storage. Day estimates use five seconds per ledger.</p>
      <button className="primary-button" type="button" disabled={!exportable} onClick={exportManifest}>Export as manifest</button>
      <p>Review retention policies before importing the manifest into the <a href="#configure">advanced audit</a>. Instance fields share one TTL and are excluded from manifest export.</p>
    </div>
  );
}

export default function ScanConsole() {
  const [network, setNetwork] = useState<ScanNetwork>("testnet");
  const [rpcUrl, setRpcUrl] = useState<string>(SCAN_ENDPOINTS.testnet);
  const [contractId, setContractId] = useState("");
  const [extraKeys, setExtraKeys] = useState("");
  const [lookback, setLookback] = useState("6000");
  const [report, setReport] = useState<ContractScanReport>();
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setRunning(true); setError(""); setReport(undefined); setProgress("Preparing scan…");
    try {
      const result = await scanContract({
        contractId: contractId.trim(), network, rpcUrl: rpcUrl.trim(),
        extraKeys, lookback: Number(lookback), signal: abort.signal,
        onProgress: (label) => { if (!abort.signal.aborted) setProgress(label); },
      });
      if (!abort.signal.aborted) setReport(result);
      setProgress(abort.signal.aborted ? "Scan canceled." : "Scan finished.");
    } catch (cause) {
      setProgress(abort.signal.aborted ? "Scan canceled." : "");
      if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      controller.current = null;
      setRunning(false);
    }
  }

  return (
    <section className="scan-section" id="scan" aria-labelledby="scan-heading">
      <div className="console-intro">
        <span className="section-label">Soroban storage</span>
        <h1 id="scan-heading">Scan any contract</h1>
        <p>{SCAN_LIMITATION}</p>
        <p><a href="#configure">Open advanced manifest and keeper audit</a></p>
      </div>
      <form className="console-card scan-form" onSubmit={run}>
        <label>Contract ID<input value={contractId} required disabled={running} onChange={(event) => setContractId(event.target.value)} placeholder="C…" spellCheck={false} /></label>
        <label>Network<select value={network} disabled={running} onChange={(event) => {
          const selected = event.target.value as ScanNetwork;
          setNetwork(selected);
          setRpcUrl(SCAN_ENDPOINTS[selected]);
        }}><option value="testnet">Testnet</option><option value="mainnet">Mainnet</option></select></label>
        <details>
          <summary>Scan window, RPC endpoint and extra keys</summary>
          <label>Recent ledgers<input inputMode="numeric" value={lookback} disabled={running} onChange={(event) => setLookback(event.target.value)} /></label>
          <small>Enter 1 to 9,000 ledgers. The window starts within the RPC's retained history.</small>
          <label>RPC endpoint<input inputMode="url" disabled={running} value={rpcUrl} onChange={(event) => setRpcUrl(event.target.value)} /></label>
          <small>If the public RPC is unavailable, use an HTTPS endpoint that allows requests from this site.</small>
          <label>Extra keys<textarea value={extraKeys} disabled={running} onChange={(event) => setExtraKeys(event.target.value)} rows={3} placeholder="persistent symbol:Admin" spellCheck={false} /></label>
          <small>Enter one key per line. Start with persistent or temporary, then enter its base64 ScVal XDR or symbol:NAME.</small>
        </details>
        <div className="scan-actions">
          <button type="submit" disabled={running} className="primary-button">Scan contract</button>
          {running && <button type="button" className="primary-button" onClick={() => controller.current?.abort()}>Cancel</button>}
        </div>
        <p role="status">{progress}</p>
        {error && <p className="error-panel" role="alert">{error} Check the contract ID, network and RPC endpoint.</p>}
      </form>
      {report && <ScanResults report={report} />}
    </section>
  );
}
