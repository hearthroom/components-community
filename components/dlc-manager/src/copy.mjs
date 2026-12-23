// Wording of the DLC list per locale. {name} is the DLC's own name.
// `failed` has one sentence for each key of failureKey(), plus `unchanged`.

export const DLC_TEXT = Object.freeze({
  'zh-Hant': Object.freeze({
    title: '這張卡的 DLC',
    scopeChat: '開關只影響目前這段對話。',
    scopeNew: '開關會用在之後的新對話。',
    reloads: '切換後，頁面可能會重新載入。',
    readOnly: '登入後才能開關 DLC。',
    on: '已啟用',
    off: '未啟用',
    atStart: '開始對話後生效',
    needsReload: '重新載入後生效',
    reload: '重新載入',
    costs: '每句花費可能增加',
    byDefault: '作者預設，開始對話後可停用',
    confirmName: '限 18 歲以上的 DLC',
    confirmBody: '年齡確認後顯示名稱與介紹。',
    toggle: '啟用「{name}」',
    saving: '正在切換…',
    reloading: '正在重新載入頁面…',
    loading: '正在載入 DLC…',
    empty: '這張卡還沒有 DLC。',
    error: 'DLC 清單無法載入',
    retry: '再試一次',
    unsupportedTitle: '從擴充視窗開啟 DLC',
    unsupported: '點對話頁選單裡的「擴充」，就能啟用這張卡的 DLC。',
    dismiss: '關閉提示',
    changedOn: '已啟用「{name}」',
    changedOff: '已停用「{name}」',
    chat: '只套用在這段對話。',
    newOn: '之後的新對話都會帶上。',
    newOff: '之後的新對話不會帶上。',
    loreOn: '故事內容從下一句開始生效。',
    loreOff: '從下一句開始不再帶入它的故事內容。',
    opening: '開場只用在新對話，這段對話不受影響。',
    costsNow: '每句花費可能增加。',
    failed: Object.freeze({
      gesture: '這次沒有切換，請再按一次。',
      login: '登入後才能開關 DLC。',
      adult: '年齡確認還沒完成，DLC 維持原樣。',
      save: '遊戲進度沒有存成，DLC 維持原樣。請再試一次。',
      default: '這個 DLC 由作者預設，開始對話後可停用。',
      unavailable: '這個 DLC 目前無法使用。',
      busy_set: '上一次切換還沒完成，請稍後再試。',
      busy_reply: 'AI 正在回覆，等回覆結束後再切換。',
      busy_calls: '還有 AI 角色正在回應，等回應結束後再切換。',
      network: '連線中斷，還無法確認有沒有切換。',
      unchanged: '頁面已重新載入，但「{name}」沒有切換成功。請再試一次。',
      other: '這次沒有切換成功，請再試一次。',
    }),
  }),
});

export function dlcLocale(locale) {
  const s = String(locale || '').trim().toLowerCase();
  if (s.startsWith('zh')) return /hans|cn|sg/.test(s) ? 'zh-Hans' : 'zh-Hant';
  return ['ja', 'ko'].find((l) => s.startsWith(l)) ?? (s ? 'en' : 'zh-Hant');
}
