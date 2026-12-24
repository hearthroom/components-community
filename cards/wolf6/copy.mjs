// The language the page speaks, and the few sentences it needs before the page itself is up. Every
// other sentence is in text.mjs. In order: loading, not loaded, what that means, try again, back
// to the chat, and a start that failed for good.
export const BOOT = {
  'zh-Hant': ['遊戲載入中', '遊戲沒有載入完成', '存檔不受影響，這次載入不扣積分。', '重試', '回聊天室', '遊戲無法開始，請重新整理頁面。'],
  'zh-Hans': ['游戏加载中', '游戏没有加载完成', '存档不受影响，这次加载不扣积分。', '重试', '回聊天室', '游戏无法开始，请刷新页面。'],
  en: ['Loading the game', "The game didn't finish loading", 'Your saves are safe, and loading costs no credits.', 'Try again', 'Back to chat', "The game couldn't start. Refresh the page."],
  ja: ['ゲームを読み込んでいます', 'ゲームの読み込みが完了しませんでした', 'セーブに影響はなく、読み込みでポイントは消費しません。', '再試行', 'チャットに戻る', 'ゲームを開始できませんでした。ページを再読み込みしてください。'],
  ko: ['게임을 불러오는 중이에요', '게임을 다 불러오지 못했어요', '저장은 그대로 있고, 불러오기에는 포인트가 들지 않아요.', '다시 시도', '채팅으로 돌아가기', '게임을 시작하지 못했어요. 페이지를 새로고침해 주세요.'],
};

export function wolfLocale(raw) {
  const v = String(raw || '').toLowerCase();
  if (v.startsWith('zh')) return /hans|cn|sg/.test(v) ? 'zh-Hans' : 'zh-Hant';
  if (v.startsWith('ja')) return 'ja';
  if (v.startsWith('ko')) return 'ko';
  return 'en';
}
