# 타격감 효과

타격, 아이템 획득, 클리어의 손맛을 살려요. 화면 흔들림, 맞는 순간의 짧은 멈춤, 섬광, 떠오르는 숫자, 버튼의 튕김이에요. `crit`처럼 이름 하나를 주면 효과 한 묶음이 한 번에 재생돼요.

소리를 내거나 파티클을 그리지는 않아요. 함께 재생하려면 `community/sfx-synth`와 `community/particle-fx`를 넘겨주세요.

**언제 쓰나요**: 타격, 득점, 레벨 업이 있는 게임에 알맞고, 웹 페이지, Phaser, Three.js에서 모두 쓸 수 있어요. 글만 있는 카드에는 필요 없어요.

![game-juice로 재생한 치명타 효과: 섬광, 떠오르는 숫자, 확대](media/cover.webp)

*game-juice로 재생한 치명타 효과: 섬광, 떠오르는 숫자, 확대*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/game-juice --dir my-game
hearthroom media manifest my-game
```

그다음 파일 세 개를 설정하세요. 카드마다 한 번만 하면 되고, 다른 컴포넌트를 추가할 때 다시 할 필요는 없어요.

1. `rules.json`: 파일이 없으면 최소 예제의 내용을 그대로 쓰세요. 이미 있으면 `game-launch` 규칙을 `rules`에 추가하고 `pageMode`를 `sandbox`로 바꾸세요. 원래 `classic`이었다면 바꾼 뒤 기존 스타일을 확인하세요.
2. `welcome.md`: `⟦hearthroom-game-launch⟧` 한 줄을 추가하세요. 플레이어에게는 보이지 않아요. 대체 도입부가 있으면 각각 추가하세요.
3. `assets/game/main.mjs`: 여러분의 코드를 넣으세요. 작성 방법은 최소 예제와 같아요. 예제에 `contexts/` 파일이나 `card.json`의 도구가 있으면 함께 넣으세요.

파일을 모두 넣었으면 에셋 목록을 갱신하고 미리보기를 여세요. `assets/` 안의 파일을 추가하거나 바꾸거나 삭제했을 때도 다시 해야 해요.

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

`Cannot read properties of undefined (reading 'url')` 오류가 나오면 에셋 목록을 아직 갱신하지 않은 거예요. 도입부에 `⟦hearthroom-game-launch⟧` 문구가 보이면 `rules.json`에 `game-launch` 규칙이 있는지 먼저 확인하고 에셋 목록을 갱신하세요. 기존 카드는 `hearthroom card check`로 검사하세요. `game check`는 `game init`으로 만든 카드에만 써요.

아직 `hearthroom` 명령이 없다면 [설치 안내](https://cli.hearthroom.club/ko/)를 보세요.

## 최소 예제

빈 폴더에서 시작해 내 컴퓨터의 미리보기에서 실행하는 것까지 네 단계로 진행해요. 포인트는 쓰지 않아요.

**1. 새 카드를 만들고 컴포넌트를 설치하세요.**

```sh
hearthroom game init my-game --engine dom --language ko
hearthroom component add community/game-juice --dir my-game
```

**2. `my-game/rules.json` 전체를 아래 내용으로 바꾸세요.** 코드를 시작하는 규칙이고, 한 번만 설정하면 돼요.

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. `my-game/assets/game/main.mjs`를 만들고 이 코드를 붙여 넣으세요.**

```js
export async function start({ sdk, use }) {
  const { createJuice } = await use('game-juice');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="height:60vh;display:grid;place-items:center;background:#1d2438">'
    + '<button style="width:160px;height:160px;border-radius:24px;font-size:24px">때리기</button></div>';
  const field = root.firstChild;
  const target = field.firstChild;

  const juice = createJuice({ container: field, shakeTarget: field, autoLoop: true });
  target.onclick = () => juice.cue('crit', {
    text: '-42',
    x: field.clientWidth / 2,
    y: field.clientHeight / 2 - 100,
    flashTarget: target,
    punchTarget: target,
  });
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. `autoLoop: true`로 두면 애니메이션을 알아서 돌려요. 이미 게임 루프가 있다면 이 설정을 빼고 프레임마다 `juice.step(밀리초)` 형태로 부르세요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 어두운 영역 가운데에 큰 버튼이 있어요. 누르면 화면이 흔들리고, 버튼이 번쩍이며 커지고, 위쪽에 '-42' 숫자가 떠올라요.

## API

### `createJuice(options)`

옵션은 모두 생략할 수 있어요.

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `container` | 없음 | 떠오르는 글자를 이 요소 안에 넣어요. 너비와 높이가 있어야 해요. 주지 않으면 글자가 안 나와요. |
| `shakeTarget` | 없음 | 흔들 요소예요. |
| `autoLoop` | `false` | 애니메이션을 알아서 돌려요. `false`면 프레임마다 `step()` 함수를 불러야 하고, 안 부르면 효과가 화면에 멈춰 있어요. |
| `sfx`, `particles` | 없음 | `sfx-synth`와 `particle-fx`로 만든 객체예요. |
| `reducedMotion` | `'auto'` | 플레이어가 동작 줄이기를 켜면 흔들림과 멈춤이 없고, 다른 효과는 약해져요. |
| `maxShakePx`, `maxShakeDeg`, `shakeDecay` | `14`, `2.5`, `2.6` | 흔들림의 최대 거리와 각도, 잦아드는 속도예요. |
| `maxHitstopMs`, `maxFloatingTexts` | `250`, `40` | 가장 긴 멈춤 시간과 동시에 띄우는 글자의 최대 개수예요. |
| `onCue(cue)` | 없음 | 재생할 때마다 `{ preset, sfx, particle, … }` 객체를 받아요. |

| 멤버 | 설명 |
|---|---|
| `cue(name, options?)` | 효과 한 묶음을 재생해요. 아래를 보세요. |
| `impact(options)` | 항목별 세기를 직접 정해요. |
| `shake(세기)`, `hitstop(밀리초)`, `setTimeScale(배율, 밀리초?)` | 흔들기(0~1), 멈추기, 느리게 또는 빠르게 하기예요. |
| `flash(요소, { color, durationMs, opacity })`, `punch(요소, { scale, durationMs })` | 번쩍이기와 튕기기예요. 함수를 넘겨 게임 객체에 직접 적용할 수도 있어요. |
| `floatingText({ text, x, y, preset })` | 떠오르는 글자예요. 모양은 `damage`, `crit`, `heal`, `coin`, `combo`, `info`가 있어요. |
| `tween({ from, to, durationMs, ease, onUpdate, onDone })` | 값을 서서히 바꿔요. |
| `step(밀리초)` | 한 프레임 진행하고 화면 애니메이션이 나아갈 시간을 돌려줘요. 멈춘 동안에는 0이에요. |
| `shakeOffset()`, `applyShake(요소?)` | 현재 흔들림 위치를 읽고, 요소에 적용해요. |
| `setSfx`, `setParticles`, `setReducedMotion`, `clear()`, `destroy()` | 설정을 바꾸고, 효과를 지우고, 없애요. |

### `cue()`에 필요한 것

| 보고 싶은 효과 | 넘겨야 하는 것 |
|---|---|
| 흔들림 | 만들 때의 `shakeTarget` |
| 섬광 | `flashTarget` |
| 확대 | `punchTarget` |
| 떠오르는 글자 | `text`, `x`, `y`와 만들 때의 `container` |
| 파티클 | `x`, `y`와 만들 때의 `particles` |
| 효과음 | 만들 때의 `sfx` |

내장 이름: `hit`, `crit`, `hurt`, `slash`, `explode`, `pickup`, `comboUp`, `powerup`, `heal`, `levelUp`, `victory`, `gameover`, `stamp`, `click`, `reject`. 이 가운데 `heal`과 `click`은 흔들리지 않아요.

`JUICE_PRESETS`, `JUICE_PRESET_NAMES`, `FLOATING_TEXT_PRESETS`, `EASINGS`, `JUICE_CSS_VARS`도 내보내요.

## 오류 처리

| 상황 | 원인과 해결 |
|---|---|
| `Unknown game-juice preset: …` | `cue()`에 넣은 이름이 틀렸어요. 쓸 수 있는 이름은 `JUICE_PRESET_NAMES`에 있어요. |
| 글자가 멈춰 있고 버튼이 계속 커져 있어요 | `autoLoop`를 켜지 않았고, 프레임마다 `step()` 함수도 부르지 않았어요. |
| 어떤 효과만 안 나와요 | 위 표의 값 중 빠진 것이 있어요. 이때는 오류가 나지 않아요. |

## 제한과 자주 묻는 질문

**맞는 순간에 화면을 잠깐 정지시키고 싶어요.**
`step()`이 돌려주는 시간으로 화면 애니메이션을 진행하세요. 멈춘 동안에는 0을 돌려줘서 화면이 정지해요. 게임 규칙에는 이 시간을 쓰지 마세요. 쓰면 `game-core` 리플레이 결과가 달라져요.

**더 오래 멈출 수 있나요?**
한 번에 최대 250밀리초, 1초 동안 합쳐서 약 360밀리초예요. 더 길면 먹통이 된 것처럼 보여요.

**Phaser나 Three.js에서는 어떻게 쓰나요?**
`flash`와 `punch`에는 함수를 넘길 수 있어요. 받은 값을 객체에 적용하세요. 흔들림은 `shakeOffset()`으로 읽어 카메라 위치에 더하세요.

**나갈 때는 무엇을 해야 하나요?**
`destroy()`를 부르세요. 넘겨준 `sfx`와 `particles`는 따로 정리해야 해요.
