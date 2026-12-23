# Results

Run 2026-12-23 10:54 UTC with real audio. Voice: `assemblyai-tts-1-1`. Listener: `universal-3-6-pro`, with no hints about what to expect.
Every transcript is in [`results/live.json`](results/live.json). Rerun with `npm run results`.

## Read-back clips: does the caller hear the stored details?

8 prescriptions, for UK and US callers, 3 runs each. "Raw" is the agent's own sentence, played as it comes. "Readback" is the clip the gate released. A clip counts only if all seven fields were heard correctly.

| | Raw | Readback | Needed a retry |
|---|---|---|---|
| UK callers | 3 of 24 | 24 of 24 | 1 |
| US callers | 24 of 24 | 24 of 24 | 0 |
| **All** | 27 of 48 | 48 of 48 | 1 |

What went wrong in the raw clips:

- pickupDate: day and month swapped: 21

Speaking and checking one Readback clip took 2.2 s at the median and 2.5 s at the 90th percentile.

### A second listener

The gate releases a clip because its own listener heard the right values, so its pass rate alone proves little. These are the first run's 16 raw and 16 released clips, transcribed afterwards by a different company's model (OpenAI Whisper small.en) and put through the same field check:

| | Raw | Readback |
|---|---|---|
| All seven fields heard correctly | 5 of 16 | 15 of 16 |

Fields it heard differently in raw clips: drug 5, pickupDate 7, pickupTime 3. In released clips: drug 1. Its drug misses are misspellings of the right name. A released clip also spells the name out, so those letters usually settle it.

Released clips the second listener heard differently:

| Clip | Field | Transcript |
|---|---|---|
| mirtazapine, en-GB, run 1 | drug (metazopine) | Let me read back your refill. The medicine is metazopine, spelled M-I-R-T-A-Z-A-P-I-N-E. The strength is 15 milligrams. Digit by digit, that's one, five. The quantity is 28 tablets. Take it once a day. Pickup is on the 3rd of February, 2027, at 940 in the morning. |

## 39 scored cases, spoken aloud

Each line in [`tests/cases.json`](tests/cases.json) was spoken, transcribed and judged: wrong clips that must be blocked, right ones that must pass, and caller replies. "Raw" is an agent with no gate, which plays every clip and takes every reply as a yes, so it is right only when nothing is wrong.

| Group | Raw | Readback |
|---|---|---|
| UK date | 1 of 3 | 3 of 3 |
| Clean | 2 of 2 | 2 of 2 |
| Decimal | 3 of 4 | 4 of 4 |
| mg/mcg | 1 of 4 | 4 of 4 |
| Dose vs count | 1 of 3 | 3 of 3 |
| Chunked numbers | 5 of 7 | 7 of 7 |
| Frequency | 0 of 1 | 1 of 1 |
| AM/PM | 0 of 3 | 3 of 3 |
| Wrong drug | 0 of 2 | 2 of 2 |
| Sound-alike drugs | 0 of 3 | 3 of 3 |
| Short yes | 1 of 4 | 4 of 4 |
| Short reply | 1 of 1 | 1 of 1 |
| Contradiction | 0 of 2 | 2 of 2 |
| **All** | 15 of 39 | 39 of 39 |

## 32 fresh replies

Written after the reply check was finished, spoken by three other voices, and not used to tune it.

- Right decision: 30 of 32
- Wrong or missing strength accepted: 0 of 10
- Right strength not accepted: 2 of 22

| Stored | Said | Heard | Should be | Was |
|---|---|---|---|---|
| 15 mg | One five milligrams. | 1.5 mg. | match | mismatch |
| 0.5 mg | Point five. | 5. | match | mismatch |

## Bugs these runs found

- The first run on 23 December scored 38 of 39 cases. "Two, five." was transcribed as "2, 5." and read as two numbers. The parser was fixed and everything was run again.
- The second listener heard "two five milligrams" as 2.5 milligrams in 3 of 16 released clips. The gate had passed them, because its own listener heard 25. The read-back now says the full number first: "25 milligrams. Digit by digit, that's two, five."
- A correct 12.5 mg clip was refused because its digits were transcribed as "1, 2.5". The check now reads those digits together.

## What this doesn't show

- Most of these pickup dates can be read in either order (day 12 or lower), because that is the case being tested. About a third of the days in a year are like that, so the raw UK failure rate here is higher than it would be on random dates.
- The voices and callers are synthetic and the audio is clean. Phone lines, accents and background noise will do worse.
- A verified clip means a model heard the right values. It doesn't prove that every person will.
