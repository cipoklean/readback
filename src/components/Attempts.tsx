import { useSyncExternalStore } from "react";
import { fieldLabels, reasonText } from "../lib/copy";
import { player } from "../lib/audioPlayer";
import { captureStep } from "../lib/sentry";
import type { CallAttempt } from "../lib/types";
import { StatusIcon } from "./StatusIcon";

function timeLabel(seconds: number) {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const minutes = Math.floor(safe / 60);
  return `${minutes}:${String(Math.floor(safe % 60)).padStart(2, "0")}`;
}

function SharedClipPlayer({
  clipUrl,
  disabled,
  disabledReason,
  onPlay,
}: {
  clipUrl: string;
  disabled: boolean;
  disabledReason?: string;
  onPlay: () => void;
}) {
  const state = useSyncExternalStore(player.subscribe, player.getSnapshot, player.getSnapshot);
  const active = state.url === clipUrl;
  const playing = active && state.playing;
  const currentTime = active ? state.currentTime : 0;
  const duration = active && state.duration > 0 ? state.duration : 0;
  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const times = `${timeLabel(currentTime)} / ${timeLabel(duration)}`;
  return (
    <div className="clip-player">
      <span className="clip-player-label">Verified read-back clip</span>
      <div className="clip-controls">
        <button
          className="btn btn--secondary btn--sm clip-play-button"
          type="button"
          aria-label={playing ? "Pause the verified read-back clip" : "Play the verified read-back clip"}
          disabled={disabled}
          onClick={() => {
            if (playing) {
              player.pause();
            } else if (active && currentTime > 0 && (duration === 0 || currentTime < duration)) {
              player.resume().catch((cause) => captureStep(cause, "playback"));
            } else {
              onPlay();
            }
          }}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <div
          className="clip-progress"
          role="progressbar"
          aria-label="Verified read-back clip progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          aria-valuetext={`${timeLabel(currentTime)} of ${timeLabel(duration)}`}
        >
          <span style={{ width: `${progress}%` }} />
        </div>
        <span className="clip-time">{times}</span>
      </div>
      {disabled && disabledReason ? <span className="clip-disabled-note">{disabledReason}</span> : null}
    </div>
  );
}

export function Attempts({
  attempts,
  clipUrl,
  clipDisabled = false,
  clipDisabledReason,
  onPlayClip,
}: {
  attempts: CallAttempt[];
  clipUrl?: string | null;
  clipDisabled?: boolean;
  clipDisabledReason?: string;
  onPlayClip?: () => void;
}) {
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
              <span>Attempt {attempt.number} {attempt.passed ? "passed" : "blocked"}{" "}</span>
            </h4>
            {!attempt.passed && failed.length > 0 ? (
              <div className="attempt-failures">
                {failed.map((field) => (
                  <div className="attempt-failure" key={field.field}>
                    <div className="failure-field">{fieldLabels[field.field] ?? field.field}{" "}</div>
                    {" "}
                    <dl className="failure-compare">
                      <div><dt>On file{" "}</dt><dd>{field.expected}{" "}</dd></div>
                      <div><dt>Heard{" "}</dt><dd>{field.heard ?? "Not heard"}{" "}</dd></div>
                    </dl>
                    {" "}
                    <p className="attempt-reason">{reasonText[field.reason ?? ""] ?? field.reason ?? "Different value"}{" "}</p>
                  </div>
                ))}
              </div>
            ) : null}
            {attempt.passed && clipUrl && onPlayClip ? (
              <SharedClipPlayer
                clipUrl={clipUrl}
                disabled={clipDisabled}
                disabledReason={clipDisabledReason}
                onPlay={onPlayClip}
              />
            ) : null}
            {attempt.passed ? (
              <details className="attempt-details">
                <summary>Show the text and transcript</summary>
                <dl className="attempt-text">
                  <div>
                    <dt>Text spoken{" "}</dt>
                    <dd>{attempt.text}{" "}</dd>
                  </div>
                  <div>
                    <dt>Transcript heard{" "}</dt>
                    <dd>{attempt.heard}{" "}</dd>
                  </div>
                </dl>
              </details>
            ) : (
              <dl className="attempt-text">
                <div>
                  <dt>Text spoken{" "}</dt>
                  <dd>{attempt.text}{" "}</dd>
                </div>
                <div>
                  <dt>Transcript heard{" "}</dt>
                  <dd>{attempt.heard}{" "}</dd>
                </div>
              </dl>
            )}
          </article>
        );
      })}
    </div>
  );
}
