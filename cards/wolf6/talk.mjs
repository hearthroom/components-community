// What the page reads out of a speech, by matching words only: sentences, seat numbers, role
// words, what the speaker says they are, and quoted words. Nothing here asks a model.
// A role claim shown by mistake misleads the whole table; a missed one only leaves a blank.
// So a claim needs the speaker, "am" and a whole role word side by side, and any sign of a
// denial, a hearsay, a supposition or a question drops it.

const ROLE_WORDS = {
  'zh-Hant': { wolf: ['狼人'], whitewolf: ['白狼王', '白狼'], wolfking: ['狼王'], seer: ['預言家', '先知'], witch: ['女巫', '巫婆'], hunter: ['獵人'], guard: ['守護者', '守衛'], villager: ['平民', '村民', '白板'] },
  'zh-Hans': { wolf: ['狼人'], whitewolf: ['白狼王', '白狼'], wolfking: ['狼王'], seer: ['预言家', '先知'], witch: ['女巫', '巫婆'], hunter: ['猎人'], guard: ['守护者', '守卫'], villager: ['平民', '村民', '白板'] },
  en: { wolf: ['werewolves', 'werewolf'], whitewolf: ['white wolf king', 'white wolf', 'WWK'], wolfking: ['alpha wolf', 'wolf king'], seer: ['fortune teller', 'prophet', 'seer'], witch: ['witch'], hunter: ['hunter'], guard: ['bodyguard', 'protector'], villager: ['vanilla villager', 'villager', 'townie'] },
  ja: { wolf: ['人狼'], whitewolf: ['白狼王', '白狼'], wolfking: ['狼王'], seer: ['占い師', '予言者'], witch: ['魔女'], hunter: ['ハンター'], guard: ['ボディーガード', '騎士'], villager: ['村人', '素村', '市民'] },
  ko: { wolf: ['늑대인간'], whitewolf: ['흰 늑대왕', '백랑왕', '백랑'], wolfking: ['늑대왕'], seer: ['예언가', '예언자', '점쟁이'], witch: ['마녀'], hunter: ['사냥꾼', '헌터'], guard: ['보디가드', '수호자', '경호원'], villager: ['마을 사람', '시민', '주민', '평민'] },
};
// A side ("the village side") or the game's own name is not a role.
const NOT_ROLE = { zh: '(?!殺|杀|陣營|阵营)', en: '', ja: '(?!ゲーム|側|陣営|サイド)', ko: '(?!\\s?진영|\\s?팀)' };
const family = (lang) => (lang?.startsWith('zh') ? 'zh' : lang in ROLE_WORDS ? lang : 'en');
const cache = new Map();
/** One pattern for a language's role words, longest first, and the role each word names. */
function vocab(lang) {
  const key = lang in ROLE_WORDS ? lang : lang?.startsWith('zh') ? 'zh-Hant' : 'en';
  if (cache.has(key)) return cache.get(key);
  const role = new Map();
  for (const l of family(key) === 'zh' ? ['zh-Hant', 'zh-Hans'] : [key]) {
    for (const [r, words] of Object.entries(ROLE_WORDS[l])) for (const w of words) role.set(w.toLowerCase(), r);
  }
  const words = [...role.keys()].sort((a, b) => b.length - a.length).join('|');
  const src = key === 'en' ? `\\b(?:${words})s?\\b` : `(?:${words})${NOT_ROLE[family(key)]}`;
  const roleOf = (w) => { const k = w.toLowerCase(); return role.get(k) ?? role.get(k.replace(/s$/, '')); };
  const v = { src, roleOf };
  cache.set(key, v);
  return v;
}

/** The text cut into sentences. Joined together they are the text again, character for character. */
export function sentencesOf(text) {
  const raw = String(text ?? '').match(/(?:[^。！？!?.\n]|\.(?!\s|$|[」』”"’）)]))*(?:[。！？!?\n]+|\.+(?=\s|$|[」』”"’）)]))?[」』”"’）)]*[ \t\n]*/g) ?? [];
  const out = [];
  for (const s of raw) {
    if (!s) continue;
    // Nothing but marks and spaces belongs to the sentence before it.
    if (out.length && !/[\p{L}\p{N}]/u.test(s)) out[out.length - 1] += s;
    else out.push(s);
  }
  return out;
}

const wide = (s) => [...s].reduce((n, c) => n + (c.codePointAt(0) > 0x2e7f ? 1 : 0.45), 0);
/** Sentences grouped for reading: a new paragraph at the speaker's own line break or after about four lines on a phone. */
export function paragraphsOf(text) {
  const out = [];
  let now = [], len = 0;
  sentencesOf(text).forEach((s, i) => {
    now.push({ i, text: s });
    len += wide(s);
    if (len > 62 || /\n\s*$/.test(s)) { out.push(now); now = []; len = 0; }
  });
  if (now.length) out.push(now);
  return out;
}

const NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
const SEAT = /(?<![\d.第零一二三四五六七八九十百])(\d{1,2}|十[一二]?|[一二三四五六七八九])\s?(?:號|号|番(?!目)|번(?!째))|\bseats?\s?#?(\d{1,2})(?!\d)/gi;
/** Every seat number in the text: { n, at, text }. n is the table's size. */
export function seatRefs(text, n) {
  return [...String(text ?? '').matchAll(SEAT)].map((m) => ({ n: NUM[m[1]] ?? Number(m[1] ?? m[2]), at: m.index, text: m[0] })).filter((r) => r.n >= 1 && r.n <= n);
}
/** The sentences that name a seat. */
export const mentions = (text, seat, n) => sentencesOf(text).filter((s) => seatRefs(s, n).some((r) => r.n === seat));

/** Every whole role word in the text: { role, at, text }. */
export function roleWords(text, lang) {
  const v = vocab(lang);
  return [...String(text ?? '').matchAll(new RegExp(v.src, 'gi'))].map((m) => ({ role: v.roleOf(m[0]), at: m.index, text: m[0] })).filter((w) => w.role);
}

const QUOTED = /[「『“"]([^「」『』“”"]*)[」』”"]/g;
/** Quoted words long enough to be somebody's own line: { at, text, whole }. */
export const quotesIn = (text) => [...String(text ?? '').matchAll(QUOTED)].map((m) => ({ at: m.index, whole: m[0], text: m[1].trim() })).filter((q) => [...q.text].length >= 4);

// ---- claims. `say` is the claim itself; `off` anywhere before it in the sentence drops it;
// `after` is what may follow the role word.
const CLAIM = {
  zh: {
    say: (r) => {
      const plain = '(?:真的?|正牌|普通的?|純|纯|好|閉眼|闭眼)?';
      const one = '(?:一個|一个|一張|一张|一枚)';
      return `(?:我(?:自己|\\s?\\d{1,2}\\s?[號号])?(?:(?:真的|確實|确实)?(?:就|才|還|还|也|都|只)?是|這|这|認|认)(?:個|个|張|张|${one})?${plain}(${r})牌?`
        + `|我是?\\s?\\d{1,2}\\s?[號号][，,]?(?:還是|还是|就是)?${plain}(${r})${one}?`
        + `|我(?:自己)?${plain}(${r})${one}`
        + `|(${r})(?:就|才)?是我)`;
    },
    off: /[說说講讲稱称喊叫當当裝装扮]|不|沒|没|別|别|如果|假如|假設|假设|假使|倘若|要是|萬一|万一|就算|即使|哪怕|除非|以為|以为|懷疑|怀疑|覺得|觉得|認為|认为|猜|相信|難道|难道|好像|像|似乎|誰|谁|反正/,
    after: /^(?:[，,。！!；;\n：:]|\s|$)/,
  },
  en: {
    say: (r) => `(?:\\bI(?:\\s+am|['’]m)\\s+(?:(?:just|only|really|actually|truly)\\s+)?(?:(?:the|a|an|your)\\s+)?(?:(?:real|true|plain|simple|ordinary|regular|last)\\s+)?|\\bas\\s+(?:the|your|a)\\s+)(${r})`,
    off: /\b(?:if|not|never|says?|said|saying|thinks?|thought|believes?|claims?|claimed|claiming|calls?|called|suppose|supposing|pretend|imagine|unless|assum\w*|whether|suspects?|wish)\b|n['’]t\b/i,
    after: /^(?:[.,;:!\n]|$|\s(?:and|here|with|so|but|who)\b|\s*[—–-])/i,
  },
  ja: {
    say: (r) => `(?:(?:私|わたし|わたくし|あたし|僕|ぼく|俺|おれ|自分|ウチ|うち)(?:は|が|こそ|こそが)?、?(?:本物の|真の|ただの|普通の|素の)?(${r})(?:です|だ|である|なの|よ|CO|ＣＯ))`,
    off: /もし|仮に|たとえ|誰|言|って|番は|番が/,
    after: /^(?:[。、！!\n\s]|$|よ|わ|ぞ|ぜ|ね|し(?:ます|た)|から|けど|が、)/,
  },
  ko: {
    say: (r) => `(?:저는|전|나는|난|제가|내가|저)\\s?(?:진짜|그냥|평범한|진정한)?\\s?(${r})(?:입니다|이에요|예요|이야|야|이다|다|임)`,
    off: /만약|만일|혹시|누가|번은|번이|않|아니/,
    after: /^(?:[.,!。\n\s]|$)/,
  },
};
const WOLVES = ['wolf', 'whitewolf', 'wolfking'];
/**
 * What the speaker says they are, from their own words: { role, quote } or null. quote is the
 * sentence it stands in. Being a wolf counts only from a seat that exploded (exploded: true);
 * otherwise "I am a wolf, so why would I..." would read as one.
 */
export function claimIn(text, lang, { exploded = false } = {}) {
  const fam = family(lang);
  const rule = CLAIM[fam];
  const v = vocab(lang);
  const found = [];
  // Quoted words are somebody's line, not this speaker's: blanked out, positions kept.
  const plain = String(text ?? '').replace(QUOTED, (m) => m[0] + '\u0001'.repeat(Math.max(0, m.length - 2)) + m.at(-1));
  let at = 0;
  for (const whole of sentencesOf(text)) {
    const s = plain.slice(at, at + whole.length);
    at += whole.length;
    if (/[?？]/.test(s)) continue;
    for (const m of s.matchAll(new RegExp(rule.say(v.src), 'gi'))) {
      // A word that turns the claim around counts within its own clause, and a supposition or a
      // verb of saying also from the clause before.
      const before = s.slice(0, m.index);
      const clause = before.split(/[，,；;：:。]/).at(-1);
      const last = before.split(/[；;。]/).at(-1);
      const rest = s.slice(m.index + m[0].length);
      if (rule.off.test(clause) || SUPPOSE[fam].test(last) || !rule.after.test(rest)) continue;
      if (fam === 'ja' && /^(?:です|だ)?(?:か|と|って)/.test(rest)) continue;
      const role = v.roleOf(m.slice(1).find(Boolean));
      if (!role || (WOLVES.includes(role) && !exploded)) continue;
      found.push({ role, quote: whole.trim() });
    }
  }
  const roles = new Set(found.map((c) => c.role));
  return roles.size === 1 ? found.at(-1) : null;
}
const SUPPOSE = {
  zh: /如果|若|假如|假設|假设|假使|倘若|要是|萬一|万一|就算|即使|哪怕|[說说講讲][，,：:]?$/,
  en: /\b(?:if|suppose|supposing|imagine|unless|assum\w*)\b/i,
  ja: /もし|仮に|たとえ/,
  ko: /만약|만일|혹시/,
};
