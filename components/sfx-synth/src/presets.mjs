// 32 curated multi-layer procedural game SFX presets.
// Each line: "<name>|<volume>|<wave> <freqHz> <attMs> <susMs> <decMs> <gain> [<opt><val>...];..."
// Wave codes: s=sine, t=triangle, w=sawtooth, q=square, n=noise, p=pink.
// Opt codes: d=delayMs, s=slide, a=deltaSlide, v=vibratoDepth, r=vibratoSpeed,
//            u=duty, w=dutySweep, l=lpCutoff, e=lpEnd, q=lpQ, h=hpCutoff, p=hpQ, b=bitcrush.

export const WAVES = { s: 'sine', t: 'triangle', w: 'sawtooth', q: 'square', n: 'noise', p: 'pink' };
const KEYS = {
  d: 'delayMs', s: 'slide', a: 'deltaSlide', v: 'vibratoDepth', r: 'vibratoSpeed',
  u: 'duty', w: 'dutySweep', l: 'lpCutoff', e: 'lpEnd', q: 'lpQ', h: 'hpCutoff', p: 'hpQ', b: 'bitcrush',
};

const TABLE = Object.fromEntries(`
click|.67|s 1120 2 0 28 .8 s-48 h380;t 2280 2 0 15 .36 s-24 l5200
hover|.77|s 720 4 0 32 .7 s18 l2400;t 1440 4 0 22 .22 l3200
confirm|.67|t 659 3 15 75 .7 l3600;s 1319 3 0 60 .25;t 988 3 20 140 .78 d56 l4600;s 1976 4 0 110 .22 d56
cancel|.7|t 494 3 10 60 .7 s-14 l2200;s 330 4 10 110 .72 d48 s-16 l1600
error|.62|q 196 4 25 65 .68 s-6 l820 u.35;q 156 4 35 115 .75 d88 s-10 l700 u.35;t 98 4 20 90 .45 d88 l420
alert|.48|t 880 3 45 75 .7 l3400;q 880 3 35 65 .3 l2600 u.22;t 1175 3 55 125 .75 d118 l3800 v.25 r18;q 1175 3 45 105 .32 d118 l2800 u.22
typewriter|.98|n 1800 2 0 16 .75 l5800 h1900;t 1520 2 0 18 .46 d2 s-40 h600
hit|.95|t 215 2 10 95 1.18 s-38 l1150;s 520 2 0 25 .72 s-64;n 1100 2 6 55 .94 l3600 e750 h550
crit|.95|s 190 2 18 165 .95 s-40;w 440 2 12 115 .54 s-34 l2800 e460 b.22;n 1350 2 10 95 .62 l5200 e950 h850;t 1760 3 15 160 .42 d18 s14 l5600
hurt|.92|w 310 3 20 145 .86 s-28 l1450 e360 v.55 r22;s 150 2 10 115 .96 s-30;p 900 2 8 75 .58 l2200 e600 h380
slash|.82|n 1450 5 12 130 .88 s-12 l5000 e850 h750 q4.2;t 1680 4 8 95 .48 d10 s-42 l4800 h750;p 700 6 10 85 .4 l1600 h280
laser|.86|w 1480 2 10 145 .88 s-44 a30 l4400 e880 q2.2;q 740 2 10 115 .62 s-38 a24 l2800 e620 u.22;n 2200 2 0 22 .38 l6800 h2400
explosion|1|s 118 3 40 420 1.32 s-22 a8;p 720 4 60 500 1.38 s-16 l1800 e170 q1.6;n 1400 2 12 85 .95 l5400 e850 h450
shield|.98|t 620 2 15 220 .98 s-4 l3800 e1200 h280;s 1495 2 10 190 .5 s-2;s 215 2 8 75 1.02 s-28;n 1600 2 0 28 .5 l6000 h1800
whoosh|.96|p 1050 32 30 165 1.48 s-10 l3000 e480 h240 q3.2;s 160 25 20 120 .68 s14 l760
coin|.96|t 988 2 15 90 .74 l5400;s 1976 2 0 60 .25;t 1319 2 25 280 .78 d68 l6000;s 2637 3 0 160 .24 d68
pickup|.96|t 587 2 10 55 .78 l3600;t 880 2 15 110 .82 d44 l4400;s 1175 3 10 140 .52 d86
powerup|.96|t 523 3 15 75 .65 l3400;t 659 3 15 80 .68 d52 l3800;t 784 3 20 95 .72 d104 l4400;q 1047 4 40 220 .56 d156 l4200 e1800 u.25 v.22 r12;s 1568 8 30 260 .34 d156
heal|.88|s 698 28 30 240 .58 l3200;s 880 30 30 280 .58 d75 l3600;s 1047 38 40 360 .54 d150 v.2 r6.5;s 1397 45 20 320 .26 d155
unlock|.96|n 1800 2 0 22 .55 l4600 h1400;t 784 3 15 120 .76 d52 l4200;s 1175 3 25 290 .78 d118;s 2349 4 0 180 .22 d118
levelUp|.88|t 523 3 20 80 .68 l3600;t 659 3 20 80 .7 d74 l4000;t 784 3 20 90 .72 d148 l4400;t 1047 4 70 320 .78 d222 l4800;q 1319 6 60 300 .38 d222 l3600 u.25 v.2 r8;s 523 6 60 320 .42 d222
victory|.84|t 392 4 30 80 .68 l3000;t 523 4 30 80 .72 d92 l3400;t 659 4 35 90 .75 d184 l3800;t 784 5 120 420 .74 d285 l4600 v.18 r6;q 1047 8 110 400 .4 d285 l3600 u.25 v.18 r6;s 262 10 120 440 .56 d285 l1200
gameover|.88|t 330 6 60 110 .7 l1500;t 311 6 60 110 .7 d155 l1400;t 294 6 60 120 .7 d310 l1300;w 262 10 80 380 .58 d465 s-4 l1100 e420 v.22 r4.5;s 131 12 90 400 .55 d465 s-4
jump|.89|t 220 3 15 145 .82 s24 a-22 l2900;s 440 3 8 95 .36 s22 a-18
step|.86|s 138 2 4 44 .72 s-28;p 750 2 4 38 .45 l1450 h320
splash|.96|p 1150 8 20 230 1 s-8 l3800 e720 h420 q3.8;s 290 4 8 85 .68 d18 s26 l2200;s 470 4 6 72 .44 d72 s24
magic|.84|s 523 20 40 320 .62 s14 v.55 r13;t 784 25 30 290 .46 d42 s14 l4800;n 2200 30 20 240 .28 d85 l7400 h2800 q2.8
door|.98|t 940 2 0 26 .48 s-32 h420;n 1700 2 0 18 .38 l4400 h1300;s 165 3 12 135 .88 d76 s-24;p 580 4 10 100 .52 d76 l820 h160
cardFlip|.96|n 1650 2 6 34 .95 l6200 e2400 h1450 q2;p 1100 5 10 72 .82 d14 l2800 e920 h480;t 340 2 0 36 .5 d20 s-22 l1200
diceRoll|.68|t 1480 2 4 28 1.2 s-26 l4600 h650;n 2100 2 0 18 .72 l5800 h1700;t 1740 2 4 26 1.05 d34 s-28 l4800 h700;t 1340 2 4 24 .88 d68 s-24 l4400 h620;t 1600 2 4 22 .68 d102 s-22 l4400 h680
stamp|.78|s 192 2 12 88 .92 s-34;p 980 2 8 58 .68 l2400 e620 h280;t 1060 2 0 28 .4 d28 s-30 h520
gavel|.8|t 540 2 8 62 .88 s-26 l2400 e780 h180;n 1500 2 4 28 .58 d2 l4200 e1100 h900 q2.5;s 158 2 15 170 .92 d4 s-20
`.trim().split('\n').map((line) => {
  const [name, vol, spec] = line.split('|');
  return [name, [+vol, spec]];
}));

export const PRESET_NAMES = Object.freeze(Object.keys(TABLE));

export function getRawPreset(name) {
  const row = TABLE[name];
  if (!row) throw new RangeError(`Unknown preset: ${name}`);
  return {
    volume: row[0],
    layers: row[1].split(';').map((r) => {
      const p = r.split(' ');
      const l = { wave: WAVES[p[0]], freq: +p[1], attack: +p[2] / 1000, sustain: +p[3] / 1000, decay: +p[4] / 1000, gain: +p[5] };
      for (let i = 6; i < p.length; i++) l[KEYS[p[i][0]]] = +p[i].slice(1);
      return l;
    }),
  };
}

export function hasPreset(name) {
  return Object.hasOwn(TABLE, name);
}
