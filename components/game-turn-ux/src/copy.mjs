// Status-line wording per locale. Placeholders from the UI spec (ui.md §5.2), pending
// the copywriter's signed five-language version. {actor} and {n} are data.
// No amounts, limits or "free" anywhere: the host record is the only place for money.

export const TURN_TEXT = Object.freeze({
  'zh-Hant': Object.freeze({
    invalid_input: '內容還不完整',
    running: '{actor} 思考中…',
    runningPlain: 'AI 思考中…',
    retrying: '{actor} 第 {n} 次重試中…',
    retryingPlain: '第 {n} 次重試中…',
    insufficient: '積分不足，這一步沒有開始',
    insufficient_charged: '積分不足，沒辦法再試。先前的嘗試可在上方「紀錄」查看。',
    tool_unsupported: '這一步需要支援工具的模型，請從上方的模型鍵換模型',
    rate_limited: '請稍後再試',
    rate_limited_n: '{n} 秒後可再試',
    needs_reconcile: '上一步還沒確認結果',
    reconcile: '核對進度',
    newer_progress: '已有較新的遊戲進度，請重新整理網頁，或離開後再進入這張卡片。',
    progress_unverified: '暫時無法確認遊戲進度，請重新整理網頁，或回到對話後再進入這張卡片。',
    failed_uncharged: '這一步沒有完成，沒有扣積分。',
    not_sent: '這一步沒有送出，沒有扣積分。可以重試；一直不行請重新整理頁面。',
    failed_charged: '這一步沒有完成，可在上方「紀錄」查看。',
    failed_unknown: '這一步沒有完成，結果可在上方「紀錄」確認。',
    retry: '重試',
    switchModel: '換模型',
    skip: '跳過',
    close: '關閉',
  }),
  'zh-Hans': Object.freeze({
    invalid_input: '内容还不完整',
    running: '{actor} 思考中…',
    runningPlain: 'AI 思考中…',
    retrying: '{actor} 第 {n} 次重试中…',
    retryingPlain: '第 {n} 次重试中…',
    insufficient: '积分不足，这一步没有开始',
    insufficient_charged: '积分不足，没办法再试。之前的尝试可在上方“记录”查看。',
    tool_unsupported: '这一步需要支持工具的模型，请从上方的模型按钮换模型',
    rate_limited: '请稍后再试',
    rate_limited_n: '{n} 秒后可再试',
    needs_reconcile: '上一步还没确认结果',
    reconcile: '核对进度',
    newer_progress: '已有较新的游戏进度，请刷新网页，或离开后再进入这张卡片。',
    progress_unverified: '暂时无法确认游戏进度，请刷新网页，或回到对话后再进入这张卡片。',
    failed_uncharged: '这一步没有完成，没有扣积分。',
    not_sent: '这一步没有送出，没有扣积分。可以重试；一直不行请刷新页面。',
    failed_charged: '这一步没有完成，可在上方“记录”查看。',
    failed_unknown: '这一步没有完成，结果可在上方“记录”确认。',
    retry: '重试',
    switchModel: '换模型',
    skip: '跳过',
    close: '关闭',
  }),
  en: Object.freeze({
    invalid_input: 'Something is still missing',
    running: '{actor} is thinking…',
    runningPlain: 'AI is thinking…',
    retrying: 'Retrying {actor} (attempt {n})…',
    retryingPlain: 'Retrying (attempt {n})…',
    insufficient: "Not enough credits. This step didn't start.",
    insufficient_charged: 'Not enough credits to try again. See Records above for the earlier attempts.',
    tool_unsupported: 'This step needs a model that can use tools. Switch models with the model button above.',
    rate_limited: 'Try again in a moment',
    rate_limited_n: 'Try again in {n} s',
    needs_reconcile: "The last step hasn't been confirmed yet",
    reconcile: 'Check progress',
    newer_progress: "There's newer game progress. Reload the page, or leave and reopen this card.",
    progress_unverified: "Can't confirm the game progress right now. Reload the page, or go back to the chat and reopen this card.",
    failed_uncharged: "This step didn't finish. Nothing was charged.",
    not_sent: "This step wasn't sent. Nothing was charged. Try again, or reload the page if it keeps happening.",
    failed_charged: "This step didn't finish. See Records above.",
    failed_unknown: "This step didn't finish. Check Records above for the outcome.",
    retry: 'Retry',
    switchModel: 'Switch model',
    skip: 'Skip',
    close: 'Close',
  }),
  ja: Object.freeze({
    invalid_input: 'まだ入力が足りません',
    running: '{actor} が考え中…',
    runningPlain: 'AI が考え中…',
    retrying: '{actor} を再試行中（{n} 回目）…',
    retryingPlain: '再試行中（{n} 回目）…',
    insufficient: 'ポイントが足りないため、このステップは始まっていません',
    insufficient_charged: 'ポイントが足りないため、再試行できません。それまでの試行は上の「履歴」で確認できます。',
    tool_unsupported: 'このステップにはツール対応のモデルが必要です。上のモデルボタンから切り替えてください',
    rate_limited: 'しばらくしてからもう一度お試しください',
    rate_limited_n: '{n} 秒後にもう一度お試しください',
    needs_reconcile: '前のステップの結果がまだ確認できていません',
    reconcile: '進行を確認',
    newer_progress: 'より新しいゲームの進行があります。ページを再読み込みするか、いったん離れてからこのカードを開き直してください。',
    progress_unverified: '現在、ゲームの進行状況を確認できません。ページを再読み込みするか、会話に戻ってからこのカードを開き直してください。',
    failed_uncharged: 'このステップは完了しませんでした。ポイントは減っていません。',
    not_sent: 'このステップは送信されませんでした。ポイントは減っていません。再試行し、続く場合はページを再読み込みしてください。',
    failed_charged: 'このステップは完了しませんでした。上の「履歴」で確認できます。',
    failed_unknown: 'このステップは完了しませんでした。結果は上の「履歴」で確認できます。',
    retry: '再試行',
    switchModel: 'モデルを変更',
    skip: 'スキップ',
    close: '閉じる',
  }),
  ko: Object.freeze({
    invalid_input: '아직 입력이 부족해요',
    running: '{actor} 생각 중…',
    runningPlain: 'AI 생각 중…',
    retrying: '{actor} 다시 시도 중({n}번째)…',
    retryingPlain: '다시 시도 중({n}번째)…',
    insufficient: '포인트가 부족해서 이 단계를 시작하지 않았어요',
    insufficient_charged: '포인트가 부족해서 다시 시도할 수 없어요. 앞선 시도는 위의 ‘기록’에서 확인하세요.',
    tool_unsupported: '이 단계는 도구를 쓸 수 있는 모델이 필요해요. 위의 모델 버튼에서 바꿔 주세요',
    rate_limited: '잠시 후 다시 시도해 주세요',
    rate_limited_n: '{n}초 후 다시 시도할 수 있어요',
    needs_reconcile: '이전 단계의 결과를 아직 확인하지 못했어요',
    reconcile: '진행 확인',
    newer_progress: '더 새로운 게임 진행이 있어요. 페이지를 새로고침하거나 나갔다가 이 카드를 다시 여세요.',
    progress_unverified: '지금은 게임 진행 상황을 확인할 수 없어요. 페이지를 새로고침하거나 대화로 돌아간 뒤 이 카드를 다시 여세요.',
    failed_uncharged: '이 단계를 끝내지 못했어요. 포인트는 차감되지 않았어요.',
    not_sent: '이 단계는 보내지 않았어요. 포인트는 차감되지 않았어요. 다시 시도하고, 계속되면 페이지를 새로고침하세요.',
    failed_charged: '이 단계를 끝내지 못했어요. 위의 ‘기록’에서 확인하세요.',
    failed_unknown: '이 단계를 끝내지 못했어요. 결과는 위의 ‘기록’에서 확인하세요.',
    retry: '다시 시도',
    switchModel: '모델 변경',
    skip: '건너뛰기',
    close: '닫기',
  }),
});

/** Words that must never reach the player in this component (estimate, limit, max charge, free, no charge). */
export const FORBIDDEN = Object.freeze(['預估', '上限', '最多扣', '免費', '不扣積分', '预估', '最多扣', '免费', '不扣积分',
  'estimate', 'free', 'max charge', 'maximum', 'limit', 'cap ', '見積', '無料', '最大', '예상', '상한', '무료', '최대']);

export function turnLocale(locale) {
  const key = String(locale || '');
  if (TURN_TEXT[key]) return key;
  const base = key.split(/[-_]/)[0].toLowerCase();
  if (base === 'zh') return /hans|cn|sg/i.test(key) ? 'zh-Hans' : 'zh-Hant';
  return TURN_TEXT[base] ? base : 'en';
}

/** The one sentence for a state, with data filled in. */
export function sentence(state, text) {
  const s = state?.status;
  if (s === 'running' && state.retryAttempt > 0) {
    const n = String(state.retryAttempt);
    return state.actorLabel ? text.retrying.replace('{actor}', state.actorLabel).replace('{n}', n) : text.retryingPlain.replace('{n}', n);
  }
  if (s === 'running') return state.actorLabel ? text.running.replace('{actor}', state.actorLabel) : text.runningPlain;
  if (s === 'invalid_input') return state.message || text.invalid_input;
  if (s === 'rate_limited') return state.retryAfterSec > 0 ? text.rate_limited_n.replace('{n}', String(state.retryAfterSec)) : text.rate_limited;
  if (s === 'locked') return state.code === 'progress_unverified' ? text.progress_unverified : text.newer_progress;
  if (s === 'failed_uncharged' && state.code === 'not_sent') return text.not_sent;
  if (s === 'failed_charged' && state.charge === 'unknown') return text.failed_unknown;
  if (s === 'insufficient' && state.charge && state.charge !== 'none') return text.insufficient_charged;
  if (s === 'ready') return '';
  return text[s] || '';
}
