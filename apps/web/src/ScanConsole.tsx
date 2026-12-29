import { useRef, useState, type FormEvent } from "react";
import {
  SCAN_LIMITATION, daysToLedgers, scanToManifest, summarizeScan,
  type ContractScanReport, type ScanKey, type ScanLookback, type ScanNetwork, type ScanRenewal,
} from "@soroban-key-auditor/audit-core";
import { SCAN_ENDPOINTS, scanContract, scanErrorMessage, STORAGE_KEY_EVENT_SCHEMA } from "@soroban-key-auditor/stellar-adapter";

const STATUS: Record<ScanKey["status"], string> = {
  live: "Live",
  "expiring-soon": "Expiring soon",
  "archived-or-not-found": "Archived or not found",
  unknown: "Unknown",
};

const NETWORK_NAME = { mainnet: "Mainnet", testnet: "Testnet" } as const;
const WEB_TRANSACTION_CAP = 50;
const EXAMPLES = [
  ["Blend Backstop v2.1", "CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ"],
  ["Blend Token", "CD25MNVTZDL4Y3XBCPCJXGXATV5WUHHOWMYFF4YBEGU5FCPGMYTVG5JY"],
  ["Comet v1.1", "CASYAKK3SHDN6S2E6IUOBVRXT3KKPVQCVQO4GNBDTVE6XZQQMW4UMIHE"],
] as const;
const WINDOWS = [
  ["About 12 hours", daysToLedgers(0.5)],
  ["About 1 day", daysToLedgers(1)],
  ["About 3 days", daysToLedgers(3)],
  ["All retained history", "retained"],
] as const;

function ttlLabel(key: ContractScanReport["instance"]) {
  if (key.remainingLedgers === undefined) return "—";
  const days = key.remainingLedgers / daysToLedgers(1);
  return `${key.remainingLedgers.toLocaleString()} ledgers · ≈ ${days.toFixed(2)} days`;
}

function TransactionLink({ network, hash, ledger }: { network: ScanNetwork; hash: string; ledger: number }) {
  return <a href={`https://stellar.expert/explorer/${network === "mainnet" ? "public" : "testnet"}/tx/${hash}`}
    target="_blank" rel="noreferrer">Ledger {ledger.toLocaleString()}</a>;
}

function RenewalEvidence({ renewal, network }: { renewal: ScanRenewal | undefined; network: ScanNetwork }) {
  if (!renewal) return <>None seen in scanned transactions</>;
  const { kind, ledger, source, sourceAccount, oldLiveUntilLedger, newLiveUntilLedger, transactionHash } = renewal;
  return <>
    <strong>{kind[0]?.toUpperCase()}{kind.slice(1)}</strong>{" · "}
    <span title={sourceAccount}>{sourceAccount.slice(0, 6)}…{sourceAccount.slice(-4)}</span>
    <small>{oldLiveUntilLedger !== null
      ? `+${(newLiveUntilLedger - oldLiveUntilLedger).toLocaleString()} ledgers · ${oldLiveUntilLedger.toLocaleString()} → ${newLiveUntilLedger.toLocaleString()}`
      : kind === "created"
        ? `Initial TTL ${(newLiveUntilLedger - ledger).toLocaleString()} ledgers · live until ${newLiveUntilLedger.toLocaleString()}`
        : `Live until ${newLiveUntilLedger.toLocaleString()} · previous TTL unreported`}</small>
    <TransactionLink network={network} hash={transactionHash} ledger={ledger} />
    {source === "supplied-transaction" && <small>Supplied transaction</small>}
  </>;
}

function ScanResults({ report, onSwitch }: {
  report: ContractScanReport;
  onSwitch: (network: ScanNetwork, contractId: string) => void;
}) {
  const { coverage, instance } = report;
  const [shareStatus, setShareStatus] = useState("");
  const [shareLink, setShareLink] = useState("");
  const fields = report.keys.filter((key) => key.durability === "instance");
  const dataKeys = report.keys.filter((key) => key.durability !== "instance");
  const scanSummary = summarizeScan(report);
  const exportable = report.keys.some((key) => key.durability !== "instance");
  const instanceRow: ScanKey = {
    ...instance, name: "Contract instance", keyScValXdr: "", durability: "instance", source: "instance",
  };
  const rows = [...dataKeys, instanceRow].sort((a, b) =>
    (a.liveUntilLedger ?? Infinity) - (b.liveUntilLedger ?? Infinity));
  const start = coverage.scannedFromLedger ?? coverage.startLedger;
  const alternate = report.alternateNetwork;
  function exportManifest() {
    const manifest = scanToManifest(report, STORAGE_KEY_EVENT_SCHEMA);
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(manifest, null, 2)}\n`], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `key-atlas-manifest-${report.contractId.slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyLink() {
    const link = new URL(window.location.pathname, window.location.origin);
    link.search = new URLSearchParams({ network: report.network, contract: report.contractId }).toString();
    try {
      await navigator.clipboard.writeText(link.href);
      setShareStatus("Scan link copied.");
    } catch {
      setShareLink(link.href);
      setShareStatus("Copy the link from the field.");
    }
  }

  return (
    <div className="scan-results" id="scan-results">
      <h2>Scan results</h2>
      <p className="scan-contract-id">{NETWORK_NAME[report.network]} · {report.contractId}</p>
      {alternate && <div className="scan-switch">
        <p>The <strong>{NETWORK_NAME[report.network]}</strong> RPC did not return this instance. It was found on <strong>{NETWORK_NAME[alternate.network]}</strong> at ledger {alternate.checkedAtLedger.toLocaleString()}.</p>
        <button className="primary-button" type="button" onClick={() => onSwitch(alternate.network, report.contractId)}>Scan on {NETWORK_NAME[alternate.network]}</button>
      </div>}
      {report.alternateNetworkCheckFailed && <p>The other network’s RPC could not be checked.</p>}
      <p><strong>Event window:</strong> {coverage.startLedger.toLocaleString()}–{coverage.endLedger.toLocaleString()}
      </p>
      <p><strong>Fully scanned:</strong> {coverage.ledgersScanned
        ? `${start.toLocaleString()}–${coverage.scannedThroughLedger.toLocaleString()} (${coverage.ledgersScanned.toLocaleString()} ledgers)`
        : "No complete ledgers"}
        {" · "}{coverage.transactionsFound} transactions found · {coverage.transactionsDecoded} decoded
        {coverage.capHit && " · Scan cap reached"}
      </p>
      {coverage.notes.length > 0 && <details open><summary>Coverage notes</summary>
        <ul>{coverage.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
      </details>}
      {coverage.transactionsWithoutRenewalMetadata !== undefined &&
        <p>Supported renewal metadata was unavailable for {coverage.transactionsWithoutRenewalMetadata.toLocaleString()} successful transactions.</p>}
      {report.suppliedTransactions?.length ? <details open><summary>Supplied transactions</summary>
        <ul>{report.suppliedTransactions.map(({ hash, detail }) => <li key={hash}><code>{hash}</code> · {detail}</li>)}</ul>
      </details> : null}
      {!alternate && <>
        <dl className="scan-summary" aria-label="Scan summary">
          <div><dt>Keys found</dt><dd>{scanSummary.keysFound.toLocaleString()}</dd></div>
          <div><dt>Soonest expiry</dt><dd>{scanSummary.soonestExpiryLedgers === undefined
            ? "Unknown" : `≈ ${(scanSummary.soonestExpiryLedgers / daysToLedgers(1)).toFixed(2)} days`}</dd></div>
          <div><dt>Within 7 days</dt><dd>{scanSummary.within7Days.toLocaleString()}</dd></div>
          <div><dt>Within 30 days</dt><dd>{scanSummary.within30Days.toLocaleString()}</dd></div>
          <div><dt>Archived or not found</dt><dd>{scanSummary.archivedOrNotFound.toLocaleString()}</dd></div>
        </dl>
        <p>Expiry counts include known TTLs for persistent entries and the shared contract instance. They overlap. Day estimates use five seconds per ledger, and short TTLs are normal for temporary storage.</p>
        <p>Renewal evidence covers successful transactions we inspected. The source account may be a user whose transaction extended TTL during normal contract use.</p>
        <div className="scan-table" tabIndex={0} aria-label="Discovered storage keys">
          <table role="table">
            <thead><tr><th scope="col">Key</th><th scope="col">Durability</th><th scope="col">State</th><th scope="col">Remaining TTL</th><th scope="col">Last seen</th><th scope="col">Last renewal seen</th></tr></thead>
            <tbody role="rowgroup">{rows.map((key) => (
              <tr key={`${key.durability}:${key.keyScValXdr}`} role="row">
                <th scope="row" role="rowheader">{key.durability === "instance" ? fields.length > 0
                  ? <details><summary>Contract instance · {fields.length} {fields.length === 1 ? "field" : "fields"}</summary>
                    <ul>{fields.map((field) => <li key={field.keyScValXdr}><strong>{field.name}</strong> <code>{field.keyScValXdr}</code></li>)}</ul>
                  </details> : key.name
                  : <details><summary>{key.name}</summary><code>{key.keyScValXdr}</code></details>}</th>
                <td role="cell" data-label="Durability">{key.durability}</td>
                <td role="cell" data-label="State">{STATUS[key.status]}{key.reason && <small>{key.reason}</small>}</td>
                <td role="cell" data-label="Remaining TTL">{ttlLabel(key)}{key.checkedAtLedger !== undefined && <small>Checked at {key.checkedAtLedger.toLocaleString()}</small>}</td>
                <td role="cell" data-label="Last seen">{key.lastSeen
                  ? <TransactionLink network={report.network} hash={key.lastSeen.transactionHash} ledger={key.lastSeen.ledger} />
                  : key.source === "instance" ? "Instance storage" : "Supplied key"}
                  {key.source === "supplied-transaction" && <small>Supplied transaction</small>}</td>
                <td role="cell" data-label="Last renewal seen"><RenewalEvidence renewal={key.lastRenewal} network={report.network} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="scan-actions">
          <button className="primary-button" type="button" disabled={!exportable} onClick={exportManifest}>Export as manifest</button>
          <button className="secondary-button scan-secondary" type="button" onClick={() => void copyLink()}>Copy scan link</button>
        </div>
        <span role="status">{shareStatus}</span>
        {shareLink && <label className="scan-share">Scan link<input readOnly value={shareLink} onFocus={(event) => event.currentTarget.select()} /></label>}
        <p>Review retention policies before importing the manifest into the <a href="#configure">advanced audit</a>. Instance fields share one TTL and are excluded from manifest export.</p>
      </>}
    </div>
  );
}

export default function ScanConsole() {
  const [initial] = useState(() => new URLSearchParams(window.location.search));
  const [network, setNetwork] = useState<ScanNetwork>(() => initial.get("network") === "testnet" ? "testnet" : "mainnet");
  const [rpcUrl, setRpcUrl] = useState<string>(() => SCAN_ENDPOINTS[network]);
  const [contractId, setContractId] = useState(() => initial.get("contract")?.trim() ?? "");
  const [extraKeys, setExtraKeys] = useState("");
  const [transactionHashes, setTransactionHashes] = useState("");
  const [lookback, setLookback] = useState<ScanLookback>(daysToLedgers(0.5));
  const [report, setReport] = useState<ContractScanReport>();
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);

  async function run(id: string, chain: ScanNetwork, endpoint: string, suppliedKeys: string, hashes: string) {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setRunning(true); setError(""); setReport(undefined); setProgress("Preparing scan…");
    try {
      const result = await scanContract({
        contractId: id.trim(), network: chain, rpcUrl: endpoint.trim(),
        extraKeys: suppliedKeys, suppliedTransactionHashes: hashes, lookback, transactionCap: WEB_TRANSACTION_CAP, signal: abort.signal,
        onProgress: (label) => { if (!abort.signal.aborted) setProgress(label); },
      });
      if (!abort.signal.aborted) {
        setReport(result);
        requestAnimationFrame(() => document.getElementById("scan-results")?.scrollIntoView({ block: "nearest" }));
      }
      setProgress(abort.signal.aborted ? "Scan canceled." : "Scan finished.");
    } catch (cause) {
      setProgress(abort.signal.aborted ? "Scan canceled." : "");
      if (!abort.signal.aborted) setError(scanErrorMessage(cause));
    } finally {
      controller.current = null;
      setRunning(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(contractId, network, rpcUrl, extraKeys, transactionHashes);
  }

  function selectNetwork(next: ScanNetwork) {
    setNetwork(next);
    setRpcUrl(SCAN_ENDPOINTS[next]);
  }

  function runPreset(chain: ScanNetwork, id: string, suppliedKeys = "", hashes = "") {
    setContractId(id);
    selectNetwork(chain);
    setExtraKeys(suppliedKeys);
    setTransactionHashes(hashes);
    void run(id, chain, SCAN_ENDPOINTS[chain], suppliedKeys, hashes);
  }

  return (
    <section className="scan-section" id="scan" aria-labelledby="scan-heading">
      <div className="console-intro">
        <span className="section-label">Soroban storage</span>
        <h1 id="scan-heading">Scan any contract</h1>
        <p>{SCAN_LIMITATION}</p>
        <p><a href="#configure">Open advanced manifest and keeper audit</a></p>
      </div>
      <form className="console-card scan-form" onSubmit={submit}>
        <label>Contract ID<input value={contractId} required disabled={running} onChange={(event) => setContractId(event.target.value)} placeholder="C…" spellCheck={false} /></label>
        <div className="scan-examples" aria-label="Mainnet examples">
          <span>Try an example</span>
          <div>{EXAMPLES.map(([name, id]) => <button className="secondary-button scan-secondary" key={id} type="button" disabled={running} onClick={() => runPreset("mainnet", id)}>{name}</button>)}</div>
        </div>
        <div className="scan-selects">
          <label>Network<select value={network} disabled={running} onChange={(event) => selectNetwork(event.target.value as ScanNetwork)}>
            <option value="mainnet">Mainnet</option><option value="testnet">Testnet</option>
          </select></label>
          <label>Event window<select value={lookback} disabled={running} onChange={(event) => setLookback(event.target.value === "retained" ? "retained" : Number(event.target.value))}>
            {WINDOWS.map(([label, value]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>
        <details>
          <summary>RPC endpoint and extra keys</summary>
          <label>RPC endpoint<input inputMode="url" disabled={running} value={rpcUrl} onChange={(event) => setRpcUrl(event.target.value)} /></label>
          <small>If the public RPC is unavailable, use an HTTPS endpoint that allows requests from this site.</small>
          <label>Extra keys<textarea value={extraKeys} disabled={running} onChange={(event) => setExtraKeys(event.target.value)} rows={3} placeholder="persistent symbol:Admin" spellCheck={false} /></label>
          <small>Enter one key per line. Start with persistent or temporary, then enter its base64 ScVal XDR or symbol:NAME.</small>
          <label>Transaction hashes (optional)<textarea value={transactionHashes} disabled={running}
            onChange={(event) => setTransactionHashes(event.target.value)} rows={3} spellCheck={false} /></label>
          <small>Enter up to 20 hashes, one per line. This can include TTL extensions that emitted no events.</small>
        </details>
        <div className="scan-actions">
          <button type="submit" disabled={running} className="primary-button">Scan contract</button>
          {running && <button type="button" className="primary-button" onClick={() => controller.current?.abort()}>Cancel</button>}
        </div>
        <p role="status">{progress}</p>
        {error && <p className="error-panel" role="alert">{error} Check the contract ID, network and RPC endpoint.</p>}
      </form>
      {report && <ScanResults report={report} onSwitch={(chain, id) => runPreset(chain, id, extraKeys, transactionHashes)} />}
    </section>
  );
}
