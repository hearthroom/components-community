// Fault-tolerant streaming script & dialogue parser for official/beat-pager.
// Pure functions, zero DOM dependencies, zero external network access.

const FW_PUNCT = { ',': '，', '?': '？', '!': '！', ';': '；', ':': '：' };
const CJK_CLASS = '\\u2E80-\\u9FFF\\uFF00-\\uFFEF「」『』（）…—';
const CJK_PUNCT_RE = new RegExp(
  `([${CJK_CLASS}])[ \\t]*([,?!;:])|([,?!;:])[ \\t]*(?=[${CJK_CLASS}])`,
  'g',
);
const HTML_TAG_LINE_RE = /^\s*<\/?(?:div|table|tr|td|th|thead|tbody|style|script)\b[^>]*>/i;
const HR_RULE_RE = /^[-*_=]{3,}$/;

const DAY_HEAD_RE =
  /^【[ \t]*第?[ \t]*([0-9０-９一二三四五六七八九十百零〇]+)[ \t]*天[ \t]*[・·．.\-—｜|][ \t]*([^・·｜|】]+?)[ \t]*(?:[・·．.\-—｜|][ \t]*([^】]+?))?[ \t]*】[ \t]*$/;
const SCENE_HEAD_RE =
  /^[〔［\[【][ \t]*(?:場景|场景|scene)[ \t]*[〕］\]】][ \t]*(.+)$/i;
const DIR_TAG_RE =
  /^[〔［\[](演出|演出效果|鏡頭|镜头|登場|登场|退場|退场|fx|scene)[ \t]*[:：][ \t]*(.+?)[〕］\]][ \t]*$/i;
const DIR_BRACKET_RE =
  /^[〔［\[](演出|演出效果|鏡頭|镜头|登場|登场|退場|退场)[〕］\]][ \t]*(.+)$/;

const SYS_RE = /^【(?:系統|系统|世界之聲|世界之声|system)】[ \t]*[：:]?[ \t]*(.+)$/i;
const VOICE_RE = /^[《〈][ \t]*(.+?)[ \t]*[》〉][ \t]*$/;
const OOC_RE = /^[（(][ \t]*(?:戲外|戏外|ooc|備註|备注)[ \t]*[：:][ \t]*(.+?)[）)]?[ \t]*$/i;

// Speaker patterns:
// 1) Explicit expression or explicit colon (always trusted as dialogue, including unregistered NPCs & ???)
const SPEAKER_TOKEN = '(?:[？?]{1,6}|[^\\s「」『』“”"：:，。！？?、…【】〔〕《》\\[\\]<>（）()*#-]{1,16})';
const SAY_EXPLICIT_RE = new RegExp(
  `^(${SPEAKER_TOKEN})[ \\t]*(?:[（(]([^）)]{1,16})[)）][ \\t]*[：:]?|[：:])[ \\t]*([「『“"])(.*)$`,
);
// 2) Bare speaker immediately followed by opening quote (strictly guarded against false prose hits)
const BARE_SPEAKER_TOKEN = '(?:[？?]{1,6}|[^\\s「」『』“”"：:，。！？?、…【】〔〕《》\\[\\]<>（）()*#-]{1,10})';
const SAY_BARE_RE = new RegExp(`^(${BARE_SPEAKER_TOKEN})[ \\t]*([「『“"])(.*)$`);

const UNKNOWN_SPEAKER_RE = /^[？?]+$/;
const PROSE_VERB_RE =
  /(?:沒有|没有|不是|正在|已經|已经|忽然|突然|只是|一邊|一边|輕聲|轻声|低聲|低声|說|说|道|問|问|喊|笑|唸|念|想|提|看|聽|听|寫|写|讀|读|叫|稱|称|覺得|觉得|聽到|听到|想到|提到|說了|说了|說過|说过)$/;

function parseChineseNum(str) {
  const digits = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  let total = 0;
  let cur = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (digits[ch]) {
      cur = digits[ch];
    } else if (ch === '十') {
      total += (cur || 1) * 10;
      cur = 0;
    } else if (ch === '百') {
      total += (cur || 1) * 100;
      cur = 0;
    }
  }
  return total + cur;
}

function toHalfNum(str) {
  const half = String(str).replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248));
  const withZh = half.replace(/[一二三四五六七八九十百零〇]+/g, (m) => String(parseChineseNum(m)));
  const n = Number(withZh);
  return Number.isFinite(n) ? n : null;
}

/**
 * Strips trailing [status]/[choices] (or custom stopMarkers) blocks and HTML comments.
 * During streaming (complete === false), an unclosed HTML comment is hidden so partial
 * markup never flashes; once complete === true, an unclosed `<!--` is preserved verbatim.
 */
export function stripBody(text, options = {}) {
  const complete = options.complete !== false;
  let t = String(text ?? '');
  t = t.replace(/<!--[\s\S]*?-->/g, '');
  if (!complete) {
    const open = t.indexOf('<!--');
    if (open >= 0) t = t.slice(0, open);
  }
  const markers = Array.isArray(options.stopMarkers) && options.stopMarkers.length
    ? options.stopMarkers
    : ['status', 'choices'];
  const escaped = markers.map((m) => String(m).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const stopRe = new RegExp(`^[ \\t]*\\[(?:${escaped})\\]`, 'im');
  const m = stopRe.exec(t);
  return m ? t.slice(0, m.index) : t;
}

const CJK_ELLIPSIS_RE = new RegExp(
  `([${CJK_CLASS}])[ \\t]*\\.{3,}|\\.{3,}[ \\t]*(?=[${CJK_CLASS}])`,
  'g',
);

/**
 * Converts CJK-adjacent halfwidth punctuation to fullwidth and normalizes leading
 * unknown question-mark speakers (`???` -> `？？？`) while leaving Latin/numbers untouched.
 */
export function normalizePunct(line) {
  let l = String(line ?? '');
  l = l.replace(/^[？?]+(?=[ \t]*(?:[（(]|[：:]?[ \t]*[「『“"]))/, (m) => m.replace(/\?/g, '？'));
  l = l.replace(CJK_ELLIPSIS_RE, (_all, pre) => (pre ? `${pre}……` : '……'));
  l = l.replace(CJK_PUNCT_RE, (_all, pre, p1, p2) => (pre ? pre + FW_PUNCT[p1] : FW_PUNCT[p2]));
  return l;
}

const CLOSE_QUOTE = { '「': '」', '『': '』', '“': '”', '"': '"' };

/**
 * Finds the matching closing quote for a confirmed dialogue body (supporting nested quotes)
 * and separates any trailing narration after the closing quote.
 */
export function splitSpeechBody(body, openQuote = '「') {
  const s = String(body ?? '');
  const closeQuote = CLOSE_QUOTE[openQuote] || '」';
  if (openQuote === closeQuote) {
    const idx = s.indexOf(closeQuote);
    if (idx < 0) return { line: s, tail: '' };
    return { line: s.slice(0, idx), tail: s.slice(idx + 1).trim() };
  }
  let depth = 1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === openQuote) depth++;
    else if (ch === closeQuote && --depth === 0) {
      return { line: s.slice(0, i), tail: s.slice(i + 1).trim() };
    }
  }
  return { line: s, tail: '' };
}

// A space distinguishes sentence stops from decimal points and dots inside links.
// Keep titles, initials, dotted short forms and ellipses with the following words.
const SHORT_FORM_RE = /^(?:[a-z]|(?:[a-z]\.)+[a-z]|mr|mrs|ms|dr|prof|sr|jr|st|rev|gen|capt|sgt|lt|col|vs|etc|fig|vol|dept|inc|ltd|approx|ph\.d)$/i;
const BEFORE_NUMBER_RE = /^(?:no|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)$/i;
const URL_START_RE = /(?:^|[([<])(?:https?:\/\/|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:]|$))/i;

function isFullStop(text, start, i) {
  if (text[i + 1] && !/\s/.test(text[i + 1])) return false;
  if (start === i || /^\s+\./.test(text.slice(i + 1))) return false;
  if (/[.\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text[i - 1])) return false;
  const word = text.slice(start, i).replace(/^[([“‘]+/, '');
  if (BEFORE_NUMBER_RE.test(word) && /^\s+\d/.test(text.slice(i + 1))) return false;
  return !SHORT_FORM_RE.test(word);
}

/**
 * Splits overly long narration paragraphs at sentence boundaries outside quotes.
 * Short tails (< 14 chars) merge back into the previous beat.
 */
export function splitLongProse(text, maxLength = 110) {
  const s = String(text ?? '').trim();
  if (!s || s.length <= maxLength) return s ? [s] : [];
  const minChunk = Math.max(16, Math.min(40, Math.floor(maxLength * 0.5)));
  const out = [];
  let cur = '';
  let depth = 0;
  let inAsciiQuote = false;
  let wordStart = 0;
  let inUrl;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    cur += c;
    if (c === '「' || c === '『' || c === '“') depth++;
    else if ((c === '」' || c === '』' || c === '”') && depth > 0) depth--;
    else if (c === '"') inAsciiQuote = !inAsciiQuote;

    if (/\s/.test(c)) { wordStart = i + 1; inUrl = undefined; }
    const next = s[i + 1] || '';
    // A URL's query or path can also contain a question or exclamation mark.
    if ((c === '?' || c === '!') && /\S/.test(next)) {
      inUrl ??= URL_START_RE.test(s.slice(wordStart, i));
      if (inUrl) continue;
    }
    if (
      depth === 0 &&
      !inAsciiQuote &&
      (/[。！？!?]/.test(c) || (c === '.' && isFullStop(s, wordStart, i))) &&
      !/[」』”"）)。！？!?…]/.test(next) &&
      cur.length >= minChunk
    ) {
      out.push(cur.trim());
      cur = '';
    }
  }
  const rest = cur.trim();
  if (rest) {
    if (out.length && rest.length < 14) {
      // Retain the original gap after a period when the last two beats rejoin.
      out[out.length - 1] += out[out.length - 1].endsWith('.') ? cur : rest;
    } else out.push(rest);
  }
  return out;
}

/**
 * Parses scene header lines:
 * - `【第N天・地點・時段】` (supports Chinese/fullwidth digits and multi-part places)
 * - `〔場景〕地點｜時段｜在場名單`
 */
export function parseSceneHeader(line) {
  const raw = String(line ?? '').trim();
  if (!raw) return null;
  let m = DAY_HEAD_RE.exec(raw) || DAY_HEAD_RE.exec(raw.replace(/^[^【\n]{1,8}(?=【[ \t]*第)/, ''));
  if (m) {
    const place = m[2].trim();
    let time = (m[3] || '').trim();
    const parts = time.split(/[ \t]*[・·．.\-—｜|][ \t]*/).filter(Boolean);
    if (parts.length > 1) time = parts[parts.length - 1];
    return {
      day: toHalfNum(m[1]),
      place,
      time,
      cast: [],
      raw,
    };
  }
  m = SCENE_HEAD_RE.exec(raw);
  if (m) {
    const parts = m[1].split(/[｜|]/);
    const place = (parts[0] || '').trim();
    if (!place) return null;
    const time = (parts[1] || '').trim();
    const castRaw = (parts[2] || '').trim();
    const cast = castRaw
      ? castRaw
          .replace(/[（(][^）)]*[）)]?|[）)]/g, '')
          .split(/[、,，\s・·＋+/／]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    return { day: null, place, time, cast, raw };
  }
  return null;
}

function normalizeExpression(rawExpr, options) {
  const def = options.defaultExpression ?? 'normal';
  const raw = String(rawExpr || '').trim();
  if (!raw) return { expr: def, rawExpr: '' };
  const aliases = options.expressionAliases || {};
  const mapped = Object.prototype.hasOwnProperty.call(aliases, raw) ? aliases[raw] : raw;
  if (Array.isArray(options.expressions) && options.expressions.length > 0) {
    if (options.expressions.includes(mapped)) return { expr: mapped, rawExpr: raw };
    return { expr: def, rawExpr: raw };
  }
  return { expr: mapped, rawExpr: raw };
}

function resolveSpeakerName(rawName, speakerSet, speakerAliases) {
  const name = String(rawName || '').trim();
  const mapped = speakerAliases && Object.prototype.hasOwnProperty.call(speakerAliases, name)
    ? speakerAliases[name]
    : name;
  const known = speakerSet ? speakerSet.has(mapped) : false;
  return { speaker: mapped, knownSpeaker: known };
}

function splitFxValues(raw) {
  return String(raw || '')
    .split(/[、，,｜|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Parses a full or streaming AI narrative reply into an ordered beat list.
 *
 * @param {string} text
 * @param {{
 *   complete?: boolean,
 *   speakers?: string[],
 *   speakerAliases?: Record<string, string>,
 *   expressions?: string[],
 *   expressionAliases?: Record<string, string>,
 *   defaultExpression?: string,
 *   sceneKeys?: Record<string, string>,
 *   maxLineLength?: number,
 *   normalizePunctuation?: boolean,
 *   stopMarkers?: string[],
 *   customLineParser?: (line: string) => (object | null),
 * }} [options]
 */
export function parseBeatScript(text, options = {}) {
  const complete = options.complete !== false;
  const maxLineLength = typeof options.maxLineLength === 'number' && options.maxLineLength > 0 ? options.maxLineLength : 110;
  const doPunct = options.normalizePunctuation !== false;
  const hasSpeakerList = Array.isArray(options.speakers) && options.speakers.length > 0;
  const speakerSet = hasSpeakerList ? new Set(options.speakers) : null;
  const speakerAliases = options.speakerAliases || null;
  const sceneKeys = options.sceneKeys || null;

  let body = stripBody(text, { complete, stopMarkers: options.stopMarkers });
  if (!complete && !/\r?\n$/.test(body)) {
    const cut = body.lastIndexOf('\n');
    body = cut >= 0 ? body.slice(0, cut + 1) : '';
  }

  const lines = body.split(/\r?\n/);
  const beats = [];
  let pre = [];
  let activeScene = null;

  function buildAdvPre(directives) {
    const out = [];
    for (const d of directives) {
      out.push(d);
    }
    return out;
  }

  function pushBeat(beat) {
    const attachedPre = buildAdvPre(pre);
    pre = [];
    const fx = [];
    let localScene = activeScene;
    for (const d of attachedPre) {
      if (d.k === 'head') localScene = d.v;
      else if (d.k === 'fx') fx.push(...d.v);
    }
    const entry = {
      index: beats.length,
      kind: beat.kind,
      speaker: beat.speaker || '',
      expr: beat.expr || '',
      rawExpr: beat.rawExpr || '',
      knownSpeaker: Boolean(beat.knownSpeaker),
      text: beat.text || '',
      lines: beat.lines || null,
      pre: attachedPre,
      sceneHint: localScene,
      fx,
      ...(beat.extra || {}),
    };
    beats.push(entry);
    return entry;
  }

  function processLine(rawLine, depth = 0) {
    if (depth > 4) {
      if (rawLine.trim()) pushBeat({ kind: 'narr', text: rawLine.trim() });
      return;
    }
    if (HTML_TAG_LINE_RE.test(rawLine)) return;
    let l = String(rawLine || '')
      .replace(/^[ \t]*>[ \t]?/, '')
      .replace(/\*\*/g, '')
      .trim();
    if (!l || HR_RULE_RE.test(l)) return;
    if (doPunct) l = normalizePunct(l);

    if (typeof options.customLineParser === 'function') {
      const custom = options.customLineParser(l);
      if (custom) {
        if (custom.directive) {
          pre.push(custom.directive);
        } else {
          pushBeat(custom);
        }
        return;
      }
    }

    // 1. Scene headers
    const hdr = parseSceneHeader(l);
    if (hdr) {
      activeScene = hdr;
      pre.push({ k: 'head', v: hdr });
      if (sceneKeys && Object.prototype.hasOwnProperty.call(sceneKeys, hdr.place)) {
        pre.push({ k: 'scene', v: sceneKeys[hdr.place] });
      }
      return;
    }

    // 2. Stage directives: [演出: ...], [鏡頭: ...], [登場: ...], [退場: ...], 〔演出〕...
    let m = DIR_TAG_RE.exec(l) || DIR_BRACKET_RE.exec(l);
    if (m) {
      const tag = m[1].toLowerCase();
      const val = m[2].trim();
      if (/演出|fx/.test(tag)) {
        const list = splitFxValues(val);
        if (list.length) pre.push({ k: 'fx', v: list });
      } else if (/鏡|镜|scene/.test(tag)) {
        pre.push({ k: 'scene', v: val });
      } else if (/登/.test(tag)) {
        pre.push({ k: 'enter', v: val });
      } else if (/退/.test(tag)) {
        pre.push({ k: 'exit', v: val });
      }
      return;
    }

    // 3. System / World Voice lines (merge consecutive up to 3 lines when no directives between them)
    if ((m = SYS_RE.exec(l)) || (m = VOICE_RE.exec(l))) {
      const content = m[1].trim();
      const prev = beats[beats.length - 1];
      if (prev && prev.kind === 'system' && prev.lines && prev.lines.length < 3 && pre.length === 0) {
        prev.lines.push(content);
        prev.text = prev.lines.join('\n');
      } else {
        pushBeat({ kind: 'system', text: content, lines: [content] });
      }
      return;
    }

    // 4. OOC / Note lines
    if ((m = OOC_RE.exec(l))) {
      pushBeat({ kind: 'ooc', text: m[1].trim() });
      return;
    }

    // 5. Dialogue with explicit expression or colon
    if ((m = SAY_EXPLICIT_RE.exec(l))) {
      const rawSpeaker = m[1];
      const rawExpr = m[2] || '';
      const openQ = m[3];
      const { speaker, knownSpeaker } = resolveSpeakerName(rawSpeaker, speakerSet, speakerAliases);
      const isUnknown = UNKNOWN_SPEAKER_RE.test(rawSpeaker);
      const inSceneCast = Boolean(activeScene && activeScene.cast.includes(speaker));
      const looksLikeProseVerb = !rawExpr && !knownSpeaker && !inSceneCast && !isUnknown && PROSE_VERB_RE.test(rawSpeaker);
      if (!looksLikeProseVerb) {
        const { line, tail } = splitSpeechBody(m[4], openQ);
        const { expr, rawExpr: keptRawExpr } = normalizeExpression(rawExpr, options);
        pushBeat({ kind: 'say', speaker, expr, rawExpr: keptRawExpr, knownSpeaker, text: line });
        if (tail) processLine(tail, depth + 1);
        return;
      }
    }

    // 6. Bare speaker followed immediately by opening quote (guarded against false hits in prose)
    if ((m = SAY_BARE_RE.exec(l))) {
      const rawSpeaker = m[1];
      const openQ = m[2];
      const { line, tail } = splitSpeechBody(m[3], openQ);
      const { speaker, knownSpeaker } = resolveSpeakerName(rawSpeaker, speakerSet, speakerAliases);
      const isUnknown = UNKNOWN_SPEAKER_RE.test(rawSpeaker);
      const inSceneCast = Boolean(activeScene && activeScene.cast.includes(speaker));
      const allowedBare = hasSpeakerList
        ? (knownSpeaker || inSceneCast || isUnknown) && !tail
        : (isUnknown || (!PROSE_VERB_RE.test(rawSpeaker) && rawSpeaker.length <= 8 && !tail));
      if (allowedBare) {
        const { expr } = normalizeExpression('', options);
        pushBeat({ kind: 'say', speaker, expr, rawExpr: '', knownSpeaker, text: line });
        if (tail) processLine(tail, depth + 1);
        return;
      }
    }

    // 7. Fallback narration (split long prose safely outside quotes)
    for (const part of splitLongProse(l, maxLineLength)) {
      pushBeat({ kind: 'narr', text: part });
    }
  }

  for (let i = 0; i < lines.length; i++) {
    processLine(lines[i], 0);
  }

  return {
    beats,
    tail: pre,
    sceneHint: activeScene,
  };
}

/**
 * Converts a parsed beat into the `{ pre, b }` step payload accepted by
 * `official/adv-kit`'s `createSceneDirector().step(step, render)`.
 */
export function toAdvKitStep(beat) {
  const pre = [];
  for (const d of beat?.pre || []) {
    if (d.k === 'head' && d.v) {
      pre.push({ t: 'head', head: { day: d.v.day, place: d.v.place, time: d.v.time } });
    } else if (d.k === 'scene' && d.v) {
      pre.push({ t: 'scene', key: d.v });
    }
  }
  return { pre, b: beat };
}
