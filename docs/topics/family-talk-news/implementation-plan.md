# Implementation Plan: family-talk-news

## Overview

패거리말(`패거리말`·`]`)과 패거리공지(`패거리공지`, `a`·`d`), 접속 때 보이는 패거리 공지를 원본대로 연다. 와이어는 명령 셋과 이벤트 둘을 더하고 기존 이벤트 둘에 variant 셋을 더해 `PROTOCOL_VERSION`을 1 올린다. 공지는 새 컬렉션 `familyNews`에 저장한다.

Story는 여섯이다. 와이어와 클라이언트의 이벤트 처리(1) → 서버 패거리말(2) → 서버 공지(3) → 접속 공지와 실소켓 통합(4) → 입력란 동사(5) → 기준 문서(6). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다. Story 1 뒤에는 새 명령을 받는 서버 핸들러가 없지만 입력란도 아직 그 명령을 보내지 않는다. 사용자가 쓸 수 있게 되는 것은 Story 5부터다(접속 공지는 Story 4부터 동작하지만 그때는 저장된 공지가 없다).

## Spec Reference

> Based on: `docs/topics/family-talk-news/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #37 (에픽의 일부라 닫지 않는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호와 줄 수는 패거리 가입 브랜치(PR #410, PROTOCOL 76) 작업 트리에서 읽은 값이다. 착수 때 `MB`에서 다시 확인하고, 줄이 밀렸으면 같은 기준 텍스트를 따른다. `familyActor.ts`·`familyJoin.ts`·`familyLeave.ts`·`familyStore.ts`와 그 테스트는 PR #410 리뷰 수정으로 바뀌었으므로 함수 이름으로만 가리키고 "MB 실측"으로 적는다. 이 계획은 코드를 읽어서만 썼다. 빌드와 테스트는 돌리지 않았다.

### P-0 착수 조건과 도우미

셸을 새로 열 때마다 아래를 다시 실행한다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
BASE_PV=$(git show "$MB:packages/shared/src/protocol/version.ts" | sed -nE 's/^export const PROTOCOL_VERSION = ([0-9]+)$/\1/p')
PV=$((BASE_PV + 1))
added()   { git diff -U0 "$MB" -- "$@" | grep -E '^\+[^+]' ; }
removed() { git diff -U0 "$MB" -- "$@" | grep -E '^-[^-]' ; }
```

착수 조건은 다음 둘이다. 하나라도 다르면 PR #410이 병합되지 않은 것이므로 시작하지 않고 보고한다.

```bash
git show "$MB:packages/shared/src/protocol/events.ts" | grep -c 'familyEvents.FAMILY_EVENT_SCHEMAS'   # 1, exit 0
git cat-file -e "$MB:docs/specs/family-guild.md"                                                       # exit 0
```

- 이 계획에서 `PV`는 "MB의 값 + 1"이다. 76에서 시작하면 77이고, #405나 #396이 먼저 병합됐으면 그만큼 커진다. 숫자를 외워 적지 않는다.
- 새 파일은 만들자마자 `git add -N -- <path>`로 `git diff "$MB"`에 잡히게 한다.
- 로컬 기록은 `docs/_local/topics/family-talk-news/`(git-ignored)에 둔다.

### P-L 줄 수 상한

- 기존 코드 파일은 800줄을 넘기지 않는다. 새 파일은 테스트를 포함해 400줄 미만이다.
- 첫 Story 전에 아래 파일의 `git show "$MB:<path>" | wc -l`을 `line-baseline.txt`에 남긴다. 각 Story 커밋 전 `wc -l <path>`가 기준 + N 이하인지 본다. 표의 실측은 참고값이고 기준은 `MB`에서 잰 값이다.

| 파일 | 실측 | N | Story |
|---|---|---|---|
| `packages/shared/src/protocol/familyText.ts` | 171 | +45 | 1 |
| `packages/shared/src/protocol/familyCommands.ts` | 84 | +45 | 1 |
| `packages/shared/src/protocol/familyEvents.ts` | 117 | +40 | 1 |
| `packages/shared/src/protocol/index.ts` | 523 | +12 | 1 |
| `packages/shared/src/protocol/version.ts` | 123 | +5 | 1 |
| `packages/client/src/components/describeFamilyEvent.ts` | 156 | +25 | 1 |
| `packages/client/src/components/streamChannel.ts` | 100 | +5 | 1 |
| `packages/client/src/components/combatLogFilter.ts` | 227 | +2 | 1 |
| `packages/client/src/components/EventLog.tsx` | 113 | +1 | 1 |
| `packages/client/src/transport/errorLifetime.ts` | 310 | +2 | 1 |
| `packages/client/src/commandLine/composerFamily.ts` | 80 | +20 | 1 |
| `packages/server/src/ws/familyRegistration.ts` | 21 | +6 | 2·3 |
| `packages/server/src/ws/handlers/familyCommand.ts` | 124 | +1 | 2 |
| `packages/server/src/repo/familyRepository.ts` | 306 | +75 | 3 |
| `packages/server/src/family/familyStore.ts` | MB 실측 | +15 | 3 |
| `packages/server/src/family/fakeFamilyStore.testutil.ts` | MB 실측 | +35 | 3 |
| `packages/server/src/ws/familyEntryWiring.ts` | 45 | +30 | 4 |
| `packages/client/src/commandLine/interpretFamilyCommand.ts` | 76 | +45 | 5 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 193 | +2 | 5 |

테스트 파일도 800줄을 넘기지 않는다. 가장 큰 `combatLogFilter.test.ts`는 747줄이고 네 행을 더한다. `familyRules.test.ts`(395줄)에는 아무것도 더하지 않는다. 새 케이스는 새 테스트 파일에 쓰고, 기존 파일에는 P-T가 정한 수정만 한다.

### P-A 기존 줄 보존

- 공유 파일은 추가만 한다. `familyText.ts`·`familyCommands.ts`·`protocol/index.ts`·`combatLogFilter.ts`·`errorLifetime.ts`·`EventLog.tsx`와 `familyText.test.ts`·`familyWire.test.ts`·`combatLogFilter.test.ts`·`errorLifetime.test.ts`는 `git diff --numstat "$MB" -- <path>`의 둘째 열이 0이다.
- 삭제가 허용되는 공유 파일은 `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1, `streamChannel.ts` 1, `streamChannel.test.ts` 2, `App.channelFilter.test.tsx` 1, `ChannelFilter.test.tsx` 1, `e2e/channelFilter.spec.ts` 2, `transport-protocol.md` 2다.
- 바꾼 줄과 새 줄만 prettier 형식(printWidth 100, 세미콜론 없음, 작은따옴표)으로 맞춘다. 기존 파일을 통째로 다시 포맷하지 않는다.

### P-F 동결

각 Story 커밋 전에 아래 명령이 exit 0이고 출력이 없다.

```bash
git diff --exit-code "$MB" -- \
  packages/shared/src/protocol/commands.ts \
  packages/shared/src/protocol/events.ts \
  packages/server/src/index.ts \
  packages/server/src/ws/plugin.ts \
  packages/server/src/ws/router.ts \
  packages/server/src/ws/commandRegistryDeps.ts \
  packages/server/src/ws/liveWorldWiring.ts \
  packages/server/src/ws/familyDeps.ts \
  packages/server/src/world/moveGates.ts \
  packages/server/src/world/goGates.ts \
  packages/server/src/ops/familyCli.ts \
  packages/client/src/commandLine/composer.ts \
  packages/client/src/commandLine/composerMail.ts \
  packages/client/src/commandLine/oracleVerbTable.ts \
  packages/port data/world \
  docs/topics/family-talk-news/spec.md
```

첫 Story 전에 위 경로가 모두 있는지 `git ls-tree -r --name-only "$MB" -- <path> | head -1`로 확인한다. 파일이 없으면 이름만 바로잡아 로컬 기록에 남긴다. develop을 병합한 뒤에는 `MB`를 다시 계산하므로 병행 토픽의 변경은 잡히지 않는다.

### P-G 공유 파일 삽입 자리

| 파일 | 기준 텍스트 (줄) | 이 토픽이 넣는 것 |
|---|---|---|
| `protocol/familyText.ts` | 상수 블록 끝 (:22), 마지막 키 `busy` (:170) | 각 뒤에 상수 셋, 새 키 14개 |
| `protocol/familyCommands.ts` | `familyListCommandSchema` (:68-71), `FAMILY_COMMAND_SCHEMAS` 끝 (:84) | 뒤에 스키마 셋, 배열 끝에 셋 |
| `protocol/familyEvents.ts` | `familyComposingEventSchema` (:37-44), `resultSchema` (:46-57), `FAMILY_EVENT_SCHEMAS` 끝 (:117) | variant 하나, kind 둘, 배열 끝에 이벤트 둘 |
| `protocol/index.ts` | 패거리 export 블록 셋 (:433-460) | 각 블록 안에 새 이름 |
| `protocol/version.ts` | 마지막 단락 끝 (:121), 값 (:123) | 빈 주석 줄과 `PV` 단락, 값 교체 |
| `streamChannel.ts` | 채널 `group` (:19), `'group:said'` (:49), `case 'group:said'` (:75) | 각 뒤 1줄. 머리 주석 :1의 채널 수 10 → 11 |
| `combatLogFilter.ts` | `'family:listing': false,` (:210) | 뒤 2행 `false` |
| `errorLifetime.ts` | `'family:listing': true,` (:278) | 뒤 2행: said `false`, newsShown `true` |
| `EventLog.tsx` | `'family:notice'` (:64) | 뒤 1행 `'family:newsShown'` |

병행 토픽과 같은 자리에서 충돌하면 양쪽 줄을 모두 남긴다.

### P-T 깨질 가드와 기존 테스트 허용 목록

스펙 §3.9 표를 세 패키지에서 다시 찾아 확인했다. 아래 표가 기존 테스트와 테스트 도우미를 고쳐도 되는 전체 목록이다. "추가"는 스펙 표에 없던 자리다.

| # | 파일:줄 | 비교하는 것 | 처리 | Story |
|---|---|---|---|---|
| G1 | `shared/src/protocol/version.test.ts:5-6`, `index.test.ts:97` | 번호 | 이름·단언 2줄, 단언 1줄 | 1 |
| G2 | `shared/src/protocol/familyText.test.ts` `FIXED`(:21-66)·`FORMATTED`(:68-177) | 키 전체(:182) | 고정 문구 13개와 `said` 1개 | 1 |
| G3 | `shared/src/protocol/familyWire.test.ts` `COMMANDS`(:16-26)·`EVENTS`(:28-33) | 묶음 길이(:50) | 명령 셋, 이벤트 둘 | 1 |
| G4 추가 | `shared/src/protocol/familyCommands.test.ts:18-31` | `FAMILY_COMMAND_SCHEMAS`의 순서까지 정확 일치 | `CASES`에 셋, 이름의 "아홉" → "열둘" | 1 |
| G5 추가 | `shared/src/protocol/familyEvents.test.ts:36` | `composing({ step: 'news' })`를 **거부 예**로 쓴다 | 없는 단계 `'talk'`로 바꾼다 | 1 |
| G6 | `client/src/components/streamChannel.test.ts` `EXPECTED`(:29·:121 뒤), 목록(:259-271), `toBe(10)`(:280) | 이벤트 전수, 채널 목록과 수 | 2행, 채널 1개, 제목과 수 11 | 1 |
| G7 | `client/src/components/ChannelFilter.test.tsx:9` | `LABELS` | `패거리말` 1개 | 1 |
| G8 | `client/src/App.channelFilter.test.tsx:87` | `toHaveLength(10)` | 11 | 1 |
| G9 | `client/e2e/channelFilter.spec.ts:14`·`:28` | `CHANNEL_LABELS`, 단계 이름 "10개" | 라벨 1개, "11개" | 1 |
| G10 | `client/src/components/combatLogFilter.test.ts` `EXPECTED`(:169 뒤), `FIXTURES`(:707 뒤) | 이벤트 전수(컴파일) | **두 곳에** 2행씩 | 1 |
| G11 | `client/src/transport/errorLifetime.test.ts` `CLEARING`(:113 뒤)·`NON_CLEARING`(:177 뒤) | 이벤트 전수(:259·:263) | newsShown은 지움, said는 유지 | 1 |
| G12 | `client/src/components/EventLog.family.test.tsx:8-13` | 공백 보존 이벤트 표 | 1행 추가, 기존 단언 유지 | 1 |
| G13 추가 | `server/src/ws/router.family.test.ts:24-34`·`:47` | 명령 목록. `COMMANDS.slice(6)`이 조회 셋이라고 가정한다(:55에서 정확 비교) | 목록 끝에 추가하고 `slice(6, 9)`로 고친다. :55는 그대로 | 2·3 |
| G14 | `server/src/family/fakeFamilyStore.testutil.ts` `WRITE_METHODS`·`memoryFamilies` | 쓰기 메서드 전수 `Record`(컴파일) | 쓰기 둘, 메서드 셋, 공지 맵 | 3 |
| G15 | `server/src/ws/familyLiveWorld.testutil.ts:67` | 컬렉션 정리 목록 | `'familyNews'` | 4 |

**고치지 않고 통과해야 하는 가드**

- `composer.test.ts:286-287`(시작 표·갈래 표 키), `composerFamily.test.ts`, `interpretFamilyCommand.test.ts`, `interpretFamilyCommand.property.test.ts:61`(`REJECT_MESSAGES`가 `FAMILY_LOCAL_REJECT` 전체와 비교하므로 그 상수에 키를 더하지 않는다), `streamChannel.property.test.ts`, `streamChannel.group.test.ts`, `streamChannel.marriage.test.ts`.
- `familyEntryWiring.test.ts`, `familyDeps.test.ts`, `familyRepository.writes.test.ts:267-273`(`dissolveFamily` 반환값), `familyStore.test.ts`, `familyLane.integration.test.ts`, `familyLiveWorld.integration.test.ts`, 패거리 운영 CLI 테스트 전부.
- `helpCommandNo.crosscheck.test.ts`: 동사 표를 고치지 않으므로 그대로다.

첫 Story 전에 아래를 다시 돌려 `guard-grep.txt`에 남긴다. 위 표에 없는 정확 일치가 새로 나오면 P-X를 따른다.

```bash
grep -rnE "'(family:listing|family:notice|group:said)'" packages --include='*.test.ts' --include='*.test.tsx' --include='*.spec.ts' --exclude-dir=node_modules
grep -rnE '그룹말' packages/client --include='*.test.ts' --include='*.test.tsx' --include='*.spec.ts' --exclude-dir=node_modules
grep -rnE 'toBe\(10\)|toHaveLength\(10\)|10개' packages/client/src packages/client/e2e --include='*.ts' --include='*.tsx'
grep -rnE 'FAMILY_(COMMAND|EVENT)_SCHEMAS|Object\.keys\(FAMILY_TEXT\)' packages --include='*.test.ts' --exclude-dir=node_modules
grep -rnE 'FamilyStore(WriteMethod|Writes|Reads)?\b' packages/server/src --include='*.testutil.ts' --include='*.test.ts'
```

### P-X 계획 밖 변경

- P-T 표 밖의 기존 테스트가 **컴파일만** 깨지고 이 토픽의 필수 의존 한 줄로 풀리면, 그 한 줄만 더하고 로컬 기록에 남긴다.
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

- e2e는 로컬 Docker가 없으면 돌리지 못한다. 그때는 CI에서 `channelFilter.spec.ts`와 `family.spec.ts`가 통과하는지 확인할 항목으로 PR에 적는다.
- `pnpm knip`은 `--no-exit-code`라 출력으로 본다. 앞 Story의 export는 뒤 Story가 쓰므로 Story 5부터 판정한다.

### P-B PROTOCOL과 병행 토픽 (#405 `recall-and-uncurse-spells`, #396 `quest-completion-rewards`)

나중에 병합하는 쪽이 번호를 다시 매긴다. Story 경계마다 `git fetch origin` 뒤 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`을 하고, 충돌을 정리해 병합 커밋을 만든 다음 P-0의 `MB`·`PV`와 P-L 기준값을 다시 잰다. 이 토픽의 번호가 새 `PV`와 다르면 고친다. 고칠 곳은 다음뿐이다.

- `version.ts`: 값과 이 토픽 단락의 번호. 먼저 병합된 쪽의 단락은 그대로 두고 이 토픽 단락을 그 뒤에 둔다.
- `version.test.ts`: 이름과 단언 2줄. `index.test.ts`: 단언 1줄.
- `docs/specs/transport-protocol.md`: :31의 값. 기존 "직전 bump" 행은 **맨 앞 단어만** "그 전 bump"로 바꾸고, 이 토픽의 새 "직전 bump" 행을 그 위에 둔다. 아래쪽 변경 이력 목록(:908이 지금의 끝)은 기존 줄을 보존하고 이 토픽 줄을 맨 끝에 둔다.

문서는 Story 6에서 고치므로 그 전 병합에서는 코드 세 파일만 맞춘다. `combatLogFilter`·`errorLifetime`·`streamChannel.test`의 충돌은 양쪽 행을 모두 남긴다. 병합 뒤 P-V 다섯 명령을 다시 돌린다.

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
| C1 | §3.10 Story 5개, 문서는 ⑤에 포함 | 6개. 문서는 마지막 Story | 코드와 문서의 타입이 다르다 |
| C2 | ⑤ 표시 문구 | `describeFamilyEvent.ts`와 `EventLog.tsx`를 Story 1로 | `describeResult`가 전수 `switch`라 결과 kind를 더하면 클라이언트 타입 검사가 깨진다 |
| C3 | ⑤ composer `news` 단계 | Story 1로 | `startFamilyComposer`와 `describeFamilyEvent`의 `composing`은 `join`이 아니면 탈퇴로 본다. 컴파일은 통과하지만 공지 쓰기가 **탈퇴 확인**으로 열려 `예`를 치면 탈퇴한다. 단계를 와이어에 더하는 커밋에서 함께 막는다 |
| C4 | §3.9 가드 표 | G4·G5·G13 추가 | 순서까지 비교하는 명령 목록, `news`를 거부 예로 쓰는 테스트, `slice(6)` 가정이 빠져 있다 |
| C5 | §3.9 "세 메서드를 더한다" | `WRITE_METHODS` 두 행도 더한다 | 쓰기 메서드 전수 `Record`라 빠지면 컴파일되지 않는다 |
| C6 | §3.7 `social-chat-ui.md` "채널 수 11 → 12" | :30은 11 → 12, :15·:89는 10 → 11 | 앞은 게임 채널을 포함한 수, 뒤 둘은 채팅 체크박스 수다 |
| C7 | §3.7 문서 목록 | `freechat-permission-seam.md:122`도 고친다 | 패거리말을 남은 후속으로 적고 있다. 실제로는 그 seam을 쓰지 않는다 |
| C8 | §3.1 표에 없음 | `handlers/familyCommand.ts`의 `internalError`를 export(1줄) | `family:say`의 라이브 없음 응답이 같은 문구를 쓴다 |
| C9 | §3.3 접속 공지는 세대와 라이브만 확인 | 보내기 직전에 거울 번호가 읽은 번호와 같은지도 확인 | 읽는 사이 추방·탈퇴한 사람에게 옛 패거리 공지가 가지 않는다 |
| C10 | §3.3 빈 문서 upsert | 동시에 처음 쓸 때의 중복 키 오류(11000)는 삼키고 덧붙이기로 넘어간다 | 상대가 이미 빈 문서를 만든 상태라 실패가 아니다. 기존 `falseOnDuplicate`(`familyRepository.ts:89-97`)를 쓴다 |

## Story List

### [x] Story 1: 패거리말·공지 와이어와 클라이언트 이벤트 처리

- **Type**: tdd
- **Goal**: 명령 셋, 이벤트 둘, variant 셋, 문구와 상한을 와이어에 더하고 클라이언트가 새 이벤트를 채널·표시·composer에서 바르게 다룬다(스펙 §3.4·§3.5, §3.6의 composer와 표시, D6·D9·D11).
- **Tasks**:
  - [x] T1.1 — Write failing shared tests for talk and news wire shapes
    - 새 `packages/shared/src/protocol/familyTalkNews.test.ts`: 상수 79·40·100. `family:say`는 빈 문자열과 `CHAT_TEXT_MAX`를 통과시키고 하나 넘으면 거부. `family:news`는 action 넷만 통과. `family:newsWrite`는 0줄·40줄·빈 줄·79바이트를 통과시키고 41줄·80바이트·제어문자를 거부. `family:newsShown`은 1줄·100줄을 통과시키고 0줄·101줄을 거부. `family:said`는 빈 본문·빈 화자 id·금지 문자를 거부. `composing{step:'news'}`와 결과 kind 둘을 통과. 여분 키는 모두 거부.
    - G1~G5를 고친다. `newsHeader`의 앞 공백 22칸은 리터럴로 적는다.
  - [x] T1.2 — Add family talk and news texts, commands, and events
    - `familyText.ts`: 상수 셋과 키 14개. 각 키에 원본 줄 번호를 적고 `newsFull`·`newsTooLong`은 포트 문구라고 적는다.
    - 줄 스키마 `familyNewsLineSchema`는 `familyCommands.ts`에 두고 `familyEvents.ts`가 import한다. 규칙은 `mailLineSchema`와 같다(빈 줄 허용, 바이트 폭, 금지 문자).
    - `family:said`의 화자 이름은 `nameSchema`(:19-23), 본문은 `group:said`(`groupEvents.ts:29-30`)와 같은 규칙이다.
  - [x] T1.3 — Bump the protocol version and add its history paragraph
    - `version.ts` 값을 `PV`로 바꾸고 단락을 더한다("family-talk-news: 명령 family:say·family:news·family:newsWrite, 이벤트 family:said·family:newsShown 신설, family:composing step과 family:result kind 추가. 병합 직전 develop 값 + 1이다.").
  - [x] T1.4 — Write failing client tests for channel, display, and composer
    - 새 `packages/client/src/components/streamChannel.family.test.ts`: `family:said`는 `family` 채널, 본인 화자면 채널을 꺼도 남고 남이면 사라짐, `family:newsShown`은 `game`.
    - 새 `packages/client/src/components/describeFamilyEvent.news.test.ts`: `가람>>> 안녕`, 공지 표시가 머리줄·빈 줄·본문 순서이고 본문의 빈 줄과 앞 공백 유지, `composing{news}`가 `패거리 공지:`, 결과 둘의 문구.
    - 새 `packages/client/src/commandLine/composerFamilyNews.test.ts`: 시작 상태, 자리표시 `->`, 힌트 `패거리 공지를 쓰는 중 (0/40줄)`, `.`과 `.끝`이 모은 줄을 보내고 끝남, 0줄도 보냄, 빈 줄 보존, 금지 문자 제거, 79바이트 글자 경계 절단, 40줄 뒤 줄은 버리고 안내, `예`를 쳐도 `family:leave`를 보내지 않음, 다른 시작 이벤트가 덮음.
  - [x] T1.5 — Classify, describe, and compose the new family events
    - `streamChannel.ts`·`combatLogFilter.ts`·`errorLifetime.ts`·`EventLog.tsx`는 P-G대로 더한다. 채널 라벨은 `패거리말`이고 `그룹말` 뒤, `사랑말` 앞이다.
    - `describeFamilyEvent.ts`: 결과 kind 둘, 이벤트 둘, `composing`은 단계별로 나눈다.
    - 새 `packages/client/src/commandLine/composerFamilyNews.ts`: `news` 상태(`kind: 'family'`, `step: 'news'`, `lines`)와 줄 처리·자리표시·힌트. `composerFamily.ts`는 상태 합집합에 더하고 시작·줄·자리표시·힌트를 위임한다. 시작 함수의 삼항은 단계별 `switch`로 바꾼다. `composer.ts`와 `composerMail.ts`는 고치지 않는다.
    - G6~G12를 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter shared exec vitest run src/protocol/familyTalkNews.test.ts src/protocol/familyText.test.ts src/protocol/familyWire.test.ts` exit 0
  - [x] `pnpm --filter client exec vitest run src/components/streamChannel.family.test.ts src/components/describeFamilyEvent.news.test.ts src/commandLine/composerFamilyNews.test.ts` exit 0
  - [x] `grep -cE "^export const PROTOCOL_VERSION = ${PV}$" packages/shared/src/protocol/version.ts` 출력 1, exit 0
  - [x] `grep -c "toBe(${PV})" packages/shared/src/protocol/version.test.ts`와 `grep -c "toBe(${PV})" packages/shared/src/protocol/index.test.ts`가 각각 1
  - [x] 버전 이력 보존: `removed packages/shared/src/protocol/version.ts` 출력이 이전 값 줄(`-export const PROTOCOL_VERSION = <BASE_PV>`) 하나뿐
  - [x] 전수 표 두 곳: `added packages/client/src/components/combatLogFilter.test.ts | grep -c 'family:said'`가 2 이상, 같은 명령의 `family:newsShown`도 2 이상
  - [x] 가입·탈퇴 composer 보존: `git diff --exit-code "$MB" -- packages/client/src/commandLine/composerFamily.test.ts packages/client/src/commandLine/composer.test.ts` exit 0이고 두 테스트가 통과한다
  - [x] e2e 라벨: `grep -c '패거리말' packages/client/e2e/channelFilter.spec.ts` 출력 1 이상, `grep -n '10개' packages/client/e2e/channelFilter.spec.ts` 출력 0줄, exit 1
  - [x] P-A·P-L·P-F·P-T(G1~G12만) 통과
- **Done**: 2942fa3a5efc5616961ed2e961d5a4c5199ea5bb
- **Commit**: `feat(shared): 패거리말과 패거리공지 와이어와 표시를 더한다`
  ```
  명령 셋과 이벤트 둘, 공지 쓰기 단계와 결과를 더하고 프로토콜 버전을 올린다.
  클라이언트는 패거리말을 따로 끌 수 있는 채널로 나누고 공지를 공백까지 그대로
  그린다. 공지 쓰기 단계는 탈퇴 확인과 섞이지 않게 별도 줄 입력으로 연다.

  Refs #37
  ```

### [x] Story 2: 서버 패거리말

- **Type**: tdd
- **Goal**: 접속 중인 같은 패거리원 전원에게 말을 전하고 W1~W4를 원본 순서와 문구로 재현한다(G1, 스펙 §3.2, D2·D3).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the say judgement and handler
    - 새 `packages/server/src/family/familyTalkNewsRules.test.ts`: W1(신청자·무소속) → W2 → W3. W2는 패거리원으로, W3은 침묵이 아닌 패거리원으로 검증하고, 셋이 겹치면 W1이 먼저임을 본다. 각 케이스에 원본 줄 번호를 적는다.
    - 새 `packages/server/src/ws/handlers/familyTalk.test.ts`: 같은 패거리만 수신, 신청자·다른 패거리·무소속 제외, 이야기 듣기를 거부한 사람도 수신, 투명한 화자의 이름 유지, 화자는 응답으로 한 번만 수신, 한 명의 송신이 던져도 다음 사람이 수신, 라이브 없음은 `internal`, 거부에 `id` 반환, 가짜 저장소 호출 0회, 레인이 가득 차도 전달.
  - [x] T2.2 — Add the pure say judgement
    - 새 `packages/server/src/family/familyTalkNewsRules.ts`: `judgeFamilySay({ isMember, silenced, text })`. 통과하면 정규화한 본문을, 아니면 `FAMILY_TEXT`의 거부 문구를 돌려준다. 정규화는 `normalizeChatText`다.
  - [x] T2.3 — Add and register the family:say handler
    - 새 `packages/server/src/ws/handlers/familyTalk.ts`(100줄 미만). 전 구간이 동기다. 소속과 번호는 `familyActor.ts`의 `mirrorId`(MB 실측), 침묵은 `resolveActorFlags`의 PSILNC로 본다. 수신자에게는 `sendIsolated`로 보내고 화자에게는 결과 배열로 돌려준다. 머리 주석에 운영자 도청(W5)을 옮기지 않는 이유(D4)를 적는다.
    - `familyCommand.ts`의 `internalError`를 export한다(C8). `familyRegistration.ts`의 마지막 등록(:20) 뒤에 `family:say`를 더한다.
    - G13: `COMMANDS` 끝에 `family:say`를 더하고 `slice(6)`을 `slice(6, 9)`로 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/family/familyTalkNewsRules.test.ts src/ws/handlers/familyTalk.test.ts src/ws/router.family.test.ts` exit 0
  - [x] 동기 처리: `grep -nE '^[^/*]*\b(async|await|submitFamily|submitReconciled|store)\b' packages/server/src/ws/handlers/familyTalk.ts` 출력 0줄, exit 1
  - [x] 조회 명령 확인 보존: `removed packages/server/src/ws/router.family.test.ts | grep -F 'expect('` 출력 0줄, exit 1
  - [x] `git diff --numstat "$MB" -- packages/server/src/ws/handlers/familyCommand.ts` 출력이 추가 1, 삭제 1
  - [x] P-L·P-F·P-T(G13만) 통과
- **Done**: 845f6505f60f8692c988c5d9c8454417b82778bc
- **Commit**: `feat(server): 패거리말을 접속 중인 패거리원에게 전한다`
  ```
  같은 패거리에 속한 접속자 전원에게 말을 보낸다. 원본처럼 소속과 침묵만
  보고, 듣기 거부나 투명 상태는 보지 않는다. 캐릭터에 기록된 소속으로
  바로 처리해 가입 허가나 추방 같은 저장 작업을 기다리게 하지 않는다.

  Refs #37
  ```

### [x] Story 3: 서버 패거리공지 저장과 명령

- **Type**: tdd
- **Goal**: 공지를 `familyNews`에 저장하고 읽기·쓰기·지우기 N1~N9를 원본 순서와 문구로 처리한다(G2, 스펙 §3.3, D5~D8).
- **Tasks**:
  - [x] T3.1 — Write failing repository tests against real Mongo
    - 새 `packages/server/src/repo/familyRepository.news.test.ts`(`createMongoTestDb`, 전용 DB 이름): 문서가 없으면 빈 배열, 덧붙인 순서 유지, 빈 줄 보존, 99줄 + 1줄 성공, 99줄 + 2줄은 false이고 내용 불변, 60줄 + 40줄 성공, 없는 문서에 동시 덧붙이기 둘이 모두 남음, 동시에 여러 번 써도 100줄 이하이고 성공한 호출의 줄만 있음, 0줄·41줄·80바이트 입력 거부, 지우기와 없는 공지 지우기, 다른 번호 공지 불변.
    - 같은 파일에서 `dissolveFamily`가 그 번호의 공지만 지우고 반환값은 지운 소속 행 수임을 본다.
  - [x] T3.2 — Add news storage to the family repository and store
    - `familyRepository.ts`: 컬렉션 getter, 저장 스키마(번호 1~15, 줄 수와 바이트 폭만 확인), `readNews`·`appendNews`·`clearNews`. `appendNews`는 `$setOnInsert` upsert(C10) 뒤 `lines.<100 − n>`이 없을 때만 `$push`와 `$each`로 한 번에 붙이고 `updatedAt`을 고친다. `dissolveFamily`(:241-245)는 소속 행을 지운 뒤 공지를 지운다.
    - `familyStore.ts`(MB 실측): `FamilyStoreReads`에 `readNews`, `FamilyStoreWrites`에 `appendNews`·`clearNews`, `createFamilyStore`에 위임 셋.
    - G14: 가짜 저장소에 쓰기 둘과 메모리 구현 셋.
  - [x] T3.3 — Write failing tests for news judgements and handlers
    - `familyTalkNewsRules.test.ts`에 N1·N3·N5·N7과 전체 상한 거부를 더한다. N3은 두목이 아닌 패거리원으로 검증한다. `toNewsView`는 저장된 금지 문자를 지우고 줄 수와 빈 줄을 유지한다.
    - 새 `packages/server/src/ws/handlers/familyNews.test.ts`: 읽기의 있음·없음, 쓰기 시작은 두목이 아니어도 허용, 지우기의 두목·패거리원, 공지가 없어도 지우기 성공, 잘못된 옵션, 신청자는 네 action 모두 N1, 0줄은 저장 없이 `newsWritten`, 가득 차면 `newsFull`, 시작 뒤 추방된 사람의 쓰기는 N1, 저장소 오류는 `internal`이고 로그에 공지 본문이 없음.
  - [x] T3.4 — Add and register the news handlers
    - `familyTalkNewsRules.ts`에 `judgeNews`·`judgeNewsWrite`·`toNewsView`. `toNewsView`는 우편(`mailService.ts:85-93`)과 같은 방식으로 금지 문자를 지우고 폭을 맞춘다.
    - 새 `packages/server/src/ws/handlers/familyNews.ts`(150줄 미만): 두 핸들러를 `submitReconciled`로 돌린다. 거부 응답에는 `id`를 싣는다.
    - `familyRegistration.ts`에 둘을 등록하고 G13의 목록 끝에 둘을 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/repo/familyRepository.news.test.ts src/family/familyTalkNewsRules.test.ts src/ws/handlers/familyNews.test.ts src/ws/router.family.test.ts` exit 0이고 건너뛴 테스트가 없다
  - [x] 해체 동작 보존: `git diff --exit-code "$MB" -- packages/server/src/repo/familyRepository.test.ts packages/server/src/repo/familyRepository.writes.test.ts packages/server/src/ops` exit 0이고 그 테스트가 통과한다
  - [x] 패거리 문서 스키마 보존: `removed packages/server/src/repo/familyRepository.ts | grep -E 'z\.'` 출력 0줄, exit 1
  - [x] `grep -cE "type: 'family:(say|news|newsWrite)'" packages/server/src/ws/router.family.test.ts` 출력 3, exit 0
  - [x] P-L·P-F·P-T(G13·G14만) 통과
- **Done**: f4cddfd2d0aff8be61a080d82e7c8633d0b35882
- **Commit**: `feat(server): 패거리 공지를 저장하고 읽고 지운다`
  ```
  패거리마다 공지를 따로 저장한다. 원본처럼 패거리원이면 누구나 덧붙이고
  지우기는 두목만 한다. 한 번에 40줄, 모두 100줄까지 받고 넘치면 일부도
  붙이지 않는다. 패거리를 해체하면 공지도 지워 번호를 다시 써도 옛 공지가
  보이지 않는다.

  Refs #37
  ```

### [x] Story 4: 접속 때 패거리 공지와 실소켓 통합

- **Type**: tdd
- **Goal**: 새로 접속한 패거리원에게 공지를 한 번 보이고, 말과 공지의 왕복을 실소켓과 실 Mongo로 확인한다(G2의 저장 유지, G3, 스펙 §3.3 접속 공지, D10).
- **Tasks**:
  - [x] T4.1 — Write failing tests for the entry news notice
    - 새 `packages/server/src/ws/familyEntryWiring.news.test.ts`: 공지가 있으면 `family:newsShown` 한 번, 없으면 송신 없음, 신청자와 무소속은 읽지도 않음, 접속 사이 해체된 패거리원은 받지 않음, 재연결은 받지 않음, 읽는 중 퇴장·읽는 중 재접속(옛 세대는 보내지 않고 새 세대가 한 번 보냄)·읽는 중 추방이면 보내지 않음, 저장소 오류는 로그 한 건이고 배치 결과는 그대로.
  - [x] T4.2 — Send the news after the entry reconcile
    - `handlers/familyNews.ts`에 `sendEntryNews(deps, characterId, familyId, isCurrent)`를 더한다. 읽은 뒤 `isCurrent()`, 라이브 있음, `mirrorId`가 `familyId`와 같음(C9)을 모두 확인하고 `toNewsView`를 거쳐 보낸다.
    - `familyEntryWiring.ts`: `castDeps`에서 `sendToCharacter`도 꺼내고, `reconcileActor` 결과가 패거리원이면 `sendEntryNews`를 잇는다. 정리 실패의 기존 로그 문구는 그대로 두고, 공지 실패는 `접속 패거리 공지 실패`로 따로 한 번만 남긴다. `place`는 기다리지 않는다. 머리 주석에 메모·편지 알림과의 순서를 보장하지 않는다고 적는다.
  - [x] T4.3 — Verify talk and news over real sockets
    - 새 `packages/server/src/ws/familyTalkNewsLiveWorld.integration.test.ts`: `useFamilyLiveWorld`로 두목·패거리원·무소속을 접속시킨다. 서로 `family:say`를 주고받고 무소속은 받지 않음 → 패거리원이 `news{write}`와 `newsWrite` → `familyNews` 문서 확인 → 두목이 다시 접속해 `family:newsShown` 수신 → 두목이 지움 → 읽으면 N7.
    - 다시 접속하는 것은 재연결이 아니라 새 배치여야 한다. 같은 Mongo로 `start()`를 한 번 더 불러 새 앱에 들어간다. 이렇게 하면 서버를 다시 켠 뒤에도 공지가 남는지(G2)도 함께 본다.
    - G15를 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/familyEntryWiring.news.test.ts src/ws/familyTalkNewsLiveWorld.integration.test.ts src/ws/familyLiveWorld.integration.test.ts` exit 0이고 건너뛴 테스트가 없다
  - [x] 접속 정리 보존: `git diff --exit-code "$MB" -- packages/server/src/ws/familyEntryWiring.test.ts` exit 0이고 그 테스트가 통과한다
  - [x] 배치가 기다리지 않음: `grep -nE '^[^/*]*\bawait\b' packages/server/src/ws/familyEntryWiring.ts` 출력 0줄, exit 1
  - [x] `grep -cF '접속 소속 정리 실패' packages/server/src/ws/familyEntryWiring.ts`와 `grep -cF '접속 패거리 공지 실패' packages/server/src/ws/familyEntryWiring.ts`가 각각 1
  - [x] P-L·P-F·P-T(G15만) 통과
- **Done**: ec3bebeafbdff10a2b741b66bc141e6283a9b6c3
- **Commit**: `feat(server): 접속한 패거리원에게 패거리 공지를 보인다`
  ```
  새로 접속하면 소속을 정리한 뒤 패거리 공지를 한 번 보낸다. 끊겼다 돌아온
  재연결에는 보내지 않고, 읽는 사이 나가거나 패거리를 떠났으면 그만둔다.
  말과 공지가 저장과 재접속을 거쳐 이어지는지 실소켓으로 확인한다.

  Refs #37
  ```

### [x] Story 5: 입력란의 패거리말과 패거리공지

- **Type**: tdd
- **Goal**: `<말> 패거리말`·`<말> ]`·`패거리공지`·`a 패거리공지`·`d 패거리공지`를 와이어 명령으로 바꾼다(G4, 스펙 §3.6, D8).
- **Tasks**:
  - [x] T5.1 — Write failing tests for the two family verbs
    - 새 `packages/client/src/commandLine/interpretFamilyTalkNews.test.ts`: `안녕 하세요 패거리말`과 `안녕 하세요 ]`가 같은 명령, 본문의 대문자와 중간 공백 유지, `패거리말`과 `]` 단독은 빈 본문을 보냄, `CHAT_TEXT_MAX`는 보내고 하나 넘으면 `너무 깁니다.`. `패거리공지`는 read, `a`·`A`·`abc`는 write, `d`는 delete, `x`는 invalid, `a b 패거리공지`는 read.
    - 새 `interpretFamilyTalkNews.property.test.ts`: 상한 안의 임의 본문과 임의 인자에서 만든 명령이 `clientCommandSchema`를 통과한다.
  - [x] T5.2 — Interpret family_talk and family_news
    - `interpretFamilyCommand.ts`: `interpretFamilySay`는 사랑말(`interpretMarriageCommand.ts:46-49`)처럼 `chatHeadOf`를 쓰고 길이만 로컬에서 거른다. 거부 문구는 `CHAT_LOCAL_REJECT.tooLong`을 직접 쓰고 `FAMILY_LOCAL_REJECT`는 바꾸지 않는다.
    - `FAMILY_HANDLERS`에 `family_news`를 더하고 인자가 정확히 하나일 때만 첫 글자로 나눈다.
    - `interpretCommandLine.ts`: `m_send`(:186) 뒤에 `family_talk` 1줄과 import.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretFamilyTalkNews.test.ts src/commandLine/interpretFamilyTalkNews.property.test.ts` exit 0
  - [x] 기존 동사 보존: `git diff --exit-code "$MB" -- packages/client/src/commandLine/interpretFamilyCommand.test.ts packages/client/src/commandLine/interpretFamilyCommand.property.test.ts packages/client/src/commandLine/interpretCommandLine.test.ts` exit 0이고 세 테스트가 통과한다
  - [x] `grep -cF "'family_talk'" packages/client/src/commandLine/interpretCommandLine.ts` 출력 1, exit 0
  - [x] `pnpm knip | grep -E 'familyTalk|familyNews|composerFamilyNews|FAMILY_NEWS|interpretFamilySay|toNewsView'` 출력 0줄, exit 1. 나오면 쓰지 않는 export를 지운다
  - [x] P-L·P-F·P-T(이 Story에서 고치는 기존 테스트 없음) 통과
- **Done**: 7e3ad05f281d9594e0b978e8e1e030e030afc40b
- **Commit**: `feat(client): 입력란에서 패거리말과 패거리공지를 쓴다`
  ```
  패거리말과 ]로 패거리원에게 말하고, 패거리공지로 공지를 읽고 a와 d로 쓰고
  지운다. 빈 말과 잘못된 옵션도 서버로 보내 소속을 먼저 확인하는 원본의
  안내 순서를 지킨다. 너무 긴 말만 입력란에서 거른다.

  Refs #37
  ```

### [ ] Story 6: 패거리말·공지 기준 문서

- **Type**: config
- **Goal**: 규칙과 결정을 `family-guild.md`로 옮기고, 두 명령을 후속으로 적은 문서와 원본 분석 노트의 틀린 문장을 고친다(스펙 §1.1.2·§3.7).
- **Tasks**:
  - [ ] T6.1 — Document talk and news in family-guild.md
    - 개요 표(:7-25), 저장(:97-114)의 `familyNews`와 상한, 서버 흐름(:136-151), 와이어(:153-181), composer(:187-198), 원본과의 차이(:219), 한계(:235), 결정(:273), 테스트(:298)에 스펙 §1.1·§3·§4의 내용을 더한다. C9·C10도 적는다.
    - 범위 밖(:250)에서 두 명령 줄을 빼고, 초대 줄(:252)에 집 번호가 필요한 별도 갈래라는 이유(D1)를 적는다. 되돌리는 절차(`db.familyNews.drop()`은 선택)를 적는다.
  - [ ] T6.2 — Update verb, channel, seam, mail, board, and glossary docs
    - `command-line-verbs.md`: 패거리 행(:30-36) 뒤에 두 동사, passthrough 표(:165)에서 두 handler를 빼고 `call_war`·`invite`는 남긴다.
    - `social-chat-ui.md`: :30의 채널 수 11 → 12, :15·:89의 10 → 11(C6), 채널 표의 사랑말 행(:40) 앞에 패거리말, 본인 줄 규칙(:58)에 `family:said`.
    - `freechat-permission-seam.md:122`에서 패거리말을 남은 명령에서 빼고 `family:say`로 이식했다고 적는다(C7).
    - `mail.md:12`·`bulletin-boards.md:13`은 `family-guild.md`로 연결한다. 결정 행(:238, :256)은 그대로 둔다. `glossary.md`에 패거리말과 패거리 공지.
  - [ ] T6.3 — Update persistence and the protocol history
    - `persistence.md` :184의 패거리 저장소 단락에 `familyNews`.
    - `transport-protocol.md`: :31 값, 새 "직전 bump" 행, 옛 직전 행의 맨 앞 단어, 변경 이력 끝 줄(P-B).
  - [ ] T6.4 — Correct the news permission claim in the analysis note
    - `docs/notes/game-analysis-20260625/a10-social-world.md:157`: "두목(PFMBOS)만 append하거나 지울 수 있고, 멤버는 읽기만 한다"를 "패거리원이면 누구나 append하고, 지우기만 두목(PFMBOS)이 한다"로 고치고 근거(post.c:313-332)를 적는다. 그 줄의 나머지와 파일의 다른 줄은 바꾸지 않는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] P-B 세 줄 검사가 모두 exit 0이고, `grep -c "PROTOCOL_VERSION = ${PV}" docs/specs/transport-protocol.md` 출력 1
  - [ ] 이력 보존: `git diff --numstat "$MB" -- docs/specs/transport-protocol.md`의 삭제 열이 2
  - [ ] `grep -n 'family-guild-talk-news' docs/specs/family-guild.md` 출력 0줄, exit 1. `grep -cF 'familyNews' docs/specs/family-guild.md`와 `grep -cF 'familyNews' docs/specs/persistence.md`가 각각 1 이상
  - [ ] passthrough 표: `grep -E '^\|.*call_war' docs/specs/command-line-verbs.md | grep -E 'family_talk|family_news'` 출력 0줄, exit 1. `call_war`·`invite` 보존: `grep -cE '^\|.*call_war.*invite' docs/specs/command-line-verbs.md` 출력 1
  - [ ] `grep -nE '체크박스 10개|채팅 채널 10개|채널 11개' docs/specs/social-chat-ui.md` 출력 0줄, exit 1. `grep -cF '패거리말' docs/specs/social-chat-ui.md` 출력 1 이상
  - [ ] `grep -lF 'family-guild.md' docs/specs/mail.md docs/specs/bulletin-boards.md docs/specs/freechat-permission-seam.md` 출력 3줄, exit 0
  - [ ] 결정 행 보존: `removed docs/specs/mail.md docs/specs/bulletin-boards.md | grep -F '| D1'` 출력 0줄, exit 1
  - [ ] `grep -cE '^\| .*패거리말' docs/glossary.md` 출력 1 이상
  - [ ] 분석 노트의 옛 문장이 없다: `grep -nF '만 append하거나 지울 수 있고' docs/notes/game-analysis-20260625/a10-social-world.md` 출력 0줄, exit 1
  - [ ] 분석 노트의 새 근거가 있다: `grep -cE 'family_news.*post\.c:313-332' docs/notes/game-analysis-20260625/a10-social-world.md` 출력 1, exit 0
  - [ ] 분석 노트의 다른 줄 보존: `git diff --numstat "$MB" -- docs/notes/game-analysis-20260625/a10-social-world.md`가 추가 1, 삭제 1
  - [ ] 코드 불변: `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 패거리말과 패거리공지 기준을 문서에 더한다`
  ```
  패거리 문서에 말과 공지의 판정 순서, 저장, 상한, 원본과의 차이를 더하고
  동사·채널·저장·프로토콜 문서를 맞춘다. 원본 분석 노트에서 공지를 두목만
  쓸 수 있다고 적은 문장도 고친다. 원본은 지우기만 두목으로 제한한다.

  Refs #37
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| PR #410의 리뷰 수정으로 패거리 파일의 줄과 함수가 바뀐다 | 해당 파일은 함수 이름으로 찾고 착수 때 `MB`에서 다시 잰다. `mirrorId`·`reconcileActor`의 반환 형태가 달라졌으면 로컬 기록에 남기고 맞춘다 |
| #405·#396이 먼저 병합되어 번호와 전수 표가 겹친다 | P-B대로 Story 경계에서 병합하고 양쪽 행을 남긴다 |
| 공지 쓰기 단계가 탈퇴 확인으로 열린다 | Story 1에서 단계를 나누고, `예`를 쳐도 탈퇴하지 않는 테스트를 둔다 |
| 동시에 덧붙여 상한을 넘거나 줄이 섞인다 | 조건과 덧붙이기를 갱신 하나로 하고 실 Mongo 동시 쓰기 테스트로 확인한다 |
| 접속 공지가 떠난 사람에게 간다 | 세대·라이브·거울 번호를 보내기 직전에 확인한다(C9) |
| e2e를 로컬에서 돌리지 못한다 | 라벨은 grep으로 확인하고 결과는 CI에서 본다 |

## Overall Acceptance Criteria

- [ ] G1: W1~W4의 순서·문구·수신자 테스트가 통과하고, 채널 `패거리말`을 끄면 남의 말만 사라진다
- [ ] G2: N1~N9 테스트가 통과하고, 공지가 실 Mongo에 남아 새로 띄운 앱에서도 읽힌다
- [ ] G3: 새 접속에는 공지가 한 번 가고 재연결에는 가지 않는다
- [ ] G4: 입력란의 다섯 형태가 명령 스키마를 통과하는 명령을 만든다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
