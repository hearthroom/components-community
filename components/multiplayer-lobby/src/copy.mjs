// Five-language words for the room screens. Whole sentences with named values, never joined pieces.
export const ROOM_TEXT = Object.freeze({
  'zh-Hant': Object.freeze({
    playTogether: '和朋友玩', playAlone: '自己玩', entering: '正在進入房間',
    lobby: '等待室', leave: '離開', membersAria: '房間成員，{n} 人', host: '房主', you: '你', ai: '代打', offline: '離線', emptySeat: '空位',
    lobbyAlone: '朋友打開你傳的連結就能加入。', lobbyFill: '{n} 人到了，{left} 個空位由系統補上', lobbyNeed: '還差 {left} 人', lobbyOpen: '{n} 人到了，開始後也能加入', lobbyFull: '人已到齊',
    watching: '{names}旁觀中', listJoin: '、',
    settings: '設定', settingsTitle: '開局設定', players: '人數', playersN: '{n} 人', emptySeats: '空位', aiFill: '自動補空位', friendsOnly: '只跟朋友玩', done: '完成', close: '關閉',
    aiPay: '有人支付積分，AI 才會接著玩', aiPayWho: '房間裡任何人都可以支付。', payMe: '由我支付', aiFailed: 'AI 沒有回應', aiFailedWho: '{name}按「{retry}」就能繼續。', aiOff: 'AI 現在不能用', retry: '重試',
    invite: '邀請', inviteFriends: '邀請朋友', start: '開始', waitHost: '等{name}開始', watch: '改成旁觀', sit: '坐下一起玩',
    reconnecting: '連線中斷，正在重新連線', hostSelf: '你現在是房主',
    replacedTitle: '已在另一個視窗打開', replacedText: '這一局正在另一個視窗進行。', useHere: '在這裡繼續',
    waitAway: '等{name}回來', awaySeconds: '還有 {n} 秒，之後由系統代打', stillWriting: '{name}還在寫', letAi: '讓系統代打', seconds: '還有 {n} 秒',
    recapTitle: '你離開時', recapReturn: '下一次輪到你時，就能自己操作。',
    watchingNow: '旁觀中', idle: '還有人在嗎？', idleIn: '{n} 秒後暫停', idleOff: '已暫停', idleFree: '暫停時不會扣積分。', idleOn: '按「繼續玩」就接著玩。', awaySkip: '還有 {n} 秒，之後自動跳過', skip: '跳過這一步', goOn: '繼續玩', nextSeat: '下一局加入', leaveRoom: '離開房間', nextNew: '再來一局', nextAsk: '我想再來一局', nextJoin: '加入下一局', nextOpen: '下一局可以加入了', nextAsked: '已通知{name}，下一局開好就能加入', nextWanted: '{names}想再來一局', endHost: '房主已結束房間。', endRemoved: '你已被移出房間。', endOver: '房間已結束。',
    errNetwork: '目前沒有連線，請稍後再試。', errFull: '房間已滿。', errGone: '無法加入這個房間。', errOther: '這次沒有完成，請再試一次。',
  }),
  'zh-Hans': Object.freeze({
    playTogether: '和朋友玩', playAlone: '自己玩', entering: '正在进入房间',
    lobby: '等待室', leave: '离开', membersAria: '房间成员，{n} 人', host: '房主', you: '你', ai: '代打', offline: '离线', emptySeat: '空位',
    lobbyAlone: '朋友打开你发的链接就能加入。', lobbyFill: '{n} 人到了，{left} 个空位由系统补上', lobbyNeed: '还差 {left} 人', lobbyOpen: '{n} 人到了，开始后也能加入', lobbyFull: '人已到齐',
    watching: '{names}旁观中', listJoin: '、',
    settings: '设置', settingsTitle: '开局设置', players: '人数', playersN: '{n} 人', emptySeats: '空位', aiFill: '自动补空位', friendsOnly: '只跟朋友玩', done: '完成', close: '关闭',
    aiPay: '有人支付积分，AI 才会接着玩', aiPayWho: '房间里任何人都可以支付。', payMe: '由我支付', aiFailed: 'AI 没有回应', aiFailedWho: '{name}按「{retry}」就能继续。', aiOff: 'AI 现在不能用', retry: '重试',
    invite: '邀请', inviteFriends: '邀请朋友', start: '开始', waitHost: '等{name}开始', watch: '改为旁观', sit: '坐下一起玩',
    reconnecting: '连接中断，正在重新连接', hostSelf: '你现在是房主',
    replacedTitle: '已在另一个窗口打开', replacedText: '这一局正在另一个窗口进行。', useHere: '在这里继续',
    waitAway: '等{name}回来', awaySeconds: '还有 {n} 秒，之后由系统代打', stillWriting: '{name}还在写', letAi: '让系统代打', seconds: '还有 {n} 秒',
    recapTitle: '你离开时', recapReturn: '下一次轮到你时，就能自己操作。',
    watchingNow: '旁观中', idle: '还有人在吗？', idleIn: '{n} 秒后暂停', idleOff: '已暂停', idleFree: '暂停时不会扣积分。', idleOn: '点「继续玩」就接着玩。', awaySkip: '还有 {n} 秒，之后自动跳过', skip: '跳过这一步', goOn: '继续玩', nextSeat: '下一局加入', leaveRoom: '离开房间', nextNew: '再来一局', nextAsk: '我想再来一局', nextJoin: '加入下一局', nextOpen: '下一局可以加入了', nextAsked: '已通知{name}，下一局开好就能加入', nextWanted: '{names}想再来一局', endHost: '房主已结束房间。', endRemoved: '你已被移出房间。', endOver: '房间已结束。',
    errNetwork: '当前没有连接，请稍后再试。', errFull: '房间已满。', errGone: '无法加入这个房间。', errOther: '这次没有完成，请再试一次。',
  }),
  en: Object.freeze({
    playTogether: 'Play with friends', playAlone: 'Play alone', entering: 'Joining the room',
    lobby: 'Lobby', leave: 'Leave', membersAria: 'People in the room: {n}', host: 'Host', you: 'You', ai: 'Auto', offline: 'Offline', emptySeat: 'Empty',
    lobbyAlone: 'Friends can join by opening the link you send.', lobbyFill: '{n} here. Empty seats fill automatically.', lobbyNeed: 'Waiting for {left} more', lobbyOpen: '{n} here. Friends can still join after you start.', lobbyFull: 'Everyone is here',
    watching: 'Watching: {names}', listJoin: ', ',
    settings: 'Game', settingsTitle: 'Game settings', players: 'Players', playersN: '{n} players', emptySeats: 'Empty seats', aiFill: 'Fill empty seats', friendsOnly: 'Friends only', done: 'Done', close: 'Close',
    aiPay: 'The AI plays on once someone covers the credits', aiPayWho: 'Anyone in the room can.', payMe: 'Use my credits', aiFailed: 'The AI didn’t answer', aiFailedWho: '{name} can press “{retry}” to continue.', aiOff: 'The AI can’t be used right now', retry: 'Retry',
    invite: 'Invite', inviteFriends: 'Invite friends', start: 'Start', waitHost: 'Waiting for {name} to start', watch: 'Watch instead', sit: 'Take a seat',
    reconnecting: 'Connection lost. Reconnecting', hostSelf: 'You are the host now',
    replacedTitle: 'Open in another window', replacedText: 'This game is running in another window.', useHere: 'Continue here',
    waitAway: 'Waiting for {name}', awaySeconds: 'The system plays for them in {n} s', stillWriting: '{name} is still writing', letAi: 'Play for them', seconds: '{n} s left',
    recapTitle: 'While you were away', recapReturn: 'You can play your next turn yourself.',
    watchingNow: 'Watching', idle: 'Is anyone still here?', idleIn: 'Pausing in {n} s', idleOff: 'Paused', idleFree: 'No credits are used while paused.', idleOn: 'Press Keep playing to go on.', awaySkip: 'Skipped in {n} s', skip: 'Skip this turn', goOn: 'Keep playing', nextSeat: 'Join next game', leaveRoom: 'Leave room', nextNew: 'Play again', nextAsk: 'I want another game', nextJoin: 'Join next game', nextOpen: 'The next game is ready to join', nextAsked: '{name} has been told. You can join once the next game opens', nextWanted: 'Want another game: {names}', endHost: 'The host closed the room.', endRemoved: 'You were removed from the room.', endOver: 'The room has closed.',
    errNetwork: 'You’re offline right now. Try again in a moment.', errFull: 'The room is full.', errGone: 'You can’t join this room.', errOther: 'That did not go through. Try again.',
  }),
  ja: Object.freeze({
    playTogether: '友だちと遊ぶ', playAlone: 'ひとりで遊ぶ', entering: 'ルームに入っています',
    lobby: '待合室', leave: '退出', membersAria: 'ルームのメンバー {n}人', host: 'ホスト', you: 'あなた', ai: '代打', offline: 'オフライン', emptySeat: '空席',
    lobbyAlone: '友だちは、送られたリンクを開くと参加できます。', lobbyFill: '{n}人います。空席は自動で埋まります', lobbyNeed: 'あと{left}人です', lobbyOpen: '{n}人います。始めたあとも参加できます', lobbyFull: '全員そろいました',
    watching: '{names}が観戦中', listJoin: '、',
    settings: '設定', settingsTitle: 'ゲームの設定', players: '人数', playersN: '{n}人', emptySeats: '空席', aiFill: '空席を自動補充', friendsOnly: '友だちだけ', done: '完了', close: '閉じる',
    aiPay: '誰かがポイントを負担すると、AIが続きをプレイします', aiPayWho: 'ルームの誰でも負担できます。', payMe: '自分が負担する', aiFailed: 'AIから返信がありませんでした', aiFailedWho: '{name}さんが「{retry}」を押すと続けられます。', aiOff: '現在AIは使えません', retry: '再試行',
    invite: '招待', inviteFriends: '友だちを招待', start: '始める', waitHost: '{name}さんの開始待ち', watch: '観戦にする', sit: '席につく',
    reconnecting: '接続が切れました。再接続しています', hostSelf: 'あなたがホストになりました',
    replacedTitle: '別のウィンドウで開いています', replacedText: 'このゲームは別のウィンドウで進行中です。', useHere: 'ここで続ける',
    waitAway: '{name}さんを待っています', awaySeconds: 'あと{n}秒でシステムが代わります', stillWriting: '{name}さんが入力中です', letAi: 'システムに任せる', seconds: 'あと{n}秒',
    recapTitle: '離れていた間', recapReturn: '次の番からは自分で操作できます。',
    watchingNow: '観戦中', idle: 'まだ誰かいますか？', idleIn: '{n}秒後に一時停止', idleOff: '一時停止中', idleFree: '停止中はポイントを使いません。', idleOn: '「続ける」を押すと再開します。', awaySkip: 'あと{n}秒でスキップします', skip: 'この番をスキップ', goOn: '続ける', nextSeat: '次のゲームに参加', leaveRoom: 'ルームを退出', nextNew: 'もう一度遊ぶ', nextAsk: 'もう一度遊びたい', nextJoin: '次のゲームに参加', nextOpen: '次のゲームに参加できます', nextAsked: '{name}さんに伝えました。次のゲームが開くと参加できます', nextWanted: '{names}がもう一度遊びたがっています', endHost: 'ホストがルームを終了しました。', endRemoved: 'このルームから外されました。', endOver: 'ルームは終了しました。',
    errNetwork: '接続できていません。少し待ってからお試しください。', errFull: '満席です。', errGone: 'このルームには参加できません。', errOther: '完了できませんでした。もう一度お試しください。',
  }),
  ko: Object.freeze({
    playTogether: '친구와 플레이', playAlone: '혼자 플레이', entering: '방에 들어가는 중이에요',
    lobby: '대기실', leave: '나가기', membersAria: '방 멤버 {n}명', host: '방장', you: '나', ai: '자동', offline: '오프라인', emptySeat: '빈자리',
    lobbyAlone: '친구가 보내 준 링크를 열면 참여할 수 있어요.', lobbyFill: '{n}명 모였어요. 빈자리 {left}개는 시스템이 채워요', lobbyNeed: '{left}명 더 필요해요', lobbyOpen: '{n}명 모였어요. 시작한 뒤에도 들어올 수 있어요', lobbyFull: '모두 모였어요',
    watching: '관전 중: {names}', listJoin: ', ',
    settings: '설정', settingsTitle: '게임 설정', players: '인원', playersN: '{n}명', emptySeats: '빈자리', aiFill: '빈자리 자동 채우기', friendsOnly: '친구끼리만', done: '완료', close: '닫기',
    aiPay: '누군가 포인트를 부담하면 AI가 이어서 플레이해요', aiPayWho: '방에 있는 누구나 부담할 수 있어요.', payMe: '내가 부담하기', aiFailed: 'AI가 응답하지 않았어요', aiFailedWho: '{name}님이 ‘{retry}’를 누르면 이어져요.', aiOff: '지금은 AI를 사용할 수 없어요', retry: '다시 시도',
    invite: '초대', inviteFriends: '친구 초대', start: '시작', waitHost: '{name}님의 시작을 기다려요', watch: '관전하기', sit: '자리에 앉기',
    reconnecting: '연결이 끊겨 다시 연결하고 있어요', hostSelf: '이제 내가 방장이에요',
    replacedTitle: '다른 창에서 열렸어요', replacedText: '이 게임은 다른 창에서 진행 중이에요.', useHere: '여기서 계속하기',
    waitAway: '{name}님을 기다려요', awaySeconds: '{n}초 뒤 시스템이 대신해요', stillWriting: '{name}님이 아직 쓰고 있어요', letAi: '시스템에 맡기기', seconds: '{n}초 남았어요',
    recapTitle: '자리를 비운 동안', recapReturn: '다음 차례부터 직접 할 수 있어요.',
    watchingNow: '관전 중', idle: '아직 누가 있나요?', idleIn: '{n}초 뒤 일시정지', idleOff: '일시정지됨', idleFree: '멈춘 동안에는 포인트가 들지 않아요.', idleOn: "'계속하기'를 누르면 이어져요.", awaySkip: '{n}초 뒤 자동으로 넘어가요', skip: '이번 차례 넘기기', goOn: '계속하기', nextSeat: '다음 게임 참가', leaveRoom: '방 나가기', nextNew: '한 판 더', nextAsk: '한 판 더 하고 싶어요', nextJoin: '다음 게임 참가', nextOpen: '다음 게임에 참여할 수 있어요', nextAsked: '{name}님에게 알렸어요. 다음 게임이 열리면 참여할 수 있어요', nextWanted: '한 판 더 하고 싶어 해요: {names}', endHost: '방장이 방을 종료했어요.', endRemoved: '이 방에서 내보내졌어요.', endOver: '방이 종료됐어요.',
    errNetwork: '지금은 연결되어 있지 않아요. 잠시 후 다시 시도하세요.', errFull: '방이 가득 찼어요.', errGone: '이 방에는 참여할 수 없어요.', errOther: '완료하지 못했어요. 다시 시도하세요.',
  }),
});

/** Traditional Chinese unless the player's language is one of the other four. */
export function roomLocale(locale) {
  const tag = String(locale ?? '');
  if (/^zh(-|_)?(hans|cn|sg)/i.test(tag)) return 'zh-Hans';
  const short = tag.slice(0, 2).toLowerCase();
  return short === 'en' || short === 'ja' || short === 'ko' ? short : 'zh-Hant';
}

export const fill = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''));
