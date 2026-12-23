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
- **Last updated:** 2026-12-23T11:25:39Z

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
