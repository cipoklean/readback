import type { CallStatus, FieldStatus } from "../lib/types";
import { resultText, statusLine } from "../lib/copy";

export function StatusIcon({ status }: { status: FieldStatus }) {
  if (status === "verified") {
    return (
      <svg className="status-icon" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2.5 8.5 6 12 13.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === "fixed") {
    return (
      <svg className="status-icon" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M8 2v5l3 3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    );
  }
  return (
    <svg className="status-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 2 15 14H1Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M8 6v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="8" cy="12" r=".9" fill="currentColor" />
    </svg>
  );
}

export function FieldStatusBadge({ status }: { status: FieldStatus }) {
  return (
    <span className={`field-status field-status--${status}`}>
      <StatusIcon status={status} />
      <span>{resultText[status]}</span>
    </span>
  );
}

export function CallStatusBadge({ status }: { status: CallStatus }) {
  const visual = status === "refilled" ? "verified" : status === "handed_over" ? "flagged" : "fixed";
  return (
    <span className={`field-status call-status-badge field-status--${visual}`}>
      <StatusIcon status={visual} />
      <span>{status === "refilled" ? "Placed" : status === "handed_over" ? "Handed over" : statusLine[status]}</span>
    </span>
  );
}
