# Hackathon log

- **Project:** Readback
- **Event:** Build Break
- **What it does:** Checks that a pharmacy voice agent's read-back said the stored refill details, and that the caller answered with the right strength, before Convex writes the refill.
- **Live app:** not deployed
- **Repo:** none
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** none
- **Partner stack:** convex
- **Convex features:** schema, tables, indexes, mutations, file storage ids
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-23T08:11:28Z
- **Last updated:** 2026-12-23T08:11:29Z

## Partner evidence

- **Convex:** schema and indexes, plus the mutations that check each clip and decide each refill (`convex/schema.ts`, `convex/gate.ts`)

## Existing work used

SayGuard is a tool I wrote before Build Break, in October 2026, as part of EchoProof
(https://github.com/cipoklean/echoproof). Readback is a new app in a new repo. Its rules for
locale-aware dates, digit-by-digit numbers, units and decimals are rewritten in TypeScript from
SayGuard's Python (`convex/lib/wording.ts`, `convex/lib/numbers.ts`, `convex/lib/fields.ts`). The
field-by-field checker, the reply check and the Convex gate are new.

## Log

### 2026-12-23 - 964fca6
Set up the app, then built the part everything else depends on: a check engine that compares seven
stored fields with what a transcript says, one by one (`convex/lib/check.ts`). Added the read-back
wording, the check on the caller's strength (`convex/lib/reply.ts`) and the decision rules.
The Convex mutations store every attempt, accept a clip only if it passes, and write a refill once,
only if the prescription hasn't changed (`convex/gate.ts`). 39 scored cases and the unit tests pass.
No audio, screens or deployment yet. Convex features: schema, indexes, mutations.
