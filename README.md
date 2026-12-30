# French tutor

A personal app for practising spoken French with an AI teacher. The plan is in [docs/PLAN.md](docs/PLAN.md).

**Status: milestone 12, plus a level test.** Camille sits across from you in a café. She coaches you along a path of 20 short units, starting with "Bonjour". She remembers
what you know, brings phrases back just before you would forget them, and sets the pace from how you are doing. You can also talk freely with her, chat by text and do typing exercises.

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
**Hold the space bar while you speak, and let go when you have finished.** You can also hold the big button.

In a lesson, that button shows whose turn it is: yellow is yours, red means she is listening. Other keys: **R** plays her
last words again, **S** plays them slower, **W** shows the words, and **E** shows the English. The slider sets the café sound.

To try the page without a key or any cost, open http://localhost:5173/?mock. She answers with a buzz.

## Give it to someone else

This makes a ZIP for Windows with everything in it, in the `release` folder:

```powershell
npm run package
```

They unzip it and double-click **Start French Tutor**. The app shows them how to get their own Gemini key, and they pay Google themselves.
Your key, passphrase and progress are not in the ZIP, and the tool checks that. Your Camille is in it, so send it to people yourself and do not
add it to the public repository. To move your own progress to the ZIP version, use **Settings > Save a backup**, then **Restore a backup** there.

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

### More practice

- **Free conversation:** about 9 minutes of relaxed talk. Let Camille choose, or pick the scene of a unit you have reached.
  Phrases you say correctly count, just as in a lesson.
- **Level test:** press **Test my level** next to the path, at any time. Camille asks easy questions first and stops when it gets too hard, after
  one to seven minutes. It shows an estimate, such as "Early A1", and may offer to skip units. Nothing changes unless you accept, and it never moves
  you back. Skipped phrases count as said once and come back a few a day. A test costs roughly 5 to 25 cents.
- **Chat by text:** write in French, English or a mix. Mistakes get a card, and come back in later lessons. It costs
  roughly a tenth of a cent per message.
- **Typing exercises:** free, with no AI. They use phrases you have already met. A missing accent is pointed out but
  still counts as right.

Typing and chat count towards the weekly goal after three answers. They never mark a phrase as learned, because that
means saying it out loud.

### Your progress file

Progress is saved in the `data` folder on this PC. Git ignores it, so **it is not backed up**. To back it up, stop the
server and copy the folder. To start again from zero, stop the server and rename it.

## Level test (PC)

1. Press **Test my level** and answer honestly. Say "I don't know" when you do not. She should never say whether you were right.
2. Does the result fit? If she offers to skip ahead, choose what you like. The offer stays behind the result next to the path.
3. Take it again another day. The questions should be different, and the card shows the earlier result.

## Milestone 12 test (PC)

1. Unzip the file from the `release` folder somewhere else, such as your desktop, and double-click **Start French Tutor**.
2. Follow the steps on the page as if you had never seen it. Is anything unclear? You can paste your existing key.
3. Do a 2-minute lesson.
4. Close the black window, start the app again, and check that your progress is still there.
5. Best test: give it to one person who is not technical, and watch where they get stuck.

## Milestone 11 test (PC)

1. Press **Story**. Camille teaches a few new words, tells a short story in French, and asks what happened. Answer in English.
2. Give a wrong answer on purpose. She should read the line again instead of telling you the answer, and no correction card should appear.
3. End the lesson, then open "Read the story" on the start page. Is the French the same as what you heard?
4. Do two daily lessons. One of them has a short story before the acted scene.
5. Was the story too easy, too hard or about right?

Stories open after you have met 8 phrases.

## Milestone 10 test (PC)

1. Open the app. The picture behind the start page is the place of today's unit.
2. Start a free conversation in each place: choose it under "Where". Does Camille fit in? Is the light on her right?
3. Listen to each place without speaking. Is any sound too loud, or odd?
4. Start today's lesson. It should happen in the place of its unit.

## Milestone 9 test (PC)

1. In a lesson, wait half a minute before you answer. She should shift, look around and sip her coffee.
2. Answer while she is drinking. She should put the cup down before she speaks.
3. Give a right answer, then a wrong one. Can you tell from her face, before she says anything?
4. Watch her breathe while she waits, and before she starts a longer sentence. Does it look natural?
5. Watch her mouth on "la", "thé" and the English "the". You should see her tongue.
6. Do a normal ten-minute lesson. Does anything look stiff, or repeat?

## Milestone 8 test (PC)

1. Open the app. Is it clear at once what to do today?
2. Do a two-minute lesson and end it. Your recap appears above today's lesson after a few seconds.
3. Look through your path on the right, and open an earlier and a later unit.
4. Open **Settings** and change the weekly goal. It saves by itself. The transcript and measurements are at the bottom, under
   **Details of the last lesson**.
5. Do a round of typing with only the keyboard: Enter checks, and Enter again goes on. Then try the chat.

## Milestone 7 test (PC)

1. Start a lesson and leave the mouse alone. Can you do all of it with the space bar?
2. Can you always tell whose turn it is without reading?
3. Set the café sound with the slider. It goes silent while you hold the space bar, so that the microphone does not pick it up.
4. Watch her wrists and hands during longer explanations. Do they bend naturally, and rest on the table without sliding?
   Her hair should swing clearly when she nods or turns, and shine along its strands.
5. Try a small window and full screen (F11).

## Milestone 4 test (PC)

1. **Typing exercises:** try a wrong answer, and one without its accents. Use the accent buttons.
2. **Chat by text:** write "Je aime le musique". You should get two corrections. Then ask her something in English.
3. **Free conversation:** pick a scene you know. It should feel like a chat, not a drill. Is it too hard?
4. Do a normal lesson the next day, and check that old phrases and mistakes come back.

### How careful listening works

The live voice model tends to hear the phrase it expects, and praised "une café" in every test. So a second, cheaper
model checks each answer first, without being told what to expect, and Camille is told about any mistake before she
speaks. If the check takes more than 2 seconds, she answers without it. It may still miss a word that was left out.

The cost under **Settings > Details of the last lesson** is an estimate from the token counts Google reports. The next day, compare it with the Spend page.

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
- `worker/level.ts`: the questions of the level test, and how marks become a level
- `worker/story.ts`: asks for a story and checks that a beginner can follow it
- `desktop/`, `tools/package/`: the version for other people, and the tool that builds its ZIP
- `worker/store.ts`: saved progress and spending
- `src/home.ts`, `src/pace.ts`: the home screen, and lesson timing
- `src/typing.ts`, `src/practice.ts`: typing exercises, and the typing and chat screens
- `src/voice/`: the voice provider interface and its Gemini version
- `src/audio/`: microphone and playback
- `src/avatar.ts`, `public/avatars/`: the avatar, swappable through `avatar.json`. [docs/AVATAR.md](docs/AVATAR.md) explains how to make your own
- `src/place.ts`, `src/stage.ts`, `public/places/`: where she sits. [docs/PLACES.md](docs/PLACES.md) explains how places are made
- `src/ambience.ts`: the background sound
- `src/forearms.ts`: spreads the turn of her forearms, so that her wrists do not twist
- `src/touch.ts`: lays her palms and fingers on the table by measuring her skin
- `src/motion.ts`, `src/hands.ts`, `src/sip.ts`, `src/breath.ts`: how she moves, where her hands go, how she drinks and how she breathes
- `src/strands.ts`: lights her hair as strands, with the model Epic published for Unreal. It needs a converted MetaHuman, because it uses a map of strand directions
- `src/hair.ts`, `src/locks.ts`: hangs her hair on soft locks that swing. It works for any avatar whose hair part has "hair" in its name
- `tools/places/`: the Blender scripts that build a place
- `tools/avatar/`: checks avatars and converts them for the app
- `src/lesson.ts`: the transcript, and the notes that keep her up to date once old audio is dropped
- `src/listen.ts`: turns the listening check into cards
- `src/cost.ts`: prices and cost tracking
