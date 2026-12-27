[English](README.md) · [繁體中文](README.zh-Hant.md) · [简体中文](README.zh-Hans.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# Hearthroom 커뮤니티 컴포넌트

[Hearthroom](https://sukisuki.ai)에서 카드를 만드는 모든 사람을 위한 부품 모음입니다. 채팅 속 주사위 굴림과 캐릭터 시트, 한 문장씩 넘기는 대화창, 캐릭터 그림과 장면 전환, 효과음, 저장, 2D·3D 게임 엔진 등이 준비되어 있습니다. 채팅 카드에도 게임 카드에도 쓸 수 있는 것이 있습니다. 부품 하나를 **컴포넌트**라고 부릅니다. 코드, 설명서, 버전 번호, 오픈 라이선스가 담긴 폴더이며, 카드에 추가하면 그 부분을 직접 만들지 않아도 됩니다.

컴포넌트는 커뮤니티와 제작자가 직접 관리하고, 무엇을 받아들이고 어떻게 만들지도 커뮤니티가 정합니다. Hearthroom은 컴포넌트를 배포하는 플랫폼을 제공합니다.

여기 있는 게임 코어와 엔진은 첫 버전일 뿐입니다. 개선해도 되고, 관리를 이어받아도 되고, 전혀 다른 것을 직접 만들어 배포해도 됩니다. 수정이나 문제 제보는 이 저장소에서 받습니다. [공식 소스](https://github.com/hearthroom/components)는 여기서 안정 버전을 가져가기만 하므로 이곳의 버전이 더 새로울 수 있습니다. 이미 컴포넌트를 쓰는 카드는 제작자가 업데이트하기 전까지 설치한 버전을 그대로 씁니다.

## 컴포넌트 사용하기

1. [컴포넌트 목록](https://sukisuki.ai/ko/components)에서 고릅니다. 하는 일과 사용법이 페이지마다 적혀 있습니다.
2. [Hearthroom CLI](https://github.com/hearthroom/cli#install)(명령줄 도구)를 설치합니다.
3. 카드 폴더에 추가합니다.

   ```sh
   hearthroom component add community/sfx-synth --dir my-card
   ```

4. 그 컴포넌트 README의 '최소 예제'대로 연결합니다. AI 도우미가 카드를 만든다면 `hearthroom component guide community/sfx-synth`를 실행하게 하세요. AI용 안내가 출력됩니다.

게임 속 동료가 스스로 판단하게 하려면 카드를 만드는 AI에게 [의사 결정 가이드](docs/decisions.ko.md)를 건네세요. 내 컴퓨터에서 [예시 여섯 개로 동료를 훈련](docs/examples/decision-model/README.ko.md)할 수도 있습니다.

## 저장소 둘러보기

컴포넌트 하나를 이해하려면 README, `AGENTS.md`, `src/` 순서로 읽으세요. 처음에는 다른 컴포넌트가 필요 없는 [sfx-synth](components/sfx-synth/README.ko.md)를 권합니다.

| 위치 | 내용 |
|---|---|
| `components/` | 컴포넌트별 폴더: 설명, 코드, 테스트, 이미지 |
| `cards/` | 카드 소스. [wolf6](cards/wolf6/README.md)는 완성된 늑대인간 게임입니다 |
| `contracts/` | `component.json` 등 데이터 파일의 형식 |
| `scripts/` | 테스트 실행, 배포, 늑대인간 캐릭터 팩 제작 |
| `templates/` | 아주 간단한 README 개요 |
| `test/` | 카드와 배포 스크립트의 테스트. 컴포넌트 테스트는 각 폴더 안에 있습니다 |
| `tools/` | 지도 데이터를 준비하는 보조 코드 |
| `hearthroom-source.json` | 이 저장소의 컴포넌트 목록. 직접 등록합니다 |
| `hearthroom-index.json` | 배포용 색인. CLI가 만들므로 직접 고치지 마세요 |

## 변경이 배포되기까지

1. **먼저 이야기하기**: 아이디어는 Discussions에서 나눕니다. 버그나 하기로 정한 작업은 이슈로 올립니다. 작은 수정이라면 건너뛰어도 됩니다.
2. **브랜치**: 자신의 fork에서 수정합니다.
3. **검사**: 먼저 내 컴퓨터에서 실행합니다. 풀 리퀘스트에서도 자동으로 다시 실행됩니다.
4. **동의**: 기존 컴포넌트라면 담당자의 동의를 받습니다. 새 컴포넌트는 커뮤니티 메인테이너가 라이선스와 안전성, README대로 작동하는지를 확인합니다.
5. **병합**: 커뮤니티 메인테이너가 승인하고 병합합니다. 병합이 곧 배포이며, 새 버전마다 자동으로 태그가 붙고 목록에 올라갑니다. 배포된 버전은 바꿀 수 없으므로, 나중에 고치려면 새 버전 번호가 필요합니다.

## 참여하기

작은 일부터 큰 일까지:

- 질문에 답하거나 [열려 있는 이슈](https://github.com/hearthroom/components-community/issues)에 아는 내용을 덧붙입니다.
- [문제를 알립니다](https://github.com/hearthroom/components-community/issues/new/choose).
- 설명의 오류나 번역을 고칩니다.
- 버그를 고치고 테스트를 추가합니다.
- 새 컴포넌트를 제안하고 직접 만듭니다.

절차는 [CONTRIBUTING.md](CONTRIBUTING.md)(영어)에 있습니다. [이슈 예시](docs/examples/issue.md)와 [풀 리퀘스트 예시](docs/examples/pull-request.md)도 참고하세요. AI 도우미는 [AGENTS.md](AGENTS.md)를 읽어야 합니다. 누가 무엇을 정하는지, 메인테이너가 되려면 어떻게 하는지는 [GOVERNANCE.md](GOVERNANCE.md)에 있습니다. 컴포넌트별 담당자와 이어받을 사람을 찾는 컴포넌트는 [OWNERS.md](OWNERS.md)에 있습니다.

## 이야기 나누는 곳

한국어로 써도 됩니다.

- **질문**: [Q&A](https://github.com/hearthroom/components-community/discussions/categories/q-a)
- **아이디어**: [Ideas](https://github.com/hearthroom/components-community/discussions/categories/ideas)
- **완성한 작품 소개**: [Show and tell](https://github.com/hearthroom/components-community/discussions/categories/show-and-tell)
- **채팅**: [Discord 채널](https://discord.com/channels/1547534113601224764/1585587095039377498)

참여할 때는 [행동 강령](CODE_OF_CONDUCT.md)을 지켜 주세요. 코드는 [MIT 라이선스](LICENSE)를 따르고, 함께 담긴 제3자 파일은 [NOTICE](NOTICE)에 적혀 있습니다.
