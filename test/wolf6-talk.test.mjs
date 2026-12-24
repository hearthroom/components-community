// What the page reads out of a speech: sentences, seat numbers, role words, a claim, a quote.
// A claim shown by mistake is worse than one missed, so every kind of near miss is listed here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sentencesOf, paragraphsOf, seatRefs, mentions, roleWords, claimIn, quotesIn } from '../cards/wolf6/talk.mjs';
import { PERSONAS } from '../cards/wolf6/rules.mjs';
import { LOOKS, words as textIn } from '../cards/wolf6/model.mjs';

test('sentences keep every character, so a highlighted sentence stays the same one after a reload', () => {
  for (const text of ['先聽3號。他說「我是好人。」我不信！\n再來呢？', 'I trust Seat 3. He said 1.5 votes count! Right?', '…沒有句號', '。。。', ' ', '一句\n\n兩句']) {
    assert.equal(sentencesOf(text).join(''), text);
    assert.ok(text.trim() === '' || sentencesOf(text).every((s) => s.trim()), text);
  }
  assert.deepEqual(sentencesOf('他說「我是好人。」我不信！'), ['他說「我是好人。」', '我不信！']);
  assert.deepEqual(sentencesOf('It is 1.5 votes. Fine.'), ['It is 1.5 votes. ', 'Fine.']);
  assert.deepEqual(sentencesOf(''), []);
  const parts = paragraphsOf('甲'.repeat(70) + '。' + '乙'.repeat(10) + '。\n丙。');
  assert.deepEqual(parts.map((p) => p.map((x) => x.i)), [[0], [1], [2]]);
});

test('seat numbers are found in five languages and only for seats at the table', () => {
  const nums = (x, n = 12) => seatRefs(x, n).map((r) => r.n);
  assert.deepEqual(nums('3號和12号、十一號'), [3, 12, 11]);
  assert.deepEqual(nums('Seat 4 and seats 5'), [4, 5]);
  assert.deepEqual(nums('7番と 8번'), [7, 8]);
  assert.deepEqual(nums('9號', 6), []);
  assert.deepEqual(nums('第3輪，1.5 票，13號，0號'), []);
  const [r] = seatRefs('我投3號。', 12);
  assert.equal('我投3號。'.slice(r.at, r.at + r.text.length), '3號');
  assert.deepEqual(mentions('我投3號。13號呢？4號可以。', 3, 12), ['我投3號。']);
});

test('role words are matched whole, longest first, and never as part of a side or the game name', () => {
  const words = (x, lang) => roleWords(x, lang).map((w) => w.role);
  assert.deepEqual(words('白狼王和狼王和狼人', 'zh-Hant'), ['whitewolf', 'wolfking', 'wolf']);
  assert.deepEqual(words('狼人殺、狼人陣營、他是狼、好人、神職', 'zh-Hant'), []);
  assert.deepEqual(words('预言家、猎人、守卫、村民', 'zh-Hans'), ['seer', 'hunter', 'guard', 'villager']);
  assert.deepEqual(words('The Seer and two werewolves; a white wolf king. Overseer.', 'en'), ['seer', 'wolf', 'whitewolf']);
  assert.deepEqual(words('占い師と村人、人狼。村人側は', 'ja'), ['seer', 'villager', 'wolf']);
  assert.deepEqual(words('예언자와 시민, 시민 진영', 'ko'), ['seer', 'villager']);
});

test('a plain claim is found, with the words that made it', () => {
  const yes = {
    'zh-Hant': [['我是預言家，昨晚驗了3號。', 'seer'], ['大家好，我是女巫。', 'witch'], ['我這張平民牌，沒什麼好藏。', 'villager'], ['我4號就是普通村民。', 'villager'],
      ['我才是真預言家。', 'seer'], ['5號不是預言家，我是預言家。', 'seer'], ['我是獵人！', 'hunter'], ['我是守衛，昨晚守了9號。', 'guard'], ['我就是個平民，別盯我。', 'villager'],
      ['我6號，平民一個，沒神職。', 'villager'], ['我是9號，真預言家，遺言聽好。', 'seer'], ['我自己平民一個，票放8號。', 'villager'], ['預言家是我，4號那張是假的。', 'seer']],
    'zh-Hans': [['我是预言家，验了3号。', 'seer'], ['我是普通村民。', 'villager']],
    en: [['I am the Seer. Seat 3 is good.', 'seer'], ["Listen, I'm just a villager.", 'villager'], ['As the witch, I saved Seat 2.', 'witch']],
    ja: [['私は占い師です。3番は白でした。', 'seer'], ['俺はただの村人だ。', 'villager'], ['私は占い師COします。', 'seer']],
    ko: [['저는 예언자입니다.', 'seer'], ['나는 그냥 시민이야.', 'villager']],
  };
  for (const [lang, list] of Object.entries(yes)) for (const [text, role] of list) {
    const c = claimIn(text, lang);
    assert.equal(c?.role, role, text);
    assert.ok(text.includes(c.quote), text);
  }
});

test('a denial, a hearsay, a supposition, a question, a quote or someone else\'s role is no claim', () => {
  const no = {
    'zh-Hant': [
      '我不是預言家。', '我又不是女巫。', '我沒說我是預言家。', '我從來沒有自稱預言家。',                      // denial
      '3號說我是狼人。', '他一直講我是女巫。', '大家都以為我是獵人。', '9號「我是預言家」這句太快了。', '他說「我是女巫。」我不信。', // hearsay, quote
      '如果我是預言家，我會先報驗人。', '若他們是三個村民，那最後一個村民就是我。', '假設我是女巫，昨晚就救了。', '我是預言家的話早就說了。', '就算我是狼人也不會這樣打。', '要是昨晚被刀的是你，我是女巫也會救。', // supposition
      '我是預言家嗎？', '你們真的覺得我是狼人？', '難道我是狼人！',                                      // question
      '我猜他是女巫。', '我不信5號是預言家。', '我們的守衛昨晚守了誰。', '我票壓8號狼王。', '我和女巫都看得到。', '我覺得預言家是真的。', // someone else
      '我聽起來像村民。', '我是狼人，那我幹嘛救你。', '我是預言家這邊的。', '我是預言家隊伍的一員。',
      '我6號，預言家說的我信。', '他說預言家是我。', '我6號，不是平民。', '誰說預言家是我？', '你怎麼知道女巫是我朋友。',
      '我6號，預言家昨晚驗了我。', '我4號，女巫今天還沒跳。', '我3號，獵人手上有槍。', '預言家是我今天要保的人。', '我是9號，預言家沒驗過我。', '我是預言家昨晚驗過的好人。', '我是女巫手上的銀水。', '我是守衛昨晚守的人。',
    ],
    'zh-Hans': ['如果我是预言家。', '3号说我是狼人。'],
    en: ["I'm not the seer.", 'If I am the witch, I would say so.', 'Seat 3 says I am the seer.', 'You think I am the hunter?', '"I am the seer" was too quick.', 'I trust the seer.', 'I am the seer\'s first check.'],
    ja: ['私は占い師ではありません。', '私が占い師なら言います。', '3番は私が占い師だと言いました。', '私は占い師ですか？', '私は占い師を信じます。', '占い師COした3番を信じる。', '占い師COは3番だけ。'],
    ko: ['저는 예언자가 아닙니다.', '내가 예언자라면 말했겠죠.', '3번은 제가 마녀라고 했어요.', '제가 예언자입니까?'],
  };
  for (const [lang, list] of Object.entries(no)) for (const text of list) assert.equal(claimIn(text, lang), null, text);
});

test('saying one is a wolf counts only together with an explosion', () => {
  assert.equal(claimIn('我是白狼王，帶走9號。', 'zh-Hant'), null);
  assert.equal(claimIn('我是白狼王，帶走9號。', 'zh-Hant', { exploded: true }).role, 'whitewolf');
});

test('the last claim of a speech wins, and two different ones cancel out', () => {
  assert.equal(claimIn('我是女巫。我是女巫，昨晚救了3號。', 'zh-Hant').role, 'witch');
  assert.equal(claimIn('我是女巫。不對，我是獵人。', 'zh-Hant'), null);
});

test('only quoted words of some length are looked up', () => {
  assert.deepEqual(quotesIn('你說「我先聽完再說」，還有“對”和「好」。').map((q) => q.text), ['我先聽完再說']);
});

test('no nickname is a role word, so a seat that says its own name claims nothing', () => {
  const SAY = { 'zh-Hant': (n) => `我是${n}。`, 'zh-Hans': (n) => `我是${n}。`, en: (n) => `I am the ${n}.`, ja: (n) => `私は${n}です。`, ko: (n) => `저는 ${n}입니다.` };
  // The sentence does carry a claim when the word is a role.
  for (const [lang, role] of [['zh-Hant', '預言家'], ['zh-Hans', '预言家'], ['en', 'fortune teller'], ['ja', '占い師'], ['ko', '예언자']]) assert.equal(claimIn(SAY[lang](role), lang)?.role, 'seer', lang);
  for (const [key, p] of Object.entries(PERSONAS)) {
    for (const lang of Object.keys(SAY)) {
      const shown = textIn(lang)(`cast.name.${LOOKS[key][0]}`);
      // The seats read the English nickname whatever language they speak.
      for (const name of [shown, p.label]) {
        assert.deepEqual(roleWords(name, lang), [], `${key} ${lang} ${name}`);
        assert.equal(claimIn(SAY[lang](name), lang), null, `${key} ${lang} ${name}`);
      }
    }
    assert.deepEqual(roleWords(p.play, 'en'), [], `${key}: ${p.play}`);
  }
});
