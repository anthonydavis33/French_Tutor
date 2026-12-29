# French tutor

A personal app for practising spoken French with an AI teacher. The plan is in [docs/PLAN.md](docs/PLAN.md).

**Status: milestone 2.** One spoken lesson, "Order at a café": five phrases, then a role play. It has correction
cards, hidden subtitles with English on request, and replay at two speeds. Nothing is saved between sessions yet.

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

Open http://localhost:5173 in Chrome or Edge, sign in with the passphrase from `.dev.vars`, and press **Start the lesson**.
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

## Milestone 2 test (PC)

Do one full lesson with **Careful listening** on, without telling Camille that you plan to make mistakes.

1. **Mistakes:** slip in "un**e** café", "un**e** croissant" and "je suis un croissant". Each should get a spoken
   correction and a card. Also note any card that is wrong.
2. **Listening first:** answer before pressing **Show words**. Try **Show English**, **Replay** and **Replay slower**.
3. **Silence:** hold the button and say nothing. The app should say it did not catch that.
4. **Role play:** after the five phrases, she should become the waiter. Is it too hard, too easy, or about right?
5. **Speed or care:** do a few minutes with **Careful listening** off. Replies come about a second sooner, but she
   misses small slips.

Afterwards, open **Measurements** and press **Copy**.

### How careful listening works

The live voice model tends to hear the phrase it expects, and praised "une café" in every test. So a second, cheaper
model checks each answer first, without being told what to expect, and Camille is told about any mistake before she
speaks. If the check takes more than 2 seconds, she answers without it. It may still miss a word that was left out.

The page's cost is an estimate from the token counts Google reports. The next day, compare it with the Spend page.

Google closes the session after 2 minutes of silence, and sessions last 15 minutes at most. Press **Start the lesson** to begin again.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the site and the server locally |
| `npm test` | Tests login, the server endpoints, lesson notes, corrections, cost tracking and message handling |
| `npm run build` | Type-checks and builds |
| `npm run deploy` | Tests, builds and deploys |

## Where things are

- `worker/`: login, tokens, the listening check, translations, and the teacher's instructions (`prompt.ts`)
- `src/voice/`: the voice provider interface and its Gemini version
- `src/audio/`: microphone and playback
- `src/avatar.ts`, `public/avatars/`: the avatar, swappable through `avatar.json`
- `src/lesson.ts`: the transcript, and the notes that keep her up to date once old audio is dropped
- `src/listen.ts`: turns the listening check into cards
- `src/cost.ts`: prices and cost tracking
