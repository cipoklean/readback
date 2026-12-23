import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ReceiptTable } from "../components/CheckTable";
import { CallStatusBadge } from "../components/StatusIcon";
import { dashboardUrlWithDemo } from "../lib/demo";
import { reasonText } from "../lib/copy";
import type { CallDetail } from "../lib/types";
import { useOpenDemo } from "../lib/useOpenDemo";

function blockedClips(call: CallDetail) {
  return call.attempts.filter((attempt) => !attempt.passed).length;
}

function timeLabel(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(timestamp));
}

export function DashboardScreen({ demoKey, navigate }: { demoKey: string; navigate: (path: "/" | "/dashboard") => void }) {
  useOpenDemo(demoKey);
  const calls = useQuery(api.calls.list, { demoKey }) as CallDetail[] | undefined;
  const [selectedId, setSelectedId] = useState<Id<"calls"> | null>(null);
  const [copied, setCopied] = useState(false);

  const selected = calls?.find((call) => call._id === selectedId) ?? calls?.[0] ?? null;
  const totals = {
    calls: calls?.length ?? 0,
    placed: calls?.filter((call) => call.status === "refilled").length ?? 0,
    handed: calls?.filter((call) => call.status === "handed_over").length ?? 0,
    blocked: calls?.reduce((count, call) => count + call.attempts.filter((attempt) => !attempt.passed).length, 0) ?? 0,
  };

  const copyLink = async () => {
    const link = dashboardUrlWithDemo(demoKey);
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const input = document.createElement("input");
      input.value = link;
      document.body.append(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <main id="top" className="app-main dashboard-layout">
      <section id="calls-intro" className="app-shell" data-screen="free">
        <div className="wrap">
          <div className="hero-text page-heading-copy dashboard-heading">
            <h1>Calls</h1>
            <button className="btn btn--secondary" type="button" onClick={() => void copyLink()}>
              {copied ? "Copied" : "Copy link to this dashboard"}
            </button>
          </div>
        </div>
      </section>

      <section id="calls-work" className="work-section" data-screen="free">
        <div className="wrap work-content">
          <dl className="summary-row" aria-label="Call summary">
            <div><dt>Calls{" "}</dt><dd>{totals.calls}{" "}</dd></div>
            <div><dt>Placed{" "}</dt><dd>{totals.placed}{" "}</dd></div>
            <div><dt>Handed over{" "}</dt><dd>{totals.handed}{" "}</dd></div>
            <div><dt>Clips blocked{" "}</dt><dd>{totals.blocked}{" "}</dd></div>
          </dl>

          <h2 className="heading-2 work-heading" id="recent-calls-heading">Recent calls</h2>
          {calls && calls.length === 0 ? (
            <section className="panel empty-state">
              <p>No calls yet. Start one from the Call screen.</p>
              <a className="link" href="/" onClick={(event) => { event.preventDefault(); navigate("/"); }}>Call</a>
            </section>
          ) : (
            <div className="dashboard-grid">
              <section className="panel call-list-panel" aria-labelledby="recent-calls-heading">
                {calls === undefined ? <p className="muted-block">Loading calls.</p> : null}
                <ol className="dashboard-call-list">
                  {calls?.map((call) => (
                    <li key={call._id}>
                      <button
                        type="button"
                        className={`dashboard-call ${selected?._id === call._id ? "is-selected" : ""} ${call.status === "handed_over" ? "is-handed-over" : ""}`}
                        onClick={() => setSelectedId(call._id)}
                      >
                        <span className="dashboard-call-top">
                          <strong>{call.patientName}{" "}</strong>
                          <time dateTime={new Date(call.startedAt).toISOString()}>{timeLabel(call.startedAt)}{" "}</time>
                        </span>
                        <span className="dashboard-call-drug">{call.fields.drug} {call.fields.strength} {call.fields.unit}{" "}</span>
                        <CallStatusBadge status={call.status} />
                        {blockedClips(call) ? <span className="clip-blocked-line">{blockedClips(call)} clip{blockedClips(call) === 1 ? "" : "s"} blocked{" "}</span> : null}
                        {call.handoffReason ? <span className="handoff-list-reason">{reasonText[call.handoffReason] ?? call.handoffReason}</span> : null}
                      </button>
                    </li>
                  ))}
                </ol>
              </section>

              <section className="panel receipt-panel" aria-label="Selected call receipt">
                {selected ? (
                  <>
                    <div className="receipt-heading">
                      <div>
                        <h3 className="heading-3">{selected.patientName}{" "}</h3>
                        <CallStatusBadge status={selected.status} />
                        {selected.handoffReason ? <p>{reasonText[selected.handoffReason] ?? selected.handoffReason}</p> : null}
                      </div>
                      <span className="receipt-opening">{selected.opening === "agent_draft" ? "The agent's own wording" : "Readback's wording"}</span>
                    </div>
                    <ReceiptTable call={selected} />
                    {selected.clipUrl ? (
                      <div className="clip-player receipt-clip-player">
                        <span className="clip-player-label" id="receipt-clip-label">Verified read-back clip</span>
                        <audio className="verified-clip-player" controls preload="none" src={selected.clipUrl} aria-labelledby="receipt-clip-label" />
                      </div>
                    ) : null}
                    <h4 className="receipt-subheading">Conversation</h4>
                    <ol className="turn-list turn-list--receipt" aria-live="polite">
                      {selected.turns.map((turn) => (
                        <li key={turn._id} className={`turn turn--${turn.speaker}`}>
                          <span className="turn-speaker">{turn.speaker === "agent" ? "Agent" : "Caller"}{" "}</span>
                          <p>{turn.text}</p>
                          {turn.verdict ? (
                            <p className="turn-verdict">
                              {turn.verdict.outcome === "match" ? "Matches the prescription" : reasonText[turn.verdict.reason ?? ""] ?? turn.verdict.reason ?? "The answer was unclear"}
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </>
                ) : null}
              </section>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
