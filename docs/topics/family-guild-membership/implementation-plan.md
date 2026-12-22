# Implementation Plan: family-guild-membership

## Overview

에픽 #37 토픽 4b-1이다. 패거리를 MongoDB 문서 `families`·`familyMembers`로 두고, 운영 CLI `ops:family`로 창설·두목 지정·가입보조금·해체를 한다. 원본 명령 일곱(패거리가입·가입허가·패거리탈퇴·패거리추방·패거리누구·패거리원·모든패거리), 접속 때 소속 정리와 두목 판정, 누구 목록 패거리 이름 열을 원본 판정 순서·문구로 이식한다. 소속의 기준은 `familyMembers`이고 캐릭터 문서 `family: { id }`는 서버가 라이브 캐릭터에만 고치는 거울이다. 캐릭터 스키마는 바꾸지 않는다(D2). 와이어는 명령 9·이벤트 4(묶음 배열)·`chat:notice` kind 2·`info:result` who 필드 1을 더하고 `PROTOCOL_VERSION`을 73 → 74로 올린다.

Story 순서는 의존 순서다: 문구·저장소(1) → 저장소 계약·표 캐시(2) → 운영 CLI(3) → 순수 판정·소속 정리(4) → 와이어·클라이언트 전수 분류(5) → 서버 조립·접속 정리·조회 핸들러(6) → 가입·허가(7) → 탈퇴·추방·Mongo 경쟁 통합(8) → 누구 목록 이름·전체 실소켓 통합(9) → 입력란·composer·표시·e2e(10) → 기존 기준 문서 표(11). 앞 Story만으로도 빌드·테스트가 초록이다(와이어만 있으면 서버는 `unknown_type`, 서버만 있으면 입력란은 passthrough). 새 기준 문서 `docs/specs/family-guild.md`는 문서 단계에서 쓰므로 Story로 두지 않는다.

## Spec Reference

> Based on: `docs/topics/family-guild-membership/spec.md` (develop 713817e8, 이 계획에서 수정하지 않는다)
> Decisions: `docs/topics/family-guild-membership/spec-decisions.md`
> 스펙 리뷰 노트 반영: W2 "대상 소속·신청 없음"은 `error{rule_rejected}`(§3.5), `infoDeps.ts`가 수정 대상(§3.10), `EventLog.tsx` `MULTILINE_EVENT_TYPES`는 이벤트 type 단위(아래 Story 10).

### 스펙과 달리 정한 점 (구현 전 확정)

| # | 스펙 | 이 계획 | 사유 |
|---|---|---|---|
| C1 | §3.5 "레인이 차면 `error{busy}`(은행 선례)" | `error{rule_rejected, FAMILY_TEXT.busy}`(포트 문구 `패거리 일을 보고 있습니다. 잠시 후 다시 하세요.`) | 오류 코드 `busy`가 없다(`grep -rn "'busy'" packages/shared/src/protocol` 0건). 은행·게시판·사용자정보·투표 선례가 모두 `ruleRejected(<X>_TEXT.busy)`다(`handlers/board.ts:187`, `finger.ts:69`) |
| C2 | §3.10 기존 테스트 수정 예외 "누구 목록 픽스처의 `familyName` 키(infoEvents·infoWhoCommand·describeWhoEvent 테스트)" | 8파일로 넓힌다(P-G G10) | `whoPlayerSchema`가 strict라 필수 키를 더하면 `titleDescriptionEvents.test.ts:68`, `infoCommand.who.test.ts:67-69`(서버 출력 `toEqual`), `infoWhoLiveWorld.integration.test.ts:155-156`, `describeInfoEvent.test.ts:224`, `App.infoWho.test.tsx:51`, `describeWhoEvent.title.test.ts:23`도 실패한다. `infoWhoCommand.test.ts`라는 파일은 없고 실제 이름은 `infoCommand.who.test.ts`다 |
| C3 | §3.10 동결·수정 목록에 없음 | `composer.test.ts:286-287`(`COMPOSER_START_TABLE`·`COMPOSER_BRANCHES` 키 정확 일치) 수정 | 새 시작 행·갈래를 넣으면 정확 일치가 깨진다(P-G G8) |
| C4 | §3.10 목록에 없음 | `streamChannel.test.ts` `EXPECTED`(:116 뒤) `'game'` 4행 | 스펙은 예외 목록에만 적고 줄 수 표에 없다. P-L에 넣는다 |
| C5 | 없음 | `mongoSocketHarness.testutil.ts`에 `family?` 선택 인자(+3줄) | 실소켓 통합이 묶음에 `familyStore`를 실을 길이 없다(`vote?` 인자 선례, :133·:173) |
| C6 | 없음 | `packages/server/vitest.config.ts` 커버리지 제외에 `src/ops/familyMain.ts` 1줄 | `voteAgendaMain.ts` 선례(:24). 진입점은 연결 코드다 |
| C7 | 없음 | `interpretCommandLine.property.test.ts`에 `FAMILY_LOCAL_REJECT` 집합 +3줄 | 이름 상한(40자) 초과 대상은 와이어가 받지 못해 로컬 거부가 생긴다. 허용 문구 집합에 없으면 property가 깨진다(P-G G15) |
| C8 | §3.10 `liveWorldWiring.ts` B+2, `index.ts` B+6, `infoDeps.ts` B+4, `transport-protocol.md` B+1, `voteAgendaCli.ts` "B−5 이하" | B+3, B+8, B+5, B+2, B−17(삭제 19·추가 2) | 묶음 → 와이어 할당 1줄, import 2줄과 표 캐시 시작·정지, 필드 JSDoc, 변경 이력 행, `errorMessage`도 함께 옮김(P-L 사유 열) |
| C9 | §3.1 `FamilyStore`·`FamilyDirectory` 분리, 디렉터리 소유자 미기재 | `createFamilyStore(families, characters)`가 `directory`를 만들어 필드로 싣는다. 부팅이 `directory.start(onError)`, 종료가 `directory.stop()` | 명령 핸들러(읽을 때 갱신)·누구 목록(읽기)·부팅(주기 시작)이 같은 인스턴스를 써야 한다. 묶음 필드를 하나만 더한다 |
| C10 | §3.2 "명부를 읽을 때 캐릭터 문서에서 직업·이름" | 소속 행마다 `CharacterRepository.findById`(동결 파일이라 새 쿼리를 더하지 않는다), `status === 'deleted'` 제외 | `characterRepository.ts`가 동결이다. id 목록 조회 메서드가 없다 |

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행한다. 도구에 넘기는 glob 인자는 모두 작은따옴표로 감싼다. 아래 줄 번호는 develop 713817e8 작업 트리 실측이다(스펙 실측 ec56fbbe 이후 develop에는 `docs/topics/` 커밋만 들어와 코드 줄 번호가 같다). 착수 때 `MB`에서 다시 확인한다.

### P-0 기준점과 도우미

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
# 추가 줄만 뽑는다(파일 머리 '+++' 제외). 경로 인자를 받는다.
added() { git diff -U0 "$MB" -- "$@" | grep -E '^\+[^+]' ; }
# 삭제 줄만 뽑는다(파일 머리 '---' 제외).
removed() { git diff -U0 "$MB" -- "$@" | grep -E '^-[^-]' ; }
L=docs/_local/topics/family-guild-membership
mkdir -p "$L"
```

- 새 파일은 만들자마자 `git add -N <path>`로 의도 추가해 `git diff "$MB"`·`--numstat`에 잡히게 한다.
- 로컬 기록(`line-baseline.txt`·`guard-grep.txt`·`test-baseline.txt`·`knip-*.txt`)은 `$L`(git-ignored)에 둔다.

### P-L 줄 수 상한과 삽입 자리

- 첫 Story 시작 전에 아래 표의 기존 파일마다 `MB` 시점 줄 수 B를 잰다: `git show "$MB:<path>" | wc -l` → `$L/line-baseline.txt`(한 줄에 `<path> <B>`). 표의 B와 다르면 MB 값을 쓰고 차이를 기록한다.
- 각 Story 커밋 전 `wc -l < <path>`가 B + N 이하인지 확인한다. N은 스펙 §3.10 값이고 "조정" 행만 이 계획 값(사유 병기)이다.
- 새 파일(테스트 포함)은 모두 400줄 미만이고, Task가 적은 상한이 있으면 그 값 미만이다. 기존 코드 파일은 800줄 이하를 유지한다(`events.ts`는 정확히 800까지 허용 — 스펙 §3.10, 넘으면 P-M 우편 묶음 대체).
- 바꾼 줄과 새 줄만 prettier 형식(printWidth 100, 세미콜론 없음, 작은따옴표)으로 맞춘다. 기존 파일 전체 포맷(`prettier --write <기존 파일>`)은 하지 않는다. 편집기 저장 훅이 전체를 포맷했으면 무관한 줄 변경을 되돌린다(P-A가 잡는다).

**800줄 근접 파일 실측(713817e8)**: `events.ts` 798, `commands.ts` 786, `describeEvent.ts` 754, `plugin.ts` 749(동결), `combatLogFilter.test.ts` 729. 다른 수정 대상은 650줄 미만이다.

| 파일 | B | N | Story | 비고 |
|---|---|---|---|---|
| `packages/shared/src/protocol/index.ts` | 482 | +30 | 1·5 | Story 1 문구 블록, Story 5 명령·이벤트 블록 |
| `packages/server/src/ops/voteAgendaCli.ts` | 224 | −17 | 3 | **조정**(스펙 "B−5 이하"). 삭제 19(:30, :47-64), 추가 2(import·재노출) → 207 |
| `packages/server/package.json` | 35 | +1 | 3 | :13 끝에 쉼표(P-A 1) |
| `packages/server/vitest.config.ts` | 38 | +1 | 3 | **조정**(C6) |
| `packages/shared/src/protocol/commands.ts` | 786 | +2 | 5 | 800 미만(788) |
| `packages/shared/src/protocol/events.ts` | 798 | +2 | 5 | 800 이하(800). 병합 시점에 넘으면 P-M 대체 규칙 |
| `packages/shared/src/protocol/chatEvents.ts` | 197 | +12 | 5 | import 1 + kind 2 × 4줄 |
| `packages/shared/src/protocol/version.ts` | 112 | +4 | 5 | 빈 주석 줄 1 + 74 단락 3줄, 값 줄 교체 |
| `packages/shared/src/protocol/version.test.ts` | 13 | ±0 | 5 | |
| `packages/shared/src/protocol/index.test.ts` | 129 | ±0 | 5 | |
| `packages/client/src/components/combatLogFilter.ts` | 218 | +6 | 5 | 주석 1 + 4행 |
| `packages/client/src/components/combatLogFilter.test.ts` | 729 | +30 | 5 | 800 미만(최대 759) |
| `packages/client/src/transport/errorLifetime.ts` | 301 | +6 | 5 | |
| `packages/client/src/transport/errorLifetime.test.ts` | 260 | +6 | 5 | |
| `packages/client/src/components/streamChannel.test.ts` | 345 | +4 | 5 | **조정**(C4) |
| `packages/client/src/components/describeSocialEvent.ts` | 89 | +10 | 5 | case 2 × 2줄(+4) |
| `packages/server/src/ws/router.ts` | 601 | +5 | 6 | import 2, 필드 JSDoc 1 + 1, 등록 1 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 161 | +5 | 6 | import 1, Pick 1, `family:` 1, `info` 인자 1 |
| `packages/server/src/ws/liveWorldWiring.ts` | 601 | +3 | 6 | **조정**(스펙 +2). JSDoc 1 + 필드 1 + 본문 할당 `familyStore: bundle.familyStore,` 1 |
| `packages/server/src/ws/liveWorldWiringBundle.ts` | 194 | +3 | 6 | import type 1, JSDoc 1, 필드 1 |
| `packages/server/src/ws/worldNoticeWiring.ts` | 91 | +2 | 6 | import 1, :81·:85 교체(P-A 2) |
| `packages/server/src/index.ts` | 324 | +8 | 6 | **조정**(스펙 +6). import 2, `new FamilyRepository` 1, `init` 1, `const familyStore` 1, 묶음 필드 1, `directory.start` 1, `directory.stop` 1 |
| `packages/server/src/ws/mongoSocketHarness.testutil.ts` | 209 | +3 | 6 | **조정**(C5) |
| `packages/server/src/ws/infoDeps.ts` | 76 | +5 | 9 | **조정**(스펙 +4). import type 1, JSDoc+필드 2, 인자 1, 조건부 펼침 1 |
| `packages/server/src/ws/handlers/infoWhoCommand.ts` | 94 | +6 | 9 | 실제 +1~2 |
| `packages/shared/src/protocol/infoEvents.ts` | 229 | +3 | 9 | import 1, 필드 1, :163 주석 교체 |
| `packages/client/src/components/describeWhoEvent.ts` | 121 | +8 | 9 | |
| `packages/client/src/components/describeWhoEvent.test.ts` | 175 | +3 | 9 | P-G G10 |
| `packages/client/src/components/describeWhoEvent.title.test.ts` | (MB 실측) | +1 | 9 | P-G G10 |
| `packages/shared/src/protocol/infoEvents.test.ts` · `titleDescriptionEvents.test.ts` · `packages/server/src/ws/handlers/infoCommand.who.test.ts` · `packages/server/src/ws/infoWhoLiveWorld.integration.test.ts` · `packages/client/src/components/describeInfoEvent.test.ts` · `packages/client/src/App.infoWho.test.tsx` | (MB 실측) | ±0 | 9 | 줄 교체만(P-G G10) |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 187 | +3 | 10 | import 1 + 분기 1 |
| `packages/client/src/commandLine/interpretCommandLine.property.test.ts` | 176 | +3 | 10 | **조정**(C7) |
| `packages/client/src/commandLine/composer.ts` | 127 | +6 | 10 | 실제 +5, :42·:63 교체 |
| `packages/client/src/commandLine/composer.test.ts` | (MB 실측) | ±0 | 10 | **조정**(C3) |
| `packages/client/src/components/describeEvent.ts` | 754 | +3 | 10 | 800 미만(757) |
| `packages/client/src/components/EventLog.tsx` | 108 | +6 | 10 | 주석 1 + 4행 |
| `docs/specs/transport-protocol.md` | 971 | +2 | 11 | **조정**(스펙 +1). 새 직전 행 1 + 변경 이력 `73→74` 1 |
| `docs/specs/command-line-verbs.md` | 199 | +8 | 11 | 동사 행 7 |
| `docs/specs/info-commands.md` | 402 | +2 | 11 | |
| `docs/specs/character-flags.md` | 294 | +1 | 11 | **조정**(스펙 줄 수 표에 없음, §3.12에 링크 1줄) |
| `docs/glossary.md` | 178 | +5 | 11 | 용어 4행 |

**삽입 자리** — 스펙 §3.10: #37 계열인 **그룹(group) 항목 바로 뒤**. 병행 `monster-talk-cast`(#401)는 대화(talk) 근처만 쓴다. 첫 Story 전에 "다시 재는 명령"으로 MB 줄 번호를 확인해 `$L/line-baseline.txt` 끝에 남긴다. 줄이 달라졌으면 같은 기준 텍스트 뒤에 넣는다.

| 파일 | 기준 텍스트 (713817e8 줄) | 이 토픽 자리 | Story | 다시 재는 명령 |
|---|---|---|---|---|
| `packages/shared/src/protocol/index.ts` | `} from './groupEvents.js'` (:419) | 뒤에 블록 셋(Story 1 문구, Story 5 명령·이벤트) | 1·5 | `grep -n "from './groupEvents.js'" packages/shared/src/protocol/index.ts` |
| `packages/shared/src/protocol/commands.ts` | `import * as groupCommands` (:20), `groupCommands.groupSayCommandSchema,` (:766) | 각 뒤 1줄 | 5 | `grep -n 'groupCommands' packages/shared/src/protocol/commands.ts` |
| `packages/shared/src/protocol/events.ts` | `import * as groupEvents` (:60), `groupEvents.groupNoticeEventSchema,` (:760) | 각 뒤 1줄 | 5 | `grep -n 'groupEvents' packages/shared/src/protocol/events.ts` |
| `packages/shared/src/protocol/chatEvents.ts` | `kind: z.literal('statUpgrade')` 객체 닫는 `}),` (:195) | 뒤 kind 2 | 5 | `grep -n "statUpgrade" packages/shared/src/protocol/chatEvents.ts` |
| `packages/shared/src/protocol/version.ts` | 73 단락 끝(:110), `*/`(:111), 값(:112) | :110 뒤 빈 주석 줄 + 74 단락, 값 교체 | 5 | `grep -nE '^ \* 73 —\|PROTOCOL_VERSION' packages/shared/src/protocol/version.ts` |
| `packages/client/src/components/combatLogFilter.ts` | `'group:notice': false,` (:205) | 뒤 주석 1 + 4행 | 5 | `grep -n "'group:notice'" packages/client/src/components/combatLogFilter.ts` |
| `packages/client/src/transport/errorLifetime.ts` | `'group:notice': false,` (:273) | 뒤 주석 1 + 4행 | 5 | `grep -n "'group:notice'" packages/client/src/transport/errorLifetime.ts` |
| `packages/client/src/components/describeSocialEvent.ts` | `case 'statUpgrade':` + return (:80-81) | 뒤 case 2 | 5 | `grep -n "case 'statUpgrade'" packages/client/src/components/describeSocialEvent.ts` |
| `packages/server/src/ws/router.ts` | `import type { GroupHandlerDeps }` (:73), `readonly group?: GroupHandlerDeps` (:240), `group` 등록 블록 닫는 `}` (:466) | import 뒤 2줄, 필드 뒤 JSDoc 1 + 1줄, 블록 뒤 1줄 | 6 | `grep -nE "GroupHandlerDeps\|readonly group\?\|registry\.set\('group:say'" packages/server/src/ws/router.ts` |
| `packages/server/src/ws/commandRegistryDeps.ts` | `import { assembleGroupDeps }` (:30), `\| 'voteStore'` (:60), `group:` 블록 닫는 `),` (:158), `board,` (:135, `info` 인자) | import 뒤 1, Pick 뒤 1, 블록 뒤 1, `board,` 뒤 1 | 6 | `grep -nE "assembleGroupDeps\|'voteStore'\|^    board,\|^      board," packages/server/src/ws/commandRegistryDeps.ts` |
| `packages/server/src/ws/liveWorldWiringBundle.ts` | `readonly voteStore?: VoteStore` (:108) | 뒤 JSDoc 1 + 1, import type 1(머리 import 묶음 끝) | 6 | `grep -n 'voteStore' packages/server/src/ws/liveWorldWiringBundle.ts` |
| `packages/server/src/ws/liveWorldWiring.ts` | `readonly voteStore?: …` (:163), `voteStore: bundle.voteStore,` (:572) | 각 뒤(JSDoc 1 + 1, 1) | 6 | `grep -n 'voteStore' packages/server/src/ws/liveWorldWiring.ts` |
| `packages/server/src/ws/worldNoticeWiring.ts` | `import { withMailNotice }` (:6), `return withMailNotice({` (:81), `})` (:85) | import 뒤 1, 두 줄 교체 | 6 | `grep -nE 'withMailNotice' packages/server/src/ws/worldNoticeWiring.ts` |
| `packages/server/src/index.ts` | `import { VoteRepository }` (:19), `const votes = new VoteRepository` (:72), `await votes.init()` (:76), `voteStore: votes,` (:211), `worldClock.start()` (:264), `worldClock.stop()` (:284) | 각 뒤 | 6 | `grep -nE 'VoteRepository\|votes\.init\|voteStore: votes\|worldClock\.(start\|stop)' packages/server/src/index.ts` |
| `packages/server/src/ws/mongoSocketHarness.testutil.ts` | `vote?: { readonly store: VoteStore },` (:133), `...(vote === undefined …` (:173) | 각 뒤 1줄, import type 1 | 6 | `grep -n 'vote' packages/server/src/ws/mongoSocketHarness.testutil.ts` |
| `packages/server/src/ws/infoDeps.ts` | `readonly board?: BoardHandlerDeps` (:43), `board?: BoardHandlerDeps,` (:57), `...(board === undefined …` (:74) | 각 뒤 | 9 | `grep -n 'board' packages/server/src/ws/infoDeps.ts` |
| `packages/server/src/ws/handlers/infoWhoCommand.ts` | `familyId: character.family?.id ?? null,` (:60) | 뒤 1줄 | 9 | `grep -n 'familyId' packages/server/src/ws/handlers/infoWhoCommand.ts` |
| `packages/shared/src/protocol/infoEvents.ts` | `familyId: z.int().min(1).nullable(),` (:170) | 뒤 1줄 | 9 | `grep -n 'familyId' packages/shared/src/protocol/infoEvents.ts` |
| `packages/client/src/commandLine/interpretCommandLine.ts` | `import { interpretGroupCommand …` (:32), `titleDescription.interpretTitleDescription` 분기(:176-177) | 각 뒤 1줄 | 10 | `grep -nE 'interpretGroupCommand\|interpretTitleDescription\(' packages/client/src/commandLine/interpretCommandLine.ts` |
| `packages/client/src/commandLine/composer.ts` | 머리말 투표 줄(:15), import(:34), 타입 export(:40), `ComposerState`(:42), `ComposerStartType`(:63), `'vote:composing'` 행(:73), `vote:` 갈래(:86) | 각 뒤 1줄, :42·:63 교체 | 10 | `grep -nE 'vote\|Vote' packages/client/src/commandLine/composer.ts` |
| `packages/client/src/components/describeEvent.ts` | `import { describeGroupEvent }` (:175), `if (groupText !== undefined) return groupText` (:308) | import 뒤 1, 분기 뒤 2 | 10 | `grep -nE 'describeGroupEvent\|groupText' packages/client/src/components/describeEvent.ts` |
| `packages/client/src/components/EventLog.tsx` | `'group:followed',` (:59) | 뒤 주석 1 + 4행 | 10 | `grep -n "'group:followed'" packages/client/src/components/EventLog.tsx` |

표 안 명령의 `\|`는 마크다운 표 이스케이프다. 실행할 때는 `|`로 쓴다.

### P-A 추가 전용과 삭제 기대값

- 각 Story 커밋 전 `git diff --numstat "$MB"`의 삭제 열(둘째 열)이 아래 표의 파일을 빼고 모두 `0`이다. 표의 파일은 삭제 수가 기대값(또는 상한) 이하이고, 삭제된 줄이 "바뀌는 줄" 범위 안에 있다(`git diff -U0 "$MB" -- <path>`의 hunk 머리 `@@ -a,b`로 확인).
- 객체 리터럴·배열·함수 인자에 항목을 더할 때는 기존 줄을 고치지 않고 새 줄을 **삽입**한다.

| 파일 | 기대 삭제 | Story | 바뀌는 줄 (713817e8, MB에서 다시 확인) |
|---|---|---|---|
| `packages/server/src/ops/voteAgendaCli.ts` | 19 | 3 | :30 `export const EXIT_FAILURE = 2`, :47-64(`CONNECTION_STRING_PATTERN` JSDoc·정의, 빈 줄, `errorMessage`, 빈 줄, `dbErrorLine` JSDoc·본문, 빈 줄). 추가는 머리 import 1줄 `import { dbErrorLine, errorMessage, EXIT_FAILURE } from './opsOutput.js'`과 재노출 1줄 `export { dbErrorLine, EXIT_FAILURE }`뿐 |
| `packages/server/package.json` | 1 | 3 | :13 `"ops:vote": …` 끝에 쉼표 |
| `packages/shared/src/protocol/version.ts` | 1 | 5 | :112 `export const PROTOCOL_VERSION = 73` |
| `packages/shared/src/protocol/version.test.ts` | 2 | 5 | :5 테스트 이름("…73이다"), :6 `toBe(73)` |
| `packages/shared/src/protocol/index.test.ts` | 1 | 5 | :97 `toBe(73)` |
| `packages/server/src/ws/worldNoticeWiring.ts` | 2 | 6 | :81 `return withMailNotice({` → `return withMailNotice(withFamilyEntry({`, :85 `})` → `}))` |
| `packages/shared/src/protocol/infoEvents.ts` | ≤1 | 9 | :163 주석(`familyName` 설명 덧붙임) |
| `packages/shared/src/protocol/infoEvents.test.ts` | ≤2 | 9 | :308 주석, :310 `WHO_PLAYER` |
| `packages/shared/src/protocol/titleDescriptionEvents.test.ts` | 1 | 9 | :68 `players` 헬퍼 |
| `packages/server/src/ws/handlers/infoCommand.who.test.ts` | 3 | 9 | :67-69 기대 `players` 세 행 |
| `packages/server/src/ws/infoWhoLiveWorld.integration.test.ts` | 2 | 9 | :155-156 기대 `players` 두 행 |
| `packages/client/src/components/describeWhoEvent.ts` | ≤5 | 9 | :7-8 머리 주석(이름 표 없음 → 이름 앞 4바이트), :47-48 `familyField`, :61 호출 |
| `packages/client/src/components/describeWhoEvent.test.ts` | ≤4 | 9 | :32-33(ABC 주석·픽스처), :51-52(기대 패거리 열) |
| `packages/client/src/components/describeInfoEvent.test.ts` | 1 | 9 | :224 |
| `packages/client/src/App.infoWho.test.tsx` | 1 | 9 | :51 |
| `packages/client/src/commandLine/composer.ts` | 2 | 10 | :42 `ComposerState` 합집합, :63 `ComposerStartType` |
| `packages/client/src/commandLine/composer.test.ts` | 2 | 10 | :286·:287 정확 일치 배열 |
| `docs/specs/transport-protocol.md` | 2 | 11 | :31 `PROTOCOL_VERSION = 73` 값, :33 `- 직전 bump(72 → 73 …`의 맨 앞 단어 |
| `docs/specs/command-line-verbs.md` | 1 | 11 | :155 `#37 E7 — family-marriage-follow` 행(일곱 handler 삭제) |
| `docs/specs/info-commands.md` | ≤3 | 11 | :77 who 와이어 줄, :302 상세 패거리 열 문장, :352 W5 행 |
| `docs/specs/character-flags.md` | ≤2 | 11 | :178 "패거리 해체 검사 미이식", :180 "PFMBOS·PRDFML은 범위 밖" |

`describeWhoEvent.title.test.ts`(:23 뒤 `familyName: null,` 삽입)·`commands.ts`·`events.ts`·`chatEvents.ts`·`index.ts`(shared)·`combatLogFilter.ts`(.test)·`errorLifetime.ts`(.test)·`streamChannel.test.ts`·`describeSocialEvent.ts`·`router.ts`·`commandRegistryDeps.ts`·`liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`index.ts`(server)·`mongoSocketHarness.testutil.ts`·`vitest.config.ts`·`infoDeps.ts`·`infoWhoCommand.ts`·`interpretCommandLine.ts`·`interpretCommandLine.property.test.ts`·`describeEvent.ts`·`EventLog.tsx`·`docs/glossary.md`는 삭제 0이다. P-M 우편 묶음 대체를 적용하면 그때만 `events.ts` ≤6(:749-754), `mailEvents.ts` 0(배열 추가)이 더해진다.

### P-F 동결 파일

각 Story 커밋 전 아래 경로마다 `git diff --exit-code "$MB" -- <path>`가 exit 0이다. 첫 Story 시작 전 경로마다 `git ls-tree -r --name-only "$MB" -- <path> | head -1`이 한 줄을 내는지 확인하고, 비면 `MISSING <path>`로 기록해 보고한 뒤 멈춘다.

- **스펙 §3.10 동결 목록 전부**: `packages/shared/src/schema/`, `packages/server/src/world/markCharacterDirty.ts`·`markCharacterDirty.test.ts`, `packages/server/src/ws/reconnectRevert.testutil.ts`·`reconnectRevert.regression.test.ts`, `packages/server/src/repo/characterRepository.ts`·`characterSchemas.ts`·`characterBackfill.ts`, `packages/server/src/save/`, `packages/server/src/character/personalityFlags.ts`·`flags.ts`, `packages/server/src/world/moveGates.ts`·`recall.ts`·`roomFlags.ts`·`hexFlags.ts`, `packages/server/src/ws/plugin.ts`, `packages/server/src/ws/mailNoticeWiring.ts`·`memoNoticeWiring.ts`·`followGroupWiring.ts`·`playTimeWiring.ts`·`sessionLifecycle.ts`·`fsm/`, `packages/server/src/group/`, `packages/server/src/combat/`, `packages/server/src/items/deathDrop.ts`, `packages/server/src/ws/assembleDeathSeams.ts`·`spellPvpGate.ts`, `packages/server/src/ws/handlers/options.ts`·`follow.ts`·`groupTalk.ts`·`attackPlayer.ts`·`meleeSkill.ts`, `packages/server/src/ops/opsEnv.ts`·`opsEnv.test.ts`·`voteAgendaMain.ts`·`voteAgendaCli.test.ts`, `packages/port/`, `data/world/`, `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`composerVote.ts`, `packages/client/src/components/legacyPad.ts`·`streamChannel.ts`·`ChannelFilter.tsx`, `docs/specs/persistence.md`·`save-policy.md`.
- **계획이 더하는 동결**(P-G 검토 결과 고칠 필요가 없는 가드·회귀 테스트): `packages/server/src/ws/infoDeps.test.ts`(:57 키 정확 일치 — `familyDirectory`는 조건부 펼침), `infoDeps.board.test.ts`, `worldNoticeWiring.test.ts`, `worldNoticeLiveWorld.integration.test.ts`, `mailNoticeWiring.test.ts`, `pluginLiveWorld.test.ts`, `commandRegistryDeps.test.ts`, `router.test.ts`, `groupDeps.test.ts`, `packages/server/src/repo/characterRepository.findActiveByName.test.ts`, `packages/server/src/repo/mongoTestDb.testutil.ts`, `packages/server/src/bank/bankLane.ts`, `packages/server/src/info/whoList.ts`, `packages/shared/src/naming/legacyByteWidth.ts`, `packages/shared/src/protocol/chatText.ts`·`payloads.ts`·`mailEvents.ts`(P-M 대체를 적용할 때만 해제), `packages/client/src/components/streamChannel.property.test.ts`·`streamChannel.group.test.ts`, `packages/client/src/commandLine/oracleVerbTable.test.ts`·`helpCommandNo.crosscheck.test.ts`·`interpretCommandLine.test.ts`·`nameInvisibleChars.property.test.ts`, `packages/client/e2e/session.ts`·`stackReset.ts`·`seedObject.ts`.
- `docs/topics/family-guild-membership/spec.md`, `docs/topics/family-guild-membership/spec-decisions.md`.

### P-G 정확 일치 키 가드 (기존 테스트 수정 허용 목록)

**가드 전수 grep** — 계획 작성 시 develop 713817e8에서 아래 명령을 모두 돌렸다. 첫 Story 시작 전 MB에서 다시 돌려 결과를 `$L/guard-grep.txt`에 남기고, 아래 G표에 없는 새 적중이 있으면 P-X로 멈춘다.

```bash
# 이벤트·명령 타입 전수 표(Record·mapped type·스키마 옵션 비교)
grep -rnE "Record<\s*(ServerEvent\['type'\]|EventType|Exclude<EventType|ClientCommand\['type'\])" packages --include='*.ts' --include='*.tsx'
grep -rnE "serverEventSchema\.options|clientCommandSchema\.options" packages --include='*.ts' --include='*.tsx'
# 키 목록 정확 일치
grep -rnE "(EXPECTED_KEYS|SNAPSHOT_KEYS|ALL_TYPES|FLEE_DEPS_KEYS)\b" packages --include='*.ts' --include='*.tsx'
grep -rnE "Object\.keys\([^)]*\)(\.sort\(\))?\)\.toEqual" packages/server/src/ws packages/client/src --include='*.ts' --include='*.tsx'
grep -rnE "COMPOSER_START_TABLE|COMPOSER_BRANCHES" packages/client/src --include='*.test.ts'
grep -rnE "MULTILINE_EVENT_TYPES" packages/client/src --include='*.ts' --include='*.tsx'
# chat:notice kind 전수
grep -rnE "notice\.kind|kind: z\.literal\('statUpgrade'\)" packages --include='*.ts' --include='*.tsx'
# info:result who 필드
grep -rnE "familyId" packages --include='*.test.ts' --include='*.test.tsx'
grep -rlE "marked: (false|true)" packages --include='*.test.ts' --include='*.test.tsx'
# 입력란 동사가 passthrough라는 단언·거부 문구 집합
grep -rnE "패거리|family_(who|member)|boss_family|out_family|fm_out|list_family" packages/client/src --include='*.test.ts' --include='*.test.tsx'
grep -nE "_LOCAL_REJECT" packages/client/src/commandLine/interpretCommandLine.property.test.ts
# PROTOCOL 숫자
grep -rnE "toBe\(73\)|버전은 73" packages/shared/src/protocol --include='*.test.ts'
# 새 컬렉션: Mongo 테스트 정리·인덱스 초기화·부트 번들
grep -rnE "deleteMany\(\{\}\)|listCollections|dropDatabase" packages/server/src --include='*.ts'
grep -rnE "voteStore|VoteRepository|votes\.init" packages/server/src --include='*.ts'
grep -rnE "createIndex" packages/server/src/repo --include='*.ts'
```

**G표 — 적중과 처리** (여기 없는 기존 테스트 파일에는 줄을 더하지도 고치지도 않는다):

| # | 가드 (파일:줄, 713817e8) | 무엇을 정확히 비교하나 | 이 토픽 영향 | 처리 | Story |
|---|---|---|---|---|---|
| G1 | `combatLogFilter.test.ts:13` `EXPECTED: Record<EventType, boolean>`, `:163` `FIXTURES` mapped type, `:716-719` 모든 픽스처 와이어 유효, `:713` `ALL_TYPES` | 이벤트 타입 전수(컴파일+런타임) | 이벤트 4 추가 | EXPECTED `'group:notice': false,`(:164) 뒤 주석 1 + 4행 모두 `false`. FIXTURES `'group:notice'`(:695) 뒤 와이어 유효 객체 4개(`family:composing{step:'leave'}`, `family:result{result:{kind:'applicationCancelled'}}`, `family:notice{notice:{kind:'expelled'}}`, `family:listing{view:{kind:'all', families: []}}`) | 5 |
| G2 | `errorLifetime.test.ts:251` 키 집합 = `serverEventSchema.options` 리터럴, CLEARING(:116 앞)·NON_CLEARING 합 = 전체 | 이벤트 타입 전수(런타임) | 이벤트 4 추가 | CLEARING `'group:members',`(:110) 뒤 `family:composing`·`family:result`·`family:listing` 3행, NON_CLEARING `'group:notice',`(:172) 뒤 `family:notice` 1행(스펙 §3.6 해제 여부) | 5 |
| G3 | `streamChannel.test.ts:22` `EXPECTED: Record<Exclude<EventType,'chat:said'>, StreamChannel>`, `:185`·`:223` `ALL_TYPES` | 이벤트 타입 전수 | 이벤트 4 추가 | `'group:notice': 'game',`(:116) 뒤 4행 `'game'`. `streamChannel.ts`는 기본값 `'game'`(:55)이라 동결 | 5 |
| G4 | `combatLogFilter.ts:16`, `errorLifetime.ts:29` `Record<ServerEvent['type'], boolean>` | 프로덕션 분류표(컴파일) | 이벤트 4 추가 | 삽입 자리 표대로 | 5 |
| G5 | `describeSocialEvent.ts:64-83` `switch (notice.kind)`(기본 갈래 없음, 반환 타입 `string`) | `chat:notice` kind 전수(컴파일) | kind `familyJoined`·`familyLeft` 추가 | `case 'statUpgrade'`(:80-81) 뒤 case 2(원문 `### %s님이 %s에 가입을 하였습니다.`·`### %s님이 %s에서 탈퇴를 하였습니다.`). 서버 `worldNotice.ts`는 kind별 생성 함수뿐이라 바꾸지 않는다(family 핸들러가 이벤트를 직접 만든다) | 5 |
| G6 | `chatNotice.statUpgrade.test.ts`·`streamChannel.property.test.ts:82`·`statUpgrade.test.ts:28` 등 kind 단건 픽스처 | 특정 kind 한 건 | 영향 없음(판별 union에 variant만 는다) | 고치지 않는다 | — |
| G7 | `version.test.ts:5-6`, `index.test.ts:97` | PROTOCOL 숫자 | 73 → 74 | 2줄·1줄 교체 | 5 |
| G8 | `composer.test.ts:286` `Object.keys(COMPOSER_START_TABLE).sort()` 5개, `:287` `Object.keys(COMPOSER_BRANCHES).sort()` 5개 | composer 시작 표·갈래 정확 일치 | `'family:composing'` 행, `family` 갈래 추가 | :286 배열에 `'family:composing'`(정렬 위치: `'board:composing'` 뒤), :287 배열에 `'family'`(`'classChange'` 뒤) — 두 줄 교체(C3) | 10 |
| G9 | `EventLog.tsx:40-60` `MULTILINE_EVENT_TYPES: ReadonlySet<ServerEvent['type']>` | 공백 보존 대상(type 단위) | 여러 줄·정렬 공백 이벤트 | `family:composing`·`family:result`·`family:listing`·`family:notice` 네 type 전부(kind 단위로 가를 수 없다 — 스펙 §3.7 목록의 상위 type). 기존 EventLog 테스트는 고치지 않는다 | 10 |
| G10 | `whoPlayerSchema`(`infoEvents.ts:164` strict) 소비 픽스처 8파일: `infoEvents.test.ts:310`, `titleDescriptionEvents.test.ts:68`, `infoCommand.who.test.ts:67-69`(서버 출력 `toEqual`), `infoWhoLiveWorld.integration.test.ts:155-156`(실소켓 `toEqual`), `describeWhoEvent.test.ts:15-33·51-52·60-66`, `describeWhoEvent.title.test.ts:23`, `describeInfoEvent.test.ts:224`, `App.infoWho.test.tsx:51` | 누구 접속자 키 집합(strict parse·타입·출력 정확 일치) | 필수 `familyName: string \| null` 추가 | 각 객체에 `familyName` 키를 넣는다. 서버 출력 기대값은 표 캐시가 없는 하네스라 모두 `familyName: null`. `describeWhoEvent.test.ts`는 HONG `null`(:21 뒤 삽입), MERLIN `'낭인'`(:30 뒤 삽입 → :51 기대 `[3   ]`을 `[낭인]`으로), ABC는 `familyName: '회용사의회의실'`로 바꾸고 :32 주석·:52 기대 `[1234]`를 `[회용]`(EUC-KR 4바이트 절단)으로, stranger `null`(:66 뒤 삽입) (C2) | 9 |
| G11 | `infoDeps.test.ts:57` `Object.keys(assembleInfoDeps(...))` 정확 일치, `infoDeps.board.test.ts:36` 5인자 호출 | info deps 키 | 6번째 선택 인자 `familyDirectory` | **고치지 않는다**. 인자가 없으면 키를 싣지 않는다(`...(familyDirectory === undefined ? {} : { familyDirectory })`, `board` 선례 :74). 동결로 회귀 가드 | 9 |
| G12 | `markCharacterDirty.test.ts:574` `EXPECTED_KEYS`, `reconnectRevert.testutil.ts:123` `SNAPSHOT_KEYS` | 캐릭터 스냅샷 키 | 캐릭터 스키마 불변(D2), `family`·`familyRecall`은 이미 있다 | 고치지 않는다(동결) | — |
| G13 | `fleeWiring.test.ts:58` `FLEE_DEPS_KEYS`, `liveWorldWiring.test.ts:297·345`, `*Deps.test.ts`의 `Object.keys(deps)`(account·bank·forge·give·groupDeps·incinerate·merchant·movementCommand·peekSteal·renameRemember·shop·talk·trade) | 각 deps 묶음 키 | 그 조립기를 바꾸지 않는다. `LiveWorldWiring`에 선택 필드가 늘지만 묶음 전체 키 비교 테스트는 없다 | 고치지 않는다 | — |
| G14 | `familyId` 적중 중 `moveGates*.test.ts`·`tryMove*.test.ts`·`goGates*.test.ts`·`worldRuntime.test.ts`·`e2eAttackRoute.test.ts`·`move.test.ts` | `MoveGateActor.familyId`(정수, 이동 게이트 입력) | 누구 목록과 다른 타입. 이동 게이트 동결 | 고치지 않는다 | — |
| G15 | `interpretCommandLine.property.test.ts:118-137` `assertWellFormed`(거부 문구가 집합 안), `:154-156` 한글 한 글자 전수 | 입력란 거부 문구 허용 목록 | 새 로컬 거부 `FAMILY_LOCAL_REJECT`(이름 40자 초과 대상). 한 글자 접두: `패` → `패거리누구`(`oracleVerbTable.ts:259`, 첫 접두 일치) → `family:who`(인자 없음) 명령, `가`·`모`는 기존 동사가 먼저 잡는다 | import 1(:21 `TALK_LOCAL_REJECT` 뒤, 알파벳 순 자리 `EQUIP` 뒤도 허용), 집합 상수 1(:32 뒤), `assertWellFormed` `||` 줄 1(:132 뒤) 삽입만(C7). 새 `interpretFamilyCommand.property.test.ts`가 `패`·`패거`·`패거리`·`가입`·`가입허`·`모든`·`모든패` 접두 전수와 40·41자 대상을 따로 고정한다 | 10 |
| G16 | `oracleVerbTable.test.ts:7` 길이 345, `helpCommandNo.crosscheck.test.ts`, `interpretCommandLine.coreVerbs.property.test.ts` | 동사 표 | 동사 표 동결(동사 행이 이미 있다) | 고치지 않는다 | — |
| G17 | `nameInvisibleChars.property.test.ts:62` `CommandType` | 이름 계열 줄의 명령 타입 | 패거리 동사를 쓰지 않는다 | 고치지 않는다 | — |
| G18 | Mongo 정리: 테스트 파일별 `deleteMany({})`(예: `voteRepository.test.ts:48`, `mailRepository.test.ts:51`), 공용 정리 목록 없음(`mongoTestDb.testutil.ts:12-13` "각 테스트 파일이 beforeEach에서 자체 수행") | 컬렉션 격리 | 새 컬렉션 둘 | 새 테스트 파일만 `families`·`familyMembers`를 `beforeEach`에서 비운다. 기존 테스트 파일·하네스 정리 로직은 바꾸지 않는다 | 1·8·9 |
| G19 | 인덱스 초기화: `index.ts:73-76` `init()` 묶음, `mongoSocketHarness.testutil.ts:68-80` `createMongoRepos`(objects·characters·bank·mails만) | 부팅·하네스 인덱스 보장 | `FamilyRepository.init()`(`{name:1}` unique, `{familyId:1, since:1}`) | `index.ts`는 `await votes.init()`(:76) 뒤 `await families.init()` 1줄. 하네스 `createMongoRepos`는 고치지 않고 실소켓 테스트가 직접 `new FamilyRepository(db).init()`(`vote` 선례) | 6·9 |
| G20 | 부트 번들: `index.ts:162-216` `liveWorldDeps`, `mongoSocketHarness.testutil.ts:150-174` 미러 | 묶음 필드 | 선택 필드 `familyStore` | 둘 다 선택 필드 1줄(하네스는 선택 인자 `family?` — C5). 묶음 없으면 패거리 명령 미등록 | 6 |

**행동 회귀 감시(수정하지 않고 통과해야 하는 테스트)**:
- `worldNoticeWiring.test.ts`·`worldNoticeLiveWorld.integration.test.ts`·`mailNoticeWiring.test.ts` — `familyStore`가 없으면 `withFamilyEntry`가 **같은 참조**를 돌려줘 입장·퇴장 공지·편지 알림 순서가 그대로다.
- `pluginLiveWorld.test.ts` — 래퍼가 늘어도 `lifecyclePort`·`entry.hydrate`·`entry.release` 참조가 같다(`withFamilyEntry`는 `place`만 감싼다).
- `infoCommand.*.test.ts`(who 외)·`infoLook*.test.ts` — `familyDirectory` 없이 조립해도 기존 결과가 같다.
- `router.test.ts`·`router.*.test.ts` — `family` 묶음 없이 조립하면 `family:*` 아홉이 미등록(`unknown_type`).
- `voteAgendaCli.test.ts` — `opsOutput.ts`로 옮긴 뒤에도 접속 문자열 가림·종료 코드 단언이 그대로 통과(파일 동결).

### P-T 테스트 기준선

- 첫 Story 시작 전 MB 체크아웃에서 `pnpm test`를 한 번 돌려 패키지별 통과 테스트 수를 `$L/test-baseline.txt`에 남긴다(참고: develop 병합 직후 #400 세션 실측 shared 4971·client 4233·server 13292). 실패가 있으면 착수하지 않고 보고한다.
- 각 Story 커밋 전 `pnpm test`의 패키지별 통과 수가 직전 Story 기록 이상이고 실패 0이다. 기록을 `$L/test-baseline.txt`에 덧붙인다.
- 새·바꾼 테스트에 `.only`·`.skip`·`.todo`가 없다: `added packages | grep -E '\b(it|describe|test)\.(only|skip|todo)\('` exit 1, 출력 없음.
- 커버리지 게이트(vitest `thresholds` 80%)를 패키지별로 통과한다(`pnpm test`가 `--coverage`로 강제).

**새 테스트 파일 전수 표**(모두 새 파일, 400줄 미만):

| Story | 파일 |
|---|---|
| 1 | `packages/shared/src/protocol/familyText.test.ts`, `packages/server/src/repo/familyRepository.test.ts`, `familyRepository.writes.test.ts` |
| 2 | `packages/server/src/family/familyDirectory.test.ts`, `familyStore.test.ts`, `packages/server/src/family/fakeFamilyStore.testutil.ts`(테스트 헬퍼) |
| 3 | `packages/server/src/ops/opsOutput.test.ts`, `familyCli.test.ts`, `familyCli.create.test.ts` |
| 4 | `packages/server/src/family/familyRules.test.ts`, `familyRules.property.test.ts`, `familyReconcile.test.ts`, `familyReconcile.property.test.ts` |
| 5 | `packages/shared/src/protocol/familyCommands.test.ts`, `familyEvents.test.ts`, `familyWire.test.ts`, `chatNotice.family.test.ts`, `packages/client/src/components/describeSocialEvent.family.test.ts` |
| 6 | `packages/server/src/ws/familyDeps.test.ts`, `familyEntryWiring.test.ts`, `router.family.test.ts`, `handlers/familyInfo.test.ts`, `handlers/family.testutil.ts`(헬퍼) |
| 7 | `packages/server/src/ws/handlers/familyJoin.test.ts`, `familyJoin.approve.test.ts` |
| 8 | `packages/server/src/ws/handlers/familyLeave.test.ts`, `familyLeave.expel.test.ts`, `packages/server/src/ws/familyLane.integration.test.ts`, `familyExpelLiveWorld.integration.test.ts` |
| 9 | `packages/server/src/ws/handlers/infoCommand.whoFamily.test.ts`, `packages/client/src/components/describeWhoEvent.family.test.ts`, `packages/server/src/ws/familyLiveWorld.integration.test.ts` |
| 10 | `packages/client/src/commandLine/interpretFamilyCommand.test.ts`, `interpretFamilyCommand.property.test.ts`, `composerFamily.test.ts`, `packages/client/src/components/describeFamilyEvent.test.ts`, `EventLog.family.test.tsx`, `packages/client/e2e/family.spec.ts` |

### P-X 계획 밖 변경이 필요할 때

- P-G G표 밖의 기존 테스트가 실패하면 그 테스트를 고치지 않는다. 구현을 되돌리지도 커밋하지도 않고 멈춘 뒤, 실패한 테스트 이름·단언·원인 추정(특히 `withFamilyEntry` 래퍼, `info:result` 필수 키, 묶음 필드가 원인인지)을 보고한다.
- P-F 동결 파일·P-L 상한·P-A 기대 삭제를 넘어야 구현할 수 있으면 같은 방식으로 멈추고 보고한다(파일·줄·필요한 변경·사유).
- 가드 grep(P-G)에 G표에 없는 새 적중이 생기면(develop 병합 등) 멈추고 보고한다.
- 스펙이 정한 문구·판정 순서와 원본(`legacy/muhan/src/`)이 다르면 원본을 기준으로 하지 말고 멈춰 보고한다(스펙 수정 금지).

### P-V 검증 명령

각 Story 커밋 전 루트에서 아래 다섯이 모두 exit 0이다(실 Mongo 테스트 포함).

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
```

- `pnpm knip`은 `--no-exit-code`라 종료 코드로 판정하지 않는다. Story 10·11에서는 출력에 이 토픽 새 파일 경로가 없어야 한다: `pnpm knip | grep -E 'family|opsOutput'` → 출력 없음, exit 1. Story 1~9에서는 뒤 Story가 쓸 export가 미사용으로 잡힐 수 있어 결과를 `$L/knip-<n>.txt`에만 남긴다.
- `deps:check`(dependency-cruiser `no-circular`): 새 서버 모듈은 `router.ts`를 `import type`으로만 참조한다(`groupDeps.ts`·`familyRegistration.ts`). `family/` 도메인 모듈은 `ws/`를 import하지 않는다.
- e2e(`packages/client/e2e/family.spec.ts`)는 `pnpm test`가 돌리지 않는다. Docker가 있으면 Story 10에서 `pnpm --filter client exec playwright test e2e/family.spec.ts`를 돌려 결과를 기록하고, 없으면 CI e2e job 결과로 확인한다.

### P-B PROTOCOL 세 줄 검사

이 토픽은 PROTOCOL 74로 진행한다(develop 73 + 1). 고칠 곳은 다음뿐이다.

- `packages/shared/src/protocol/version.ts` — 값, 머리 주석의 이 토픽 단락("74 — family-guild-membership: …병합 직전 develop 값(73) + 1이며, 앞서면 develop + 1로 다시 매긴다(D11·§3.10)."). 앞선 토픽 단락은 모두 남긴다.
- `packages/shared/src/protocol/version.test.ts` — 테스트 이름·단언 2줄.
- `packages/shared/src/protocol/index.test.ts` — 번호 단언 1줄.
- `docs/specs/transport-protocol.md` — 31행 값. 상단 bump 목록: 33행 "직전 bump(72 → 73 …)"의 **맨 앞 단어만** "그 전 bump"로 바꾸고, 이 토픽 행을 새 "직전 bump"로 그 **위에** 둔다. 아래 변경 이력 목록(:900-902)은 기존 줄을 모두 보존하고 `  - 73→74: …` 줄을 맨 끝(:902 뒤)에 둔다.

세 줄 검사(Story 11, 재번호 뒤에도):

```bash
F=docs/specs/transport-protocol.md
# ① 상단 bump 행 수 = MB의 행 수 + 1
[ "$(grep -cE '^- (직전|그 전) bump' "$F")" -eq "$(( $(git show "$MB:$F" | grep -cE '^- (직전|그 전) bump') + 1 ))" ]
# ② '직전' 행은 정확히 1개
[ "$(grep -cE '^- 직전 bump' "$F")" -eq 1 ]
# ③ 둘째 bump 행 = MB의 직전 행에서 맨 앞 단어만 바꾼 원문
[ "$(grep -E '^- (직전|그 전) bump' "$F" | sed -n 2p)" = "$(git show "$MB:$F" | grep -E '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')" ]
```

세 줄 모두 exit 0이다. 값 일치 검사(재번호하면 그 값으로):

```bash
grep -cE 'PROTOCOL_VERSION = 74$' packages/shared/src/protocol/version.ts          # 1
grep -cE 'toBe\(74\)' packages/shared/src/protocol/version.test.ts                 # 1
grep -cE 'toBe\(74\)' packages/shared/src/protocol/index.test.ts                   # 1
grep -c 'PROTOCOL_VERSION = 74' docs/specs/transport-protocol.md                    # 1
```

이력 보존 검사: `removed packages/shared/src/protocol/version.ts` 출력이 `-export const PROTOCOL_VERSION = 73` 한 줄뿐이다(69~73 단락 삭제 없음).

### P-M 커밋과 병합 순서 (병행 `monster-talk-cast` #401)

**커밋**:
- 스테이징은 경로를 지정한다: `git add -- <path> …`. `git add -A`·`git add .`·`git commit -a`는 쓰지 않는다.
- 커밋 메시지는 각 Story의 `**Commit**` 제목과 본문을 단일 따옴표 HEREDOC으로 넘긴다.

```bash
git commit -F - <<'COMMIT_MSG'
<제목>

<본문>
COMMIT_MSG
```

- 커밋 전 `git diff --cached --name-only`에 이 Story가 만들거나 바꾼 파일과 추적 토픽 폴더의 진행 표시만 있는지 확인한다.

**병합 순서와 재번호**: #401도 PROTOCOL 74로 진행한다(그 스펙 §3.6). **나중에 병합하는 쪽**이 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 이 토픽이 나중이면:

1. Story 경계(작업 트리 깨끗)에서만 `git merge --no-commit origin/develop` → 충돌 정리 → 병합 커밋. 병합 뒤 P-0의 `MB`를 다시 계산하고 P-L의 B를 다시 잰다(`line-baseline.txt` 덮어쓰기). P-G 가드 grep을 다시 돌린다.
2. 재번호(develop이 74면 이 토픽은 75): `version.ts`의 이 토픽 단락 번호("74 — family-guild-membership" → develop + 1)와 "병합 직전 develop 값(73)" → develop 값, 상수. 앞선 #401 단락은 남기고 이 토픽 단락을 그 뒤에 둔다. `version.test.ts` 이름·단언 2줄, `index.test.ts` 1줄.
3. `transport-protocol.md`: 31행 값. develop에서 온 #401의 "직전 bump" 행은 **맨 앞 단어만** "그 전 bump"로 바꾸고, 이 토픽 행(번호·"병합 직전 develop(…) + 1" 갱신)을 새 "직전 bump"로 그 **위에** 둔다. 아래 변경 이력은 #401 줄을 보존하고 이 토픽 줄을 맨 끝에 둔다.
4. P-B 세 줄 검사와 값 일치 검사를 새 번호로 다시 돌린다.

**공유 파일 충돌**:

| 파일 | #401 자리 | 이 토픽 자리 | 처리 |
|---|---|---|---|
| 번호 4종(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`) | 74 | 74 | 위 재번호 규칙 |
| `events.ts`·`commands.ts` | #401 스펙은 동결(§3.6 "events.ts를 건드리지 않는다") | group 뒤 각 2줄 | 충돌 없음. develop 병합 뒤 `wc -l < packages/shared/src/protocol/events.ts`가 800을 넘으면 아래 대체 규칙 |
| `interpretCommandLine.property.test.ts` | 거부 문구 집합 정리(#401 스펙 Scope "입력란 property 테스트의 거부 문구 집합") | import·집합·`\|\|` 줄 삽입 | 줄 충돌이 나면 양쪽 의도를 모두 남긴다 — #401이 집합 구조를 바꿨으면 그 구조에 `FAMILY_LOCAL_REJECT`를 같은 방식으로 더한다(C7) |
| `index.ts`(shared)·`describeEvent.ts`·`combatLogFilter.ts`(.test)·`errorLifetime.ts`(.test) | talk 근처 | group 뒤 | 자리가 떨어져 줄 충돌이 없다. 나면 양쪽 줄을 모두 남긴다 |
| `docs/specs/command-line-verbs.md` 남는 passthrough 표(:155) | 없음 | #37 행 수정 | — |

**`events.ts`·`commands.ts` 800줄 대체 규칙**(스펙 §3.10): 병합 시점 B + 2가 800을 넘으면 같은 #37 묶음인 우편 이벤트 5행과 주석(`events.ts:749-754`)을 `mailEvents.ts`에 새 묶음 배열 `MAIL_EVENT_SCHEMAS`(`as const` 튜플, 원소 순서 그대로)를 더하고 `events.ts`에서 펼침 1줄 `...mailEvents.MAIL_EVENT_SCHEMAS, // 우편(post-office-mail G2)`로 바꿔 5줄을 되찾는다. union 구성원이 같아 와이어·테스트 불변이다. `commands.ts`(786 + 2)도 같은 규칙을 우편 명령(:757-761, `MAIL_COMMAND_SCHEMAS`)에 적용한다. 적용하면 P-A에 `events.ts` ≤6·`commands.ts` ≤5, P-F에서 `mailEvents.ts`·`mailCommands.ts`를 해제하고 PR 본문에 적는다.

## Story List

### [x] Story 1: 패거리 원문 문구 표와 두 컬렉션 저장소

- **Type**: tdd
- **Goal**: 원문 문구 표 `FAMILY_TEXT`·상수·이름 스키마를 shared에 두고, `families`·`familyMembers` 경계 스키마·인덱스·읽기·조건부 쓰기를 가진 `FamilyRepository`를 만든다(G1 데이터, §3.1·§3.2, D2·D6·D7·D8).
- **Tasks**:
  - [x] T1.1 — Create familyText.ts with FAMILY_TEXT, constants, and familyNameSchema
    - 새 `packages/shared/src/protocol/familyText.ts`(< 220줄): 상수 `FAMILY_ID_MIN = 1`·`FAMILY_ID_MAX = 15`·`FAMILY_NAME_MAX_BYTES = 14`·`FAMILY_DISSOLVED_BOSS = '*해체*'`·`FAMILY_SUBSIDY_UNIT = 10_000`·`FAMILY_LEAVE_FEE_MULTIPLIER = 2`·`FAMILY_SUBSIDY_UNITS_MAX = 10_000`. `familyNameSchema` = 1자 이상, `legacyByteWidth`(`shared/naming/legacyByteWidth.ts`) ≤ 14, 공백 없음, `containsForbiddenNameChars` 거부, `*해체*`와 같으면 거부.
    - `FAMILY_TEXT`: 스펙 §1.1.2~§1.1.6 표의 문구 전부 — J1~J9(`command11.c:505-580`), A1~A6(`:602-647`), L1~L7(`:680-724`), X1~X6(`command12.c:169-231`), W1~W5(`command11.c:788-843`), M1~M2(`command12.c:311-335`), F1(`command11.c:847-865`), WH `[중립]`(`command5.c:470-478`). 보간 문구는 `(n: string) => string`·`(gold: number) => string`. 원문 띄어쓰기·끝 공백(`가입 신청을 하였습니다. `, `패거리의 이름을 입력해 주십시요.  `)을 그대로 둔다. 포트 문구 `busy: '패거리 일을 보고 있습니다. 잠시 후 다시 하세요.'`(C1) 1개만 원문 밖이며 주석으로 표시한다. 항목마다 원본 줄 번호 주석.
    - `packages/shared/src/protocol/index.ts` :419 뒤에 문구 블록 export(`FAMILY_TEXT`·상수·`familyNameSchema`).
    - 새 테스트 `familyText.test.ts`: 키 집합 정확 일치(`Object.keys(FAMILY_TEXT).sort()`), 고정 문구 전부와 보간 문구(`'가람'`·`'사악파'`·`123456`)를 스펙 표와 문자 단위 대조(`it.each`, 행 이름에 `// command11.c:<줄>`), `familyNameSchema` 경계(한글 7자 = 14바이트 통과, 8자 거부, ASCII 14·15자, 공백·제어문자·`*해체*` 거부, 빈 문자열 거부).
  - [x] T1.2 — Create FamilyRepository with strict boundary schemas and indexes
    - 새 `packages/server/src/repo/familyRepository.ts`(< 360줄): `voteRepository.ts` 선례. 컬렉션 `families`(`_id` int 1..15, `name`, `bossName`, `subsidyUnits` int 0..10000, `dissolved`, `createdAt`, `updatedAt` — `z.strictObject`)와 `familyMembers`(`_id` 캐릭터 id, `familyId` int 1..15, `status: 'member' | 'applicant'`, `since: Date` — strict). 읽은 문서는 경계 스키마로 parse한다(실패는 던진다).
    - `init()`: `families` `{ name: 1 }` unique, `familyMembers` `{ familyId: 1, since: 1 }`.
    - 읽기: `listFamilies()`(`_id` 오름차순), `getFamily(id)`, `findFamilyByName(name)`(완전 일치), `findMembership(characterId)`, `listMembershipsOf(familyId)`(`since` 오름차순, member·applicant 모두), `findMembershipsIn(familyId, characterIds)`(`$in`), `countMemberships(familyId)`(`{ members, applicants }`).
    - 조건부 쓰기(필터에 `_id`·`familyId`·`status`를 모두 넣어 경쟁해도 한 번만 성공, 반환 `boolean`): `insertApplicant(characterId, familyId, now)`(없을 때만 — `insertOne` duplicate key를 `false`로), `cancelApplication`, `promoteApplicant`, `demoteMember`, `removeMember`, `restoreMember(characterId, familyId, since)`.
    - 운영 쓰기(Story 3 CLI 전용): `putFamily(doc)`(번호 `_id` replace upsert), `setBoss(id, bossName, now)`, `setSubsidy(id, units, now)`, `dissolveFamily(id, now)`(`dissolved: true` + 그 번호 소속 행 `deleteMany`, 지운 수 반환), `upsertBossMembership(characterId, familyId, now)`(없거나 같은 패거리 applicant면 member로, `since`는 기존 행 값 유지).
    - 새 테스트 `familyRepository.test.ts`(실 Mongo, `createMongoTestDb`, `beforeEach` 두 컬렉션 `deleteMany({})` — G18): 인덱스 둘 존재(`listIndexes`), 경계 parse(여분 키·범위 밖 `_id` 문서를 직접 넣으면 읽기가 던진다), 명부 순서(`since`), `$in` 조회, 이름 unique 위반.
    - 새 테스트 `familyRepository.writes.test.ts`(실 Mongo): 조건부 쓰기 여섯 각각 성공·실패 조건, **경쟁**: 같은 캐릭터 `insertApplicant` 두 개를 `Promise.all` → 정확히 하나 `true`, 같은 신청자 `promoteApplicant` 두 개 → 하나 `true`, `removeMember` 두 개 → 하나 `true`. `dissolveFamily`가 그 번호 행만 지운다, `upsertBossMembership`(신규·같은 패거리 applicant 승격·`since` 보존).
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] `git diff --name-only --diff-filter=A "$MB" -- packages/shared/src/protocol/familyText.ts packages/shared/src/protocol/familyText.test.ts packages/server/src/repo` 출력이 다섯 줄(`familyText.ts`·`familyText.test.ts`·`familyRepository.ts`·`familyRepository.test.ts`·`familyRepository.writes.test.ts`)
  - [x] 경쟁 검증: `grep -c 'Promise.all' packages/server/src/repo/familyRepository.writes.test.ts` 출력 3 이상이고 `pnpm --filter server exec vitest run src/repo/familyRepository.writes.test.ts` exit 0
  - [x] 캐릭터 문서 미변경 검증: `added packages/server/src/repo/familyRepository.ts | grep -E "collection\('characters'\)|'characters'"` exit 1, 출력 없음
  - [x] P-A: 이 Story 기존 파일(`packages/shared/src/protocol/index.ts`) 삭제 0
  - [x] P-L(`index.ts` 누적 +30 이하)·P-F·P-G(기존 테스트 변경 없음)·P-T·P-X 통과
- **Done**: b5fb7653ebfd901da0f56d86639c4826c2e860c6
- **Commit**: `feat(server): 패거리 원문 문구와 패거리·소속 문서 저장소를 더한다`
  ```
  원본 패거리 표와 명부 파일을 families·familyMembers 두 컬렉션으로 옮긴다.
  strict 경계 스키마와 인덱스를 두고, 신청·허가·탈퇴·추방이 경쟁해도 한
  번만 성공하도록 소속 행 쓰기를 모두 조건부로 만든다. 원본 문구 표와
  이름·번호·보조금 상수는 shared에 둔다.

  Refs #37
  ```

### [x] Story 2: 패거리 저장소 계약과 표 캐시

- **Type**: tdd
- **Goal**: 핸들러·CLI·접속 정리가 쓰는 `FamilyStore` 계약(패거리 저장소 + 캐릭터 이름·직업·존재 조회)과 동기 소비처용 표 캐시 `FamilyDirectory`를 만든다(§3.1·§3.3, D3·D5, C9·C10).
- **Tasks**:
  - [x] T2.1 — Implement createFamilyDirectory with refresh, interval, and stop
    - 새 `packages/server/src/family/familyDirectory.ts`(< 120줄): `get(id: number | undefined)`·`list()`·`replace(docs)`·`upsert(doc)`·`start(onError)`·`stop()`. `start`는 1회 `refresh` 후 `setInterval(refresh, 60_000)`(타이머 `unref()`), `refresh` 실패는 `onError`로만 알린다(던지지 않는다). `stop`은 타이머를 지우고 두 번 불러도 안전하다. 시계·타이머 seam(`setInterval`·`clearInterval`)을 선택 인자로 받는다.
    - 새 테스트 `familyDirectory.test.ts`(`vi.useFakeTimers`): 부팅 refresh, 60초마다 refresh, `stop` 뒤 더 부르지 않음, refresh reject가 `onError` 1회·타이머 유지, `replace`·`upsert`가 `get`에 반영, 없는 번호·`undefined` → `undefined`.
  - [x] T2.2 — Implement createFamilyStore composing repository, characters, and directory
    - 새 `packages/server/src/family/familyStore.ts`(< 200줄): `FamilyStore` = `FamilyRepository`의 읽기·조건부 쓰기(운영 쓰기 제외) + `findActiveCharacter(name)`(`CharacterRepository.findActiveByName` 위임) + `listRoster(familyId)`(member 행만, 행마다 `findById`, `status === 'deleted'`·`null` 제외, `{ name, class }`를 `since` 순서로 — C10) + `directory: FamilyDirectory`. `listFamilies()`는 결과로 `directory.replace`, `getFamily(id)`는 `directory.upsert`(없으면 그대로)를 부른다(§3.3 "명령이 읽을 때마다").
    - 새 헬퍼 `packages/server/src/family/fakeFamilyStore.testutil.ts`(< 250줄): 메모리 Map 기반 `FamilyStore` 구현(조건부 쓰기 의미가 실 저장소와 같다, 호출 기록·지연 주입 훅 `beforeWrite` 포함). Story 6~8 핸들러 테스트가 쓴다.
    - 새 테스트 `familyStore.test.ts`: 실 Mongo(`createMongoTestDb`)로 `listRoster`(삭제 캐릭터 제외, 가입 순서, 현재 직업), `listFamilies`·`getFamily`가 디렉터리를 갱신, `findActiveCharacter` 위임. 가짜 저장소가 같은 시나리오에서 같은 결과를 낸다(계약 대조 `describe.each([real, fake])`).
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 도메인 순수성 검증: `added packages/server/src/family | grep -E "from '\.\./ws/|Math\.random"` exit 1, 출력 없음
  - [x] 캐릭터 저장소 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/repo/characterRepository.ts packages/server/src/repo/characterRepository.findActiveByName.test.ts` exit 0
  - [x] 주기 갱신 검증: `familyDirectory.test.ts`에 60초 경과 단언과 `stop` 뒤 미호출 단언이 있고 통과
  - [x] P-A: 이 Story는 기존 파일을 바꾸지 않는다
  - [x] P-L·P-F·P-G(기존 테스트 변경 없음)·P-T·P-X 통과
- **Done**: 70258359839cc2d700ddc0b80019a5e02c58a00a
- **Commit**: `feat(server): 패거리 저장소 계약과 누구 목록용 표 캐시를 더한다`
  ```
  패거리·소속 저장소와 캐릭터 이름·직업 조회를 한 계약으로 묶는다. 명부는
  가입 순서로 현재 이름·직업을 읽고 삭제된 캐릭터를 뺀다. 동기 소비처가
  쓰는 패거리 표 캐시는 부팅 때와 60초마다, 그리고 명령이 표를 읽을
  때마다 갱신한다.

  Refs #37
  ```

### [x] Story 3: 운영 CLI ops:family와 운영 CLI 공용 출력 분리

- **Type**: tdd
- **Goal**: `ops:family` 여섯 하위 명령(`list`·`show`·`create`·`boss`·`subsidy`·`dissolve`, 파괴적 명령은 `--yes` 없으면 미리 보기)을 만들고, 투표 CLI의 공용 출력(`EXIT_FAILURE`·`dbErrorLine`)을 `ops/opsOutput.ts`로 옮긴다(G1 운영, §3.8, D7·D8·D17).
- **Tasks**:
  - [x] T3.1 — Extract EXIT_FAILURE, errorMessage, and dbErrorLine into opsOutput.ts
    - 새 `packages/server/src/ops/opsOutput.ts`(< 40줄): `EXIT_FAILURE = 2`, `CONNECTION_STRING_PATTERN`, `errorMessage`, `dbErrorLine`(본문은 `voteAgendaCli.ts:47-63`을 그대로 옮긴다).
    - `voteAgendaCli.ts`: P-A 표대로 :30·:47-64 삭제, 머리 import 1줄 + `export { dbErrorLine, EXIT_FAILURE }` 1줄. `voteAgendaMain.ts`·`voteAgendaCli.test.ts`는 바꾸지 않는다(재노출로 그대로 import된다).
    - 새 테스트 `opsOutput.test.ts`(투표 테스트의 단언을 옮기지 않고 새로 쓴다): `mongodb://user:pw@host/db`·`mongodb+srv://…` 가림, 스킴만 따옴표로 묶은 `"mongodb://"`는 가리지 않음, 줄바꿈·연속 공백 한 칸, `Error` 아닌 값, `EXIT_FAILURE === 2`.
  - [x] T3.2 — Implement runFamilyCli with six subcommands and preview mode
    - 새 `packages/server/src/ops/familyCli.ts`(< 380줄): `voteAgendaCli.ts` 모양. deps `{ repo: Pick<FamilyRepository, …>, characters: Pick<CharacterRepository, 'findActiveByName'>, now, out, err }`. 종료 코드 0 성공, 1 사용법·상태·미리 보기, 2 DB(`opsOutput`). 사용법 문구는 스펙 §3.8 블록 그대로.
    - 검증: 번호 1~15 정수(`/^\d+$/`), 이름 `familyNameSchema`, 보조금 0~10000 정수, 두목은 `findActiveByName` 결과의 `name`이 입력과 **완전 일치**할 때만(대소문자 후보로 다른 이름이 잡히면 거부).
    - `list`: 번호·이름·두목·보조금·해체·인원(member)·신청(applicant). `show <번호>`: 문서 + 명부(`listMembershipsOf`. 각 행은 소속 행 id(= 캐릭터 id)·상태·가입 시각만 보인다. CLI는 캐릭터 문서를 읽지 않아 deps에 `findById`를 두지 않는다).
    - `create <번호> <이름> <두목> <보조금> [--yes]`: 쓰는 중(해체 아님) 번호 거부, 다른 번호가 같은 이름이면 거부, 해체된 번호는 미리 보기에 "해체된 패거리를 덮어씁니다", 두목이 다른 패거리 소속·신청이면 거부(그쪽 정리 안내), `--yes`면 `putFamily` + `upsertBossMembership`.
    - `boss <번호> <두목> [--yes]`: 같은 두목 규칙, 해체된 번호 거부, 옛 두목 행은 그대로(패거리원으로 남는다). `subsidy <번호> <보조금> [--yes]`. `dissolve <번호> [--yes]`: 미리 보기에 지울 행 수와 "접속 중인 소속원은 다음 접속이나 패거리 명령 때 풀린다".
    - 캐릭터 문서를 쓰지 않는다(D3): deps에 쓰기 메서드를 받지 않는다.
  - [x] T3.3 — Add familyMain.ts entry, ops:family script, and coverage exclusion
    - 새 `packages/server/src/ops/familyMain.ts`(< 60줄): `voteAgendaMain.ts` 모양 — `parseOpsEnv` → `connectMongo` → 대상 DB 표시(stderr) → `FamilyRepository.init()` → `CharacterRepository(conn.db, new ObjectRepository(conn.db, new Map(), { warn }))`(이름 조회만 쓴다) → `runFamilyCli` → `conn.close()`. env 실패·DB 실패는 `EXIT_FAILURE`.
    - `packages/server/package.json` :13 뒤 `"ops:family": "tsx --env-file-if-exists=../../.secrets/dev/.env src/ops/familyMain.ts"`(:13 끝 쉼표 — P-A 1).
    - `packages/server/vitest.config.ts` :24 뒤 `'src/ops/familyMain.ts',`(C6).
    - 새 테스트 `familyCli.test.ts`(실 Mongo `FamilyRepository` + `CharacterRepository` 시드): 사용법·알 수 없는 하위 명령·남는 인자 1, `list`·`show` 출력, `subsidy`·`dissolve` 미리 보기 1·`--yes` 0, 해체 후 소속 행 0, DB 오류(닫힌 연결) → 2와 가린 접속 문자열. 새 테스트 `familyCli.create.test.ts`: `create`·`boss`의 검증(번호 0·16·`1a`, 이름 15바이트, 보조금 10001, 두목 없음·삭제·대소문자만 다름), 쓰는 중 번호 거부, 해체 번호 덮어쓰기, 다른 패거리 소속 두목 거부, 같은 패거리 신청자 두목 승격, 캐릭터 컬렉션 문서가 실행 전후 같음(`find().toArray()` 비교).
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 투표 CLI 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ops/voteAgendaMain.ts packages/server/src/ops/voteAgendaCli.test.ts packages/server/src/ops/opsEnv.ts` exit 0이고 `pnpm --filter server exec vitest run src/ops` exit 0
  - [x] 줄 수 검증: `wc -l < packages/server/src/ops/voteAgendaCli.ts` 출력 207 이하
  - [x] 스크립트 검증: `grep -c '"ops:family": "tsx --env-file-if-exists=../../.secrets/dev/.env src/ops/familyMain.ts"' packages/server/package.json` 출력 1
  - [x] 캐릭터 문서 미변경 검증: `familyCli.create.test.ts`에 캐릭터 컬렉션 전후 비교 단언이 있고 통과
  - [x] P-A: `voteAgendaCli.ts` 19(:30, :47-64), `package.json` 1(:13), `vitest.config.ts` 0, 그 밖 이 Story 기존 파일 삭제 0
  - [x] P-L(Story 3 행)·P-F·P-G·P-T·P-X 통과
- **Done**: 50651be2e22a45c9beac0b169e792dc1d1b6d2f3
- **Commit**: `feat(server): 패거리 운영 CLI를 더하고 운영 CLI 공용 출력을 분리한다`
  ```
  운영자가 패거리를 만들고 두목·가입보조금을 정하고 해체하는 ops:family
  여섯 하위 명령을 더한다. 파괴적 명령은 --yes가 없으면 미리 보기만 하고
  캐릭터 문서는 쓰지 않는다. 종료 코드와 접속 문자열을 가린 DB 오류 줄은
  ops/opsOutput.ts로 옮겨 투표 CLI와 함께 쓴다.

  Refs #37
  ```

### [x] Story 4: 가입·허가·탈퇴·추방·조회 순수 판정과 소속 정리

- **Type**: tdd
- **Goal**: 원본 판정 순서를 문자열 없는 순수 함수로 옮기고, 소속 행·패거리 문서로 거울과 두목을 계산하는 `reconcileFamily`를 만든다(G2·G3·G4 판정, §3.4·§3.5, D4·D8·D9).
- **Tasks**:
  - [x] T4.1 — Implement reconcileFamily returning mirror, isBoss, and dropMembership
    - 새 `packages/server/src/family/familyReconcile.ts`(< 80줄): 스펙 §3.4 표 네 행 그대로. `isBoss` = 결과 거울이 켜졌고 `family.bossName === character.name`. 입력 불변, `familyRecall` 미참조.
    - 새 테스트 `familyReconcile.test.ts`: 표 네 행(`// player.c:69-82`), 두목 이름 대소문자 다름 → 두목 아님(`strcmp`), 해체 문서의 두목 → 거울 null·두목 아님, 거울이 다른 번호를 가리키던 캐릭터 → 소속 행 번호로 교정.
    - 새 테스트 `familyReconcile.property.test.ts`(fast-check): 정리 멱등(결과 거울로 다시 넣어도 같은 결과), 거울은 소속 행 `member` + 해체 아닌 문서일 때만 켜짐, `isBoss`이면 거울이 켜짐, `dropMembership`이면 거울 null.
  - [x] T4.2 — Implement judge functions for join, approve, leave, expel, who, roster
    - 새 `packages/server/src/family/familyRules.ts`(< 300줄): `judgeJoinOpen`·`judgeApply`·`judgeApprove`·`judgeLeave`·`judgeExpel`·`judgeFamilyWho`·`judgeRoster`. 반환은 `kind` 판별 union(거부 kind는 J1·J2·J4·J5·J7, A1~A5, L1·L3·L6, X1~X6, W1~W3, M1에 1:1, 통과는 필요한 값 — 보조금 냥 `subsidyUnits × FAMILY_SUBSIDY_UNIT`, 탈퇴비 `× 2`). 판정 순서는 스펙 §3.5 표 그대로(예: A1 두목 아님이 A2 빈 대상보다 먼저, L2 신청 취소는 확인 질문 전). 가시성(`isFoundByWhois`)·접속 여부는 입력 불리언으로 받는다(호출자가 계산). rng·시계·문자열 미사용.
    - 새 테스트 `familyRules.test.ts`: 원본 줄 번호 대조 표 — J1~J9(`command11.c:505-580`)·A1~A6(`:602-647`)·L1~L7(`:680-724`)·X1~X6(`command12.c:169-231`)·W1~W5(`command11.c:788-843`)·M1~M2(`command12.c:311-335`)·F1(`command11.c:847-865`) 행마다 한 케이스(`it.each`, 행 이름에 `// <파일>:<줄>`). 각 케이스는 검증 대상보다 앞선 판정을 모두 통과하는 입력으로 만든다(다층 가드 원칙, `.harness/rules/testing.md`). 금액 경계(소지금 = 보조금 → 통과, 보조금 − 1 → A5, 소지금 = 탈퇴비 → 통과).
    - 새 테스트 `familyRules.property.test.ts`: 허가 보조금 보존(두목 감소분 = 대상 증가분 = `subsidyUnits × 10000`), 탈퇴 뒤 소지금 = 이전 − `subsidyUnits × 20000` ≥ 0, 거부 결과는 금액을 싣지 않는다, 임의 입력에서 던지지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 원본 대조 검증: `grep -cE '// (command11|command12)\.c:' packages/server/src/family/familyRules.test.ts` 출력 37 이상(J9·A6·L7·X6·W5·M2·F1 행 합)
  - [x] 순수성 검증: `added packages/server/src/family/familyRules.ts packages/server/src/family/familyReconcile.ts | grep -E "FAMILY_TEXT|Date\.now|Math\.random|from '\.\./ws/"` exit 1, 출력 없음
  - [x] P-A: 이 Story는 기존 파일을 바꾸지 않는다
  - [x] P-L·P-F·P-G(기존 테스트 변경 없음)·P-T·P-X 통과
- **Done**: 83c1f487dbe32a604519bcca5cc084f011578cd1
- **Commit**: `feat(server): 패거리 명령 판정과 소속 정리를 순수 함수로 옮긴다`
  ```
  패거리가입·가입허가·패거리탈퇴·패거리추방·패거리누구·패거리원의 원본
  판정 순서를 문자열 없는 순수 함수로 둔다. 소속 정리는 소속 행과 패거리
  문서로 캐릭터 거울을 다시 계산하고, 두목은 이름 완전 일치로 매번 정한다.

  Refs #37
  ```

### [x] Story 5: 패거리 명령·이벤트 와이어와 클라이언트 전수 분류

- **Type**: tdd
- **Goal**: 명령 9·이벤트 4를 묶음 배열로 등록하고 `chat:notice` kind 2를 더해 PROTOCOL을 74로 올리며, 클라이언트 이벤트 전수 표·공지 문구 switch에 분류를 넣는다(G5 와이어, §3.6, D11·D13).
- **Tasks**:
  - [x] T5.1 — Create familyCommands.ts with nine command schemas and FAMILY_COMMAND_SCHEMAS
    - 새 `packages/shared/src/protocol/familyCommands.ts`(< 110줄): 스펙 §3.6 명령 아홉(모두 `z.strictObject`, `id?` 상관 키). `approve`·`expel`의 `target`은 `string(0..CHARACTER_NAME_MAX)`(빈 문자열 허용), `who`의 `target`은 선택 `string(1..CHARACTER_NAME_MAX)`, `apply.name`은 `familyNameSchema`. 묶음 `FAMILY_COMMAND_SCHEMAS = [...] as const`.
    - 새 테스트 `familyCommands.test.ts`: 아홉 각각 정상·여분 키 거부·`id` 문자열 아님 거부, 대상 0·40·41자, `who` 빈 대상 거부, `apply.name` 15바이트 거부.
  - [x] T5.2 — Create familyEvents.ts with four event schemas and FAMILY_EVENT_SCHEMAS
    - 새 `packages/shared/src/protocol/familyEvents.ts`(< 180줄): `family:composing`·`family:result`·`family:notice`·`family:listing`(스펙 §3.6 형태, `step`·`result.kind`·`notice.kind`·`view.kind` 판별 union, 모두 strict, correlationId 없음). 이름은 1..`CHARACTER_NAME_MAX` + `containsForbiddenNameChars` 거부(이 파일 안에서 같은 판정으로 만든다 — `chatEvents.ts`의 비공개 함수는 import하지 않는다), 패거리 이름은 `familyNameSchema`, `gold` 0 이상 정수, `class` 0..12. 묶음 `FAMILY_EVENT_SCHEMAS = [...] as const`.
    - 새 테스트 `familyEvents.test.ts`: 이벤트별 정상·여분 키, kind 전부, `boss: null`(해체), `people`·`members`·`families` 빈 배열.
  - [x] T5.3 — Add familyJoined and familyLeft notice kinds to chatEvents.ts
    - `chatEvents.ts`: import 1(`familyNameSchema`), :195 뒤 kind 2(`{ kind, name: characterNameSchema('chat:notice.name'), family: familyNameSchema }`).
    - 새 테스트 `chatNotice.family.test.ts`: 두 kind 정상·여분 키·빈 이름 거부.
  - [x] T5.4 — Register family bundles in unions, re-export, and bump PROTOCOL to 74
    - `commands.ts`: import 1(:20 뒤), 펼침 1(:766 뒤, `...familyCommands.FAMILY_COMMAND_SCHEMAS, // 패거리(family-guild-membership §3.6)`). `events.ts`: import 1(:60 뒤), 펼침 1(:760 뒤). 펼침이 `z.discriminatedUnion` 배열 인자에서 타입을 잃지 않는지 `type-check`로 확인한다. `index.ts` :419 뒤(Story 1 블록 다음) 명령·이벤트 export 블록 둘(스키마·묶음·이벤트 타입).
    - `version.ts`: :110 뒤 ` *` + 74 단락("74 — family-guild-membership: 패거리 명령 family:joinOpen·apply·approve·leaveOpen·leave·expel·who·members·list와 이벤트 family:composing·result·notice·listing, chat:notice kind familyJoined·familyLeft, info:result who familyName. 판별 union variant·공지 kind·strict 새 키로 구버전이 거부한다. 병합 직전 develop 값(73) + 1이며, 앞서면 develop + 1로 다시 매긴다(D11)."), :112 값 74. `version.test.ts` :5·:6, `index.test.ts:97`.
    - 새 테스트 `familyWire.test.ts`: 명령 아홉이 `clientCommandSchema`, 이벤트 넷이 `serverEventSchema`를 통과·거부, 묶음 배열 길이 9·4, 서버 명령 판별 키 중복 없음.
  - [x] T5.5 — Classify family events in client exhaustive tables and notice switch
    - `combatLogFilter.ts` :205 뒤 주석 1 + 4행 모두 `false`. `errorLifetime.ts` :273 뒤 주석 1 + 4행(`composing`·`result`·`listing` true, `notice` false — 스펙 §3.6).
    - `describeSocialEvent.ts` :81 뒤 case 2(원문 `### ${name}님이 ${family}에 가입을 하였습니다.`(`command11.c:642`)·`### ${name}님이 ${family}에서 탈퇴를 하였습니다.`(`:722`) — `FAMILY_TEXT` 보간 함수 사용).
    - 기존 테스트는 G1·G2·G3·G7 행만 고친다. 새 테스트 `describeSocialEvent.family.test.ts`: 두 kind 문구가 `FAMILY_TEXT`와 같음.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] P-B 값 일치 검사 중 `version.ts`·`version.test.ts`·`index.test.ts` 세 줄이 각각 1을 출력하고, 이력 보존 검사가 `-export const PROTOCOL_VERSION = 73` 한 줄뿐
  - [x] 줄 상한 검증: `wc -l < packages/shared/src/protocol/events.ts` 출력 800 이하, `wc -l < packages/shared/src/protocol/commands.ts` 출력 800 미만
  - [x] 묶음 등록 검증: `grep -cE '^\s+\.\.\.family(Commands|Events)\.FAMILY_(COMMAND|EVENT)_SCHEMAS,' packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts` 각 파일 1
  - [x] 서버 미등록 검증: `grep -rnE "'family:(joinOpen|apply|approve|leaveOpen|leave|expel|who|members|list)'" packages/server/src --include='*.ts'` exit 1, 출력 없음
  - [x] 스트림 채널 보존 검증: `git diff --exit-code "$MB" -- packages/client/src/components/streamChannel.ts packages/client/src/components/streamChannel.property.test.ts` exit 0
  - [x] P-A: `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1, 그 밖 이 Story 기존 파일 삭제 0
  - [x] P-L(Story 5 행)·P-F·P-G(G1~G5·G7만)·P-T·P-X 통과
- **Done**: bf5077c19b58338dc3a6e968305163ba7945fc73
- **Commit**: `feat(shared): 패거리 명령·이벤트와 가입·탈퇴 공지를 와이어에 더한다`
  ```
  패거리가입·가입허가·패거리탈퇴·패거리추방·조회 명령 아홉과 대화 단계·
  결과·통지·목록 이벤트 넷을 묶음 배열로 등록하고, 전 서버 공지에 가입·
  탈퇴 kind를 더한다. 구버전이 거부하므로 프로토콜 버전을 74로 올리고
  클라이언트 이벤트 전수 표와 공지 문구에 분류를 넣는다.

  Refs #37
  ```

### [x] Story 6: 패거리 묶음 조립·접속 소속 정리·조회 명령 연결

- **Type**: tdd
- **Goal**: 패거리 deps·등록 함수·접속 정리 래퍼를 만들고 부팅 → 묶음 → 명령 deps → 라우터로 연결한 뒤, 조회 명령 셋(패거리누구·패거리원·모든패거리)을 원본 순서로 처리한다(G2·G4, §3.3·§3.4·§3.5 who·members·list, D3·D5·D9·D15).
- **Tasks**:
  - [x] T6.1 — Create assembleFamilyDeps with lane and registerFamilyHandlers
    - 새 `packages/server/src/ws/familyDeps.ts`(< 110줄): `FamilyHandlerDeps` = 시전 deps의 `liveRegistry`·`sendToCharacter`·`now`·`resolveActorFlags`·`markCharacterDirty`·`logger` + 아이템 deps의 `markCharacterDirtyRelocating` + `store: FamilyStore` + `lane: BankLane`(키 = 패거리 번호 문자열, 모르면 `'0'`, `onTaskError`는 로그 1건). `assembleFamilyDeps(castDeps, itemDeps, store | undefined)` — 저장소가 없으면 `undefined`(`voteDeps.ts` 선례).
    - 새 `packages/server/src/ws/familyRegistration.ts`(< 80줄): `registerFamilyHandlers(registry, deps)`. 이 Story는 `family:who`·`family:members`·`family:list` 3행을 등록한다(Story 7·8이 행을 더한다). `CommandRegistry`는 `import type`.
    - 새 헬퍼 `packages/server/src/ws/handlers/family.testutil.ts`(< 250줄): 가짜 저장소(Story 2) + 라이브 레지스트리 + 송신 기록 + 레인 + 가시성 플래그 조립.
    - 새 테스트 `familyDeps.test.ts`: 필드 참조 동일(`toBe`), 키 집합 정확 일치, 저장소 없으면 `undefined`, 레인 작업 예외가 로그 1건·레인 계속.
  - [x] T6.2 — Implement who, members, and list handlers in familyInfo.ts
    - 새 `packages/server/src/ws/handlers/familyInfo.ts`(< 300줄): 스펙 §3.5 `family:who`·`family:members`·`family:list` 흐름. 핸들러는 `[]`를 동기로 돌려주고 레인 안에서 비동기로 처리한 결과를 `sendToCharacter`로 보낸다(투표·사용자정보 선례). 레인이 차면(`BankLaneFullError`) `ruleRejected(FAMILY_TEXT.busy, id)`(C1). 행위자 정리(§3.4)는 공용 함수 `reconcileActor(deps, characterId)`(같은 파일 또는 `familyActor.ts` < 120줄)로: 소속 행·문서를 읽어 `reconcileFamily` → `dropMembership`이면 `removeMember`/`cancelApplication` → 거울이 바뀌었으면 **같은 동기 구간에서** 라이브 재조회 후 `liveRegistry.register({ ...live, character: setFamily(character, id) })` + `markCharacterDirty`. 은신을 풀지 않는다.
    - W1 실명은 인자 유무와 무관하게 맨 먼저(`PBLIND`, `composeCharacterFlags`). W2는 대상 소속 행·문서만 읽고 대상 거울은 고치지 않는다. "대상 없음" → `FAMILY_TEXT` A3 문구, "소속·신청 없음" → W2 문구, 둘 다 `error{rule_rejected}`(스펙 §3.5 끝 절). W5는 라이브 레지스트리 중 연결 있는 사람(유예 중 끊긴 사람 제외 — 연결 리졸버로 판정)만, 같은 번호 소속 행을 `findMembershipsIn`(`$in`)으로 한 번에 읽는다. `family:list`는 자격 검사 없이 전체 문서(해체는 `boss: null`).
    - 새 테스트 `familyInfo.test.ts`: W1~W5·M1~M2·F1 행(핸들러 수준 — 송신 대상·이벤트·`id` 반향), W1이 인자 있는 경우에도 먼저, W2 가시성(DM 투명·감지 없는 투명 → 이용중 아님), W5 끊긴 사람 제외·투명·DM 투명 포함·본인 포함, M2 오프라인 포함·삭제 캐릭터 제외, 행위자 정리(해체된 소속 → 거울 끔 + dirty 1회 + 행 삭제, 운영자가 넣은 두목 행 → 거울 켬), 레인 가득 참 → busy 문구.
  - [x] T6.3 — Create withFamilyEntry reconciling membership after new placement
    - 새 `packages/server/src/ws/familyEntryWiring.ts`(< 130줄): `withFamilyEntry(wiring)` — `familyStore`가 없으면 **같은 참조**를 돌려준다. 새 배치 판정은 `mailNoticeWiring.ts:52-75`와 같다(내부 `place` 호출 **전** 레지스트리에 없던 캐릭터만, rebind 제외, 캐릭터별 배치 세대 Map). 배치 뒤 비동기로 `reconcileActor`를 돌리고, 풀린 때 세대가 다르거나 레지스트리에 없으면 적용하지 않는다. 실패는 `safeLogError` 1건. `entry`의 `place` 밖 필드와 묶음 다른 필드는 같은 참조.
    - `worldNoticeWiring.ts`: import 1, :81·:85 교체(P-A 2) → `withMailNotice(withFamilyEntry({ … }))`.
    - 새 테스트 `familyEntryWiring.test.ts`: 저장소 없음 → 같은 참조, 새 배치만(rebind 제외), 세대 판정(조회 중 재배치 → 옛 결과 미적용), 해체·추방된 소속 → 거울 끔·dirty, 운영자가 넣은 두목 행 → 거울 켬, 조회 reject → 로그 1건·배치 흐름 정상, `withWorldNotices` 조립에서 입장 공지 순서 불변.
  - [x] T6.4 — Wire familyStore through boot, bundle, wiring, command deps, and router
    - `liveWorldWiringBundle.ts`: import type 1, `voteStore?`(:108) 뒤 JSDoc 1 + `readonly familyStore?: FamilyStore`. `liveWorldWiring.ts`: :163 뒤 JSDoc 1 + `readonly familyStore?: LiveWorldWiringBundle['familyStore']`, :572 뒤 `familyStore: bundle.familyStore,`.
    - `commandRegistryDeps.ts`: import 1(:30 뒤), Pick `| 'familyStore'`(:60 뒤), `group:` 블록(:158) 뒤 `family: assembleFamilyDeps(wiring.castDeps, wiring.itemDeps, wiring.familyStore),`. (`info` 인자는 Story 9.)
    - `router.ts`: import 2(:73 뒤 — `FamilyHandlerDeps` 타입, `registerFamilyHandlers`), 필드 :240 뒤 JSDoc 1 + `readonly family?: FamilyHandlerDeps`, 등록 :466 뒤 `if (deps?.family !== undefined) registerFamilyHandlers(registry, deps.family)`.
    - `packages/server/src/index.ts`: import 2, :72 뒤 `const families = new FamilyRepository(conn.db)`, :76 뒤 `await families.init()`, `liveWorldDeps` 앞 `const familyStore = createFamilyStore(families, characters)`, :211 뒤 `familyStore,`, :264 뒤 `familyStore.directory.start((err) => app.log.warn({ err }, '패거리 표 갱신 실패'))`, :284 뒤 `familyStore.directory.stop()`.
    - `mongoSocketHarness.testutil.ts`: import type 1, :133 뒤 `family?: { readonly store: FamilyStore },`, :173 뒤 `...(family === undefined ? {} : { familyStore: family.store }),`(C5).
    - 새 테스트 `router.family.test.ts`: 묶음 없으면 `family:*` 아홉 미등록(`unknown_type`), 있으면 이 Story의 셋 등록·같은 deps 참조, `buildGameCommandDeps` — 묶음에 저장소가 없으면 `family` 없음.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 등록 검증: `grep -c 'registerFamilyHandlers(registry, deps.family)' packages/server/src/ws/router.ts` 출력 1, `grep -cE "'family:(who|members|list)'" packages/server/src/ws/familyRegistration.ts` 출력 3
  - [x] 래퍼 검증: `grep -c 'withMailNotice(withFamilyEntry({' packages/server/src/ws/worldNoticeWiring.ts` 출력 1
  - [x] 접속 공지 회귀 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/worldNoticeWiring.test.ts packages/server/src/ws/mailNoticeWiring.test.ts packages/server/src/ws/pluginLiveWorld.test.ts packages/server/src/ws/plugin.ts` exit 0이고 세 테스트 통과
  - [x] 부팅 연결 검증: `grep -cE 'families\.init\(\)|familyStore\.directory\.(start|stop)' packages/server/src/index.ts` 출력 3
  - [x] 동결 가드 검증: `git diff --exit-code "$MB" -- packages/server/src/world/markCharacterDirty.test.ts packages/server/src/ws/reconnectRevert.testutil.ts packages/server/src/character/personalityFlags.ts` exit 0
  - [x] P-A: `worldNoticeWiring.ts` 2(:81·:85), 그 밖 이 Story 기존 파일 삭제 0
  - [x] P-L(Story 6 행)·P-F·P-G(G19·G20)·P-T·P-X 통과
- **Done**: b5242d7d6f4257a003f5ef58d2c2c132e33f5fb7
- **Commit**: `feat(server): 패거리 명령 묶음과 접속 소속 정리, 조회 명령을 연결한다`
  ```
  패거리 저장소를 부팅 묶음부터 명령 레지스트리까지 연결하고 패거리
  번호별 직렬 레인을 둔다. 새로 접속하면 소속 문서로 캐릭터 거울을
  다시 맞춰 해체·추방을 반영하고 운영자가 넣은 두목을 켠다.
  패거리누구·패거리원·모든패거리를 원본 순서와 형식대로 처리한다.

  Refs #37
  ```

### [x] Story 7: 패거리가입 신청과 가입허가

- **Type**: tdd
- **Goal**: `family:joinOpen`·`family:apply`·`family:approve`를 원본 순서로 처리하고, 허가의 await 뒤 재판정과 보상 쓰기로 보조금 이전을 한 번만 반영한다(G3 가입·허가, §3.5, D8·D12·D14).
- **Tasks**:
  - [x] T7.1 — Implement joinOpen and apply handlers in familyJoin.ts
    - 새 `packages/server/src/ws/handlers/familyJoin.ts`(< 340줄): `joinOpen` — 정리 → J1(거울 있음)·J2(신청 행) → `listFamilies()` + 두목 접속 여부(라이브 레지스트리 `findWhoTarget`, 가시성 안 봄) → `family:composing{step:'join', families}`. `apply{name}` — 정리 → J1·J2 → 이름 완전 일치 없음 J7 → 해체 J4 → 두목 미접속 J5 → `insertApplicant`(실패 = J2) → 두목에게 `family:notice{applicationReceived, name}`, 본인 `family:result{applied, family}`. 레인 키는 `'0'`(이름으로 번호를 알기 전)이고 신청 쓰기는 조건부라 경쟁이 안전하다.
    - 새 테스트 `familyJoin.test.ts`: J1~J9 행(원본 줄 주석), J9 두목 이탈 결함 비재현(J6 뒤 두목이 나가면 `apply`가 J5로 거부 — 스펙 §3.9), 같은 캐릭터 동시 `apply` 두 번 → 하나만 `applied`, 나머지 J2, 거부 시 상태 불변·`id` 반향.
  - [x] T7.2 — Implement approve with post-await re-judgement and compensation
    - 같은 파일 `approve{target}`: 정리 → A1 → A2(빈 대상) → `findWhoTarget` + `isFoundByWhois`(본인 실명 포함) 실패 A3 → 대상 소속 행이 내 패거리 `applicant`가 아님 A4 → 두목 소지금 < 보조금 A5 → `promoteApplicant`(실패 = A4) → **같은 동기 구간에서** 라이브 재조회: 두목·대상이 레지스트리에 없으면 `demoteMember` 후 A3, 두목 소지금 < 보조금이면 `demoteMember` 후 A5 → 두목 gold −, 대상 gold +, 대상 거울 켜기(`setFamily`) → `markCharacterDirty(대상)` → `markCharacterDirtyRelocating(두목)`(더하는 쪽 먼저, `giveGold.ts:164` 선례) → 두목 `family:result{approved, name}`, 대상 `family:notice{joinApproved, gold}`, 전 서버 `chat:notice{familyJoined}`(`broadcastWorldNotice(…, { refuseNoBroadcast: false })`, exclude 없음 — 원본 `broadcast_all`). 레인 키 = 두목 패거리 번호.
    - `familyRegistration.ts`에 `family:joinOpen`·`family:apply`·`family:approve` 3행.
    - 새 테스트 `familyJoin.approve.test.ts`: A1~A6 행, 보조금 0, 가짜 저장소 `beforeWrite` 훅으로 (a) `promoteApplicant` 대기 중 두목 소지금을 줄이면 `demoteMember` 1회·A5·금액 불변, (b) 대기 중 대상이 레지스트리에서 빠지면 `demoteMember`·A3, (c) 같은 신청자 동시 허가 두 번 → 보조금 이전 1회, 마킹 순서(대상 → 두목 relocating), 잡담듣기 거부 캐릭터도 공지 수신, 은신 미해제.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 등록 검증: `grep -cE "'family:(joinOpen|apply|approve|who|members|list)'" packages/server/src/ws/familyRegistration.ts` 출력 6
  - [x] 보상 쓰기 검증: `grep -c 'demoteMember' packages/server/src/ws/handlers/familyJoin.approve.test.ts` 출력 2 이상이고 테스트 통과
  - [x] 은신 미해제 검증: `added packages/server/src/ws/handlers/familyJoin.ts | grep -E 'releaseStealth'` exit 1, 출력 없음
  - [x] P-A: 이 Story는 기존 파일을 바꾸지 않는다(새 파일과 Story 6의 새 파일만)
  - [x] P-L·P-F·P-G(기존 테스트 변경 없음)·P-T·P-X 통과
- **Done**: c60d09ccae69d01b83f8e1202ac15e35491397a5
- **Commit**: `feat(server): 패거리가입 신청과 가입허가를 원본 순서대로 처리한다`
  ```
  패거리가입은 목록과 두목 접속 여부를 보내고 확정 때 모든 선행 판정을
  다시 본다. 가입허가는 신청 행을 조건부로 올린 뒤 같은 동기 구간에서
  두목·대상을 다시 확인하고, 어긋나면 되돌려 거부한다. 가입보조금은
  두목에게서 대상에게 옮기고 전 서버에 가입을 알린다.

  Refs #37
  ```

### [x] Story 8: 패거리탈퇴·패거리추방과 Mongo 경쟁 통합

- **Type**: tdd
- **Goal**: `family:leaveOpen`·`family:leave`·`family:expel`을 원본 순서로 처리하고(탈퇴비 소멸, 오프라인 추방은 소속 행만), 실 Mongo 위에서 레인·보상 쓰기·동시 가입을 검증한다(G3 탈퇴·추방, §3.5, D3·D10·D14).
- **Tasks**:
  - [x] T8.1 — Implement leaveOpen, leave, and expel handlers in familyLeave.ts
    - 새 `packages/server/src/ws/handlers/familyLeave.ts`(< 330줄): `leaveOpen` — 정리 → L1 → 신청 행이면 `cancelApplication` 후 `family:result{applicationCancelled}`(L2, 확인 없음) → L3 → `family:composing{step:'leave'}`. `leave` — 정리 → L1·L2·L3 → L6(소지금 < 탈퇴비, 문구 두 줄) → `removeMember` → 라이브 재조회: 소지금이 모자라면 `restoreMember`(원래 `since`) 후 L6 → gold − 탈퇴비(누구에게도 가지 않음), 거울 끄기, `markCharacterDirty` → 본인 `family:result{left, gold}`, 전 서버 `chat:notice{familyLeft}`. `expel{target}` — 정리 → X1 → X2 → 접속자(`findWhoTarget`, 가시성 안 봄, 유예 중 포함)가 본인이면 X3 → 접속자가 아니면 `findActiveCharacter` 없음 X4 → 대상 소속 행이 내 패거리 `member`가 아님 X5·X6 문구 → `removeMember` → 접속 중이면 같은 동기 구간에서 거울 끄기·dirty·대상 `family:notice{expelled}` → 두목 `family:result{expelled, name}`. 오프라인이면 캐릭터 문서를 쓰지 않는다. 전체 방송 없음. 레인 키 = 행위자 패거리 번호.
    - `familyRegistration.ts`에 3행(합 9).
    - 새 테스트 `familyLeave.test.ts`: L1~L7 행, 탈퇴비 경계, `restoreMember` 보상(가짜 저장소 `beforeWrite`로 소지금 감소), `familyRecall` 유지(원본 PFRTUN 유지, 기존 D7). 새 테스트 `familyLeave.expel.test.ts`: X1~X6 행, 신청자 추방 불가(X5·X6 문구), 투명 대상도 찾음, 오프라인 추방 → 캐릭터 저장소 쓰기 0·`markCharacterDirty` 0, 영문 이름 대소문자(`findActiveByName` 규칙).
  - [x] T8.2 — Add Mongo lane integration for compensation and concurrent joins
    - 새 `packages/server/src/ws/familyLane.integration.test.ts`(실 Mongo `FamilyRepository` + 실 `createFamilyStore` + 메모리 라이브 레지스트리, `beforeEach` 두 컬렉션·`characters` 비움): (a) 같은 신청자에 두 두목 명령이 아니라 같은 두목의 허가 두 번을 연달아 제출 → 레인 직렬로 두 번째 A4, DB 행 `member` 1개, (b) 서로 다른 두 캐릭터가 같은 패거리에 동시 `apply` → 둘 다 `applicant`, (c) 같은 캐릭터의 두 패거리 동시 `apply` → 하나만, (d) 허가 중 두목 소지금 고갈 → DB 행이 `applicant`로 돌아옴(`demoteMember`), (e) 탈퇴 중 소지금 고갈 → DB 행 `member` 복원·`since` 동일.
  - [x] T8.3 — Add real-socket integration for offline expel and reconnect cleanup
    - 새 `packages/server/src/ws/familyExpelLiveWorld.integration.test.ts`(`buildMongoSocketApp`의 `family` 인자, 방 3301 `RFAMIL`(special 1)과 인접 방): 저장소에 패거리 1(두목 B) 시드, C의 소속 행 `member` + 캐릭터 문서 `family: {id:1}` → B 접속, C 오프라인 → B `family:expel{target:'C'}` → `family:result{expelled}`, C 캐릭터 문서 `family` 그대로(D10) → C 접속 → 접속 정리로 거울이 꺼지고(`liveRegistry`의 C `family === null`), C의 `world:move`로 3301 진입이 거부된다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 등록 검증: `grep -cE "registry\.set\('family:" packages/server/src/ws/familyRegistration.ts` 출력 9
  - [x] Mongo 경쟁 검증: `pnpm --filter server exec vitest run src/ws/familyLane.integration.test.ts` exit 0이고 (a)~(e) 다섯 케이스가 있다
  - [x] 오프라인 추방 검증: `pnpm --filter server exec vitest run src/ws/familyExpelLiveWorld.integration.test.ts` exit 0
  - [x] 오프라인 캐릭터 미변경 검증: `added packages/server/src/ws/handlers/familyLeave.ts | grep -E 'characterRepo|updateById'` exit 1, 출력 없음
  - [x] P-A: 이 Story는 기존 파일을 바꾸지 않는다
  - [x] P-L·P-F·P-G(기존 테스트 변경 없음)·P-T·P-X 통과
- **Done**: 8ffcb3b2a8ffc17b31e4fb152867f156f977b951
- **Commit**: `feat(server): 패거리탈퇴와 패거리추방을 원본 순서대로 처리한다`
  ```
  패거리탈퇴는 확인 뒤 탈퇴비를 없애고 소속을 지우며, 소지금이 어긋나면
  소속 행을 되돌린다. 신청 중이면 확인 없이 신청을 취소한다. 패거리추방은
  접속 중이면 거울을 바로 끄고, 오프라인이면 소속 행만 지워 다음 접속
  정리에 맡긴다. 실 Mongo와 실소켓에서 경쟁과 오프라인 추방을 검증한다.

  Refs #37
  ```

### [x] Story 9: 누구 목록 패거리 이름과 전체 흐름 실소켓 통합

- **Type**: tdd
- **Goal**: 누구 목록 접속자에 `familyName`을 싣고 클라이언트 패거리 열이 이름 앞 4바이트를 그리게 한 뒤, 가입부터 탈퇴까지 실소켓으로 관통한다(G4 WH, §3.5 끝 절, §3.11 실소켓, D18).
- **Tasks**:
  - [x] T9.1 — Add familyName to info:result who players and infoDeps directory
    - `infoEvents.ts`: import 1(`familyNameSchema`), :170 뒤 `familyName: familyNameSchema.nullable(),`, :163 주석 교체.
    - `infoDeps.ts`: import type 1, :43 뒤 JSDoc 1 + `readonly familyDirectory?: Pick<FamilyDirectory, 'get'>`, :57 뒤 6번째 인자 `familyDirectory?: Pick<FamilyDirectory, 'get'>,`, :74 뒤 조건부 펼침(G11).
    - `infoWhoCommand.ts` :60 뒤 `familyName: deps.familyDirectory?.get(character.family?.id)?.name ?? null,`(해체 문서도 이름을 싣는다).
    - `commandRegistryDeps.ts` `info` 인자 `board,`(:135) 뒤 `wiring.familyStore?.directory,` 1줄 삽입.
    - G10 픽스처 8파일 교체(P-A 표대로).
    - 새 테스트 `infoCommand.whoFamily.test.ts`: 디렉터리에 있음 → 이름, 캐시 없음 → `null`, 해체 문서 → 이름, 거울 없음 → `null`(`familyId`도 null).
  - [x] T9.2 — Render family column as first four bytes of family name
    - `describeWhoEvent.ts`: `familyField(player)` = `familyName`이 있으면 `[${fixedWidth(familyName, 4)}]`(EUC-KR 바이트, `truncLegacy`), 없으면 `[중립]`. :7-8 머리 주석 교체.
    - 새 테스트 `describeWhoEvent.family.test.ts`: 한글 이름(2글자 = 4바이트, 3글자 → 2글자로 절단), ASCII `abcdef` → `abcd`, 한글 홀수 바이트 경계(`a사악` → `a사 `), `familyId` 있고 `familyName` null → `[중립]`.
  - [x] T9.3 — Add real-socket integration for join, roster, who, gate, and leave
    - 새 `packages/server/src/ws/familyLiveWorld.integration.test.ts`(< 380줄, 스펙 §3.11): 저장소에 패거리 1(`낭인`, 두목 B, 보조금 10) 시드 + B 소속 행 → A·B·C 접속 → A `family:joinOpen` → `family:composing{join}` → A `family:apply{name:'낭인'}` → B `family:notice{applicationReceived}`, A `family:result{applied}` → B `family:approve{target: A}` → A `family:notice{joinApproved, gold: 이전 + 100000}`, A·B·C 전원 `chat:notice{familyJoined}` → A `family:who`(online 목록에 A·B), `family:members`(roster: B, A 순), `info:query who`(A·B 행 `familyName: '낭인'`) → A가 3301(`RFAMIL`)로 이동 성공 → A `family:leaveOpen`·`family:leave` → 소지금 − 200000, 전원 `chat:notice{familyLeft}`, A 거울 null.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 실소켓 통합 검증: `pnpm --filter server exec vitest run src/ws/familyLiveWorld.integration.test.ts` exit 0
  - [x] info deps 키 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/infoDeps.test.ts packages/server/src/ws/infoDeps.board.test.ts` exit 0이고 두 테스트 통과
  - [x] 패거리 열 검증: `grep -c 'familyName' packages/client/src/components/describeWhoEvent.ts` 출력 1 이상, `grep -c 'String(familyId)' packages/client/src/components/describeWhoEvent.ts` 출력 0·exit 1
  - [x] P-A: `infoEvents.ts` ≤1, `infoEvents.test.ts` ≤2, `titleDescriptionEvents.test.ts` 1, `infoCommand.who.test.ts` 3, `infoWhoLiveWorld.integration.test.ts` 2, `describeWhoEvent.ts` ≤5, `describeWhoEvent.test.ts` ≤4, `describeInfoEvent.test.ts` 1, `App.infoWho.test.tsx` 1, `describeWhoEvent.title.test.ts`·`infoDeps.ts`·`infoWhoCommand.ts`·`commandRegistryDeps.ts` 0
  - [x] P-L(Story 9 행)·P-F·P-G(G10만)·P-T·P-X 통과
- **Done**: 595396dcc18b7e93e5660249b2d96de366e3db09
- **Commit**: `feat(server): 누구 목록 패거리 열에 패거리 이름을 싣는다`
  ```
  누구 목록 접속자에 패거리 표 캐시의 이름을 싣고, 클라이언트 패거리 열이
  번호 대신 이름 앞 4바이트를 그리게 한다. 가입 신청부터 허가·패거리누구·
  패거리원·누구·패거리 방 이동·탈퇴까지 실소켓으로 관통하는 통합 테스트를
  더한다.

  Refs #37
  ```

### [x] Story 10: 입력란 패거리 일곱 동사·대화 단계·결과 표시

- **Type**: tdd
- **Goal**: 입력란 일곱 동사가 와이어 명령을 보내고(정상 줄은 `bad_payload` 없음), composer `family` 갈래가 가입 이름·확인과 탈퇴 확인을 받으며, 결과·통지·목록을 원문 형식으로 그린다(G5, §3.7, D12).
- **Tasks**:
  - [x] T10.1 — Add interpretFamilyCommand and isFamilyHandler with local rejects
    - 새 `packages/client/src/commandLine/interpretFamilyCommand.ts`(< 110줄): `isFamilyHandler(name)` — `family`·`boss_family`·`out_family`·`fm_out`·`family_who`·`family_member`·`list_family`. 스펙 §3.7 표: `family` → `family:joinOpen`, `boss_family` → `family:approve{target: 첫 인자 단어 | ''}`, `out_family` → `family:leaveOpen`, `fm_out` → `family:expel{target | ''}`, `family_who` → 인자 정확히 1개면 `family:who{target}`, 0개·2개 이상이면 `family:who`, `family_member`·`list_family` → 인자 무시. 대상 40자 초과는 로컬 거부 `FAMILY_LOCAL_REJECT`(`approve` → A3 문구, `expel` → X4 문구, `who` → A3 문구 — C7). 서수는 버린다(원본 `str[1]`).
    - `interpretCommandLine.ts`: import 1(:32 뒤), :177 뒤 `if (isFamilyHandler(handlerName)) return interpretFamilyCommand(handlerName, parsed)`.
    - `interpretCommandLine.property.test.ts` G15 삽입 3줄.
    - 새 테스트 `interpretFamilyCommand.test.ts`: 일곱 동사 × 인자 0·1·2개, 40·41자 대상, 서수 무시. 새 테스트 `interpretFamilyCommand.property.test.ts`: 동사가 일곱 중 하나인 임의 줄은 passthrough가 아니고 명령이면 `clientCommandSchema` 통과, 거부면 문구가 `FAMILY_LOCAL_REJECT` 값 안, 접두 `패`·`패거`·`패거리`·`가입`·`가입허`·`모든`·`모든패` 각각 기대 handler.
  - [x] T10.2 — Add composerFamily join and leave branches to composer tables
    - 새 `packages/client/src/commandLine/composerFamily.ts`(< 200줄): `startFamilyComposer(event)` — `step:'join'`이면 `{ kind:'family', step:'joinName', families }`, `step:'leave'`이면 `{ kind:'family', step:'leaveConfirm' }`. `joinName` 줄: 스냅샷 완전 일치 없음 → notice J7, 해체(`boss === null`) → notice J4, 두목 미접속 → notice J5(두목 이름 보간), 모두 idle. 그 밖 → `joinConfirm`(J6 질문을 prompt로). `joinConfirm` 줄: `예`면 send `family:apply{name}` + idle, 아니면 notice J8 + idle. `leaveConfirm`: `예`면 send `family:leave`, 아니면 notice L5. `prompt`·`hint`는 원문 질문.
    - `composer.ts`: P-L 삽입 자리대로(:42·:63 교체). `composer.test.ts` G8 두 줄 교체.
    - 새 테스트 `composerFamily.test.ts`: 세 단계 모든 갈래, `예` 외 입력(`네`·빈 줄·` 예 `는 원본 `strcmp`처럼 취소), 새 시작 이벤트가 진행 중 갈래를 덮음, 확정 송신 때 idle.
  - [x] T10.3 — Render family events with describeFamilyEvent and multiline rows
    - 새 `packages/client/src/components/describeFamilyEvent.ts`(< 260줄): `family:composing{join}`(J3 머리·`%-20s  %-20s` 열 머리·행·질문 두 줄, 해체는 두목 칸 `*해체*`), `{leave}`(L4 질문), `family:result` 다섯 kind(A6 두목 두 줄, J9 본인 두 줄, L2, L7 두 줄 `%ld`, X5 두목), `family:notice` 세 kind(J9 두목 `>>> `, A6 대상 두 줄, X6 대상), `family:listing` 넷(W4 머리 + 빈 줄 + W5 `   %-14s`/`(-)%-14s` 세 명마다 줄바꿈 + 끝 줄, W2 두 문구, M2 머리 + `[%-4.4s]  %-15s  ` 세 명마다 + 끝 줄(직업 `classLabel` 앞 4바이트), F1 머리·열 머리 `%-14s %-14s `·`-`×44·행·빈 줄·끝 줄(해체 포함 개수)). 폭은 `padLegacy`·`truncLegacy`(EUC-KR 바이트). 문구는 모두 `FAMILY_TEXT`.
    - `describeEvent.ts`: import 1(:175 뒤), :308 뒤 2줄. `EventLog.tsx`: :59 뒤 주석 1 + `family:composing`·`family:result`·`family:listing`·`family:notice` 4행(G9).
    - 새 테스트 `describeFamilyEvent.test.ts`: 모든 이벤트·kind 문구가 `FAMILY_TEXT`와 같음, 폭(한글·ASCII·초과 미절단), 세 명 줄바꿈(0·1·3·4명), 해체 두목 칸. 새 테스트 `EventLog.family.test.tsx`: 네 type 행의 `code` 요소 `style.whiteSpace === 'pre-wrap'`.
  - [x] T10.4 — Add Playwright path for interactive join with offline boss
    - 새 `packages/client/e2e/family.spec.ts`(< 150줄): `resetStack()` 뒤 compose mongo에 `families` 문서 1건(`_id: 1, name: '낭인', bossName: '부재두목', subsidyUnits: 1, dissolved: false, createdAt/updatedAt: new Date()`)을 `runCompose(['exec','-T','mongo','mongosh', …])`로 넣는다(`seedObject.ts` 선례, 스크립트는 고정 상수만). 시드 캐릭터로 접속 → 입력란 `모든패거리` → 목록 행 `낭인` 보임 → `패거리가입` → 목록·질문 보임 → `낭인` → 로컬 문구 `패거리의 두목인 부재두목님이 현재 이용중이 아닙니다.` → 입력란 자리표시가 비어 idle. 시드 캐릭터 하나로는 두목 접속 경로를 만들 수 없어 J5 경로를 고른다(실 가입 경로는 Story 9 실소켓 통합이 맡는다).
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 해석 진입 검증: `grep -c 'isFamilyHandler(handlerName)' packages/client/src/commandLine/interpretCommandLine.ts` 출력 1
  - [x] 동사 표·토크나이저 보존 검증: `git diff --exit-code "$MB" -- packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts packages/client/src/components/legacyPad.ts packages/client/src/commandLine/composerVote.ts` exit 0
  - [x] 거부 문구 집합 검증: `grep -c 'FAMILY_LOCAL_REJECT' packages/client/src/commandLine/interpretCommandLine.property.test.ts` 출력 2 이상이고 `pnpm --filter client exec vitest run src/commandLine/interpretCommandLine.property.test.ts` exit 0
  - [x] `wc -l < packages/client/src/components/describeEvent.ts` 출력 800 미만
  - [x] e2e 검증: `grep -c '부재두목님이 현재 이용중이 아닙니다' packages/client/e2e/family.spec.ts` 출력 1, Docker가 있으면 `pnpm --filter client exec playwright test e2e/family.spec.ts` exit 0(없으면 CI e2e job 결과를 기록)
  - [x] knip 검증: P-V knip 명령이 출력 없음, exit 1
  - [x] P-A: `composer.ts` 2(:42·:63), `composer.test.ts` 2(:286·:287), 그 밖 이 Story 기존 파일 삭제 0
  - [x] P-L(Story 10 행)·P-F·P-G(G8·G9·G15만)·P-T·P-X 통과
- **Done**: db35c2b58da18f2e9dae29044c6d825af3dbb05c
- **Commit**: `feat(client): 입력란 패거리 일곱 동사와 가입·탈퇴 대화 단계를 연결한다`
  ```
  패거리가입·가입허가·패거리탈퇴·패거리추방·패거리누구·패거리원·
  모든패거리 동사를 와이어 명령으로 보내고, 가입 이름·확인과 탈퇴 확인은
  composer 패거리 갈래가 받는다. 결과·통지·목록은 원문 문구와 바이트 폭
  정렬로 그리고 정렬 공백을 보존한다.

  Refs #37
  ```

### [ ] Story 11: 전송 프로토콜·동사·누구 목록·플래그·용어 기준 문서 표 갱신

- **Type**: config
- **Goal**: 기존 기준 문서의 프로토콜 bump 행, 동사 매핑·남는 passthrough 표, 누구 목록 W5, 캐릭터 플래그의 패거리 거울 경로, 용어를 구현과 맞춘다(§3.12 중 기존 문서 부분). 새 기준 문서 `docs/specs/family-guild.md`는 문서 단계가 만든다.
- **Tasks**:
  - [ ] T11.1 — Add the PROTOCOL 74 bump rows to transport-protocol.md
    - :31 값 74. :33 `- 직전 bump(72 → 73 …)`의 맨 앞 단어만 `그 전`으로 바꾸고 그 위에 새 행: "- 직전 bump(73 → 74, 프로토콜 v74)는 #37 패거리의 명령 `family:joinOpen`·`family:apply`·`family:approve`·`family:leaveOpen`·`family:leave`·`family:expel`·`family:who`·`family:members`·`family:list`와 이벤트 `family:composing`·`family:result`·`family:notice`·`family:listing` 신설, `chat:notice` kind `familyJoined`·`familyLeft`와 `info:result` 누구 접속자 `familyName` 추가다(`protocol/familyCommands.ts`·`protocol/familyEvents.ts`·`protocol/chatEvents.ts`·`protocol/infoEvents.ts`). 판별 union variant·공지 kind·`strictObject` 새 키로 구버전이 거부해 올렸고, 번호는 병합 직전 develop(73) + 1이며 상세는 [`family-guild.md`](family-guild.md)가 소유한다."
    - 변경 이력 :902 뒤 "  - 73→74: #37 `family:*` 명령 아홉·이벤트 넷, `chat:notice` kind 둘, 누구 `familyName`(`familyCommands.ts`·`familyEvents.ts`)".
  - [ ] T11.2 — Update command-line-verbs, info-commands, character-flags, glossary
    - `command-line-verbs.md`: 동사 매핑 표 `gtalk` 행(:29) 뒤 7행(`family`(패거리가입)·`boss_family`(가입허가)·`out_family`(패거리탈퇴)·`fm_out`(패거리추방)·`family_who`(패거리누구)·`family_member`(패거리원)·`list_family`(모든패거리) — 원본 위치 `global.c`·`command11.c`/`command12.c` 줄, 인자 규칙, 와이어, 로컬 거부, 기준 [`family-guild.md`](family-guild.md)). :155 행에서 일곱 handler 삭제(`family_talk`·`family_news`·`call_war`와 결혼 계열은 남김).
    - `info-commands.md`: :77 who 와이어 줄에 `familyName: string|null`, :302 패거리 열 문장을 "이름 앞 4바이트 `[%-4.4s]`, 없으면 `[중립]`"으로, :352 W5 행을 "해소 — [`family-guild.md`](family-guild.md)"로.
    - `character-flags.md`: :178·:180 두 항목을 [`family-guild.md`](family-guild.md) 링크 한 줄 요약으로 교체(접속 정리·두목 계산·신청은 소속 문서), §갱신 seam 표 근처에 "`family` 거울을 켜고 끄는 경로는 패거리 명령·접속 정리뿐이다" 1줄.
    - `docs/glossary.md` :54 뒤 4행: `패거리원`(`familyMembers` `status:'member'`), `두목`(`bossName` 이름 일치, PFMBOS), `가입보조금`(`subsidyUnits × 10000`), `탈퇴비`(가입보조금 × 2).
- **Completion Criteria**:
  - [ ] P-B 세 줄 검사가 모두 exit 0이고 값 일치 검사 네 줄이 각각 1을 출력한다
  - [ ] 변경 이력 보존 검증: `removed docs/specs/transport-protocol.md` 출력이 :31 값 줄과 :33 직전 행 두 줄뿐
  - [ ] passthrough 표 정리 검증: `grep -E '^\| #37 E7 — family-marriage-follow' docs/specs/command-line-verbs.md | grep -cE '`(family|out_family|fm_out|family_who|family_member|list_family|boss_family)`'` 출력 0·exit 1, 같은 행에서 `grep -c 'family_talk'` 출력 1
  - [ ] 동사 매핑 검증: `grep -cE 'family:(joinOpen|approve|leaveOpen|expel|who|members|list)' docs/specs/command-line-verbs.md` 출력 7 이상
  - [ ] 누구 목록 검증: `grep -c 'familyName' docs/specs/info-commands.md` 출력 1 이상
  - [ ] 용어 검증: `grep -cE '^\| .* \| (패거리원|두목|가입보조금|탈퇴비) \|' docs/glossary.md` 출력 4
  - [ ] P-A: `transport-protocol.md` 2, `command-line-verbs.md` 1, `info-commands.md` ≤3, `character-flags.md` ≤2, `glossary.md` 0, 그 밖 삭제 0
  - [ ] P-V 다섯 명령 exit 0, knip 검증 통과
  - [ ] P-L(Story 11 행)·P-F(`docs/topics/family-guild-membership/` 스펙 두 파일 포함)·P-X 통과
- **Commit**: `docs(specs): 패거리 와이어·동사·누구 목록·용어 표를 반영한다`
  ```
  전송 프로토콜 문서에 이번 bump 행과 변경 이력을 더하고, 명령 줄 동사
  문서의 매핑 표와 남는 passthrough 표를 정리한다. 누구 목록 패거리 열,
  캐릭터 플래그의 패거리 거울 경로, 용어 표를 구현과 맞춘다.

  Refs #37
  ```
