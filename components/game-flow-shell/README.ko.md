# 타이틀·일시정지·결과·로딩 화면

이 컴포넌트(`community/game-flow-shell`)는 게임 카드에 꼭 필요한 4개 표준 오버레이 화면을 한 번에 제공해요. 리소스 로딩 바, 타이틀 화면(시작·이어하기·난이도·규칙), 일시정지 메뉴(재개·다시 시작 확인·설정·저장 코드 입출력), 결과 화면(등급·통계 카드·텍스트 전적 복사)을 바로 붙일 수 있어요. 오버레이가 열리면 배경을 자동으로 비활성(`inert`) 처리하고 닫힐 때 키보드 포커스를 돌려주며, 다크·라이트 테마, 모바일·데스크톱 레이아웃, 5개 언어를 기본 지원해요.

**언제 쓰나요**: 시작·로딩·일시정지·결과 화면을 매번 직접 만들지 않고 깔끔하게 갖추고 싶은 게임 카드에 잘 맞아요. 플레이 중 44px 상단 바와 컴포넌트 서랍은 `community/game-hud-kit`, 대화 복귀·기능 제한 패널은 `community/game-barrier`, 턴 단계·쿨다운 로직은 `community/game-fsm`을 쓰세요.

![community/game-flow-shell로 렌더링한 타이틀 화면 예제](media/flow-shell-preview.webp)

*`community/game-flow-shell`로 렌더링한 타이틀 화면 예제*

## 설치

```sh
hearthroom component add community/game-flow-shell --dir my-game
hearthroom media manifest my-game
```

파일은 `assets/components/community/game-flow-shell@<버전>/` 아래에 놓여요. 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `game-flow-shell`)을 붙여 두면 나중에 컴포넌트를 올려도 코드를 고치지 않아도 돼요.

## 최소 예제

```js
const { createFlowShell } = await import(url('game-flow-shell'));

const shell = createFlowShell({
  container: stageRoot,
  game, // 선택: game.save 이어하기·코드 입출력과 game.assets.preload 자동 연결
  sdk,  // 선택: 플레이어 언어 자동 감지
  title: '항구 전술',
  subtitle: '선체가 0이 되기 전에 3웨이브를 막아 내세요',
  rules: [
    '내 차례에 스킬을 하나 고르세요',
    '강력한 스킬은 사용 뒤 턴 쿨다운에 들어가요',
    '모든 웨이브를 정리하면 클리어예요',
  ],
  difficulties: [
    { id: 'normal', label: '보통' },
    { id: 'hard', label: '어려움' },
  ],
  onStart({ mode, difficulty }) {
    if (mode === 'new') startNewMatch(difficulty);
    renderGame();
  },
  onRestart() {
    startNewMatch(shell.difficulty);
    renderGame();
  },
  onPauseChange(paused) {
    setAudioPaused(paused);
  },
  onSaveImport() {
    renderGame();
  },
});

game.on('state:change', () => renderGame()); // 저장 복원·코드 불러오기·명령 후 화면 동기화

await shell.loadAssetGroup('boot', { tips: ['팁: 방어막을 올리면 다음 적의 강공격을 막을 수 있어요.'] });
shell.showTitle();
```

`url(key)`는 카드의 에셋 매니페스트에서 URL을 찾는 함수이며, `game`은 `official/game-core`의 `createGame` 인스턴스(선택)예요.

## API

### `createFlowShell(options)`

지정한 컨테이너 안에 오버레이 셸을 마운트하고 동결 컨트롤러 객체를 반환해요.

| 매개변수 | 필수 | 설명 |
|---|---|---|
| `container` | 예 | 오버레이를 마운트할 컨테이너 요소(`.hr-flow-root`와 오버레이 레이어 추가) |
| `onStart` | 예 | 시작·새 게임·이어하기 클릭 시 `{ mode: 'new' \| 'continue', difficulty? }`로 호출되는 콜백 |
| `onRestart` | 예 | 일시정지의 다시 시작 확인 또는 결과 화면의 다시 플레이 클릭 시 호출되는 콜백 |
| `title` | 아니오 | 타이틀 화면 및 일시정지·결과 보조 제목에 표시할 게임 이름 |
| `subtitle` | 아니오 | 타이틀 화면 부제목 |
| `rules` | 아니오 | 규칙 문장 배열(최대 3줄, 타이틀 화면과 일시정지 규칙 패널에 표시) |
| `difficulties` | 아니오 | 난이도 목록 `[{ id, label }]`(방향키 전환 지원) |
| `defaultDifficulty` | 아니오 | 기본 선택 난이도 `id`(생략 시 첫 항목) |
| `game` | 아니오 | `official/game-core` 인스턴스. 저장 슬롯 감지, 자동 복원, 저장 코드 입출력, 에셋 프리로드에 사용 |
| `sdk` | 아니오 | 카드 SDK. `locale` 생략 시 `sdk.user.get().locale`을 읽음 |
| `locale` | 아니오 | 표시 언어(`zh-Hant`, `zh-Hans`, `en`, `ja`, `ko`) |
| `onPauseChange` | 아니오 | 일시정지 열림·닫힘에 맞춰 `(paused: boolean)`을 대칭 호출 |
| `onOpenSettings` | 아니오 | 지정하면 타이틀·일시정지에 설정 버튼 표시. 호출 전 `.hr-vi`의 `inert`를 해제 |
| `onSaveImport` | 아니오 | 일시정지 메뉴에서 `game.save.import()`가 성공한 직후 호출되는 콜백 |
| `canContinue`, `autoRestore`, `confirmRestart`, `showSaveTransfer`, `showBackToTitle`, `copy` | 아니오 | 이어하기 표시, 자동 복원, 다시 시작 확인, 저장 코드 패널, 타이틀 복귀 버튼, 문구 덮어쓰기 옵션 |

### 반환 객체 멤버

| 메서드 / 속성 | 설명 |
|---|---|
| `showLoading({ tip?, progress? })` | 로딩 화면을 표시하거나 갱신해요(`0..100`, 생략 시 미정 진행 바) |
| `loadAssetGroup(group, { tips?, tipIntervalMs?, loader?, onLoaded?, waitForRetry? })` | `game.assets.preload(group)` 또는 커스텀 `loader`를 팁 순환·실패 재시도와 함께 실행해요 |
| `showTitle()` | 타이틀 화면을 열고 `game.save.slots()`에 저장이 있으면 이어하기 버튼을 자동으로 보여 줘요 |
| `openPause()`, `closePause()` | 일시정지 메뉴를 열고 닫아요(`Escape` 및 배경 클릭 지원) |
| `showResult({ outcome, headline?, grade?, stats, summary?, shareText? })` | `victory`·`defeat`·`complete` 결과 카드, 평문 요약, 전적 복사, 다시 플레이를 표시해요 |
| `hideAll()` | 오버레이를 닫고 배경 `inert`와 포커스를 되돌려요 |
| `setGame(nextGame)` | 새 `game` 인스턴스로 바꿀 때 `shell`을 다시 만들지 않고 바로 재연결해요 |
| `setLocale(locale)` | 5개 언어를 실시간으로 전환하고 현재 화면을 다시 그려요 |
| `screen`, `paused`, `difficulty` | 현재 화면(`'none' \| 'loading' \| 'title' \| 'pause' \| 'result'`), 일시정지 여부, 선택 난이도 읽기 전용 속성 |
| `destroy()` | DOM 노드, 키보드 리스너, 타이머를 모두 정리해요 |

### 스타일 변수와 보조 내보내기

카드 루트에서 `FLOW_CSS_VARS` 12종(`--hr-flow-bg`, `--hr-flow-backdrop`, `--hr-flow-surface`, `--hr-flow-fg`, `--hr-flow-muted`, `--hr-flow-border`, `--hr-flow-accent`, `--hr-flow-accent-fg`, `--hr-flow-danger`, `--hr-flow-font`, `--hr-flow-radius`, `--hr-flow-top-offset`)을 덮어쓸 수 있으며, 비워 두면 `--chat-*` 다크·라이트 테마를 따라요. `FLOW_TEXT`, `OUTCOMES`, `flowLocale`, `normalizeProgress`, `sanitizeOutcome`, `hasAvailableSave`, `formatResultStats`, `copyPlainText`도 함께 내보내요.

## 자주 묻는 질문

**`onStart`나 `onRestart`에서 새 `createGame` 인스턴스를 만들 때 `shell`도 다시 만들어야 하나요?**
다시 만들지 말고 `shell.setGame(nextGame)`을 호출하세요. `onStart` 안에서 `shell`을 파기하고 새로 만들면 타이틀 오버레이가 닫히지 않을 수 있어요.

**일시정지 메뉴에서 저장 코드를 불러왔다고 떴는데 배경 화면이 그대로예요.**
`game.save.import()`는 메모리 상태를 갱신하고 `state:change` 이벤트를 보내요. `game.on('state:change', render)`를 구독하거나 `onSaveImport`에 화면 갱신 함수를 넘겨 주세요.

**상위 패널이나 `community/virtual-input`과 `Escape` 키가 충돌하지 않나요?**
충돌하지 않아요. 스타일은 `@layer hr-comp`의 `z-index: 18`(`game-barrier` 20, `game-hud-kit` 서랍 30 아래)에 놓이고, 상위 오버레이가 열려 있으면 `Escape`를 자동으로 양보해요. `community/virtual-input`과 함께 쓸 때는 `onPauseChange: (paused) => input.setEnabled(!paused)`와 `onOpenSettings: () => input.openSettings()`를 넘겨 주세요.

**결과 화면의 `summary`에 AI 텍스트를 그대로 넣어도 HTML이 실행되지 않나요?**
네. 모든 규칙, 수치, 요약은 `textContent`로만 렌더링하며 `ctx.rng`나 `game.state`를 건드리지 않아요.
