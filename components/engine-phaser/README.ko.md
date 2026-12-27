# Phaser 2D 엔진

Phaser 4로 전체 화면 2D 게임 화면을 만들어요. Phaser를 게임 규칙에 연결해 줘서, 상태에 맞춰 그림을 그리면 플레이어의 터치가 명령이 돼요. 화면 크기 맞춤, 백그라운드로 가면 일시 정지, 휴대폰에서 첫 터치 뒤에 소리 내기, 나갈 때 정리하기는 이미 처리되어 있어요. Phaser 본체도 들어 있어서 따로 내려받지 않아도 돼요.

점수, 규칙, 저장은 `game-core`가 맡고, 이 컴포넌트는 화면만 그려요.

**언제 쓰나요**: 캐릭터 이동, 충돌, 애니메이션이 있는 2D 게임에 알맞아요. 글과 버튼만 있는 게임은 일반 웹 요소로 충분하고, 3D는 `community/engine-three`를 쓰세요.

![engine-phaser로 그린 작은 항구 게임](media/harbor-2d.webp)

*engine-phaser로 그린 작은 항구 게임*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/engine-phaser --dir my-game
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
hearthroom component add community/engine-phaser --dir my-game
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

새 카드에는 `game-core`가 이미 들어 있어서 따로 설치하지 않아도 돼요.

**3. `my-game/assets/game/main.mjs`를 만들고 이 코드를 붙여 넣으세요.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createPhaserAdapter } = await use('engine-phaser');
  const { default: Phaser } = await use('engine-phaser', 'dist/phaser.esm.min.js');

  const game = createGame({
    id: 'coin-demo',
    saveVersion: 1,
    initial: () => ({ coins: 0 }),
    commands: {
      collect: {
        description: 'Collect one coin',
        schema: { type: 'object', additionalProperties: false },
        apply(state) {
          state.coins += 1;
          return [{ type: 'coin:collected' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });

  const scene = {
    create(ctx) {
      const { width, height } = ctx.scene.scale;
      ctx.label = ctx.scene.add.text(20, 20, '', { fontSize: '24px', color: '#ffffff' });
      ctx.coin = ctx.scene.add.circle(width / 2, height / 2, 48, 0xf2c14e).setInteractive();
      ctx.coin.on('pointerdown', () => ctx.dispatch('collect', {}));
      ctx.label.setText('코인 ' + ctx.game.state.coins);
    },
    onEvents(ctx) {
      ctx.game.save.checkpoint();
      ctx.label.setText('코인 ' + ctx.game.state.coins);
      ctx.scene.tweens.add({ targets: ctx.coin, scale: 1.2, duration: 90, yoyo: true });
    },
  };

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="position:relative;height:100dvh"></div>';

  if (!(await game.save.restore())) game.save.startNew();
  const adapter = createPhaserAdapter({ Phaser, sdk, scene, config: { backgroundColor: '#1b2440' } });
  await adapter.mount(root.firstChild, game);
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. 두 번째 인수로 컴포넌트 안의 다른 파일을 지정해요. Phaser 본체는 `dist/phaser.esm.min.js`에 있어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 짙은 파란색 화면 가운데에 코인 하나가 있고, 왼쪽 위에 ‘코인 0’이 보여요. 코인을 누를 때마다 숫자가 1 늘고 코인이 통통 튀면서 한 번씩 저장돼요. 새로고침해도 숫자는 남아 있어요.

## API

### `createPhaserAdapter(options)`

| 옵션 | 필수 | 설명 |
|---|---|---|
| `Phaser` | 예 | `dist/phaser.esm.min.js`에서 불러온 Phaser예요. |
| `sdk` | 예 | 플랫폼 인터페이스예요. |
| `scene` | 예 | 직접 만드는 장면이에요. 아래 표를 보세요. |
| `config` | 아니요 | `backgroundColor`처럼 Phaser 설정에 더할 옵션이에요. 크기 조절 방식은 항상 컨테이너를 따라가요. |
| `returnEntry` | 아니요 | `false`를 넘기면 화면을 닫은 뒤의 ‘게임으로’ 버튼이 나오지 않아요. 기본값은 `true`예요. |

### 장면

| 함수 | 실행되는 때 |
|---|---|
| `create(ctx)` | 필수예요. `ctx.game.state`에 맞춰 그려요. |
| `preload(ctx)` | `create`보다 먼저 실행돼요. `ctx.load(key)`로 에셋을 불러오세요. |
| `onEvents(ctx, events)` | 명령이 끝난 뒤, 그 명령에서 생긴 이벤트를 받아요. |
| `update(ctx, time, delta)` | 매 프레임 실행돼요. 일시 정지 중에는 실행되지 않아요. |
| `rebuild(ctx, state)` | 저장을 불러오거나 되감은 뒤에 실행돼요. 작성하지 않으면 장면을 비우고 `create`를 다시 실행해요. |
| `snapshotTransient(ctx)`, `restoreTransient(ctx, data)` | 화면을 접었다가 다시 열 때, 게임 상태에 없는 효과를 유지해요. 자동으로 실행되지 않아요. 접기 전에 `adapter.snapshotTransient()`를 호출해 데이터를 받고, 다시 연 뒤에 `adapter.restoreTransient(data)`로 되돌려 놓으세요. |

`ctx`에는 `scene`(Phaser 장면), `Phaser`, `game`, `adapter`, `dispatch(name, args)`, `url(key)`, `load(key, kind?)`가 있어요.

### 반환되는 객체

| 멤버 | 설명 |
|---|---|
| `await mount(element, game)`, `unmount()` | 요소 안에서 시작하고, 치워요. 요소에는 높이가 있어야 해요. |
| `pause()`, `resume()` | 일시 정지하고, 다시 이어서 해요. |
| `resize()` | 바로 컨테이너 크기에 맞춰요. |
| `setMuted(on)` | 음소거해요. |

## 오류 처리

| 메시지 | 원인과 해결 |
|---|---|
| `createPhaserAdapter: Phaser is required` | `Phaser`를 넘기지 않았거나, 불러온 파일이 `dist/phaser.esm.min.js`가 아니에요. 불러온 결과의 `default`를 쓰세요. |
| `createPhaserAdapter: scene.create is required` | 장면에 `create` 함수가 없어요. |
| `engine-phaser: unsupported asset kind …` | `ctx.load`는 `image`, `audio`, `json`만 지원해요. 다른 파일은 `ctx.url(key)`로 URL을 받아 직접 불러오세요. |

이미지나 소리를 불러오지 못해도 게임은 멈추지 않아요. 장면의 `onEvents`가 `asset:error` 이벤트를 받아요.

**예전 카드를 업데이트할 때 `conflicting sources for game-core` 메시지가 나오면**: `hearthroom` 0.13.42 이하에서만 생겨요. `hearthroom`을 업데이트한 뒤 다시 실행하면 돼요. 실행하기 전까지는 카드가 바뀌지 않아 그대로 쓸 수 있어요.

```sh
hearthroom upgrade
hearthroom component update community/engine-phaser --dir my-game
```

## 제한과 자주 묻는 질문

**화면이 비어 있나요?**
화면을 담는 요소에 높이가 없어요. 예제에서는 `height:100dvh`로 페이지를 가득 채워요.

**장면에서 `game.state`를 직접 바꿔도 되나요?**
안 돼요. `ctx.dispatch`로 명령을 보내세요. 직접 바꾼 내용은 저장되지 않고 화면에도 알려지지 않아요.

**이미지는 어디에 두나요?**
`assets/` 아래에 두고 `hearthroom media manifest my-game`을 실행한 다음, 에셋 목록에 있는 이름으로 `ctx.load`를 호출하세요.

**직접 만든 닫기 버튼을 눌렀는데 게임이 뒤에서 계속 돌아가나요?**
`sdk.stage.close()`는 컴포넌트에 알려 주지 않아요. `community/game-barrier`의 `closeButton()`을 쓰세요.

**플레이어가 화면을 닫은 뒤에는 어떻게 다시 돌아오나요?**
입력창 위에 ‘게임으로’ 버튼이 나와요. 누르면 스테이지를 다시 열고 지금 상태로 장면을 다시 그리니 진행 상황은 그대로예요. 다른 대화로 바꾸면 엔진의 버튼은 사라져요. `community/game-barrier`를 쓰면 대화를 바꾼 뒤에도 해당 구성 요소의 버튼만 표시돼요. 카드에 직접 만든 입구가 있거나 스테이지가 닫힐 때 `adapter.unmount()`를 직접 호출한다면 `returnEntry: false`를 넘기세요. ‘게임으로’를 누르면 장면만 다시 만들어지고, `await adapter.mount()` 뒤의 코드는 다시 실행되지 않아요. 게임에 들어올 때마다 필요한 작업은 `scene.create`에 넣으세요.

**1.0에서 업데이트할 때 바꿀 것이 있나요?**
카드에 직접 만든 입구가 있다면 업데이트할 때 `returnEntry: false`를 추가하세요. 그러지 않으면 입구가 두 개 보여요. 다른 카드는 바꾸지 않아도 돼요.
