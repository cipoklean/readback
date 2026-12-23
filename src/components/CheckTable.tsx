import { Fragment } from "react";
import { fieldLabels, fieldOrder, reasonText } from "../lib/copy";
import { formatRawField } from "../lib/format";
import type { AttemptField, CallDetail, RefillFields } from "../lib/types";
import { FieldStatusBadge } from "./StatusIcon";

function latestHeard(call: CallDetail, field: string) {
  for (let index = call.attempts.length - 1; index >= 0; index--) {
    const row = call.attempts[index].fields.find((item) => item.field === field);
    if (row) return row;
  }
  return null;
}

function firstFailure(call: CallDetail, field: string): { row: AttemptField; attemptNumber: number } | null {
  for (const attempt of call.attempts) {
    const row = attempt.fields.find((item) => item.field === field);
    if (row && !row.ok) return { row, attemptNumber: attempt.number };
  }
  return null;
}

function expectedValue(call: CallDetail, field: string) {
  const row = latestHeard(call, field);
  if (row) return row.expected;
  return formatRawField(field as keyof RefillFields, call.fields, call.locale);
}

function heardValue(row: AttemptField | null) {
  if (!row || row.heard === null || row.heard === "") return "Not heard yet";
  return row.heard;
}

function failureNote(call: CallDetail, field: string) {
  const failure = firstFailure(call, field);
  if (!failure?.row.reason) return null;
  const reason = reasonText[failure.row.reason] ?? failure.row.reason;
  return `Attempt ${failure.attemptNumber}: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`;
}

export function CheckTable({ call }: { call: CallDetail }) {
  return (
    <section className="panel check-panel" aria-labelledby="clip-check-heading">
      <h3 className="heading-3" id="clip-check-heading">What the clip said</h3>
      <table className="check-table">
        <thead>
          <tr>
            <th scope="col">Field</th>
            <th scope="col">On file</th>
            <th scope="col">Heard</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {fieldOrder.map((field) => {
            const heard = latestHeard(call, field);
            const status = (call.fieldStatuses[field] ?? (heard?.ok ? "verified" : "flagged"));
            const note = failureNote(call, field);
            return (
              <Fragment key={field}>
                <tr className={`check-row check-row--${status}`}>
                  <th scope="row" data-label="Field">{fieldLabels[field]}</th>
                  <td data-label="On file">{expectedValue(call, field)}</td>
                  <td data-label="Heard">{heardValue(heard)}</td>
                  <td data-label="Result">
                    <FieldStatusBadge status={status} />
                    {note ? <span className="result-note result-note--desktop">{note}</span> : null}
                  </td>
                </tr>
                {note ? (
                  <tr className="mobile-note-row">
                    <td colSpan={4}><span className="result-note">{note}</span></td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

export function ReceiptTable({ call }: { call: CallDetail }) {
  return (
    <table className="check-table receipt-table">
      <thead>
        <tr>
          <th scope="col">Field</th>
          <th scope="col">On file</th>
          {call.attempts.map((attempt) => <th scope="col" key={attempt.number}>Attempt {attempt.number}</th>)}
          <th scope="col">Result</th>
        </tr>
      </thead>
      <tbody>
        {fieldOrder.map((field) => {
          const status = (call.fieldStatuses[field] ?? "flagged");
          const note = failureNote(call, field);
          return (
            <Fragment key={field}>
              <tr className={`check-row check-row--${status}`}>
                <th scope="row" data-label="Field">{fieldLabels[field]}</th>
                <td data-label="On file">{expectedValue(call, field)}</td>
                {call.attempts.map((attempt) => {
                  const row = attempt.fields.find((item) => item.field === field);
                  return (
                    <td data-label={`Attempt ${attempt.number}`} key={attempt.number}>
                      {row ? heardValue(row) : "Not heard"}
                    </td>
                  );
                })}
                <td data-label="Result">
                  <FieldStatusBadge status={status} />
                  {note ? <span className="result-note result-note--desktop">{note}</span> : null}
                </td>
              </tr>
              {note ? (
                <tr className="mobile-note-row">
                  <td colSpan={call.attempts.length + 3}><span className="result-note">{note}</span></td>
                </tr>
              ) : null}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
