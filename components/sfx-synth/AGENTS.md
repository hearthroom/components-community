# Procedural SFX Synth (`community/sfx-synth`)

## 1. When to use / Do NOT use
- **Use when:** A game needs instant interactive sound effects (UI clicks, hits, coins, explosions, card flips, dice, stamps, gavels, magic) without shipping audio files or WASM.
- **Do NOT use when:** You need continuous dynamic background music that adapts to game mood or AI waiting phases — use `official/adaptive-music` instead. Both can run together on one shared `AudioContext`.

## 2. Minimal wiring
```js
const { createSfxSynth } = await import(game.assets.url('sfx-synth'));
const sfx = createSfxSynth({ volume: 0.85, maxVoices: 8 });
// Unlock inside the first user click/keydown gesture:
stage.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
// Pre-define custom sounds from natural-language descriptions (zero AI cost):
sfx.define('slimeHit', sfx.describe('濕潤史萊姆被木棒打到', 'slime-v1'));
// Drive from presentation events (never inside game-core command apply):
game.on('coin', () => sfx.play('coin', { vary: 0.08 }));
game.on('hit', (e) => sfx.play(e.crit ? 'crit' : 'hit', { vary: 0.12 }));
// Wire to community/game-hud-kit mute toggle & clean up on unmount:
// audio: { muted: sfx.muted, onToggle: (m) => sfx.setMuted(m) }
sdk.on('dispose', () => sfx.destroy());
```

## 3. Core API & named presets
- `createSfxSynth({ audioContext?, destination?, volume?, muted?, maxVoices? })`
- `sfx.unlock()` — resumes suspended `AudioContext` (call in user gesture).
- `sfx.play(nameOrPatch, { volume?, pitch?, pan?, vary?, cooldownMs? })` — `vary` (`0..0.3`) avoids machine-gun repetition; `cooldownMs` defaults to `30`.
- `sfx.define(name, patch)` / `sfx.preset(name, seed?)` / `sfx.describe(prompt, seed?)` / `sfx.mutate(patch, amount?, seed?)`
- `sfx.setVolume(0..1)` / `sfx.setMuted(bool)` / `sfx.muted` / `sfx.volume` / `sfx.activeVoices` / `sfx.destroy()`
- Also exported standalone: `PRESET_NAMES`, `preset`, `describe`, `mutate`.

**All 32 built-in presets (use exact literal names):**
- **UI:** `click`, `hover`, `confirm`, `cancel`, `error`, `alert`, `typewriter`
- **Combat:** `hit`, `crit`, `hurt`, `slash`, `laser`, `explosion`, `shield`, `whoosh`
- **Rewards:** `coin`, `pickup`, `powerup`, `heal`, `unlock`, `levelUp`, `victory`, `gameover`
- **World:** `jump`, `step`, `splash`, `magic`, `door`
- **Tabletop & Judge:** `cardFlip`, `diceRoll`, `stamp`, `gavel`

**Author wish → preset / recipe mapping:**
| Author says | Use |
|---|---|
| 按按鈕 / 選單點擊 / 滑過 | `click`, `hover`, `confirm`, `cancel` |
| 點數不夠 / 失敗拒絕 / 警報 | `error`, `alert` |
| 打到怪 / 暴擊 / 砍擊 / 受傷 / 格擋 | `hit`, `crit`, `slash`, `hurt`, `shield` (add `{ vary: 0.12 }`) |
| 射擊 / 爆炸 / 閃避衝刺 / 跳躍 / 走路 | `laser`, `explosion`, `whoosh`, `jump`, `step` (`vary: 0.15`) |
| 撿到金幣 / 撿道具 / 強化 / 回血 | `coin`, `pickup`, `powerup`, `heal` |
| 解鎖線索 / 升級 / 通關 / 戰敗 | `unlock`, `levelUp`, `victory`, `gameover` |
| 翻牌 / 抽牌 / 擲骰 / 蓋章 / 落槌 | `cardFlip`, `diceRoll`, `stamp`, `gavel` |
| 對話逐字 / 施法 / 落水 / 開門寶箱 | `typewriter` (`vary: 0.12`), `magic`, `splash`, `door` |
| 自訂質感（例：濕潤史萊姆、復古爆炸） | `sfx.define('k', sfx.describe('<描述>', 'v1'))` then `sfx.play('k')` |

## 4. Non-negotiable rules & gotchas
1. **Pure presentation layer:** Never mutate `game.state` or read/consume `game-core`'s `ctx.rng`; `sfx-synth` keeps its own isolated PRNG.
2. **Browser audio unlock:** Always call `sfx.unlock()` inside a player pointer/key gesture; plays before unlock silently skip or auto-resume without throwing.
3. **Coexisting with `official/adaptive-music`:** Pass the same `AudioContext` and `destination: music.g.sfx`. `sfx.destroy()` leaves an externally provided `AudioContext` open so music keeps playing.
4. **Anti-repetition & anti-clipping:** Pass `{ vary: 0.08..0.15 }` on frequent actions (`step`, `hit`, `typewriter`, `coin`); keep default `maxVoices: 8` and `cooldownMs: 30` unless intentional layering needs `cooldownMs: 0`.
5. **Cleanup:** Always call `sfx.destroy()` on card dispose/unmount to release voices and audio nodes.
