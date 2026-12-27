# 캐릭터 행동 선택

아군과 적의 행동이나 이벤트 후보에 점수를 매기고 지시에 따라 다음 행동을 선택하세요. 오프라인에서도 재현할 수 있습니다.

**사용 시점**　아군을 구할지 거점을 지킬지 정하거나 이벤트를 고를 때 유용합니다. 순서가 고정돼 있다면 목록으로 충분합니다. 게임에서 상태를 저장하고 실행 전에 행동을 다시 확인하세요.

![거점 점령 예시에서 기동대 여덟 명의 목적지를 지정한 모습입니다.](media/cover.webp)

*거점 점령 예시에서 기동대 여덟 명의 목적지를 지정한 모습입니다.*

## 설치

```sh
hearthroom component add community/local-decision --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/local-decision@1.0.0/dist/index.mjs`

에셋 목록에서 설치 파일에 짧은 키를 지정하고 url에 전달하세요. 버전을 바꿀 때는 연결 경로만 바꾸면 됩니다.

## 최소 예시

선호도는 점수만 올립니다. 선택 범위를 제한하려면 allow를 사용하세요.

```js
export async function start({ manifest, url }) {
  const key = Object.keys(manifest.assets).find(k =>
    k.includes('/local-decision@') && k.endsWith('/dist/index.mjs'))
  const { pick } = await import(url(key))
  const actions = [
    { id: 'guard', legal: true, score: 5 },
    { id: 'aid', legal: true, score: 2 }
  ]
  const soft = pick(actions, { order: { prefer: { aid: 1 } } })
  const hard = pick(actions, { order: { allow: ['aid'] } })
  console.log(soft.id, hard.id) // guard aid
}
```

## API

| JS | 캐릭터 행동 선택 |
|---|---|
| `pick(actions, options)` | 가능한 행동의 ID 또는 null을 반환합니다. debug를 켜면 trace를 확인할 수 있습니다. |
| `step(state, {tick, actors}, options)` | 시뮬레이션 단계에 따라 순번을 돌리고 state를 저장합니다. 피격이나 명령 변경 시 wake를 지정하세요. |
| `resolvePlan(previous, request, reply, now)` | 정산이 끝나고 기한 내에 두 목록에 모두 있는 전략을 채택합니다. 그 외에는 유효한 이전 전략, 기본값, null 순으로 선택합니다. |

```js
const { step } = await use('local-decision')
const actions = [{id:'aid', legal:true, score:4, estimate:{score:5, expiresAt:12}}]
const actors = [{id:'ally', actions, wake:true}]
const {state, choices} = step(null, {tick:10, actors}, {seed:'team', interval:4, batchSize:2})
```

## FAQ

**명령이 충돌하면 어떻게 되나요?** allow에 포함된 유효한 행동만 선택합니다. 빈 목록이면 대기합니다.

**난이도는 어떻게 조절하나요?** interval을 늘리면 반응이 늦어집니다. mistake를 {chance:0.1, top:3, gap:1}로 설정하면 가끔 점수가 비슷한 다른 행동을 선택합니다. margin으로 잦은 변경을 줄입니다. 재생할 때는 시드와 입력 순서 및 단계를 맞추세요.

**소형 모델도 사용할 수 있나요?** scoreFn은 동기 함수입니다. Worker 또는 GPU에서 미리 계산한 estimate를 해당 행동에 넣으세요. 관측값이 바뀌면 버리고 expiresAt부터 원래 점수를 씁니다. 로컬 선택은 모델을 호출하지 않습니다. 선택 사항인 지휘관은 기존 context를 사용하며 크레딧이 차감될 수 있습니다.
