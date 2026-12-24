# 효과음 합성기

효과음을 코드로 만들어서 음원 파일이 필요 없어요. 클릭과 동전 소리부터 폭발까지 32가지가 들어 있어요. 글로 설명할 수도 있어서, 예를 들어 'wet slime hit by a wooden stick'(젖은 슬라임을 나무 막대기로 때리는 소리)이라고 쓰면 가장 가까운 내장 효과음을 고른 뒤 재질과 형용사에 맞춰 조절해요.

짧은 효과음만 만들어요. 배경 음악은 없고, 직접 가진 음원 파일도 재생할 수 없어요.

**언제 쓰나요**: 버튼, 타격, 득점 같은 짧은 효과음에 알맞아요. 음악, 목소리, 녹음한 소리가 필요하면 직접 가진 음원 파일을 쓰세요.

![sfx-synth로 만든 효과음 시험 페이지. 버튼마다 다른 효과음이 나요](media/cover.webp)

*sfx-synth로 만든 효과음 시험 페이지. 버튼마다 다른 효과음이 나요*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/sfx-synth --dir my-game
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
hearthroom component add community/sfx-synth --dir my-game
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
  const { createSfxSynth, describe } = await use('sfx-synth');
  const sfx = createSfxSynth();

  const sounds = {
    '동전': 'coin',
    '문 열기': 'door',
    '슬라임 때리기': describe('wet slime hit by a wooden stick'),
  };

  sdk.stage.open('full');
  for (const [label, sound] of Object.entries(sounds)) {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.cssText = 'min-height:44px;margin:8px';
    button.onclick = async () => {
      await sfx.unlock();
      sfx.play(sound);
    };
    sdk.stage.el().append(button);
  }
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. 브라우저는 플레이어가 화면을 누른 뒤에야 소리를 낼 수 있게 해요. 그래서 클릭 안에서 먼저 `await sfx.unlock()`을 실행하고 재생해요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 버튼 세 개가 있고, 누르면 각각 다른 효과음이 나요. 세 번째 소리는 글 설명으로 만든 거예요.

## API

### `createSfxSynth(options)`

옵션은 모두 생략할 수 있어요.

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `volume` | `0.8` | 음량이에요. 0~1. |
| `muted` | `false` | 처음부터 음소거할지 정해요. |
| `maxVoices` | `8` | 동시에 낼 수 있는 소리 수예요. 1~32. 넘으면 가장 오래된 소리가 서서히 꺼져요. |
| `audioContext`, `destination` | 자동 생성 | 직접 만든 오디오 시스템에 연결할 때만 필요해요. `audioContext`만 넘겨도 되고, `destination`을 넘길 때는 그것이 속한 `audioContext`도 함께 넘기세요. |

| 멤버 | 설명 |
|---|---|
| `await unlock()` | 브라우저가 소리를 낼 수 있게 해요. 플레이어가 클릭할 때 부르세요. |
| `play(sound, { volume, pitch, pan, vary, cooldownMs })` | 재생해요. `sound`는 이름이나 음색이에요. `pitch`는 음높이 배율, `pan`은 좌우 위치(-1~1), `vary`는 매번 조금씩 다르게 하는 정도(0~0.3), `cooldownMs`는 같은 소리가 연달아 겹치지 않게 해요. |
| `define(name, sound)` | 직접 만든 음색을 등록하고 나중에 이름으로 재생해요. |
| `setVolume(value)`, `setMuted(on)` | 음량 조절과 음소거예요. |
| `volume`, `muted`, `activeVoices` | 현재 음량, 음소거 여부, 재생 중인 소리 수예요. |
| `destroy()` | 사용을 끝내요. |

### 음색 만들기

아래 세 함수는 음색을 돌려줘요. `play()`나 `define()`에 넘기세요.

| 함수 | 설명 |
|---|---|
| `describe(text, seed?)` | 글로 설명해서 만들어요. 중국어와 영어를 지원해요. 같은 글은 매번 같은 결과가 나오고, `seed` 값을 더하면 다른 변화를 얻어요. |
| `preset(name, seed?)` | 내장 음색을 가져와요. `seed` 값을 더하면 조금 달라져요. |
| `mutate(sound, amount?, seed?)` | 음색을 살짝 바꿔요. `amount`는 0~1이고 기본은 0.15예요. |

### 내장 효과음

이름은 `PRESET_NAMES`에서도 가져올 수 있어요.

| 종류 | 이름 |
|---|---|
| 화면 조작 | `click`, `hover`, `confirm`, `cancel`, `error`, `alert`, `typewriter` |
| 전투 | `hit`, `crit`, `hurt`, `slash`, `laser`, `explosion`, `shield`, `whoosh` |
| 보상과 결말 | `coin`, `pickup`, `powerup`, `heal`, `unlock`, `levelUp`, `victory`, `gameover` |
| 동작과 사물 | `jump`, `step`, `splash`, `magic`, `door`, `cardFlip`, `diceRoll`, `stamp`, `gavel` |

## 오류 처리

| 메시지 또는 상황 | 원인과 해결 |
|---|---|
| `Unknown sound: …`, `Unknown preset: …` | 이름을 잘못 썼거나 `define()`으로 등록하지 않았어요. |
| `Invalid sound target` | `play()`에 이름도 음색도 아닌 값을 넘겼어요. |
| `Bad name`, `Bad patch`, `Bad layer` | `define()`에 넣은 이름이 비었거나 음색 형식이 잘못됐어요. |
| 소리가 안 나요 | `unlock()`을 하지 않았거나, 음소거했거나, 음량이 0이거나, 브라우저가 지원하지 않는 경우예요. 이때는 오류가 나지 않아요. |

## 제한과 자주 묻는 질문

**처음 눌렀을 때 소리가 안 나요.**
`unlock()`에는 시간이 조금 걸려요. 먼저 `await`로 기다린 다음 `play()` 함수를 부르세요.

**`describe`는 AI를 호출하나요?**
아니요. 플레이어의 기기에서 키워드를 비교하고, 포인트는 쓰지 않아요. 맞는 키워드가 하나도 없어도 소리는 나지만 설명과는 상관없는 소리예요.

**재생 중인 소리를 멈출 수 있나요?**
하나만 따로 멈출 수는 없어요. `setMuted(true)`로 전부 음소거할 수 있어요. 소리가 모두 짧아서 알아서 끝나요.

**게임 이벤트와는 어떻게 연결하나요?**
`game-core`를 쓴다면 `game.on('state:change', …)` 안에서 이벤트 이름에 따라 `play()` 함수를 부르세요. 화면 효과도 함께 내고 싶다면 `community/game-juice`에 넘기세요.
