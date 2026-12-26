import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBeatScript,
  stripBody,
  normalizePunct,
  splitSpeechBody,
  splitLongProse,
  parseSceneHeader,
  toAdvKitStep,
} from '../src/parser.mjs';

test('stripBody removes [status]/[choices] tails and streaming-safe HTML comments', () => {
  const raw = '夜風吹過屋簷。\n<!-- hidden -->\n梅普露（笑）「好耶！」\n[status]\nHP: 100\n[choices]\n1. 繼續';
  assert.equal(stripBody(raw, { complete: true }).trim(), '夜風吹過屋簷。\n\n梅普露（笑）「好耶！」');
  // In-line mention of [status] inside prose is NOT cut.
  assert.match(stripBody('她看了一眼 [status] 面板。', { complete: true }), /面板/);
  // Streaming unclosed HTML comment is hidden until closed.
  assert.equal(stripBody('台詞開始<!-- 正在寫的註釋', { complete: false }), '台詞開始');
  // Complete message with unclosed <!-- keeps the original text (never swallows prose).
  assert.equal(stripBody('台詞開始<!-- 不是註釋', { complete: true }), '台詞開始<!-- 不是註釋');
});

test('normalizePunct converts CJK-adjacent punctuation and full unknown question-mark speakers', () => {
  assert.equal(normalizePunct('???「你是誰?」'), '？？？「你是誰？」');
  assert.equal(normalizePunct('???(驚訝)「真的嗎?!」'), '？？？(驚訝)「真的嗎？！」');
  assert.equal(normalizePunct('時間是 12:30, HP: 100, v1.2'), '時間是 12:30, HP: 100, v1.2');
  assert.equal(normalizePunct('Alice: "Wait..."'), 'Alice: "Wait..."');
  assert.equal(normalizePunct('十香:「等等...你好!」'), '十香：「等等……你好！」');
});

test('splitSpeechBody handles nested quotes and splits trailing narration after closing quote', () => {
  assert.deepEqual(splitSpeechBody('他說『別怕』然後走了。」她低頭笑了一下。'), {
    line: '他說『別怕』然後走了。',
    tail: '她低頭笑了一下。',
  });
  assert.deepEqual(splitSpeechBody('「內層引用」還沒說完」後面接旁白。'), {
    line: '「內層引用」還沒說完',
    tail: '後面接旁白。',
  });
  // Unclosed quote during streaming preserves entire body.
  assert.deepEqual(splitSpeechBody('正在講一半的話'), {
    line: '正在講一半的話',
    tail: '',
  });
});

test('splitLongProse splits outside quotes and merges short tails', () => {
  const long =
    '雨滴敲打著玻璃窗，整個星港茶館裡瀰漫著溫熱的紅茶香氣，遠處的飛船訊號燈一閃一閃地亮著。' +
    '她輕聲唸著「不要回頭看。前方還有路。」沒有停下腳步，繼續走向櫃檯邊的角落座位。' +
    '茶杯發出一聲清脆的碰撞聲，桌上的懷錶指針正好指向六點整。嗯。';
  const parts = splitLongProse(long, 60);
  assert.ok(parts.length >= 2, 'long prose splits into multiple beats');
  // Never splits inside 「不要回頭看。前方還有路。」
  assert.ok(parts.some((p) => p.includes('「不要回頭看。前方還有路。」')), 'quote stays intact');
  // Short tail "嗯。" is merged into the previous beat.
  assert.ok(parts[parts.length - 1].endsWith('嗯。') && parts[parts.length - 1].length > 14);
});

test('parseSceneHeader reads Chinese/full-width day headers and bracketed scene headers', () => {
  assert.deepEqual(parseSceneHeader('【第１天・星港茶館・黃昏】'), {
    day: 1,
    place: '星港茶館',
    time: '黃昏',
    cast: [],
    raw: '【第１天・星港茶館・黃昏】',
  });
  assert.deepEqual(parseSceneHeader('【第十二天・封印洞窟・地下水脈・深夜】'), {
    day: 12,
    place: '封印洞窟',
    time: '深夜',
    cast: [],
    raw: '【第十二天・封印洞窟・地下水脈・深夜】',
  });
  assert.deepEqual(parseSceneHeader('〔場景〕商店街｜傍晚｜十香、琴里（耳機）'), {
    day: null,
    place: '商店街',
    time: '傍晚',
    cast: ['十香', '琴里'],
    raw: '〔場景〕商店街｜傍晚｜十香、琴里（耳機）',
  });
});

test('parseBeatScript parses speakers, expressions, unregistered extras, trailing narration, and prevents false speaker hits', () => {
  const script = [
    '【第2天・星港茶館・傍晚】',
    '[演出: 震動、閃光]',
    '琴里（得意）「照計畫進行！」她轉了轉手裡的棒棒糖。',
    '路人甲（驚訝）「那邊有飛船降落了!」',
    '???「終於找到你了?」',
    '她沒有說「琴里」這兩個字，只是看著窗外。',
    '【系統】獲得情報：港區密鑰',
    '【系統】好感度略有變化',
    '（戲外：本段進入下一幕）',
  ].join('\n');

  const res = parseBeatScript(script, {
    complete: true,
    speakers: ['琴里', '十香'],
    expressions: ['normal', 'smile', 'surprised'],
    expressionAliases: { 得意: 'smile', 驚訝: 'surprised' },
  });

  // Check beats order and semantics
  assert.equal(res.beats[0].kind, 'say');
  assert.equal(res.beats[0].speaker, '琴里');
  assert.equal(res.beats[0].expr, 'smile');
  assert.equal(res.beats[0].rawExpr, '得意');
  assert.equal(res.beats[0].knownSpeaker, true);
  assert.equal(res.beats[0].text, '照計畫進行！');
  assert.equal(res.beats[0].sceneHint.place, '星港茶館');
  assert.deepEqual(res.beats[0].fx, ['震動', '閃光']);

  // Trailing narration after closing quote split into its own narr beat
  assert.equal(res.beats[1].kind, 'narr');
  assert.equal(res.beats[1].text, '她轉了轉手裡的棒棒糖。');

  // Unregistered NPC with expression falls back gracefully
  assert.equal(res.beats[2].kind, 'say');
  assert.equal(res.beats[2].speaker, '路人甲');
  assert.equal(res.beats[2].expr, 'surprised');
  assert.equal(res.beats[2].knownSpeaker, false);

  // Fullwidth unknown speaker ???
  assert.equal(res.beats[3].kind, 'say');
  assert.equal(res.beats[3].speaker, '？？？');
  assert.equal(res.beats[3].expr, 'normal');
  assert.equal(res.beats[3].knownSpeaker, false);
  assert.equal(res.beats[3].text, '終於找到你了？');

  // Prose containing a quote with a character name inside is NOT misclassified as dialogue
  assert.equal(res.beats[4].kind, 'narr');
  assert.match(res.beats[4].text, /她沒有說「琴里」/);

  // Consecutive system lines merge into one system beat (max 3)
  assert.equal(res.beats[5].kind, 'system');
  assert.deepEqual(res.beats[5].lines, ['獲得情報：港區密鑰', '好感度略有變化']);

  // OOC line
  assert.equal(res.beats[6].kind, 'ooc');
});

test('parseBeatScript streaming mode drops incomplete trailing line and ignores block HTML HUD rows while keeping inline tags in dialogue', () => {
  const partial = '<div>fake hud</div>\n琴里（笑）「第一句<br>第二句」\n<i>她輕輕嘆了口氣。</i>\n十香（驚訝）「還在串流中沒換行';
  const r1 = parseBeatScript(partial, { complete: false });
  assert.equal(r1.beats.length, 2);
  assert.equal(r1.beats[0].speaker, '琴里');
  assert.equal(r1.beats[0].text, '第一句<br>第二句');
  assert.equal(r1.beats[1].kind, 'narr');
  assert.equal(r1.beats[1].text, '<i>她輕輕嘆了口氣。</i>');

  const r2 = parseBeatScript(partial + '」', { complete: true });
  assert.equal(r2.beats.length, 3);
  assert.equal(r2.beats[2].speaker, '十香');
});

test('toAdvKitStep produces adv-kit createSceneDirector compatible pre/b payload', async () => {
  const { createSceneTable, planScene } = await import('../../adv-kit/src/scene.mjs');
  const res = parseBeatScript('【第3天・茶館・夜】\n十香（笑）「開飯了！」', {
    complete: true,
    sceneKeys: { 茶館: 'teahouse' },
  });
  const step = toAdvKitStep(res.beats[0]);
  assert.deepEqual(step.pre, [
    { t: 'head', head: { day: 3, place: '茶館', time: '夜' } },
    { t: 'scene', key: 'teahouse' },
  ]);
  assert.equal(step.b.speaker, '十香');
  assert.equal(step.b.text, '開飯了！');

  // Verify real adv-kit planScene consumes toAdvKitStep output directly
  const table = createSceneTable({
    places: ['teahouse'],
    backgrounds: { 'teahouse@night': 'tea-night.webp', 'teahouse@day': 'tea-day.webp' },
    timeWords: [['night', /夜/]],
  });
  const plan = planScene(null, step.pre, step.b, table);
  assert.equal(plan.next.place, 'teahouse');
  assert.equal(plan.next.time, 'night');
  assert.equal(plan.next.file, 'tea-night.webp');
  assert.equal(plan.tier, 'init');
});

test('parseBeatScript handles ??? with expression, English dialogue, speaker aliases, and unknown expression fallback', () => {
  const script = [
    '???（驚訝）「誰在那裡?」',
    'Alice (smile): "Welcome aboard!"',
    '夜刀神十香（胡亂寫的表情）「肚子餓了。」',
  ].join('\n');
  const res = parseBeatScript(script, {
    complete: true,
    speakers: ['十香', 'Alice'],
    speakerAliases: { 夜刀神十香: '十香' },
    expressions: ['normal', 'smile', 'surprised'],
    expressionAliases: { 驚訝: 'surprised' },
    defaultExpression: 'normal',
  });
  assert.equal(res.beats[0].speaker, '？？？');
  assert.equal(res.beats[0].expr, 'surprised');
  assert.equal(res.beats[0].knownSpeaker, false);
  assert.equal(res.beats[1].speaker, 'Alice');
  assert.equal(res.beats[1].expr, 'smile');
  assert.equal(res.beats[1].text, 'Welcome aboard!');
  assert.equal(res.beats[2].speaker, '十香');
  assert.equal(res.beats[2].knownSpeaker, true);
  assert.equal(res.beats[2].expr, 'normal');
  assert.equal(res.beats[2].rawExpr, '胡亂寫的表情');
});

test('parseBeatScript parses Chinese zero day numbers and avoids prose-verb colon false speakers', () => {
  const hdr = parseSceneHeader('【第一百零三天・星港・清晨】');
  assert.equal(hdr?.day, 103);
  assert.equal(hdr?.place, '星港');

  const res = parseBeatScript('她低聲說：「小心後面。」\n路人甲：「快跑！」', {
    complete: true,
    speakers: ['琴里'],
  });
  assert.equal(res.beats.length, 2);
  assert.equal(res.beats[0].kind, 'narr');
  assert.equal(res.beats[0].text, '她低聲說：「小心後面。」');
  assert.equal(res.beats[1].kind, 'say');
  assert.equal(res.beats[1].speaker, '路人甲');
  assert.equal(res.beats[1].knownSpeaker, false);
  assert.equal(res.beats[1].text, '快跑！');
});

test('long English and Korean narration breaks at full stops', () => {
  for (const sentences of [
    [
      'The last train left the station just before the rain began.',
      'Only a small group of passengers stayed behind to wait for the morning bus.',
    ],
    [
      '마지막 기차가 역을 떠나고 나서야 조용하던 승강장 위로 조금씩 빗방울이 떨어지기 시작했다.',
      '기차를 놓친 사람들은 비를 피해 대합실 안으로 들어가 첫 버스가 올 때까지 함께 기다리기로 했다.',
      '창밖으로 동이 트고 멀리에서 버스 한 대가 천천히 역을 향해 다가왔다.',
    ],
  ]) {
    const text = sentences.join(' ');
    assert.deepEqual(parseBeatScript(text).beats.map(b => b.text), sentences);
    assert.deepEqual(parseBeatScript(text + '\nunfinished', { complete: false }).beats.map(b => b.text), sentences);
  }
});

test('a period inside a name, abbreviation, number, URL, quote or ellipsis is not a page break', () => {
  const next = 'The next message arrived just as the lights went out.';
  for (const phrase of [
    'Mr. Smith and Dr. J. Lee',
    'Prof. Kim at the U.S. embassy',
    'some examples, e.g. a book or a pen',
    'a distance of 3.5 miles',
    'https://docs.example.org/v1.2/index.html?q=3.5',
    '(https://docs.example.org/v1.2/index.html?q=3.5)',
    'example.org/help?topic=3.5',
    'the words “Stop. Stay here.” on the wall',
    'a pause... then silence',
  ]) {
    const line = 'The first entry in the notebook mentioned ' + phrase + ' before the storm.';
    assert.deepEqual(splitLongProse(line + ' ' + next), [line, next], phrase);
  }
});

test('a short tail keeps its separator and CJK sentence boundaries stay intact', () => {
  const line = 'The first day of the expedition passed without incident.';
  const tail = 'All clear.';
  assert.deepEqual(splitLongProse(line + ' ' + tail, 50), [line + ' ' + tail]);
  assert.deepEqual(splitLongProse('A quiet morning. A chilly night.'), ['A quiet morning. A chilly night.']);
  for (const sentence of ['大雨停了之後，車站門口終於出現了一輛公車。', '雨が止んだ頃、ようやく駅前にバスが到着した。']) {
    assert.deepEqual(splitLongProse(sentence.repeat(2), 32), [sentence, sentence]);
    assert.deepEqual(splitLongProse(sentence + ' 嗯。', 18), [sentence + '嗯。']);
  }
});

test('a contraction ends a sentence, but a date, spaced ellipsis and link stay together', () => {
  const next = 'The train was late.';
  for (const line of [
    'I knew that he couldn’t.',
    "The inspector had already said no.",
    "We took the train from platform No. 12 at dawn.",
    "I knew that he couldn't.",
    'We will meet on Jan. 12 at the station.',
    'I thought he was . . . still at the station.',
    'Look at the map [here](https://e.org/map?q=1) before you go.',
  ]) {
    assert.deepEqual(splitLongProse(line + ' ' + next, 32), [line, next], line);
  }
});
