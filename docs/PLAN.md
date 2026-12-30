# French tutor: milestone 0 plan

Checked against official docs on 2026-12-28. Nothing here has been built or measured yet.

## Architecture

```
Browser (PC or Android PWA)                     Cloudflare Worker (free plan)
  UI, push-to-talk, subtitles, cards  -- login --> /api/login     sets a session cookie
  TalkingHead + own lip-sync (avatar) -- cookie -> /api/token     cap check, then mints a Gemini token
  VoiceProvider interface             -- cookie -> /api/progress  words, mistakes, sessions, spend
        |                                                 |
        | WebSocket, short-lived token                    +-- D1 database (SQLite)
        v                                                 +-- Gemini API key (Worker secret)
  Gemini Live API
```

Audio goes straight from the browser to Google, which keeps latency low. The Worker only handles
login, tokens and saved data. The instructor prompt is built on the Worker and locked into the
token, so the browser cannot change it.

## Stack

| Part | Choice | Why |
| --- | --- | --- |
| Voice | `gemini-live-1` | Google's current production voice model. Supports French, transcripts, tool calls and push-to-talk |
| Voice transport | WebSocket (`BidiGenerateContent`) | Push-to-talk does not work over Google's WebRTC option. This API also lets us cap context size |
| Session summaries | `gemini-3.5-flash-lite` | $0.30 in / $2.50 out per 1M tokens; well under a cent per session |
| Frontend | TypeScript + Vite, no UI framework | Few screens, and the 3D canvas does most of the work |
| PWA | `vite-plugin-pwa` | Generates the install manifest and the offline cache |
| Avatar | TalkingHead 1.8.2 (three.js) + own lip-sync in `src/lips/` | TalkingHead is MIT. The lip-sync matches her transcript to her voice, because HeadAudio was trained only on English |
| Movement | Own rules in `src/motion.ts`, `src/hands.ts` and `src/arms.ts` | Nods, brows, blinks, glances and hand gestures follow her words and phrases. The library moves the head and eyes at random, so only its breathing is used |
| Spaced repetition | `ts-fsrs` | MIT implementation of FSRS, so we do not write our own scheduler |
| Tests | Vitest | Scheduling, cost tracking, token endpoint |

**How key features work**
- **Correction cards:** the model calls a `show_correction` tool with what you said, the better version and the reason.
- **Replay:** each of her turns is kept in memory. Slow replay is the same audio time-stretched, so it costs nothing.
- **Memory:** a short summary, due words and recent mistakes go into the next session's prompt. Old sessions are never replayed.
- **Avatar:** one GLB plus a small config file. Audio-only mode skips loading 3D entirely.

## Hosting and login

**Cloudflare Workers + D1, free plan.** One deploy covers the site, API and database, with HTTPS on a
free `workers.dev` address. The limits (100,000 requests a day, 5 GB of storage) are far above one user's needs.

**Login:** one long random passphrase, entered once per device, then a long-lived secure cookie, with
rate-limited attempts. I looked at Cloudflare Access, which needs no login code, but it signs you out at
least monthly through a redirect page. That works against "one tap to hearing her speak".

## Monthly cost at 15 minutes a day

Hosting is $0. Voice is the only real cost. Audio is about $0.005/min in and $0.018/min out, but Google
also **re-bills the whole conversation so far on every turn**. `gemini-live-1` is documented to discount
that repeated part by 95%, automatically but without a guarantee.

| Case (15 min, 30 days) | Per session | Per month |
| --- | --- | --- |
| Caching works as documented | $0.21 to $0.23 | **about $6 to $7** |
| No caching, context capped | $0.92 | **about $28** |
| No caching, no context cap, twice the turns | $3.10 | about $93 |

Assumes 3 turns a minute, you talking 4.5 minutes and her 7.5, a 2,500-token prompt, and all 15 minutes
live. Review and recap can run partly without the live model, which lowers it. Milestone 1 measures the real figure.

**Spending protection, in layers**
1. Context is capped in every session, so the third row should not happen.
2. The Worker refuses new tokens at your cap (default $25). It reserves an estimated session cost up front, so a crashed session still counts.
3. Each token starts one session and expires shortly after the planned length.
4. You set a spend cap on the Google project too. Google calls it experimental, with about 10 minutes of lag.
5. Use prepaid credit with auto-reload off.

## Risks

| Risk | Plan |
| --- | --- |
| **She may accept bad French.** Speech models tend to hear what you meant, and transcripts can tidy up your mistakes | Milestone 1 test: say 10 deliberate mistakes and count how many she catches. Cards use her judgement, not just the transcript |
| **French lip-sync may look off.** The first version guessed sounds with a model trained only on English | Replaced: her words are turned into French or English sounds, then lined up with her voice before it is heard. If no transcript arrives, the mouth follows her volume |
| **Slow, simple French may drift** back to normal speed | Prompt first, then voice choice. Slow replay always works |
| **Accent in a mixed-language voice.** Leaving the language unset defaults to US English conditioning | Compare `fr-FR` with unset, listening to both her French and her English |
| **Phone performance** | Target 30 fps, compressed GLB, audio-only fallback |
| **Google changes models often** | The `VoiceProvider` interface; `gemini-4-live` works on the same API |

## Corrections to the brief

- **"Native audio" models:** the older Gemini 2.5 ones are superseded. Use `gemini-live-1`. `gemini-live-duplex-1` is a poor fit: it is optimized for English, has no push-to-talk, and would cost about $40 a month.
- **Use the paid tier.** On the free tier Google may use your voice data to improve products, and human reviewers may read it.
- **Test avatar:** `mpfb.glb` is the only bundled avatar that is CC0 (no restrictions). It is 37 MB and Cloudflare's per-file limit is 25 MiB, so it needs compressing. The other bundled avatars are non-commercial.

## MetaHuman (milestone 6)

**License: fine for this.** Epic allows MetaHumans in any engine, with no royalty outside Unreal and no seat
fee at your scale. Epic removed the clause restricting MetaHuman use with AI on 2026-10-30. The MetaHuman
FAQ page still shows the old wording, but it only barred training or testing AI, not an AI-voiced character.

**How it works:** design her in UE 5.8, export with the open-source
[metahuman-to-glb](https://github.com/creategamecharacters/metahuman-to-glb), then run this repo's converter, which
handles the skeleton, speech shapes, scale and compression. Steps and limits: [AVATAR.md](AVATAR.md).

## Milestone 1 scope

A bare page with login, push-to-talk, live voice and the test avatar, run locally and then deployed so the
phone can be tested. No lessons, saved progress or styling. The report will cover:
- time from releasing the button to hearing her (median and worst), on PC and phone
- mistakes caught out of 10
- lip-sync quality in French, with a recording
- cost per 10 minutes, and whether the caching discount appears on the bill
- phone frame rate

## Sources

- Gemini: [Live overview](https://ai.google.dev/gemini-api/docs/live-api), [pricing](https://ai.google.dev/gemini-api/docs/pricing), [billing per turn](https://ai.google.dev/gemini-api/docs/live-api/best-practices), [caching](https://ai.google.dev/gemini-api/docs/caching), [tokens](https://ai.google.dev/gemini-api/docs/live-api/ephemeral-tokens), [push-to-talk limits](https://ai.google.dev/gemini-api/docs/live-api/live-interactions), [spend caps](https://ai.google.dev/gemini-api/docs/billing), [terms](https://ai.google.dev/gemini-api/terms)
- Avatar: [TalkingHead](https://github.com/met4citizen/TalkingHead)
- Epic: [MetaHuman license FAQ](https://www.metahuman.com/license), [EULA](https://www.unrealengine.com/eula/unrealengine), [EULA change log](https://www.unrealengine.com/eula-change-log/unreal)
- Cloudflare: [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [limits](https://developers.cloudflare.com/workers/platform/limits/), [Access sessions](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/)

## Changes since this plan

- **Milestone 2** added a second listener (`gemini-3.5-flash-lite`), because the live model praised small slips. Measured
  cost is about $0.35 per 10 minutes, without any reliable cache discount.
- **Milestone 3** became a coach with a 10-unit path from zero, instead of separate scenarios.
- **Sync, phone and reminders** moved to milestone 5. Until then progress is saved on the PC, in a local copy of the
  same database (D1), and has to be copied across when the app is deployed.
- **Milestone 4** is typing, more units and free conversation. **Milestone 6** is the custom avatar, built from a MetaHuman.

## Next milestones (added 2026-12-29)

**New end goal:** a polished app that can be given to someone else, who runs it with their own Gemini key. Looks and ease
of use come first, then the lessons, then packaging. Stop after each milestone, as before. Milestone 5 (phone, sync,
reminders) stays on hold; parts of it may return in milestone 11.

| Milestone | What it adds | Done when |
| --- | --- | --- |
| **7. The café and a new lesson screen** | Camille sits at a café table and fills the window. Controls, subtitles and corrections sit on top of the scene. The space bar is shown as the way to talk, with clear signs for listening, thinking and speaking. Soft café sound with a volume control | A lesson runs start to finish without scrolling, and it is always clear whose turn it is |
| **8. The rest of the app** | Home, path, chat, typing, recap and settings get the same look. Transcript and measurements move out of sight | No screen looks like a test page |
| **9. Livelier Camille** | Seated poses, hands on the table, a cup to hold, smoother changes between listening, thinking and talking, and reactions to right and wrong answers | A ten-minute lesson shows no stiff or repeated movement |
| **10. More places** | A bookshop first, then others such as a park bench or a train. Places match the scene of the unit, and can be chosen for free conversation | A new place is a set of files, with no code changes |
| **11. Lessons** | Listening practice with short stories, more units, and a review of how the lessons feel | Agreed when we get there, after some weeks of real lessons |
| **12. Give it to someone** | An installer or one-click start, a first-run guide for getting and testing a Gemini key, backup of progress, and an avatar that may be shared | Someone else sets it up without help |

**How the places are made:** modelled in Blender 5.2, which is installed. The camera barely moves, so the room can be
rendered in Blender as a high-quality background, with only Camille, the table and small moving things such as steam drawn
live. That looks better and runs faster than a full live 3D room. Her lighting has to match the picture.

**Milestone 7 is built.** Camille sits in a rendered café (`tools/places/`, [PLACES.md](PLACES.md)), and the lesson fills the window.
The room was modelled for this app. The sound is a real café recording under CC0, so both may be passed on.

**Milestone 8 is built.** The café is the backdrop of every screen. Today's lesson, the week and extra practice are on the left, and the
path is a menu on the right. Settings open in their own window, which also holds the transcript and measurements of the last lesson.

**Milestone 9 is built.** She rests her hands in different ways, shifts in her seat, looks around the café while she waits, and drinks from her
cup. She takes in an answer before she thinks about it, and her face shows how it went before she speaks.
Her breaths differ in length and depth, and she takes one before a phrase. Her tongue moves with t, d, n, l, k, r and th. A simulated ten-minute lesson in
`test/sip.test.ts` checks for jumps, frozen moments and a cup in the way.

**Milestone 10 is built.** There are a bookshop, a park and a train beside the café. Each unit has its place, and a free conversation can happen
anywhere. A place is a folder that Blender writes, and the app finds it by itself.

**Milestone 11, as agreed on 2026-12-29:** listening stories, in some daily lessons and behind their own button. The pace stays as it is.
Left out for now: making your own sentences, scenes with a goal, and units after the twentieth.

**Milestone 11 is built.** Every second daily lesson has a one-minute story with two questions, in place of the second round of the scene. The Story
button gives a longer one, about four minutes. `gemini-3.6-flash` writes each story from phrases the student has met, code checks the words, and a
second pass corrects the French. That takes 3 to 7 seconds while Camille loads, and costs about $0.01. She reads it word for word, and afterwards
the text can be read on the start page.

**Level test, added on 2026-12-29:** a spoken test that can be taken at any time. The questions are fixed in `worker/level.ts`: seven steps of three
questions, in three versions that take turns. Camille asks and stops when a step fails. Afterwards `gemini-3.6-flash` marks each answer from the
transcript, and code turns the marks into a level, so she does not judge her own student. The first five steps match units 1 to 20. The A1 to B1
names are estimates, not an official result. Skipping ahead is offered, never automatic.

**Milestone 12, as agreed on 2026-12-29:** a ZIP for Windows that is given away free to people the owner knows. Each person sets up and pays for
their own Gemini account, and the app shows them how.

**Milestone 12 is built.** `npm run package` makes the ZIP. It holds the page, Camille, Node.js and one server file, so nothing has to be installed.
The server is the same code as on Cloudflare, with SQLite on the person's own disk, and only that computer can reach it. The start file signs the
browser in, so there is no passphrase. The key and the progress stay in `%LOCALAPPDATA%\FrenchTutor`, outside the app's folder, so a new version
can replace the old one. Settings can save and restore a backup.

What was settled, checked on 2026-12-29:
- **Camille may be handed out inside the app.** Epic's [MetaHuman page](https://www.metahuman.com/license) allows these characters in other engines and
  interactive apps, without royalties. The [Unreal license](https://www.unrealengine.com/eula/unreal) names character models as something that may be
  passed on. She may not be used to train AI. The older "Unreal only" rule in the
  [content license](https://www.unrealengine.com/eula/content) is about characters downloaded from MetaHuman Creator, and Camille was made inside
  Unreal 5.8. This is a reading of the texts, not legal advice.
- **Google's rules** ([terms](https://aistudio.google.com/docs/terms)): 18 or older, in a supported country, and with billing in the EEA, Switzerland
  and the UK. The terms also say the API is "not for consumer use". Settle that before offering the app to the public.
- **Not signed:** Windows may warn about an unknown publisher. A signing certificate costs money.