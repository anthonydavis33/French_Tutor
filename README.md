# French tutor

A personal app for practising spoken French with an AI teacher. The plan is in [docs/PLAN.md](docs/PLAN.md).

**Status: milestone 3.** Camille coaches you along a path of 10 short units, starting with "Bonjour". She remembers
what you know, brings phrases back just before you would forget them, and sets the pace from how you are doing.

## Set up (Windows)

You need [Node.js](https://nodejs.org) 24 or later.

1. In this folder, run:

   ```powershell
   npm install
   ```

2. In [Google AI Studio](https://aistudio.google.com/api-keys), create an API key in a project on the **paid tier**.
   Choose prepay, leave auto-reload off, and set a monthly cap on the [Spend page](https://aistudio.google.com/spend).
   On the free tier, Google may use your voice data and people may review it.
3. If there is no `.dev.vars` file, copy `.dev.vars.example` to `.dev.vars` and choose a passphrase of 20 or more characters.
4. Paste the key after `GEMINI_API_KEY=` in `.dev.vars`. Git ignores this file. Never commit it.

## Run on the PC

```powershell
npm run dev
```

Open http://localhost:5173 in Chrome or Edge, sign in with the passphrase from `.dev.vars`, and press **Start today's lesson**.
Hold the blue button or the space bar while you speak.

To try the page without a key or any cost, open http://localhost:5173/?mock. She answers with a buzz.

## Run on the phone

The phone needs HTTPS to use the microphone, so deploy to Cloudflare. Sign in once:

```powershell
npx wrangler login
```

Then deploy. This runs the tests, builds, and uploads the two secrets from `.dev.vars`:

```powershell
npm run deploy
```

Open the `workers.dev` address it prints in Chrome on the phone.

## How the coaching works

- **A lesson** takes about 12 minutes: a warm-up from memory, a few new phrases, a short scene, and a recap. **Just 2
  minutes** is a quick review that counts just as much. Both end by themselves after she says goodbye.
- **Learned** means you said a phrase correctly, before hearing it in that lesson, on two different days. The app decides
  this from the transcript and the listening check, not from Camille's praise.
- **Review** uses the FSRS schedule. A phrase you remember comes back after a longer gap each time. One you only repeated
  comes back the next day. Your corrected mistakes come back too.
- **Pace:** you get 2 to 5 new phrases, depending on how the last lesson went. The next unit opens once you have
  remembered about four out of five phrases in the current one.
- **The weekly goal** counts days with at least three answers, Monday to Sunday. Change it in **Settings**.
- **The spending cap** is checked before every lesson. It uses this app's own estimate, so also set a cap in Google AI Studio.

The units and phrases are in `worker/path.ts`. Add new phrases at the end of a unit, because progress is saved by position.

### Your progress file

Progress is saved in the `data` folder on this PC. Git ignores it, so **it is not backed up**. To back it up, stop the
server and copy the folder. To start again from zero, stop the server and rename it.

## Milestone 3 test (PC)

1. Do a first lesson. It should start with "Bonjour" and feel easy.
2. Check the recap and the green day under **This week**.
3. Come back tomorrow. She should ask for yesterday's phrases in English, without saying the French first.
4. Forget one on purpose. She should help you, and it should come back the day after.
5. Try **Just 2 minutes**.
6. In **Settings**, set the cap to 0 and press Start. The lesson should be refused. Set it back to 25.

### How careful listening works

The live voice model tends to hear the phrase it expects, and praised "une café" in every test. So a second, cheaper
model checks each answer first, without being told what to expect, and Camille is told about any mistake before she
speaks. If the check takes more than 2 seconds, she answers without it. It may still miss a word that was left out.

The page's cost is an estimate from the token counts Google reports. The next day, compare it with the Spend page.

Google closes the session after 2 minutes of silence, and sessions last 15 minutes at most. Start a new lesson to carry on.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the site and the server locally |
| `npm test` | Tests login, the server endpoints, review scheduling, the spending cap, lesson notes, corrections, cost tracking and message handling |
| `npm run build` | Type-checks and builds |
| `npm run deploy` | Tests, builds and deploys |

## Where things are

- `worker/`: login, tokens, the listening check, translations, and the teacher's instructions (`prompt.ts`)
- `worker/path.ts`, `worker/coach.ts`: the units, and how lessons are planned and graded
- `worker/store.ts`: saved progress and spending
- `src/home.ts`, `src/pace.ts`: the home screen, and lesson timing
- `src/voice/`: the voice provider interface and its Gemini version
- `src/audio/`: microphone and playback
- `src/avatar.ts`, `public/avatars/`: the avatar, swappable through `avatar.json`
- `src/lesson.ts`: the transcript, and the notes that keep her up to date once old audio is dropped
- `src/listen.ts`: turns the listening check into cards
- `src/cost.ts`: prices and cost tracking
