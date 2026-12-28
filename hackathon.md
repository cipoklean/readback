# Hackathon log

- **Project:** Readback
- **Event:** Build Break
- **What it does:** Checks that a pharmacy voice agent's read-back said the stored refill details, and that the caller answered with the right strength, before Convex writes the refill.
- **Live app:** https://readback-lime.vercel.app
- **Repo:** https://github.com/cipoklean/readback
- **Frontend:** Vercel
- **Convex deployment:** https://coordinated-cricket-321.convex.cloud
- **Components:** @convex-dev/rate-limiter
- **Partner stack:** convex, assemblyai, sentry
- **Convex features:** schema, indexes, queries, realtime queries, mutations, actions, scheduled functions, crons, file storage
- **Auth:** none
- **AI models:** assemblyai-tts-1-1, universal-3-6-pro, assemblyai-stt-3-7-realtime-agent
- **Started:** 2026-12-23T08:11:28Z
- **Last updated:** 2026-12-28T09:25:48Z

## Partner evidence

- **Convex:** holds the calls, checks every clip, decides every reply and writes each refill once in one transaction, and keeps both screens live (`convex/schema.ts`, `convex/gate.ts`, `convex/audio.ts`, `convex/calls.ts`, `convex/crons.ts`)
- **AssemblyAI:** speaks the read-back, transcribes that exact clip and the caller's reply, and streams a live transcript in the browser (`convex/lib/assembly.ts`, `convex/audio.ts`, `src/lib/micTurn.ts`)
- **Sentry:** reports blocked clips, failed read-backs and provider errors from Convex, and microphone, socket and playback errors from the browser (`convex/sentry.ts`, `src/main.tsx`, `src/lib/sentry.ts`)

## Existing work used

SayGuard is a tool I wrote before Build Break, in October 2026, as part of EchoProof
(https://github.com/cipoklean/echoproof). Readback is a new app in a new repo. Its rules for
locale-aware dates, digit-by-digit numbers, units and decimals are rewritten in TypeScript from
SayGuard's Python (`convex/lib/wording.ts`, `convex/lib/numbers.ts`, `convex/lib/fields.ts`). The
field-by-field checker, the reply check, the Convex gate and both screens are new.

## Log

### 2026-12-23 - 964fca6
Set up the app, then built the part everything else depends on: a check engine that compares seven
stored fields with what a transcript says, one by one (`convex/lib/check.ts`). Added the read-back
wording, the check on the caller's strength (`convex/lib/reply.ts`) and the decision rules.
The Convex mutations store every attempt, accept a clip only if it passes, and write a refill once,
only if the prescription hasn't changed (`convex/gate.ts`). 39 scored cases and the unit tests pass.
No audio, screens or deployment yet. Convex features: schema, indexes, mutations.

### 2026-12-23 - 477e1b3
Connected real audio. Convex speaks the read-back, transcribes the same clip without hints, blocks it if any field is wrong,
rewords and retries, and stores only the clip that passed. The caller's reply is transcribed again on the server, so the
browser's transcript can block a refill but never approve one (`convex/audio.ts`, `convex/gate.ts`). Added separate demo
sessions, rate limits and cleanup (`convex/demos.ts`, `convex/limits.ts`, `convex/crons.ts`) and Sentry reports.
A second listener heard "two five milligrams" as 2.5 mg, so the read-back now says "25 milligrams" before the digits.
Convex features: actions, file storage, scheduled functions, crons, component.

### 2026-12-23 - d026e37
Built the Call screen and the live dashboard, with a microphone path and sample callers for anyone without one
(`src/screens/`, `src/lib/micTurn.ts`). Measured everything on real audio: 27 of 48 raw clips and 48 of 48 released clips said
all seven details correctly, and 39 of 39 spoken cases were decided correctly (`RESULTS.md`, `scripts/results.ts`).
Deployed to Vercel and a Convex production deployment, then ran all three demo calls there in a real browser
(`scripts/ui-check.mjs`). Convex features: realtime queries.

### 2026-12-23 - e56c9fd
Fixed four things found by a judge-style test of the live app. The read-back played from a hidden audio element while the
visible player stayed at 0:00, so the call looked stalled. One player, unlocked by the Start call click, now plays the clip and
shows its progress. If the browser blocks or stalls the sound, a large "Play the read-back to the caller" button takes the place
of the status and the failure goes to Sentry (`src/lib/audioPlayer.ts`, `src/screens/CallScreen.tsx`). Replay is off while the
microphone is open, so the agent's own voice can't answer for the caller. Every call now starts from the agent's own wording
(`convex/demos.ts`), receipt text is separated, and the live dashboard fits on a phone. The browser check now uses the browser's
real autoplay policy and covers both screens at 390 px (`scripts/ui-check.mjs`).

### 2026-12-23 - 40af16e
Recording the demo video showed that every field read "Flagged" while the first clip was still being checked. Fields now read
"Checking" until there is a result (`src/components/CheckTable.tsx`), and the browser check covers it (`scripts/ui-check.mjs`).

### 2026-12-24 - demo video
Recorded the demo video end to end against the live site: the UK date block and fix, the wrong-strength handover, and the live
dashboard, with narration and captions. All audio in the video is real output from the deployed app and its test clips.

### 2026-12-24 - submission polish
Reordered the README so a judge can verify the project first and read second: the test commands are now near the top,
with what the 220 tests prove and what each deeper check needs. Confirmed on a clean clone of the public repository:
`npm install`, `npm test` (220 passed in about 5 seconds), `npm run lint` and `npm run build` all pass with no keys or setup.

### 2026-12-28 - Week 3: live WebSocket crash
Sentry caught two production issues on the live demo. RETRY-RECEIPT-K was a `TypeError` during the Convex client
connect on Chrome Mobile 158 (Android 10): a browser wrapper around `window.WebSocket` called the native constructor
without `new`, and the error reached the React error boundary, replacing the whole app with the error screen.
RETRY-RECEIPT-J was a `NotSupportedError` from the microphone step on Linux Chrome, which the sample-caller fallback
already handles.

Readback now gives both Convex (`src/main.tsx`) and the AssemblyAI live transcript (`src/lib/micTurn.ts`) a safe
WebSocket constructor. It always builds sockets with `new`, falls back to the `WebSocket` from a hidden same-origin
iframe if `window.WebSocket` throws that `new`-operator `TypeError`, and shows a plain message instead of the error
screen if no working WebSocket exists. `beginCall` no longer sends `NotSupportedError` to Sentry, and a unit test
covers the constructor when `window.WebSocket` only accepts construction with `new` (`tests/safe-websocket.test.ts`).
