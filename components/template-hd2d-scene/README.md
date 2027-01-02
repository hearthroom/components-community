# HD-2D World Generator

This [Hearthroom](https://sukisuki.ai) component helps you build the setting, the map and the scene of an HD-2D game in a few hours. Give it one sentence, or the characters and history you already have, and your AI assistant makes three things:

- **The world**: how the land came to be, how people live off it, who depends on whom, what they wear, which rules they keep, and which stories are not finished.
- **The map**: where the hills, water, paths and houses are, seen from the side and from straight above.
- **The HD-2D scene**: HD-2D means detailed pixel art placed in a 3D world with light, shadow and real height. People are busy with their day in it.

All three grow from one origin, so they agree with each other. If the story has a landslide, the map shows the gravel it left behind, and the town in the scene stands on high ground that the slide could not reach.

The component itself is a set of instructions for the assistant, plus three.js code. You need no artwork and no modelling skills, because the assistant writes code that draws the pixels.

**When to use it**: You want a complete place, along with the people and stories in it. If you already have art or models and want them in a Hearthroom game card, see [HD-2D with three.js](https://github.com/hearthroom/components-community/tree/main/templates/hd2d).

![A pixel-art town on a cliff in autumn, with stone steps, a waterfall and a water wheel](media/preview.webp)

*The town at the foot of the mountain, made by GPT 6.3 Astra with this component and seen from the player's normal camera.*

## Why use it

An assistant can make a pretty town without this component. Here is what the component adds:

- **The place makes sense.** The assistant first works out how the mountain formed, where the water goes and why people stayed. From daily life it works out what people wear, which rules they keep and who owes a favour to whom. Only after that does it decide where houses and roads belong.
- **What you have settled stays settled.** Your characters and history are kept as written. The assistant works backwards to the kind of place that would produce them, then fills in the rest. You can grow a world you already have the same way.
- **It has height, and you can walk it.** A tool walks across the finished ground and tells the assistant where the way is blocked and where the character's feet would not touch the ground.
- **Nobody starts from zero.** Pixel textures, houses, trees, water, people, light and cameras all come as three.js code to import.
- **The assistant checks its own pictures.** The assistant can take a picture after every step, look at it and correct what is wrong.

You get a world, a map and a scene, not a playable game. Controls, quests and dialogue are separate work. It makes one place at a time. For a bigger world you can ask the assistant to keep building outwards, but we have not tried that yet.

### An example: after the landslide

GPT 6.3 Astra was given the Mount Fuji brief shown further down. It first worked out where this place came from. Here is part of that, translated from Chinese:

> One night of heavy rain more than seventy years ago, half of a side peak came down. Broken rock dammed the side valley. Another stream of mud and stone slid past the hard ridge and buried the lower street at the valley mouth. … Those who lived moved their homes up onto the ridge, and took the long way round to the mountain shrine that had sheltered them. Each year they add one stone carved with a family crest, facing the old homes.
>
> … Halfway up, the water gathered into a still lake. … At the first snow of every year, the descendants of the lower street climb up to fill one jug, and take it home for tea.

![One result: the map at top left, the town today on the right, and the lake made by the landslide at bottom left](media/world.webp)

Top left is the map. The pale strip is the buried valley mouth. On the right is the town that moved to high ground. Bottom left is the lake the landslide made, with the small wooden jetty where people fill their jugs. The assistant chose that last angle itself. It is not the player's normal camera.

## What difference it makes

We gave four AI assistants the same brief. One of them did it twice, with and without the component. Here are the results first:

- **A cheap model with the component** made a town that clearly felt more lived in up close. From further back it looked worse than the one made without it, and it took almost four times as long.
- **More expensive models with the component** all made a town with real height and a path you can walk up the mountain. Each has its strengths and weaknesses.

### How we compared

The brief says nothing about how to draw, and does not list what the town should contain. This is all of it ([original text](examples/fuji.md)):

```text
Read README.md first and follow it.

Make an HD-2D scene: a great mountain modelled on Japan's Mount Fuji, and the small town at its foot that lives off it.

People have lived here for hundreds of years. They fear the mountain and they revere it, so there is a pilgrims' path up, there are shrines, and the roadside holds things left by one generation after another. You can see what the mountain has given them, and what it has taken.

Late autumn, early morning. Last night the first snow of the year fell on the mountain. It is just getting light, and the people in town are already at work.

The player walks from the foot of the mountain to halfway up. The higher they go, the fewer people there are and the more the scenery changes. Looking back, they can see the road they came by. Around the last bend is a view that makes you stop and not want to leave. What it is, you decide.

Like a real world, everything has a reason to be there.
```

**What stayed the same**: everyone got the same brief, word for word, and had to hand in the same set of pictures. All of them could go online, use sub-agents and install packages. We took the comparison pictures ourselves, with the player's camera, at the same three spots: the middle of town, halfway along the path up, and the highest place you can reach. Nothing was retouched.

**One thing changes at a time**:

- **With or without the component**: one cheap model, DeepSeek V4.1 Flash, made both. Without it, `README.md` only said which pictures to deliver and how to take them. With it, that file was replaced by the component's instructions and code.
- **The model**: GPT 6.3 Astra, Gemini 4 Neon and Claude Opus 5.6 all used the component.

**[Open the demo card and walk into all five](https://sukisuki.ai/cards/01a2d6ef-cf9a-771a-91d4-d9228d1d7455)**

## One cheap model, without and with it

![Top row without the component, bottom row with it: the middle of town, the path up, the highest place](media/fuji-deepseek.webp)

*Top row without the component, bottom row with it. Left to right: the middle of town, halfway along the path up, the highest place you can reach.*

We asked a fresh DeepSeek session, which had not taken part, to compare the two. We did not say which was which. Then we swapped the order and asked again. The judge is an AI, not a person, and its words are translated from Chinese here.

**On the wide views, the one with the component lost.** In both rounds we asked five questions, such as which looks better, which path is easier to read and which feels lived in. It chose the one without the component every time.

- **Why the one without it won**: a busy town, bright colours and a path you can read at a glance. "It gives me a reason to explore, and I can follow the route."
- **Why the one with it lost**: half of the stone steps up the mountain were buried in the slope. "It isn't that the path is hard to walk. You can't see there is a path." The houses were all about the same size, few people stood in the middle of town, and the ground was brown everywhere.
- **What the one with it did better**: the terrace at the top sits firmly on the mountain, and the mist and woods have depth. Without it, the top is a thin slab that seems to float. It also has fields, a charcoal kiln and a shrine partway up the mountain, which the other one does not.

**Up close, the one with the component felt more alive.** We took 30 close views of each town. For each of six subjects, such as animals or the waterside, an AI that had not taken part picked the best view. Then the two towns were compared subject by subject.

![Top two rows without the component, bottom two rows with it: a doorway, the waterside, the roadside, people, animals, a shrine](media/fuji-close.webp)

*Top two rows without the component, bottom two with it. In order: a doorway, the waterside, things left by the road, people at work, animals, a shrine.*

- Asked which town felt more alive, it chose the one with the component both times and called the difference clear. Over six pairs, compared twice, that one won 11 of 12.
- The reason: "people are doing specific things next to the right objects", such as washing clothes, picking persimmons and cleaning a stone. Without the component, the same person appears several times, standing and facing the camera.
- On looks alone, each won one round by a small margin.

**What we found and changed:**

- **Stone steps**: this was the component's fault. The slope only made room for the steps if you called a second function, and the instructions never said so. Now the slope makes room as soon as the steps are laid, and the walking tool reports any steps that are still buried.
- **The middle of town**: the map step now asks whose houses the player sees first, and who would be passing by. A house is built once you know whose it is.
- **Colour**: the map step also asks you to squint and check that path, grass and roofs still look different.
- **Order**: places the player can reach come first.

We put the new steps into the same scene and took the pictures again to confirm the fix. **We have not asked an assistant to start over with the changed component, so we do not know whether the whole result gets better.**

## More expensive models, with it

![One row per assistant: the middle of town, the path up, the highest place](media/fuji-models.webp)

*Top to bottom: GPT 6.3 Astra, Gemini 4 Neon, Claude Opus 5.6. Left to right: the middle of town, halfway along the path up, the highest place you can reach. This camera always looks down, so Mount Fuji in the distance is never in the picture.*

For each result, a fresh DeepSeek session looked at six pictures and answered the same questions. Words in quotation marks are its own, translated from Chinese.

| | Strengths | Weaknesses |
|---|---|---|
| GPT 6.3 Astra | In town you can tell why everything is where it is: the water wheel by the waterfall, the storehouse by the fields. The higher you go, the fewer people there are, and the ridge makes you want to stop. | Too much blur in the foreground and background, like "a miniature model". Up on the path there is "only scenery", and the end does not feel like arriving. (There is a shrine halfway up, but it was not in the six pictures we showed.) |
| Gemini 4 Neon | Warm windows before sunrise, a red torii in the snow and lanterns reflected in a pool. People thin out as you climb, "the most successful piece of storytelling in the six pictures". | The lava at the foot of the mountain looks like "black rock nobody finished texturing". Behind the highest place everything is a blur: "a good place for a photo, not a good place to end". |
| Claude Opus 5.6 | In town you can tell why things are where they are: the water wheel, people washing vegetables by the stream, the smithy. The teahouse halfway up has a fire, a hot pot and a dog, and is where the AI looking at the pictures most wanted to stop. | The higher you go, the harder it is to say why things are there. At the highest place you cannot see how the path gets there, as if the traveller had been "teleported up". (You can walk there. The picture just does not show how.) |

### Time and usage

| | DeepSeek V4.1 Flash | DeepSeek V4.1 Flash | GPT 6.3 Astra | Gemini 4 Neon | Claude Opus 5.6 |
|---|---|---|---|---|---|
| HD-2D World Generator | Without | With | With | With | With |
| Time | 1 h 23 min | 5 h 10 min | 1 h 56 min | 2 h 15 min | about 8 h 30 min, still being improved |
| New input read | about 150K tokens | about 2.95M tokens | about 2.33M tokens | about 250K tokens, main agent only | to be added when finished |
| Output, with thinking | about 380K tokens | about 2.08M tokens | about 250K tokens | about 70K tokens, main agent only | to be added when finished |
| Can walk halfway up and back | Yes | Yes | Yes | Yes | Yes |

- Gemini used sub-agents too, but its log does not include their usage, so the real numbers are higher than the table shows.
- Opus 5.6 is still improving its scene. This is a version saved partway, and we will update it. It hit our time limit once, and we asked it to carry on and finish. Before its map was finished it asked Fable 5.2 for advice a few times. Opus 5.6 wrote the whole scene.

### Limits of this comparison

- **Only the cheap model was tried without the component.** We cannot tell how much of what GPT, Gemini and Opus did comes from it.
- **There is one result of each kind.** The same assistant would make something different next time. The one without the component was in fact made twice. The first time it could not go online or use sub-agents, so the conditions were different and we ran it again. The second one is shown here.
- **Changing the model also changed the tool.** DeepSeek ran in OpenCode, GPT in Codex, Gemini in Antigravity and Opus in Claude Code.
- **We stepped in once.** With the component, GPT, Gemini and Opus stopped after the map, as the instructions ask. We only told them to carry on and gave no opinions. Both DeepSeek results ran through on their own.
- **The times are a little longer than needed.** The picture tool we gave them failed on large scenes, so both DeepSeek results and Opus spent time writing a picture tool of their own. The one included now is fixed.
- **All four made with the component used the version before these changes.** That version did not write `world.md`, the description of the world made for you to read. Origins and people were kept in the assistant's own notes.

## Install

You need Node.js 22 or later, Chrome, the [`hearthroom` command](https://cli.hearthroom.club/), and an AI assistant that can read and write files, run commands and open pictures on your computer, such as Claude Code, Codex or OpenCode. A chat-only website will not work. Taking pictures has only been tried on a Mac.

This library was made for game cards on Hearthroom, so `hearthroom` only downloads components into a card folder. You can use this component without making a card: the first command below creates `my-game`, which is only there to receive the download, and the third creates `my-scene` from it. Your scene lives in `my-scene` and works in any three.js game. Run these commands in any folder you like:

```sh
hearthroom game init my-game --engine dom --language en
hearthroom component add community/template-hd2d-scene --dir my-game
node my-game/assets/components/community/template-hd2d-scene@0.1.0/start.mjs my-scene
hearthroom component remove community/template-hd2d-scene --dir my-game
cd my-scene
npm install
node shot.mjs wide
```

Open `wide.png`. If you see an orange block, everything works. The scene is still empty. `my-scene` also has its own `README.md`, which is the guide your assistant will read.

- `my-scene` works on its own, so the fourth line removes the component. `my-game` was only there for the download. Delete it if you are not making a card.
- If you are already making a game card, skip the first line and write that card's folder in place of `my-game` in the others.
- `0.1.0` in the third line is the version. If the file is not found, look in `my-game/assets/components/community/` for the real folder name and use that.

## Minimal example

1. Open your assistant inside `my-scene` and start a new session. It helps if it can send sub-agents, which means handing part of the work to another AI, but this is not required.
2. Give it one of the three kinds of brief below. Keep the first line, because the assistant has to read the guide in `my-scene` first.

**You have a direction and want it to think of the rest:**

```text
Read README.md first and follow it.

Make an HD-2D world: a high cliff by the sea, with people living on top. The rest is up to you.
```

**You have some ideas and want it to fill in the rest:** list what is settled, say not to change it, then say what you want filled in.

```text
Read README.md first and follow it.

Make an HD-2D world: a small town at the edge of a wasteland.

These are settled. Do not change them:

- Cen, nineteen, the only person in town who can repair the waterwheel, and who refuses to leave.
- Old Du, seventy, once a boatman and the partner of Cen's grandfather. Du and Cen have not spoken for ten years.
- Forty years ago, the river outside town changed course.

Fill in the rest: why the river moved, why the two do not speak, and how the town makes a living now.
```

DeepSeek V4.1 Flash wrote one world from the Chinese version of each of these two briefs. Both are here in full, in Traditional Chinese: [the white cliff](examples/world-white-cliff.md) and [the old ferry town](examples/world-old-ferry.md).

**You already have a complete world and want its map and scene:** save it as `my-world.md` inside `my-scene`. Do not call it `world.md`, because the assistant writes a file with that name.

```text
Read README.md first and follow it.

My world is in my-world.md. It is settled. Do not change it.

Make its map and an HD-2D scene of this place: <somewhere in it>. Fill in anything it does not say.
```

Add the season, the time of day or the player's route if you want to fix them. You do not need to say how to draw anything.

When it finishes, `my-scene` contains:

- **`world.md`**: the world, written for you in plain language. You can write stories from it straight away.
- **`map-top.png` and `map-side.png`**: the map from straight above and from the side, with houses still as plain blocks.
- **Pictures of the scene**: `wide.png` is what the player normally sees. The others show it from different places.
- **`scene.mjs`**: the scene's code. Start here.
- **`story.md` and `notes.md`**: the assistant's working notes, and what it thinks is still not good enough.

**To check the work before the assistant goes on**, add one line at the end of the brief. For the world:

```text
Stop after step 0 and show me world.md. Go on when I say so.
```

For the map:

```text
Stop after step 2, the map, and show me the pictures. Go on when I say so.
```

Changes are quick at both points. Once the houses are built, changes take much longer.

Steps count from 0: 0 origins, 1 land, 2 map, 3 plants, 4 one area at a time, 5 joining up, 6 this moment (what people are doing), 7 first look (an assistant that has never seen it points out what is wrong).

Our original briefs are all here: [Mount Fuji](examples/fuji.md), [salt village](examples/salt-village.md), [lakeside](examples/lake.md).

## What it suits

- **Good for**: places people walk through, such as towns, villages, mountain paths, harbours, inns and ruins. That covers role-playing, management, adventure and puzzle games.
- **Not tried**: interiors, caves, battle scenes and maps generated while playing. You can try, but we do not know how well it works.
- **Not for**: times when you need a picture quickly. The four Mount Fuji scenes made with the component took from about two to more than eight hours each.

## What it still does badly

- **The wide view may not look better.** The gap is clearest with a cheap model.
- **The best view may not be one the player sees.** In all five, the assistant framed the final view with a camera of its own. From the player's normal camera, the distant mountain is out of sight. The instructions in the component now ask for the player's camera, but we have not had an assistant redo a scene with them.
- **Water can end in the wrong place.** In one result the river stops in a round pool and never reaches the sea.
- **Near and far do not match.** Rocks and trees close to the camera have much bigger pixels than things far away.
- **Small things are hard to read.** Props such as a carrying pole or a shop sign are often unclear at the size they appear in the game.
- **People get hidden.** When the pictures are done, check that everyone mentioned in `world.md` is there.
- **Phones are untested.** We do not know how fast it runs on a real one.

## API

These commands are mostly for the assistant, but you can use them too. Run them inside `my-scene`:

| Command | What it does |
|---|---|
| `node step.mjs` | Lists steps 0 to 7 |
| `node step.mjs 1` | Shows what to think about in that step and the methods it needs |
| `node step.mjs 做法 屋頂` | Looks up how to draw and build one thing. The words are Chinese: `做法` means how to make it, `屋頂` means roof |
| `node shot.mjs wide` | Takes a picture, saves it as `wide.png` and prints page errors. `phone` is a phone held upright |
| `node shot.mjs wide left right` | Takes several pictures. `wide` and `left` are camera names set in `scene.mjs`, and you can add your own |
| `node shot.mjs walk` | Walks the ground, takes pictures along the way and prints places that cannot be reached. The walking code is included, and the assistant connects it at the map step |

Each picture waits up to 180 seconds. For a large, slow scene, raise it with the `LIMIT` environment variable, in seconds: `LIMIT=300 node shot.mjs wide`.

If you connect the code yourself: `scene.mjs` exports `build(T, view, {w, h, renderer})` and returns `{scene, camera, draw, trip}`.

- `T` is the whole three.js module, `view` is the camera name, and `w` and `h` are the picture size.
- `draw()` is your own drawing function. Without it, the page draws with `renderer`. `trip` is what the included `walk()` returns. Without it, you cannot take the `walk` picture.
- Ready-made modules are in `my-scene/guide/code/`, each with its usage at the top.

## FAQ

**Does my assistant need sub-agents?**
No, it can do the steps itself. Working alone, it tends to merge the later steps, and the result suffers a little.

**Which model should I use?**
Try any that can see pictures and run commands. We have tried all four of the ones above.

**Which language should I write the brief in?**
Whichever you are used to.

**Chrome was not found?**
Put its full path in the `CHROME` environment variable. In Windows PowerShell, run `$env:CHROME="C:\...\chrome.exe"` first, then the picture command. We have not tried Windows or Linux.

**How do I put the scene in a card?**
The component does not cover that step. The scene is made of ordinary three.js objects, so [`engine-three`](../engine-three/README.md) is a place to start.

**Can I publish or sell what it makes?**
The component is under the MIT licence, so yes. The instructions ask your assistant to note any material made by others in `notes.md`, with its source and licence. Read it before you publish.
