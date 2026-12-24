// Five-language UI copy for official/beat-pager. Product voice only: concise,
// action-oriented, zero pricing/estimate/"free" wording.

export const FORBIDDEN_COPY =
  /預估\s*\{?n|预估\s*\{?n|最多\s*\{?(?:n|max)|上限\s*\{?(?:n|max)|實扣\s*\{?n|实扣\s*\{?n|扣了\s*\{?n|約\s*\{?n|约\s*\{?n|查看預估|查看预估|重新估算|重新估價|重新估价|·\s*(?:免費|免费|不扣積分|不扣积分|free|無料|무료)|（免費）|（免费）|\(free\)/i;

export const BEAT_TEXT = Object.freeze({
  'zh-Hant': Object.freeze({
    prev: '上一句',
    next: '下一句',
    finish: '顯示全文',
    autoOn: '自動閱讀中',
    autoOff: '自動閱讀',
    waiting: '等待後續內容…',
    done: '本段結束',
    empty: '等待劇情開始',
    systemLabel: '系統',
    oocLabel: '註記',
    tapHint: '點擊繼續',
    historyTag: '回顧',
  }),
  'zh-Hans': Object.freeze({
    prev: '上一句',
    next: '下一句',
    finish: '显示全文',
    autoOn: '自动阅读中',
    autoOff: '自动阅读',
    waiting: '等待后续内容…',
    done: '本段结束',
    empty: '等待剧情开始',
    systemLabel: '系统',
    oocLabel: '注记',
    tapHint: '点击继续',
    historyTag: '回顾',
  }),
  en: Object.freeze({
    prev: 'Previous',
    next: 'Next',
    finish: 'Show full line',
    autoOn: 'Auto-read on',
    autoOff: 'Auto-read',
    waiting: 'Waiting for the next line…',
    done: 'End of reply',
    empty: 'Waiting for the story to start',
    systemLabel: 'System',
    oocLabel: 'Note',
    tapHint: 'Tap to continue',
    historyTag: 'History',
  }),
  ja: Object.freeze({
    prev: '前へ',
    next: '次へ',
    finish: '全文を表示',
    autoOn: 'オート再生中',
    autoOff: 'オート再生',
    waiting: '続きを受信中…',
    done: 'ここまで',
    empty: '物語の開始を待っています',
    systemLabel: 'システム',
    oocLabel: 'メモ',
    tapHint: 'タップして次へ',
    historyTag: '履歴',
  }),
  ko: Object.freeze({
    prev: '이전 컷',
    next: '다음 컷',
    finish: '전체 보기',
    autoOn: '자동 넘김 중',
    autoOff: '자동 넘김',
    waiting: '다음 내용을 기다리는 중…',
    done: '이번 답변 끝',
    empty: '이야기 시작을 기다리는 중',
    systemLabel: '시스템',
    oocLabel: '메모',
    tapHint: '탭해서 계속',
    historyTag: '기록',
  }),
});

/** Normalizes any BCP-47 locale tag to one of the five supported keys. */
export function beatLocale(locale) {
  const s = String(locale || '').trim().toLowerCase();
  if (s.startsWith('zh')) {
    if (s.includes('hans') || s.includes('cn') || s.includes('sg')) return 'zh-Hans';
    return 'zh-Hant';
  }
  if (s.startsWith('ja')) return 'ja';
  if (s.startsWith('ko')) return 'ko';
  if (s.startsWith('en')) return 'en';
  return s ? 'en' : 'zh-Hant';
}
