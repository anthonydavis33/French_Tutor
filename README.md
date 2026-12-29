# French tutor

A personal app for practising spoken French with an AI teacher. The plan is in [docs/PLAN.md](docs/PLAN.md).

**Status: milestone 1.** A bare test page: hold a button, talk to Camille, hear her answer, and see a test
avatar lip-sync. There are no lessons or saved progress yet.

> **The app does not enforce a monthly spending cap yet.** That needs saved data and comes in milestone 3.
> Until then, your limits are the prepaid balance and the cap you set in Google AI Studio.

## Set up (Windows)

You need [Node.js](https://nodejs.org) 22 or later.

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

Open http://localhost:5173 in Chrome or Edge, sign in with the passphrase from `.dev.vars`, and press **Start talking**.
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

## Milestone 1 test

Do one 10-minute session on the PC and a shorter one on the phone. Afterwards press **Copy** under Measurements.

1. **Pace:** is her French slow enough, and her English short enough?
2. **Mistakes:** make 10 deliberate mistakes and count how many she corrects. Some ideas:
   - "Je suis faim" (should be *j'ai faim*)
   - "un baguette" (*une*)
   - "le maison" (*la*)
   - "je veux café" (missing *un*)
   - "je aller" (*je vais*)
   - pronounce the final *t* in "salut"
   - answer with the wrong phrase
3. **Not understanding:** mumble once. She should say she did not catch it.
4. **Lip-sync:** watch her mouth on "tu", "deux" and "bon". Does it look right, passable or wrong?
5. **Accent:** compare "French (fr-FR)" with "Not set". Which sounds better in French, and is her English still clear?
6. **Phone:** is it smooth? If not, turn off **Show avatar**.

The page's cost is an estimate from the token counts Google reports. The next day, compare it with the Spend page.

Google closes the session after 2 minutes of silence, and sessions last 15 minutes at most. Press **Start talking** to begin again.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the site and the server locally |
| `npm test` | Tests login, the token endpoint, cost tracking and message handling |
| `npm run build` | Type-checks and builds |
| `npm run deploy` | Tests, builds and deploys |

## Where things are

- `worker/`: login, token endpoint, and the teacher's instructions (`prompt.ts`)
- `src/voice/`: the voice provider interface and its Gemini version
- `src/audio/`: microphone and playback
- `src/avatar.ts`, `public/avatars/`: the avatar, swappable through `avatar.json`
- `src/cost.ts`: prices and cost tracking
