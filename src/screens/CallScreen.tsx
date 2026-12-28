import { useAction, useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Attempts } from "../components/Attempts";
import { CheckTable } from "../components/CheckTable";
import { errorText, reasonText, statusLine } from "../lib/copy";
import { formatPickup, formatRawField } from "../lib/format";
import { PlaybackInterrupted, player } from "../lib/audioPlayer";
import { MicTurns } from "../lib/micTurn";
import { captureStep } from "../lib/sentry";
import { useOpenDemo } from "../lib/useOpenDemo";
import type { CallDetail, Lines, Opening, Prescription } from "../lib/types";

export function CallScreen({ demoKey }: { demoKey: string }) {
  useOpenDemo(demoKey);
  const prescriptions: Prescription[] | null | undefined = useQuery(api.calls.prescriptions, { demoKey });
  const [prescriptionId, setPrescriptionId] = useState<Id<"prescriptions"> | null>(null);
  const selected = prescriptions?.find((item) => item._id === prescriptionId) ?? prescriptions?.[0] ?? null;
  const [openingChoice, setOpeningChoice] = useState<{ prescription: Id<"prescriptions">; opening: Opening } | null>(null);
  const [callId, setCallId] = useState<Id<"calls"> | null>(null);
  const call = useQuery(api.calls.get, callId ? { demoKey, callId } : "skip") as CallDetail | null | undefined;
  const locale = call?.locale ?? selected?.locale ?? "en-US";
  const lines = useQuery(api.lines.list, { locale }) as Lines | undefined;
  const startCall = useMutation(api.gate.startCall);
  const clipFinished = useMutation(api.gate.clipFinished);
  const listenToken = useAction(api.audio.listenToken);
  const sampleReply = useAction(api.audio.sampleReply);
  const sendReply = useAction(api.audio.sendReply);

  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [micProblem, setMicProblem] = useState<string | null>(null);
  const [clipNeedsGesture, setClipNeedsGesture] = useState(false);
  const [clipPlaying, setClipPlaying] = useState(false);
  const [answerOpen, setAnswerOpen] = useState(false);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [socketWarning, setSocketWarning] = useState<string | null>(null);
  const [cycleReset, setCycleReset] = useState(0);

  const streamRef = useRef<MediaStream | null>(null);
  const micRef = useRef<MicTurns | null>(null);
  const clipSessions = useRef(new Set<string>());
  const answerCycles = useRef(new Set<string>());
  const submittedCycles = useRef(new Set<string>());
  const terminalPlayed = useRef(new Set<string>());
  const socketReported = useRef(new Set<string>());

  if (micRef.current == null) micRef.current = new MicTurns();

  const opening = selected && openingChoice?.prescription === selected._id ? openingChoice.opening : "agent_draft";

  const releaseMic = async () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (micRef.current) {
      await micRef.current.detach();
      micRef.current = new MicTurns();
    }
  };

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      void micRef.current?.detach();
      player.stop();
    };
  }, []);

  const submitMicAnswer = useCallback(async (cycleKey: string, activeCall: CallDetail, replyNumber: number) => {
    if (submittedCycles.current.has(cycleKey)) return;
    submittedCycles.current.add(cycleKey);
    setAnswerOpen(false);
    setSubmittingAnswer(true);
    const turn = micRef.current?.submitTurn() ?? { audio: new ArrayBuffer(44), liveText: "" };
    try {
      await sendReply({
        callId: activeCall._id,
        replyNumber,
        audio: turn.audio,
        audioType: "audio/wav",
        liveText: turn.liveText,
      });
    } catch (cause) {
      setError(errorText(cause));
      submittedCycles.current.delete(cycleKey);
      answerCycles.current.delete(cycleKey);
      setCycleReset((value) => value + 1);
    } finally {
      setSubmittingAnswer(false);
    }
  }, [sendReply]);

  const runAnswerCycle = useCallback(async (activeCall: CallDetail, availableLines: Lines) => {
    const replyNumber = activeCall.repliesUsed;
    const cycleKey = `${activeCall._id}:${replyNumber}`;
    const mic = micRef.current;
    setLiveTranscript("");
    setSocketWarning(null);
    setAnswerOpen(false);
    const prepare = async () => {
      if (!streamRef.current || !mic) return false;
      try {
        const token = await listenToken({ callId: activeCall._id });
        mic.prepare(token, {
          onTranscript: (text) => setLiveTranscript(text),
          onEndTurn: () => void submitMicAnswer(cycleKey, activeCall, replyNumber),
          onSocketFailure: (cause) => {
            if (!socketReported.current.has(cycleKey)) {
              socketReported.current.add(cycleKey);
              captureStep(cause, "socket");
            }
            setSocketWarning("The live transcript dropped. Your answer can still be sent.");
          },
        });
        return true;
      } catch (cause) {
        captureStep(cause, "mic-token");
        setSocketWarning("The live transcript dropped. Your answer can still be sent.");
        return false;
      }
    };
    const tokenReady = prepare();
    const lineName = replyNumber === 0 ? "question" : "ask_again";
    const lineUrl = availableLines[lineName];
    if (lineUrl) {
      try {
        await player.playUrl(lineUrl);
      } catch (cause) {
        captureStep(cause, "playback");
      }
    } else {
      await new Promise((resolve) => window.setTimeout(resolve, 700));
    }
    void tokenReady;
    if (!submittedCycles.current.has(cycleKey) && streamRef.current) {
      mic?.begin();
      setAnswerOpen(true);
    }
  }, [listenToken, submitMicAnswer]);

  useEffect(() => {
    if (!call || call.status !== "awaiting_reply" || lines === undefined) return;
    const key = `${call._id}:${call.repliesUsed}`;
    if (answerCycles.current.has(key) || submittedCycles.current.has(key)) return;
    answerCycles.current.add(key);
    void runAnswerCycle(call, lines);
  }, [call, lines, cycleReset, runAnswerCycle]);

  const playVerifiedClip = useCallback(async (activeCall: CallDetail, key: string, automatic: boolean) => {
    if (!activeCall.clipUrl) return;
    setClipPlaying(true);
    try {
      await player.playUrl(activeCall.clipUrl);
      setClipNeedsGesture(false);
      await clipFinished({ callId: activeCall._id });
    } catch (cause) {
      if (cause instanceof PlaybackInterrupted) return;
      clipSessions.current.delete(key);
      setClipNeedsGesture(true);
      captureStep(cause, automatic ? "autoplay" : "playback");
      if (!automatic) setError(errorText(cause));
    } finally {
      setClipPlaying(false);
    }
  }, [clipFinished]);

  useEffect(() => {
    if (!call || call.status !== "clip_ready" || !call.clipUrl) return;
    const key = `${call._id}:${call.clipUrl}`;
    if (clipSessions.current.has(key)) return;
    clipSessions.current.add(key);
    void playVerifiedClip(call, key, true);
  }, [call, playVerifiedClip]);

  useEffect(() => {
    if (!call || (call.status !== "refilled" && call.status !== "handed_over") || lines === undefined) return;
    const key = `${call._id}:${call.status}`;
    if (terminalPlayed.current.has(key)) return;
    terminalPlayed.current.add(key);
    micRef.current?.cancel();
    setAnswerOpen(false);
    const lineName = call.status === "refilled" ? "placed" : "handoff";
    void (async () => {
      const url = lines[lineName];
      if (url) {
        try {
          await player.playUrl(url);
        } catch (cause) {
          captureStep(cause, "playback");
        }
      }
      await releaseMic();
    })();
  }, [call, lines]);

  const startClick = () => {
    void player.unlock();
    void beginCall();
  };

  const playClipFromCard = (activeCall: CallDetail) => {
    if (!activeCall.clipUrl || micRef.current?.isCapturing()) return;
    if (activeCall.status === "clip_ready") {
      const key = `${activeCall._id}:${activeCall.clipUrl}`;
      clipSessions.current.add(key);
      void playVerifiedClip(activeCall, key, false);
      return;
    }
    void player.playUrl(activeCall.clipUrl).catch((cause) => {
      captureStep(cause, "playback");
      setError(errorText(cause));
    });
  };

  const beginCall = async () => {
    if (!selected) return;
    setError(null);
    setMicProblem(null);
    setStarting(true);
    try {
      if (!streamRef.current && navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
          });
          streamRef.current = stream;
          await micRef.current?.attach(stream);
        } catch (cause) {
          if (
            !(
              cause instanceof DOMException &&
              (cause.name === "NotAllowedError" || cause.name === "NotFoundError" || cause.name === "NotSupportedError")
            )
          ) {
            captureStep(cause, "mic");
          }
          setMicProblem("No microphone is available, so the sample callers are ready below.");
        }
      } else if (!navigator.mediaDevices?.getUserMedia) {
        setMicProblem("No microphone is available, so the sample callers are ready below.");
      }
      const id = await startCall({ demoKey, prescriptionId: selected._id, opening });
      setCallId(id);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setStarting(false);
    }
  };

  const playSample = async (say: "right" | "wrong" | "yes") => {
    if (!call || call.status !== "awaiting_reply" || submittingAnswer) return;
    const replyNumber = call.repliesUsed;
    const cycleKey = `${call._id}:${replyNumber}`;
    if (submittedCycles.current.has(cycleKey)) return;
    submittedCycles.current.add(cycleKey);
    micRef.current?.cancel();
    setAnswerOpen(false);
    setSubmittingAnswer(true);
    setError(null);
    try {
      const sample = await sampleReply({ callId: call._id, say });
      try {
        await player.playBuffer(sample.audio, "audio/mpeg");
      } catch (cause) {
        captureStep(cause, "playback");
      }
      await sendReply({
        callId: call._id,
        replyNumber,
        audio: sample.audio,
        audioType: "audio/mpeg",
        liveText: "",
      });
    } catch (cause) {
      setError(errorText(cause));
      submittedCycles.current.delete(cycleKey);
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const resetCall = () => {
    micRef.current?.cancel();
    player.stop();
    setCallId(null);
    setError(null);
    setLiveTranscript("");
    setSocketWarning(null);
    setAnswerOpen(false);
    setSubmittingAnswer(false);
    setClipNeedsGesture(false);
  };

  const waitingForPrescriptions = prescriptions === undefined || prescriptions === null;
  const canAnswer = call?.status === "awaiting_reply" && !submittingAnswer;
  const handoffReason = call?.handoffReason ? reasonText[call.handoffReason] ?? call.handoffReason : null;
  const playbackBlocked = call?.status === "clip_ready" && clipNeedsGesture;

  return (
    <main id="top" className="app-main call-layout">
      <section id="call-intro" className="app-shell" data-screen="free">
        <div className="wrap">
          <div className="hero-text page-heading-copy">
            <h1>Pharmacy refill calls, checked before anything is written</h1>
            {!callId ? <p>{`The agent's own audio is transcribed and compared with the prescription before the caller hears it. The refill is placed only if the caller gives the right strength.`}</p> : null}
          </div>
        </div>
      </section>

      <section id="call-work" className="work-section" data-screen="free">
        <div className="wrap work-content">
          {!callId ? (
            <>
              <div className="step-heading">
                <h2>Choose a prescription</h2>
                <p>All patients and prescriptions are fictional.</p>
              </div>
              <div className="start-grid">
                <div className="panel picker-panel" data-ui>
                  {waitingForPrescriptions ? <p className="muted-block">Loading prescriptions.</p> : null}
                  <div className="prescription-list" aria-label="Choose a prescription">
                    {prescriptions?.map((prescription) => (
                      <button
                        className={`prescription-option ${selected?._id === prescription._id ? "is-selected" : ""}`}
                        type="button"
                        aria-pressed={selected?._id === prescription._id}
                        key={prescription._id}
                        onClick={() => setPrescriptionId(prescription._id)}
                      >
                        <span className="picker-copy">
                          <span className="picker-name">{prescription.name}{" "}</span>
                          <span className="picker-meta">{prescription.fields.drug} {prescription.fields.strength} {prescription.fields.unit} · {prescription.locale === "en-GB" ? "UK caller" : "US caller"}{" "}</span>
                        </span>
                        <span className="picker-rx">{prescription.rxNumber}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="panel detail-panel">
                  <h3 className="heading-3">On file</h3>
                  {selected ? (
                    <>
                      <dl className="detail-list">
                        <div><dt>Patient{" "}</dt><dd>{selected.name}{" "}</dd></div>
                        <div><dt>Drug{" "}</dt><dd>{selected.fields.drug}{" "}</dd></div>
                        <div><dt>Strength{" "}</dt><dd>{selected.fields.strength} {selected.fields.unit}{" "}</dd></div>
                        <div><dt>Count{" "}</dt><dd>{selected.fields.count}{" "}</dd></div>
                        <div><dt>Frequency{" "}</dt><dd>{formatRawField("frequency", selected.fields, selected.locale)}{" "}</dd></div>
                        <div><dt>Pickup{" "}</dt><dd>{formatPickup(selected.fields, selected.locale)}{" "}</dd></div>
                        <div><dt>Refills left{" "}</dt><dd>{selected.refillsLeft}{" "}</dd></div>
                      </dl>
                      <fieldset className="wording-control" aria-describedby="wording-note">
                        <legend>First attempt uses</legend>
                        <p className="wording-note" id="wording-note">The agent's own wording is checked unedited. Readback's wording is the safer version.</p>
                        <label>
                          <input type="radio" name="opening" checked={opening === "agent_draft"} onChange={() => selected && setOpeningChoice({ prescription: selected._id, opening: "agent_draft" })} />
                          <span>The agent's own wording{" "}</span>
                        </label>
                        <label>
                          <input type="radio" name="opening" checked={opening === "readback_rules"} onChange={() => selected && setOpeningChoice({ prescription: selected._id, opening: "readback_rules" })} />
                          <span>Readback's wording</span>
                        </label>
                      </fieldset>
                      <button className="btn btn--primary" type="button" onClick={startClick} disabled={starting || selected.refillsLeft < 1}>
                        {starting ? "Starting call" : "Start call"}
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="call-status" aria-live="polite">
                <div className="status-top">
                  <div className="status-copy">
                    <h2 className="heading-2">{call?.patientName ?? "Call"}</h2>
                    <p>{call ? (playbackBlocked ? "This clip passed, but the browser blocked the sound." : statusLine[call.status]) : "Starting the call."}</p>
                    {handoffReason ? <p className="handoff-reason">{handoffReason}</p> : null}
                    {playbackBlocked && call?.clipUrl ? (
                      <button className="btn btn--primary playback-recovery" type="button" onClick={() => {
                        const key = `${call._id}:${call.clipUrl}`;
                        clipSessions.current.add(key);
                        void playVerifiedClip(call, key, false);
                      }} disabled={clipPlaying}>Play the read-back to the caller</button>
                    ) : null}
                    {socketWarning ? <p className="mic-note">{socketWarning}</p> : null}
                    {error ? <p className="error-text" role="alert">{error}</p> : null}
                  </div>
                  <div className="status-actions">
                    {call?.status === "refilled" || call?.status === "handed_over" ? (
                      <button className="btn btn--secondary" type="button" onClick={resetCall}>Start another call</button>
                    ) : null}
                  </div>
                </div>
              </div>

              {call?.status === "awaiting_reply" ? (
                <section className="panel status-answer" aria-label="Caller answer">
                  {submittingAnswer ? (
                    <p className="answer-checking">Checking the answer.</p>
                  ) : (
                    <>
                      <div aria-live="polite" className="live-transcript">
                        {liveTranscript ? <p>{liveTranscript}</p> : <p className="muted-inline">The caller's words appear here as they are heard.</p>}
                      </div>
                      <div className="answer-actions">
                        <button className="btn btn--primary" type="button" disabled={!canAnswer || !answerOpen} onClick={() => micRef.current?.finishAnswer()}>
                          Finish answer
                        </button>
                      </div>
                      <div className="sample-group">
                        <h3>Try without a microphone</h3>
                        {micProblem ? <p className="mic-note">{micProblem}</p> : null}
                        <div className="sample-buttons">
                          <button className="btn btn--secondary" type="button" disabled={!canAnswer} onClick={() => void playSample("right")}>Play a caller with the right strength</button>
                          <button className="btn btn--secondary" type="button" disabled={!canAnswer} onClick={() => void playSample("wrong")}>Play a caller with the wrong strength</button>
                          <button className="btn btn--secondary" type="button" disabled={!canAnswer} onClick={() => void playSample("yes")}>Play a caller who just says yes</button>
                        </div>
                      </div>
                      <p className="privacy-line">Your answer is sent for transcription and not stored.</p>
                    </>
                  )}
                </section>
              ) : null}

              <div className="call-grid">
                <div className="call-column call-column--attempts">
                  <section className="panel attempts-panel" aria-labelledby="attempts-heading">
                    <h3 className="heading-3" id="attempts-heading">Clip attempts</h3>
                    {call ? <Attempts attempts={call.attempts} clipUrl={call.clipUrl} clipDisabled={call.status === "awaiting_reply"} clipDisabledReason="Available again after the call" onPlayClip={() => playClipFromCard(call)} /> : <p className="muted-block">Waiting for the first clip.</p>}
                  </section>
                </div>
                <div className="call-column call-column--evidence">
                  {call ? <CheckTable call={call} /> : null}
                  <section className="panel turns-panel" aria-labelledby="turns-heading">
                    <h3 className="heading-3" id="turns-heading">Conversation</h3>
                    <div aria-live="polite">
                      {call?.turns.length ? (
                        <ol className="turn-list">
                          {call.turns.map((turn) => (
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
                      ) : (
                        <p className="muted-block">The agent and caller turns appear here.</p>
                      )}
                    </div>
                  </section>
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
