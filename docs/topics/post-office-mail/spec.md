# 우체국 우편 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #37 (partial)

> **Scope**: 에픽 #37 "E7: 소셜·채널"의 세 번째 토픽을 둘로 나눈 앞쪽(3a)이다. 우체국 방의 우편 — `편지보내기`·`편지받기`·`편지삭제`와 접속 때의 편지 알림 — 을 원본 판정 순서·문구대로 옮기되, 원본의 받는 사람 이름 파일 이어 쓰기를 편지 한 통 = 문서 하나(원자 삽입)로 바꾸고 우편함·편지 상한을 더한다. 여러 줄 본문은 입력란이 줄을 모으는 최소 입력(composer)으로 받고, 편집기 UI는 #62가 맡는다. composer와 저장소 주입 경로(`liveWorldWiring.ts` 묶음 패스스루)는 뒤 토픽 3b `room-bulletin-boards`가 재사용한다. 와이어를 바꾸므로 프로토콜 버전을 병합 직전 develop+1로 올린다(D11). 방 게시판은 3b로, 패거리 공지(`패거리공지`)는 토픽 4로, 사용자정보의 편지 줄·DM 메모장·DM 우편 열람은 범위 밖으로 옮긴다(§1.3, §5). command-aliases 병합 뒤 브랜치를 만든다(D12).

## 1. Overview

### 1.1 Background

**포트에는 우편이 없다.** 웹 클라이언트 동사 표(`packages/client/src/commandLine/oracleVerbTable.ts`)에 `편지보내기`·`편지삭제`·`편지받기`(:151-153)가 있으나 해석 핸들러 표(`commandLine/interpretCommandLine.ts:31-82`)에 항목이 없어 모두 passthrough(`debug:echo`)로 간다. 서버에는 우체국 방 플래그 상수도 없다(`world/roomFlags.ts:12` 주석에 RPOSTO 10만 언급).

**콘텐츠는 있다.** 기준 월드(`data/world/rooms.json`)의 우체국은 방 1040 "우체국" 하나다(플래그 10 RPOSTO·11 RNOKIL·17 RNOMAG).

**원본 데이터는 없다.** `legacy/muhan/post/`에는 `DM_pad`(72바이트)와 `README`만 있고 받는 사람 우편함 파일이 없다. 그래서 포트 변환기(`packages/port`)의 변환 대상이 아니며 새 컬렉션은 빈 상태로 시작한다.

**명령 테이블** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`)

| 명령 | 줄 | cmdno | 함수 |
|---|---|---|---|
| `편지보내기` | :324 | 53 | `postsend` (`post.c:28-71`) → 줄 편집 `postedit` (:82-123) |
| `편지삭제` | :325 | 55 | `postdelete` (`post.c:171-194`) |
| `편지받기` | :326 | 54 | `postread` (`post.c:131-163`) |
| `패거리공지` | :441 | 148 | `family_news` (`post.c:287-347`) — 토픽 4로 옮긴다(§1.1.3) |
| `사용자정보` | :364 | 80 | `pfinger` (`command11.c:394-467`) — 편지 줄 :457-466, 범위 밖(§5) |
| `*notepad`·`*메모` | :530-531 | 136 | `notepad` (`post.c:198-239`) — CARETAKER 이상, 범위 밖 |

게시판 명령(`써`·`글삭제`·`게시판`, `읽어`·`봐`의 게시판 분기)은 3b `room-bulletin-boards`가 다룬다.

입력 해석은 첫 토픽과 같다 — 줄 끝 단어가 동사(`str[0]`), 앞 단어가 인자(`str[1]…`), 숫자 조각은 직전 항목의 서수(`val`)다(`command1.c:505-580`). 우편 명령은 서수를 쓰지 않는다.

#### 1.1.1 오라클 판정 표 — 우편

**저장 형식** — 받는 사람마다 파일 하나 `POSTPATH/<이름>`(`mtype.h:47` `../post`). 편지는 같은 파일에 이어 쓴다. 상한(편지 수·파일 크기·줄 수)은 없다. 파일 경로에 플레이어 이름이 그대로 들어간다(에픽 전역 불변식 6의 대상).

| 함수 | 순서 | 줄 | 조건 | 결과 (문구는 앞뒤 `\n` 생략) |
|---|---|---|---|---|
| `postsend` | 1 | :39-42 | 방이 RPOSTO 아님 | "여기는 우체국이 아닙니다." |
| | 2 | :44-47 | 인자 없음 | "누구한테 편지를 보내시려구요?" |
| | 3 | :49-56 | 첫 글자 대문자화(`up`) 뒤 플레이어 파일 `player/<초성>/<이름>` 없음 | "그런 사용자는 없습니다." |
| | 4 | :60-69 | — | "편지 내용을 입력하십시요. 문장처음에 [.]을 치시면 편지쓰기를 종료합니다." + "각 행은 80자를 넘길 수 없습니다." + 프롬프트 "-: ", 줄 편집 모드(PREADI) |
| `postedit` | 1 | :91-95 | 줄 첫 글자가 `.` | "편지를 보냈습니다." (줄의 나머지는 버린다) |
| | 2 | :97-108 | 첫 내용 줄 | 파일 끝에 머리 `"\n---\n<보낸이> (<ctime>)님에게서의 편지:\n\n"`을 쓴다 |
| | 3 | :110-118 | 내용 줄 | 79바이트로 잘라 줄바꿈과 함께 **즉시** 파일에 덧붙이고 프롬프트 ": " |
| `postread` | 1 | :143-146 | 방이 RPOSTO 아님 | "이곳은 우체국이 아닙니다." (보내기 문구 "여기는"과 다르다) |
| | 2 | :151-154 | 우편함 파일 없음 | "받은 편지가 없습니다." |
| | 3 | :155-161 | — | 파일 전체를 쪽 단위로 출력(`view_file`). 지우지 않는다 |
| `postdelete` | 1 | :182-185 | 방이 RPOSTO 아님 | "이곳은 우체국이 아닙니다." |
| | 2 | :187-191 | — | 항상 "편지가 삭제되었습니다." 후 우편함 파일 삭제(없어도 같은 문구) |
| `init_ply` | — | `player.c:251-253` | 접속 때 우편함 파일이 있음 | "*** 우체국에 편지가 와있습니다." (공지·패거리 공지·`fal` 파일 출력 뒤) |

메모:
- 원문 프롬프트의 "종료합니다" 뒤 바이트는 `0xE4 0x2E`로, `0xE4`는 짝이 없는 EUC-KR 선행 바이트다(`post.c:60`). 원본 화면에는 깨진 글자 하나와 `.`이 나온다.
- 함수 주석(:77-80)이 스스로 적은 결함: 줄마다 즉시 쓰므로 두 사람이 같은 사람에게 동시에 쓰면 줄이 섞인다. 접속이 끊기면 쓴 데까지의 반쪽 편지가 남는다. 우편 쓰기에는 취소 수단이 없다(`.`만 있다).
- 내용 없이 `.`을 치면 아무것도 쓰지 않고 "편지를 보냈습니다."를 낸다(머리는 첫 내용 줄에서만 쓴다).
- 접속 중인 받는 사람에게 실시간 알림은 없다. 알림은 다음 접속의 `init_ply`뿐이고, 우편함이 비지 않은 동안 접속할 때마다 나온다.
- 자기 자신에게도 보낼 수 있다. 받는 사람 확인은 파일 존재만 본다(자살 신청 등 상태를 보지 않는다).

#### 1.1.2 포트 현황 (재사용 지점)

| 필요 | 포트 지점 | 메모 |
|---|---|---|
| 접속 훅 | `ws/worldNoticeWiring.ts` `withWorldNotices`가 `entry.place`를 감싼다(새 배치만, rebind 제외) | 같은 방식으로 편지 알림을 붙인다. `place`는 `session:entered` emit 전에 동기로 불리므로(`fsm/sessionFsm.ts:115-122`) 저장소 조회 뒤(비동기) 보내면 진입 뷰 뒤에 도착한다 |
| 저장소 주입 | 묶음 필드 패스스루 선례: `objectTemplates`(`liveWorldWiringBundle.ts:79` → `liveWorldWiring.ts:148,537` → `CommandDepsWiring`) | 은행은 별도 인자(`BankWiringInputs`)로 `plugin.ts`를 지난다(bank D13) — `plugin.ts`(748줄, 상한 750)를 늘리지 않으려면 묶음 패스스루를 쓴다. 3b가 같은 경로에 `boardStore?`를 더한다 |
| 리포지토리 | `repo/bankRepository.ts`(생성자 `Db`, `init()` 인덱스, 경계 스키마 검증), `repo/characterRepository.ts`(`{name:1}` unique) | 이름으로 캐릭터 찾기 메서드는 없다(`findById`·`findByAccount`만) |
| 원본 바이트 폭 | command-aliases Story 1의 `shared/src/naming/legacyByteWidth.ts`(`legacyByteWidth`·`truncateLegacyBytes`, ASCII 1·그 밖 2) | 병합 전이다(D12 의존) |
| 본문 금지 문자 | `shared/src/protocol/chatText.ts` `containsForbiddenChatChars` | 줄 단위 검증에 쓴다. `normalizeChatText`는 앞뒤 공백을 잘라 들여쓰기를 지우므로 쓰지 않는다. 클라이언트 줄 정리에는 앞뒤 공백을 보존하고 금지 문자만 지우는 새 헬퍼 `stripForbiddenChatChars`를 같은 파일에 둔다 |
| 입력란 제출 | `client/src/App.tsx:87-102` `submitCommandLine` | command-aliases Story 8이 `useCommandQueue`로 바꾼다. 줄 모으기 모드는 그 앞에 선다(D6) |
| 우체국 판별 | `world/roomFlags.ts` | `RPOSTO = 10` 상수를 더한다 |

#### 1.1.3 판정

| 항목 | 판정 | 근거 |
|---|---|---|
| 우편 3명령·편지 알림 | **이 토픽** | §1.1.1 |
| 줄 모으기 입력(composer) | **이 토픽**(우편 갈래, 3b가 게시판 갈래를 더할 수 있는 구조) | D6 |
| 파일 경로에 이름 넣기 제거 | **이 토픽**(우편 몫) | 전역 불변식 6. 저장은 MongoDB 문서이고 이름은 경로·명령 문자열에 닿지 않는다 |
| 방 게시판 목록·쓰기·읽기·글삭제·`봐` 분기, `system("mv -f …")` 제거 | **3b `room-bulletin-boards`** | 분할(§1.3) |
| 패거리 공지(`패거리공지`, 접속 때 패거리 공지 출력) | **토픽 4로 이관** | 패거리 번호(`daily[DL_EXPND].max`)·두목(PFMBOS, 에픽 Open Q 5) 판정이 필요하다. 첫 토픽 §1.3은 이 토픽에 두었으나 패거리 모델 없이 옮기면 권한을 만들어 내야 한다 |
| 사용자정보의 편지 줄 | **범위 밖** | `pfinger` 자체가 포트에 없다(`HANDLERS`에 없음). 이식할 때 우편 저장소의 "가장 최근 편지 시각" 조회를 쓴다(§5) |
| DM 메모장(`*메모`)·DM 우편 열람(`dm_view`, `dm4.c:495-534`) | **범위 밖** | DM·빌더 명령 트랙(A13) |

### 1.2 Purpose

우체국 방에서 편지를 주고받게 한다(접속하지 않은 사람에게도). 원본의 판정 순서·문구를 지키고, 파일 이어 쓰기가 만든 결함(동시 쓰기 섞임, 반쪽 편지, 이름이 든 파일 경로, 상한 없음)은 문서 단위 원자 삽입과 상한으로 없앤다. 뒤 토픽(3b)이 그대로 쓸 줄 모으기 입력과 저장소 주입 경로를 이 토픽이 처음 만든다.

### 1.3 분할 결과 (Mergeable Unit Check)

원 스펙(우편과 방 게시판, 목표 여덟)은 우편(3a)과 게시판(3b)이 각각 혼자 배포할 수 있어 분할 기준("3개 이상 독립 배포 목표")에 걸렸고, **두 토픽으로 나누기로 했다**(D1). 둘이 공유하는 것은 줄 모으기 입력·저장소 주입 경로·프로토콜 번호뿐이다.

| 순서 | 토픽 | 목표 | 의존 |
|---|---|---|---|
| 3a | `post-office-mail` (이 문서) | 우편 저장, 우편 명령, 편지 알림, 줄 모으기 입력(우편 갈래), 와이어·문서(우편 몫) | command-aliases 병합(D12) |
| 3b | `room-bulletin-boards` | 게시판 저장, 게시판 명령, `봐` 분기, 줄 모으기 게시판 갈래(제목·`!!` 취소), 와이어·문서(게시판 몫) | 3a 병합(composer 모듈·묶음 패스스루 seam 재사용) |

3a를 먼저 두는 이유: 저장 계층이 단순하고(받는 사람별 삽입·조회·일괄 삭제), 줄 모으기 입력과 저장소 주입 경로를 처음 만드는 쪽이 작아야 리뷰 비용이 낮다. 3b는 3a의 composer 모듈에 제목 단계와 취소 줄만 더한다.

| 기준 | 판정 |
|---|---|
| Independently deployable | 예 — 새 명령만 늘어난다. 게시판 동사는 passthrough 그대로 |
| Independently revertible | 예 — 새 컬렉션은 되돌린 빌드가 읽지 않는다(데이터는 남는다, §3.7). 단 3b 병합 뒤에는 composer·seam을 3b가 쓰므로 3a만 되돌릴 수 없다 |
| Independent of other PRs | **아니오** — command-aliases의 `legacyByteWidth.ts`와 `App.tsx` 명령 대기열 위에 선다(D12). 와이어 번호는 병합 직전 재번호(D11) |
| Coupling Rationale | 해당 없음 — 목표 다섯은 우편 한 흐름의 의존 사슬이다(composer 없이는 보내기가 동작하지 않고, 저장소 없이는 알림이 없다) |

## 2. Goals

1. **G1 우편 저장.** 새 컬렉션 `mails`에 편지 한 통을 문서 하나로 즉시 삽입한다(write-behind 아님). 받는 사람은 캐릭터 `_id`로 가리키며 접속하지 않은 사람에게도 쌓인다. 우편함 상한 `MAILBOX_MAX_LETTERS`(20통), 편지 상한 `MAIL_MAX_LINES`(40줄)·줄 79바이트를 강제한다(D2·D3).
2. **G2 우편 명령.** `mail:compose`(보내기 시작)·`mail:send`(보내기 확정)·`mail:read`·`mail:delete`가 §1.1.1의 판정 순서·문구로 답한다. 확정 명령은 시작 명령과 같은 게이트를 다시 탄다(D4).
3. **G3 편지 알림.** 새 배치(rebind 제외)에서 우편함이 비어 있지 않으면 입장자 본인에게 `mail:waiting`을 진입 뷰 뒤에 보낸다(D5).
4. **G4 줄 모으기 입력(우편 갈래).** 서버가 쓰기 시작을 허락하면(`mail:composing`) 입력란이 다음 줄들을 명령으로 해석하지 않고 모은다. `.`로 시작하는 줄이 끝이다. 모은 줄은 확정 명령 하나로 보낸다. 상태기계는 3b가 갈래(제목 단계·취소 줄)를 더할 수 있게 갈래별 상태로 둔다. 편집기 UI는 #62다(D6).
5. **G5 와이어·문서.** 우편 명령·이벤트를 판별 union에 등록하고 `PROTOCOL_VERSION`을 병합 직전 develop+1로 올린다. 상세는 새 `docs/specs/mail.md`에 두고 `transport-protocol.md`에는 버전·이력·링크만 더한다(D11·D13).

## 3. Architecture

### 3.1 구성 요소

| 계층 | 파일 (새 = 새 파일) | 역할 |
|---|---|---|
| shared | 새 `protocol/mailCommands.ts`·`protocol/mailEvents.ts` | 상한 상수·원문 문구 표(`MAIL_TEXT`, 각 항목 위 `// post.c:<줄>`)·줄 스키마·명령 4종·이벤트 5종 |
| shared | `protocol/commands.ts`·`events.ts`·`index.ts`·`version.ts`·`chatText.ts` | union 등록·배럴·버전, 앞뒤 공백을 보존하고 금지 문자만 지우는 `stripForbiddenChatChars` 추가 |
| server repo | 새 `repo/mailRepository.ts` | `init()`(인덱스), `insertLetter`, `listForRecipient`(보낸 시각 오름차순, 최대 `MAILBOX_READ_LIMIT` 40통), `hasLetters`, `countForRecipient`, `deleteAllForRecipient` |
| server repo | `repo/characterRepository.ts` | `findActiveByName(name)` 추가(`{_id, name}` 투영, `status: { $ne: 'deleted' }` — `findByAccount`와 같이 `status` 없는 구버전 문서 포함) |
| server domain | 새 `mail/mailGates.ts`·`mail/mailService.ts` | 우체국·받는 사람·상한 게이트(순수 판정 + 저장소 호출) |
| server ws | 새 `ws/handlers/mail.ts`, 새 `ws/mailDeps.ts` | 핸들러·deps 조립 |
| server ws | 새 `ws/mailNoticeWiring.ts` | `withMailNotice(wiring)` — `entry.place` 감싸기(G3) |
| server ws | `ws/worldNoticeWiring.ts` | `withWorldNotices`의 반환을 `withMailNotice`로 한 번 감싼다(1~2줄, `plugin.ts` 무변경 — D8) |
| server ws | `ws/liveWorldWiringBundle.ts`·`ws/liveWorldWiring.ts` | 선택 필드 `mailStore?`를 묶음에서 `LiveWorldWiring`으로 그대로 넘긴다(`objectTemplates` 선례, D8). 3b가 같은 자리에 `boardStore?`를 더한다 |
| server ws | `ws/commandRegistryDeps.ts`·`ws/router.ts` | `CommandDepsWiring` Pick에 `mailStore`, `GameCommandDeps.mail?`, 저장소가 있을 때만 명령 등록(없으면 `unknown_type`, 은행 선례) |
| server world | `world/roomFlags.ts` | `RPOSTO = 10` 상수 |
| server boot | `index.ts` | `MailRepository` 생성·`init()`·묶음 필드 |
| client | 새 `commandLine/interpretMailCommand.ts`, `interpretCommandLine.ts`(HANDLERS 3행) | SOV 해석 |
| client | 새 `commandLine/composer.ts`(순수 상태기계)·`useComposer`, `App.tsx`·`CommandInput.tsx`·`transport/wsClient.ts` | 줄 모으기 모드(G4) |
| client | 새 `components/describeMailEvent.ts`, `describeEvent.ts`·`errorLifetime.ts`·`combatLogFilter.ts` | 문구·분류표 |

### 3.2 와이어 계약 (프로토콜 develop+1 예정)

명령(모두 `id?` 선택, 거부는 `error{rule_rejected, message: 원문}`이 `id`를 반향):

| 명령 | 필드 | 원본 |
|---|---|---|
| `mail:compose` | `recipient?: string`(1~64자, 이름 금지 문자 거부) | `postsend` 1~4 |
| `mail:send` | `recipient: string`, `lines: string[]`(0~40개, 줄마다 0~79바이트·본문 금지 문자 거부) | `postedit` 확정 |
| `mail:read` | — | `postread` |
| `mail:delete` | — | `postdelete` |

이벤트(상태 통지, correlationId 없음):

| 이벤트 | 필드 | 클라이언트 문구 |
|---|---|---|
| `mail:composing` | `recipient`(서버가 찾은 저장 이름) | 쓰기 안내 두 줄, composer 시작 |
| `mail:sent` | — | "편지를 보냈습니다." |
| `mail:letters` | `letters: {sender, sentAt(epoch ms), lines}[]`(1~40통 — 읽기 한도 `MAILBOX_READ_LIMIT`) | 통마다 `---` / "<보낸이> (<ctime>)님에게서의 편지:" / 빈 줄 / 본문 |
| `mail:deleted` | — | "편지가 삭제되었습니다." |
| `mail:waiting` | — | "*** 우체국에 편지가 와있습니다." |

게시판 명령·이벤트(`board:*`)는 3b가 자기 버전 올림과 함께 더한다.

### 3.3 우편 흐름 (`ws/handlers/mail.ts`)

1. **게이트 함수 하나** `checkMailSend(actor, recipient?)`: ① 행위자 방 RPOSTO 아님 → "여기는 우체국이 아닙니다." ② `recipient` 없음 → "누구한테 편지를 보내시려구요?" ③ `findActiveByName`(첫 ASCII 글자 대문자화를 함수 안에서 한다) 실패 → "그런 사용자는 없습니다." `mail:compose`는 ①~③만 타고 `mail:composing{recipient: 저장 이름}`으로 답한다.
2. **확정** `mail:send`: 같은 ①~③을 다시 탄다(원시 클라이언트가 시작을 건너뛰어도 게이트가 선다). `lines`가 비면 저장하지 않고 `mail:sent`(원본 "내용 없이 `.`"). 아니면 ④ 받는 사람 우편함이 20통이면 포트 전용 문구 "그 사람의 우편함이 가득 찼습니다." ⑤ `insertLetter({recipientId, senderId, senderName, sentAt, lines})` 성공 뒤 `mail:sent`. ④·⑤ 사이의 경쟁으로 21통이 될 수 있다 — 상한은 보내기 판정의 근사치로 둔다(OQ2). 넘친 편지도 읽을 수 있도록 읽기 한도는 보내기 상한의 두 배인 `MAILBOX_READ_LIMIT`(40통)이고, `listForRecipient`는 보낸 시각 오름차순으로 그만큼 돌려준다(D3).
3. **읽기** `mail:read`: "이곳은 우체국이 아닙니다." → 0통이면 "받은 편지가 없습니다." → `mail:letters`(보낸 시각·`_id` 오름차순). 읽어도 지우지 않는다.
4. **지우기** `mail:delete`: "이곳은 우체국이 아닙니다." → `deleteAllForRecipient` 뒤 항상 `mail:deleted`.
5. **저장소 오류**는 `error{internal}`로 답하고 행위자 id와 함께 로그를 남긴다(편지 본문은 로그에 넣지 않는다).

### 3.4 편지 알림 (`ws/mailNoticeWiring.ts`)

`withMailNotice(wiring)`이 `entry.place`를 감싼다. 원래 `place`를 먼저 부르고, 그 호출 전 레지스트리에 없던 세션(새 배치)이면 `hasLetters(characterId)`를 비동기로 조회해 참일 때 본인에게 `mail:waiting`을 한 번 보낸다. rebind는 알리지 않는다. 조회 실패는 로그만 남기고, 조회 중 연결이 닫혔으면 보내지 않는다. `withWorldNotices`가 반환 직전에 이 감싸기를 적용하므로 `plugin.ts`·`sessionFsm.ts`는 바뀌지 않는다(D8).

### 3.5 저장 모델

| 컬렉션 | 문서 | 인덱스 | 쓰기 |
|---|---|---|---|
| `mails` | `{_id: string, schemaVersion: 1, recipientId, senderId, senderName, sentAt: Date, lines: string[]}` | `{recipientId:1, sentAt:1, _id:1}` | `insertOne`·`deleteMany({recipientId})`, 즉시 await |

- 모든 쓰기는 경계 Zod 스키마로 검증한 뒤 한다(`bankRepository` 관례). 필터 인자 `recipientId`는 서버가 만든 값만 넘긴다(사용자 문자열이 필터로 가지 않는다 — `persistence.md` §제약사항의 operator 주입 경로 없음). 받는 사람 이름은 `findActiveByName`의 정확 일치 값으로만 쓰인다.
- `SaveEngine`·`DirtyTracker`·`markCharacterDirty`를 거치지 않는다. Character 문서는 바뀌지 않는다.

### 3.6 클라이언트 입력과 문구

**해석** (SOV, 동사는 마지막 단어):

| 입력 | 결과 |
|---|---|
| `철수 편지보내기` | `mail:compose{recipient: '철수'}` (64자 초과 이름은 64자로 잘라 보낸다 — 어떤 이름과도 맞지 않아 결과가 같다) |
| `편지보내기` | `mail:compose{}` (서버가 우체국 → 인자 순서로 거부) |
| `편지받기` / `편지삭제` | `mail:read` / `mail:delete` (인자 무시) |

**줄 모으기 (composer)** — 순수 상태기계 `composer.ts`. 상태는 `idle`과 갈래별 상태(이 토픽은 `mail` 하나)로 두고, 시작 이벤트 → 갈래 상태 대응을 표로 둔다. 3b가 `board:composing` → `boardTitle`·`boardBody` 갈래를 같은 표에 더한다.

| 상태 | 들어온 줄 | 동작 |
|---|---|---|
| idle | `mail:composing` 수신 | `mail{recipient, lines: []}`, 입력란 자리표시 "-: " 뒤 ": " |
| `mail` | `.`로 시작 | `mail:send{recipient, lines}` 송신, idle |
| `mail` | 그 밖 | 본문 금지 문자 제거, 79바이트로 잘라 추가(`truncateLegacyBytes`). 40줄이면 더 받지 않고 로컬 안내 "편지가 너무 깁니다. 줄 처음에 [.]을 치면 보냅니다."(포트 전용) |
| 어느 상태든 | 연결 끊김·세션 단계 변경 | idle(모은 줄 버림) |

composer가 활성인 동안 입력란 줄은 별칭 확장·명령 대기열·`interpretCommandLine`을 거치지 않는다(원본 줄 편집 모드는 `command()`를 타지 않는다). 모은 줄은 로그에 그대로 보이지 않고 자리표시와 줄 수만 보인다 — 쓴 내용의 미리보기·수정은 #62다.

**문구** — 원문 그대로, 앞뒤 줄바꿈만 버린다. 쓰기 안내의 깨진 바이트는 버리고 "종료합니다."로 둔다(D10). 편지 머리 날짜는 `ctime` 형식(`Www Mmm dd hh:mm:ss yyyy`)을 `Asia/Seoul` 시간대로 그린다(D9).

### 3.7 저장 영향과 되돌림

- 새 컬렉션 하나(`mails`), 새 인덱스 하나. Character·objects·roomStates·bankAccounts 스키마는 바뀌지 않는다.
- 되돌린 빌드는 새 컬렉션을 읽지 않는다. 데이터는 남으며 다시 배포하면 이어진다. 정리가 필요하면 `db.mails.drop()`.
- 캐릭터 soft-delete 뒤에도 그 캐릭터 앞 편지는 남는다(아무도 읽지 못함). 정리는 범위 밖이다(§5).

### 3.8 바꾸지 않는 것

`plugin.ts`(748줄)·`sessionFsm.ts`·`assembleDeathSeams.ts`·`save/`·`world/markCharacterDirty.ts`·`shared/src/schema/character.ts`·`oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`legacy/muhan`·`data/world`·`packages/port`. 동사는 이미 표에 있어 토크나이저·동사 표를 바꿀 필요가 없다. 게시판 경로(`interpretItemUseCommand.ts`·`infoLook.ts`·`infoDeps.ts`, 서버 `item:read`)는 3b 몫이라 건드리지 않는다.

### 3.9 파일 상한·병행 토픽

**줄 수 기준** (develop `725bb2c8`, `wc -l`, 이 토픽이 건드리는 파일): `plugin.ts` 748(무변경), `liveWorldWiring.ts` 566, `liveWorldWiringBundle.ts` 161, `worldNoticeWiring.ts` 90, `commandRegistryDeps.ts` 113, `router.ts` 439, `characterRepository.ts` 150, `index.ts` 296, `roomFlags.ts` 81, `commands.ts` 675, `events.ts` 699, `protocol/index.ts` 190, `version.ts` 22, `interpretCommandLine.ts` 109, `App.tsx` 244, `wsClient.ts` 608, `describeEvent.ts` 692, `errorLifetime.ts` 221, `combatLogFilter.ts` 142, `CommandInput.tsx` 30, `transport-protocol.md` 892(초과), `social-chat.md` 189, `persistence.md` 210, `save-policy.md` 319, `glossary.md` 164. 브랜치는 command-aliases 병합 뒤 develop에서 만들므로(D12) 계획 단계에서 그 시점 값으로 다시 잰다.

- 증분 상한(계획이 확정): `commands.ts` +6 이하(명령 4종 union 행 + 가져오기), `events.ts` +7 이하(이벤트 5종 union 행 + 가져오기), `describeEvent.ts` +3 이하, `liveWorldWiring.ts` +3 이하(`mailStore` 패스스루), `worldNoticeWiring.ts` +2 이하, `interpretCommandLine.ts` +3(HANDLERS 3행), `transport-protocol.md` +3 이하(버전·이력·링크만). 원 스펙의 합산 상한(`commands.ts`·`events.ts` 각 +12, `describeEvent.ts` +6, `liveWorldWiring.ts` +6)을 3a·3b가 나눠 쓴다. 병행 두 토픽의 증분(`events.ts` +3·+6, `describeEvent.ts` +3·+5)을 더해도 모두 800 미만이다.
- 새 로직은 새 파일에 두고 새 파일은 각각 400줄 미만이다. `composer.ts`는 3b가 게시판 갈래를 더해도 400줄 미만이 되게 갈래 표 구조로 둔다. `transport-protocol.md`에는 상세를 넣지 않는다.

**병행 토픽 겹침** (hub `docs/topics/*/implementation-plan.md` 기준, 둘 다 PROTOCOL 50 예정). command-aliases는 이 토픽의 선행 의존이라 브랜치 시점에 이미 develop에 있다(D12) — 아래 command-aliases 열은 그 변경 위에 서는 자리를 뜻한다.

| 파일 | command-aliases | melee-attack-skills | 이 토픽 | 처리 |
|---|---|---|---|---|
| `protocol/commands.ts`·`events.ts`·`index.ts`·`version.ts`(+테스트) | 변경 | 변경 | 변경 | union 끝 행 추가 충돌은 기계적 해소. 버전은 D11 재번호 |
| `ws/router.ts` | 변경 | 변경 | 변경(`mail` 블록) | 블록 단위 추가, 충돌 시 나열 병합 |
| `ws/commandRegistryDeps.ts` | 동결 | 변경(+2) | 변경(+2) | melee와 같은 객체 리터럴 — 인접 행 충돌 가능, 기계적 해소 |
| `ws/liveWorldWiring.ts` | 동결 | 동결 | 변경(패스스루) | 두 토픽 모두 손대지 않으므로 텍스트 충돌 없음. "무변경 기본"의 예외 근거는 D8 |
| `ws/worldNoticeWiring.ts` | — | — | 변경(1~2줄) | 겹침 없음 |
| `ws/plugin.ts`·`fsm/sessionFsm.ts` | 동결 | 동결 | 무변경 | — |
| `ws/assembleDeathSeams.ts` | — | 동결 | 무변경 | — |
| `repo/` | 동결 | — | 변경(`characterRepository.ts` 메서드 추가, 새 `mailRepository.ts`) | command-aliases가 손대지 않으므로 충돌 없음 |
| `save/`·`world/markCharacterDirty.ts`·`schema/character.ts` | `aliases` 필드 추가(`markCharacterDirty` 스냅샷 복사) | — | 무변경 | **Character 문서를 건드리지 않는다** — 우편은 별도 컬렉션, 받는 사람은 `_id` 참조 |
| `commandLine/interpretCommandLine.ts` | 변경(+3) | 변경(+6) | 변경(HANDLERS +3) | 표 행 추가 충돌, 기계적 해소 |
| `commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts` | 동결 | 동결 | 무변경 | — |
| `App.tsx`·`transport/wsClient.ts` | 변경(명령 대기열·`aliases` 스냅샷) | — | 변경(composer) | **의존** — command-aliases 병합 뒤 그 대기열 앞에 composer를 둔다(D6·D12) |
| `components/describeEvent.ts`·`transport/errorLifetime.ts`·`components/combatLogFilter.ts` | 변경 | 변경 | 변경 | 망라 표 행 추가 |
| `shared/src/naming/legacyByteWidth.ts` | 새 파일 | — | 사용 | **의존**(D12) |
| `docs/specs/transport-protocol.md` | +12 이하 | +8 이하 | +3 이하 | 버전 줄은 재번호 때 함께 고친다 |
| `docs/glossary.md` | — | +8 이하 | +2 이하(우체국·편지) | 행 추가 |
| `docs/specs/persistence.md`·`save-policy.md` | 변경(`aliases`) | — | 변경(새 리포지토리·즉시 쓰기 경로) | 다른 절 |

3b는 이 토픽 병합 뒤 시작하므로 3a와 3b 사이에는 병행 겹침이 없다.

### 3.10 테스트 전략

- **shared 스키마**: 상한 경계(편지 40/41줄, 줄 79/80바이트 — 한글 39자/40자, `recipient` 64/65자), 금지 문자 거부, 모르는 키 거부. 원문 문구 표(`MAIL_TEXT`)는 `// post.c:<줄>` 행마다 리터럴 기대값으로 대조한다.
- **리포지토리**(`mongodb-memory-server`): 인덱스 멱등, 받는 사람별 정렬 조회, `hasLetters`·`countForRecipient`, 일괄 삭제(없어도 성공), 스키마 위반 삽입 거부. `findActiveByName`: 정확 일치, 첫 ASCII 글자 대문자화, `status: 'deleted'`면 없음, `status` 필드가 없는 구버전 문서는 찾음.
- **게이트 순서**(다층 guard 원칙): 각 거부는 앞 게이트를 모두 통과하는 입력으로 만든다 — 예: "그런 사용자는 없습니다."는 우체국 방·인자 있음 상태에서, 우편함 가득 참은 우체국 방·존재하는 받는 사람·내용 있는 편지에서.
- **핸들러**: 확정 명령이 시작 없이 와도 게이트가 선다, 내용 없는 `mail:send`는 저장하지 않는다, 우편함 20통 거부, 읽기는 지우지 않는다, 지우기는 0통에서도 같은 응답, 저장소 오류 → `internal`·본문 없는 로그.
- **편지 알림**: 새 배치 + 편지 있음 → 진입 뷰 뒤 `mail:waiting` 1회, 편지 없음 → 없음, rebind → 없음, 조회 실패 → 로그만, 조회 중 연결 종료 → 송신 없음.
- **통합**(live world): 접속하지 않은 캐릭터에게 보내고 그 캐릭터가 접속해 알림 → 읽기 → 지우기. 저장소 미주입 조립에서 `mail:*`가 `unknown_type`.
- **클라이언트**: 해석 표(§3.6) 전 행, composer 상태 전이 표 전 행, 끊김 시 초기화, composer 활성 중 별칭·대기열 우회, 문구 렌더(날짜는 고정 시각·`Asia/Seoul`로 결정적), 망라 표 컴파일.

### 3.11 문서

- 새 `docs/specs/mail.md`: 판정 표·저장 모델·와이어·composer 계약(3b가 갈래를 더하는 자리)·결정·원본과의 알려진 차이.
- `transport-protocol.md`: 버전 줄·이력 한 문단·링크(+3 이하).
- `persistence.md`: 리포지토리 목록에 `MailRepository`와 `findActiveByName`. `save-policy.md`: 저장 경로 표에 "우편 — 즉시 단일 문서 쓰기(SaveEngine 밖)" 한 행(3b가 게시판을 같은 행에 더한다).
- `social-chat.md` 관련 문서에 링크 한 줄. `glossary.md`에 우체국·편지.

## 4. Decisions

| Item | Decision | Rationale |
|---|---|---|
| D1 범위와 분할 | 우편 3명령·편지 알림·줄 모으기 입력(우편 갈래). 원 스펙을 3a(우편)·3b(게시판)로 나누고 3a를 먼저 한다. 게시판은 3b, 패거리 공지는 토픽 4, 사용자정보 편지 줄·DM 메모장·DM 우편 열람은 범위 밖 | 목표 여덟 중 우편·게시판이 각각 혼자 배포된다(분할 기준). 3a가 저장 계층이 단순해 composer·주입 경로를 처음 만들기에 리뷰 비용이 낮다. 패거리 공지는 패거리 번호·두목 판정(에픽 Open Q 5) 없이는 권한을 지어내야 한다. `pfinger`는 포트에 없어 편지 줄만 넣을 자리가 없다 |
| D2 우편 저장 단위 | 편지 한 통 = `mails` 문서 하나, 받는 사람 캐릭터 `_id` 참조, `insertOne` 즉시 await | 원본 파일 이어 쓰기의 동시 쓰기 섞임·반쪽 편지(post.c:77-80)를 원자 삽입으로 없앤다. 받는 사람이 접속하지 않아도 라이브 그래프와 무관하게 쌓여야 하므로 write-behind(캐릭터 문서 dirty)로 둘 수 없다. 에픽 스코프 "우편·게시판 메시지 단위 문서(원자성)"와 같다. 이름이 파일 경로에 닿지 않아 전역 불변식 6을 지킨다 |
| D3 우편 상한 | 우편함 20통(보내기 판정), 읽기 한도 40통, 편지 40줄, 줄 79바이트(원본 바이트 폭). 초과 시 보내기는 포트 전용 문구로 거부, 줄은 클라이언트가 자르고 서버는 스키마로 거부 | 원본에는 상한이 없어 디스크를 무한히 채울 수 있었다. 읽기 이벤트 최대치(읽기 한도 40통 × 40줄 × 79바이트 ≈ 한글 기준 240KB)가 아웃바운드 상한 `WS_MAX_BUFFERED_BYTES`(1MB) 안에 넉넉히 든다. 79바이트는 원본 `strncpy(outstr, str, 79)`(:110) 그대로다. 숫자는 OQ2에서 조정할 수 있다 |
| D4 시작·확정 두 단계 | `mail:compose`가 게이트를 먼저 보고, 확정 명령 `mail:send`가 같은 게이트를 다시 탄다 | 원본은 본문을 쓰기 전에 우체국·받는 사람을 판정한다 — 다 쓴 뒤 "그런 사용자는 없습니다."를 받으면 안 된다. 서버는 줄 편집 상태를 갖지 않고(무상태 핸들러), 원시 클라이언트가 시작을 건너뛰어도 확정 게이트가 권한을 지킨다. 3b의 `board:compose`·`board:post`가 같은 형태를 따른다 |
| D5 편지 알림 | 새 배치(`place` 전 레지스트리에 없음)에서 `hasLetters`가 참이면 본인에게 `mail:waiting`. rebind는 알리지 않는다. 접속 중 실시간 알림은 없다 | 원본 `init_ply`(player.c:251-253) 그대로이고, 새 배치 판정은 입장 공지 D12(social-actions-and-world-notices)와 같은 기준이다. 저장소 조회가 비동기라 `sessionFsm`의 동기 진입 뷰 뒤에 도착한다. 실시간 알림은 원본에 없다(§5, OQ3) |
| D6 여러 줄 입력 | 클라이언트 composer가 서버 허락 이벤트 뒤의 줄을 모아 확정 명령 하나로 보낸다. 활성 중 줄은 별칭·명령 대기열·해석을 거치지 않는다. 상태기계는 시작 이벤트 → 갈래 상태 표로 두어 3b가 게시판 갈래를 더한다. 편집기·미리보기는 #62 | 원본 줄 편집 모드(PREADI)는 `command()`를 타지 않는다. 줄마다 서버 왕복을 두면 서버가 편집 상태를 가져야 하고 끊김 때 반쪽 글이 생긴다(원본 결함). 입력란 자리표시만 바꾸는 최소 UI로 #62와 경계를 긋는다. 갈래 표 구조는 3b가 이 모듈을 고쳐 쓰지 않고 행만 더하게 한다 |
| D7 모은 줄 정규화 | 줄마다 본문 금지 문자를 제거하고(앞뒤 공백 보존) 원본 바이트 폭(79바이트)으로 자른다. 빈 줄 허용. 서버는 같은 규칙을 스키마로 검증만 한다 | `normalizeChatText`는 들여쓰기를 지운다. 화자 위조 방지 금지 집합(chatText.ts)은 그대로 적용해야 한다 |
| D8 저장소 주입 | `LiveWorldWiringBundle`에 선택 필드 `mailStore?`를 두고 `liveWorldWiring.ts`가 `LiveWorldWiring`으로 그대로 넘긴다. 편지 알림은 `withWorldNotices`가 반환 전에 `withMailNotice`로 감싼다. `plugin.ts`·`sessionFsm.ts`는 바꾸지 않는다. 3b는 같은 seam에 `boardStore?`를 더한다 | `objectTemplates` 패스스루 선례(#277 P3)와 같다. 은행처럼 `registerWebsocket` 인자를 늘리면 `plugin.ts`가 750줄 상한을 넘는다. `liveWorldWiring.ts`는 병행 두 토픽의 동결 목록이라 텍스트 충돌이 없다. 필드가 없으면 명령이 등록되지 않아(`unknown_type`) 테스트 조립과 되돌림이 단순하다 |
| D9 시각 | 저장은 UTC `Date`, 편지 머리의 `ctime` 형식은 클라이언트가 `Asia/Seoul`로 그린다 | 원본은 서버 현지 시각(한국)이다. 고정 시간대는 테스트를 결정적으로 만든다 |
| D10 원본 값 결함 | 쓰기 안내의 깨진 바이트(`0xE4`)는 옮기지 않고 "종료합니다."로 둔다. 동시 쓰기 섞임·반쪽 편지는 D2로 없앤다. 문구는 원문 그대로다 | 문구는 콘텐츠지만 깨진 바이트와 파일 이어 쓰기 결함은 화면 값·데이터를 망가뜨린다 |
| D11 프로토콜 번호 | 브랜치 merge-base develop 값 + 1. 병합 직전 develop이 앞서 있으면(command-aliases·melee-attack-skills가 50을 가져가면) develop을 병합한 뒤 develop+1로 다시 매긴다(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·새 문서·스키마 테스트 단언). 3b는 자기 병합 직전에 따로 한 번 올린다 | 새 명령·이벤트는 하위 호환이지만 클라이언트·서버가 같은 union을 가져야 한다. 병행 두 토픽의 D5·D15와 같은 재번호 규칙이다 |
| D12 선행 의존 | command-aliases 병합 뒤 develop에서 토픽 브랜치를 만든다. `legacyByteWidth.ts`와 `App.tsx` 명령 대기열 위에 선다 | 같은 바이트 폭 함수를 따로 만들면 병합 때 같은 경로 파일 충돌이 난다. composer는 대기열 **앞**에 서야 하므로 대기열 구조가 확정된 뒤에 붙이는 편이 재작업이 없다 |
| D13 문서 배치 | 상세는 새 `docs/specs/mail.md`, `transport-protocol.md`에는 버전·이력·링크만 | `transport-protocol.md`(892)는 이미 상한을 넘었다(social-chat D18 선례). 3b는 `bulletin-boards.md`를 따로 둔다 |
| D14 이름 조회 | 받는 사람은 `CharacterRepository.findActiveByName`으로 찾는다 — 첫 글자가 ASCII 소문자면 대문자로 올린 뒤 저장 이름과 정확히 일치, `status: { $ne: 'deleted' }`(`findByAccount`와 같이 `status` 없는 구버전 문서 포함) | 원본 `up(str[1][0])` + 파일 존재(:49-56)다. 접속 여부와 무관해야 하므로 라이브 레지스트리가 아니라 저장소를 본다. 이야기의 접두 일치 규칙(tellTarget)은 오프라인 대상을 열거할 수 없어 쓰지 않는다 |

## 5. Non-goals

- 방 게시판(목록·쓰기·읽기·글삭제·`봐` 분기)과 `system("mv -f …")` 제거 — 3b `room-bulletin-boards`.
- 패거리 공지(`패거리공지`, 접속 때 패거리 공지 출력 `player.c:234-241`) — 토픽 4 `family-marriage-follow`.
- 사용자정보(`pfinger`)와 그 편지 줄(`command11.c:457-466`) — `pfinger` 이식 때(#206) `mailStore`에 "가장 최근 편지 시각" 조회를 더한다.
- DM 메모장(`*notepad`·`*메모`), DM 우편 열람(`dm_view`) — DM·빌더 명령 트랙(A13).
- 접속 중인 받는 사람에게 실시간 편지 알림 — 원본에 없다. 필요하면 후속 이슈(OQ3).
- 편지 개별 삭제·읽음 표시·답장 — 원본에 없다.
- 우편 쓰기 취소 — 원본에 없다(OQ5).
- 캐릭터 삭제 때 우편함 정리.
- 편집기 UI(여러 줄 텍스트 영역, 미리보기, 초안 보존) — #62.
- 원본 우편 데이터 변환 — 저장소에 데이터가 없다(§1.1).

## 6. Open Questions

1. **영문 이름 대소문자.** 포트의 캐릭터 생성이 영문 이름 첫 글자를 대문자로 저장하는지 확인하지 않았다. 저장 규칙이 다르면 D14의 "첫 글자 대문자화 뒤 정확 일치"가 영문 받는 사람을 못 찾을 수 있다 — 계획 단계에서 `sessionFsm` 생성 경로를 확인하고, 필요하면 대소문자 무시 콜레이션 인덱스를 검토한다.
2. **상한 숫자.** 우편함 20통·편지 40줄은 포트가 정한 값이다. 우편함 상한을 경쟁 없이 정확히 지킬지(현재는 근사, §3.3) 운영 판단이 필요하다.
3. **실시간 알림.** 원본은 접속 때만 알린다. 접속 중 받는 사람에게도 `mail:waiting`을 보낼지 — 원본 밖 기능이라 이 스펙은 보내지 않는다.
4. **확정 실패 때 초안.** 쓰는 동안 우편함 가득 참·우체국 밖 이동으로 확정이 거부되면 모은 줄을 버린다. composer가 초안을 남겨 다시 보내게 할지(#62와 함께) 정한다. 3b의 게시판 확정 실패도 같은 답을 따른다.
5. **우편 쓰기 취소.** 원본에는 `.`(보내기)만 있다. 3b의 게시판처럼 `!!` 취소를 우편에도 줄지.
6. **줄 모으기와 대기열 경쟁.** 서버 허락 이벤트가 오기 전에 입력한 줄(먼저 친 본문)과 대기 중인 별칭 조각을 어떻게 다룰지 — 기본안은 허락 이벤트 도착 순간부터 모으고, 그 전 줄은 명령으로 해석하며, 대기 중인 별칭 조각은 composer 시작 때 버린다. command-aliases 병합 뒤 대기열 API를 보고 확정한다. 3b는 여기서 정한 규칙을 그대로 쓴다.
7. **이름 조회 주입 경로.** `LiveWorldWiring`은 `characterRepo`를 노출하지 않는다. `ws/mailDeps.ts`가 쓸 `findActiveByName`을 `mailStore` 묶음에 이름 조회 함수로 함께 넣을지(기본안), `LiveWorldWiring` 필드로 둘지 계획 단계에서 확정한다.

## 7. Related Documents

- 원 스펙 초안(분할 전): 우편과 방 게시판 Spec (§1.3 분할안)
- 뒤 토픽: `room-bulletin-boards` 스펙 (3b)
- 첫 토픽 스펙: `git show 1275d318:docs/topics/chat-channels-and-tell/spec.md` (§1.3 E7 분할안)
- 두 번째 토픽 스펙: `git show 6b8d8ec0:docs/topics/social-actions-and-world-notices/spec.md`
- `docs/specs/social-chat.md`, `docs/specs/freechat-permission-seam.md`
- `docs/specs/persistence.md`, `docs/specs/save-policy.md`, `docs/specs/bank-items.md`(별도 컬렉션·리포지토리 선례)
- `docs/specs/name-matching.md`
- `docs/specs/transport-protocol.md`, `docs/specs/ws-resource-guard.md`, `docs/specs/ws-rate-limit.md`
- 병행 토픽 계획: `docs/topics/command-aliases/implementation-plan.md`, `docs/topics/melee-attack-skills/implementation-plan.md`
- 원본: `legacy/muhan/src/post.c`, `player.c:225-253`, `command11.c:394-467`, `global.c:324-326,364,441,530-531`, `mtype.h:47`
- 이슈: #37, #62, #206, #332, #336
