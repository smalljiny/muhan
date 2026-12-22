# 패거리말과 패거리공지 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #37 (partial)

> **Scope**: 원본 명령 패거리말·`]`(`family_talk`)와 패거리공지(`family_news`), 접속 때 보이는 패거리 공지(`player.c:234-241`)를 이식한다. 초대(`invite`)는 패거리와 무관한 개인 집 출입 명단이라 이 갈래에서 뺀다(D1). 선전포고와 전쟁도 범위 밖이다.

패거리 데이터·소속 정리·레인은 병합 예정인 PR #410(PROTOCOL 76)의 것을 쓴다. 이 문서의 포트 줄 수와 위치는 그 브랜치(4de02987)에서 쟀다. 구현은 #410 병합 뒤에 시작한다.

## 1. Overview

### 1.1 Background

[`family-guild.md`](../../specs/family-guild.md)가 가입·허가·탈퇴·추방·조회를 옮겼고 패거리말과 패거리공지를 후속으로 남겼다. 두 동사는 `oracleVerbTable.ts:260·266·267`에 행만 있고 해석 핸들러가 없어 passthrough로 간다.

원본 문구는 `iconv` 변환본에서 옮겼다. 표의 `W`는 말, `N`은 공지 판정이다. PFAMIL은 패거리원 플래그이고 신청자(PRDFML)에게는 없다. PFMBOS는 두목이다.

#### 1.1.1 패거리말 `family_talk`(command11.c:729-771, 등록 `global.c:447-448`)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| W1 | :743-746 | PFAMIL 아님(신청자 포함) | 당신은 패거리에 속해있지 않습니다. |
| W2 | :747-750 | 침묵(PSILNC) | 입이 막혀 말이 나오질 않습니다. |
| W3 | :752-758 | 본문이 빔. 본문은 255바이트에서 자른다 | 패거리원들에게 무슨 말을 하시려고요? |
| W4 | :760-767 | 접속 중(`fd != -1`)이고 PFAMIL이며 패거리 번호가 같은 전원에게, **화자 본인 포함** | `<이름>>>> <본문>`(노랑 33) |
| W5 | :768-769 | 운영자 도청 `broadcast_eaves` | `>>> %s님이 [%s]에게 "%s" 라고 이야기합니다.` |

- 이야기 듣기 거부(PIGNOR), 듣기거부 목록, 실명, 방 위치를 보지 않는다. 은신도 풀지 않는다.
- 이름은 `%s`라 투명한 화자도 가리지 않는다. 그룹말의 `%M`(`command10.c:290`)과 다르다.
- 화자에게 따로 가는 확인 문구가 없다. 본인도 W4의 같은 줄을 받는다.

#### 1.1.2 패거리공지 `family_news`(post.c:287-347)·`newsedit`(post.c:353-393)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| N1 | :299-302 | PFAMIL 아님(신청자 포함) | 당신은 패거리에 가입되어 있지 않습니다. |
| N2 | :313-323 | 인자가 하나이고 첫 글자가 `a` — 줄 입력을 시작한다. **두목인지 보지 않는다** | `패거리 공지:` / `->` |
| N3 | :324-328 | 인자가 하나이고 첫 글자가 `d`, 두목 아님 | 삭제는 두목만 가능합니다. |
| N4 | :329-331 | 인자가 하나이고 첫 글자가 `d`, 두목. 파일이 없어도 같은 문구다 | 공지 내용을 지웠습니다. |
| N5 | :333-336 | 인자가 하나이고 그 밖의 글자 | 잘못된 옵션입니다. |
| N6 | :339-341 | 인자가 없거나 둘 이상, 공지 있음 | 파일 내용(`view_file`) |
| N7 | :342-344 | 인자가 없거나 둘 이상, 공지 없음 | 패거리의 공지사항이 없습니다. |
| N8 | :362-366 | 입력 줄의 첫 글자가 `.` | 공지를 남겼습니다. |
| N9 | :368-392 | 그 밖의 줄 — 79바이트로 잘라 파일 끝에 붙인다. 빈 줄도 붙는다 | `->` |

- 저장 위치는 `player/family/family_news_<패거리 번호>`이고 이어 쓰기만 있다. 쓴 사람과 시각을 남기지 않는다.
- 파일을 새로 만들 때 머리줄(공백 22칸 + `=== 패거리 공지 ===`)과 빈 줄을 먼저 쓴다(:369-373). 이 줄은 40바이트 버퍼(`tmpstr`, :358)를 넘긴다. 포트는 머리줄을 저장하지 않고 표시할 때 그리므로 해당하지 않는다. 한 줄도 쓰지 않고 `.`을 치면 파일을 만들지 않는다.
- 전체 줄 수 상한이 없다. `view_file`은 19줄마다 멈추고 `[엔터]`를 묻는다(`misc.c:332-447`).
- `docs/notes/game-analysis-20260625/a10-social-world.md:157`은 "두목만 append하거나 지울 수 있다"고 적었지만 원본의 쓰기 갈래에는 두목 검사가 없다. 이 토픽이 그 문장을 고친다.

#### 1.1.3 접속 때 패거리 공지(player.c:234-241)

패거리원이고 공지 파일이 있으면 청록색으로 보인다. 없으면 아무 말도 하지 않는다. 순서는 서버 소식 → 패거리 공지 → 메모 → 편지 알림이다.

#### 1.1.4 초대 `invite`(command12.c:337-428)

초대는 **개인 집**의 출입 명단을 고치는 명령이다.

| 항목 | 원본 |
|---|---|
| 자격 | 집 번호 `daily[DL_MARRI].max`가 0이 아니고(:348-351) 현재 방이 RONMAR(40)이다(:352-355). 패거리·기혼 상태를 읽지 않는다 |
| 집 번호를 주는 곳 | DM 명령 `*set <이름> sp <번호>`뿐이다(`dm3.c:292-293`) |
| 저장 | `player/invite/invite_<집 번호>`, 이름 최대 10줄 |
| 명단을 읽는 곳 | 방향 이동(`command2.c:534-549`)과 `가`(`command6.c:278-291`)의 사유지 판정 |
| 함께 필요한 것 | 접속 때 남의 집이면 1번 방으로 옮기기(`player.c:115-117`) |

포트에는 집 번호 필드가 없고 RONMAR 게이트는 번호 0·초대 없음으로 고정되어 있다(`world/moveGates.ts` `marriageGate`, `goGates.ts:163`).

### 1.2 Purpose

패거리원이 `<말> 패거리말`이나 `<말> ]`로 접속 중인 같은 패거리원 전원과 말하고, `패거리공지`로 공지를 읽고 `a 패거리공지`로 덧붙인다. 두목은 `d 패거리공지`로 지운다. 접속한 패거리원에게는 공지가 자동으로 보인다.

### 1.3 Mergeable Unit Check

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. PR #410이 만든 묶음에 명령 셋, 이벤트 둘, 기존 이벤트의 variant 셋을 더한다 |
| 독립 되돌림 | 된다. 새 컬렉션 `familyNews`는 옛 빌드가 읽지 않는다. 남겨도 되고 `db.familyNews.drop()`으로 지워도 된다 |
| 다른 PR과 독립 | 선행은 PR #410 하나다. 병행 #405·#396과는 프로토콜 번호와 문서 이력 행만 겹친다(§3.7) |
| Coupling Rationale | 말과 공지는 따로 배포할 수 있는 목표 둘이라 분할 신호(셋 이상)에 걸리지 않는다. 같은 묶음 파일(`familyText.ts`·`familyCommands.ts`·`familyEvents.ts`)과 같은 전수 표를 고치므로 나누면 번호와 충돌 처리만 두 번 한다. 접속 공지는 공지 저장이 있어야 동작한다 |

## 2. Goals

- **G1** 패거리말 W1~W4를 원본 순서·문구·수신자로 재현한다. 투명한 화자의 이름도 그대로 보이고, 이벤트 로그에서 `패거리말` 채널로 따로 끌 수 있다.
- **G2** 패거리공지 읽기·쓰기·지우기 N1~N9를 원본 순서·문구로 재현한다. 공지는 서버를 다시 켜도 남는다.
- **G3** 새로 접속한 패거리원에게 공지가 있으면 한 번 보인다. 끊겼다 돌아온 재연결에는 보이지 않는다.
- **G4** 입력란 `<말> 패거리말`·`<말> ]`·`패거리공지`·`a 패거리공지`·`d 패거리공지`가 와이어 명령을 보내고, 정상 줄은 `bad_payload`를 만들지 않는다.

## 3. Architecture

### 3.1 구성 요소

새 파일은 테스트를 포함해 400줄 미만이다.

| 계층 | 파일 | 변경 |
|---|---|---|
| shared | `protocol/familyText.ts` | 문구(§3.5)와 상한 상수(§3.3) |
| shared | `protocol/familyCommands.ts`·`familyEvents.ts` | §3.4의 스키마를 기존 묶음 배열에 더한다 |
| shared | `protocol/index.ts`·`version.ts` | 새 이름 export, 번호와 이력 |
| server repo | `repo/familyRepository.ts` | `readNews`·`appendNews`·`clearNews`, `dissolveFamily`가 공지도 지운다 |
| server domain | `family/familyStore.ts` | 위 세 메서드를 계약에 더한다 |
| server domain | `family/familyTalkNewsRules.ts`(새 파일) | 순수 `judgeFamilySay`·`judgeNews`·`judgeNewsWrite`, 송출 정규화 `toNewsView` |
| server ws | `ws/handlers/familyTalk.ts`(새 파일) | `family:say` |
| server ws | `ws/handlers/familyNews.ts`(새 파일) | `family:news`·`family:newsWrite`와 접속 공지가 함께 쓰는 `sendEntryNews` |
| server ws | `ws/familyRegistration.ts` | 세 명령 등록 |
| server ws | `ws/familyEntryWiring.ts` | 소속 정리 뒤 접속 공지 |
| client | `commandLine/interpretFamilyCommand.ts` | `family_news` 해석, `interpretFamilySay` |
| client | `commandLine/interpretCommandLine.ts` | `family_talk` 분기 1줄(`gtalk`·`m_send` 선례) |
| client | `commandLine/composerFamily.ts`, `composerFamilyNews.ts`(새 파일) | `family` 갈래의 `news` 단계 |
| client | `components/describeFamilyEvent.ts`·`EventLog.tsx` | 표시 문구, 새 이벤트 `family:newsShown` 행의 공백 보존 |
| client | `components/streamChannel.ts`·`combatLogFilter.ts`, `transport/errorLifetime.ts` | 새 이벤트 둘의 분류 |

`commands.ts`(790줄)·`events.ts`(797줄)·`ws/router.ts`·`ws/commandRegistryDeps.ts`·`server/src/index.ts`·`ws/plugin.ts`는 고치지 않는다. 묶음 배열과 `registerFamilyHandlers`가 이미 연결되어 있고 저장소 인스턴스도 그대로 쓴다. 이동 게이트(`moveGates.ts`·`goGates.ts`)도 고치지 않는다.

### 3.2 패거리말 흐름

`family:say{text}`는 전 구간이 동기다. 레인에 넣지 않고 DB를 읽지 않는다(D3).

1. 라이브가 없으면 `error{internal}`. 거부는 모두 `error{rule_rejected, 원문}`이고 `id`를 돌려준다.
2. 거울 `family`가 꺼져 있으면 W1, `resolveActorFlags`의 PSILNC면 W2, `normalizeChatText(text)`가 비면 W3이다.
3. 수신자는 라이브 접속자 가운데 거울 번호가 화자와 같은 사람이다. 화자를 뺀 각자에게 `family:said`를 격리해 보낸다(한 명의 송신 실패가 다음 사람을 막지 않는다). 연결이 끊긴 사람에게 보낸 것은 송신기에서 사라진다.
4. 화자는 같은 `family:said`를 명령 응답으로 받는다.

### 3.3 공지 저장과 흐름

```text
familyNews  { _id: int(1..15) 패거리 번호, lines: string[], updatedAt: Date }     추가 인덱스 없음
```

| 상수 | 값 | 뜻 |
|---|---|---|
| `FAMILY_NEWS_LINE_MAX_BYTES` | 79 | 한 줄의 원본 바이트 폭(post.c:380 `strncpy(…, 79)`) |
| `FAMILY_NEWS_WRITE_MAX_LINES` | 40 | 한 번에 덧붙이는 줄 수(D6) |
| `FAMILY_NEWS_MAX_LINES` | 100 | 패거리 하나의 전체 줄 수(D6) |

저장 메서드:

- `readNews(familyId)`는 줄 배열을 돌려준다. 문서가 없으면 빈 배열이고, 빈 배열은 "공지 없음"이다.
- `appendNews(familyId, lines, now)`는 1~40줄을 받는다. 문서가 없으면 `$setOnInsert`로 빈 문서를 먼저 만들고, 이어서 `lines.<100 − n>`이 없을 때만 `$push … $each`로 `n`줄을 한 번에 붙인다. 붙였는지를 boolean으로 돌려준다. 조건이 한 갱신 안에 있어 동시에 써도 100줄을 넘지 않고, 넘칠 쓰기는 일부도 붙지 않는다.
- `clearNews(familyId)`는 문서를 지운다. 없어도 성공이다.
- `dissolveFamily`는 소속 행을 지운 뒤 공지도 지운다. 돌려주는 값은 지금처럼 지운 소속 행 수다. `ops:family create`가 해체한 번호를 덮어쓸 때도 이 메서드를 먼저 부르므로 새 패거리가 옛 공지를 물려받지 않는다(D5).
- 저장 스키마는 줄 수와 바이트 폭만 본다. 금지 문자는 우편처럼 송출 단계 `toNewsView`가 지운다([`mail.md`](../../specs/mail.md) §저장).

명령은 기존 `submitReconciled`로 패거리 레인에서 돌고, 시작할 때 소속을 정리한다. 두목은 `FamilyStanding.isBoss`다.

| 명령 | 흐름 |
|---|---|
| `family:news{action}` | N1 → `write`면 `family:composing{step:'news'}` / `delete`면 N3 → `clearNews` → `newsDeleted` / `invalid`면 N5 / `read`면 공지가 있을 때 `family:newsShown`, 없을 때 N7 |
| `family:newsWrite{lines}` | N1 → 빈 배열이면 저장하지 않고 `newsWritten` → `appendNews`가 false면 `newsFull` 거부 → `newsWritten` |

- N3·N5·N7은 `error{rule_rejected, 원문}`이다. N7을 거부로 두는 것은 우편의 "받은 편지가 없습니다."와 같은 처리다.
- `family:newsWrite`는 시작을 건너뛰어도 N1을 다시 본다. 쓰는 사이 추방됐으면 N1로 거부된다.
- 저장소 오류 로그에는 공지 본문을 싣지 않는다. 지금 `runFamilyFlow`의 로그 필드(`err`·`characterId`·`type`)를 그대로 쓴다.

**접속 공지**: `withFamilyEntry`가 새 배치의 소속 정리를 마친 뒤, 결과가 패거리원이면 `readNews`를 부르고 줄이 있으면 `family:newsShown`을 보낸다. 읽기가 끝났을 때 같은 배치 세대이고 라이브에 있을 때만 보낸다. 실패는 기록만 한다. `place`는 기다리지 않으므로 메모·편지 알림과의 순서는 보장하지 않는다.

### 3.4 와이어 (PROTOCOL = 병합 시점의 develop + 1)

모두 strict다. 결과·통지는 `correlationId`를 싣지 않는다.

```text
family:say        { text: string(0..CHAT_TEXT_MAX), id? }        // '' 허용 — W1·W2가 W3보다 먼저다
family:news       { action: 'read' | 'write' | 'delete' | 'invalid', id? }   // invalid 허용 — N1이 N5보다 먼저다
family:newsWrite  { lines: newsLine[0..40], id? }

family:said       { speakerCharacterId: string(1..), speakerName: 캐릭터 이름, text: string(1..CHAT_TEXT_MAX) }
family:newsShown  { lines: newsLine[1..100] }
family:composing  + { step: 'news' }
family:result     + { kind: 'newsWritten' } | { kind: 'newsDeleted' }
```

`newsLine`은 빈 줄을 허용하고 79바이트 이하이며 본문 금지 문자가 없는 문자열이다(`mailLineSchema`와 같은 규칙). `family:said.text`는 `group:said`와 같은 본문 규칙이다.

| 이벤트 | 채널 | 일시 오류 지우기 | 전투 로그 |
|---|---|---|---|
| `family:said` | `family`(라벨 `패거리말`) | 아니오 | 아니오 |
| `family:newsShown` | `game` | 예 | 아니오 |

채널 `family`는 `그룹말` 바로 뒤, `사랑말` 앞에 둔다. `isSelfAuthored`는 `family:said`의 화자 id가 본인이면 참이라, 채널을 꺼도 자기가 보낸 줄은 남는다.

### 3.5 문구 — `FAMILY_TEXT`에 더하는 키

| 키 | 문구 | 원본 |
|---|---|---|
| `sayNotMember` | 당신은 패거리에 속해있지 않습니다. | command11.c:744 |
| `saySilenced` | 입이 막혀 말이 나오질 않습니다. | command11.c:748 |
| `sayEmpty` | 패거리원들에게 무슨 말을 하시려고요? | command11.c:756 |
| `said(n, t)` | `${n}>>> ${t}` | command11.c:764 |
| `newsAsk` | 패거리 공지: | post.c:316 |
| `newsLinePrompt` | -> | post.c:316·:388 |
| `newsNotBoss` | 삭제는 두목만 가능합니다. | post.c:326 |
| `newsDeleted` | 공지 내용을 지웠습니다. | post.c:330 |
| `newsBadOption` | 잘못된 옵션입니다. | post.c:334 |
| `newsNone` | 패거리의 공지사항이 없습니다. | post.c:343 |
| `newsWritten` | 공지를 남겼습니다. | post.c:364 |
| `newsHeader` | 공백 22칸 + `=== 패거리 공지 ===` | post.c:371 |
| `newsFull` | 패거리 공지가 가득 찼습니다. 두목이 지워야 더 쓸 수 있습니다. | 포트 문구(D6) |
| `newsTooLong` | 공지가 너무 깁니다. 줄 처음에 [.]을 치면 남깁니다. | 포트 문구(D6) |

N1은 같은 문구인 기존 키 `rosterNotMember`를 쓴다.

### 3.6 입력란과 표시

| 입력 | 결과 |
|---|---|
| `<말> 패거리말`, `<말> ]` | `family:say{text}`. 동사 앞 원문(`chatHeadOf`)을 쓰고 빈 본문도 보낸다 |
| `CHAT_TEXT_MAX`를 넘는 말 | 로컬 거부 "너무 깁니다."(그룹말·사랑말 선례) |
| `패거리공지`, 인자가 둘 이상 | `family:news{action:'read'}` |
| 인자 하나, 첫 글자 `a` / `d` / 그 밖 | `write` / `delete` / `invalid`. 토크나이저가 이미 ASCII를 소문자로 바꾼다 |

`family:composing{step:'news'}`를 받으면 composer `family` 갈래가 `news` 단계로 시작한다. 이벤트 로그에는 `패거리 공지:`가 보이고 입력란 자리표시는 `->`, 힌트는 `패거리 공지를 쓰는 중 (<n>/40줄)`이다.

| 입력 줄 | 결과 |
|---|---|
| 첫 글자가 `.` | 모은 줄로 `family:newsWrite`를 보내고 끝난다. 줄이 없어도 보낸다 |
| 40줄이 찬 뒤의 줄 | 버리고 `newsTooLong`을 로컬로 보인다 |
| 그 밖(빈 줄 포함) | 금지 문자를 지우고 79바이트에서 글자 경계로 잘라 모은다(우편 갈래와 같은 규칙) |

`family:newsShown`은 `newsHeader`, 빈 줄, 본문 줄을 `\n`으로 이어 한 번에 그린다.

### 3.7 공유 파일과 병행 토픽

- **번호**: `PROTOCOL_VERSION`은 병합 시점의 develop + 1이다. 늦게 병합하는 쪽이 develop을 병합한 뒤 번호를 다시 매긴다. 고칠 곳은 `version.ts` 이력, `version.test.ts`, `index.test.ts`, `transport-protocol.md` 상단 이력이다.
- **#405(주문)·#396(임무)**: 이 토픽은 패거리 파일과 위 번호 자리만 고친다. `combatLogFilter.ts`·`errorLifetime.ts`·`streamChannel.ts`의 행은 기존 패거리 행 바로 뒤에 더하고, 충돌하면 양쪽 행을 모두 남긴다.
- **기준 문서**: `family-guild.md`가 상세를 소유한다. 범위 밖 목록에서 두 명령을 빼고 판정 표·저장·와이어·한계에 더한다. `command-line-verbs.md`(동사 행 둘 추가, passthrough 표에서 두 handler 삭제), `social-chat-ui.md`(채널 표, 채널 수 11 → 12, 본인 줄 규칙), `persistence.md`(`familyNews`), `transport-protocol.md`(이력), `mail.md`·`bulletin-boards.md`(범위 밖의 패거리 공지 줄에 링크), `glossary.md`(패거리말·패거리 공지)는 한두 줄씩 고친다. 분석 노트 `docs/notes/game-analysis-20260625/a10-social-world.md:157`의 "두목만 append" 문장도 원본대로 고친다(§1.1.2).

### 3.8 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 말의 길이 | 255바이트에서 자름 | 상한 초과는 로컬 거부 |
| 색 | 말 노랑, 접속 공지 청록 | 색 없음. 말은 채널로 구분 |
| 운영자 도청 W5 | 있음 | 없음(D4) |
| 공지 저장 시점 | 줄마다 즉시 파일에 붙음 | `.`을 칠 때 모은 줄을 한 번에 붙임. 그 전에 끊기면 쓰던 줄이 사라짐 |
| 공지 줄 수 | 상한 없음 | 한 번에 40줄, 전체 100줄(D6) |
| 긴 공지 | 19줄마다 멈춤 | 한 번에 보임 |
| 해체·번호 재사용 | 공지 파일이 남아 새 패거리가 물려받음 | 해체할 때 지움(D5) |
| 두목 여부 | 접속 때 켠 플래그 | 명령마다 패거리 표로 계산(PR #410 방식) |

**알려진 한계**: 패거리말은 거울만 보므로, 운영자가 해체하고 번호를 다시 쓰면 접속 중이던 옛 패거리원이 다음 접속이나 레인을 쓰는 패거리 명령까지 새 패거리의 말을 듣고 할 수 있다. `family-guild.md` 알려진 한계의 이동·PvP 거울 문제와 같은 원인이고, `ops:family create`의 미리 보기가 이미 경고한다.

### 3.9 테스트 전략

**새 테스트**

- 판정: `familyTalkNewsRules.test.ts`가 W1~W3, N1·N3·N5·N7, 전체 상한을 원본 줄 번호와 함께 고정한다. 각 판정은 앞선 판정을 모두 통과하는 입력으로 검증한다(예: N3은 두목이 아닌 패거리원, W3은 침묵이 아닌 패거리원).
- 저장소(실 Mongo): 덧붙이기 순서, 99줄 + 1줄 성공, 99줄 + 2줄 거부와 내용 불변, 없는 문서에 동시 덧붙이기, 동시에 써도 100줄 이하, 지우기, `dissolveFamily`가 그 번호의 공지만 지우고 반환값은 그대로임.
- 핸들러: 같은 패거리만 수신, 신청자·다른 패거리·무소속 제외, 이야기 듣기를 거부한 사람도 수신, 투명한 화자의 이름 유지, 화자는 응답으로 한 번만 수신, `family:say`가 저장소를 부르지 않음. 공지는 시작 뒤 추방된 사람의 `newsWrite`가 N1로 거부되는 경우를 포함한다.
- 접속: 공지 있음·없음·신청자·재연결·읽는 중 퇴장·저장소 오류.
- 클라이언트: 입력란 해석과 property(정상 줄은 명령 스키마를 통과), composer `news` 단계, 표시 문구와 공백 보존, 채널 분류.
- 실소켓 통합 1개: 두목과 패거리원이 `]`에 해당하는 `family:say`를 주고받고, 패거리원이 공지를 쓰고, 재접속한 두목이 공지를 받고, 지운 뒤 읽으면 N7이다.
- 새 e2e는 없다. composer 연결은 기존 `family.spec.ts`가, 왕복은 실소켓 통합이 덮는다.

**깨지는 정확 일치 테스트와 전수 표**(grep으로 확인)

| 파일 | 고칠 것 |
|---|---|
| `shared/…/version.test.ts:6`·`index.test.ts:97` | 번호 |
| `shared/…/familyText.test.ts:182` | `FAMILY_TEXT` 키 전체 비교 — 새 문구 추가 |
| `shared/…/familyWire.test.ts` | 묶음 길이 비교 — 명령 셋, 이벤트 둘 추가 |
| `client/…/streamChannel.test.ts` | `EXPECTED` 두 행, 채널 목록(:259 이하)과 `toBe(10)`(:280) → 11 |
| `client/…/ChannelFilter.test.tsx:9` | `LABELS`에 `패거리말` |
| `client/src/App.channelFilter.test.tsx:87` | `toHaveLength(10)` → 11 |
| `client/e2e/channelFilter.spec.ts:14·:28` | `CHANNEL_LABELS`와 단계 이름의 개수 |
| `client/…/combatLogFilter.test.ts` | `EXPECTED`·`FIXTURES` 두 행씩 |
| `client/…/errorLifetime.test.ts` | 지움·유지 목록에 한 행씩 |

`composer.test.ts:286-287`의 시작 표·갈래 표 키 비교는 그대로 통과한다. 새 시작 이벤트나 갈래를 더하지 않고 `family` 갈래에 단계만 더하기 때문이다. `fakeFamilyStore.testutil.ts`에는 공지 세 메서드를, `familyLiveWorld.testutil.ts`의 컬렉션 정리 목록에는 `familyNews`를 더한다. `router.family.test.ts`의 명령 목록에도 셋을 더한다. `familyRules.test.ts`는 395줄이라 새 판정 테스트를 넣지 않는다.

### 3.10 예상 Story

1. shared: 문구·상수·스키마·번호와 클라이언트 전수 표(채널 포함)
2. server: 패거리말 판정·핸들러·등록
3. server: 공지 저장소·판정·핸들러
4. server: 접속 공지와 실소켓 통합
5. client: 입력란·composer·표시, 기준 문서

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 초대 | 이 갈래에서 뺀다. 후속 `private-house-invite`가 집 번호·운영 CLI·이동 게이트·접속 재배치와 함께 옮긴다 | 초대는 패거리도 결혼도 읽지 않고 집 번호만 본다(§1.1.4). 포트에는 집 번호를 줄 길이 없어 명령만 옮기면 모두에게 "당신은 사용할 권한이 없습니다."만 답한다. 결혼 토픽도 같은 까닭으로 나눴다(`git show 96229adf:docs/topics/marriage-commands/spec.md` D0) |
| D2 패거리말의 거름 | 침묵만 본다. 듣기 거부·듣기거부 목록·실명을 보지 않고 화자 이름을 가리지 않는다 | 원본에 검사가 없고 이름이 `%s`다(command11.c:743-767). 듣기 싫은 사람은 채널을 끌 수 있다 |
| D3 패거리말의 소속 판정 | 캐릭터 거울만 보고 동기로 처리한다. 레인과 DB를 쓰지 않는다 | 거울이 원본 PFAMIL·패거리 번호에 해당한다. 추방·탈퇴는 거울을 바로 끄므로 나간 사람이 듣지 못한다. 레인은 진행 1·대기 4라 대화를 넣으면 두목의 허가·추방이 밀린다. 해체 직후의 틈은 §3.8의 한계로 남긴다 |
| D4 운영자 도청 | 옮기지 않는다 | 이야기·그룹말이 이미 옮기지 않았다(`tell.ts`·`groupTalk.ts` 머리 주석). 포트에 도청 플래그가 없다 |
| D5 공지 저장 | 새 컬렉션 `familyNews`, 문서 하나에 줄 배열. 해체할 때 지운다 | `families`는 strict 스키마라 필드를 더하면 되돌린 빌드가 문서를 읽지 못한다. 패거리 문서는 명령마다 읽고 캐시에도 올라가 본문을 싣기에 맞지 않는다. 원본처럼 번호에 공지를 남기면 새 패거리가 남의 공지를 본다 |
| D6 공지 상한 | 한 번에 40줄, 전체 100줄. 넘치면 거부하고 옛 줄을 지우지 않는다 | 원본에는 상한이 없지만 패거리원 누구나 쓸 수 있어 문서와 접속 화면이 끝없이 커진다. 40은 우편, 100은 게시판의 줄 수 상한과 같다. 오래된 줄을 밀어내면 두목만 지울 수 있다는 규칙을 우회한다 |
| D7 공지 쓰기 권한 | 패거리원 누구나 쓰고 지우기는 두목만 한다. 신청자는 읽지도 못한다 | 원본 그대로다(post.c:299·:313-332). 쓴 사람 이름도 원본처럼 보이지 않는다 |
| D8 판정 위치 | 잘못된 옵션과 빈 말도 서버로 보낸다. 로컬 거부는 길이 상한뿐이다 | 소속 판정(N1·W1)이 먼저라 클라이언트가 거르면 문구가 달라진다. 가입허가·사랑말과 같은 방식이다 |
| D9 composer | 새 갈래를 만들지 않고 `family` 갈래에 `news` 단계를 더한다. 확정할 때 한 번에 저장한다 | `family:composing`이 이미 시작 이벤트다. 서버가 줄 편집 상태를 갖지 않는 우편·게시판 계약과 같다 |
| D10 접속 공지 | `withFamilyEntry`의 소속 정리 뒤에 붙이고 명령과 같은 `family:newsShown`을 쓴다 | 정리 전에 읽으면 해체·추방된 사람이 공지를 본다. 새 배치 기준과 세대 검사가 그 자리에 이미 있다 |
| D11 채널 | 패거리말 전용 채널 `family`를 둔다 | 그룹말·사랑말 선례다. 이야기와 묶으면 한쪽만 끌 수 없다 |

## 5. Non-goals

- 초대(`invite`)와 개인 집 — 집 번호, 초대 명단, RONMAR 이동·`가` 게이트, 접속 재배치(D1).
- 선전포고(`call_war`)와 전쟁 효과, 두목 사망 공지 — 후속 `family-war`.
- 운영자 도청(D4), 운영 CLI의 공지 보기·지우기.
- 공지의 작성자·시각 표시, 한 줄 고치기, 새 공지 실시간 알림, 19줄마다 멈추는 화면.
- 접속 때의 서버 소식(`log/news`)과 원본 공지 파일 변환. 저장소의 `legacy/muhan/player/family/`에는 `family_news_*` 파일이 없다.
- 패거리말 기록 저장과 접속하지 않은 사람에게 전달.

## 6. Open Questions

없다. 갈림길은 모두 §4에서 정했다.

## 7. Related Documents

- 원본: `legacy/muhan/src/command11.c:729-771`, `post.c:287-393`, `player.c:115-117·234-241`, `command12.c:337-428`, `command2.c:534-549`, `command6.c:278-291`, `misc.c:332-447`, `global.c:438-448`
- [`family-guild.md`](../../specs/family-guild.md) — 소속·거울·레인·와이어의 기준(PR #410에서 추가)
- [`follow-group.md`](../../specs/follow-group.md), [`marriage.md`](../../specs/marriage.md) — 그룹말·사랑말 선례
- [`mail.md`](../../specs/mail.md), [`bulletin-boards.md`](../../specs/bulletin-boards.md) — composer와 줄 규칙
- [`social-chat-ui.md`](../../specs/social-chat-ui.md), [`command-line-verbs.md`](../../specs/command-line-verbs.md), [`transport-protocol.md`](../../specs/transport-protocol.md), [`movement-rooms.md`](../../specs/movement-rooms.md)
