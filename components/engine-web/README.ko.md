# 웹 게임 로더

카드에서 웹 게임을 실행하고 AI 응답과 저장 기능을 연결하세요.

**사용 시점** — 신뢰할 수 있는 JS 모듈에서 캔버스에 그리거나 DOM을 추가할 때 사용하세요. HTML 페이지는 시작 코드를 기본 내보내기 함수로 이동하세요. 상태는 게임 코어가 관리합니다.

![웹 게임 로더](media/cover.webp)

*Web / WASM · 웹 게임 로더*

## 설치

```sh
hearthroom component add community/engine-web --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/engine-web@0.1.0/`

## 최소 예제

collect 명령이 있는 게임에서 설치된 dist/index.mjs에 engine/web 키를 지정하세요.

```js
const { createWebAdapter } = await import(game.assets.url('engine/web'));
const adapter = createWebAdapter({ sdk, files: { entry: 'game/play.mjs' } });
sdk.stage.open('full');
if (!(await game.save.restore())) game.save.startNew();
await adapter.mount(sdk.stage.el(), game);
```

`assets/game/play.mjs`

```js
export default function ({ canvas, message, signal }) {
  const draw = () => {
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#2462ca';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'white';
    ctx.fillRect(canvas.width / 2 - 24, canvas.height / 2 - 24, 48, 48);
  };
  canvas.addEventListener('pointerdown', async () => {
    const move = await message({ type: 'dispatch', command: 'collect', args: {} });
    if (move.ok && !signal.aborted) await message({ type: 'checkpoint' });
  }, { signal });
  return { rebuild: draw, resize: draw, onEvents: draw };
}
```

## API

`createWebAdapter({sdk, files, loader?, options?})` → `mount(target, game)`, `resize()`, `pause()`, `resume()`, `unmount()`

| message(request) | Promise |
| --- | --- |
| `{type:'state'}` | `{state,turnNo}` |
| `{type:'dispatch',command,args}` | `{ok,error?,state,turnNo}` |
| `{type:'turn',steps:[{step:'aiCollect'}]}` | `{rows:[{step,status}],state,turnNo}` |
| `{type:'checkpoint'}`, `{type:'restore'}` | `{ok,reason?,state,turnNo}` |

## FAQ

**파일을 찾을 수 없나요?**

파일마다 키를 지정하세요. 자료실과 중계 서비스는 .mjs와 .wasm을 파일당 100 MiB까지 지원합니다.

**WASM 실행 방법은?**

files.wasm에 파일 키를 지정하고 로더에서 await ctx.instantiate(imports)를 호출하세요. 단일 스레드를 사용하세요.

**일시 정지하려면?**

반환 객체에 pause, resume, dispose를 구현해 애니메이션과 소리를 제어하세요.
