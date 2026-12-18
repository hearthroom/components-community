# 파라미터 효과음 엔진

이 컴포넌트(`community/sfx-synth`)는 약 20 KB 단일 번들로 즉시 쓸 수 있는 32가지 상호작용 효과음과 텍스트 기반 효과음 합성기를 제공해요. 오디오 파일, WASM, 네트워크 요청이 전혀 필요 없으며, 브라우저 내장 실시간 소리 합성 기능(Web Audio) 위에서 타격 어택, 음정 간격, 공명 필터, 펄스·노이즈 질감을 겹쳐 클릭, 타격, 코인, 카드 뒤집기, 도장, 폭발 소리를 다운로드 대기 없이 바로 들려줘요.

모든 합성은 표현 계층 로컬에서 분리된 난수로 돌아가므로 `official/game-core`의 `ctx.rng`를 읽거나 `game.state`를 바꾸지 않아요.

**언제 쓰나요**: 버튼 클릭, 공격 명중, 아이템 획득, 카드 뒤집기, 주사위 굴림, 마법, 도장, 의사봉, 경고음처럼 즉각적인 상호작용 효과음이 필요할 때 잘 맞아요. 장면 긴장감이나 AI 대기 상태에 따라 변하는 지속 배경 음악이 필요하다면 `official/adaptive-music`을 쓰세요(하나의 `AudioContext`를 공유해 함께 쓸 수 있어요).

![community/sfx-synth의 내장 효과음 프리셋 청음 패널과 실시간 합성 파형](media/preview.webp)

*`community/sfx-synth`의 내장 효과음 프리셋 청음 패널과 실시간 합성 파형*

## 설치

```sh
hearthroom component add community/sfx-synth --dir my-game
hearthroom media manifest my-game
```

`official/game-core`에 의존하지 않고 단독으로도 쓸 수 있어요. 두 번째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `sfx-synth`)을 붙여 두세요.

## 최소 예제

```js
const { createSfxSynth } = await import(url('sfx-synth'));

const sfx = createSfxSynth({ volume: 0.85 });
stage.addEventListener('pointerdown', () => sfx.unlock(), { once: true });

sfx.define('slimeHit', sfx.describe('wet slime hit with wooden stick', 'v1'));

game.on('coin', () => sfx.play('coin', { vary: 0.08 }));
game.on('hit', () => sfx.play('slimeHit', { vary: 0.14 }));
sdk.on('dispose', () => sfx.destroy());
```

### `official/adaptive-music`과 `AudioContext` 공유하기

```js
const ctx = new AudioContext();
const music = new SoundEngine(ctx, score, { wasmUrl, workletUrl });
const sfx = createSfxSynth({ audioContext: ctx, destination: music.g.sfx });
// sfx.destroy()는 자체 노드만 분리하고 공유 AudioContext는 열린 채로 유지해요.
```

## API

### `createSfxSynth(options)`

합성기 인스턴스를 만들어요.

| 매개변수 | 필수 | 기본값 | 설명 |
|---|---|---|---|
| `audioContext` | 아니오 | 필요 시 생성 | 다른 오디오 엔진과 공유할 기존 Web Audio `AudioContext` |
| `destination` | 아니오 | `ctx.destination` | 합성 보이스가 연결될 대상 `AudioNode` |
| `volume` | 아니오 | `0.8` | 전체 출력 볼륨(`0`~`1`) |
| `muted` | 아니오 | `false` | 초기 음소거 상태 |
| `maxVoices` | 아니오 | `8` | 동시에 재생할 최대 보이스 수(초과 시 가장 오래된 보이스부터 회수해요) |

### 반환 객체 멤버와 단독 내보내기

| 멤버 / 내보내기 | 설명 |
|---|---|
| `sfx.unlock()` | 대기 중인 `AudioContext`를 깨워요. 플레이어의 탭·클릭·키 입력 핸들러 안에서 호출하세요 |
| `sfx.play(nameOrPatch, options?)` | 프리셋 이름, 등록한 이름, 또는 `SfxPatch`를 재생해요(`options`: `volume` `0`~`2`, `pitch` `0.25`~`4`, `pan` `-1`~`1`, `vary` `0`~`0.3`, `cooldownMs` 기본 `30`) |
| `sfx.define(name, patch)` | 사용자 지정 음색에 이름을 붙여 등록·덮어쓰고 지연 없이 재생해요 |
| `sfx.setVolume(v)`, `sfx.setMuted(on)` | 전체 볼륨(`0`~`1`)이나 음소거 상태를 바꾸며 `sfx.volume`, `sfx.muted`로 읽을 수 있어요 |
| `sfx.activeVoices` | 현재 재생 중인 보이스 수(`maxVoices` 이하) |
| `sfx.destroy()` | 재생 중인 보이스를 멈추고 노드를 해제해요(내부에서 직접 만든 `AudioContext`만 닫아요) |
| `preset(name, seed?)` | 내장 프리셋의 복제 `SfxPatch`를 반환하며 `seed`를 넘기면 결정적 미세 변주를 더해요(`sfx.preset`으로도 제공) |
| `describe(prompt, seed?)` | 짧은 영어·중국어 설명을 로컬 규칙으로 `SfxPatch`에 매핑해요. AI 비용이 들지 않아요(`sfx.describe`로도 제공) |
| `mutate(patch, amount?, seed?)` | 원본을 바꾸지 않고 지정 폭(`0`~`1`, 기본 `0.15`)만큼 변형한 새 패치 사본을 반환해요(`sfx.mutate`로도 제공) |
| `PRESET_NAMES` | 32개 내장 프리셋 이름의 읽기 전용 배열 |

### 내장 프리셋 목록(32종)

| 분류 | 프리셋 이름 | 주요 용도 |
|---|---|---|
| UI·피드백 | `click`, `hover`, `confirm`, `cancel`, `error`, `alert`, `typewriter` | 버튼 클릭, 커서 호버, 확인·제출, 닫기·취소, 무효 조작, 위기 경고, 대사 타이핑 소리 |
| 전투·액션 | `hit`, `crit`, `hurt`, `slash`, `laser`, `explosion`, `shield`, `whoosh` | 일반 타격, 치명타, 피격, 검격, 레이저, 폭발, 방어 패링, 회피·돌진 바람 소리 |
| 보상·진행 | `coin`, `pickup`, `powerup`, `heal`, `unlock`, `levelUp`, `victory`, `gameover` | 코인 획득, 아이템 줍기, 버프 충전, 회복, 단서 해금, 레벨업 팡파르, 승리, 패배 |
| 이동·월드·마법 | `jump`, `step`, `splash`, `magic`, `door` | 점프, 발소리(`{ vary: 0.15 }` 권장), 물방울·슬라임, 마법 영창, 문이나 상자 여닫기 |
| 보드·카드·심판 | `cardFlip`, `diceRoll`, `stamp`, `gavel` | 카드 뽑기·뒤집기, TRPG 주사위 굴림, 검문 도장, 경매·법정 의사봉 |

## 자주 묻는 질문

**플레이어가 화면을 처음 탭하기 전에 `sfx.play()`를 호출했는데 왜 소리가 안 나나요?**
브라우저 정책상 사용자 입력 제스처가 있기 전에는 Web Audio가 일시 정지 상태로 유지돼요. `pointerdown`이나 `keydown` 이벤트 안에서 `sfx.unlock()`을 한 번 호출하세요. 잠금 해제 전 재생 호출은 오류를 던지지 않고 조용히 건너뛰어요.

**`describe()`로 텍스트에서 효과음을 만들면 AI 호출이나 포인트 차감이 일어나나요?**
일어나지 않아요. `describe()`는 메모리에서 즉시 실행되는 로컬 결정적 규칙 매퍼여서 네트워크 통신도 포인트 차감도 전혀 없어요.

**`official/adaptive-music`과 `AudioContext`를 공유할 때 `sfx.destroy()`를 호출하면 배경 음악도 꺼지나요?**
꺼지지 않아요. 외부 `audioContext`를 `createSfxSynth`에 넘겼다면 `sfx.destroy()`는 자기 합성 노드만 끊고 공유 컨텍스트는 열린 상태로 남겨 둬요.

**빠른 발소리, 타이핑, 연타 효과음이 기계음처럼 반복되거나 소리가 깨지는 건 어떻게 막나요?**
`sfx.play()`에 `{ vary: 0.08 }`~`{ vary: 0.15 }`를 넘기면 음높이와 음색에 자연스러운 미세 변화가 들어가요. 기본 설정된 `cooldownMs: 30`과 `maxVoices: 8`도 같은 프레임 중첩으로 인한 클리핑을 막아 줘요.

**32종 프리셋을 로컬에서 한꺼번에 들어 볼 수 있나요?**
컴포넌트 저장소 루트에서 로컬 정적 서버를 띄운 뒤 브라우저로 `components/sfx-synth/demo/audition.html`을 열면 전체 프리셋과 `vary`, `describe()`를 바로 테스트할 수 있어요.
