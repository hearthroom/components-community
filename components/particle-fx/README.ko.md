# 2D 파티클 효과

화면에 파티클을 뿌려요. 폭발, 색종이, 동전, 불꽃, 계속 내리는 눈 같은 것들이에요. 모양은 모두 코드로 그려서 이미지를 준비할 필요가 없어요.

투명한 캔버스에 그려서 클릭을 막지 않아요. 2D만 지원해서 3D 물체 뒤에 파티클을 둘 수는 없어요.

**언제 쓰나요**: 클리어 축하, 타격, 보물 획득, 눈 내리는 분위기 같은 연출에 알맞아요. 흔들림과 떠오르는 글자도 함께 내려면 `community/game-juice`와 같이 쓰세요.

![particle-fx로 색종이, 콤보, 동전, 눈을 함께 재생한 화면](media/cover.webp)

*particle-fx로 색종이, 콤보, 동전, 눈을 함께 재생한 화면*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/particle-fx --dir my-game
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
hearthroom component add community/particle-fx --dir my-game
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
  const { createParticleFx } = await use('particle-fx');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="height:60vh;background:#141a2c"></div>';
  const field = root.firstChild;

  const fx = createParticleFx({ container: field });
  fx.ambient('snow');
  field.onclick = (event) => {
    const box = field.getBoundingClientRect();
    fx.burst('confetti', event.clientX - box.left, event.clientY - box.top);
  };
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 어두운 영역에 눈이 계속 내려요. 아무 곳이나 누르면 그 자리에서 색종이가 터져 나와요.

## API

### `createParticleFx(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `container` | 필수 | 이 요소 위에 파티클을 그려요. 너비와 높이가 있어야 해요. |
| `maxParticles` | `360` | 동시에 보이는 최대 개수예요. 16~1200. |
| `dprCap` | `2` | 캔버스 해상도 상한이에요. 휴대폰에서 버벅이면 1로 설정하세요. |
| `reducedMotion` | `'auto'` | 플레이어가 동작 줄이기를 켜면 개수가 줄고 느려져요. |
| `autoLoop` | `true` | 애니메이션을 알아서 돌려요. `false`면 프레임마다 `step()` 함수를 불러야 해요. |
| `sfx` | 없음 | `community/sfx-synth`로 만든 객체예요. 터뜨릴 때 효과음도 함께 나요. |

| 멤버 | 설명 |
|---|---|
| `burst(name, x?, y?, options?)` | 한 번 터뜨려요. 위치는 컨테이너 왼쪽 위부터의 픽셀이고, 비우면 한가운데예요. |
| `ambient(name, { rate, colors, scale, speed })` | 계속 뿌리고 `{ stop() }` 객체를 돌려줘요. `rate`는 1초당 개수예요. |
| `step(밀리초)` | 한 프레임 진행해요. |
| `pause()`, `resume()` | 일시 정지와 재개예요. 정지 중에는 `step()`을 불러도 움직이지 않아요. |
| `clear()` | 화면의 파티클을 지워요. 계속 뿌리는 것은 `stop()`을 따로 불러야 해요. |
| `resize()`, `setSfx()`, `setReducedMotion()` | 크기를 다시 재거나 설정을 바꿔요. |
| `activeCount`, `maxParticles`, `reducedMotion` | 현재 개수, 상한, 동작 줄이기 여부예요. |
| `destroy()` | 없애요. |

한 번 터뜨리기: `spark`, `explosion`, `confetti`, `coinShower`, `comboBurst`, `smoke`, `hitRing`, `dust`, `heal`, `slash`, `hearts`, `snow`, `embers`, `trail`.

계속 뿌리기: `snow`, `embers`, `dust`, `bubbles`.

`burst` 옵션:

| 옵션 | 설명 |
|---|---|
| `count` | 파티클 개수예요. |
| `scale` | 크기 배율이에요. 0.25~4. |
| `speed` | 최고 속도이고 단위는 초당 픽셀이에요. 예를 들면 `400`이에요. 배율이 아니에요. |
| `angleDeg`, `spreadDeg` | 방향과 퍼지는 각도예요. 0은 오른쪽, -90은 위쪽이에요. |
| `gravity`, `drag`, `lifeMs` | 중력, 감속, 남아 있는 시간이에요. |
| `colors`, `shape`, `glyph` | 색, 모양, 뿌릴 글자예요. `glyph`는 모양이 `'glyph'`일 때만 써요. |
| `sfx` | `false`로 소리를 끄거나 다른 효과음 이름을 넣어요. |

`PARTICLE_PRESETS`, `PARTICLE_PRESET_NAMES`, `AMBIENT_PRESETS`, `AMBIENT_PRESET_NAMES`, `PARTICLE_SHAPES`, `PARTICLE_SFX_MAP`도 내보내요.

## 오류 처리

| 메시지 또는 상황 | 원인과 해결 |
|---|---|
| `createParticleFx requires a container element` | 컨테이너가 없어요. 먼저 페이지에 있는지 확인하세요. |
| `Unknown particle-fx preset: …` | `burst()`에 넣은 이름이 틀렸어요. |
| `Unknown ambient preset: …` | `ambient()`에 넣은 이름이 틀렸어요. |
| 아무것도 안 나타나요 | 컨테이너에 너비와 높이가 없거나 이미 `destroy()`를 불렀어요. 이때는 오류가 나지 않아요. |

## 제한과 자주 묻는 질문

**터뜨렸는데 거의 움직이지 않아요.**
`speed`는 초당 픽셀이라서 `1.5`를 넣으면 거의 제자리에 있어요. 빠르게 하려면 `400` 이상을 넣으세요.

**밝은 배경에서 잘 안 보여요.**
내장 색은 옅은 편이에요. `colors`로 더 진한 색을 넣으세요.

**베기 방향은 어떻게 바꾸나요?**
`slash`는 기본이 오른쪽 위예요. `angleDeg`로 바꾸세요.

**파티클이 너무 많으면 어떻게 되나요?**
상한을 넘으면 새 파티클이 가장 빨리 사라질 파티클의 자리를 차지해요.

**`game-juice`와 함께 쓸 때 주의할 점은요?**
파티클도 함께 멈추게 하려면 `autoLoop`를 `false`로 하고, 프레임마다 `fx.step(juice.step(밀리초))` 형태로 부르세요.
