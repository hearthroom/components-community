# HD-2D World Generator

Makes a separate folder in which an AI assistant turns a sentence, or an author's own setting, into a world document, a map and a complete HD-2D scene with three.js. It adds nothing to a running card: no events, commands, saved state or platform calls.

## Set it up

```sh
node <card>/assets/components/community/template-hd2d-scene@0.1.2/start.mjs my-scene
cd my-scene && npm install
node shot.mjs wide
```

- `start.mjs <folder>` refuses a folder that exists. It copies `.author/kit/` and packs `.author/kit/pages/` into `step.pack`.
- Needs Node.js 22 or later and Chrome. Set `CHROME` if Chrome is not found. `npm install` fetches three.js 0.187.0; nothing else uses the network.
- An orange block in the picture means the empty scene works.
- Remove the component from the card afterwards with `hearthroom component remove community/template-hd2d-scene --dir <card>`. The new folder does not depend on it.

## Hand over the topic

Start a new session inside the folder and give it a topic. One line about a place is enough. If the author already has characters, history or a season in mind, list them and say they are settled; the session keeps them as written and fills in the rest. A complete world document also works: save it in the folder under any name except `world.md`, and name it in the topic as settled. `examples/` has three topics that were used as written, and two worlds written from one topic each. The guidance is in Traditional Chinese.

That session reads `README.md` in the folder and leads. It sends one sub-agent for each step, and each sub-agent runs `node step.mjs <number>` for its own guidance. Do not paste the guidance into the topic.

Step 0 writes `world.md`, the world in plain language for the author: how the land came to be, how people live, who owes whom, what is unresolved. `story.md` and `notes.md` are working notes. To let the author read the world first, end the topic with: 先做到第 0 步就停，把 world.md 給我看。我說好，再往下做。

To look at the plain-coloured map before anything is built on it, end the topic with: 先做到第 2 步「地圖」就停，把圖給我看。我說好，再往下做。 Without either line the session goes straight through.

## Exports

| File | Exports |
|---|---|
| `scene.mjs` | `build(T, view, {w, h, renderer})` → `{scene, camera, draw?, trip?}`, may be async. `trip` is what `walk()` in `guide/code/walk.mjs` returns; `node shot.mjs walk` needs it |
| `guide/code/*.mjs` | Drawing, building, light, water, camera and measuring helpers. Usage is at the top of each file |

`view` is the name given to `shot.mjs`: lowercase letters, optionally followed by digits. The page is 1280 × 720, or 333 × 720 for `phone`. `node shot.mjs wide left right` takes several. A picture that is not done after 180 seconds is reported and the next one starts; set `LIMIT` in seconds to wait longer. The command exits with 1 if any picture failed.

## Before you call it done

Open every view. Count each person and animal in `world.md` and find it in a picture. Look at the foreground and both far ends. Follow every stream to a lake, the sea or the edge of the land. Run `node shot.mjs walk` and read what it prints: it says which places cannot be reached and where feet do not touch the ground.

The scene is a standalone page with no controls. Player input, and putting the scene in a card, are separate work. Read `notes.md` for any outside material and its licence before publishing.
