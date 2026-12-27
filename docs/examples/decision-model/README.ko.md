[English](README.md) · [繁體中文](README.zh-Hant.md) · [简体中文](README.zh-Hans.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# 예시 여섯 개로 동료에게 누구부터 구할지 가르치기

구조를 기다리는 사람이 같아도 예시를 바꾸면 동료가 다른 사람을 고릅니다. 두 가지 특성을 쓰는 선형 모델로, 내 컴퓨터에서 훈련하고 실행할 때 플랫폼 포인트가 들지 않습니다. 후보를 나열할 수 있고 예시로 우선순위를 가르치고 싶을 때 알맞습니다. 언제나 거리만 본다면 규칙을 직접 쓰는 편이 간단합니다.

## 내 컴퓨터에서 두 가지 모두 시험하기

이 디렉터리를 복사하고 그 안에서 Node.js 22 이상으로 실행하세요. 패키지를 따로 설치할 필요는 없습니다. 아래 셸 명령은 표준 입력과 출력을 사용합니다. 예시를 덮어쓰지 않도록 훈련 결과를 새 파일에 저장하세요.

```sh
node train.mjs near.json > near-weights.json
node check.mjs < near-weights.json
# model near

node train.mjs urgent.json > urgent-weights.json
node check.mjs < urgent-weights.json
# model urgent

echo '{}' | node check.mjs
# rules near
```

[check.mjs](check.mjs)는 매번 같은 세 사람을 후보로 제시합니다. 첫 번째는 두 칸 떨어져 있고 위험도는 0.1입니다. 두 번째는 여덟 칸 떨어져 있고 위험도는 0.9입니다. 세 번째가 가장 가깝고 가장 위험하지만 길이 막혀 있습니다. 모델은 앞의 두 사람만 비교합니다. 마지막 실행에서는 잘못된 파일을 읽어 갈 수 있는 곳 중 가장 가까운 사람을 고릅니다.

## 내 예시로 다시 훈련하기

[near.json](near.json)을 복사하세요. 각 행에 거리(0~10칸), 위험도(0~1), 우선 구조 여부(1 또는 0)를 차례로 적습니다. 예를 들면 `[2, 0.9, 1]`입니다. 두 종류의 레이블을 모두 넣으세요. [urgent.json](urgent.json)처럼 거리를 고정하고 위험도만 바꿔 보세요. 새 파일 이름으로 훈련과 확인 명령을 다시 실행하세요.

[train.mjs](train.mjs)는 거리를 10으로 나눈 다음 두 집단의 평균 위치를 구합니다. 후보마다 ‘우선하지 않음’ 집단의 중심까지 거리의 제곱에서 ‘우선 구조’ 집단의 중심까지 거리의 제곱을 뺍니다. 차이가 가장 큰 사람부터 구합니다. 식을 전개하면 `w[0] × 거리 / 10 + w[1] × 위험도 + bias`가 됩니다. 두 중심이 같으면 훈련에 실패합니다. 이 모델은 ‘두 조건 중 정확히 하나만 충족할 때 선택’ 같은 비선형 선호는 배울 수 없습니다. 훈련에 쓰지 않은 상황에서 원래 규칙과 비교해 보세요.

## 내 게임에 연결하기

카드 에셋에는 [policy.mjs](policy.mjs)와 선택한 가중치 JSON만 넣으세요. 훈련 데이터와 Node 스크립트는 내 컴퓨터에 두고 다운로드할 수 있는 가중치는 공개 정보로 취급하세요. 에셋을 추가하거나 교체한 뒤에는 카드 디렉터리 밖에서 `hearthroom media manifest my-game`을 실행하세요. my-game을 카드 경로로 바꾸고 에셋 목록에서 키 이름을 확인하세요.

턴을 시작할 때 에셋 URL을 동기적으로 반환하는 함수 `url(key)`를 전달합니다. game-core를 쓴다면 `key => game.assets.url(key)`를 넘겨도 됩니다. `policyKey`와 `weightsKey`는 각각 모듈과 가중치의 에셋 키입니다. 선택 인수인 `signal`을 넘기면 나갈 때 AbortController로 다운로드를 취소할 수 있습니다.

```js
export async function prepare(url, policyKey, weightsKey, signal) {
  const { loadPolicy } = await import(url(policyKey))
  return loadPolicy(() => url(weightsKey), { signal })
}
```

```js
const policy = await prepare(url, policyKey, weightsKey, signal)
const next = policy.choose([
  { id: 'near',   legal: true, distance: 2, danger: 0.1 },
  { id: 'urgent', legal: true, distance: 8, danger: 0.9 }
])
```

- 턴마다 한 번만 불러오세요. `policy.source`는 `model` 또는 `rules`입니다. 게임에서 각 후보에게 비어 있지 않고 바뀌지 않는 고유 문자열 id를 부여하고 legal을 판정하세요. legal이 엄격히 true이고 특성이 범위 안에 있는 후보만 비교합니다. 동점이면 첫 번째 후보를, 후보가 없으면 null을 반환합니다. 나가거나 새 판을 시작하면 결과를 버리고 실행 직전에 여전히 허용되는 행동인지 확인하세요.
- 버전, 특성 순서, 숫자와 차원을 확인하고 정해진 세 입력의 점수를 훈련 시 직접 구한 제곱 거리의 차이와 대조합니다. 형식이나 채점 오류를 발견할 수 있지만 출처의 신뢰성이나 게임의 재미까지 검증할 수는 없습니다.
- 이 예시에서 가중치 파일의 최대 크기는 4 KiB이고 기본 다운로드 제한 시간은 1초입니다. 가중치 누락, 다운로드 실패, 취소, 시간 초과 또는 검산 불일치 시 가장 가까운 후보를 고르는 규칙으로 돌아갑니다. 모듈 자체는 정상적으로 로드되어야 합니다. 특성이나 단위를 바꿀 때는 훈련, 로딩, 검산을 함께 고치고 버전을 올리세요.
