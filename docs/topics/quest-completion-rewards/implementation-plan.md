# Implementation Plan: quest-completion-rewards

## Overview

캐릭터 문서에 완료한 임무 번호를 저장하고, 임무 물건 줍기(단일·`모두`)·교환 보상·몬스터 대화 주기를 원본대로 연다. 완료하면 `quest_exp` 경험치와 마법 영역 숙련을 한 번만 주고, 정보 화면이 진행 수를 보여 준다. 와이어는 이벤트 `quest:completed` 하나와 정보 결과 필드 `questProgress`를 더해 `PROTOCOL_VERSION`을 76 → 77로 올린다.

Story는 여섯이다. 저장 필드와 순수 규칙(1) → 와이어·클라이언트 표시·정보 줄(2) → 공용 확정 단계와 줍기(3) → 교환과 #395 정리(4) → 대화 주기와 실소켓 통합(5) → 기준 문서(6). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다. Story 2 뒤에는 이벤트를 보내는 곳이 아직 없고, Story 3·4 뒤에는 남은 갈래가 지금처럼 거부한다.

## Spec Reference

> Based on: `docs/topics/quest-completion-rewards/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #396

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호와 줄 수는 패거리 가입 브랜치(PR #410, PROTOCOL 76) 작업 트리에서 읽은 값이다. 착수 때 `MB`에서 다시 확인하고, 줄이 밀렸으면 같은 기준 텍스트를 따른다. 이 계획은 코드를 읽어서만 썼다. 빌드와 테스트는 돌리지 않았다.

### P-0 착수 조건과 도우미

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
added()   { git diff -U0 "$MB" -- "$@" | grep -E '^\+[^+]' ; }
removed() { git diff -U0 "$MB" -- "$@" | grep -E '^-[^-]' ; }
git show "$MB:packages/shared/src/protocol/version.ts" | grep -cE '^export const PROTOCOL_VERSION = 76$'   # 1, exit 0
git show "$MB:packages/shared/src/protocol/events.ts" | grep -c 'familyEvents.FAMILY_EVENT_SCHEMAS'         # 1, exit 0
```

- 둘째 확인이 0이면 PR #410이 아직 병합되지 않은 것이다. 시작하지 않고 보고한다.
- 첫째 확인만 다르면 #405가 먼저 병합된 것이다. 이 계획의 77을 "develop 값 + 1"로 읽는다(P-B).
- 새 파일은 만들자마자 `git add -N -- <path>`로 `git diff "$MB"`에 잡히게 한다.
- 로컬 기록은 `docs/_local/topics/quest-completion-rewards/`(git-ignored)에 둔다.

### P-L 줄 수 상한

- 기존 코드 파일은 800줄을 넘기지 않는다. 새 파일은 테스트를 포함해 400줄 미만이다.
- 첫 Story 전에 아래 파일의 `git show "$MB:<path>" | wc -l`을 `line-baseline.txt`에 남긴다. 각 Story 커밋 전 `wc -l <path>`가 기준 + N 이하인지 본다.

| 파일 | 실측 | N | Story |
|---|---|---|---|
| `packages/shared/src/protocol/events.ts` | 797 | +2 (799) | 2 |
| `packages/shared/src/protocol/index.ts` | 523 | +8 | 2 |
| `packages/shared/src/protocol/infoSheetEvents.ts` | 96 | +4 | 2 |
| `packages/shared/src/protocol/version.ts` | 123 | +5 | 2 |
| `packages/shared/src/schema/character.ts` | 234 | +8 | 1 |
| `packages/client/src/components/describeEvent.ts` | 760 | +3 | 2 |
| `packages/client/src/components/describeStatusSheet.ts` | 126 | +6 | 2 |
| `packages/client/src/components/combatLogFilter.ts` | 227 | +2 | 2 |
| `packages/client/src/transport/errorLifetime.ts` | 310 | +2 | 2 |
| `packages/server/src/world/markCharacterDirty.ts` | 268 | +5 | 1 |
| `packages/server/src/ws/handlers/infoSheetCommand.ts` | 187 | +3 | 2 |
| `packages/server/src/items/get.ts` | 162 | +20 | 3 |
| `packages/server/src/items/all.ts` | 238 | +20 | 3 |
| `packages/server/src/ws/handlers/get.ts` | 267 | +70 | 3 |
| `packages/server/src/ws/handlers/getAll.ts` | 168 | +60 | 3 |
| `packages/server/src/items/trade.ts` | 114 | +8 | 4 |
| `packages/server/src/ws/handlers/trade.ts` | 189 | +50 | 4 |
| `packages/server/src/ws/tradeDeps.ts` | 52 | +6 | 4 |
| `packages/server/src/talk/talkActions.ts` | 104 | +8 | 5 |
| `packages/server/src/ws/handlers/talk.ts` | 282 | +40 | 5 |
| `packages/server/src/ws/talkDeps.ts` | 79 | +4 | 5 |

테스트 파일도 800줄을 넘기지 않는다. 큰 파일은 `combatLogFilter.test.ts` 747, `markCharacterDirty.test.ts` 692, `handlers/get.test.ts` 625줄이다. 새 케이스는 새 테스트 파일에 쓰고, 기존 파일에는 P-T가 정한 수정만 한다.

### P-A 기존 줄 보존

- 공유 파일은 추가만 한다. `events.ts`·`protocol/index.ts`·`infoSheetEvents.ts`·`combatLogFilter.ts`·`errorLifetime.ts`·`describeEvent.ts`·`character.ts`와 전수 표 테스트 셋은 `git diff --numstat "$MB" -- <path>`의 둘째 열이 0이다.
- 삭제가 허용되는 공유 파일은 `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1, `tradeCommands.ts` 2 이하, `talkCommands.ts` 2 이하, `transport-protocol.md` 2다.
- 바꾼 줄과 새 줄만 prettier 형식(printWidth 100, 세미콜론 없음, 작은따옴표)으로 맞춘다. 기존 파일을 통째로 다시 포맷하지 않는다.

### P-F 동결

각 Story 커밋 전에 아래 명령이 exit 0이고 출력이 없다.

```bash
git diff --exit-code "$MB" -- \
  packages/shared/src/protocol/commands.ts \
  packages/server/src/ws/router.ts \
  packages/server/src/ws/commandRegistryDeps.ts \
  packages/server/src/ws/liveWorldWiring.ts \
  packages/server/src/ws/itemCommandDeps.ts \
  packages/server/src/ws/itemCommandDeps.test.ts \
  packages/server/src/ws/handlers/talkCast.ts \
  packages/server/src/ws/assembleDeathSeams.ts \
  packages/server/src/ws/handlers/take.ts \
  packages/server/src/ws/reconnectRevert.testutil.ts \
  packages/client/src/components/streamChannel.ts \
  packages/port data/world \
  docs/topics/quest-completion-rewards/spec.md
git diff --name-only "$MB" | grep -E '(^|/)monsterCast[^/]*\.ts$'   # 출력 0줄, exit 1
```

첫 Story 전에 위 경로가 모두 있는지 `git ls-tree -r --name-only "$MB" -- <path> | head -1`로 확인한다. 파일이 없으면 이름만 바로잡아 로컬 기록에 남긴다. develop을 병합한 뒤에는 `MB`를 다시 계산하므로 #405의 변경은 잡히지 않는다.

### P-G 공유 파일 삽입 자리

| 파일 | 기준 텍스트 (줄) | 이 토픽이 넣는 것 |
|---|---|---|
| `protocol/events.ts` | `import * as marriageEvents` (:62), `...marriageEvents.MARRIAGE_EVENT_SCHEMAS,` (:759) | 각 뒤 1줄: import, `...questEvents.QUEST_EVENT_SCHEMAS,` |
| `protocol/index.ts` | `familyEvents` export 블록 끝 (:460) | 뒤에 `questEvents` export 블록 |
| `protocol/version.ts` | 76 단락 끝 (:121), 값 (:123) | 빈 주석 줄과 77 단락, 값 교체 |
| `protocol/infoSheetEvents.ts` | `effects` (:90) | 뒤에 `questProgress` |
| `schema/character.ts` | `spouseName` (:231) | 뒤에 `completedQuests` |
| `combatLogFilter.ts` | `'marriage:said': false,` (:214) | 뒤 1행 `false` |
| `errorLifetime.ts` | `'marriage:said': false,` (:282) | 뒤 1행 `true` |
| `describeEvent.ts` | import `describeMarriageEvent` (:177), 분기 (:313-314) | 뒤 import 1줄, 분기 2줄 |

#405와 같은 자리에서 충돌하면 양쪽 줄을 모두 남긴다.

### P-T 깨질 가드와 기존 테스트 허용 목록

스펙 §3.9 표를 세 패키지에서 다시 찾아 확인했다. 아래 표가 기존 테스트를 고쳐도 되는 전체 목록이다. "추가" 표시는 스펙 표에 없던 파일이다.

| # | 파일:줄 | 비교하는 것 | 처리 | Story |
|---|---|---|---|---|
| G1 | `server/src/world/markCharacterDirty.test.ts:574` | `EXPECTED_KEYS` 정확 일치 | `'class',` 뒤 `'completedQuests',` 1행 | 1 |
| G2 | `shared/src/protocol/version.test.ts:5-6`, `index.test.ts:97` | 버전 숫자 | 이름과 단언 2줄, 단언 1줄 | 2 |
| G3 | `client/src/components/combatLogFilter.test.ts` `EXPECTED`(마지막 결혼 행 :172), `FIXTURES`(`'marriage:said'` :713) | 이벤트 전수(컴파일) | **두 곳에** 1행씩 | 2 |
| G4 | `client/src/transport/errorLifetime.test.ts:114` `CLEARING` | 이벤트 전수(:258-259) | `'marriage:result'` 뒤 1행 | 2 |
| G5 | `client/src/components/streamChannel.test.ts:123` `EXPECTED` | 이벤트 전수(컴파일) | `'marriage:notice'` 뒤 `'quest:completed': 'game',` 1행 | 2 |
| G6 | `shared/src/protocol/infoSheetEvents.test.ts:36`, `titleDescriptionEvents.test.ts:87` 부근 | 정보 결과 픽스처 | `questProgress: 0` | 2 |
| G7 | `server/src/ws/handlers/infoCommand.sheet.test.ts:199`·`:209` | 정보 결과 정확 비교 | `questProgress: 0` | 2 |
| G8 | `client/src/components/describeStatusSheet.test.ts:46`, `describeStatusSheet.title.test.ts:36` | 정보 결과 픽스처 | `questProgress: 0`. :100의 "없습니다" 줄은 그대로 통과한다 | 2 |
| G9 | `server/src/items/get.test.ts:328-331`, `get.object.test.ts:148-159`·`:323-327` | 임무 물건 `not-yet` | 입력 도우미에 `isQuestDone`, 임무 단언을 완료·미완료로 나눔 | 3 |
| G10 | `server/src/items/all.test.ts:306-332` | `not-yet`만이면 `empty` 등 세 케이스 | 같음. `type 15`로 `not-yet` 뜻을 유지 | 3 |
| G11 | `server/src/ws/handlers/get.rejections.test.ts:159-165` | 임무 거부 문구 | 완료한 인물 시드와 원문 | 3 |
| G12 | `server/src/ws/handlers/getAll.test.ts:193-202`·`:219-220` | 임무 물건 건너뜀 | 완료 시드면 무거움 안내, `not-yet` 행은 `type 15`로 | 3 |
| G13 추가 | `server/src/ws/handlers/get.testutil.ts:126`, `get.all.test.ts:41`, `get.invisibility.test.ts:54` | `GetHandlerDeps` 리터럴(컴파일) | 새 필수 의존 2개 | 3 |
| G14 | `server/src/ws/monsterInventoryDrop.integration.test.ts:498-541` | 임무 물건 두 케이스 거부 | 줍기 성공으로 바꾸고 안 쓰는 `NOT_YET`(:292)과 import 제거 | 3 |
| G15 | `shared/src/protocol/tradeWire.test.ts:46` | 거부 문구 | 원문 1줄(키 목록 :72-82는 그대로) | 4 |
| G16 | `server/src/ws/tradeDeps.test.ts:19-57` | 의존 키 목록 | 참조 단언 2줄, 키 2행, :38 이름에서 "캐릭터 마킹" 제거 | 4 |
| G17 | `server/src/items/trade.test.ts:200-210`과 `judgeTrade` 호출부 | 임무 보상 거부 | 입력에 `isQuestDone`, 완료·미완료로 나눔 | 4 |
| G18 추가 | `server/src/items/trade.property.test.ts:147` | `judgeTrade` 입력(컴파일) | `isQuestDone` 1개 | 4 |
| G19 | `server/src/ws/handlers/trade.testutil.ts:110`, `trade.test.ts:137-139` | 의존 리터럴, 임무 거부 | 의존 2개, 완료한 인물 시드 | 4 |
| G20 추가 | `server/src/ws/handlers/trade.property.test.ts:28`·`:95-101` | 5번 임무 보상이 섞이고 마지막 이벤트가 `item:traded`여야 함 | `runScenario`의 인물에 `completedQuests: [5]`. 보존 법칙은 그대로 둔다 | 4 |
| G21 | `server/src/ws/tradeLiveWorld.integration.test.ts:240-243` | 임무 보상 거부 뒤 캐릭터 저장 대기 없음(:255) | A의 시드에 `completedQuests: [5]`. 단언은 그대로 | 4 |
| G22 | `server/src/items/trade.realData.test.ts:29`·`:65` | #395 정리 | 스펙 G5대로 | 4 |
| G23 | `shared/src/protocol/talkCommands.test.ts:89` | 거부 문구 | 원문 1줄 | 5 |
| G24 | `server/src/ws/talkDeps.test.ts:23-85` | 의존 키 목록 | 참조 단언 1줄, 키 1행 | 5 |
| G25 | `server/src/talk/talkActions.test.ts:198-232`, `talkActions.property.test.ts:50-73` | 임무 거부 | 입력에 `isQuestDone`, 참조 구현에 완료 여부 | 5 |
| G26 | `server/src/ws/handlers/talk.testutil.ts:121`, `talk.actions.test.ts:145-162` | 의존 리터럴, 임무 거부 | 의존 1개, 완료한 인물(6번) 시드 | 5 |
| G27 추가 | `server/src/ws/handlers/talk.cast.test.ts:80` | `TalkHandlerDeps` 리터럴(컴파일) | 의존 1개 | 5 |
| G28 추가 | `server/src/ws/handlers/talk.property.test.ts:40`·`:66` | 5번 임무 물건이 섞이고 이벤트가 2개여야 함 | `setupTalk` 인물에 `completedQuests: [5]` | 5 |
| G29 | `server/src/ws/talkLiveWorld.integration.test.ts:276-283` | 임무 거부 뒤 캐릭터 저장 대기 없음(:308) | A의 시드에 `completedQuests: [5]`. 단언은 그대로 | 5 |

**고치지 않고 통과해야 하는 가드**

- `reconnectRevert.testutil.ts:123` `SNAPSHOT_KEYS`: 시드에 새 필드를 넣지 않는다.
- `itemCommandDeps.test.ts:146`: 줍기 의존은 이미 있는 두 인스턴스를 타입에 더할 뿐이라 조립 키가 같다.
- `infoSheetLiveWorld.integration.test.ts:188`: `toMatchObject`라 새 필드가 있어도 통과한다.
- `infoCommand.titleDescription.test.ts`, `client`의 `describeTalkEvent.test.ts:108-110`(상수 참조), `talk.realData.test.ts:123`, `itemCommandMarkOrder.test.ts`, `handlers/get.test.ts`.
- 버리기·넣기·주기·태우기·훔치기·사망 드롭의 임무 테스트.

첫 Story 전에 아래를 `MB`에서 다시 돌려 `guard-grep.txt`에 남긴다. 위 표에 없는 파일이 새로 나오면 P-X를 따른다.

```bash
grep -rnE '(EXPECTED_KEYS|SNAPSHOT_KEYS)\b' packages --include='*.ts'
grep -rnE "Object\.keys\([^)]*\)\.sort\(\)" packages --include='*.test.ts'
grep -rnE "'marriage:(said|result|notice)'" packages/client/src --include='*.test.ts' --include='*.test.tsx'
grep -rnE ': (GetHandlerDeps|TradeHandlerDeps|TalkHandlerDeps) = \{' packages/server/src --include='*.ts'
grep -rnE 'questnum: [1-9]|questnum: fc\.' packages/server/src --include='*.test.ts' --include='*.testutil.ts'
grep -rnE 'realmProficiency' packages --include='*.test.ts' --include='*.test.tsx'
grep -rnE '아직 (주울|교환할|받을) 수 없는' packages --include='*.ts' --include='*.tsx'
```

### P-X 계획 밖 변경

- P-T 표 밖의 기존 테스트가 **컴파일만** 깨지고 이 토픽의 필수 입력·의존 한 줄로 풀리면, 그 한 줄만 더하고 커밋 본문이 아닌 로컬 기록에 남긴다.
- 단언이 깨지면 고치지 않는다. 구현이 원인인지 먼저 보고, 구현으로 풀리지 않으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.
- P-F 파일을 고쳐야 하거나 P-L을 넘으면 같은 방식으로 멈춘다.

### P-V 검증 명령

각 Story 커밋 전 아래 다섯이 모두 exit 0이다. 실 Mongo 통합 테스트가 포함된다.

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
```

- `deps:check`는 순환을 막는다. `getAll.ts`와 `questCommit.ts`는 `get.ts`·`itemCommandDeps.ts`를 타입으로도 import하지 않고, `questCommit.ts`는 필요한 의존을 구조적 타입으로 적는다. `router.ts`는 `import type`으로만 참조한다.
- `pnpm knip`은 `--no-exit-code`라 출력으로 본다. 앞 Story의 export는 뒤 Story가 쓰므로 Story 5부터 판정한다.

### P-B PROTOCOL과 병행 토픽 (#405 `recall-and-uncurse-spells`)

나중에 병합하는 쪽이 번호를 다시 매긴다. Story 경계마다 `git fetch origin` 뒤 `git log --oneline HEAD..origin/develop`을 본다. 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`을 하고, 충돌을 정리해 병합 커밋을 만든 다음 `MB`와 P-L 기준값을 다시 잰다. develop의 PROTOCOL이 이미 77이면 이 토픽을 develop 값 + 1로 바꾼다. 고칠 곳은 다음뿐이다.

- `version.ts`: 값과 이 토픽 단락의 번호. 먼저 병합된 쪽의 단락은 그대로 둔다.
- `version.test.ts`: 이름과 단언 2줄. `index.test.ts`: 단언 1줄.
- `docs/specs/transport-protocol.md`: :31의 값. 기존 "직전 bump" 행은 **맨 앞 단어만** "그 전 bump"로 바꾸고, 이 토픽의 새 "직전 bump" 행을 그 위에 둔다. 아래쪽 변경 이력 목록은 기존 줄을 보존하고 이 토픽 줄을 `75→76`(:908)과 상대 토픽 줄 뒤, 곧 맨 끝에 둔다.

문서는 Story 6에서 고치므로 그 전 병합에서는 코드 세 파일만 맞춘다. 병합 뒤 `events.ts`가 800줄을 넘으면, 나중 병합 쪽이 `MAIL_EVENT_SCHEMAS` 선례대로 한 모듈의 낱개 스키마 행을 묶음 하나로 바꾼다. 이 정리는 판별 union의 구성원을 바꾸지 않는 별도 커밋으로 둔다.

Story 6과 그 뒤 재번호에서 아래가 모두 exit 0이다.

```bash
F=docs/specs/transport-protocol.md
[ "$(grep -cE '^- (직전|그 전) bump' "$F")" -eq "$(( $(git show "$MB:$F" | grep -cE '^- (직전|그 전) bump') + 1 ))" ]
[ "$(grep -cE '^- 직전 bump' "$F")" -eq 1 ]
[ "$(grep -E '^- (직전|그 전) bump' "$F" | sed -n 2p)" = "$(git show "$MB:$F" | grep -E '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')" ]
```

### P-M 커밋

- `git add -- <path> …`로 경로를 지정한다. `git add -A`·`git add .`·`git commit -a`는 쓰지 않는다.
- 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.
- 커밋 전 `git diff --cached --name-only`에 이 Story의 파일과 추적 토픽 폴더의 진행 표시만 있는지 본다.

## 스펙과 달라진 점

| # | 스펙 | 계획 | 이유 |
|---|---|---|---|
| C1 | §3.11 Story 7개, 정보 줄은 ⑥ | 6개. 정보 줄은 와이어와 함께 Story 2 | `questProgress`가 필수라 스키마만 더하면 서버 `buildInfoSheetResult`가 타입 검사에서 깨진다 |
| C2 | ③ 단일 줍기, ④ `모두` 줍기 | 한 Story | 둘이 `judgeFloorItem`을 같이 써서, 나누면 임시 동작이 필요하다 |
| C3 | §3.11 ② 와이어에서 문구 교체로 읽힘 | 문구는 갈래를 여는 Story 4·5에서 교체 | 먼저 바꾸면 완료하지 않은 사람이 "이미 완수했습니다"를 본다 |
| C4 | §3.1 표에 없음 | `handlers/getMessages.ts`, `protocol/index.ts`, `protocol/version.ts`, `client`의 `combatLogFilter.ts`·`errorLifetime.ts`·`describeEvent.ts`도 변경 | 거부 문구 표가 결과 종류의 `Record`이고, 재수출·버전·전수 표가 필요하다 |
| C5 | §3.9 가드 표 | G13·G18·G20·G27·G28의 7개 파일 추가 | 의존 리터럴 4곳과, 임무 물건을 생성하는 property 테스트 3곳이 빠져 있다 |
| C6 | §3.9 통합 테스트 세 개 "임무 물건이 이제 들어온다" | 줍기는 성공으로 바꾸고, 교환·대화는 완료한 인물로 시드해 거부를 유지 | 두 테스트는 뒤에서 캐릭터 저장 대기가 없음을 함께 본다. 완료 흐름은 새 통합 테스트가 맡는다 |
| C7 | §3.6 `streamChannel.ts` | 소스는 바꾸지 않고 테스트 표만 1행 | 기본값이 게임 채널이다 |
| C8 | §3.5 "세 문장" | 대화는 두 문장 | 1.1.1의 Q4 원문이 둘이다 |
| C9 | §3.4 언급 없음 | 변환에 실패한 임무 물건과 같은 번호의 다른 물건은 그 회차에 "무거움"으로 건너뛴다 | 순수 판정이 변환보다 앞선다. 기록되지 않으므로 다시 주우면 된다 |
| C10 | G5·§3.9: 위조품 테스트의 `findTradeSlot([objnum], …)` 단언(:65)을 중복으로 보고 지운다 | 그 단언은 남기고 `slice(0, 5)` 단언을 지운다 | 중복이 아니다. 원하는 아이템 22종 가운데 `slice(0, 5)`는 앞 5종만 보며, 이 테스트가 지키려는 별칭 없는 832 지룡의 이빨·863 용사의 증표는 거기 없다 |
| C11 | G5: 몬스터 소지품을 펼쳐도 결과가 같다고 봄 | 종류가 템플릿과 다른 물건의 기대값을 용의 팔찌 1개에서 4개로 고친다 | 방 3511 천룡의 소지품에 방 3419 쓰레기통의 것과 같은 type 5 용의 팔찌가 3개 있다. 자기 칸과 일치하지 않는 물건은 여전히 0건이다 |
| C12 | P-T: `describeTalkEvent.test.ts:108-110`은 상수 참조라 고치지 않는다 | :111의 거부 문구만 원문으로 바꾼다 | :111은 옛 문구를 문자열로 적었다. D10의 문구 교체 때문에 깨지며 구현으로는 풀 수 없다 |

## Story List

### [x] Story 1: 완료 기록 필드와 경험치 표, 순수 규칙

- **Type**: tdd
- **Goal**: 완료한 임무 번호를 캐릭터 문서에 저장할 수 있게 하고, 완료·진행 판정을 순수 함수로 만든다(G1, G3의 계산, 스펙 §3.2, D1·D4·D9).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the quest table and pure rules
    - 새 `packages/server/src/quest/questExp.test.ts`: 길이 128, 1~20번은 `global.c:110-127`의 값(120, 500, 1000, 1000, 5000, 8000, 10000, 20000, 50000, 80000, 100000, 200000, 500000, 800000, 2500, 2500, 2500, 5, 5, 5)을 테스트에 따로 적어 대조, 21~128번은 125.
    - 새 `quests.test.ts`: 정렬과 중복 없음, 영역 네 칸의 `floor(경험치/9)`, 입력 불변, 이미 완료면 던짐, 127·128·129번 경계, 진행 수의 중간 빈칸(`[1,2,4]` → 2, `[2]` → 0, 키 없음 → 0, 1~128 전부 → 128).
    - 새 `quests.property.test.ts`: 임의 순서로 완료해도 경험치 합이 번호 집합의 합과 같고, 기록은 오름차순이며 중복이 없다.
    - 새 `quests.realData.test.ts`: `data/world/objects.json`에서 `questnum > 0`인 템플릿이 스펙 §1.1.3의 12개와 정확히 같다(11번은 606·607, 9번 없음).
  - [x] T1.2 — Add the quest experience table and pure functions
    - 새 `questExp.ts`: 0번 칸이 1번 임무인 `readonly number[]`와 원본 줄 주석.
    - 새 `quests.ts`: `isQuestCompleted(character, questnum)`, `completeQuest(character, questnum): { character, experience }`, `questProgress(character)`. 숙련 제수 9와 상한 128은 이름 있는 상수로 둔다.
  - [x] T1.3 — Add completedQuests to the character schema and snapshot copy
    - `character.ts` `spouseName` 뒤에 `completedQuests: z.array(z.int().min(1).max(128)).max(128).optional()`. backfill과 `schemaVersion`은 바꾸지 않는다.
    - `markCharacterDirty.ts` `snapshotCharacter`의 `aliases` 복사(:205-206) 뒤에 같은 방식으로 배열을 복사하고, 머리 주석 목록에 이름을 더한다.
    - G1을 고친다. 새 `packages/server/src/world/markCharacterDirty.quests.test.ts`: 스냅샷 배열이 라이브 배열과 다른 참조이고 값이 같으며, 키가 없으면 스냅샷에도 없다.
    - 새 `packages/shared/src/schema/character.quests.test.ts`: 키 없음·빈 배열·1·128 통과, 0·129·소수·129개 거부, 순서가 어긋난 배열 통과(D1).
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/quest src/world/markCharacterDirty.quests.test.ts src/world/markCharacterDirty.test.ts` exit 0
  - [x] `pnpm --filter shared exec vitest run src/schema/character.quests.test.ts` exit 0
  - [x] 스키마 버전 보존: `git diff --exit-code "$MB" -- packages/server/src/repo packages/server/src/ws/reconnectRevert.testutil.ts` exit 0
  - [x] `git diff --numstat "$MB" -- packages/shared/src/schema/character.ts`의 삭제 열이 0
  - [x] P-L·P-F·P-T(G1만) 통과
- **Done**: ef860ce00f4b3252bb45beb5e45b5168cbf654ac
- **Commit**: `feat(server): 임무 완료 기록 필드와 경험치 규칙을 더한다`
  ```
  캐릭터 문서에 선택 필드 completedQuests를 더하고, 원본 quest_exp 표와
  완료·진행 판정을 순수 함수로 옮긴다. 완료하면 경험치와 마법 영역 숙련이
  오르고, 같은 번호는 두 번 완료할 수 없다. 아직 이 규칙을 쓰는 명령은 없다.

  Refs #396
  ```

### [x] Story 2: 임무 완료 이벤트와 정보 화면 임무 줄

- **Type**: tdd
- **Goal**: `quest:completed` 이벤트와 정보 결과의 `questProgress`를 와이어에 더하고 클라이언트가 원문으로 그린다(G4, 스펙 §3.5·§3.6, D11·D12).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the quest event, text, and info field
    - 새 `packages/shared/src/protocol/questEvents.test.ts`: `source` 넷 통과, 모르는 `source`·음수·소수·여분 키 거부, `serverEventSchema` 통과, `QUEST_TEXT` 네 갈래를 스펙 §1.1.1 원문과 문자 단위로 대조. `N를`·`N 을`·`N 를`과 `임무 달성!` 뒤 공백 둘을 그대로 본다.
    - 새 `packages/shared/src/protocol/infoSheetEvents.quest.test.ts`: `questProgress` 0·128 통과, 누락·-1·129 거부.
    - 새 `packages/client/src/components/describeQuestEvent.test.ts`: 네 갈래가 한 행 문구가 되고, `describeEvent`를 거쳐도 같다.
    - 새 `packages/client/src/components/describeStatusSheet.quest.test.ts`: 0이면 `당신은 현재 달성한 임무가 없습니다.`, 3이면 `당신은 현재 임무 3까지 달성하였습니다.`
    - 새 `packages/server/src/ws/handlers/infoCommand.quest.test.ts`: `[1,2,4]`인 인물의 정보 결과가 `questProgress: 2`.
  - [x] T2.2 — Add questEvents and register it in the server event union
    - 새 `packages/shared/src/protocol/questEvents.ts`(120줄 미만): `questCompletedEventSchema`(`z.strictObject`), `QUEST_EVENT_SCHEMAS`, `QUEST_TEXT: Record<source, (experience: number) => readonly string[]>`. 문장마다 원본 줄 번호를 적는다.
    - `events.ts` 2줄, `protocol/index.ts` export 블록(P-G).
  - [x] T2.3 — Bump the protocol version and add its history paragraph
    - `version.ts` 값 77과 단락("77 — quest-completion-rewards: 이벤트 quest:completed와 info:result{action:'info'}의 필수 questProgress. 병합 직전 develop 값 + 1이다."). G2를 고친다.
  - [x] T2.4 — Fill questProgress on the server and render it in the client
    - `infoSheetEvents.ts` `effects` 뒤에 `questProgress: z.int().min(0).max(128)`. `infoSheetCommand.ts` :155 뒤에 `questProgress: questProgress(character),`.
    - `describeStatusSheet.ts`의 `QUEST_LINE` 상수(:60-62)를 진행 수를 받는 함수로 바꾸고 :124에서 쓴다.
    - G6·G7·G8 픽스처를 고친다.
  - [x] T2.5 — Classify quest:completed in the client exhaustive tables
    - 새 `describeQuestEvent.ts`: `QUEST_TEXT[event.source](event.experience).join(' ')`. `describeEvent.ts`는 위임 3줄만.
    - `combatLogFilter.ts` `false`, `errorLifetime.ts` `true`. G3은 `EXPECTED`와 `FIXTURES` 두 곳, G4·G5는 한 곳이다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -cE '^export const PROTOCOL_VERSION = 77$' packages/shared/src/protocol/version.ts` 출력 1, exit 0
  - [x] `grep -c 'toBe(77)' packages/shared/src/protocol/version.test.ts`와 `grep -c 'toBe(77)' packages/shared/src/protocol/index.test.ts`가 각각 1
  - [x] 버전 이력 보존: `removed packages/shared/src/protocol/version.ts` 출력이 `-export const PROTOCOL_VERSION = 76` 한 줄뿐
  - [x] `wc -l < packages/shared/src/protocol/events.ts` 출력이 800 이하(#405가 없으면 799)
  - [x] 전수 표 두 곳: `added packages/client/src/components/combatLogFilter.test.ts | grep -c "'quest:completed'"` 출력이 2 이상
  - [x] 거부 문구 보존: `git diff --exit-code "$MB" -- packages/shared/src/protocol/tradeCommands.ts packages/shared/src/protocol/talkCommands.ts` exit 0
  - [x] P-A의 추가 전용 파일이 모두 삭제 0
  - [x] P-L·P-F·P-T(G2~G8만) 통과
- **Done**: 9b50ce47d8e1b2828d1f6a732f2cefb7f2ae722f
- **Commit**: `feat(shared): 임무 완료 이벤트와 정보 화면의 임무 진행 수를 더한다`
  ```
  본인에게만 가는 quest:completed 이벤트와 원문 문구 표를 더하고, 정보
  결과에 1번부터 이어서 완료한 개수를 싣는다. 정보 화면은 고정 문구 대신
  이 값을 그린다. 필수 필드가 늘어 프로토콜 버전을 77로 올린다.

  Refs #396
  ```

### [x] Story 3: 임무 물건 줍기와 공용 확정 단계

- **Type**: tdd
- **Goal**: 임무 물건을 단일·`모두` 줍기로 처음 얻을 때 기록과 보상을 함께 확정하고, 이미 완료한 임무 물건은 원본대로 거부한다(G2의 Q1·Q2, G3, 스펙 §3.3·§3.4, D5~D8).
- **Tasks**:
  - [x] T3.1 — Write failing tests for pickup judgement and the commit step
    - 새 `packages/server/src/items/get.quest.test.ts`: 미완료면 `object`/`money`, 완료면 `quest-done`. 무게 초과이면서 완료면 `too-heavy`(8행 먼저), `type 15`이면서 임무면 `not-yet`(7행 먼저), 금화는 완료이면서 금액 위반이면 `quest-done`, 미완료이면서 금액 위반이면 `overflow`, 129번은 거부.
    - 새 `items/all.quest.test.ts`: 같은 번호 둘이면 첫째만 줍고 `tooHeavy: true`, 완료 항목만이면 `all-failed`, 다른 번호 둘은 모두 줍기, 임무 금화 둘, 입력 불변.
    - 새 `ws/handlers/questCommit.test.ts`: 표시 순서가 register → 물건 → 캐릭터 꼬리 이동 → 삭제 → 전투상태 재조립, 등록된 전투상태의 체력·도력이 문서에 실림, 전투상태가 없으면 문서 값 유지, 영역 증가가 재조립한 전투상태에 반영, 재조립이 던져도 라이브와 저장 표시는 끝나 있음.
    - 새 `ws/handlers/get.quest.test.ts`와 `getAll.quest.test.ts`: 스펙 §3.4의 이벤트 순서를 정확히 비교하고, 다시 주우면 거부, 거부 때 상태·표시 0회, 관찰자 통지는 일반 물건과 같음, 변환 실패가 섞이면 그 번호는 기록되지 않음, 스탯 이벤트는 회차에 한 번.
  - [x] T3.2 — Accept quest completion state in the floor item judgement
    - `items/get.ts`: `GetInput`에 `isQuestDone: (questnum: number) => boolean`, `GetOutcome`·`FloorItemJudgement`에 `quest-done`. `judgeFloorItem`은 금화 분기에서 금액 범위보다 먼저, 일반 물건은 무게·개수(:144) 뒤에 완료를 본다. 임무 물건 여부는 `questnum > 0`이다. 머리 주석 9행을 고친다.
    - `items/all.ts`: `judgeGetAll`이 이번 회차에 고른 번호를 누적하고 `quest-done`을 `tooHeavy`로 센다. `not-yet`은 지금처럼 안내 없이 건너뛴다. 주석 :43·:47을 고친다.
    - `handlers/getMessages.ts`: `'quest-done': '당신은 그것을 주울수 없습니다. 이미 당신은 임무를 완수하였습니다..'`
  - [x] T3.3 — Add the shared quest commit module
    - 새 `ws/handlers/questCommit.ts`(200줄 미만). 의존은 구조적 타입(`liveRegistry.register`, `combatRegistry`, `markObjectDirty`, `markCharacterDirtyRelocating`, 선택 `markObjectDeleted`).
    - `prepareQuestCompletion(deps, character, questnums, now)`: 상태를 바꾸지 않고 새 문서, 완료별 경험치, `character:stats`를 돌려준다. 전투상태가 있으면 `applyVitals`를 먼저 적용한다.
    - `commitQuestCompletion(deps, { live, character, inventory, addedDocs, deletedIds }, now)`: 스펙 §3.3의 2(등록)·3·4단계. 바닥 제거는 호출자가 바로 앞에서 한다.
    - `questCompletedEvents(source, completions)`.
  - [x] T3.4 — Open quest pickup in the get and get-all handlers
    - `handlers/get.ts`: `GetHandlerDeps`에 `combatRegistry`와 `markCharacterDirtyRelocating` 타입을 더한다. `resolveGet`에 `isQuestDone`을 넘기고, `pickUpObject`·`pickUpMoney`가 `now`를 받아 임무 물건일 때만 공용 단계를 쓴다. 소유 문서 검증 같은 실패 가능한 일은 바닥 제거보다 앞에 둔다. #222 D5 주석(:176)을 고친다.
    - `handlers/getAll.ts`: `GetAllDeps`에 같은 둘을 더하고, 실제로 줍는 항목의 번호만 완료로 기록한다. 임무 물건이 없는 회차는 기존 경로와 표시 순서를 그대로 쓴다.
    - G9~G14를 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/items/get.quest.test.ts src/items/all.quest.test.ts src/ws/handlers/questCommit.test.ts src/ws/handlers/get.quest.test.ts src/ws/handlers/getAll.quest.test.ts` exit 0
  - [x] 동기 구간: `grep -nE '^[^/*]*\b(async|await)\b' packages/server/src/ws/handlers/questCommit.ts packages/server/src/ws/handlers/get.ts packages/server/src/ws/handlers/getAll.ts` 출력 0줄, exit 1
  - [x] 순환 방지: `grep -nE "from '(\./get|\.\./itemCommandDeps)\.js'" packages/server/src/ws/handlers/questCommit.ts packages/server/src/ws/handlers/getAll.ts` 출력 0줄, exit 1
  - [x] 일반 물건 흐름 보존: `git diff --exit-code "$MB" -- packages/server/src/ws/handlers/get.test.ts packages/server/src/ws/itemCommandMarkOrder.test.ts` exit 0이고 두 테스트가 통과한다
  - [x] `type > 14`의 `not-yet` 보존: `get.object.test.ts`의 "7행 type > 14" 케이스가 단언 변경 없이 통과한다
  - [x] P-L·P-F·P-T(G9~G14만) 통과
- **Done**: 7720fb63e91e1aa58e8694cc694548540f316258
- **Commit**: `feat(server): 임무 물건을 주우면 완료를 기록하고 보상을 준다`
  ```
  임무 물건 줍기를 원본대로 연다. 처음 주우면 경험치와 마법 영역 숙련을
  받고, 이미 완료한 임무면 거부한다. 모두 줍기는 같은 번호의 둘째 물건을
  무거운 물건처럼 건너뛴다. 새 물건을 캐릭터보다 먼저 저장 표시해 중단되어도
  물건을 잃지 않게 한다.

  Refs #396
  ```

### [x] Story 4: 교환 임무 보상과 실데이터 검사 정리

- **Type**: tdd
- **Goal**: 임무 보상 교환을 열어 네 교환처의 보상을 한 번씩 받게 하고, #395 리뷰가 남긴 실데이터 검사를 정리한다(G2의 Q3, G5, 스펙 §3.4).
- **Tasks**:
  - [x] T4.1 — Write failing tests for quest rewards in trade
    - 새 `packages/server/src/ws/handlers/trade.quest.test.ts`: 이벤트 순서 `inventory:removed` → `inventory:added` → `item:traded` → `quest:completed` → `character:stats`, 호출 순서 register → 보상 → 캐릭터 → 내놓은 물건 삭제, 완료했으면 거부하고 내놓은 물건·상태·표시 불변, 전투 중 체력 유지, 보상 변환 실패면 기록 없음, 관찰자 통지 불변.
    - 새 `items/trade.quest.realData.test.ts`: 방 292·5013·5028·6182의 네 교환처가 미완료면 보상 334·606·607·585를 내고 완료면 `quest-reward`. 606으로 11번을 완료하면 607도 거부.
  - [x] T4.2 — Pass quest completion state into judgeTrade
    - `items/trade.ts`: `TradeInput`에 `isQuestDone`, :112를 `questnum > 0`이고 완료했을 때만 거부로 바꾼다. 음수 번호는 임무가 아니다. 주석 :18을 고친다.
  - [x] T4.3 — Commit the quest completion in the trade handler
    - `handlers/trade.ts`: 임무 보상일 때만 공용 단계를 쓴다. 일반 교환은 캐릭터를 저장 표시하지 않는다. 주석 :38-39를 "임무 보상일 때만"으로 고친다.
    - `tradeDeps.ts`: `combatRegistry`(시전 의존)와 `markCharacterDirtyRelocating`(아이템 의존)을 참조로 싣고 주석을 고친다. `TradeItemDeps`를 넓혀도 `TalkItemDeps`의 `Pick` 목록은 이 Story에서 바꾸지 않는다.
    - `tradeCommands.ts` `questReward`를 `당신은 이미 임무를 완수했습니다.`로 바꾼다. G15~G21을 고친다.
  - [x] T4.4 — Flatten monster inventories in the trade real-data test
    - `trade.realData.test.ts` :29가 `room.creatures[].inventory`도 펼치게 하고, 위조품 테스트의 `slice(0, 5)` 단언을 지운다(C10). :52의 기대값 `['용의 팔찌']`가 달라지면 기대값을 바로 고치지 말고, 새로 잡힌 물건을 확인해 보고한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/trade.quest.test.ts src/items/trade.quest.realData.test.ts src/items/trade.realData.test.ts src/ws/tradeDeps.test.ts` exit 0
  - [x] `grep -cF '당신은 이미 임무를 완수했습니다.' packages/shared/src/protocol/tradeCommands.ts` 출력 1, exit 0
  - [x] `grep -rn '아직 교환할 수 없는 물건입니다' packages --include='*.ts' --include='*.tsx'` 출력 0줄, exit 1
  - [x] G5(C10): `grep -cF 'findTradeSlot([objnum], forged' packages/server/src/items/trade.realData.test.ts` 출력 1, `grep -nF 'slice(0, 5), forged' packages/server/src/items/trade.realData.test.ts` 출력 0줄, exit 1. `grep -cF '.inventory' packages/server/src/items/trade.realData.test.ts` 출력 1 이상
  - [x] 일반 교환 보존: `trade.property.test.ts`의 `expectConserved` 본문이 바뀌지 않고(`removed packages/server/src/ws/handlers/trade.property.test.ts | grep -F 'expect('` 출력 0줄, exit 1) 통과한다
  - [x] P-L·P-F·P-T(G15~G22만) 통과
- **Done**: caeee6d725fd6034bdd0ca39b9c080fd5ef5bd70
- **Commit**: `feat(server): 임무 보상 교환을 열고 완료를 기록한다`
  ```
  교역 몬스터의 임무 보상을 원본대로 한 번만 받게 한다. 보상, 캐릭터,
  내놓은 물건 순서로 저장 표시하고, 이미 완료한 임무면 내놓은 물건을
  그대로 둔다. 실데이터 교환 검사는 몬스터 소지품까지 펼치고,
  앞 다섯 종만 보던 위조품 단언을 없앤다.

  Refs #396
  ```

### [x] Story 5: 대화 임무 보상과 실소켓 통합 확인

- **Type**: tdd
- **Goal**: 몬스터 대화로 임무 물건을 받는 갈래를 열고, 저장과 재접속을 거쳐도 보상이 다시 나오지 않음을 실소켓으로 확인한다(G1, G2의 Q4, 스펙 §3.4·§3.9).
- **Tasks**:
  - [x] T5.1 — Write failing tests for quest items given by talk
    - 새 `packages/server/src/ws/handlers/talk.quest.test.ts`: 이벤트 순서 `inventory:added` → `talk:replied` → `quest:completed` → `character:stats`, 완료했으면 `giveRefused{reason:'questItem'}`이고 상태·표시 불변, 무게 초과가 임무 거부보다 먼저, 인챈트 굴림 횟수는 완료 여부와 무관, 관찰자는 완료를 듣지 않음.
    - 새 `talk/talk.quest.realData.test.ts`: 백학도인 337(6번)과 흑검성주 346(8번)이 미완료면 `give`, 완료면 `quest-item`.
  - [x] T5.2 — Open the quest item branch in talk
    - `talk/talkActions.ts`: `GiveInput`에 `isQuestDone`, :102를 완료했을 때만 거부로 바꾸고 주석 :93을 고친다.
    - `handlers/talk.ts`: `give`(:124-150)만 바꾼다. 임무 물건이면 공용 단계를 쓰고 추가 이벤트는 `trailing`에 싣는다.
    - `talkDeps.ts`: `TalkItemDeps`에 `markCharacterDirtyRelocating` 하나만 더한다. `combatRegistry`는 이미 있다.
    - `talkCommands.ts` `questItem`을 `당신은 그것을 가질 수 없습니다. 당신은 이미 이 임무를 달성했습니다.`로 바꾼다. G23~G29를 고친다.
  - [x] T5.3 — Verify completion survives save and reconnect over real sockets
    - 새 `packages/server/src/ws/questLiveWorld.integration.test.ts`(400줄 미만). `tradeLiveWorld.integration.test.ts`의 하네스와 시드 방식을 따른다.
    - 임무 보상 교환 → 경험치와 완료 이벤트 확인 → 연결 종료와 저장 → `characters` 문서의 `completedQuests` 확인 → 같은 Mongo로 새 앱을 띄워 재접속 → 같은 번호의 보상 교환 거부. 재접속 뒤 교환할 재료가 남도록 재료를 둘 시드한다.
    - 대화 주기와 줍기를 한 번씩 하고, 정보 명령의 `questProgress`가 기록과 맞는지 본다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/talk.quest.test.ts src/talk/talk.quest.realData.test.ts src/ws/questLiveWorld.integration.test.ts src/ws/talkDeps.test.ts` exit 0이고 건너뛴 테스트가 없다
  - [x] `grep -rnE '아직 받을 수 없는 물건입니다' packages --include='*.ts' --include='*.tsx'` 출력 0줄, exit 1
  - [x] `grep -cF '당신은 이미 이 임무를 달성했습니다.' packages/shared/src/protocol/talkCommands.ts` 출력 1, exit 0
  - [x] 병행 토픽 파일 보존: `git diff --exit-code "$MB" -- packages/server/src/ws/handlers/talkCast.ts` exit 0
  - [x] 일반 주기 보존: `removed packages/server/src/ws/handlers/talk.property.test.ts | grep -F 'expect('` 출력 0줄, exit 1
  - [x] `pnpm knip | grep -E 'src/quest/|questCommit|questEvents|describeQuestEvent'` 출력 0줄, exit 1
  - [x] P-L·P-F·P-T(G23~G29만) 통과
- **Done**: d7c1b67baf4ba493f81b25b66425ba86e0912a8c
- **Commit**: `feat(server): 대화로 받는 임무 물건을 열고 완료를 기록한다`
  ```
  키워드 대화의 임무 물건 주기를 원본대로 한 번만 허용한다. 교환 완료가
  저장과 재접속 뒤에도 남아 같은 보상을 다시 받을 수 없는지 실소켓으로
  확인하고, 대화와 줍기 완료도 한 번씩 확인한다.

  Refs #396
  ```

### [ ] Story 6: 임무 기준 문서

- **Type**: config
- **Goal**: 임무 규칙과 결정을 기준 문서로 옮기고, 임무를 막아 두었다고 적은 기존 문서를 현재 동작에 맞춘다(스펙 §3.10).
- **Tasks**:
  - [ ] T6.1 — Add docs/specs/quests.md
    - 스펙 §1.1의 갈래·금지·데이터 표, §3.2~§3.5의 규칙, §3.7의 알려진 차이, §4의 결정, 되돌리는 절차를 옮긴다. 처치 임무와 무기 숙련이 후속임을 적고, C9도 알려진 한계로 적는다.
  - [ ] T6.2 — Update item, talk, info, and economy documents
    - `item-trade.md`(:3·:37·:39·:139·:151·:159), `items-equipment.md`(:206·:216·:224·:233·:312), `monster-talk.md`(:3·:58·:274·:286·:303), `info-commands.md`(:322·:326·:391), `economy.md`(:129)의 임무 거부 서술을 고치고 `quests.md`로 연결한다. 결정 행은 지우지 않고 새 결정으로 대체됐음을 적는다.
  - [ ] T6.3 — Update persistence, save policy, and glossary
    - `persistence.md` `spouseName` 행(:52) 뒤에 `completedQuests` 행. 되돌릴 때 실행할 `$unset`을 적는다.
    - `save-policy.md` 마킹 순서 표: 교환 행(:245)에 임무 보상일 때의 순서를 더하고, 임무 물건 줍기와 대화 주기 행을 더한다.
    - `glossary.md`에 임무와 임무 물건 행.
  - [ ] T6.4 — Record the protocol bump in transport-protocol.md
    - :31 값, "직전 bump" 새 행, 옛 직전 행의 맨 앞 단어, 변경 이력 끝의 `76→77` 줄(P-B). 이벤트 목록과 `info:result` 서술이 있으면 새 이벤트와 필드를 더한다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] P-B 세 줄 검사가 모두 exit 0이고, `grep -c 'PROTOCOL_VERSION = 77' docs/specs/transport-protocol.md` 출력 1
  - [ ] 이력 보존: `git diff --numstat "$MB" -- docs/specs/transport-protocol.md`의 삭제 열이 2 이하
  - [ ] `test -f docs/specs/quests.md` exit 0
  - [ ] `grep -lF 'quests.md' docs/specs/item-trade.md docs/specs/items-equipment.md docs/specs/monster-talk.md docs/specs/info-commands.md docs/specs/economy.md docs/specs/persistence.md docs/specs/save-policy.md` 출력 7줄, exit 0
  - [ ] `grep -cF 'completedQuests' docs/specs/persistence.md` 출력 1 이상, `grep -cE '^\| .*임무 물건' docs/glossary.md` 출력 1 이상
  - [ ] 코드 불변: `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 임무 완료와 보상 기준 문서를 추가한다`
  ```
  임무 물건의 획득 갈래, 경험치, 저장 순서와 결정을 quests.md에 모으고,
  교환·줍기·대화·정보 문서가 이 문서를 가리키게 한다. 저장 필드와 마킹
  순서, 용어, 프로토콜 77의 변경 이력도 더한다.

  Refs #396
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| #405가 먼저 병합되어 `events.ts`가 800줄을 넘는다 | P-B의 묶음 정리를 별도 커밋으로 한다 |
| 전투 중 완료할 때 체력이 옛 값으로 되돌아간다 | 준비 단계에서 현재 체력·도력을 얹고 `questCommit.test.ts`가 고정한다 |
| 저장 도중 멈춰 보상을 한 번 더 받을 수 있다 | 유실보다 복제를 고르는 스펙 D5를 따르고 기준 문서에 적는다 |
| 몬스터 소지품을 펼친 뒤 실데이터 기대값이 달라진다 | T4.4대로 새로 잡힌 물건을 먼저 확인한다 |

## Overall Acceptance Criteria

- [ ] G1: `questLiveWorld.integration.test.ts`에서 완료 기록이 저장되고 재접속 뒤 같은 보상이 거부된다
- [ ] G2: Q1~Q4의 판정 순서·문구·이벤트 순서 테스트가 통과한다
- [ ] G3: 경험치 표 128칸과 영역 증가, 같은 응답의 스탯 이벤트가 확인된다
- [ ] G4: 정보 화면이 진행 수를 원문으로 그린다
- [ ] G5: 실데이터 교환 검사가 몬스터 소지품을 펼치고 중복 단언이 없다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
