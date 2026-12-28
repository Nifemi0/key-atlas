import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from "react";
import { Networks } from "@stellar/stellar-sdk/base";
import {
  validateKeeperInventory,
  validateManifest,
  type AuditReport,
  type FindingSeverity,
  type KeyAuditResult,
  type ValidationIssue,
} from "@soroban-key-auditor/audit-core";
import { EventHistoryExpiredError, runLiveAudit } from "@soroban-key-auditor/stellar-adapter";
import { DEMO_CONTRACT_URL, DEMO_RPC, DEMO_START_LEDGER, demoKeeperText, demoManifestText, loadRecordedAudit } from "./demo";
import { filterResults, isActionable, isHealthy, isIncomplete, summarize, type ResultFilter } from "./model";
import ScanConsole from "./ScanConsole";

type AuditState = "ready" | "running" | "complete" | "error";

function Icon({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
}

function ArrowIcon() {
  return <Icon><path d="M5 12h13M14 7l5 5-5 5" /></Icon>;
}

function DownloadIcon() {
  return <Icon><path d="M12 3v12m0 0 4-4m-4 4-4-4" /><path d="M5 20h14" /></Icon>;
}

function UploadIcon() {
  return <Icon><path d="M12 16V4m0 0 4 4m-4-4-4 4" /><path d="M5 20h14" /></Icon>;
}

function formatIssues(kind: string, issues: ValidationIssue[]): string {
  return `${kind} validation failed:\n${issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n")}`;
}

function readFile(event: ChangeEvent<HTMLInputElement>, setter: (value: string) => void) {
  const file = event.target.files?.[0];
  if (!file) return;
  void file.text().then(setter);
  event.target.value = "";
}

function short(value: string, front = 9, back = 7) {
  return value.length <= front + back + 1 ? value : `${value.slice(0, front)}…${value.slice(-back)}`;
}

function entryCount(value: string): number | null {
  try {
    const parsed = JSON.parse(value) as { entries?: unknown[] };
    return Array.isArray(parsed.entries) ? parsed.entries.length : null;
  } catch { return null; }
}

function resultTone(result: KeyAuditResult) {
  if (isIncomplete(result)) return "incomplete";
  if (isActionable(result)) return "actionable";
  if (isHealthy(result)) return "healthy";
  return "neutral";
}

function severityLabel(severity: FindingSeverity) {
  if (severity === "error") return "Critical";
  if (severity === "warning") return "Review";
  if (severity === "incomplete") return "Incomplete";
  return "Evidence";
}

function EvidenceGraph() {
  return (
    <div className="evidence-graph" aria-label="Declared, observed and keeper evidence converge in one audit">
      <svg viewBox="0 0 760 430" role="img">
        <path className="graph-line" d="M116 88 C270 88 256 215 365 215" />
        <path className="graph-line" d="M116 215 H365" />
        <path className="graph-line" d="M116 342 C270 342 256 215 365 215" />
        <path className="graph-line output-line" d="M421 215 H645" />
        <circle className="node-core" cx="393" cy="215" r="54" />
        <circle className="node-small" cx="116" cy="88" r="28" />
        <circle className="node-small" cx="116" cy="215" r="28" />
        <circle className="node-small" cx="116" cy="342" r="28" />
        <rect className="result-node" x="645" y="175" width="94" height="80" rx="12" />
        <text x="393" y="211" textAnchor="middle" className="node-title">AUDIT</text>
        <text x="393" y="232" textAnchor="middle" className="node-sub">resolve</text>
        <text x="116" y="93" textAnchor="middle" className="node-letter">D</text>
        <text x="116" y="220" textAnchor="middle" className="node-letter">O</text>
        <text x="116" y="347" textAnchor="middle" className="node-letter">K</text>
        <text x="692" y="209" textAnchor="middle" className="result-count">2</text>
        <text x="692" y="229" textAnchor="middle" className="result-label">GAPS</text>
      </svg>
      <div className="graph-label declared"><strong>Manifest</strong><span>declared intent</span></div>
      <div className="graph-label observed"><strong>Events</strong><span>bounded evidence</span></div>
      <div className="graph-label keeper"><strong>Keeper</strong><span>supplied coverage</span></div>
    </div>
  );
}

const exampleFindings = [
  { key: "Config", finding: "Missing from keeper", source: "Manifest and keeper inventory", detail: "The manifest requires retention for Config, but the supplied keeper inventory omits it. Add Config to the keeper configuration and rerun the audit." },
  { key: "Balance(admin)", finding: "Observed, undeclared", source: "Compatible contract event", detail: "The demo contract emitted a key event for this balance. Review whether it needs retention and record that decision in the manifest." },
  { key: "DormantPolicy", finding: "Live state unknown", source: "Manifest and ledger lookup", detail: "This declared key had no matching event or live entry in the seeded example. Review the audit range and check the key again when evidence is available." },
];

function ExampleReport() {
  return (
    <section className="example-report" aria-labelledby="example-report-title">
      <header>
        <h3 id="example-report-title">What the audit found</h3>
        <p>Open a finding for the evidence and next step.</p>
      </header>
      <div className="example-findings">
        {exampleFindings.map(({ key, finding, source, detail }) => (
          <details key={key}>
            <summary><span><strong>{key}</strong><small>{source}</small></span><span className="example-finding">{finding}</span><ArrowIcon /></summary>
            <p>{detail}</p>
          </details>
        ))}
      </div>
      <a className="primary-button" href="#configure">Run your own audit <ArrowIcon /></a>
    </section>
  );
}

function FileEditor({ id, label, hint, value, onChange }: { id: string; label: string; hint: string; value: string; onChange: (value: string) => void }) {
  return (
    <details className="file-editor">
      <summary className="field-heading">
        <div className="source-state"><i /><div><strong>{label}</strong><span>{hint}</span></div></div>
        <span className="source-action">Review source <ArrowIcon /></span>
      </summary>
      <div className="editor-toolbar"><span>Versioned JSON source</span><label className="file-button"><UploadIcon /> Replace file<input type="file" accept="application/json,.json" onChange={(event) => readFile(event, onChange)} /></label></div>
      <textarea aria-label={label} id={id} value={value} onChange={(event) => onChange(event.target.value)} spellCheck={false} />
    </details>
  );
}

function StatusPill({ tone, children }: { tone: string; children: ReactNode }) {
  return <span className={`status-pill ${tone}`}><i />{children}</span>;
}

function KeyCard({ result }: { result: KeyAuditResult }) {
  const tone = resultTone(result);
  const label = result.label ?? (result.latestObservation ? "Observed key" : "Unlabelled key");
  return (
    <article className={`key-card ${tone}`}>
      <div className="key-card-top">
        <div>
          <div className="eyebrow-row">
            <StatusPill tone={tone}>{tone === "healthy" ? "Healthy" : tone === "actionable" ? "Action needed" : tone === "incomplete" ? "Incomplete" : "Evidence"}</StatusPill>
            <span>{result.identity.durability}</span>
          </div>
          <h3>{label}</h3>
          <code title={result.keyRef}>{short(result.keyRef, 18, 12)}</code>
        </div>
        <div className="ttl-block">
          <span>Remaining TTL</span>
          <strong>{result.livePolicy.remainingLedgers?.toLocaleString() ?? "Unknown"}</strong>
          <small>{result.livePolicy.liveUntilLedger ? `until ${result.livePolicy.liveUntilLedger.toLocaleString()}` : "no confirmed live entry"}</small>
        </div>
      </div>
      <div className="evidence-strip">
        <div><span>Manifest</span><strong>{result.declared ? "Declared" : "Not declared"}</strong></div>
        <div><span>Events</span><strong>{result.observation === "observed" ? `Observed · ${result.latestObservation?.ledger.toLocaleString()}` : result.observation === "observation-incomplete" ? "Incomplete" : "Not observed"}</strong></div>
        <div><span>Keeper</span><strong>{result.keeperMembership === "present" ? "Included" : "Missing"}</strong></div>
        <div><span>Checked</span><strong>{result.livePolicy.checkedAtLedger?.toLocaleString() ?? "Unknown"}</strong></div>
      </div>
      {result.findings.length > 0 ? (
        <div className="finding-list">
          {result.findings.map((finding) => (
            <div className={`finding ${finding.severity}`} key={`${result.keyRef}-${finding.code}`}>
              <span>{severityLabel(finding.severity)}</span>
              <div><strong>{finding.message}</strong><p>{finding.suggestedAction}</p></div>
            </div>
          ))}
        </div>
      ) : <div className="clear-state">No configured drift or TTL issue found for this key.</div>}
    </article>
  );
}

export default function App() {
  const [rpcUrl, setRpcUrl] = useState(DEMO_RPC);
  const [startLedger, setStartLedger] = useState(String(DEMO_START_LEDGER));
  const [endLedger, setEndLedger] = useState("latest");
  const [manifestText, setManifestText] = useState(demoManifestText);
  const [keeperText, setKeeperText] = useState(demoKeeperText);
  const [state, setState] = useState<AuditState>("ready");
  const [error, setError] = useState<{ message: string; historyExpired: boolean } | null>(null);
  const [result, setResult] = useState<{ kind: "live"; report: AuditReport } | ReturnType<typeof loadRecordedAudit> | null>(null);
  const report = result?.report ?? null;
  const [filter, setFilter] = useState<ResultFilter>("all");

  useEffect(() => {
    const saved = localStorage.getItem("key-atlas-config");
    if (!saved) return;
    try {
      const value = JSON.parse(saved) as Record<string, string>;
      if (value.rpcUrl) setRpcUrl(value.rpcUrl);
      if (value.startLedger) setStartLedger(value.startLedger);
      if (value.endLedger) setEndLedger(value.endLedger);
      if (value.manifestText) setManifestText(value.manifestText);
      if (value.keeperText) setKeeperText(value.keeperText);
    } catch { localStorage.removeItem("key-atlas-config"); }
  }, []);

  useEffect(() => {
    localStorage.setItem("key-atlas-config", JSON.stringify({ rpcUrl, startLedger, endLedger, manifestText, keeperText }));
  }, [rpcUrl, startLedger, endLedger, manifestText, keeperText]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((entry) => {
        if (entry.isIntersecting) entry.target.classList.add("is-visible");
      }),
      { threshold: 0.12 },
    );
    document.querySelectorAll(".reveal").forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  const summary = useMemo(() => report ? summarize(report) : null, [report]);
  const visibleResults = useMemo(() => report ? filterResults(report.keyResults, filter) : [], [report, filter]);
  const manifestCount = useMemo(() => entryCount(manifestText), [manifestText]);
  const auditNetwork = useMemo(() => {
    try {
      const network = JSON.parse(manifestText)?.networkPassphrase;
      if (network === Networks.PUBLIC) return "Stellar Mainnet";
      if (network === Networks.TESTNET) return "Stellar Testnet";
    } catch {
      // Invalid JSON will be reported when the audit is run.
    }
    return "Network from manifest";
  }, [manifestText]);
  const keeperCount = useMemo(() => entryCount(keeperText), [keeperText]);
  const rangeLabel = useMemo(() => {
    if (endLedger.trim().toLowerCase() === "latest") return "through latest";
    const start = Number(startLedger); const end = Number(endLedger);
    return Number.isSafeInteger(start) && Number.isSafeInteger(end) && end > start ? `${(end - start).toLocaleString()} ledgers` : "invalid range";
  }, [startLedger, endLedger]);

  function loadDemo() {
    setRpcUrl(DEMO_RPC); setStartLedger(String(DEMO_START_LEDGER)); setEndLedger("latest");
    setManifestText(demoManifestText); setKeeperText(demoKeeperText); setResult(null); setError(null); setState("ready");
  }

  function showResult(next: NonNullable<typeof result>) {
    setResult(next); setState("complete"); setFilter("all");
    requestAnimationFrame(() => document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  function viewRecordedAudit() {
    setError(null);
    showResult(loadRecordedAudit());
  }

  async function runAudit() {
    setState("running"); setError(null); setResult(null);
    try {
      let manifestJson: unknown;
      let keeperJson: unknown;
      try { manifestJson = JSON.parse(manifestText); } catch (cause) { throw new Error(`Manifest is not valid JSON: ${cause instanceof Error ? cause.message : String(cause)}`); }
      try { keeperJson = JSON.parse(keeperText); } catch (cause) { throw new Error(`Keeper inventory is not valid JSON: ${cause instanceof Error ? cause.message : String(cause)}`); }
      const manifest = validateManifest(manifestJson);
      if (!manifest.ok) throw new Error(formatIssues("Manifest", manifest.issues));
      const keeper = validateKeeperInventory(keeperJson);
      if (!keeper.ok) throw new Error(formatIssues("Keeper inventory", keeper.issues));
      const start = Number(startLedger);
      if (!Number.isSafeInteger(start) || start < 1) throw new Error("Start ledger must be a positive whole number.");
      const end = endLedger.trim().toLowerCase() === "latest" ? undefined : Number(endLedger);
      if (end !== undefined && (!Number.isSafeInteger(end) || end <= start)) throw new Error("End ledger must be 'latest' or a whole number greater than the start ledger.");
      const nextReport = await runLiveAudit({
        rpcUrl,
        manifest: manifest.value,
        keeperInventory: keeper.value,
        startLedger: start,
        requireRetainedStart: true,
        ...(end === undefined ? {} : { endLedgerExclusive: end }),
      });
      showResult({ kind: "live", report: nextReport });
    } catch (cause) {
      setError({ message: cause instanceof Error ? cause.message : String(cause), historyExpired: cause instanceof EventHistoryExpiredError });
      setState("error");
    }
  }

  function exportReport() {
    if (!report) return;
    const blob = new Blob([`${JSON.stringify(report, null, 2)}\n`], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const prefix = result?.kind === "recorded" ? "key-atlas-recorded" : "key-atlas";
    anchor.href = url; anchor.download = `${prefix}-${report.contractId.slice(0, 10)}-${report.generatedAt.slice(0, 10)}.json`; anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="app-shell" id="top">
      <header className="site-header">
        <a className="brand" href="#top" aria-label="Key Atlas home"><span className="brand-mark"><i /><i /><i /></span><span>KEY ATLAS</span></a>
        <nav aria-label="Main"><a href="#how-it-works">How it works</a><a href="#results">Evidence report</a></nav>
        <a className="header-cta" href="#configure">Advanced audit <ArrowIcon /></a>
      </header>

      <main>
        <ScanConsole />
        <section className="hero">
          <div className="hero-copy">
            <span className="section-label">Soroban storage audits</span>
            <h2>Which keys is your keeper missing?</h2>
          </div>
          <figure className="storage-atlas">
            <img src={`${import.meta.env.BASE_URL}assets/storage-index-fan-hero.webp`} width="1536" height="1024" fetchPriority="high" alt="A circular index of paper tabs with one open slot" />
            <figcaption>Illustration of a missing keeper entry</figcaption>
          </figure>
          <div className="hero-bottom">
            <p>Catch Soroban storage keys that your keeper is supposed to retain but doesn’t track. Check the evidence and remaining lifetime for known keys on Stellar Testnet.</p>
            <div className="hero-actions">
              <a className="primary-button" href="#configure">Open audit console <ArrowIcon /></a>
              <a href="#example">See an example</a>
            </div>
          </div>
        </section>

        <section className="method-section" id="how-it-works">
          <div className="method-intro reveal">
          <div className="section-heading">
            <span className="section-label">Release workflow</span>
            <h2>Check storage coverage when your contract changes.</h2>
            <p>A contract upgrade can introduce a persistent key before the keeper configuration catches up. Key Atlas checks the manifest, compatible events in a ledger range, and the supplied keeper inventory for gaps.</p>
          </div>
          <dl className="audit-use-cases" aria-label="When to run an audit">
            <div>
              <dt>Before merging a storage change</dt>
              <dd>Compare the proposed manifest with the keeper inventory in CI. A required key missing from the inventory gives you a concrete configuration change to review.</dd>
            </div>
            <div>
              <dt>After exercising the release on Testnet</dt>
              <dd>Use compatible events to spot keys missing from the manifest. Check live TTL for known keys and investigate any entries the RPC could not read.</dd>
            </div>
          </dl>
          </div>
          <div className="capability-stage reveal" id="example">
            <div className="stage-copy">
              <span>Seeded testnet example</span>
              <h3>See which source exposed the gap.</h3>
            </div>
            <div className="evidence-panel">
              <EvidenceGraph />
              <div className="stage-status"><strong>4 keys compared</strong><small>Illustrative testnet audit</small></div>
            </div>
            <ExampleReport />
          </div>
        </section>

        <div className="audit-workspace">
        <section className="console-section" id="configure">
          <div className="console-intro">
            <span className="section-label">Audit console</span>
            <h2>Check your contract’s storage keys.</h2>
            <p>Start with the demo or bring your own manifest, keeper inventory, and ledger range. The report records the evidence behind each finding and exports as JSON for review.</p>
            <button className="secondary-button demo-reset" type="button" onClick={loadDemo} disabled={state === "running"}>Restore demo inputs</button>
            <button className="secondary-button demo-reset" type="button" onClick={viewRecordedAudit} disabled={state === "running"}>View recorded audit</button>
          </div>
          <div className="console-card">
            <div className="console-card-head"><div><span>AUDIT CONFIGURATION</span><strong>{auditNetwork}</strong></div><span className="connection-state">Read-only</span></div>
            <div className="network-fields">
              <label><span>RPC endpoint</span><input value={rpcUrl} onChange={(event) => setRpcUrl(event.target.value)} /></label>
              <label><span>Start ledger</span><input inputMode="numeric" value={startLedger} onChange={(event) => setStartLedger(event.target.value)} /></label>
              <label><span>End ledger</span><input value={endLedger} onChange={(event) => setEndLedger(event.target.value)} /></label>
            </div>
            <div className="editors-grid">
              <FileEditor id="manifest" label="Expected-key manifest" hint="Developer-owned intent" value={manifestText} onChange={setManifestText} />
              <FileEditor id="keeper" label="Keeper inventory" hint="Operator-owned coverage" value={keeperText} onChange={setKeeperText} />
            </div>
            <div className="source-summary"><div><span>EXPECTED KEYS</span><strong>{manifestCount === null ? "Invalid JSON" : `${manifestCount} declared`}</strong></div><div><span>KEEPER COVERAGE</span><strong>{keeperCount === null ? "Invalid JSON" : `${keeperCount} supplied`}</strong></div><div><span>EVENT WINDOW</span><strong>{rangeLabel}</strong></div></div>
            {error && <div className="error-panel">
              <div role="alert">
                <strong>{error.historyExpired ? "The requested event history has aged out" : "Audit could not run"}</strong>
                <p>{error.message}</p>
                <p>{error.historyExpired ? "Choose a newer start ledger or view the recorded Testnet demo." : "Correct the input or RPC issue and try again."}</p>
              </div>
              {error.historyExpired && <button className="secondary-button demo-reset" type="button" onClick={viewRecordedAudit}>View recorded audit</button>}
            </div>}
            <div className="run-row">
              <div><span className="privacy-dot" /> Local configuration · public read-only RPC</div>
              <button className="run-button" type="button" disabled={state === "running"} onClick={() => void runAudit()}>{state === "running" ? <><span className="spinner" /> Reading evidence…</> : <>Run storage audit <ArrowIcon /></>}</button>
            </div>
          </div>
        </section>

        <section className={`results-section ${report ? "has-report" : ""}`} id="results">
          {!report ? (
            <div className="results-empty"><div><span className="section-label">Evidence report</span><h2>Awaiting an audit</h2></div><p role="status">{state === "running" ? "Reading the selected ledger range and checking known keys." : "Run an audit to see per-key findings, coverage, and an exportable report."}</p></div>
          ) : (
            <>
              <div className="results-header">
                <div>
                  <span className="section-label">{result?.kind === "recorded" ? "Recorded Testnet audit" : "Live audit evidence"}</span>
                  <h2>{summary?.actionable ? `${summary.actionable} ${summary.actionable === 1 ? "key needs" : "keys need"} attention.` : "No configured drift found."}</h2>
                  {result?.kind === "recorded" && <p>Captured at ledger {result.capturedAtLedger.toLocaleString()}. TTLs and findings reflect that capture, and this view does not query the RPC.</p>}
                  <p>{result?.kind === "recorded" ? "At capture" : `Checked at ledger ${report.source?.checkedAtLedger.toLocaleString() ?? "unknown"}`} · Protocol {report.source?.protocolVersion ?? "unknown"} · {report.coverage.status} event coverage</p>
                </div>
                <button className="secondary-button export" type="button" onClick={exportReport}><DownloadIcon /> Export JSON report</button>
              </div>
              <div className="summary-grid">
                <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}><span>Keys compared</span><strong>{summary?.total}</strong><small>all evidence states</small></button>
                <button className={filter === "actionable" ? "active actionable" : "actionable"} onClick={() => setFilter("actionable")}><span>Action needed</span><strong>{summary?.actionable}</strong><small>drift or policy findings</small></button>
                <button className={filter === "healthy" ? "active healthy" : "healthy"} onClick={() => setFilter("healthy")}><span>Healthy</span><strong>{summary?.healthy}</strong><small>within known policy</small></button>
                <button className={filter === "incomplete" ? "active incomplete" : "incomplete"} onClick={() => setFilter("incomplete")}><span>Incomplete</span><strong>{summary?.incomplete}</strong><small>unknown stays unknown</small></button>
              </div>
              <div className="coverage-card">
                <div><span>Range audited</span><strong>{report.coverage.effectiveStartLedger?.toLocaleString()} — {report.coverage.effectiveEndLedgerExclusive?.toLocaleString()}</strong></div>
                <div><span>RPC origin</span><strong>{report.source?.rpcOrigin ?? "Not recorded"}</strong></div>
                <div><span>Checkpoint</span><strong title={report.coverage.checkpoint}>{report.coverage.checkpoint ? short(report.coverage.checkpoint, 16, 10) : "Unavailable"}</strong></div>
                <StatusPill tone={report.coverage.status === "complete" ? "healthy" : "incomplete"}>{report.coverage.status} coverage</StatusPill>
              </div>
              <div className="key-list">
                {visibleResults.map((result) => <KeyCard result={result} key={result.keyRef} />)}
                {visibleResults.length === 0 && <div className="filter-empty">No keys match this filter.</div>}
              </div>
              <div className="honesty-note"><strong>What this report does not prove</strong><p>Events are supplementary evidence, not universal storage discovery. Keeper membership does not prove renewal. Missing entries, partial history, and RPC errors remain unknown or incomplete.</p></div>
            </>
          )}
        </section>
        </div>
      </main>

      <footer><div className="brand footer-brand"><span className="brand-mark"><i /><i /><i /></span><span>KEY ATLAS</span></div><p>Soroban storage-key inventory and drift evidence.</p><div><a href={DEMO_CONTRACT_URL} target="_blank" rel="noreferrer">Testnet contract</a><a href="#top">Back to top</a></div></footer>
    </div>
  );
}
