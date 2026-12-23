import { fieldLabels, reasonText } from "../lib/copy";
import type { CallAttempt } from "../lib/types";
import { StatusIcon } from "./StatusIcon";

export function Attempts({ attempts, clipUrl }: { attempts: CallAttempt[]; clipUrl?: string | null }) {
  if (attempts.length === 0) {
    return <p className="muted-block">No clip has finished checking yet.</p>;
  }
  return (
    <div className="attempts">
      {attempts.map((attempt) => {
        const failed = attempt.fields.filter((field) => !field.ok);
        const state = attempt.passed ? "verified" : "flagged";
        return (
          <article className={`attempt ${attempt.passed ? "attempt--passed" : "attempt--blocked"}`} key={attempt.number}>
            <h4>
              <StatusIcon status={state} />
              <span>Attempt {attempt.number} {attempt.passed ? "passed" : "blocked"}</span>
            </h4>
            {!attempt.passed && failed.length > 0 ? (
              <div className="attempt-failures">
                {failed.map((field) => (
                  <div className="attempt-failure" key={field.field}>
                    <div className="failure-field">{fieldLabels[field.field] ?? field.field}</div>
                    <dl className="failure-compare">
                      <div><dt>On file</dt><dd>{field.expected}</dd></div>
                      <div><dt>Heard</dt><dd>{field.heard ?? "Not heard"}</dd></div>
                    </dl>
                    <p className="attempt-reason">{reasonText[field.reason ?? ""] ?? field.reason ?? "Different value"}</p>
                  </div>
                ))}
              </div>
            ) : null}
            {attempt.passed && clipUrl ? (
              <div className="clip-player">
                <span className="clip-player-label" id={`verified-clip-label-${attempt.number}`}>Verified read-back clip</span>
                <audio className="verified-clip-player" controls preload="none" src={clipUrl} aria-labelledby={`verified-clip-label-${attempt.number}`} />
              </div>
            ) : null}
            {attempt.passed ? (
              <details className="attempt-details">
                <summary>Show the text and transcript</summary>
                <dl className="attempt-text">
                  <div>
                    <dt>Text spoken</dt>
                    <dd>{attempt.text}</dd>
                  </div>
                  <div>
                    <dt>Transcript heard</dt>
                    <dd>{attempt.heard}</dd>
                  </div>
                </dl>
              </details>
            ) : (
              <dl className="attempt-text">
                <div>
                  <dt>Text spoken</dt>
                  <dd>{attempt.text}</dd>
                </div>
                <div>
                  <dt>Transcript heard</dt>
                  <dd>{attempt.heard}</dd>
                </div>
              </dl>
            )}
          </article>
        );
      })}
    </div>
  );
}
