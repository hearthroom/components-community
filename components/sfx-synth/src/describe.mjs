// Deterministic bilingual (zh-Hant / zh-Hans / en) prompt-to-patch mapper and patch mutator.
// Zero network calls, zero AI cost, identical output for identical (prompt, seed).

import { PRESET_NAMES, WAVES, getRawPreset } from './presets.mjs';
import { clamp, clonePatch, createRng, round } from './rng.mjs';

const TRAD = '賣紙鍵盤級敗勝過關號贏強補癒療藥鎖線幣錢寶撿彈轟擊劍斬擋傷詠術氣潑濺閃衝轉場風門閉鐘鈴錯無確懸點鈕躍腳屬鐵鋼萊濕潤復機電溫輕夢悶乾長迴餘韻響聲愛詭陰';
const SIMP = '卖纸键盘级败胜过关号赢强补愈疗药锁线币钱宝捡弹轰击剑斩挡伤咏术气泼溅闪冲转场风门闭钟铃错无确悬点钮跃脚属铁钢莱湿润复机电温轻梦闷干长回余韵响声爱诡阴';
const T2S = new Map([...TRAD].map((ch, i) => [ch, SIMP[i]]));

const normalize = (prompt) =>
  [...String(prompt ?? '').trim().toLowerCase()].map((c) => T2S.get(c) || c).join('').replace(/(level|game|power|pick) (up|over)/g, '$1$2');

const parseLines = (str) => str.trim().split('\n').map((l) => { const i = l.indexOf(':'); return [l.slice(0, i), l.slice(i + 1).split(' ')]; });

const ARCHETYPES = parseLines(`
gavel:槌 拍卖 gavel mallet auction
stamp:章 stamp seal
cardFlip:牌 滑卡 卡牌 card flip swipe
diceRoll:骰 dice roll
typewriter:打字 键盘 typewriter typing
levelUp:升级 levelup
gameover:败 死亡 gameover defeat lose fail
victory:胜 过关 通关 号角 赢 victory win fanfare horn
powerup:强化 充能 增益 powerup buff boost
heal:补血 回血 愈 疗 药水 heal cure potion
unlock:锁 线索 成就 钟 unlock clue chime ding
coin:币 钱 coin gold gem
door:门 宝箱 door gate chest
pickup:拾取 道具 宝物 捡 pickup grab loot
explosion:爆 炸 轰 explosion explode boom bomb
laser:雷射 激光 光束 射 子弹 laser beam zap shoot
slash:剑 刀 斩 slash sword blade
shield:盾 挡 招架 shield block parry
crit:暴击 要害 重击 破防 crit critical
hurt:伤 扣血 痛 hurt damage pain
magic:魔 咒 施法 咏 法术 magic spell cast
splash:水花 泼水 入水 滴水 溅 气泡 splash water bubble
whoosh:闪避 冲刺 破风 转场 风 whoosh dash dodge wind
alert:警 危 alert alarm warn siren
error:错 拒 无效 error deny invalid buzz
confirm:确 送出 confirm accept
cancel:取消 返回 关闭 cancel back close
hover:悬停 滑过 hover focus
click:点 钮 键 click tap button
jump:跳 跃 jump hop bounce
step:脚 走 step footstep walk
hit:击 打 撞 敲 拳 砍 hit punch strike thud impact knock
`);

const MATERIALS = parseLines(`
metal:金属 铁 钢 铃 metal metallic steel iron bell
wood:木 wood wooden
slime:史莱姆 湿 黏 液 slime wet squish
retro:复古 像素 街机 电子 8-bit 8bit retro chiptune pixel arcade
soft:柔 温 梦 soft gentle warm dreamy
glass:玻璃 水晶 冰 glass crystal ice
stone:石 岩 stone rock
paper:纸 布 paper cloth
`);

const ADJECTIVES = parseLines(`
high:脆 尖 亮 高 轻快 high crisp sharp bright
heavy:重 沉 闷 巨 低 heavy deep low dark huge
short:短 干脆 快 short quick fast snappy
long:长 回响 余韵 慢 long slow echo reverb
loud:猛 强 响亮 loud punchy fierce strong
quiet:轻微 微弱 小声 quiet subtle faint whisper
bouncy:可爱 活泼 q弹 弹跳 cute bouncy playful
spooky:诡 阴 神秘 悬疑 spooky eerie creepy
`);

const BOUNDS = 'freq:28:12000:2 attack:.0015:.8:4 sustain:0:1.5:4 decay:.012:2.5:4 slide:-96:96:2 deltaSlide:-120:120:2 vibratoDepth:0:4:3 vibratoSpeed:.5:40:2 duty:.08:.92:3 dutySweep:-2:2:3 lpCutoff:120:16000:1 lpEnd:100:16000:1 lpQ:.2:14:2 hpCutoff:20:8000:1 hpQ:.2:10:2 bitcrush:0:1:3 gain:.05:1.5:3 delayMs:0:1500:1'
  .split(' ').map((r) => { const [k, a, b, d] = r.split(':'); return [k, +a, +b, +d]; });

const VALID_WAVES = new Set(Object.values(WAVES));
const ASCII = /^[a-z0-9-]+$/i;
const WORD = /[a-z0-9]/i;
const isTonal = (l) => l.wave !== 'noise' && l.wave !== 'pink';
const addL = (arr, wave, freq, attack, sustain, decay, ex) => arr.push({ wave, freq, attack, sustain, decay, ...ex });
const swapWave = (ls, from, to, fn) => ls.forEach((l) => { if (from.includes(l.wave)) l.wave = to; fn?.(l); });

function hasStem(text, stems) {
  for (const s of stems) {
    if (ASCII.test(s)) {
      for (let i = text.indexOf(s); i !== -1; i = text.indexOf(s, i + 1)) {
        if ((i === 0 || !WORD.test(text[i - 1])) && (i + s.length === text.length || !WORD.test(text[i + s.length]))) return true;
      }
    } else if (text.includes(s)) return true;
  }
  return false;
}

function sanitizeLayer(layer) {
  if (!layer || typeof layer !== 'object' || !VALID_WAVES.has(layer.wave)) throw new TypeError('Bad layer');
  const out = { freq: 440, attack: 0.005, sustain: 0, decay: 0.1, ...layer };
  for (const [k, min, max, d] of BOUNDS) if (out[k] !== undefined) out[k] = round(clamp(out[k], min, max), d);
  return out;
}

export function sanitizePatch(patch) {
  if (!patch || !Array.isArray(patch.layers) || !patch.layers.length) throw new TypeError('Bad patch');
  return { volume: round(clamp(patch.volume ?? 1, 0.05, 1.5), 3), layers: patch.layers.map(sanitizeLayer) };
}

export function mutate(patch, amount = 0.15, seed) {
  const base = sanitizePatch(clonePatch(patch));
  const amt = clamp(amount, 0, 1);
  if (!amt) return base;
  const rng = createRng(seed !== undefined ? `m:${seed}` : `m:${Math.random()}:${Date.now()}`);
  const j = (s) => 1 + rng.range(-1, 1) * amt * s;

  base.layers = base.layers.map((l) => {
    const n = { ...l, freq: l.freq * j(0.35), decay: l.decay * j(0.35) };
    for (const [k, s, min] of [['sustain', 0.25, 0], ['attack', 0.25, 0.004], ['lpCutoff', 0.4, -1], ['lpEnd', 0.4, -1], ['vibratoDepth', 0.4, -1]]) {
      if (l[k] !== undefined && l[k] > min) n[k] *= j(s);
    }
    if (l.slide !== undefined) n.slide += rng.range(-8, 8) * amt;
    if (l.duty !== undefined) n.duty += rng.range(-0.18, 0.18) * amt;
    return sanitizeLayer(n);
  });
  return sanitizePatch(base);
}

export function preset(name, seed) {
  const patch = getRawPreset(name);
  return seed === undefined || seed === '' ? sanitizePatch(patch) : mutate(patch, 0.12, `p:${name}:${seed}`);
}

const MAT_FX = {
  metal(ls, m) {
    m.lp *= 1.45; m.d *= 1.38;
    swapWave(ls, ['sine', 'triangle'], 'square', (l) => { if (l.wave === 'square') l.duty = 0.24; });
    addL(ls, 'sine', clamp((ls[0]?.freq || 600) * 2.42, 420, 5200), 0.002, 0.01, 0.24, { hpCutoff: 500, gain: 0.28 });
  },
  wood(ls, m) {
    m.d *= 0.75;
    swapWave(ls, ['square', 'sawtooth'], 'triangle', (l) => {
      l.hpCutoff = Math.max(l.hpCutoff ?? 0, 150);
      l.lpCutoff = Math.min(l.lpCutoff ?? 2400, 2200);
    });
  },
  slime(ls) {
    swapWave(ls, ['square', 'sawtooth'], 'triangle', (l) => {
      const c = clamp(l.lpCutoff ?? 2800, 1200, 4800);
      l.lpCutoff = c; l.lpEnd = round(c * 0.26, 1); l.lpQ = Math.max(l.lpQ ?? 1, 5.5);
    });
    addL(ls, 'sine', 260, 0.005, 0.01, 0.095, { slide: 26, lpCutoff: 1900, lpQ: 4, gain: 0.42, delayMs: 14 });
  },
  retro(ls) {
    swapWave(ls, ['sine', 'triangle'], 'square', (l) => {
      if (l.wave === 'square') l.duty = 0.25;
      l.bitcrush = Math.max(l.bitcrush ?? 0, 0.45);
      l.attack = Math.min(l.attack, 0.004);
    });
  },
  soft(ls, m) {
    m.lp *= 0.72;
    swapWave(ls, ['square', 'sawtooth'], 'sine', (l) => { l.attack = Math.max(l.attack * 2.2, 0.016); });
  },
  glass(ls, m) {
    m.f *= 1.32; m.d *= 1.35;
    ls.forEach((l) => {
      if (isTonal(l)) l.wave = 'sine';
      l.hpCutoff = Math.max(l.hpCutoff ?? 0, 620);
      l.lpCutoff = Math.max(l.lpCutoff ?? 6200, 6200);
    });
  },
  stone(ls, m) {
    m.f *= 0.8; m.lp *= 0.72;
    addL(ls, 'pink', 520, 0.003, 0.01, 0.14, { lpCutoff: 850, lpEnd: 240, gain: 0.5 });
  },
  paper(ls, m) {
    m.d *= 0.8;
    addL(ls, 'noise', 1700, 0.002, 0.005, 0.045, { hpCutoff: 1200, lpCutoff: 5200, gain: 0.42 });
  },
};

const ADJ_FX = {
  high: (_ls, m) => { m.f *= 1.38; m.lp *= 1.25; },
  heavy(ls, m) {
    m.f *= 0.56; m.d *= 1.22; m.lp *= 0.72;
    addL(ls, 'pink', 420, 0.003, 0.015, 0.16, { lpCutoff: 640, lpEnd: 160, gain: 0.48 });
  },
  short: (_ls, m) => { m.d *= 0.6; },
  long: (_ls, m) => { m.d *= 1.65; },
  loud: (_ls, m) => { m.v *= 1.18; },
  quiet: (_ls, m) => { m.v *= 0.65; },
  bouncy(ls, m) { m.f *= 1.22; ls.forEach((l) => { if (isTonal(l)) l.slide = (l.slide ?? 0) + 12; }); },
  spooky(ls, m) {
    m.f *= 0.8; m.lp *= 0.75;
    ls.forEach((l) => { if (isTonal(l)) { l.vibratoDepth = Math.max(l.vibratoDepth ?? 0, 0.45); l.vibratoSpeed ??= 5.5; } });
  },
};

export function describe(prompt, seed) {
  const text = normalize(prompt);
  const foundArch = ARCHETYPES.find(([, s]) => hasStem(text, s))?.[0];
  const pick = (tbl) => tbl.filter(([, s]) => hasStem(text, s)).map(([k]) => k);
  const mats = pick(MATERIALS), adjs = pick(ADJECTIVES);
  const baseName = foundArch || PRESET_NAMES[Math.floor(createRng(`f:${text}|${seed ?? ''}`).next() * PRESET_NAMES.length)];
  const rng = createRng(`d:${foundArch || mats.length || adjs.length ? `${baseName}:${mats}:${adjs}` : text}|${seed ?? ''}`);

  const patch = getRawPreset(baseName);
  const m = { f: 1, d: 1, lp: 1, v: 1 };
  for (const k of mats) MAT_FX[k](patch.layers, m);
  for (const k of adjs) ADJ_FX[k](patch.layers, m);

  const sp = 1 + rng.range(-0.055, 0.055);
  const sd = 1 + rng.range(-0.07, 0.07);
  patch.volume = clamp((patch.volume ?? 1) * m.v, 0.1, 1);
  patch.layers = patch.layers.map((l) => {
    const n = { ...l, freq: l.freq * m.f * sp, attack: l.attack * Math.min(m.d, 1.4), sustain: l.sustain * m.d, decay: l.decay * m.d * sd };
    if (l.delayMs) n.delayMs *= m.d < 1 ? 0.78 : 1;
    if (l.lpCutoff) n.lpCutoff *= m.lp;
    if (l.lpEnd) n.lpEnd *= m.lp;
    return sanitizeLayer(n);
  });
  return sanitizePatch(patch);
}
