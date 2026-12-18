# 게임 타격감·연출 키트

이 컴포넌트(`community/game-juice`)는 단순한 점수 변화와 충돌에 묵직한 손맛을 더해 줘요. 화면 흔들림, 히트스톱(타격 순간 수십 밀리초 동안 화면 움직임을 잠깐 멈춰 타격감을 살리는 연출), 피격 플래시, 오브젝트 풀 방식의 플로팅 숫자, 탄성 있게 튀는 버튼 펀치와 트윈을 외부 이미지 에셋 없이 바로 쓸 수 있어요. DOM, Canvas 2D, Phaser, Three.js에서 모두 동작하며 15가지 내장 프리셋이 `community/sfx-synth` 및 `community/particle-fx`와 맞물려 화면과 소리가 정확히 같은 프레임에 터져요.

모든 효과는 표현 계층에서만 돌아가므로 `official/game-core`의 `ctx.rng`를 읽거나 `game.state`를 바꾸지 않으며, 기기의 동작 줄이기 설정도 자동으로 반영해요.

**언제 쓰나요**: DOM, Canvas 2D, Phaser, Three.js 게임에 화면 흔들림, 히트스톱, 피격 플래시, 데미지·점수 플로팅 텍스트, 버튼 탄성 피드백을 넣고 싶을 때 잘 맞아요. 물리 충돌이나 카메라 추적은 `official/engine-phaser`나 `official/engine-three`를 쓰고, 전체 화면 스토리 전환은 `community/adv-kit`, 효과음 합성 자체는 `community/sfx-synth`를 함께 쓰세요.

![community/game-juice로 구현한 화면 흔들림, 피격 플래시, 플로팅 숫자 연출](media/preview.webp)

*`community/game-juice`로 구현한 화면 흔들림, 피격 플래시, 플로팅 숫자 연출*

## 설치

```sh
hearthroom component add community/game-juice --dir my-game
hearthroom media manifest my-game
```

`official/game-core`에 의존하지 않고 단독으로도 쓸 수 있어요. 두 번째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `game-juice`)을 붙여 두세요.

## 최소 예제

```js
const { createJuice } = await import(url('game-juice'));

const juice = createJuice({
  container: playArea,  // 플로팅 텍스트 레이어를 올릴 컨테이너
  shakeTarget: host,    // 선택: applyShake()로 흔들 DOM 요소
  sfx,                  // 선택: community/sfx-synth 인스턴스
  particles: fx,        // 선택: community/particle-fx 인스턴스
});

// 같은 프레임에 흔들림, 플래시, 플로팅 숫자, 파티클, 효과음을 동시에 실행:
juice.cue('pickup', { x: 180, y: 220, text: '+30', punchTarget: scoreEl });
juice.cue('hurt', { x: 180, y: 220, text: '충돌', flashTarget: playArea });
```

### 렌더러별 연결 방법

```js
// 1. DOM 게임(autoLoop: true를 켜면 연출이 없을 때 자동으로 절전 대기)
const domJuice = createJuice({ container: root, shakeTarget: boardEl, autoLoop: true, sfx });
domJuice.cue('stamp', { x: 160, y: 120, text: '통과', punchTarget: stampBtn });

// 2. Canvas 2D 루프
const dt = juice.step(rawDtMs);
const off = juice.shakeOffset();
ctx.save();
ctx.translate(off.x, off.y);
ctx.rotate((off.angleDeg * Math.PI) / 180);
drawScene(dt);
ctx.restore();

// 3. Phaser 씬 update(time, delta)
const dt = juice.step(delta);
const off = juice.shakeOffset();
this.cameras.main.setScroll(off.x, off.y);
this.cameras.main.setRotation((off.angleDeg * Math.PI) / 180);
fx.step(dt);

// 4. Three.js tick(rawDtMs)
const dt = juice.step(rawDtMs);
const off = juice.shakeOffset();
camera.position.set(baseX + off.x * 0.02, baseY + off.y * 0.02, baseZ);
camera.rotation.z = (off.angleDeg * Math.PI) / 180;
fx.step(dt);
```

## API

### `createJuice(options)`

시각 피드백 컨트롤러를 만들어요.

| 매개변수 | 필수 | 기본값 | 설명 |
|---|---|---|---|
| `container` | 아니오 | `null` | 풀링된 플로팅 텍스트 레이어가 마운트될 요소 |
| `shakeTarget` | 아니오 | `null` | `applyShake()`가 기본적으로 변형을 적용할 DOM 요소 |
| `reducedMotion` | 아니오 | `'auto'` | `'auto'`면 시스템 `prefers-reduced-motion: reduce`를 따르며 불리언 고정도 가능해요 |
| `maxShakePx`, `maxShakeDeg` | 아니오 | `14`, `2.5` | 최대 흔들림 강도에서의 이동 픽셀과 회전 각도 상한 |
| `maxHitstopMs` | 아니오 | `250` | 한 번의 히트스톱 정지 시간(ms) 상한 |
| `maxFloatingTexts` | 아니오 | `40` | 플로팅 텍스트 DOM 노드 풀의 고정 크기 |
| `autoLoop` | 아니오 | `false` | `true`면 내부 애니메이션 루프를 돌리고 활성 연출이 없을 때 자동 대기해요 |
| `sfx`, `particles` | 아니오 | `null` | `cue()` 호출 시 함께 실행할 `community/sfx-synth` 및 `community/particle-fx` 인스턴스 |
| `onCue(preset, payload)` | 아니오 | — | `cue()`가 실행될 때마다 호출되는 콜백 |

### 반환 객체 멤버

| 메서드 | 설명 |
|---|---|
| `step(rawDtMs)` | 흔들림, 플래시, 텍스트, 펀치, 트윈을 진행하고 시각용 `dt`(히트스톱 중에는 `0`)를 반환해요 |
| `cue(preset, overrides?)` | 이름 지정 프리셋과 짝지어진 효과음·파티클을 같은 프레임에 실행해요 |
| `impact(options)` | 흔들림, 히트스톱, 플래시, 텍스트, 펀치를 원하는 조합으로 한 번에 실행해요 |
| `shake(trauma, { dirX?, dirY?, decay? })`, `shakeOffset()`, `applyShake(el?)` | 흔들림 강도(`0`~`1`) 추가, 현재 `{ x, y, angleDeg, trauma }` 조회, DOM 요소에 CSS 변형 적용 |
| `hitstop(durationMs)` | 시각용 `dt`를 일시 정지해요(`maxHitstopMs` 상한과 슬라이딩 윈도우 멈춤 방지 보호 포함) |
| `setTimeScale(scale, durationMs?)` | 시각 시간 배율을 `[0.05, 4]` 범위로 조절하고 실제 시간이 지나면 `1`로 복구해요 |
| `flash(target, { color?, durationMs?, opacity? })` | DOM 요소를 번쩍이거나 `(ratio) => void` 콜백을 구동해요 |
| `floatingText({ text, x, y, preset?, color?, scale?, durationMs? })` | `textContent`로 플로팅 숫자를 띄워요(`preset`: `'damage'`, `'crit'`, `'heal'`, `'coin'`, `'combo'`, `'info'`) |
| `punch(target, { scale?, durationMs?, ease? })` | 요소나 `(scale) => void` 콜백에 탄성 스케일 효과를 줘요 |
| `tween({ from, to, durationMs, ease?, onUpdate, onDone?, ignoreHitstop? })` | 수치 트윈을 실행해요(`'linear'`, `'outCubic'`, `'inOutQuad'`, `'outBack'`, `'outElastic'`, `'outBounce'`) |
| `setSfx(sfx)`, `setParticles(fx)`, `setReducedMotion(on)`, `clear()`, `destroy()` | 연결된 엔진 변경, 진행 중 연출 비우기, DOM 노드와 루프 정리 |

### 내장 프리셋과 CSS 변수

| 프리셋 | 화면 피드백 | 짝지어진 `sfx-synth` | 짝지어진 `particle-fx` |
|---|---|---|---|
| `hit` | 중간 흔들림, 55 ms 히트스톱, 흰색 플래시 | `hit` | `spark` |
| `crit` | 강한 흔들림, 95 ms 히트스톱, 금색 플래시 | `crit` | `hitRing` |
| `hurt` | 강한 흔들림, 75 ms 히트스톱, 빨간색 플래시 | `hurt` | `hitRing` |
| `pickup` | 가벼운 흔들림, 금색 플래시, 점수 팝 | `pickup` | `coinShower` |
| `comboUp` | 콤보 흔들림, 36 ms 히트스톱, 청록 플래시, 1.55배 펀치 | `levelUp` | `comboBurst` |
| `powerup` | 경쾌한 흔들림, 40 ms 히트스톱, 청록 플래시 | `powerup` | `spark` |
| `explode` | 최대 흔들림, 85 ms 히트스톱, 주황 플래시 | `explosion` | `explosion` |
| `heal` | 은은한 초록 플래시, 회복 팝 | `heal` | `heal` |
| `slash` | 날카로운 흔들림, 45 ms 히트스톱, 흰색 플래시 | `slash` | `slash` |
| `stamp` | 묵직한 도장 흔들림, 35 ms 히트스톱 | `stamp` | `dust` |
| `levelUp` | 레벨업 흔들림, 금색 플래시 | `levelUp` | `confetti` |
| `victory` | 가벼운 흔들림, 금색 플래시 | `victory` | `confetti` |
| `gameover` | 강한 흔들림, 110 ms 히트스톱, 빨간색 플래시 | `gameover` | `smoke` |
| `click` | 1.12배 탄성 펀치 | `click` | — |
| `reject` | 짧은 흔들림, 연한 빨간색 플래시 | `cancel` | `dust` |

플로팅 텍스트 스타일은 CSS 사용자 지정 속성(`JUICE_CSS_VARS`: `--hr-juice-font`, `--hr-juice-stroke`, `--hr-juice-damage`, `--hr-juice-crit`, `--hr-juice-heal`, `--hr-juice-coin`, `--hr-juice-combo`, `--hr-juice-info`)으로 바꿀 수 있어요. `JUICE_PRESETS`, `FLOATING_TEXT_PRESETS`, `EASINGS` 상수도 함께 내보내요.

## 자주 묻는 질문

**`juice.step(rawDtMs)`가 반환한 `dt`를 `official/game-core` 규칙 갱신에 써도 되나요?**
쓰지 마세요. `juice.step(rawDtMs)`의 반환값은 시각 애니메이션과 파티클 렌더링 전용이에요. 고정 틱 게임 규칙은 원래 시간으로 돌려야 히트스톱이나 동작 줄이기 설정과 무관하게 리플레이 결과가 일치해요.

**`game-juice`와 `particle-fx` 양쪽에 같은 `sfx`를 넘기면 `juice.cue()`에서 소리가 두 번 나지 않나요?**
두 번 나지 않아요. `juice.cue()`가 파티클을 터뜨릴 때 내부적으로 `{ sfx: false }`를 넘기므로 효과음은 같은 프레임에 딱 한 번만 재생돼요.

**빠른 연타로 `hitstop`이 계속 호출되면 화면이 멈춘 채로 잠기지 않나요?**
잠기지 않아요. 한 번의 정지는 `maxHitstopMs`(기본 `250` ms)로 제한되고 1초 슬라이딩 윈도우 누적 예산이 있어서 연타가 이어져도 루프가 멈추지 않아요.

**플레이어 기기에서 ‘동작 줄이기’가 켜져 있으면 어떻게 동작하나요?**
`reducedMotion: 'auto'`일 때 화면 흔들림과 히트스톱이 자동으로 꺼지고 플래시가 부드러워지며, 제자리에 뜨는 플로팅 숫자와 효과음은 그대로 유지돼요.
