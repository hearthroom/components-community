# Phaser 2D 게임 엔진

이 컴포넌트(`community/engine-phaser`)를 쓰면 널리 쓰이는 2D 웹 게임 엔진인 Phaser로 전체 화면 게임을 그릴 수 있어요. 점수, 규칙, 저장은 `community/game-core`가 맡고, Phaser는 현재 상태를 화면에 그리며 클릭을 조작 명령으로 바꾸는 역할만 담당해요. 화면 크기 조절, 백그라운드 일시 정지, 모바일 첫 탭 오디오 잠금 해제, 종료 시 정리까지 알아서 처리해 줘요.

패키지에는 Phaser 4.3.0 본체, 연동 래퍼, 바로 플레이할 수 있는 항구 예제 화면(`dist/templates/harbor.mjs`에서 `harborScene`과 항구 게임 정의를 내보냄, 자세한 내용은 `community/template-harbor` 참고)이 함께 들어 있어요.

**언제 쓰나요**: 스프라이트, 타일 맵, 가벼운 물리, 트윈 애니메이션이 있는 2D 게임에 잘 맞아요. 3D는 `community/engine-three`를 쓰세요. 버튼, 텍스트, 카드처럼 일반 웹 요소만으로 충분한 게임이라면 두 엔진 모두 필요 없어요.

![community/engine-phaser로 렌더링한 2D 항구 예제 화면](media/harbor-2d.webp)

*`community/engine-phaser`로 렌더링한 2D 항구 예제 화면*

## 설치

```sh
hearthroom component add community/engine-phaser --dir my-game
hearthroom media manifest my-game
```

설치하면 `community/game-core`도 자동으로 함께 들어가요. 파일은 `assets/components/community/engine-phaser@<버전>/` 아래에 놓여요. 에셋 매니페스트에서 `dist/phaser.esm.min.js`는 `engine/phaser`, `dist/index.mjs`는 `engine/adapter`처럼 짧은 키 이름으로 바꿔 두면 나중에 컴포넌트를 올려도 코드를 고치지 않아도 돼요.

## 최소 예제

```js
const Phaser = (await import(url('engine/phaser'))).default;
const { createPhaserAdapter } = await import(url('engine/adapter'));

const scene = {
  preload(ctx) { ctx.load('boat'); },              // 에셋 매니페스트의 키 이름
  create(ctx) {
    const { boat } = ctx.game.state;
    ctx.sprite = ctx.scene.add.image(boat.x * 64, boat.y * 64, 'boat');
    ctx.scene.input.on('pointerdown', (p) => ctx.dispatch('move', { x: p.x, y: p.y }));
  },
  onEvents(ctx, events) {
    for (const e of events) if (e.type === 'boat:moved') ctx.sprite.setPosition(e.x * 64, e.y * 64);
  },
};

sdk.stage.open('full');
const adapter = createPhaserAdapter({ Phaser, sdk, scene });
await adapter.mount(sdk.stage.el(), game);
```

`url(key)`는 카드의 에셋 매니페스트에서 URL을 찾는 함수이며, `game`은 `community/game-core`의 `createGame`으로 만든 인스턴스예요.

## API

### `createPhaserAdapter(options)`

씬 정의와 환경 SDK를 연결한 Phaser 컨트롤러를 만들어요.

| 매개변수 | 필수 | 설명 |
|---|---|---|
| `Phaser` | 예 | `engine/phaser`에서 불러온 Phaser 4 모듈 |
| `sdk` | 예 | 게임 환경에서 제공하는 SDK 객체 |
| `scene` | 예 | 씬 라이프사이클 콜백 객체(아래 표 참고) |
| `config` | 아니오 | `backgroundColor`, `scale.min`, `scale.max` 등 Phaser 설정에 합쳐질 옵션. 크기 조절은 컨테이너 맞춤 고정이며 이미지는 모두 CORS로 불러와요 |

### `scene` 콜백

| 함수 | 호출 시점 |
|---|---|
| `create(ctx)` | 필수. `ctx.game.state`에 맞춰 화면 오브젝트를 생성해요 |
| `preload(ctx)` | `create` 전에 실행. `ctx.load(key)`로 에셋을 예약해요 |
| `update(ctx, time, delta)` | 일시 정지 상태가 아닐 때 매 프레임 실행돼요 |
| `onEvents(ctx, events)` | 명령 실행으로 발생한 이벤트 목록을 받아요 |
| `rebuild(ctx, state)` | 불러오기, 되감기, 대화 전환 후 복원될 때 실행돼요. 생략하면 씬을 비우고 `create`를 다시 호출해요 |
| `snapshotTransient(ctx)`, `restoreTransient(ctx, data)` | 다시 마운트할 때 게임 상태 밖의 일시 연출을 유지해요 |

`ctx`에는 `scene`(Phaser 씬), `Phaser`, `game`, `adapter`, `dispatch(name, args)`(플레이어 명령 전송), `url(key)`, `load(key, kind?)`(매니페스트에서 이미지·오디오·JSON 불러오기)가 들어 있어요.

### 반환 객체 멤버

| 메서드 | 설명 |
|---|---|
| `mount(el, game)` | 지정한 컨테이너 요소 `el` 안에서 Phaser를 시작해요 |
| `unmount()` | Phaser를 종료하고 리소스를 정리해요 |
| `pause()`, `resume()` | 게임 루프와 오디오를 멈추거나 재개해요 |
| `resize()` | 캔버스 크기를 현재 컨테이너에 맞춰 즉시 조정해요 |
| `setMuted(on)` | 음소거를 전환해요 |

## 자주 묻는 질문

**씬 안에서 `game.state`를 직접 바꿔도 되나요?**
직접 바꾸지 말고 `ctx.dispatch(name, args)`로 명령을 보내세요. 상태를 직접 건드리면 리플레이 결과와 화면이 달라질 수 있어요.

**레이아웃이 바뀌었을 때 캔버스 크기는 어떻게 맞추나요?**
다음 턴 입력을 열기 전에 `adapter.resize()`를 호출하세요. Phaser의 `scale.refresh()`는 직접 호출하지 마세요.

**백그라운드 일시 정지, 오디오 잠금 해제, 종료 정리를 직접 짜야 하나요?**
아니요. 페이지가 숨겨지면 자동으로 일시 정지하고, 첫 탭에 오디오 잠금을 풀며, `stage:close`와 `dispose`를 받으면 자동으로 정리해요.

**직접 만든 닫기 버튼으로 닫았더니 정리가 안 돼요.**
`sdk.stage.close()`를 직접 호출하면 `stage:close` 이벤트가 전달되지 않아요. `community/game-barrier`의 닫기 버튼을 쓰면 정리까지 함께 처리돼요.

**스크립트와 이미지를 왜 모두 에셋 매니페스트로 불러오나요?**
매니페스트를 거치면 같은 카드가 사이트 보관소와 GitHub 호스팅 어느 쪽에서도 그대로 동작해요.
