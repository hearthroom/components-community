# 항구 미니게임 템플릿

이 컴포넌트(`community/template-harbor`)는 `official/game-core`로 만든 완성된 미니게임이에요. 플레이어는 6×6 바다에서 배를 몰아 화물 상자를 줍고 부두에 팔아, 연료가 떨어지기 전에 10코인을 모으면 승리해요. 플레이어는 약간의 포인트를 써서 AI 항만 관리인에게 다음 날씨를 정해 달라고 요청할 수도 있어요.

코드를 읽고 바로 고쳐 쓰기 좋도록 짧게 구성했어요. 명령, 이벤트, 시드 기반 랜덤 배치(리플레이 결과 동일), 게임을 멈추지 않는 AI 호출, AI가 올바른 답을 못 줬을 때 규칙이 대신 이어받는 흐름을 한 번에 볼 수 있어요.

**언제 쓰나요**: 첫 게임 카드의 출발점이 필요할 때, AI 결정을 턴 안에 넣는 법을 보고 싶을 때, 엔진이나 배포 흐름을 점검할 짧은 테스트 게임이 필요할 때 쓰세요. 예제 템플릿이므로 그대로 게시하는 완성작은 아니에요.


![항만 관리인의 날씨 예보가 적용돼 바다가 폭풍 상태가 된 화면](media/forecast.webp)

*항만 관리인의 날씨 예보가 적용돼 바다가 폭풍 상태가 된 화면*

## 설치

```sh
hearthroom component add community/template-harbor --dir my-game
hearthroom media manifest my-game
```

설치하면 `official/game-core`도 자동으로 함께 들어가요. 화면을 붙이려면 `official/engine-phaser`(2D)나 `official/engine-three`(3D)를 추가하세요. 두 엔진 컴포넌트 모두 게임 정의와 씬을 하나로 묶은 `dist/templates/harbor.mjs`를 포함하고 있어요.

항만 관리인을 쓰려면 추가 AI 호출 설정과 도구 하나가 필요해요.
- `templates/contexts/harbormaster.json`과 기본 프리셋 파일을 카드의 `contexts/` 폴더에 복사하세요.
- `templates/tools.json`의 도구를 `card.json`의 `tools`에 추가하세요.

## 최소 예제

```js
const { createGame } = await import(url('core'));
const { harbor, harborScene } = await import(url('engine/harbor'));   // dist/templates/harbor.mjs
const { createPhaserAdapter } = await import(url('engine/adapter'));
const Phaser = (await import(url('engine/phaser'))).default;

const game = createGame(harbor, sdk, { assetManifest: MANIFEST });
await game.save.restore();          // 저장 데이터가 없으면 씬이 자동으로 새 게임을 시작해요
sdk.stage.open('full');
const adapter = createPhaserAdapter({ Phaser, sdk, scene: harborScene({ boatKey: 'boat', crateKey: 'crate' }) });
await adapter.mount(sdk.stage.el(), game);
```

상태 표시줄, 유료 날씨 예보, 복귀 안내까지 모두 붙인 전체 실행 예제는 저장소의 `cards/harbor/launch.mjs`를 참고하세요.

## API

### `dist/harbor.mjs` 내보내기

| 항목 | 설명 |
|---|---|
| `harbor` | `createGame`에 넘기는 항구 게임 정의 |
| `SIZE`, `DOCK`, `GOAL` | 바다 한 변 크기(6), 부두 좌표, 승리 목표(10코인) |
| `crateCells(state)` | 현재 바다에 놓인 화물 상자 위치 목록을 반환해요 |

### 명령(Commands)

| 명령 | 출처 | 인자와 효과 |
|---|---|---|
| `start` | 시스템 | 새 바다 시작: 부두에 배 배치, 연료 30, 화물 상자 배치 |
| `move` | 플레이어 | `{ dir: 'n' \| 's' \| 'e' \| 'w' }`로 한 칸 이동. 연료 1 소모(폭풍 시 2), 안개 시 최대 2상자 적재 |
| `dock` | 플레이어 | 부두에서 화물 판매(잔잔한 날씨면 가격 2배) 및 연료 4 보충 |
| `weather` | 모델 또는 시스템 | `{ kind: 'calm' \| 'fog' \| 'storm', line? }`로 다음 날씨 설정(항만 관리인 대사 선택 포함) |

날씨 예보 단계는 `harbormaster`에게 `weather` 도구를 호출하도록 요청해요. 도구 인자 스키마가 `weather` 명령과 같아서 AI 응답도 플레이어 조작과 똑같이 코어 검증을 거쳐요.

### 이벤트(Events)

| 이벤트 | 발생 시점 |
|---|---|
| `harbor:started` | 새 바다가 준비됐을 때 |
| `boat:moved` | 배가 한 칸 이동했을 때 |
| `crate:picked` | 화물 상자를 하나 주웠을 때 |
| `cargo:sold` | 부두에서 화물을 팔았을 때 |
| `harbor:over` | 승패가 결정됐을 때 |
| `weather:changed` | 다음 구간 날씨가 바뀌었을 때 |

## 자주 묻는 질문

**날씨 예보 단계에서 포인트가 자동으로 차감되나요?**
아니요. 플레이어가 예보 동작을 실행할 때만 호출되며, 정산 후 실제 사용량 기준으로 청구돼요. 실행 전에 포인트 상한 확인 창으로 플레이를 막지 마세요.

**AI가 잘못된 형식으로 답하면 게임이 멈추나요?**
아니요. 유효한 응답이 오지 않으면 현재 코인 수에 따라 규칙이 날씨를 순환시켜 게임이 그대로 이어져요.

**이 대화에서 추가 AI 호출을 쓸 수 없을 때는 어떻게 되나요?**
이 템플릿은 추가 AI 호출에 의존해요. `community/game-barrier`를 함께 쓰면 플레이어에게 안내 화면과 대화로 돌아가는 버튼이 표시돼요.

**예제에 들어 있는 UI 문구를 그대로 출시해도 되나요?**
`cards/harbor/launch.mjs`의 문구는 영어와 번체 중국어 임시 텍스트예요. 실제 출시할 카드에는 직접 작성한 문구로 바꿔 넣으세요.
