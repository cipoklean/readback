# Readback

**A gate for pharmacy voice agents: no refill is written until the audio and the caller both check out.**

> Voice agents read refills back to callers, but nobody checks what the audio actually said. When it is wrong, or the
> caller just says "yes", the wrong refill goes through. Readback transcribes the agent's own clip, compares it with the
> prescription field by field before the caller hears it, then asks for one detail back before Convex writes anything.

- **Live app:** https://readback-lime.vercel.app
- **Results:** [RESULTS.md](RESULTS.md), measured on real audio
- **Build log:** [hackathon.md](hackathon.md), for [Build Break](https://buildbreak.sh)
- **Stack:** Convex, AssemblyAI, Sentry

All patients and prescriptions are fictional.

## Run the tests

```bash
git clone https://github.com/cipoklean/readback.git
cd readback
npm install
npm test
```

**220 tests pass in about 5 seconds, with no keys, no sign-up and no network.** Verified on a clean clone of this
repository. They test the gate itself:

- the check engine, field by field: wrong drugs, mg for mcg either way, dose and count swapped, AM for PM, day and month
  swapped, and correct phone numbers left alone
- the 39 scored cases in [`tests/cases.json`](tests/cases.json), six of them transcribed from real audio
- 5,000 random clips, and every strength against every reply: a pass only when the clip or the caller really said the
  stored value
- the server-side gate with convex-test: one write only, and never after a wrong strength, a bare "yes" or a changed
  prescription. The browser can never mark anything as verified
- spoken-number parsing, from "two fifty" to "one oh five"
- the microphone buffering and the shared clip player in the browser

For deeper proof:

| Check | Command | Needs |
|---|---|---|
| Types and lint | `npm run lint` | nothing |
| The measurements behind [RESULTS.md](RESULTS.md) | `npm run results` | an AssemblyAI key and a small amount of credit |
| The live site, end to end | `node scripts/ui-check.mjs https://readback-lime.vercel.app --no-shots` | a Chromium browser |


## Why this matters

- In August 2026, Kinney Drugs [took its AI assistant off incoming calls](https://www.wcax.com/2026/08/07/kinney-drugs-pulls-back-ai-phone-assistant-after-hundreds-customer-complaints/)
  after hundreds of complaints, including incoherent calls and wrong dosages.
- One customer [couldn't make out the drug name and approved the refill anyway](https://vtdigger.org/2026/07/29/a-pharmacy-chain-in-vermont-implemented-ai-for-efficiency-its-led-to-delays-incorrect-information-and-privacy-concerns/).
  A "yes" is not proof that the caller heard the right thing.
- Reading details back works when someone checks: in three laboratories it
  [caught 29 errors in 822 phone calls](https://pubmed.ncbi.nlm.nih.gov/15198350/), adding about 13 seconds a call.

## How it works

```
 prescription (7 fields)
        |
        v
 word the read-back --> speak it --> transcribe that exact clip, with no hints
        ^              (AssemblyAI)              (AssemblyAI)
        |                                              |
        |                                              v
        +---- reword the fields that failed <-- check each field
                    (2 retries at most)                |
                                                       | all 7 match
                                                       v
                                  store the clip, play that clip to the caller
                                                       |
                                                       v
                                     "What strength is on your bottle?"
                                                       |
                       live transcript in the browser, and the server
                          transcribes the same reply for itself
                                                       |
                                                       v
                                    one Convex mutation decides
                          |                            |                      |
                    right strength            wrong or unclear         wrong twice, or the
                          |                            |              prescription changed
                          v                            v                      v
                  write the refill once         ask once more       hand over, write nothing
```

## Architecture

| Part | What it does | Where |
|---|---|---|
| Convex mutations | Re-check every clip, decide every reply, write the refill once and only if the prescription hasn't changed | `convex/gate.ts` |
| Convex actions | Speak, transcribe, mint short-lived microphone tokens | `convex/audio.ts` |
| Convex file storage | Holds only clips that passed | `convex/audio.ts` |
| Convex queries | Keep the Call screen and the dashboard live | `convex/calls.ts` |
| Convex scheduler and crons | Prepare audio, close calls with no answer, delete old demos | `convex/gate.ts`, `convex/crons.ts` |
| Rate limiter component | Protects the public demo | `convex/limits.ts` |
| AssemblyAI TTS-1.1 | The agent's voice (`assemblyai-tts-1-1`) | `convex/lib/assembly.ts` |
| AssemblyAI Sync speech-to-text | Listens to the agent's clip and to the caller's reply (`universal-3-6-pro`) | `convex/lib/assembly.ts` |
| AssemblyAI streaming | Live transcript in the browser (`assemblyai-stt-3-7-realtime-agent`) | `src/lib/micTurn.ts` |
| Sentry | Blocked clips, failed read-backs and provider errors from Convex; microphone, socket and playback errors from the browser | `convex/sentry.ts`, `src/main.tsx` |
| Check engine | Compares a transcript with the stored fields. Plain TypeScript, no AI | `convex/lib/check.ts`, `convex/lib/reply.ts` |

## Try it in 5 minutes

1. Open https://readback-lime.vercel.app with your sound on. No sign-in is needed.
2. Pick **Imogen Hartley**, a UK caller, and press **Start call**. The agent's own sentence says "05/01/2027". The voice
   reads it as May 1st, so Readback blocks attempt 1, rewords it and plays only the fixed clip.
3. When it asks for the strength, say "twenty-five", or press **Play a caller with the right strength**. The refill is placed.
4. Start another call with **Marcus Bell** and press **Play a caller with the wrong strength** twice. The caller says yes, but
   to 50 mg instead of 15. Readback asks again, then hands over. Nothing is written.
5. Open **Dashboard**, or copy its link to another device, and watch the next call arrive live.

## Safety and privacy

1. Everything is fictional. Readback isn't connected to a pharmacy and gives no medical advice.
2. It only refills an existing prescription. It never changes a drug, dose or quantity.
3. Caller audio is transcribed and discarded. Only checked agent clips and transcripts are stored, and demos are deleted after 48 hours.
4. The browser never gets the AssemblyAI key. It gets a token that opens one streaming session.
5. The browser can't mark anything as verified. Its live transcript can block a match, but never make one.
6. The listener is never told what to expect, because a hint could make a wrong clip look right.
7. If anything fails or is unclear, it stops and hands over.

## Engineering highlights

Measured on 23 December 2026 with real audio. Every transcript is in [`results/`](results/).

- **Read-back clips:** for UK callers, the agent's own sentence said all seven details correctly in 3 of 24 clips. Every clip
  Readback released did, 24 of 24. US clips were right both ways, 24 of 24. The UK dates were chosen to be readable in either order.
- **A second listener:** a different company's model heard all seven details in 5 of 16 raw clips and 15 of 16 released ones.
- **It found a tenfold error:** that second listener heard "two five milligrams" as 2.5 mg. The first listener had passed those
  clips. The read-back now says "25 milligrams" before the digits.
- **39 of 39 scored cases** decided correctly when spoken aloud, including wrong drugs, mg for mcg, swapped dose and count, and AM for PM.
- **32 fresh replies:** 30 decided correctly, and none of the 10 wrong or missing strengths was accepted. The other two were asked again.
- **About 2.2 seconds** (median) to speak and check one clip.
- **220 automated tests**, one of which checks 5,000 random clips field by field.
- **A browser check** runs all three demo calls against production, including one through the microphone path with recorded audio.
  It also blocks the sound on purpose to test recovery, and checks both screens at phone width.

## Repository structure

```
convex/
  schema.ts          tables for demos, prescriptions, calls, attempts, turns and refills
  gate.ts            the mutations that check, decide and write
  audio.ts           speaking, listening and microphone tokens
  calls.ts           live queries
  lib/check.ts       field-by-field check of a clip
  lib/reply.ts       check of the caller's strength
  lib/wording.ts     read-back wording and retry rules
  lib/numbers.ts     spoken numbers to digits
src/                 Call screen, dashboard and microphone
tests/               unit tests, convex-test tests and scored cases
scripts/results.ts   runs the measurements and writes RESULTS.md
scripts/ui-check.mjs browser check with a fake microphone
results/             every transcript behind RESULTS.md
```

## Run the app locally

```bash
npm install
npx convex dev --once
npx convex env set ASSEMBLYAI_API_KEY    # asks for the value
npx convex env set SENTRY_DSN            # optional
npx convex dev --once
npx convex run lines:prepare             # speaks and checks the agent's fixed lines
npm run dev
```

Deploy your own with `npx convex deploy` for the backend and `npx vercel --prod` for the site, which needs
`VITE_CONVEX_URL` and `VITE_SENTRY_DSN`.

## Attribution

The rules for dates, digits, units and decimals come from SayGuard, part of
[EchoProof](https://github.com/cipoklean/echoproof), a tool I wrote before Build Break. They are rewritten in TypeScript here.
Everything else in this repo was built for Build Break.
