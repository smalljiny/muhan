# 메모 — 다른 플레이어에게 남기는 오프라인 쪽지 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #346 (partial)

> **Scope**: 이슈 #346 "성장·개인 설정 명령" 여덟 동사 가운데 **`메모`(원본 `memo`, `legacy/muhan/src/command12.c:84-149`)** 하나와, 그 메모를 받는 사람의 **다음 접속 때 한 번 보여 주고 지우는 전달**(원본 `init_ply`, `player.c:243-248`)을 옮긴다. 메모는 접속 여부와 상관없이 다른 캐릭터(자기 자신 포함)에게 남기는 한 줄 쪽지다. 포트는 메모 한 건을 새 `memos` 컬렉션의 문서 하나로 즉시 삽입하고(우편 `mails` 선례, D3), 받는 사람이 새로 배치될 때 보낸 순서대로 한 번에 보낸 뒤 보낸 문서만 지운다(D7). 캐릭터 저장 스키마는 바꾸지 않는다. `PROTOCOL_VERSION`은 브랜치 merge-base develop 값 + 1(지금 64 → 65)이다(D12). 기준 문서는 `docs/specs/growth-personal-commands.md`에 `## 메모` 절을 더한다(D16). 원본이 같은 파일에 쌓던 접속 실패 기록(`log_fl`, `misc.c:602-630`)과 향상·칭호·칭호삭제·묘사는 이 토픽의 범위가 아니다.

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:256`에 `{ verb: '메모', handler: 'memo' }`가 있고 `interpretCommandLine.ts`에 `memo` 분기가 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md:143` 남는 passthrough 표의 #346 행이 `memo`를 이 이슈에 배정했다. 서버 핸들러·와이어 명령·저장소가 없다. `*메모`(`notepad`, `:350`)는 DM 메모장이라 다른 명령이다(DM·빌더 트랙).

**명령 테이블**(`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `{ "메모", 151, memo }`(:437). 다른 동사가 `memo`를 가리키지 않는다.

**원본 저장 위치.** 메모는 `PLAYERPATH/fal/<받는 사람 이름>` 파일에 덧붙인다. 원본 전체에서 `fal/` 경로를 쓰는 곳은 세 곳뿐이다.

| 위치 | 역할 |
|---|---|
| `command12.c:116-146` `memo` | 쓰기 — 파일 끝에 메모 한 건(머리줄 + 본문줄)을 덧붙인다 |
| `player.c:243-248` `init_ply` | 읽기·지우기 — 접속 때 파일이 있으면 노란색(ANSI YELLOW)으로 통째로 보여 주고(`view_file`) `unlink`한다 |
| `misc.c:602-630` `log_fl` (호출 `command1.c:148`) | 쓰기 — 암호를 세 번 틀리거나 빈 암호를 넣어 끊길 때 "( <시각> )에 접속시도가 있었습니다." 한 줄을 같은 파일에 덧붙인다 |

읽기 전용 명령은 따로 없다. 메모는 다음 접속 때 한 번 보이고 사라진다. 디렉터리 이름 `fal`은 접속 실패(failed login) 기록용으로 보이며, 메모가 그 파일을 함께 쓴다.

#### 1.1.1 원본 판정 표 — 메모(`memo`, command12.c:84-149)

입력은 SOV다: `<사람> <내용…> 메모`. `cmnd->fullstr`은 소문자화 전 원문 줄(255바이트, `command1.c:460`)이고 앞 공백을 지우지 않는다. `cut_command`(`command1.c:670-685`)는 마지막 `' '` 자리에 NUL을 넣고 그 자리(바이트 수)를 돌려준다.

| # | 단계 | 줄 | 판정·동작 | 원문 |
|---|---|---|---|---|
| W1 | 인자 수 | :96-99 | `cmnd->num < 3`(동사 + 인자 2개 미만) | "누구에게 어떤 메모를 남기시려고요?" |
| W2 | 받는 사람 이름 | :101 | 파서가 소문자화한 `str[1]`의 첫 바이트를 `up()`으로 올린다 | — |
| W3 | 받는 사람 존재 | :102-107 | `PLAYERPATH/<첫 글자>/<이름>` 플레이어 파일이 열리지 않음 | "그런 사용자는 없습니다." |
| W4 | 길이 | :110-114 | `len = cut_command(fullstr)` — 동사 앞까지 원문 **전체**(받는 사람 이름·구분 공백 포함)의 바이트 수가 80 초과 | "메모의 내용이 너무 깁니다." |
| W5 | 파일 열기 | :116-121 | `fal/<이름>`을 열고 없으면 만든다(`ACC` 0660). 만들기 실패면 **문구 없이** 끝난다 | — |
| W6 | 본문 시작 | :122-128 | `fullstr`에서 처음으로 "`' '` 뒤가 `' '`이 아닌" 자리 `i`를 찾는다(`i < len`). 본문 = `&fullstr[i+1]` | — |
| W7 | 빈 본문 | :129-133 | 그런 자리가 없거나 본문이 빈 문자열 | "무슨 말을 남기시려고요?" |
| W8 | 머리줄 | :135-141 | `ctime` 끝 줄바꿈을 지운 시각 + `" 에 [%s] 님이 남기신 메모 : \n"`(보낸 사람 이름) | — |
| W9 | 본문줄 | :142-145 | `">>>>> "` + 본문 + `"\n"` | — |
| W10 | 본인 | :147 | — | "메모를 남겼습니다." |

- 직업·레벨·실명·은신·전투·대기·방 검사가 없다. 자기 자신에게도 남길 수 있다. 받는 사람이 접속 중이어도 파일에 쌓일 뿐이고 실시간 알림이 없다 — 그 사람의 **다음** 접속 때 보인다.
- 메모 수·파일 크기 상한이 없다. 한 사람이 같은 사람에게 끝없이 남길 수 있다.
- W4의 80바이트는 본문이 아니라 `"<이름> <본문>"` 전체다. 이름이 길수록 본문 자리가 줄어든다(이름 6바이트 한글 3자면 본문은 73바이트까지).
- W5가 W7보다 먼저라, W7로 끝나도 빈 파일이 생기고 `fp`를 닫지 않는다(파일 기술자 누수). 빈 파일은 다음 접속 때 빈 노란 출력 뒤 지워진다.
- W7은 W1을 통과한 정상 입력으로는 닿지 않는다 — 인자가 둘 이상이면 이름 뒤에 공백·글자가 있다. 원문 줄이 공백으로 시작하면 W6의 `i`가 0이 되어 **본문에 받는 사람 이름이 포함된다**(`" 철수 안녕 메모"` → 본문 `"철수 안녕"`).
- 본문은 원문 그대로다(대소문자 보존, 제어문자·ANSI 코드 검사 없음). 동사 앞 공백 하나만 잘리므로 본문 끝 공백은 남는다.
- 받는 사람 이름이 파일 경로에 그대로 들어간다(`../` 같은 입력 검사 없음).

#### 1.1.2 원본 판정 표 — 접속 때 전달(`init_ply`, player.c:226-253)

| # | 줄 | 동작 |
|---|---|---|
| R1 | :225-232 | 공지(`news` / DM이면 `DM_news`)를 보여 준다 |
| R2 | :234-241 | 패거리(PFAMIL)면 패거리 공지를 청록색으로 |
| R3 | :243-248 | `fal/<이름>` 파일이 있으면 노란색으로 통째로 보여 주고 `unlink` |
| R4 | :251-253 | 우편함 파일이 있으면 "*** 우체국에 편지가 와있습니다." |

메모(R3)는 편지 알림(R4)보다 먼저 보인다. 파일 하나를 통째로 보여 주므로 메모 여러 건이 남긴 순서대로 이어 나오고(건 사이 빈 줄 없음), 접속 실패 기록 줄이 섞여 있으면 함께 나온다. 보여 준 뒤 지우므로 다음 접속에는 나오지 않는다. `view_file`과 `unlink` 사이에 덧붙은 메모는 보이지 않고 지워진다(경쟁 창).

#### 1.1.3 포트 현황 (develop 00aafe65, `PROTOCOL_VERSION` 64)

- **우편 선례**([`mail.md`](../../specs/mail.md))가 같은 문제를 이미 풀었다: 받는 사람이 접속하지 않아도 쌓이는 쪽지를 `mails` 컬렉션에 문서 하나로 즉시 삽입(`repo/mailRepository.ts`), 이름 조회 `CharacterRepository.findActiveByName`(후보 규칙 OQ1), 저장소 묶음 `MailStore`(`mail/mailStore.ts`)를 `LiveWorldWiringBundle.mailStore?`로 패스스루, 캐릭터별 직렬 레인(`createBankLane` 재사용, `ws/mailDeps.ts`), 새 배치 알림 `withMailNotice`(`ws/mailNoticeWiring.ts`, 배치 세대로 중복·끊김 판정), 경계 Zod 스키마는 구조·길이만(#338), 송출 단계 정규화(`mailService.ts` `toLetterView`), 시각은 UTC `Date` 저장·클라이언트 `Asia/Seoul` `ctime` 조립(`describeMailEvent.ts` `formatCtime`, 모듈 내부 함수).
- 접속 알림 사슬: `withWorldNotices`(`ws/worldNoticeWiring.ts:86`)가 반환 직전에 `withMailNotice`를 적용한다. `plugin.ts`·`sessionFsm.ts`는 이 사슬을 모른다.
- 자유 텍스트 정규화: `packages/shared/src/protocol/chatText.ts` — `normalizeChatText`(한 줄 정규화: 서식 문자 제거 → 제어문자 구간을 공백 하나로 → 앞뒤 공백 제거 → 보이지 않는 글자만 남으면 빈 문자열), `containsForbiddenChatChars`, `stripForbiddenChatChars`(우편 줄 — 들여쓰기 보존), `containsForbiddenNameChars`·`stripForbiddenNameChars`. 원본 바이트 폭 `legacyByteWidth`·`truncateLegacyBytes`(`packages/shared/src/naming/legacyByteWidth.ts`, ASCII 1·그 밖 2).
- 실소켓·실 Mongo 통합 하네스 `ws/mongoSocketHarness.testutil.ts`(`createMongoRepos`·`buildMongoSocketApp(…, mail?, board?, objectTemplates?)`), 단위 Mongo `repo/mongoTestDb.testutil.ts`(단일 노드 replica set).
- 원본 메모 데이터는 저장소에 없다(`legacy/muhan/player/fal/` 없음). 새 컬렉션은 빈 상태로 시작한다.

### 1.2 Purpose

다른 플레이어에게 오프라인 쪽지를 남기는 원본 기능을 원본 판정 순서·문구로 옮긴다. 원본의 파일 이어 쓰기 결함(빈 파일·기술자 누수·경쟁 창에서의 유실·이름 경로)은 문서 단위 저장으로 없애고, 원본에 없던 상한을 더해 저장소를 무한히 채우지 못하게 한다. 이로써 #346의 다섯 갈래 가운데 E(메모)를 닫는다.

### 1.3 Mergeable Unit Check

#### #346 분할에서의 자리

`git show b22bf353:docs/topics/item-rename-stone-memory/spec.md` §1.3과 기준 문서 §후속 자리의 다섯 갈래 가운데 **E 메모**다. A(명명·기억, PR #377)와 B(직업전환, PR #379)는 병합됐고, D(칭호·칭호삭제·묘사, `title-description-commands`)가 병행으로 진행된다. C(향상)는 D와 `character.ts`를 다투므로 뒤로 미뤄져 있다. E는 캐릭터 스키마를 바꾸지 않아 C·D와 스키마 경쟁이 없다.

#### 이 토픽의 병합 단위

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 새 명령 1·이벤트 2·컬렉션 1을 더할 뿐이고 기존 명령의 동작을 바꾸지 않는다. 접속 알림 사슬은 `memoStore`가 없으면 지금과 같은 참조다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 되돌린 빌드는 `memos`를 읽지 않고 `메모`가 passthrough로 돌아간다. 데이터는 남고 다시 배포하면 이어진다(정리는 `db.memos.drop()`). `mails`·캐릭터 문서는 건드리지 않는다 |
| 다른 PR과 독립 | 된다. 병행 `title-description-commands`(#346 D)·`chat-channel-stream-filter`(#62)와 공유 파일 삽입 자리가 변경되지 않은 줄 둘 이상 떨어져 있다(§3.9). 겹치는 것은 `PROTOCOL_VERSION` 숫자(D12), `command-line-verbs.md:143` 한 행, 기준 문서 §후속 자리 표의 이웃 행뿐이고 나중에 병합하는 쪽이 푼다 |
| 결합 근거 | 목표 G1(쓰기)과 G2(전달)는 의존 사슬이다. 쓰기만 있으면 남긴 메모를 누구도 볼 수 없어 기능이 관찰되지 않고, 전달만 있으면 보낼 데이터가 없다. 둘을 나누면 같은 저장소·와이어 파일·프로토콜 번호를 두 번 고친다. G3~G5는 G1·G2의 부속(영속·와이어·문서)이라 분할 신호(독립 배포 가능한 목표 셋 이상)에 닿지 않는다 |

## 2. Goals

- **G1 쓰기**: `<사람> <내용> 메모`가 1.1.1 표 순서·문구대로 동작한다(W5·W7의 원본 결함은 D10대로 고친다). 성공하면 받는 사람 앞으로 메모 문서 하나가 `memos`에 들어가고 본인이 "메모를 남겼습니다."를 받는다. 받는 사람이 접속 중이든 아니든 같다.
- **G2 전달**: 받는 사람이 새로 배치되면(link-dead 재연결 제외) 그 사람 앞 메모를 남긴 순서대로 `memo:delivered` 한 건으로 받고, 보낸 메모는 지워져 다음 접속에는 나오지 않는다. 같은 접속에서 편지 알림(`mail:waiting`)이 있으면 메모가 먼저 온다(R3 → R4).
- **G3 영속**: 메모는 SaveEngine write-behind 밖에서 즉시 await로 쓴다(우편 선례). 받는 사람 상한(20건)·읽기 한도(40건)·길이(80바이트)를 지킨다. 캐릭터 저장 스키마와 `mails`는 바뀌지 않는다.
- **G4 와이어·입력란·표시**: 명령 `memo:write`, 이벤트 `memo:written`·`memo:delivered`를 새 파일 두 개(`memoCommands.ts`·`memoEvents.ts`)에 두고 `PROTOCOL_VERSION`을 merge-base develop + 1로 올린다. 입력란이 원문 줄에서 본문을 읽어 정규화하고, 전달 이벤트를 원본 파일 형식(머리줄·`>>>>>` 본문줄)으로 그린다.
- **G5 기준 문서**: `growth-personal-commands.md`에 `## 메모` 절을 더하고 §후속 자리 4행(토픽 안 이름 `player-memo-notes` → `offline-memo-notes`, 이식됨 표시)을 고친다. `transport-protocol.md`(bump 행)·`command-line-verbs.md`(행 추가·남는 표 수정)·`save-policy.md`(저장 경로 표)·`persistence.md`(저장소 목록·부팅 순서)·`mail.md`(편지 알림이 메모 전달 뒤라는 한 줄)를 고친다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 (새 파일 줄 수 상한) | 내용 |
|---|---|---|
| 명령 스키마·상한·문구 | 새 `packages/shared/src/protocol/memoCommands.ts`(< 100) | `MEMO_LINE_MAX_BYTES`(80)·`MEMO_INBOX_MAX`(20)·`MEMO_READ_LIMIT`(40)·`MEMO_RECIPIENT_MAX`(= `CHAT_TARGET_MAX` 64), `MEMO_TEXT`(원문 문구 단일 출처, 항목마다 원본 줄 주석), `memoTextSchema`, `memoWriteCommandSchema`, 순수 함수 `memoExceedsLimit(recipient, text)` |
| 이벤트 스키마 | 새 `packages/shared/src/protocol/memoEvents.ts`(< 60) | `memoViewSchema`, `memoWrittenEventSchema`, `memoDeliveredEventSchema` |
| 저장소 | 새 `packages/server/src/repo/memoRepository.ts`(< 140) | 경계 스키마 `memoDocSchema`(서버 전용), `MemoRepository` — `init`·`insertMemo`·`countForRecipient`·`listForRecipient`·`deleteDelivered` |
| 저장소 묶음 | 새 `packages/server/src/memo/memoStore.ts`(< 60) | `MemoStore` 계약, `createMemoStore(memos, characters)` — 메모 저장소와 `findActiveByName`을 한 묶음으로(우편 OQ7 선례) |
| 규칙 | 새 `packages/server/src/memo/memoService.ts`(< 120) | `writeMemo(store, actor, input, now)`(W3·W4·W7·상한·삽입), `toMemoView`(송출 정규화) |
| deps 조립 | 새 `packages/server/src/ws/memoDeps.ts`(< 60) | `MemoHandlerDeps`, `assembleMemoDeps(castDeps, store)` — 메모 전용 직렬 레인(`createBankLane` 재사용, 인스턴스는 따로) |
| 핸들러 | 새 `packages/server/src/ws/handlers/memo.ts`(< 130) | `createMemoHandler` — 레인 투입, 정착 시 `sendToCharacter`, 레인 포화·저장소 오류 |
| 전달 | 새 `packages/server/src/ws/memoNoticeWiring.ts`(< 90) | `deliverMemos(deps, characterId, isCurrentBatch)` — 조회 → 송신 → 보낸 `_id`만 삭제. 절대 reject하지 않는다 |
| 알림 사슬 | `packages/server/src/ws/mailNoticeWiring.ts`(59 → < 85) | `withMailNotice`가 새 배치마다 `deliverMemos` → `hasLetters` 순서로 한 사슬에서 돌린다. 두 저장소가 모두 없으면 같은 참조 |
| 주입 | `ws/liveWorldWiringBundle.ts`·`ws/liveWorldWiring.ts`·`ws/commandRegistryDeps.ts`·`ws/router.ts`·`index.ts` | `memoStore?` 패스스루, `memo:` 묶음 조립 1줄, `memo:write` 등록, 부팅에서 `MemoRepository` 생성·`init()` |
| 입력란 | 새 `packages/client/src/commandLine/interpretMemoCommand.ts`(< 90) | `interpretMemoCommand(parsed, head)` — 로컬 거부 W1·빈 이름, 본문 추출·정규화 |
| 표시 | 새 `packages/client/src/components/describeMemoEvent.ts`(< 50) | 두 이벤트 문구. `ctime`은 `describeMailEvent.ts`의 `formatCtime`을 `export`해 재사용 |

### 3.2 와이어

```text
memo:write     { recipient, text, id? }     // recipient: 1~64자·이름 금지 문자 없음, text: 0~80바이트·본문 금지 문자 없음(빈 문자열 허용)
memo:written   {}                           // 본인 결과 — "메모를 남겼습니다."
memo:delivered { memos: { sender, sentAt, text }[] }   // 1~40건, 남긴 순. sentAt = epoch ms
```

- `memo:write`는 strict이고 `id`는 상관 키(선택, 거부 `error`의 `correlationId`로 반향). 거부는 모두 `error{rule_rejected, 원문, correlationId: id}` 1건이다.
- `text`의 와이어 상한은 `MEMO_LINE_MAX_BYTES`(80)다. 80을 넘는 본문은 받는 사람 이름(최소 1바이트) + 공백 1을 더하면 반드시 W4로 거부되므로, 클라이언트가 본문을 80바이트로 잘라 보내도 W4 판정이 바뀌지 않는다(D5, §3.8 property). `text`가 빈 문자열이어도 스키마를 통과해야 W3·W4 뒤에 W7 문구가 나온다.
- `memoViewSchema`: `sender`는 1~64자 길이만(이름 금지 문자 검사 없음 — `mail:letters.sender` 선례), `text`는 `memoTextSchema`(0~80바이트·금지 문자 없음). 서버는 저장값을 그대로 싣지 않고 `toMemoView`로 정규화한다(§3.5).
- 두 이벤트 모두 상관 키 없는 상태 이벤트다(`mail:sent`·`mail:waiting` 선례). 클라이언트 분류: `CLEARS_TRANSIENT_ERROR`는 `memo:written` true·`memo:delivered` false(`mail:waiting` 선례 — 접속 때 오는 통지라 본인 조작 결과가 아니다), `COMBAT_LOG_TYPES`는 둘 다 false.
- 최대 송출 크기(40건 × (80바이트 본문 + 64자 이름 + 시각))는 수 KB로 아웃바운드 상한 `WS_MAX_BUFFERED_BYTES`(1MB) 안에 든다.

### 3.3 서버 흐름 — `memo:write`

핸들러는 라우터의 동기 `CommandHandler` 계약을 지킨다. 우편과 달리 저장소 없이 판정할 동기 게이트가 없어(방·인자 게이트 없음, W1은 입력란이 거른다) 모든 단계를 레인에서 돈다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | 라이브 조회. 없으면 `error{internal}` | — |
| 1 | 레인에 작업을 넣고 `undefined`를 돌려준다. 대기열이 차면 동기로 `error{rule_rejected, MEMO_TEXT.busy}` | — |
| 2 | (레인 차례) 라이브가 없으면(세션 종료) 아무것도 하지 않는다 | — |
| 3 | `store.findActiveByName(recipient)` — null이면 "그런 사용자는 없습니다." | W2·W3 |
| 4 | `memoExceedsLimit(recipient, text)` — `legacyByteWidth(recipient) + 1 + legacyByteWidth(text) > 80`이면 "메모의 내용이 너무 깁니다." | W4 |
| 5 | `body = normalizeChatText(text)`가 빈 문자열이면 "무슨 말을 남기시려고요?" | W6·W7 |
| 6 | `store.countForRecipient(found._id) >= MEMO_INBOX_MAX`(20)이면 포트 문구 "그 사람에게 남긴 메모가 너무 많습니다." | 포트 |
| 7 | `store.insertMemo({recipientId: found._id, senderId: actor.id, senderName: actor.name, sentAt: now, text: body})` | W5·W8·W9 |
| 8 | 본인에게 `memo:written` | W10 |

- 결과·거부는 정착 시점에 `sendToCharacter`로 보낸다. 저장소 오류(throw·reject)는 error 로그(행위자 id·명령 type만, **본문은 싣지 않는다**) + `error{internal, '메모를 처리할 수 없습니다'}`다.
- 레인은 같은 보낸이가 연달아 친 메모의 상한 판정(6)과 삽입(7) 사이 경쟁을 없앤다. 서로 다른 보낸이의 경쟁은 근사로 둔다(우편 OQ2 선례, §3.10).
- 받는 사람의 접속 여부를 보지 않는다. 접속 중인 받는 사람에게 실시간 알림을 보내지 않는다(D8).

### 3.4 서버 흐름 — 접속 때 전달

`withMailNotice`(`mailNoticeWiring.ts`)의 새 배치 판정·배치 세대를 그대로 쓰고, 알림 작업을 "메모 전달 → 편지 알림" 한 사슬로 만든다.

1. `place` 호출 **전** 레지스트리에 없던 캐릭터만 새 배치다(link-dead rebind 제외, 입장 공지와 같은 기준). 새 배치마다 세대를 올린다(지금과 같다).
2. `memoStore`가 있으면 `deliverMemos`를 먼저 기다리고, 그다음 `mailStore`가 있으면 지금의 `hasLetters` → `mail:waiting`을 돈다. 메모 단계가 실패해도 편지 단계는 돈다(`deliverMemos`는 reject하지 않는다).
3. `deliverMemos(deps, characterId, isCurrentBatch)`:
   1. `listForRecipient(characterId)` — `{sentAt:1, _id:1}` 오름차순 최대 40건. 0건이면 끝.
   2. `isCurrentBatch()`(같은 세대이고 레지스트리에 있음)가 거짓이면 보내지도 지우지도 않는다 — 다음 배치가 다시 전달한다.
   3. `sendToCharacter(characterId, {type: 'memo:delivered', memos: docs.map(toMemoView)})`. 송신이 throw하면 지우지 않는다.
   4. `deleteDelivered(characterId, 보낸 _id 목록)` — 조회 뒤 새로 들어온 메모는 지우지 않는다(원본 `view_file`/`unlink` 경쟁 창의 유실을 없앤다).
   5. 어느 단계의 오류든 `safeLogError`로 기록만 하고(본문 없이) 배치 흐름으로 새지 않는다.
4. 전달은 **최소 한 번**이다. 3.3 송신 뒤 3.4 삭제 전에 프로세스가 죽거나 같은 캐릭터가 끊었다 곧바로 다시 들어와 새 배치의 조회가 삭제보다 먼저 풀리면 같은 메모가 한 번 더 보인다. 유실은 없다(D7).
5. 두 저장소가 모두 없으면 `withMailNotice`는 같은 참조를 돌려준다(지금과 같다). `mailStore`만 있는 기존 조립·테스트의 동작은 바뀌지 않는다.

### 3.5 저장

| 컬렉션 | 문서 | 인덱스 | 쓰기 |
|---|---|---|---|
| `memos` | `{_id: string, schemaVersion: 1, recipientId, senderId, senderName, sentAt: Date, text: string}` | `{recipientId:1, sentAt:1, _id:1}` | `insertOne`·`deleteMany({recipientId, _id: {$in: ids}})`, 즉시 await |

- SaveEngine·`DirtyTracker`·`markCharacterDirty`를 거치지 않는다. `insertMemo`가 풀리면 문서가 이미 컬렉션에 있다([`save-policy.md`](../../specs/save-policy.md) 우편·게시판 행과 같은 "즉시 단일 문서 쓰기").
- 경계 스키마 `memoDocSchema`(서버 전용, strict): `text`는 1~80바이트(`legacyByteWidth`, 큰 입력은 `.max(80, {abort: true})`로 먼저 거른다), `senderName`은 1~40자(`CHARACTER_NAME_MAX`). **금지 문자를 검사하지 않는다**(#338) — 와이어 금지 집합을 넓혀도 저장 문서 로드가 깨지지 않게 한다. 쓰기 전·읽기 때 모두 이 스키마를 통과시킨다(`mailRepository` 관례).
- 필터에는 서버가 만든 값만 넣는다. `recipientId`는 비지 않은 문자열로, `deleteDelivered`의 `ids`는 비지 않은 문자열 배열(최대 `MEMO_READ_LIMIT`)로 검증한 뒤 쓴다. 사용자 문자열은 필터로 가지 않는다([`persistence.md`](../../specs/persistence.md) 제약사항).
- 송출 정규화 `toMemoView`: `text`는 `truncateLegacyBytes(normalizeChatText(저장값), 80)`, `sender`는 64자로 자른다. 정규화 뒤 빈 본문이어도(금지 집합이 넓어져 저장값이 다 지워진 경우) 그 메모를 보낸다 — 빈 본문줄 `">>>>> "`가 된다.
- 캐릭터 soft-delete 뒤에도 그 캐릭터 앞 메모는 남는다(아무도 받지 못한다). 정리는 범위 밖이다(우편 선례).

### 3.6 입력란·표시

**입력란** — `interpretCommandLine`이 `handlerName === 'memo'`일 때 `chatHeadOf(line)`(원문 trim → 마지막 공백 앞 → trim)과 함께 부른다. 진입점 분기 1줄을 `chg_name` 분기(`interpretCommandLine.ts:163`) 바로 뒤에 둔다. 본문은 대소문자를 지켜야 하므로 소문자화된 `parsed`만으로는 풀 수 없다.

| 순서 | 판정 | 결과 |
|---|---|---|
| 1 | `parsed.args.length < 2` | 로컬 거부 "누구에게 어떤 메모를 남기시려고요?"(W1) |
| 2 | 받는 사람 = `parsed.args[0].word`에서 이름 금지 문자를 지우고 64자(UTF-16) 안에서 코드 포인트 단위로 자른 값(우편 `toRecipient`와 같은 규칙). 빈 문자열이면 | 로컬 거부 "그런 사용자는 없습니다."(W3 — 빈 이름의 캐릭터는 없다) |
| 3 | 본문 원문 = `head`에서 첫 `' '` 뒤의 공백을 건너뛴 나머지(W6) | — |
| 4 | 본문 = `truncateLegacyBytes(normalizeChatText(본문 원문), 80)` | 비어도 보낸다(서버가 W3·W4 뒤에 W7) |
| 5 | 그 밖 | `memo:write{recipient, text}` |

- 서수(`철수#2`)는 받는 사람에서 버린다(원본 `str[1]`도 서수를 뗀 이름이다). 본문은 `head`의 첫 단어 뒤에서 읽으므로 `#2`는 본문에 들어가지 않는다.
- 대문자화는 서버의 `findActiveByName` 후보 규칙이 한다(우편 OQ1).

**표시** — `describeMemoEvent`:

| 이벤트 | 문구 |
|---|---|
| `memo:written` | "메모를 남겼습니다." |
| `memo:delivered` | 메모마다 두 줄 — `${formatCtime(sentAt)} 에 [${sender}] 님이 남기신 메모 : ` / `>>>>> ${text}`. 메모 사이는 줄바꿈 하나(빈 줄 없음, 원본 파일 그대로) |

- 머리줄·본문줄 접두는 `MEMO_TEXT.header`(자리 `{sender}`)·`MEMO_TEXT.bodyPrefix` 원문이고 끝 공백도 원문대로 둔다. `ctime`은 우편과 같은 `Www Mmm dd hh:mm:ss yyyy`(`Asia/Seoul`)다 — `describeMailEvent.ts`의 `formatCtime`에 `export`만 붙여 쓴다(복제하지 않는다).
- `EventLog.tsx`의 `MULTILINE_EVENT_TYPES`에 `memo:delivered`를 더해 줄바꿈을 보존한다(`mail:letters` 행 바로 뒤).
- 원본의 노란색(ANSI YELLOW)은 옮기지 않는다(D11).
- composer를 쓰지 않는다 — 한 줄 입력이다.

### 3.7 원본 줄 번호 대조와 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 저장 단위 | 받는 사람 이름 파일에 덧붙임 | 메모 한 건 = 문서 하나, 받는 사람 `_id` 참조. 이름이 경로에 닿지 않는다 |
| W7 거부 때 빈 파일·기술자 누수 | 파일을 먼저 만들고 닫지 않는다 | 판정을 모두 마친 뒤 삽입한다. 거부면 쓰기 0회 |
| 파일 만들기 실패(W5) | 문구 없이 끝 | 저장소 오류 → `error{internal}` |
| 상한 | 없음 | 받는 사람당 20건(근사)·읽기 40건·본문 80바이트. 20건이면 포트 문구로 거부 |
| 길이 판정 | 원문 줄의 동사 앞 전체 바이트(이름 뒤 연속 공백·서수 `#2`·앞 공백 포함) | `이름 폭 + 1 + 정규화 본문 폭`. 이름 뒤 공백이 여럿이거나 `#서수`를 붙였거나 금지 문자를 지운 만큼 덜 센다 |
| 앞 공백 줄 | 본문에 받는 사람 이름이 들어간다 | 입력란이 줄을 trim하므로 들어가지 않는다 |
| 본문 문자 | 원문 그대로(제어문자·ANSI 코드 포함), 끝 공백 보존 | `normalizeChatText` — 금지 문자 제거·제어문자 구간 공백 하나·앞뒤 공백 제거. 와이어·송출에서 다시 막는다 |
| 전달 경쟁 | `view_file`과 `unlink` 사이에 덧붙은 메모 유실 | 보낸 `_id`만 지운다. 최소 한 번(드물게 중복) |
| 전달 형식 | 파일 내용을 노란색으로 | `memo:delivered` 한 행, 색 없음 |
| 접속 실패 기록 | `log_fl`이 같은 파일에 "( 시각 )에 접속시도가 있었습니다." | 옮기지 않는다(D9) |
| 시각 | 서버 현지 `ctime` | UTC `Date` 저장, 클라이언트가 `Asia/Seoul` `ctime`으로 그린다 |
| 받는 사람 대소문자 | 소문자화 뒤 첫 글자만 `up()` | 우편과 같은 후보 셋(첫 ASCII 대문자화·원문·소문자) 정확 일치 |
| 직렬 처리 | 명령을 하나씩 처리 | 캐릭터별 레인, 가득 차면 포트 문구 "메모를 남기고 있습니다. 잠시 후 다시 하세요." |

### 3.8 테스트 계획

| 파일 | 고정하는 것 |
|---|---|
| `packages/shared/src/protocol/memoCommands.test.ts` | strict·여분 키 거부, `recipient` 0·1·64·65자, 이름 금지 문자, `text` 0·80·81바이트(한글 40자 = 80), 본문 금지 문자 거부·ZWJ 허용, `MEMO_TEXT` 원문(줄 번호 주석과 1.1.1 표 대조), `memoExceedsLimit` 경계(이름 2바이트 + 1 + 77 = 80 통과, 78이면 거부) |
| `packages/shared/src/protocol/memoCommands.property.test.ts` | fast-check: 비어 있지 않은 임의 이름(와이어 계약 `recipient` 1~64자 — `legacyByteWidth(r) >= 1`이어야 성립, 빈 이름이면 79바이트 절단 경계에서 달라짐)·임의 본문에서 `memoExceedsLimit(r, truncateLegacyBytes(t, 80)) === memoExceedsLimit(r, t)`(절단이 W4 판정을 바꾸지 않음, D5) |
| `packages/shared/src/protocol/memoEvents.test.ts` | `memo:delivered` 0건·1건·40건·41건, `sender` 금지 문자 허용·65자 거부, `text` 빈 문자열 허용 |
| `packages/server/src/repo/memoRepository.test.ts` | 실 Mongo(`mongoTestDb`): `init` 인덱스, 삽입 검증(81바이트·빈 본문·strict 거부, 금지 문자는 통과), 남긴 순 정렬·40건 한도, `deleteDelivered`가 목록의 `_id`만·그 받는 사람 것만 지움, operator 객체 `recipientId` 거부 |
| `packages/server/src/memo/memoService.test.ts` | 원본 줄 번호 대조 표 — W3(:102-107)·W4(:110-114)·W7(:129-133)·W10(:147) 순서(없는 사람 + 긴 본문 → W3 문구, 있는 사람 + 긴 본문 + 빈 본문 → W4 문구), 상한 19/20건, 자기 자신에게 남기기, 거부면 `insertMemo` 0회, `toMemoView` 정규화 |
| `packages/server/src/memo/memoService.property.test.ts` | fast-check: 임의 입력에서 거부 결과면 삽입 0회, 성공이면 저장 본문이 금지 문자 없음·80바이트 이하·`normalizeChatText` 멱등 |
| `packages/server/src/memo/memoStore.test.ts` | 묶음이 인자를 그대로 넘김 |
| `packages/server/src/ws/memoDeps.test.ts` | 참조 동일성, 저장소 없으면 `undefined`, 레인 인스턴스가 우편과 다름 |
| `packages/server/src/ws/handlers/memo.test.ts` | 레인 투입·정착 송신, 레인 포화 문구, 차례 때 라이브 없음 → 무송신, 저장소 오류 → `error{internal}`·로그에 본문 없음, `correlationId` 반향 |
| `packages/server/src/ws/memoNoticeWiring.test.ts` | 0건이면 무송신·무삭제, 송신 뒤 보낸 `_id`만 삭제, 세대 바뀜·레지스트리 없음 → 무송신·무삭제, 송신 throw → 무삭제, 조회·삭제 실패 격리 |
| `packages/server/src/ws/mailNoticeWiring.test.ts`(기존, 블록 추가) | 두 저장소 모두 없으면 같은 참조, `memoStore`만 있어도 감쌈, 메모 → 편지 순서(메모 조회를 늦게 풀어도 `mail:waiting`이 뒤), 메모 단계 실패 뒤에도 편지 알림, rebind 무전달. 기존 케이스는 그대로 통과 |
| `packages/server/src/ws/router.memo.test.ts` | 묶음이 있을 때만 `memo:write` 등록(없으면 `unknown_type`) |
| `packages/server/src/ws/memoLiveWorld.integration.test.ts` | 실소켓·실 Mongo(`mongoSocketHarness`에 `memo?` 선택 인자): A가 접속하지 않은 B에게 남김 → `memos` 문서 1건(SaveEngine `shutdown` 전에 이미 있음) → B 접속 시 `session:entered` 뒤 `memo:delivered` → `mail:waiting` 순서 → 문서 삭제 → 재접속 때 무전달. 접속 중인 B에게 남기면 실시간 이벤트 없음. 없는 사람·긴 본문 거부 |
| `packages/client/src/commandLine/interpretMemoCommand.test.ts` | 로컬 거부 W1·빈 이름, 서수 버림, 대소문자 보존, 연속 공백, 금지 문자 제거, 81바이트 이상 절단 |
| `packages/client/src/commandLine/interpretMemoCommand.property.test.ts` | fast-check: 임의 줄에서 던지지 않음, 송신 `text`가 `memoTextSchema` 통과, 송신 명령이 `clientCommandSchema` 통과 |
| `packages/client/src/components/describeMemoEvent.test.ts` | 머리줄·본문줄 원문(끝 공백 포함), 여러 건 연결, 서울 시각 `ctime` |
| `packages/client/src/components/combatLogFilter.test.ts`·`transport/errorLifetime.test.ts`(기존 표) | 두 이벤트의 분류 행과 FIXTURES |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | `PROTOCOL_VERSION` 65 |

### 3.9 공유 파일 삽입 자리 (develop 00aafe65 기준)

이 토픽은 **명명·기억(renameRemember) 항목 바로 뒤**를 쓴다. 병행 `title-description-commands`는 **직업전환(classChange) 항목 바로 뒤**를 쓴다. 아래 표는 두 자리 사이에 변경되지 않은 줄이 둘 이상 있는지 실제 파일에서 확인한 결과다.

| 파일 (현재 줄 수) | 이 토픽 삽입 자리 | 병행 D 자리 | 사이 불변 줄 | 이 토픽 뒤 줄 수 (B+N) |
|---|---|---|---|---|
| `packages/shared/src/protocol/commands.ts` (755) | import `:28` 뒤, union `:570` 뒤 | import `:21` 뒤, union `:749` 뒤 | 22~28(7줄), 571~749 | 755 + 3 = 758 |
| `packages/shared/src/protocol/events.ts` (765) | import `:59` 뒤, union `:640` 뒤 | import `:54` 뒤, union `:740` 뒤 | 55~59(5줄), 641~740 | 765 + 4 = 769 |
| `packages/shared/src/protocol/index.ts` (388) | `:260`(renameRememberEvents export 끝) 뒤 | `:388`(파일 끝) 뒤 | 261~388 | 388 + 14 = 402 |
| `packages/shared/src/protocol/version.ts` (81) | 주석 `:80` 뒤·`:81` 값 | 같은 자리 | 충돌 불가피 — D12 재번호 | 81 + 3 = 84 |
| `packages/server/src/ws/router.ts` (538) | import `:54` 뒤, 필드 `:182` 뒤, 등록 `:347` 뒤 | import `:7` 뒤, 필드 `:155` 뒤, 등록 `:270` 뒤 | 모두 20줄 이상 | 538 + 8 = 546 |
| `packages/server/src/ws/commandRegistryDeps.ts` (138) | import `:11` 뒤, Pick `:49`(`'boardStore'`) 뒤, 조립 `:112` 뒤 | 조립 `:90` 뒤(import 없음 예상) | 91~112 | 138 + 3 = 141 |
| `packages/server/src/ws/liveWorldWiringBundle.ts` (176) | import `:14` 뒤, 필드 `:94` 뒤 | 바꾸지 않음 | — | 176 + 7 = 183 |
| `packages/server/src/ws/liveWorldWiring.ts` (572) | 필드 `:152` 뒤, 패스스루 `:543` 뒤 | 바꾸지 않음 | — | 572 + 3 = 575 |
| `packages/server/src/index.ts` (306) | import `:15` 뒤, 생성·`init`, 묶음 `:194` 뒤 | 바꾸지 않음 | — | 306 + 5 = 311 |
| `packages/server/src/ws/mongoSocketHarness.testutil.ts` (285) | `createMongoRepos`·`buildMongoSocketApp` 끝 인자 `memo?` | 바꾸지 않음 | — | 285 + 8 = 293 |
| `packages/client/src/commandLine/interpretCommandLine.ts` (167) | import `:38` 뒤, 분기 `:163`(`chg_name`) 뒤 | `HANDLERS` `:114`(`change_class`) 뒤. 원문 줄이 필요한 분기를 더한다면 `:161`(`action`) 이전 | 39~114, 162~163(2줄) | 167 + 2 = 169 |
| `packages/client/src/components/describeEvent.ts` (730) | import `:163` 뒤, 호출 `:264` 뒤 | import `:156` 뒤, 호출 `:248` 뒤 | 157~163(7줄), 249~264 | 730 + 3 = 733 |
| `packages/client/src/components/describeMailEvent.ts` (55) | `:24` `function` → `export function` | 바꾸지 않음 | — | 55 |
| `packages/client/src/components/EventLog.tsx` (102) | `MULTILINE_EVENT_TYPES` `:49`(`mail:letters`) 뒤 | 바꾸지 않음 | — | 103 |
| `packages/client/src/components/combatLogFilter.ts` (193) | `:158`(`item:rememberObserved`) 뒤 | `:130` 뒤 | 131~158 | 193 + 3 = 196 |
| `packages/client/src/transport/errorLifetime.ts` (276) | `:86` 뒤 | `:48` 뒤 | 49~86 | 276 + 3 = 279 |
| `packages/client/src/components/combatLogFilter.test.ts` (645) | 기대값 표 `EXPECTED` `:126` 뒤(+3), `FIXTURES` `:571` 뒤(+9) | `EXPECTED` `:100` 뒤, `FIXTURES` `:495` 뒤 | 101~126, 496~571 | 645 + 12 = 657 |
| `packages/client/src/transport/errorLifetime.test.ts` (243) | 해제 목록 `:59` 뒤(`memo:written`), 비해제 목록 `:165` 뒤(`memo:delivered`) | `:38` 뒤 | 39~59, 60~165 | 243 + 2 = 245 |

- 800줄 상한 근접 파일(`describeEvent.ts`·`commands.ts`·`events.ts`)은 본문을 새 파일(`memoCommands.ts`·`memoEvents.ts`·`describeMemoEvent.ts`)에 두고 등록 몇 줄만 더한다. 병행 D가 같은 규모(+3~4)를 더해도 세 파일 모두 780줄 미만이다.
- 새 파일은 모두 400줄 미만이다(§3.1 상한).
- **충돌이 불가피한 자리**(나중에 병합하는 쪽이 develop 병합 뒤 푼다): `version.ts`의 값·이력 주석, `version.test.ts`·`index.test.ts`의 단언, `transport-protocol.md`의 bump 행(D12), `command-line-verbs.md:143`(#346 남는 표 한 행 — 이 토픽은 `memo`(메모)를, D는 `set_title`·`clear_title`·`description`을 뺀다), 기준 문서 §후속 자리 표의 이웃 행(`:342` D 행 ↔ `:343` 메모 행).
- `growth-personal-commands.md` 본문 삽입 자리: 이 토픽은 명명·기억 `## 결정` 표 끝(`:165`) 뒤, `## 직업전환`(`:167`) 앞에 `## 메모` 절을 둔다. D는 직업전환 절 끝(`:333`) 뒤에 둔다. 3행 머리글("나머지 여섯 동사")은 두 토픽 모두 고치지 않고 #346의 마지막 토픽이 고친다(D16).
- `command-line-verbs.md` 동사 표: 이 토픽은 `moon_set`(기억) 행(`:28`) 뒤에 `memo`(메모) 행을 더한다. D는 `change_class` 행(`:37`) 뒤다(사이 29~37). `save-policy.md`는 게시판 행(`:16`) 뒤에 메모 행을 더한다.

**동결 파일**(바꾸지 않는다): `ws/plugin.ts`·`ws/sessionFsm.ts`(알림은 `withWorldNotices` 사슬 안), `ws/worldNoticeWiring.ts`(`withMailNotice` 호출 그대로), `repo/mailRepository.ts`·`mail/mailService.ts`·`mail/mailStore.ts`·`ws/handlers/mail.ts`·`ws/mailDeps.ts`(우편 저장·명령 경로), `packages/shared/src/schema/character.ts`(캐릭터 스키마), `packages/shared/src/protocol/chatText.ts`·`naming/legacyByteWidth.ts`(필요한 함수가 이미 있다), `packages/client/src/transport/wsClient.ts`, `packages/client/src/commandLine/composer.ts`·`useComposer.ts`, `packages/client/src/App.tsx`, `packages/client/src/commandLine/oracleVerbTable.ts`(`메모` 행이 이미 있다).

### 3.10 병행 `chat-channel-stream-filter`(#62)와 겹치는 클라이언트 파일

이 토픽은 `App.tsx`·`CommandInput.tsx`·`useCommandQueue`를 건드리지 않는다. 겹칠 수 있는 곳은 이벤트 로그 쪽이다.

| 파일 | 이 토픽 | #62가 건드릴 가능성 | 처리 |
|---|---|---|---|
| `components/EventLog.tsx` | `MULTILINE_EVENT_TYPES`에 한 줄 | 로그 필터·스트림 표시 | 삽입이 `mail:letters` 행 뒤 한 줄이라 #62가 같은 집합을 고치지 않으면 충돌하지 않는다. 고치면 나중 병합 쪽이 행을 합친다 |
| `components/combatLogFilter.ts`·`.test.ts` | 분류 행 2·FIXTURES 2 | 채널 분류가 전투/나머지 분할을 넓히면 같은 파일 | 나중 병합 쪽이 새 이벤트 두 행을 자기 표에 더한다 |
| #62가 새로 만들 `Record<ServerEvent['type'], …>` 전수 표(채널 분류) | — | 생길 가능성이 크다 | 먼저 병합된 쪽 뒤에 병합하는 쪽이 `memo:written`·`memo:delivered`를 분류한다(둘 다 "개인 통지" 계열 — 전역 채널이 아니다) |
| `components/describeEvent.ts` | import·호출 3줄 | 채널 라벨 부착 시 | 삽입 자리가 `describeRenameRememberEvent` 뒤라 별도 자리면 충돌 없음 |

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | `메모` 쓰기와 접속 때 전달만 옮긴다. 접속 실패 기록(`log_fl`)·실시간 알림·읽기 명령·개별 삭제·캐릭터 삭제 때 정리는 범위 밖 | 원본 메모 기능의 전부가 쓰기(`memo`)와 전달(`init_ply` R3)이다. 원본에 읽기 명령이 없다 |
| D2 원본 판정 순서·문구 | W1(입력란) → W3 → W4 → W7 → 포트 상한 → 삽입 → W10, 문구는 `MEMO_TEXT`에 원문 그대로(앞뒤 `\n` 제거). W5 무응답 실패는 `error{internal}` | 완료 기준이 원본 판정·문구다. W4가 W7보다 먼저인 원본 순서를 지키려고 빈 본문도 송신한다(명명 빈 이름 선례) |
| D3 저장 모델 | 새 `memos` 컬렉션, 메모 한 건 = 문서 하나(받는 사람 `_id` 참조), `insertOne` 즉시 await, 인덱스 `{recipientId:1, sentAt:1, _id:1}`. `mails`와 공유하지 않는다 | 받는 사람이 라이브 그래프에 없어도 쌓여야 하므로 write-behind가 아니다(우편 D2). `mails`에 넣으면 `편지삭제`(`deleteMany({recipientId})`)가 메모까지 지우고, strict `lines` 1~40 스키마·`schemaVersion`을 바꿔야 하며, 우편·메모를 따로 되돌릴 수 없다. 저장소 클래스 구조·검증 관례는 `MailRepository`를 따른다 |
| D4 상한 | 받는 사람당 `MEMO_INBOX_MAX` 20건(쓰기 판정, 근사), 읽기·전달 한도 `MEMO_READ_LIMIT` 40건, 본문 80바이트 | 원본은 상한이 없어 디스크를 무한히 채울 수 있었다. 우편 20/40과 같은 숫자로 운영 감각을 맞춘다. 근사 넘침은 읽기 한도가 덮고 남은 건은 다음 접속에 전달된다 |
| D5 길이 판정 | 서버가 `legacyByteWidth(recipient) + 1 + legacyByteWidth(text) > 80`으로 W4를 본다. 입력란은 본문을 80바이트로 잘라 보낸다 | 원본 80은 이름 포함 원문 전체다. 판정을 서버에 둬야 "없는 사람 + 긴 본문"이 W3 문구로 끝난다. 이름이 1바이트 이상이므로 본문 80바이트 절단은 판정을 바꾸지 않는다(property로 고정). 이름 뒤 연속 공백·서수는 세지 않는다(§3.7) |
| D6 본문 정규화 | 입력란이 `normalizeChatText`를 쓰고, 와이어는 본문 금지 집합을 거부, 서버는 `normalizeChatText`로 빈 본문을 다시 판정해 정규화 값을 저장, 저장 스키마는 구조·길이만, 송출은 `toMemoView`로 다시 정규화 | 한 줄 본문이라 우편 줄의 들여쓰기 보존(`stripForbiddenChatChars`)이 필요 없고 채팅과 같은 규칙이 맞다. #338 교훈(저장은 구조·길이만)과 우편 송출 정규화 선례 |
| D7 전달 | 새 배치에서 남긴 순 최대 40건을 `memo:delivered` 한 건으로 보내고 보낸 `_id`만 지운다. 최소 한 번, 유실 없음. 같은 배치가 아니면 보내지도 지우지도 않는다 | 원본 R3(보여 주고 지움)의 포트판이다. 원본의 `view_file`/`unlink` 경쟁 유실을 없애고, 끊긴 연결에 보내 놓고 지우는 유실도 막는다. 드문 중복은 유실보다 낫다 |
| D8 접속 중 대상 | 쓰기는 접속 여부를 보지 않고 실시간 알림을 보내지 않는다. 다음 새 배치 때 전달한다 | 원본과 같다(파일에 쌓이고 `init_ply`에서만 읽는다). 실시간 알림은 우편 OQ3과 같은 원본 밖 기능이다 |
| D9 접속 실패 기록 | `log_fl`을 옮기지 않는다 | 포트 인증은 계정 세션(Firebase)이고 캐릭터 암호 입력·3회 실패 끊기 흐름이 없다. 같은 기능이 필요하면 인증 계층의 감사 기록으로 따로 다룬다 |
| D10 원본 결함 | W7 거부 때 빈 파일 생성·기술자 누수, W5 무응답, 앞 공백 줄의 이름 포함, 경로에 이름 노출은 재현하지 않는다 | 판정 문구가 아니라 파일 I/O 결함이다. 문서 단위 저장(D3)이 구조로 없앤다 |
| D11 색 | 노란색을 옮기지 않는다 | 직업전환의 빨간색 선례. 이벤트 로그에 행별 색 갈래가 없고, 색을 더하면 #62와 겹치는 `EventLog.tsx`를 더 크게 고쳐야 한다 |
| D12 프로토콜 번호 | `PROTOCOL_VERSION` = 브랜치 merge-base develop 값 + 1(지금 65). 병행 `title-description-commands`도 65로 진행하며, 나중에 병합하는 쪽이 develop 병합 뒤 develop + 1로 다시 매긴다. 재번호 때 `transport-protocol.md` 상단 "직전 bump" 행은 맨 앞 단어만 "그 전 bump"로 바꾸고 새 "직전 bump" 행을 그 위에 더한다(덮어쓰기 금지). 숫자는 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`에만 둔다 | 판별 union variant를 더하면 구버전이 신규 `type`을 거부한다. 번호를 네 곳에만 두면 재번호가 기계적이다 |
| D13 와이어 이름 | 명령 `memo:write`, 이벤트 `memo:written`(본인 결과)·`memo:delivered`(접속 전달). 새 `memo:` 네임스페이스, 새 파일 두 개 | 우편(`mail:send`/`mail:sent`/`mail:waiting`)과 같은 "명령 동사 / 과거분사 결과" 짝이다. `commands.ts`·`events.ts`가 800줄 상한에 가깝다 |
| D14 이름 조회·주입 | `MemoStore`에 `findActiveByName`을 함께 둔다(`createMemoStore(memos, characters)`). `LiveWorldWiringBundle.memoStore?` 패스스루, 없으면 `memo:write` 미등록·전달 없음 | 우편 OQ7·D8 선례 — 진입 seam(`characterRepo`)을 넓히지 않고, 필드 하나로 등록·미등록이 갈려 테스트 조립과 되돌림이 단순하다 |
| D15 알림 사슬 | `withMailNotice` 한 곳에서 새 배치마다 "메모 전달 → 편지 알림"을 한 사슬로 돌린다. `withWorldNotices`·`plugin.ts`·`sessionFsm.ts`는 바꾸지 않는다 | 원본 순서(R3 → R4)를 보장하려면 두 비동기 조회를 한 사슬에 둬야 한다. 감싸기를 따로 두면 저장소 응답 순서에 따라 편지 알림이 먼저 올 수 있다. 배치 세대 판정을 한 벌만 둔다 |
| D16 기준 문서 | `growth-personal-commands.md`에 `## 메모` 절(명명·기억 결정 표 뒤, 직업전환 절 앞)을 둔다. `mail.md` §편지 알림에는 "같은 사슬에서 메모 전달이 먼저"라는 한 줄과 링크만 더한다. 3행 머리글은 고치지 않는다 | 이슈 #346의 기준 문서가 growth다. 저장 구조는 우편과 닮았지만 명령 범위는 #346이고, `mail.md`는 #37 우체국 명령의 기준이다. 머리글은 병행 D와 같은 줄을 다투므로 #346의 마지막 토픽이 고친다 |
| D17 입력란 | 원문 줄이 필요해 `interpretCommandLine` 진입점 분기 1줄(`chg_name` 뒤)로 `chatHeadOf(line)`을 넘긴다. 로컬 거부는 W1과 빈 이름 둘이다 | 본문 대소문자는 소문자화된 `parsed`에 없다(명명 선례). 빈 이름은 원본에서도 파일이 없어 같은 문구다 |
| D18 레인 | 메모 전용 직렬 레인(`createBankLane` 재사용, 인스턴스는 우편과 따로) | 같은 보낸이의 상한 판정·삽입 경쟁을 없앤다. 우편 레인을 공유하면 우편 대기열 포화가 메모를 막는다 |

## 5. Non-goals

- 접속 실패 기록(`log_fl`, `misc.c:602-630`)과 DM 로그 열람(`dm3.c:704`).
- 접속 중인 받는 사람에게 실시간 알림, 메모 읽기·개별 삭제·답장 명령, 보낸 메모 취소.
- 캐릭터 soft-delete 때 그 캐릭터 앞·그 캐릭터가 보낸 메모 정리, 보관 기간 만료.
- 원본 메모 데이터 변환(저장소에 원본 `fal/` 데이터가 없다).
- 노란색 표시·메모 전용 패널(#62 소셜 패널 범위).
- DM 메모장 `*메모`(`notepad`) — DM·빌더 명령 트랙.
- 향상·칭호·칭호삭제·묘사(#346의 다른 갈래), 기준 문서 3행 머리글 갱신.
- 받는 사람 상한의 정확한 보장(트랜잭션·카운터 문서).

## 6. Open Questions

모두 결정으로 닫았다. 근거는 §4에 있다.

| # | 질문 | 결정 |
|---|---|---|
| OQ1 | 우편과 저장 계층을 공유할까 | 공유하지 않는다 — 별도 `memos`, 구조는 `MailRepository` 관례(D3) |
| OQ2 | 상한 숫자 | 20건·40건·80바이트, 받는 사람 상한은 근사(D4) |
| OQ3 | W4 길이를 어디서 판정하나 | 서버, 이름 + 1 + 본문 폭. 입력란 절단은 판정을 바꾸지 않는다(D5) |
| OQ4 | 전달 뒤 삭제 시점과 실패 | 송신 성공 뒤 보낸 `_id`만 삭제, 최소 한 번(D7) |
| OQ5 | 접속 실패 기록 이식 | 하지 않는다(D9) |
| OQ6 | 메모·편지 알림 순서 | 한 사슬에서 메모 먼저(D15) |
| OQ7 | 색 | 옮기지 않는다(D11) |
| OQ8 | 기준 문서 위치 | growth 문서 절, `mail.md`는 한 줄 링크(D16) |

## 7. Related Documents

- **오라클**: `legacy/muhan/src/command12.c:84-149`(`memo`), `player.c:226-253`(`init_ply` R1~R4), `misc.c:602-630`·`command1.c:140-152`(`log_fl`, 범위 밖), `command1.c:440-470`(`fullstr`)·`:670-685`(`cut_command`), `global.c:437`, `mtype.h:34`(`ACC`)
- **기준 문서**: [growth-personal-commands.md](../../specs/growth-personal-commands.md)(이 토픽이 `## 메모` 절을 더한다)
- **우편 선례**: [mail.md](../../specs/mail.md)(저장 단위·`findActiveByName`·`withMailNotice`·레인·송출 정규화·`ctime`) · [bulletin-boards.md](../../specs/bulletin-boards.md)(같은 주입 seam)
- **영속**: [save-policy.md](../../specs/save-policy.md)(즉시 단일 문서 쓰기 행) · [persistence.md](../../specs/persistence.md)(저장소 목록·operator 주입 경로 없음·부팅 `init`)
- **와이어**: [transport-protocol.md](../../specs/transport-protocol.md)(bump 이력) · [command-line-verbs.md](../../specs/command-line-verbs.md)(`memo` 행·남는 표) · [ws-resource-guard.md](../../specs/ws-resource-guard.md) · [ws-rate-limit.md](../../specs/ws-rate-limit.md)
- **텍스트 규칙**: `packages/shared/src/protocol/chatText.ts`, #338(저장 스키마는 구조·길이만), #304(정규화 후속)
- **분할 근거**: `git show b22bf353:docs/topics/item-rename-stone-memory/spec.md` §1.3, 이슈 #346 진행 표 갈래 E
- **병행 토픽**: `title-description-commands`(#346 D), `chat-channel-stream-filter`(#62)
