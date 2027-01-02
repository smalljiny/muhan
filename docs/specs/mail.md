# 우체국 우편

> 우체국 방(RPOSTO)의 명령 세 개 — `편지보내기`·`편지받기`·`편지삭제` — 와 접속 때의 편지 알림, 글쓰기와 대화를 서버 이벤트로 여는 클라이언트 상태기계(composer). 에픽 #37 "E7: 소셜·채널"의 세 번째 토픽을 둘로 나눈 앞쪽(3a)이다. 오라클 `post.c`(`postsend`·`postedit`·`postread`·`postdelete`)와 `player.c:251-253`(`init_ply` 편지 알림) 이식. 와이어(`mail:*`)는 아래 [§와이어](#와이어)다.

## 개요

원본은 받는 사람 이름 파일(`POSTPATH/<이름>`)에 편지를 이어 썼다. 포트는 편지 한 통을 `mails` 컬렉션의 문서 하나로 즉시 삽입한다. 받는 사람은 캐릭터 `_id`로 가리키므로 접속하지 않은 사람에게도 쌓이고, 이름이 파일 경로에 닿지 않는다. 판정 순서와 문구는 원본 그대로이고, 원본에 없던 상한(우편함·보낸이별·줄 수)과 직렬 레인을 더했다.

**범위 밖**(다른 토픽·후속):

- 방 게시판(`써`·`글삭제`·`게시판`, `읽어`·`봐`의 게시판 분기) — 3b, [`bulletin-boards.md`](bulletin-boards.md). composer 갈래와 저장소 주입 seam을 이 문서의 계약대로 재사용한다.
- 패거리 공지(`패거리공지`, 접속 때 패거리 공지) — [`family-guild.md`](family-guild.md)가 맡는다.
- 사용자정보(`pfinger`)의 편지 줄 — `MailStore`가 아니라 `FingerStore`가 `MailRepository.latestSentAt`을 쓴다([`user-finger.md`](user-finger.md)).
- DM 메모장(`*메모`)·DM 우편 열람(`dm_view`) — DM·빌더 명령 트랙.
- 접속 중인 받는 사람에게 실시간 알림, 편지를 골라 지우는 글 명령과 편지마다의 지우기 버튼, 읽음 표시, 캐릭터 삭제 때 우편함 정리, 보내지 못한 초안의 보존(#62).
- 원본 우편 데이터 변환 — 저장소에 데이터가 없다(`legacy/muhan/post/`에는 `DM_pad`와 `README`뿐). 새 컬렉션은 빈 상태로 시작한다.

## 구조

| 계층 | 파일 | 역할 |
|---|---|---|
| shared | `protocol/mailCommands.ts`·`protocol/mailEvents.ts` | 상한 상수, 원문 문구 표 `MAIL_TEXT`, 줄·받는 사람 스키마, 명령 4종, 이벤트 5종 |
| shared | `protocol/legacyText.ts` | 원본 바이트 폭 스키마. 와이어의 줄은 본문 금지 문자까지 보는 `legacyChatTextSchema`, 저장하는 줄은 폭만 보는 `legacyBytesSchema`를 쓴다. 게시판·메모·패거리 공지도 같고, 칭호·묘사는 `legacyBytesSchema`를 쓴다 |
| shared | `protocol/chatText.ts` | `stripForbiddenChatChars`(본문)·`stripForbiddenNameChars`(이름) — 앞뒤 공백을 보존하고 금지 문자를 지운다. 본문은 이어진 결합 문자도 셋까지만 남긴다. 이름은 줄이지 않는다(#304, [`protocol-events.md`](protocol-events.md) 이어진 결합 문자) |
| server repo | `repo/mailRepository.ts` | 편지 문서 경계 스키마, `init`·`insertLetter`·`listForRecipient`·`hasLetters`·`countForRecipient`·`countFromSender`·`deleteAllForRecipient`·`deleteLetters` |
| server repo | `repo/mailRepository.ts` | `latestSentAt` — 받는 사람 앞 가장 최근 편지의 보낸 시각. 우편 명령이 아니라 사용자정보가 쓴다([`user-finger.md`](user-finger.md)) |
| server repo | `repo/characterRepository.ts` | `findActiveByName` |
| server domain | `mail/mailStore.ts` | `MailStore` 계약과 `createMailStore(mails, characters)` — 우편 저장소와 이름 조회를 한 묶음으로 둔다 |
| server domain | `mail/mailGates.ts` | 순수 동기 게이트(우체국·받는 사람 인자) |
| server domain | `mail/mailService.ts` | 저장소가 필요한 단계(받는 사람 존재·상한 둘·저장·읽기·지우기) |
| server domain | `mail/senderName.ts` | `toSenderName` — 저장된 보낸이 이름의 송출 정리. 메모와 함께 쓴다([`growth-personal-commands.md`](growth-personal-commands.md) §메모) |
| server util | `util/keyedSerial.ts` | `createKeyedSerial` — 같은 키의 작업을 부른 순서대로 하나씩 돌리고 결과를 돌려준다. 메모, 캐릭터 생성([`account-character.md`](account-character.md) 「캐릭터 수 상한」)과 함께 쓴다 |
| server ws | `ws/handlers/mail.ts`·`ws/mailDeps.ts` | 핸들러, 우편 전용 직렬 레인과 받는 사람별 차례 조립 |
| server ws | `ws/loggedLane.ts` | `createLoggedLane` — 작업의 오류를 로그로 남기는 직렬 레인. 은행 레인을 감싸며, 직렬 레인을 두는 모든 기능의 조립이 쓴다 |
| server ws | `ws/handlers/laneSteps.ts` | 레인에 넣기 `submitOrReject`와 저장소 단계 마치기 `settleToSelf`. 직렬 레인을 쓰는 핸들러들이 함께 쓴다([`bank-items.md`](bank-items.md) §레인 핸들러의 공통 단계) |
| server ws | `ws/mailNoticeWiring.ts`·`ws/liveWorldEntryWiring.ts` | 접속 편지 알림(`withMailNotice`)과 그 연결 |
| server ws | `ws/placementTokens.ts` | `createPlacementTokens` — 캐릭터마다 지금 진행 중인 새 배치의 토큰을 하나씩 드는 표. 메모 전달과 편지 알림이 같은 배치인지 가릴 때 쓴다. 패거리의 접속 정리와 접속 공지도 이 코드를 쓰지만 표는 따로 만든다([`family-guild.md`](family-guild.md)) |
| server ws | `ws/liveWorldWiringBundle.ts`·`ws/liveWorldWiring.ts`·`ws/commandRegistryDeps.ts`·`ws/router.ts` | `mailStore` 패스스루와 명령 등록 |
| server world | `world/roomFlags.ts` | `RPOSTO = 10` |
| client | `commandLine/interpretMailCommand.ts` | 입력란 해석 |
| client | `commandLine/composer.ts`·`composerMail.ts`·`useComposer.ts` | composer 상태기계, 편지의 시작 상태와 보낼 명령, React 훅 |
| client | `commandLine/composeDraft.ts`·`components/ComposeBox.tsx` | 칸의 글을 줄로 나누는 규칙, 글쓰기 칸([`transport-shell.md`](transport-shell.md#글쓰기-칸)) |
| client | `components/describeMailEvent.ts`·`CommandInput.tsx`·`App.tsx` | 문구, 한 줄씩 받는 대화의 자리표시·힌트, 대기열 앞 연결 |

## 동작

### 판정 표

원문은 EUC-KR(`iconv -f euc-kr -t utf-8 -c`)이고 문구는 앞뒤 `\n`을 뺐다. 거부는 모두 `error{rule_rejected, 원문}`이며 `id`를 반향한다. 보내기 문구는 "여기는", 읽기·지우기 문구는 "이곳은"으로 원문이 다르다.

| 명령 | 순서 | 원본 줄 | 조건 | 결과 | 처리 위치 |
|---|---|---|---|---|---|
| `mail:compose` `mail:send` | 1 | `post.c:40` | 방이 RPOSTO 아님 | "여기는 우체국이 아닙니다." | 동기 게이트 |
| | 2 | `post.c:45` | 받는 사람 인자 없음 | "누구한테 편지를 보내시려구요?" | 동기 게이트 |
| | 3 | `post.c:54` | 이름으로 삭제되지 않은 캐릭터가 없음 | "그런 사용자는 없습니다." | 레인 |
| `mail:compose` | 4 | 포트 | 받는 사람 우편함이 20통 이상 | "그 사람의 우편함이 가득 찼습니다." | 레인 |
| | 5 | 포트 | 그 우편함에 자기가 보낸 편지가 5통 이상 | "그 사람에게는 편지를 다섯 통까지만 보내 둘 수 있습니다." | 레인 |
| | 6 | `post.c:60` | — | `mail:composing{recipient: 저장 이름}`. 클라이언트가 글쓰기 칸을 연다 | 레인 |
| `mail:send` | 4 | — | `lines`가 비어 있음 | 저장하지 않고 `mail:sent`(원본에서 `.`만 친 경우 `post.c:91-95`. 클라이언트는 빈 글을 보내지 않는다) | 레인 |
| | 5 | 포트 | 받는 사람 우편함이 20통 이상 | "그 사람의 우편함이 가득 찼습니다." | 레인 |
| | 6 | 포트 | 그 우편함에 자기가 보낸 편지가 5통 이상 | "그 사람에게는 편지를 다섯 통까지만 보내 둘 수 있습니다." | 레인 |
| | 7 | `post.c:93` | — | 편지 삽입 뒤 `mail:sent` — "편지를 보냈습니다." | 레인 |
| `mail:read` | 1 | `post.c:144` | 방이 RPOSTO 아님 | "이곳은 우체국이 아닙니다." | 동기 게이트 |
| | 2 | `post.c:152` | 편지 0통 | "받은 편지가 없습니다." | 레인 |
| | 3 | `post.c:155-161` | — | `mail:letters`. 읽어도 지우지 않는다 | 레인 |
| `mail:delete` | 1 | `post.c:183` | 방이 RPOSTO 아님 | "이곳은 우체국이 아닙니다." | 동기 게이트 |
| | 2 | `post.c:189` | `letterIds`가 없음 | 우편함을 모두 지운 뒤 항상 `mail:deleted` — "편지가 삭제되었습니다."(편지가 없어도 같다) | 레인 |
| | 2 | 포트 | `letterIds`가 있음 | 본인 앞 편지 중 그 id의 것만 지운 뒤 항상 `mail:deleted`. 남의 편지나 이미 지운 편지의 id는 조용히 지나가고, 하나도 지우지 않았어도 같다 | 레인 |
| 접속 알림 | — | `player.c:253` | 접속 때 우편함이 비어 있지 않음 | `mail:waiting` — "*** 우체국에 편지가 와있습니다." | 비동기 |

- 쓰기 안내는 `post.c:60` 한 print 문의 두 줄이다 — "편지 내용을 입력하십시요. 문장처음에 [.]을 치시면 편지쓰기를 종료합니다." / "각 행은 80자를 넘길 수 없습니다." 원문의 "종료합니다" 뒤 바이트 `0xE4`는 짝이 없는 EUC-KR 선행 바이트(원본 화면의 깨진 글자)라 옮기지 않고 "종료합니다."로 둔다. 문구 표에만 있고 화면에는 내지 않는다(§문구).
- 포트 문구 넷은 원문이 없다: "그 사람의 우편함이 가득 찼습니다."·"그 사람에게는 편지를 다섯 통까지만 보내 둘 수 있습니다."·"편지가 너무 깁니다. 줄 처음에 [.]을 치면 보냅니다."(클라이언트 로컬 안내)·"우편 일을 보고 있습니다. 잠시 후 다시 하세요."(레인 포화). 문구 전부가 `MAIL_TEXT`에 있고, 원문 항목에는 원본 줄 번호를, 포트 항목에는 포트 문구임을 주석으로 적는다.
- 확정(`mail:send`)은 시작(`mail:compose`)과 같은 게이트와 상한을 다시 탄다. 원시 클라이언트가 시작을 건너뛰어도 게이트가 서고, 시작 뒤 받는 사람이 지워졌거나 우편함이 찼으면 확정에서 거부된다. 서버는 줄 편집 상태를 갖지 않는다.
- 상한 둘(받는 사람당 20통 → 보낸이별 5통)의 판정은 `mailService`의 함수 하나이고 시작과 확정이 함께 쓴다. 시작의 판정은 다 쓴 편지를 버리지 않도록 미리 알리는 것이고, 저장을 막는 것은 확정의 판정이다. 없는 이름이거나 확정에 줄이 없으면 건수를 세지 않는다.
- 보낸이는 캐릭터 `_id`로 가른다. 자기 자신에게 보내는 편지도 같은 상한을 따른다. 받는 사람이 편지를 지우면 다시 보낼 수 있다. 상한이 생기기 전에 5통 넘게 쌓인 편지는 지우지 않는다.
- 자기 자신에게도 보낼 수 있다. 받는 사람 확인은 존재만 본다(원본은 파일 존재, 포트는 `status`가 deleted가 아님).

### 핸들러와 레인

핸들러는 라우터의 동기 `CommandHandler` 계약을 지킨다(은행 `bankCommand.ts`와 같은 구조). 우편 레인은 `createLoggedLane`(`ws/loggedLane.ts`)으로 만든다. 안쪽은 은행 레인이고 인스턴스는 따로 둔다. 상한은 진행 1 + 대기 4다.

1. 레인이 비어 있으면 동기 게이트(①②)를 그 자리에서 판정한다. 거부는 반환값이고 레인에 넣지 않는다. 통과하면 저장소 단계를 레인에 넣고 `undefined`를 돌려준다. 결과는 정착 시점에 `sendToCharacter`로 보낸다.
2. 레인이 바쁘면 동기 단계째로 대기열에 넣는다. 차례가 오면 그때 상태(라이브·방)로 다시 판정하고 거부도 `sendToCharacter`로 보낸다. 차례가 왔을 때 라이브가 없으면(세션 종료) 아무것도 하지 않는다.
3. 대기열이 차면 "우편 일을 보고 있습니다. 잠시 후 다시 하세요."를 동기로 돌려준다.
4. 저장소 오류는 error 로그 + `error{internal}`이다. 로그에는 편지 본문(`lines`)을 싣지 않는다.

레인은 연달아 친 `편지받기`·`편지삭제`가 조회와 삭제의 순서를 바꾸지 않게 하고, 같은 보낸이의 상한 경쟁을 없앤다. 그래서 보낸이별 5통은 잇달아 보내도 넘치지 않는다.

### 받는 사람별 차례

레인은 보낸이로 나뉘어 서로 다른 보낸이를 막지 못한다. 그래서 확정(`sendMail`)은 레인 안에서 받는 사람 `_id`를 키로 한 차례(`perRecipient`)를 얻어 두 상한 판정과 저장을 함께 한다. 개수를 세고 넣는 사이에 다른 보낸이가 끼지 못하므로 우편함은 20통을 넘지 않는다.

- 받는 사람 찾기와 줄 없는 확정은 차례를 기다리지 않는다. 쓰기 시작·읽기·지우기도 차례에 넣지 않는다. 시작의 판정은 미리 알리는 것이고 지우기는 개수를 줄이기만 한다.
- 받는 사람이 다르면 서로 기다리지 않는다. 앞사람의 실패는 앞사람만 받고 다음 사람은 이어서 돈다.
- 대기 수는 제한하지 않는다. 기다리는 작업은 보낸 캐릭터마다 많아야 하나라 쌓이는 수가 저절로 묶인다(접속을 끊어도 건 작업은 남는다). 거부하면 자리가 있는데도 보내지 못한다.
- 차례 안에서는 저장소만 부르고 레인에 작업을 넣지 않아 서로 기다리다 멈추지 않는다. 기다리는 작업은 모두 레인 안에 있어, 서버 종료는 지금처럼 레인만 기다린다(최대 5초, [`runtime-foundation.md`](runtime-foundation.md)).

### 받는 사람 찾기

`CharacterRepository.findActiveByName(name)`이 `{_id, name}`을 돌려준다. 원본은 입력을 소문자화한 뒤 첫 글자를 `up()`으로 올리고 그 이름의 플레이어 파일이 있는지 봤다(`post.c:49-56`). 포트는 생성 때 대소문자를 고치지 않으므로(`checkCharacterName`은 금지 문자·`trim`·안쪽 공백·길이만 본다) 후보 셋을 만든다.

1. 후보 순서: ASCII 소문자화한 이름의 첫 ASCII 글자 대문자화, 입력 원문, ASCII 소문자화. 중복은 합치고 앞이 우선한다.
2. `{name: {$in: 후보}, status: {$ne: 'deleted'}}`로 기존 `{name:1}` unique 인덱스에서 정확 일치로 찾는다. `status` 필드가 없는 구버전 문서도 찾는다. 여러 개면 우선순위가 높은 후보를 고른다. 이 조회는 대소문자 무시 콜레이션 인덱스를 쓰지 않는다(이름 유일성 제약이 생기기 전에 만든 `Kim`·`kim`이 함께 있을 수 있어 모호하다).
3. 후보는 서버가 만든 문자열 배열이고 사용자 문자열이 연산자로 가지 않는다.

입력란 토크나이저가 ASCII를 늘 소문자화하므로(원본 `lowercize`) 대문자 이름은 첫 글자만 대문자인 경우만 찾는다 — 알려진 차이(아래).

### 편지 알림

`withMailNotice(wiring)`가 라이브 배치(`entry.place`)를 감싼다. 접속 처리를 감싸는 순서는 `ws/liveWorldEntryWiring.ts`의 `withEntryWirings`가 정하고, 이 감싸기는 가장 바깥이다. `plugin.ts`는 그 함수 하나를 부른다.

- 내부 `place`를 부르기 **전** 레지스트리에 없던 캐릭터(새 배치)만 알린다. link-dead 재연결(rebind)은 알리지 않는다. 입장 공지와 같은 기준이다([`social-chat.md`](social-chat.md)).
- `hasLetters(characterId)`는 비동기이고 `place`는 기다리지 않는다. 그래서 `mail:waiting`은 `session:entered`·진입 뷰 **뒤에** 도착한다. 새 배치마다 새 토큰을 만들어 캐릭터의 항목에 적고(앞 배치의 토큰은 덮는다), 조회가 풀린 때 항목이 제 토큰이고 레지스트리에 있을 때만 보낸다 — 연결이 끝났으면 보내지 않고, 조회 중 끊었다 다시 들어오면 새 배치 몫으로 한 번만 보낸다. 라이브 엔트리는 상태가 바뀔 때마다 새 객체로 교체되므로 객체 참조가 아니라 토큰으로 판정한다.
- 그 배치의 메모 전달(보낸 메모를 지우는 요청까지)과 편지 조회가 성공이든 실패든 끝나면, 항목이 제 토큰일 때만 지운다. 그래서 표에는 일이 진행 중인 배치만 남는다. 토큰은 다시 쓰이지 않으므로, 항목이 지워진 뒤 늦게 끝난 앞 배치의 조회가 새 배치의 것으로 보이지 않고 새 배치의 항목을 지우지도 않는다. 내부 `place`가 던지면 항목을 만들지 않는다.
- 조회 실패(동기 throw·reject)와 송신 실패는 로그만 남기고 배치 흐름으로 새지 않는다.
- 우편함이 비지 않은 동안은 접속할 때마다 알린다(원본과 같다). 접속 중인 받는 사람에게 실시간 알림은 없다.
- `mailStore`가 없으면 같은 참조를 돌려준다.
- 같은 사슬에서 메모 전달([`growth-personal-commands.md`](growth-personal-commands.md) §메모)이 먼저 돈다. 메모 전달을 기다리는 사이 배치가 끝났으면 편지를 조회하지 않는다. 바로 위의 '같은 참조'는 메모 저장소(`memoStore`)도 없을 때만 맞고, 둘 중 하나라도 있으면 감싼다.

## 저장

| 컬렉션 | 문서 | 인덱스 | 쓰기 |
|---|---|---|---|
| `mails` | `{_id: string, schemaVersion: 1, recipientId, senderId, senderName, sentAt: Date, lines: string[]}` | `{recipientId:1, sentAt:1, _id:1}` | `insertOne`·`deleteMany({recipientId})`·`deleteMany({recipientId, _id: {$in}})`, 즉시 await |

- `SaveEngine`·`DirtyTracker`·`markCharacterDirty`를 거치지 않는다(즉시 단일 문서 쓰기 — [`save-policy.md`](save-policy.md)). Character 문서는 바뀌지 않고 `schema/character.ts`도 그대로다. `insertLetter`가 풀리면 문서가 이미 컬렉션에 있다.
- 모든 쓰기는 경계 Zod 스키마(서버 전용 `mailLetterDocSchema`, `mailRepository.ts` 안)로 검증한 뒤 한다(`bankRepository` 관례). 스키마는 strict이고 `lines`는 1~40줄, 줄은 원본 바이트 폭 79 이하, `senderName`은 1~40자(`CHARACTER_NAME_MAX`, 정의는 `shared/src/protocol/payloads.ts` 하나)다.
- **저장 스키마는 금지 문자를 검사하지 않는다.** 줄·보낸이 이름 모두 구조와 길이만 본다(#338, PR #337 리뷰 권고). 와이어 금지 집합(`containsForbiddenChatChars`·`containsForbiddenNameChars`)을 넓혀도 이미 저장된 문서의 로드가 깨지지 않게 하기 위해서다. 금지 문자 정규화는 송출 단계(`readMail`)가 한다(아래 와이어).
- 필터에는 검증한 값만 넣는다. 모든 메서드가 `recipientId`를 비지 않은 문자열로 검증한 뒤 `{recipientId}` 필터에 쓰고, `countFromSender(recipientId, senderId)`만 같은 방식으로 검증한 `senderId`를 더한다([`persistence.md`](persistence.md) 제약사항의 operator 주입 경로 없음). 받는 사람 이름은 `findActiveByName`의 정확 일치 값으로만 쓰인다.
- 클라이언트가 준 값으로 필터에 가는 것은 `deleteLetters(recipientId, letterIds)`의 편지 id뿐이다. 저장소가 비지 않은 문자열 1~40개인지 다시 검증해 `_id`의 `$in`에만 쓰고 `recipientId`를 늘 함께 건다. 빈 목록은 던진다. 모두 지우기(`deleteAllForRecipient`)와 메서드를 나눠, 빠진 인자가 모두 지우기가 되지 않는다.
- `listForRecipient`는 `{sentAt:1, _id:1}` 오름차순으로 최대 `MAILBOX_READ_LIMIT`(40)통을 돌려준다. 읽을 때도 문서마다 경계 스키마를 다시 통과시킨다.
- `latestSentAt`은 가장 최근 문서의 `sentAt`만 읽어 같은 날짜 규칙에 "1970년 이후" 조건을 더해 검증한다. 어긋나면 던지고, 편지가 없을 때만 `null`이다(실패의 처리는 [`user-finger.md`](user-finger.md) §조회 저장소).
- 보낸이별 건수에 새 인덱스를 두지 않는다. 받는 사람 앞 편지는 20통 남짓이고 기존 인덱스가 받는 사람으로 좁힌다.
- 컬렉션 하나·인덱스 하나가 새로 생긴다. Character·objects·roomStates·bankAccounts는 바뀌지 않는다.
- **되돌림**: 되돌린 빌드는 새 컬렉션을 읽지 않는다. 데이터는 남고 다시 배포하면 이어진다. 정리가 필요하면 `db.mails.drop()`.
- 캐릭터 soft-delete 뒤에도 그 캐릭터 앞 편지는 남는다(아무도 읽지 못한다). 정리는 범위 밖이다.

## 와이어

우편을 더할 때 `PROTOCOL_VERSION`은 52였다(v51 + 1, 병합 직전 develop 값 기준). 현재 값은 [`transport-protocol.md`](transport-protocol.md)에 있다. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 develop + 1로 다시 매기며, 고칠 곳은 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·이 문서·스키마 테스트 단언이다(D11). 3b는 자기 병합 직전에 따로 한 번 올린다. 보낸이별 상한과 이름 규칙은 종류와 필드를 바꾸지 않아 번호를 올리지 않았다.

**상한**(`protocol/mailCommands.ts`):

| 상수 | 값 | 뜻 |
|---|---|---|
| `MAILBOX_MAX_LETTERS` | 20 | 보내기 판정 기준 우편함 상한. 받는 사람별 차례로 정확히 지킨다 |
| `MAIL_PER_SENDER_MAX` | 5 | 한 보낸이가 한 받는 사람 앞에 쌓아 둘 수 있는 편지 상한 |
| `MAILBOX_READ_LIMIT` | 40 | 읽기 한도 — 보내기 상한의 두 배라, 받는 사람별 차례가 생기기 전에 넘친 편지도 읽힌다 |
| `MAIL_MAX_LINES` | 40 | 편지 한 통의 최대 줄 수 |
| `MAIL_LINE_MAX_BYTES` | 79 | 줄 최대 원본 바이트 폭(`post.c:110` `strncpy(…, 79)`). `legacyByteWidth` — ASCII 1·그 밖 2, 한글 39자 = 78바이트 |
| `MAIL_RECIPIENT_MAX` | 64 | 받는 사람 이름 와이어 상한. `CHAT_TARGET_MAX`와 같은 값이다 |

**명령**(모두 `id?` 선택, strict):

| 명령 | 필드 |
|---|---|
| `mail:compose` | `recipient?: string`(1~64자, 이름 금지 문자 거부) |
| `mail:send` | `recipient: string`, `lines: string[]`(0~40개, 줄마다 0~79바이트·본문 금지 문자 거부, 빈 줄 허용) |
| `mail:read` | 없음 |
| `mail:delete` | `letterIds?: string[]`(1~40개, 저마다 1~64자, 같은 id가 거듭 와도 된다). 있으면 그 편지만, 없으면 모두 지운다. 빈 배열은 형식 오류(`bad_payload`)다 |

**이벤트**(상태 통지라 `correlationId`가 없다, strict):

| 이벤트 | 필드 | 클라이언트 문구 |
|---|---|---|
| `mail:composing` | `recipient`(서버가 찾은 저장 이름) | 글쓰기 칸을 연다. 로그에는 줄을 남기지 않는다 |
| `mail:sent` | — | "편지를 보냈습니다." |
| `mail:letters` | `letters: {id, sender, sentAt(epoch ms), lines}[]`(1~40통) | 문구 없이 편지마다 표로 그린다([`transport-shell.md`](transport-shell.md) §로그 안의 표) |
| `mail:deleted` | — | "편지가 삭제되었습니다." |
| `mail:waiting` | — | "*** 우체국에 편지가 와있습니다." |

편지의 `id`는 저장된 문서의 `_id`이고 1~64자다. 클라이언트가 `mail:delete`의 `letterIds`로 그대로 돌려보낸다. 명령의 `id`는 상관 키이고 편지의 id가 아니다.

`mail:letters.sender`는 1~64자(코드 포인트)이고 이름 금지 문자가 없어야 한다. 편지 `lines`는 1~40줄이며 줄은 `mailLineSchema`(금지 문자 없음·79바이트 이하)를 통과해야 한다. 그래서 서버는 저장된 값을 그대로 싣지 않고 `readMail`의 송출 정규화를 거친다: 각 줄에서 `stripForbiddenChatChars`로 금지 문자를 지우고(앞뒤 공백 보존) `truncateLegacyBytes`로 79바이트에서 자른다. 보낸이 이름은 `toSenderName`(`mail/senderName.ts`)이 `stripForbiddenNameChars`로 이름 금지 문자를 지우고, 코드 포인트 64자로 자르고, 남은 글자가 없거나 공백뿐이면 "누군가"로 바꾼다(앞뒤 공백은 자르지 않는다). 저장 때는 와이어 위생 규칙을 쓰지 않으므로 이 단계가 이벤트 스키마 통과를 보장한다.

읽기 이벤트의 최대치(40통 × 40줄 × 79바이트 ≈ 한글 기준 240KB)는 아웃바운드 상한 `WS_MAX_BUFFERED_BYTES`(1MB) 안에 든다.

### 주입 경로

`LiveWorldWiringBundle.mailStore?`가 `LiveWorldWiring`으로 그대로 넘어가 `commandRegistryDeps.ts`의 `mail:` 묶음(`assembleMailDeps`)과 `withMailNotice`가 읽는다(`objectTemplates` 패스스루 선례). 필드가 없으면 `mail:*`가 등록되지 않아 `unknown_type`으로 답하고 알림도 없다. 부팅(`index.ts`)은 `MailRepository`를 만들어 `init()`하고 `createMailStore(mails, characters)`를 묶음에 싣는다. `registerWebsocket` 인자를 늘리지 않으므로 `plugin.ts`는 바뀌지 않는다. 3b는 같은 자리에 `boardStore?`를 더한다.

## 클라이언트

### 입력 해석 (`interpretMailCommand`)

SOV — 동사는 마지막 단어다. 로컬 거부는 없고 판정은 모두 서버가 한다.

| 입력 | 결과 |
|---|---|
| `철수 편지보내기` | `mail:compose{recipient: '철수'}` |
| `편지보내기` | `mail:compose{}`(서버가 우체국 → 인자 순서로 거부) |
| `편지받기` / `편지삭제` | `mail:read` / `letterIds` 없는 `mail:delete`(인자 무시). `편지삭제`는 모두 지운다 |

받는 사람은 첫 인자만 쓴다(서수·뒤 인자 버림). 이름 금지 문자를 지우고 64자 안에서 코드 포인트 단위로 자른다. 지운 뒤 비면 인자 없이 보내 서버가 "누구한테 편지를 보내시려구요?"로 답한다(정상 입력에서 `bad_payload`가 나지 않게).

편지 쓰기를 시작하는 길은 셋이다. 입력줄에 친 글, 우체국에서 이름을 쓰면 나오는 추천 `편지보내기`, 받은 편지의 `답장 쓰기`다. 두 버튼도 `<이름> 편지보내기`를 친 것과 같은 글을 보내고, 판정은 모두 서버가 한다. 버튼을 두는 규칙은 [`transport-shell.md`](transport-shell.md) §추천과 §로그 안의 표가 맡는다.

### 문구 (`describeMailEvent`)

원문 그대로 앞뒤 줄바꿈만 버린다. 받은 편지(`mail:letters`)는 줄을 남기지 않고 편지마다 표로 그리며 `답장 쓰기` 버튼을 둔다. 마지막 편지 아래에는 그 항목에 보인 편지만 지우는 `편지 지우기`를 둔다. 원본 파일의 머리(`---`, `(<ctime>)님에게서의 편지:`)는 화면에 쓰지 않는다. 표의 글과 버튼의 규칙은 [`transport-shell.md`](transport-shell.md) §로그 안의 표가 맡는다. 이 파일의 `formatCtime`은 사용자정보와 메모의 날짜가 쓴다. 쓰기 허락(`mail:composing`)은 줄을 남기지 않는다. 원본의 쓰기 안내 두 줄(`MAIL_TEXT.composePrompt`·`composeLineLimit`)은 칸의 규칙과 맞지 않아 내지 않고, 칸이 안내를 대신한다.

### composer 계약

여러 줄 글이나 이어지는 대화는 서버의 시작 이벤트가 열고, 클라이언트가 확정 명령 하나로 보낸다. 원본 줄 편집 모드(PREADI)는 `command()`를 타지 않으므로, 활성 중 넣은 줄은 별칭 확장·명령 대기열·`interpretCommandLine`을 거치지 않는다. 줄마다 서버 왕복을 두지 않으므로 서버는 편집 상태를 갖지 않고, 접속이 끊겨도 반쪽 편지가 남지 않는다.

상태는 두 가지다.

- **초안**(편지, 게시글): 쓰는 글은 글쓰기 칸이 들고, 상태는 종류와 편지의 받는 사람만 갖는다. 칸의 규칙은 [`transport-shell.md`](transport-shell.md#글쓰기-칸)에 있다.
- **한 줄씩 받는 갈래**(대장간, 직업전환, 투표, 패거리): 입력란이 한 줄씩 받아 갈래 처리기에 넣는다.

**구조**: `composer.ts`(순수 상태기계, React·소켓·타이머 없음)는 시작 이벤트 표와 갈래 처리기 표를 둔다. 종류별 로직은 저마다의 파일에 두고, 그 파일은 `composer.ts`를 import하지 않는다. 함께 쓰는 타입(`ComposerState`·`ComposerBranch`·`ComposerStep`·`ComposerEffect`)과 그 타입을 쓰는 갈래(대장간, 직업전환, 패거리)의 상태는 `composerState.ts`에, 편지·게시글·투표의 상태는 제 파일에 둔다.

| 공개 지점 | 계약 |
|---|---|
| `ComposerState` | `{kind:'idle'}` ∪ 초안 상태(`MailComposerState{kind:'mail', recipient}`, `BoardComposerState{kind:'board'}`) ∪ 갈래별 상태 |
| `COMPOSER_START_TABLE` | 시작 이벤트 type → 시작 상태 함수. 여섯 종류가 모두 있다 |
| `COMPOSER_BRANCHES` | 한 줄씩 받는 갈래 kind → `ComposerBranch`. `forge`·`classChange`·`vote`·`family`이고 초안은 없다 |
| `ComposerBranch<S>` | `onLine(state, line): ComposerStep`, `prompt(state): string`(입력란 자리표시), `hint(state): string`(상태 힌트) |
| `ComposerStep` | `{state, effects, consumed}`. `consumed`가 false면 composer가 받지 않았고 상태도 그대로다 |
| `ComposerEffect` | `{kind:'send', command}`, `{kind:'notice', message}`(거절. 로그의 모든 탭에 `알림` 줄), `{kind:'log', message}`(로그의 `전체` 탭에만 `알림` 줄). 훅이 차례로 실행한다 |
| `startComposer`·`feedLine`·`composerPrompt`·`composerHint`·`resetComposer` | 순수 함수. 시작 이벤트가 아니면 `startComposer`는 같은 참조를 돌려준다. 초안은 `feedLine`을 받지 않고 자리표시와 힌트가 비어 있다 |
| `sendDraft`·`cancelDraft`·`isDraftState` | 초안을 보내거나 버리는 순수 함수와 초안인지의 판별. 보낼 수 없는 글, 종류가 다른 글, 열리지 않은 초안은 받지 않는다 |

**편지의 상태 전이**(`composerMail.ts`):

| 상태 | 일어난 일 | 동작 |
|---|---|---|
| idle | `mail:composing` 수신 | `mail{recipient}`. 글쓰기 칸이 열린다 |
| `mail` | 보내기 | `mail:send{recipient, lines}` 송신 effect, 곧바로 idle |
| `mail` | 그만두기 | log effect "편지 쓰기를 그만두었습니다.", idle |
| 어느 상태든 | 새 시작 이벤트 | 진행 중인 것을 덮는다(쓰던 글 버림). 게시글을 쓰는 중에 또 온 `board:composing`만 무시한다([`bulletin-boards.md`](bulletin-boards.md#게시글-쓰기)) |
| 어느 상태든 | 연결 끊김·세션 단계·캐릭터 변경 | idle(쓰던 글 버림) |

**훅(`useComposer`)과 연결**:

- 시작 이벤트는 layout effect에서 처리한다. 쓰기 허락이 담긴 화면 갱신 안에서 composer가 활성이 되고 `useCommandQueue`의 `active`가 false가 된다. passive effect로 처리하면 활성으로 바꾸는 렌더가 뒤로 밀린 사이 줄임말의 100ms 타이머가 먼저 돌아 남은 조각이 명령으로 실행될 수 있다. 같은 훅을 쓰는 모든 종류에 적용된다.
- 시작 이벤트는 `WsClient` 스냅샷의 로그(`LoggedEvent.seq`)에서 읽는다. 커서는 첫 렌더의 최대 seq에서 시작하므로 마운트 전에 이미 로그에 있던 시작 이벤트는 재생하지 않는다. 로그는 seq가 늘어나는 순서라 끝에서 커서까지만 거슬러 읽고, 이미 본 이벤트는 다시 읽지 않는다(#356).
- `resetKey`(연결 상태·세션 단계·캐릭터)가 바뀌면 idle로 돌아가고, 그 렌더에서는 커서를 로그 끝으로 옮겨 같은 렌더에 묶여 온 이벤트를 넣지 않는다 — 끊기기 전에 온 쓰기 허락이 새 세션의 composer를 열지 않는다. 초기화 뒤에 새 seq로 온 시작 이벤트는 다시 연다. 상태의 단일 출처는 ref라 렌더 사이에 줄이 연달아 들어와도 직전 결과 위에 쌓인다.
- 초안이 열려 있으면 `draft`가 있고, 그 `key`는 초안을 연 이벤트의 seq다. 쓰는 중에 새 쓰기 허락이 오면 `key`가 달라져 칸을 새로 만들고 쓰던 글을 버린다. 게시글을 쓰는 중에 또 온 `board:composing`이면 상태가 같은 참조라 `key`와 칸이 그대로다.
- `App.tsx`는 `composer.draft`가 있으면 글쓰기 칸을 열고, 한 줄씩 받는 갈래면 입력란 `onSubmit`을 `composer.submitLine`으로 고른다. `composer.active`인 동안 `useCommandQueue`의 `active`는 false다. `CommandInput`은 선택 props `placeholder`·`allowEmpty`·`hint`를 받아 갈래가 도는 동안에만 빈 제출을 연다.
- **OQ6 대기열 규칙**: composer는 시작 이벤트가 화면에 반영된 때부터 입력을 받는다. 그 전에 친 줄은 명령 대기열로 가서 명령으로 해석된다. composer가 시작되면 `useCommandQueue`의 `active`가 false가 되어 대기 중인 사용자 줄·줄임말 조각과 타이머를 버리고, composer가 끝나 `active`가 다시 true가 되어도 되살리지 않는다(대기열 API를 넓히지 않고 기존 입력으로 비우기를 얻는다).

**새 갈래를 더할 자리**: `composerState.ts`의 `ComposerState` 합집합에 상태, `composer.ts`의 `COMPOSER_START_TABLE`과 `COMPOSER_BRANCHES`에 행 하나씩을 더하고 처리기는 새 파일에 둔다. 게시글은 [`bulletin-boards.md`](bulletin-boards.md), 대장간은 [`smithy-forge.md`](smithy-forge.md), 직업전환은 [`growth-personal-commands.md`](growth-personal-commands.md), 투표는 [`vote-ballot.md`](vote-ballot.md), 패거리는 [`family-guild.md`](family-guild.md)가 기준이다.

## 제약사항

- **우편함 상한은 단일 프로세스를 전제로 정확하다**(OQ2). 편지를 넣는 곳은 게임 서버 한 프로세스뿐이다([`architecture.md`](architecture.md)). 배포할 때 옛 서버와 새 서버가 잠시 함께 돌면 그동안은 20통을 넘을 수 있다. 서버를 둘 이상 돌리게 되면 저장 계층에서 막아야 한다.
- **응답이 오지 않는 DB**: DB가 답하지 않으면 같은 받는 사람에게 보내려는 다른 사람도 그 응답을 기다리고, 기다리는 동안 자기의 다른 우편 명령도 쓰지 못한다. 읽기는 저마다 30초에 끊겨 DB 오류로 답하고 다음 차례로 넘어간다([`persistence.md`](persistence.md) 「읽기의 시간 제한」). 넣기와 지우기에는 제한이 없다. 레인이 캐릭터별이라 다시 접속해도 풀리지 않고, 그 쓰기가 끝나거나 서버를 다시 시작해야 풀린다. 다른 받는 사람의 차례에는 영향이 없다. 저장이 오류로 끝났는데 DB에는 뒤늦게 반영되면, 그 사이 개수를 센 다음 사람 때문에 상한을 넘을 수 있다.
- **응답이 오지 않는 알림 조회**: 접속 때의 메모 조회와 편지 조회는 30초에 끊긴다. 오류를 기록하고 그 배치의 토큰을 지운다. 전하지 못한 메모는 지우지 않았으므로 다음 접속에 다시 전한다. 전한 메모를 지우는 요청에는 제한이 없어, DB가 답하지 않으면 토큰이 표에 남는다. 캐릭터마다 많아야 하나이고, 같은 캐릭터가 다시 들어오면 덮인다.
- **전에 넘친 우편함은 정리하지 않는다**. 20통을 넘은 우편함은 받는 사람이 지울 때까지 새 편지를 받지 않는다. 읽기 한도를 40통으로 두는 까닭이 이 편지들이다.
- 인바운드 유량 상한(초당 10, [`ws-rate-limit.md`](ws-rate-limit.md))이 한 보낸이의 반복을 다시 묶는다.
- **여러 캐릭터**: 보낸이별 상한은 캐릭터 단위다. 한 사람이 캐릭터를 네 개 이상 쓰면 남의 우편함을 채울 수 있다. 한 계정이 캐릭터를 다섯까지 가지므로 계정 하나로도 된다.
- **지움을 짐작할 수 있다**: 상한까지 보낸 사람은 거부가 풀리는 것으로 받는 사람이 편지를 지웠음을 알 수 있다.
- **확정 거부 때 초안은 없다**(OQ4). 상한은 시작할 때 미리 알리지만, 쓰는 동안 다른 사람이 우편함을 채우거나 쓰는 사람이 우체국을 벗어나 확정이 거부되면 쓴 글을 버린다. composer는 보내는 것과 동시에 idle이 되고 거부의 까닭만 로그에 남는다. 초안 보존은 #62와 함께 정한다. 게시글도 같다.
- **편지에는 그만두는 입력이 없다**(OQ5). 원본 `postedit`는 `.`만 본다(`post.c:91-95`). `!!`는 본문이다. 그만두려면 칸의 `그만두기`를 누른다. `!!`로 그만두는 것은 원본 게시판의 규칙이라 게시글에만 있다.
- **실시간 알림은 보내지 않는다**(OQ3). 접속 때 알림만 있다.
- **다른 캐릭터의 편지**: 같은 로그에 남은 다른 캐릭터의 편지에서 `지우기`를 누르면 지워지는 것이 없는데도 "편지가 삭제되었습니다."가 나온다. 지운 편지를 다시 지워도 같다.
- 편지 본문은 로그에 싣지 않는다. 저장소 오류 로그에는 행위자 id와 명령 type만 남는다.
- 보낸이 이름은 편지 문서에 복사해 저장한다. 보낸 캐릭터가 지워져도 편지는 읽힌다.

## 원본과의 알려진 차이

- **원자 삽입**: 원본은 줄마다 즉시 파일에 덧붙여 두 사람이 같은 사람에게 동시에 쓰면 줄이 섞이고(`post.c:77-80` 주석이 스스로 적은 결함), 접속이 끊기면 쓴 데까지의 반쪽 편지가 남았다. 포트는 모은 줄을 확정 때 문서 하나로 한 번에 넣어 둘 다 없다.
- **상한 추가**: 원본에는 편지 수·파일 크기·줄 수 상한이 없었다. 포트는 우편함 20통·보낸이별 5통·읽기 40통·편지 40줄·줄 79바이트를 둔다. 우편함이나 보낸이별 상한에 닿으면 쓰기 시작과 보내기가 포트 문구로 거부된다. 받는 사람별 차례가 생기기 전에 40통을 넘긴 우편함이 있으면 `편지받기`는 앞 40통만 보여 주지만 `편지삭제`는 보이지 않은 편지까지 모두 지운다(원본도 파일 전체를 지웠다). 이제 그런 우편함은 새로 생기지 않는다.
- **깨진 바이트 제거**: 쓰기 안내의 `0xE4`는 옮기지 않는다.
- **이름 경로 제거**: 원본은 파일 경로에 플레이어 이름이 그대로 들어갔다. 포트는 `_id` 참조 문서라 이름이 경로·명령 문자열에 닿지 않는다.
- **금지 문자와 절단**: 원본은 줄을 `strncpy(79)`로 자르기만 했다. 포트는 클라이언트가 금지 문자를 지우고 79바이트를 넘는 줄을 다음 줄로 나눠 보내며, 서버는 스키마로 검증하고 송출 때 한 번 더 정규화한다.
- **첫 글자 밖 대문자 이름**: 원본은 소문자화 뒤 첫 글자만 올려 `KIM` 같은 이름 파일을 찾지 못했는데, 포트도 입력란이 ASCII를 소문자화하므로 첫 글자 밖에 대문자가 있는 이름은 찾지 못한다. 원문·소문자 후보를 더해 소문자나 입력 원문 그대로 저장된 이름은 찾는다.
- **직렬 레인**: 원본은 명령을 하나씩 처리했다. 포트는 비동기 저장소 때문에 캐릭터별 레인으로 같은 순서를 보장하고, 가득 차면 거부한다.
- **받은 편지의 모양**: 원본은 여러 통을 파일 내용 그대로 이어 보였다. 포트는 편지마다 표로 나누고 답장 버튼을 둔다.
- **보인 편지만 지우기**: 원본의 `편지삭제`는 파일 전체를 지운다. 포트는 글로 친 `편지삭제`를 그대로 두고, 읽은 편지의 표에서 누르는 `편지 지우기`로 그 항목에 보인 편지만 지운다. 읽은 뒤에 온 편지는 남는다.
- **그만두기**: 원본은 편지 쓰기를 그만둘 수 없다. 포트는 칸의 `그만두기`로 보내지 않고 끝낼 수 있다.
- **끝내는 줄**: 원본은 `.`으로 시작하는 줄이면 나머지를 버리고 끝낸다. 포트는 `.`만 있는 마지막 줄에서만 끝내고, `...`로 시작하는 줄은 본문이다. 버튼으로 보내도 마지막 `.` 줄은 나가지 않는다([`transport-shell.md`](transport-shell.md#글쓰기-칸)).
- **빈 편지**: 원본은 줄 없이 `.`을 치면 저장하지 않고 끝낸다. 포트는 보내지 않고 까닭을 보인다.
- **알림 시점**: 원본과 같다. 알림은 다음 접속의 `init_ply`뿐이다.

## 관련 문서

- **오라클**: `legacy/muhan/src/post.c:28-194`, `player.c:251-253`, `global.c:324-326`, `mtype.h:47`
- **영속**: [persistence.md](persistence.md)(리포지토리·operator 주입 경로 없음) · [save-policy.md](save-policy.md)(저장 경로 표 — 우편은 SaveEngine 밖 즉시 쓰기)
- **와이어**: [transport-protocol.md](transport-protocol.md) · [ws-resource-guard.md](ws-resource-guard.md)(아웃바운드 상한) · [ws-rate-limit.md](ws-rate-limit.md)
- **형제 시스템**: [social-chat.md](social-chat.md)(입장 공지 — 새 배치 기준) · [bank-items.md](bank-items.md)(별도 컬렉션·리포지토리·직렬 레인 선례) · [command-aliases.md](command-aliases.md)(대기열·`legacyByteWidth`)
- **이름 규칙**: [name-matching.md](name-matching.md)

## Decisions

| Decision | Rationale |
|---|---|
| D1 범위: 우편 3명령·편지 알림·composer 우편 갈래. 게시판은 3b, 패거리 공지는 토픽 4, 사용자정보 편지 줄·DM 메모장·DM 우편 열람은 범위 밖 | 목표 여덟 중 우편·게시판이 각각 혼자 배포된다. 3a가 저장 계층이 단순해 composer·주입 경로를 처음 만들기에 리뷰 비용이 낮다. 패거리 공지는 패거리 번호·두목 판정 없이는 권한을 지어내야 하고, `pfinger`는 포트에 없다 |
| D2 저장 단위: 편지 한 통 = `mails` 문서 하나, 받는 사람 `_id` 참조, `insertOne` 즉시 await | 동시 쓰기 섞임·반쪽 편지를 원자 삽입으로 없앤다. 받는 사람이 접속하지 않아도 라이브 그래프와 무관하게 쌓여야 하므로 write-behind로 둘 수 없다. 이름이 경로에 닿지 않아 전역 불변식 6을 지킨다 |
| D3 상한: 우편함 20통(보내기 판정), 읽기 40통, 편지 40줄, 줄 79바이트. 긴 줄은 클라이언트가 나누고 서버는 스키마로 거부한다 | 원본에는 상한이 없어 디스크를 무한히 채울 수 있었다. 79바이트는 원본 `strncpy(79)` 그대로다. 읽기 최대치가 아웃바운드 상한 안에 든다 |
| D4 시작·확정 두 단계: `mail:compose`가 게이트를 먼저 보고 `mail:send`가 같은 게이트를 다시 탄다 | 원본은 본문을 쓰기 전에 우체국·받는 사람을 판정한다 — 다 쓴 뒤 "그런 사용자는 없습니다."를 받으면 안 된다. 서버는 줄 편집 상태가 없고 확정 게이트가 권한을 지킨다. 3b의 게시판이 같은 형태를 따른다 |
| D5 편지 알림: 새 배치에서 `hasLetters`가 참이면 본인에게 `mail:waiting`, rebind·실시간 알림은 없다 | 원본 `init_ply` 그대로다. 새 배치 판정은 입장 공지와 같은 기준이다 |
| D6 여러 줄 입력: 허락 이벤트가 composer를 열고 확정 명령 하나로 보낸다. 활성 중 넣은 줄은 별칭·대기열·해석을 거치지 않는다. 시작 이벤트 → 상태 표로 두어 새 종류는 행만 더한다 | 서버가 편집 상태를 갖지 않고 끊김 때 반쪽 글이 생기지 않는다 |
| D7 줄 정규화: 줄마다 금지 문자를 지우고(앞뒤 공백 보존) 79바이트에서 다음 줄로 나눈다. 빈 줄 허용. 서버는 와이어에서 검증하고 저장 스키마는 구조·길이만 본다 | `normalizeChatText`는 들여쓰기를 지운다. 화자 위조 방지 금지 집합은 와이어에 그대로 적용하되, 저장 문서 로드가 금지 집합 확장에 깨지지 않게 송출 단계에서 정규화한다(#338) |
| D8 저장소 주입: `LiveWorldWiringBundle.mailStore?`를 `LiveWorldWiring`으로 그대로 넘기고, 알림은 `withEntryWirings`가 `withMailNotice`로 감싼다. `plugin.ts`·`sessionFsm.ts`는 바꾸지 않는다 | `objectTemplates` 패스스루 선례다. `registerWebsocket` 인자를 늘리면 `plugin.ts`가 750줄 상한을 넘는다. 필드가 없으면 명령이 등록되지 않아 테스트 조립과 되돌림이 단순하다 |
| D9 시각: 저장은 UTC `Date`, 편지의 시각은 클라이언트가 `Asia/Seoul`로 그린다 | 원본은 서버 현지 시각(한국)이다. 고정 시간대는 테스트를 결정적으로 만든다 |
| D10 원본 값 결함: 깨진 바이트는 옮기지 않고, 동시 쓰기 섞임·반쪽 편지는 D2로 없앤다. 문구는 원문 그대로다 | 문구는 콘텐츠지만 깨진 바이트와 파일 이어 쓰기 결함은 화면 값·데이터를 망가뜨린다 |
| D11 프로토콜 번호: 브랜치 merge-base develop 값 + 1. 병합 직전 develop이 앞서면 병합 뒤 develop + 1로 다시 매긴다 | 새 명령·이벤트는 하위 호환이지만 클라이언트·서버가 같은 union을 가져야 한다 |
| D12 선행 의존: command-aliases 병합 뒤 develop에서 브랜치를 만든다. `legacyByteWidth.ts`와 명령 대기열을 바탕으로 구현한다 | 같은 바이트 폭 함수를 따로 만들면 병합 충돌이 난다. composer는 대기열 앞에 서야 하므로 대기열 구조가 확정된 뒤에 붙인다 |
| D13 문서 배치: 상세는 이 문서, `transport-protocol.md`에는 버전·이력·링크만 | `transport-protocol.md`는 이미 상한을 넘었다 |
| D14 이름 조회: `findActiveByName`(저장소 조회, 접속 여부와 무관) | 원본 `up(str[1][0])` + 파일 존재다. 이야기의 접두 일치 규칙은 오프라인 대상을 열거할 수 없어 쓰지 않는다 |
| 핸들러 형태: 동기 게이트(①②)는 반환값, ③ 이하 저장소 단계는 캐릭터별 직렬 레인(은행 레인 재사용)에서 돌려 `sendToCharacter`로 답한다 | 라우터 `CommandHandler`는 동기 반환이다. 레인이 없으면 연달아 친 `편지받기`·`편지삭제`의 조회와 삭제가 순서를 바꿔 읽기 결과가 비어 보일 수 있다 |
| OQ1 영문 이름 대소문자: 후보 [첫 ASCII 대문자화(소문자화), 원문, 소문자화]를 `$in`으로 정확 일치 조회, 이 조회는 콜레이션 인덱스를 쓰지 않는다 | 포트 생성이 대소문자를 고치지 않고 입력란 토크나이저가 ASCII를 소문자화한다. 원본 규칙만 쓰면 소문자로 저장된 `kim`을 못 찾는다. unique 인덱스는 대소문자를 구분해 콜레이션 조회는 모호해진다 |
| OQ2 상한 숫자·정확성: 스펙 값을 두고, 프로세스 안에서 받는 사람별로 차례를 세워 정확히 지킨다(#356). 트랜잭션이나 카운터 문서는 쓰지 않는다 | 서버는 단일 프로세스이고 다른 프로세스는 편지를 넣지 않는다. 트랜잭션은 개수 조회끼리의 경쟁을 막으려면 어차피 함께 고치는 문서가 필요하고, 카운터는 지우기와 어긋날 수 있다 |
| 받는 사람별 차례의 대기 수를 제한하지 않는다 | 보낸 캐릭터마다 많아야 하나라 쌓이는 수가 저절로 묶인다. 은행 레인처럼 넘칠 때 거부하면, 자리가 있는데도 보내지 못한다 |
| 읽기 한도 40통은 그대로 둔다 | 전에 넘친 편지가 남아 있을 수 있다 |
| OQ3 실시간 알림: 보내지 않는다 | 원본에 없다. 받는 사람 세션 조회·송신 경로를 보내기 흐름에 더하는 원본 밖 기능이라 후속 이슈로 둔다 |
| OQ4 확정 실패 때 초안: 버린다 | 서버가 무상태 확정이라 거부 응답과 초안을 잇는 상관 상태가 composer에 생기면 3b 갈래까지 지고 가야 한다. #62와 함께 정한다 |
| OQ5 편지를 그만두는 입력: 두지 않는다. `그만두기` 버튼만 둔다 | 원본 `postedit`는 `.`만 본다. `!!`는 게시판(`write_board`) 규칙이라 게시글에만 둔다 |
| OQ6 글쓰기와 대기열 경쟁: 허락 이벤트가 화면에 반영된 때부터 받고 그 전 줄은 명령으로 해석한다. composer 시작 때 대기열 `active`를 내려 대기 조각을 버린다 | command-aliases의 `useCommandQueue`가 `active` false에서 대기 줄·타이머를 비우고 되살리지 않는다. 대기열 API를 넓히지 않는다 |
| OQ7 이름 조회 주입 경로: `MailStore`에 `findActiveByName`을 함께 둔다. `LiveWorldWiring`에 `characterRepo`를 노출하지 않는다 | 진입 seam(`characterRepo`)을 넓히면 진입 계약과 모든 테스트 조립이 영향을 받는다. 우편 묶음 안에 두면 `mailStore`가 없는 조립에서 등록·미등록이 한 필드로 갈린다 |
| 보낸이별 상한: 받는 사람마다 5통, 받는 사람당 20통을 먼저 본다 | 한 사람이 20통을 채우면 받는 사람이 지울 때까지 아무도 보내지 못했다. 메모와 같은 값이라 규칙이 하나이고, 채우는 데 네 명이 필요하다. 한 통에 40줄까지 쓸 수 있어 긴 용건도 담긴다. 순서는 이미 나오던 거부를 바꾸지 않는다 |
| 시작 때도 두 상한을 본다 | 확정이 거부되면 쓴 글을 버린다(OQ4). 편지는 지울 때까지 남아 상한에 닿는 일이 메모보다 잦으므로 다 쓴 뒤 거부되면 손해가 크다 |
| 보낸이 이름은 송출 때 이름 금지 문자를 지우고, 남는 글자가 없으면 "누군가"로 바꾼다 | 금지 문자 규칙보다 먼저 저장된 이름이 있을 수 있다. 와이어 스키마가 한 글자 이상을 요구하므로 이름 하나 때문에 편지 목록 전체가 버려지지 않게 한다. 저장 스키마는 좁히지 않는다(#338) |
| 폭 스키마와 레인 조립은 우편·메모·게시판뿐 아니라 같은 모양을 쓰는 패거리 공지, 칭호·묘사, 다른 레인도 함께 쓴다(#386) | 같은 코드가 여러 벌이면 다음 기능이 어느 쪽을 베낄지 정해지지 않는다 |
| 폭 스키마는 금지 문자 검사를 선택 인자로 두지 않고 함수 둘로 나눈다. 배럴은 `legacyBytesSchema`만 내보낸다(#386) | 저장 쪽에서 실수로 켜면 저장된 글을 못 읽는다. 이름이 다르면 리뷰에서 보인다 |
| 우편과 메모의 저장소 클래스는 합치지 않는다(#386) | 문서 모양, 읽기 한도, 지우는 방법이 다르다. 줄어드는 코드는 적고 두 컬렉션의 변경이 서로 묶인다 |
| `createLoggedLane`은 `bank/`가 아니라 `ws/`에 둔다(#386) | 부르는 곳이 모두 `ws/`의 조립 파일이고 은행 레인은 로그를 모른다 |
| 배치 판정은 캐릭터마다 세는 번호가 아니라 배치마다 새로 만드는 토큰으로 한다(#356) | 번호를 캐릭터마다 세면 항목을 지운 뒤 다시 1이 되어 앞 조회와 겹친다. 서버 전체에서 하나로 세는 번호도 되지만, 비교만 하는 값이라 크기나 순서의 뜻이 없는 편이 읽기 쉽다 |
| 토큰은 접속이 끝날 때가 아니라 메모 전달과 편지 조회가 끝날 때 지운다(#356) | 접속 종료에 걸면 종료 흐름에 연결이 하나 더 생긴다. 조회가 끝나면 이 표가 할 일도 끝난다 |
| 표의 버튼이 지우는 것: 그 항목에 보인 편지만(#559) | 버튼을 보고 누르는 사람은 보이는 편지를 지운다고 여긴다. 읽지 않은 편지를 잃게 하지 않는다 |
| 지울 편지를 가리키는 법: id 목록(#559) | 시각이나 통수로 가르면 같은 때에 온 편지나 그 사이에 지운 편지에서 어긋난다 |
| 글로 친 `편지삭제`: 모두 지운다(#559) | 원본의 명령이다 |
| 응답하지 않는 메모 지우기의 토큰은 남겨 둔다(#356) | 조회는 30초에 끊기지만 쓰기에는 제한을 걸지 않는다(#411). 남는 것은 응답이 없는 요청의 수를 넘지 않고, 그 요청 자체가 더 큰 자원을 쓴다 |
