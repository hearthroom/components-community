# 레이어로 만드는 건물 정면

정면 그림으로 가게를 세우세요. 문을 열고 창에 불을 켜거나 지붕만 눈 덮인 모습으로 바꿀 수 있어요.

**언제 쓰나요?**　거리에서 보이는 가게나 실내 계산대에 어울립니다. 입장 여부는 카드가 정합니다. 건물 뒤로 돌아가려면 입체 모델을 쓰세요.

![레이어로 만드는 건물 정면](media/preview.webp)

*한 장의 원화로 만든 영업이 끝난 가게, 불을 켠 가게, 지붕에 눈이 쌓인 가게입니다.*

## 설치

```sh
hearthroom component add community/three-facade --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-facade@0.1.0/dist/index.mjs` → `facade`

에셋 목록에서 진입 파일의 키를 `facade`로, 그림의 키를 `wall`, `door`, `roof`로 지정하세요. 그림을 바꾸면 목록을 다시 만드세요. 장면의 Three.js r187과 조명을 사용합니다.

## 최소 예제

64 × 64 벽 그림에서 왼쪽으로부터 24픽셀, 위에서 32픽셀 떨어진 곳에 너비 16, 높이 32인 문을 오려 내세요. 문은 따로 저장하고 빈자리는 투명하게 두세요. 아래쪽 가운데가 땅에 닿으며 16픽셀이 한 칸입니다. 지붕은 뒤로 두 칸 가면서 높이가 세 칸에서 네 칸으로 올라갑니다. `ctx`를 받는 비동기 함수에서 만들고 반환값을 보관하세요.

```js
async function makeShop(ctx) {
  const { createFacade } = await import(ctx.url('facade'))
  const [wall, door, roof] = await Promise.all(
    ['wall', 'door', 'roof'].map(key => ctx.texture(key))
  )
  if (!ctx.active()) return
  const shop = createFacade(ctx.THREE, {
    canvas: [64, 64], anchor: [32, 64], p: 16,
    layers: [
      { id: 'wall', map: 'wall' },
      { id: 'door', map: 'door', rect: [24, 32, 40, 64],
        z: .02, closed: 'entry', hit: 'leaf' },
      { id: 'roof', map: 'roof', z: .2, hit: 'roof', cut: 'roof',
        slope: { front: 3, back: 4, depth: 2 } }
    ],
    sockets: [{ id: 'entry', at: [32, 64] }],
    hits: [{ id: 'entry', rect: [24, 32, 40, 64] }]
  }, { wall, door, roof })
  ctx.scene.add(shop.root)
  shop.apply({ open: { entry: true } })
  return shop
}
```

[examples/only.mjs](examples/only.mjs) · [AGENTS.md](AGENTS.md)

## API

| API | → |
|---|---|
| `createFacade(T, spec, textures)` | 잘라 낸 부분의 왼쪽, 위, 오른쪽, 아래 경계를 원화 기준으로 `rect`에 넣습니다. |
| `root · sockets[id]` | 건물을 장면에 추가합니다. 벽의 부착점에 간판을 걸 수 있습니다. |
| `apply({ open, lights, cut })` | 문과 덧창의 개폐, 창 밝기, 숨길 앞쪽 면을 지정합니다. |
| `hits · occluders` | 보이는 면을 선택합니다. `blocked(eye, foot, head, wasCut)`으로 시야를 확인하세요. |
| `replaceLayer(id, texture) · dispose()` | 그림 한 장만 교체합니다. 종료할 때 건물을 해제해도 원본은 남습니다. |

매번 전체 상태를 보내세요. 생략한 문과 덧창은 닫히고 불은 꺼지며 가려 둔 면은 다시 보입니다. 같은 상태를 여러 번 보내도 결과는 같습니다. 다시 만든 뒤 한 번 더 보내세요.

## 자주 묻는 질문

**유리창만 밝히려면요?**
벽에 `light: { id: "room", mask: "mask" }`를 넣고 같은 크기의 검은 그림에 유리 부분만 흰색으로 칠하세요. 이 그림을 마스크로 추가하고 `lights: { room: 1 }`을 보내세요.

**문 옆을 눌러도 반응해요.**
투명한 부분도 선택됩니다. `hits`에 출입구만 표시하고 `raycaster.intersectObjects(shop.hits, false)`의 첫 결과를 쓰세요. 건물을 교체하기 전에 문턱 위치와 지도의 발판을 확인하세요.

**옆에서도 볼 수 있나요?**
먼저 정면에서 좌우 10° 이내로 시험하세요. 레이어 간격에 따라 다릅니다. 뒷면 그림은 없습니다. 앞뒤 높이가 같으면 계산대 상판이 됩니다. 굽은 지붕의 `rows`는 AGENTS.md를 참고하세요.

**몇 번 그리나요?**
보이는 레이어마다 한 번, 단색 몸체를 더하면 한 번 더 그립니다. 예제에서 문을 닫으면 세 번, 열면 두 번입니다. 그림자는 별도입니다.
