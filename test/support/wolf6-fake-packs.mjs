// Two made-up packs for tests and local runs: twelve people each, every text at a length a real
// pack has. No name or line here belongs to any published work.
export const PACK_LANGS = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];
const LABELS = ['alder', 'briar', 'cedar', 'dahlia', 'elm', 'fern', 'gorse', 'hazel', 'iris', 'juniper', 'kelp', 'laurel'];
const COLORS = ['#c93b3b', '#2d6a8e', '#8c2d66', '#a37a1c', '#2f8a62', '#c2601f', '#1f8a7c', '#3a5ccc', '#7a4fc0', '#4c3f5c', '#5c6778', '#b8406a'];
const NAMES = { 'zh-Hant': '甲乙丙丁戊己庚辛壬癸子丑', 'zh-Hans': '甲乙丙丁戊己庚辛壬癸子丑', ja: '甲乙丙丁戊己庚辛壬癸子丑', ko: '가나다라마바사아자차카타' };
const all = (f) => Object.fromEntries(PACK_LANGS.map((l) => [l, f(l)]));
const say = (l, zh, en, ja, ko) => ({ 'zh-Hant': zh, 'zh-Hans': zh, en, ja, ko })[l];

export function fakePack(id = 'test_a', x = {}) {
  const tag = id.at(-1).toUpperCase(), root = `https://assets.arkolink.com/library/test/wolf-pack-${id.at(-1)}`;
  const nameOf = (i, l) => (l === 'en' ? LABELS[i][0].toUpperCase() + LABELS[i].slice(1) + ' ' + tag : `${NAMES[l][i]}${tag}`);
  return {
    format: 1, id, version: '1.0.0', work: all((l) => say(l, `作品${tag}`, `Work ${tag}`, `作品${tag}`, `작품 ${tag}`)), name: all((l) => say(l, `作品${tag}・測試包`, `Work ${tag} (test pack)`, `作品${tag} テストパック`, `작품 ${tag} 테스트 팩`)),
    people: LABELS.map((label, i) => ({ key: `${label}_${id.at(-1)}`, label: `${label} ${tag.toLowerCase()}`, play: `Speaks like ${label}: short plain sentences, and a dry word at the end of a point.`, color: COLORS[i], art: `${root}/char-${i + 1}.webp`,
      name: all((l) => nameOf(i, l)), style: all((l) => say(l, '說話簡短，偶爾補一句冷話', 'Short sentences, a dry aside', '短く話し、たまに一言そえる', '짧게 말하고 가끔 한마디')),
      lines: { out: all((l) => say(l, `${nameOf(i, l)}先退場了，你們慢慢聊。`, `${nameOf(i, l)} is off. Carry on.`, `${nameOf(i, l)}は先に抜けます。`, `${nameOf(i, l)} 먼저 갑니다.`)),
        win: all((l) => say(l, '這一局很精彩，大家辛苦了。', 'A fine match, everyone.', 'いい勝負でした。', '멋진 한 판이었어요.')),
        voted: all((l) => say(l, '票都到我這裡了？那我再說清楚一點。', 'All on me? Let me say it again, then.', '私に集まりましたか。もう一度話します。', '저한테 모였네요. 다시 말할게요.')) } })),
    bonds: [['out', 0, 1], ['out', 1, 0], ['voted', 2, 3], ['voted', 3, 2], ['win', 4, 5], ['win', 5, 4], ['out', 6, 7], ['voted', 7, 6], ['win', 8, 9], ['out', 10, 11]].map(([when, a, b]) => ({
      who: `${LABELS[a]}_${id.at(-1)}`, about: `${LABELS[b]}_${id.at(-1)}`, when,
      text: all((l) => ({ out: say(l, `${nameOf(b, l)}，剩下的我來聽。`, `${nameOf(b, l)}, I will listen for you.`, `${nameOf(b, l)}、あとは私が聞きます。`, `${nameOf(b, l)}, 나머지는 제가 들을게요.`),
        voted: say(l, `${nameOf(b, l)}，連你也投我？`, `You too, ${nameOf(b, l)}?`, `${nameOf(b, l)}まで私に？`, `${nameOf(b, l)}까지 저한테요?`),
        win: say(l, `${nameOf(b, l)}，回頭請你喝茶。`, `Tea is on me, ${nameOf(b, l)}.`, `${nameOf(b, l)}、お茶をおごります。`, `${nameOf(b, l)}, 차 한잔 살게요.`) })[when]) })),
    backgrounds: { day: `${root}/bg-day.webp`, night: `${root}/bg-night.webp`, daySoft: `${root}/bg-day-soft.webp`, nightSoft: `${root}/bg-night-soft.webp` },
    theme: tag === 'A' ? { day: { bg: '#a9b8cf', paper: '#e3eaf4', raise: '#f1f5fb', field: '#f8fafd', soft: '#cbd7e8', line: '#a3b3cc', foot: '#c0cde0', bar: '#151b2e', bar2: '#232b45' }, night: { bg: '#0a0c1c', paper: '#12142b', raise: '#1c1f3e', field: '#0e1023', bar: '#0f1126' } }
      : { day: { bg: '#a8bf9c', paper: '#e8f0dd', raise: '#f3f8ec', field: '#f9fcf5', soft: '#cfdfc0', bar: '#16241a' }, night: { bg: '#07130f', paper: '#0d1f1a', raise: '#152c25', bar: '#0b1a16' } },
    ...x,
  };
}
