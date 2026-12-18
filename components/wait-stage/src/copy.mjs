// Five-language UI copy for official/wait-stage. Product voice only: clear status,
// honest wait expectation (especially summarizing), zero pricing/estimate/"free" wording.

export const FORBIDDEN_COPY =
  /預估\s*\{?n|预估\s*\{?n|最多\s*\{?(?:n|max)|上限\s*\{?(?:n|max)|實扣\s*\{?n|实扣\s*\{?n|扣了\s*\{?n|約\s*\{?n|约\s*\{?n|查看預估|查看预估|重新估算|重新估價|重新估价|·\s*(?:免費|免费|不扣積分|不扣积分|free|無料|무료)|（免費）|（免费）|\(free\)/i;

export const WAIT_TEXT = Object.freeze({
  'zh-Hant': Object.freeze({
    preparingTitle: '正在準備這一輪',
    preparingSub: '正在整理開場與狀態，請稍候。',
    summarizingTitle: '正在整理前面的紀錄',
    summarizingSub: '伺服器正在壓縮至今的劇情，故事越長需要越久。',
    thinkingTitle: 'AI 正在思考',
    thinkingSub: '模型正在構思接下來的劇情與回應。',
    writingTitle: '正在寫出回應',
    writingSub: '內容正在抵達，馬上開始。',
    unconfirmedSub: '上一輪狀態尚未確認，系統會自動更新，請稍候。',
    nextBanter: '換一句',
    dismiss: '收起',
    acting: '處理中…',
    errBusy: '目前正在生成中，請等這一輪結束後再試。',
    errUnauthorized: '請直接點擊按鈕來執行這個動作。',
    errInvalidArgs: '這個選項目前已無法使用，請換別的方式。',
    errNotSupported: '這個頁面版本暫時無法執行此恢復操作。',
    errRateLimited: '操作太頻繁，請稍候一下再試。',
    errGeneric: '這次沒有完成，請稍後再試一次。',
  }),
  'zh-Hans': Object.freeze({
    preparingTitle: '正在准备这一轮',
    preparingSub: '正在整理开场与状态，请稍候。',
    summarizingTitle: '正在整理前面的记录',
    summarizingSub: '服务器正在压缩至今的剧情，故事越长需要越久。',
    thinkingTitle: 'AI 正在思考',
    thinkingSub: '模型正在构思接下来的剧情与回应。',
    writingTitle: '正在写出回应',
    writingSub: '内容正在抵达，马上开始。',
    unconfirmedSub: '上一轮状态尚未确认，系统会自动更新，请稍候。',
    nextBanter: '换一句',
    dismiss: '收起',
    acting: '处理中…',
    errBusy: '目前正在生成中，请等这一轮结束后再试。',
    errUnauthorized: '请直接点击按钮来执行这个动作。',
    errInvalidArgs: '这个选项目前已无法使用，请换别的方式。',
    errNotSupported: '这个页面版本暂时无法执行此恢复操作。',
    errRateLimited: '操作太频繁，请稍候一下再试。',
    errGeneric: '这次没有完成，请稍后再试一次。',
  }),
  en: Object.freeze({
    preparingTitle: 'Preparing turn',
    preparingSub: 'Setting up the next reply, just a moment.',
    summarizingTitle: 'Organizing earlier story',
    summarizingSub: 'The server is summarizing the story so far; longer stories take longer.',
    thinkingTitle: 'AI is thinking',
    thinkingSub: 'The model is working out what happens next.',
    writingTitle: 'Writing reply',
    writingSub: 'The reply is arriving now.',
    unconfirmedSub: 'The previous turn is still being checked and will update on its own.',
    nextBanter: 'Next line',
    dismiss: 'Hide',
    acting: 'Working…',
    errBusy: 'A reply is already running. Wait until it finishes before trying again.',
    errUnauthorized: 'Tap the button directly to run this action.',
    errInvalidArgs: 'This action is no longer available. Choose another option.',
    errNotSupported: 'This recovery action is not supported on this page version.',
    errRateLimited: 'Too many attempts in a short time. Please wait a moment.',
    errGeneric: 'That action did not finish. Please try again.',
  }),
  ja: Object.freeze({
    preparingTitle: 'ターンを準備中',
    preparingSub: '次の返信を準備しています。しばらくお待ちください。',
    summarizingTitle: 'これまでの記録を整理中',
    summarizingSub: 'サーバーがここまでの物語を要約しています。長い話ほど時間がかかります。',
    thinkingTitle: 'AI が思考中',
    thinkingSub: 'モデルが次の展開を考えています。',
    writingTitle: '返信を作成中',
    writingSub: 'まもなく本文が届きます。',
    unconfirmedSub: '前のターンの結果を確認しています。自動で更新されます。',
    nextBanter: '次の一言',
    dismiss: '閉じる',
    acting: '処理中…',
    errBusy: '現在生成中です。終わってからもう一度お試しください。',
    errUnauthorized: 'ボタンを直接タップして実行してください。',
    errInvalidArgs: 'この操作は現在利用できません。別の方法を選んでください。',
    errNotSupported: 'このページではこの復旧操作を利用できません。',
    errRateLimited: '短時間に操作が集中しています。少し待ってからお試しください。',
    errGeneric: '完了できませんでした。もう一度お試しください。',
  }),
  ko: Object.freeze({
    preparingTitle: '차례를 준비하는 중',
    preparingSub: '다음 답변을 준비하고 있어요. 잠시만 기다려 주세요.',
    summarizingTitle: '이전 이야기를 정리하는 중',
    summarizingSub: '서버가 지금까지의 줄거리를 요약하고 있어요. 이야기가 길수록 시간이 더 걸려요.',
    thinkingTitle: 'AI가 생각하는 중',
    thinkingSub: '모델이 다음 전개를 구상하고 있어요.',
    writingTitle: '답변을 쓰는 중',
    writingSub: '내용이 곧 도착해요.',
    unconfirmedSub: '이전 차례의 결과를 확인하고 있어요. 잠시 후 자동으로 갱신돼요.',
    nextBanter: '다른 한마디',
    dismiss: '닫기',
    acting: '처리 중…',
    errBusy: '지금 답변을 생성하는 중이에요. 끝난 뒤에 다시 시도해 주세요.',
    errUnauthorized: '버튼을 직접 눌러 실행해 주세요.',
    errInvalidArgs: '이 동작은 지금 사용할 수 없어요. 다른 선택지를 이용해 주세요.',
    errNotSupported: '이 페이지 버전에서는 해당 복구 동작을 지원하지 않아요.',
    errRateLimited: '잠시 동안 요청이 많았어요. 조금 뒤에 다시 시도해 주세요.',
    errGeneric: '이번 동작을 완료하지 못했어요. 다시 시도해 주세요.',
  }),
});

/** Normalizes any BCP-47 locale tag to one of the five supported keys. */
export function waitLocale(locale) {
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

export function phaseCopy(phase, text) {
  switch (phase) {
    case 'preparing': return { title: text.preparingTitle, sub: text.preparingSub };
    case 'summarizing': return { title: text.summarizingTitle, sub: text.summarizingSub };
    case 'thinking': return { title: text.thinkingTitle, sub: text.thinkingSub };
    case 'writing': return { title: text.writingTitle, sub: text.writingSub };
    default: return { title: '', sub: '' };
  }
}

export function mapActionError(code, text) {
  switch (String(code || '').toUpperCase()) {
    case 'BUSY': return text.errBusy;
    case 'UNAUTHORIZED': return text.errUnauthorized;
    case 'INVALID_ARGS': return text.errInvalidArgs;
    case 'NOT_SUPPORTED': return text.errNotSupported;
    case 'RATE_LIMITED': return text.errRateLimited;
    default: return text.errGeneric;
  }
}
