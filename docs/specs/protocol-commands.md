# 프로토콜 명령 목록

> 클라이언트가 서버로 보내는 명령의 기준 문서다. 명령 인자의 조각(`payloads.ts`), 세션 이벤트의 조각(`session.ts`), 명령 목록(`commands.ts`)을 담는다. 프로토콜 계약의 규칙, 전송 연결, 처리 순서는 [`transport-protocol.md`](transport-protocol.md), 서버가 보내는 이벤트는 [`protocol-events.md`](protocol-events.md)가 기준이다.

스키마 파일은 `packages/shared/src/protocol/`에 있다. [§명령 목록](#명령-목록)에 없는 명령은 맨 아래 [§다른 기준 문서가 다루는 명령](#다른-기준-문서가-다루는-명령)의 표에서 기준 문서를 찾는다. 명령의 결과 이벤트를 명령 항목에 함께 적은 곳도 있다(`chat:acted`·`chat:notice`, `forge:*`, 주기·소각·명명·기억).

## 명령 인자의 조각

**`payloads.ts`** — 명령 인자 패턴의 building block 4종이다. 무한의 명령 어휘는 인자 구조로 보면 4패턴으로 수렴한다. 이 4패턴을 독립된 `z.strictObject`로 고정해 command 봉투가 재사용한다. `target`과 `instanceId` 중 정확히 하나를 받는 명령(`combat:attack`·`talk:ask`·`world:hideItem`)이 함께 쓰는 검사 함수 `hasExactlyOneRoomTarget`·`hasOrdinalOnlyWithTarget`도 여기 있다.

| 스키마 | shape | 용도 |
|------|------|------|
| `noArgsPayloadSchema` | `{}` | (a) 무인자. 대상이나 텍스트 없이 동작만 한다(예: 둘러보기) |
| `targetOrdinalPayloadSchema` | `{ target: string(1..32), ordinal?: int(1..99) }` | (b) 대상+서수. 같은 이름의 대상이 여럿일 때 n번째를 지목한다(생략 시 첫 번째). 상한은 모듈 상수 `COMMAND_TARGET_MAX`(32)·`COMMAND_ORDINAL_MAX`(99)가 정하고, `progress:study`가 이 블록을 spread한다. `combat:attack`·`item:get`·`progress:cast`·`talk:ask`는 `target`이 선택이라 spread하지 않고 `shape.target`·`shape.ordinal`을 필드 단위로 가져와 형태·상한의 단일 출처를 지킨다 |
| `commandIdSchema` | `string(1..64)` | (4패턴 외 보조) 명령이 지목하는 개체·사람 id(`instanceId`·`characterId`). 상한은 `COMMAND_ID_MAX`(64)이고 입력 위생용이다. 완전 일치로 해석한다. 이벤트 쪽 id는 서버가 만드는 값이라 상한을 두지 않는다. 예외는 `mail:letters`의 편지 `id`다. 클라이언트가 `mail:delete`의 `letterIds`로 그대로 돌려보내므로 같은 규칙을 쓴다. 배럴이 `COMMAND_ID_MAX`·`CHAT_TEXT_MAX`·`COMMAND_TARGET_MAX`를 노출해 클라이언트 입력란의 `maxLength`가 같은 값을 쓴다 |
| `correlationIdFieldSchema` | `string(0..64)`, optional | (4패턴 외 보조) 모든 명령의 상관 키 `id`(아래 `commands.ts` 목록의 `id?: string`). 상한은 `CORRELATION_ID_MAX`(64)이고 입력 위생용이다. 서버가 뜻을 읽지 않고 되돌려 주기만 하는 값이라 빈 문자열도 받으며, 그래서 `commandIdSchema`와 따로 둔다. 새 명령의 `id`도 이 스키마를 쓴다. `correlationId.test.ts`가 `clientCommandSchema`의 모든 갈래를 열거해 강제한다. 객체 수준 검사(`refine`)가 붙은 갈래는 올바른 견본 프레임으로 다시 보며, 견본이 없는 갈래가 있으면 실패한다 |
| `targetSecondaryPayloadSchema` | `{ target: string, secondary: string }` | (c) 대상+보조대상. 두 대상을 엮는다(예: 상자에 열쇠 사용) |
| `freeTextPayloadSchema` | `{ text: string }` | (d) 자유 텍스트. 임의 문자열 한 덩어리다. 상한이 없어 이벤트(`debug:echo:result`)만 쓴다. 명령의 자유 텍스트는 필드마다 `CHAT_TEXT_MAX`(512) 같은 상한을 둔다 |

## 세션 이벤트의 조각

**`session.ts`** (T2) — 세션 계열 와이어 building block이다. `systemEvents.ts`가 `session:characterList` variant에서 재사용한다. import 방향은 systemEvents → session 단방향이라 순환이 없다. 영속 스키마(`schema/character.ts`)와 독립된 와이어 전용 스키마로 새로 만들었다(Pick이나 파생을 쓰지 않음).

| 스키마 | shape | 용도 |
|------|------|------|
| `characterSummarySchema` | `{ characterId, name, class: int, race: int, level: int }` | 캐릭터 선택 화면의 와이어 요약. 영속 `_id` 대신 `characterId`를 쓰고, persistence에는 없는 `level`을 포함 |

## 명령 목록

**`commands.ts`** — `clientCommandSchema = z.discriminatedUnion('type', [...])`. top-level `type` 리터럴로 명령을 판별하며, 각 variant는 리터럴 discriminator를 둔 `strictObject`다.

- `{ type: 'system:ready', protocolVersion: int }` — 핸드셰이크 개시. client가 아는 프로토콜 버전을 실어 첫 메시지로 보낸다.
- `{ type: 'debug:echo', text: string(min 1, max 512), id?: string }` — 진단용 echo 요청. 상한은 `CHAT_TEXT_MAX`다. 결과 이벤트와 함께 쓰는 `freeTextPayloadSchema`는 좁히지 않고 명령 쪽에만 상한을 둔다. 입력란은 해석하지 못한 줄이 상한을 넘으면 보내지 않고 거부한다([`items-equipment.md`](items-equipment.md) §텍스트 입력). `id`는 client가 응답을 짝짓는 optional 상관 키다.
- `{ type: 'session:selectCharacter', characterId: string(min 1, max 64), id?: string }` — 캐릭터 선택(T2). `characterId`(`commandIdSchema`)로 입장할 캐릭터를 지목한다.
- `{ type: 'session:createCharacter', name: string(min 1, max 256), gender: 1|2, class: int(1..8), race: int(1..8), stats: [int(3..18) × 5](합 ≤ 54), weapon: 1..5, alignment: 1|2, id?: string }` — 캐릭터를 한 번에 만든다(#547). `stats`는 [힘, 민첩, 맷집, 지식, 신앙심]이고 종족 보정을 더하기 전 값이다. `alignment`는 1이 선함, 2가 악함이다. `name`의 상한은 거친 것이고 이름의 규칙은 `checkCharacterName`이 까닭과 함께 판정한다. 정의는 `protocol/sessionCommands.ts`다.
- `{ type: 'session:deleteCharacter', characterId: string(min 1, max 64), confirm: string(min 1, max 256), id?: string }` — 캐릭터를 지운다(#547). `confirm`이 정확히 `찐짜로`인지는 서버가 본다. 다르면 형식 오류가 아니라 `error{rule_rejected}`다.
  - 만들기와 삭제는 캐릭터를 고르는 상태에서만 받는다. 결과는 [`account-character.md`](account-character.md) 「캐릭터 만들기」와 「soft-delete(자살)」이 기준이다.
- `{ type: 'chat:message', channel: 'say'|'yell'|'pose', text: string(min 1, max 512), id?: string }` — 방 채팅(E3-4, v47). `channel`이 전파 범위를 정하고(`say`·`pose`는 방, `yell`은 방과 인접 방 1홉) `text`는 발화 내용이다. 채널로 전파되는 필드라 프레임 상한과 별도로 필드 단위 길이 상한을 둔다(DoS floor). `broadcast`(잡담)는 v47에서 삭제하고 `chat:global`로 옮겼다 — 옛 경로를 남기면 레벨·비용 게이트 없는 우회로가 된다. 정의는 `protocol/chatCommands.ts`다.
  - 서버는 본문 정규화 뒤 빈 본문이면 채널별 원문(`뭘 말하고 싶으세요?`·`무슨말을 외치려구요?`·`무슨말을 표현하시려구요?`)으로, 침묵(PSILNC)이면 채널별 침묵 원문으로 `error{rule_rejected}`(`id` 반향)를 돌려준다. 거부는 은신을 풀지 않는다. 감정표현은 `chat:action`이 맡는다(아래).
- `{ type: 'chat:global', channel: 'broadcast'|'cheer', text: string(min 1, max 512), id?: string }` — 전역 채널 잡담·환호(#37, v47, 원본 `broadsend`·`broadsend2`). 레벨(20 미만, CARETAKER 미만 클래스)·침묵·체력 비용·목숨 판정은 서버 `handlers/globalChat.ts`가 하고, 거부는 `error{rule_rejected, 원문}`이 `id`를 반향한다(라이브 미등록·화자 이름 미해석은 상태를 바꾸기 전에 `error{internal}`). 비용 곡선은 `chat/globalChatCost.ts`(직전 전역 발화 뒤 경과 시간 기반, 접속 단위 `lastGlobalAt`)이며 SUB_DM 이상은 차감·목숨 판정을 면제받는다. 일일 횟수 제한은 판정하지 않는다. 통과하면 수신 거부 필드(`noBroadcast`·`noCheer`)가 켜지지 않은 라이브 접속자 전원(발화자 포함)에게 가림 없는 `chat:said`를 보내고, 비용을 뺐으면 `character:stats` 1개로 답한다. 잡담·환호는 은신을 풀지 않는다. 기준은 [`freechat-permission-seam.md`](freechat-permission-seam.md)다.
- `{ type: 'chat:tell', target: string(min 1, max 40), text: string(min 1, max 512), id?: string }` — 이야기(#37, v47, 원본 `sendman`). `target`은 접속자 이름이며 서버가 `findTellTarget`(완전 일치 우선, 없으면 등록 순서의 마지막 접두 일치, [`name-matching.md`](name-matching.md))으로 찾는다. 발신자에게 `chat:tellSent` 1개, 대상에게 `chat:told`를 보낸다. 거부(`error{rule_rejected}`)는 대상 없음·투명 대상(`누구에게 말을 전하시려구요?`), 대상의 이야기 듣기 거부(`<대상>님은 이야기 듣기 거부 상태입니다.`), 대상의 듣기거부 목록(`<대상>님은 이야기 거부중입니다.`), 빈 본문, 발신자 침묵이다(발신자 라이브 미등록·이름 미해석은 `error{internal}`). 대상에게 보내다 예외가 나면 두 캐릭터 id만 실은 로그를 남기고 대상의 `replyTo`를 바꾸지 않으며, 발신자에게는 그대로 `chat:tellSent`를 보낸다. 판정에서 난 예외는 격리하지 않는다. 은신을 풀지 않으며 자기 자신에게도 보낼 수 있다.
- `{ type: 'chat:reply', text: string(min 1, max 512), id?: string }` — 대답(#37, v47, 원본 `resend`). 연결 단위로 기억한, 마지막으로 이야기한 사람에게 답한다(`findWhoTarget` 완전 일치). 기록·대상이 없으면 `누구에게 말을 전하시려구요?`이고, 나머지 판정·응답과 송신 실패의 처리는 `chat:tell`과 같다.
- `{ type: 'chat:ignore', target?: string(min 1, max 40), id?: string }` — 듣기거부(#37, v47, 원본 `ignore`). 연결 단위 목록이라 접속이 끝나면 사라진다. `target`이 없으면 `chat:ignoreList` 1개로 목록을 돌려주고, 있으면 목록에 있으면 빼고(`removed`) 없으면 접속 중인 캐릭터를 찾아 앞에 넣는다(`added`). 접속 중이 아니거나 DM 투명이면 `그 사용자는 접속중이 아닙니다.`로 거부한다. 세션 연결이 없으면 `error{internal}`이다. 목록 크기 상한은 두지 않는다.
- `{ type: 'chat:action', action: 40개 동사 enum, target?: string(min 1, max 64), ordinal?: int(≥ 1), text?: string(min 1, max 512), id?: string }` — 감정표현(#37, v49, 원본 `action`). `chat:emote`(E3-4)는 v49에서 삭제했다. `target`은 서버가 방에서 해석할 질의이고 `text`는 동사 앞 원문(부사 원문)이다. 침묵(PSILNC)이면 `error{rule_rejected, 한마디도 할수 없습니다!}`다.
- 결과는 시점별 `chat:acted`(`actor`·`target`·`observer`, 투명 행위자·대상은 이름 null)이고, 전 서버 공지는 `chat:notice{notice: kind 판별 union}`(`arrived`·`departed`·`died`·`levelUp`·`prestige`·`statUpgrade`·`married`·`divorced`·`familyJoined`·`familyLeft`·`warDeclared`·`warCancelled`·`warAccepted`·`warLost`·`announcement`)다. 둘 다 상태 이벤트라 `correlationId`를 싣지 않는다. 판정·와이어 상세는 [`social-chat.md`](social-chat.md)가 담당한다.
  - 감정표현은 `ChannelPort`를 거치지 않고 핸들러가 방 점유자마다 `sendToRoom`으로 보낸다. 시전 의존(`deps.cast`)이 있을 때만 등록되며, 옛 `chat:emote` 프레임은 레지스트리에 없어 `unknown_type`으로 거부된다.
- `{ type: 'world:move', direction: string(min 1, max 32), id?: string }` — 이동.
  - `direction`은 방 그래프 출구 **이름**과 정확히 일치해야 하는 문자열이다. 상한 32는 입력 위생용이다(어떤 출구 이름도 이 안에 든다).
  - 방향 별칭과 단축키 해석은 클라 책임이다. 서버는 해석된 최종 문자열만 받고 `resolveExit` mode를 `directional`로 고정한다. flee/sneak/named는 와이어에 노출하지 않는다. `targetOrdinalPayloadSchema`를 재사용하지 않는 이유가 이것이다.
  - 기준은 [`live-world-foundation.md`](live-world-foundation.md)다.
- `{ type: 'progress:train', id?: string }` — 수련(오라클 `수련`, `연마`는 학습 별칭).
  - **인자가 없다.** 훈련방 여부, 클래스 일치, exp·gold 게이트를 전부 서버(`progression/train`)가 담당한다. 그래서 클라는 의도만 보내고, 대상이나 수량 같은 인자를 두지 않는다(입력 위생 부담 0).
  - `id`는 선택적인 상관 키다. 성공 통지 `progress:trained`는 상태 이벤트라 상관 키를 싣지 않는다. 거부하면 `error` 이벤트가 이 `id`를 `correlationId`로 돌려준다.
  - 기준은 [`progression.md`](progression.md)다.
- `{ type: 'progress:classChangeOpen', id?: string }` · `{ type: 'progress:classChange', id?: string }` — 직업전환(#346). 둘 다 인자가 없고 새 직업은 서버가 지금 방에서 정한다. 거부는 `error{rule_rejected}`(`correlationId` = `id`), 열기 성공은 `progress:classChangeComposing`, 확정 성공은 `progress:classChanged` → `character:stats`다. 기준은 [`growth-personal-commands.md`](growth-personal-commands.md)다.
- `{ type: 'character:showTitle', id?: string }` · `{ type: 'character:setTitle', title: string, id?: string }` · `{ type: 'character:clearTitle', id?: string }` · `{ type: 'character:setDescription', description: string, id?: string }` — 칭호·칭호삭제·묘사(#346). `title`은 원본 바이트 폭 78 이하, `description`은 `''`(지우기) 또는 폭 28 이하이고 이름 금지 문자를 막는다. 이어진 결합 문자는 막지 않고 서버가 보낼 때 셋까지만 남긴다(#304). 칭호 셋의 성공은 `character:title`이고 설정과 삭제에는 `character:stats`가 뒤따른다(#459). 묘사는 `character:described`, 칭호가 없는 삭제는 `error{rule_rejected}`(`correlationId` = `id`)다. 기준은 [`growth-personal-commands.md`](growth-personal-commands.md)다.
- `{ type: 'progress:study', target: string(min 1, max 32), ordinal?: int(min 1, max 99), id?: string }` — 비법서 연마(#120).
  - `progress:train`과 달리 **대상 인자가 있다**. 오라클이 소지품에서 이름으로 책을 지목하기 때문이다. `target`은 아이템 이름이나 별칭(`keys`)과 대조할 문자열이고, 상한 32는 입력 위생용이다(어떤 아이템 이름도 이 안에 든다).
  - `ordinal`은 같은 이름의 아이템 중 몇 번째인지를 나타낸다(`비법서 2 연마`). 아이템 id는 와이어로 받지 않는다. 클라가 남의 아이템 id를 지목할 여지 자체를 없애기 위해서다. 대상 해석은 서버가 행위자 인벤 스코프 안에서만 한다.
  - 하한 `min 1`은 오라클 파서가 서수가 없을 때 `val[1]=1`을 넣는 것과 일치한다.
  - 기준은 [`magic-progression.md`](magic-progression.md)다.
- `{ type: 'progress:teach', target: string(min 1, max 32), ordinal?: int(min 1, max 99), spell: string(min 1, max 32), id?: string }` — 같은 방 사람에게 주문 전수(#119, 오라클 `가르쳐`).
  - `target`·`ordinal`은 `targetOrdinalPayloadSchema`를 spread한다(대상 필수). `target`은 같은 방 플레이어 이름이고, 자기 이름도 받는다(자기 전수).
  - `spell`은 `progress:cast`와 공유하는 모듈 상수 `spellNameFieldSchema`(`string(1..32)`)다. 정확 일치·유일 접두 해석은 서버(`spellByName`)가 한다.
  - 원본의 인자 부족 거부(`cmnd->num < 3`)는 클라가 로컬로 하고, 서버는 형태 오류를 스키마 거부로 받는다. 결과 세 이벤트는 상태 이벤트라 상관 키를 싣지 않고, 거부 `error{rule_rejected}`가 `id`를 `correlationId`로 반향한다.
  - 기준은 [`magic-progression.md`](magic-progression.md)다.

- `{ type: 'item:get', target?: string(min 1, max 32), ordinal?: int(min 1, max 99), instanceId?: string(min 1, max 64), all?: true, id?: string }` — 방 바닥 아이템 줍기(금화 #196, 일반 아이템 #222, `모두` #224).
  - `combat:attack`과 같은 지목 문법이다. `target`·`ordinal`은 `targetOrdinalPayloadSchema.shape`에서 필드 단위로 가져오고(`target`만 optional), `instanceId`는 `commandIdSchema`다. **`target`·`instanceId`·`all` 중 정확히 하나의 형태**가 있어야 하고(`refine` `hasExactlyOneItemForm('instanceId')`), `ordinal`은 이름 지목(`target`이 있고 `all`이 아님)일 때만 허용한다(위반은 `bad_payload`). `all`과 함께 온 `target`은 `모든X`의 X(이름 필터)라 이름 지목으로 세지 않는다. `target`은 방 아이템 이름이나 별칭(`keys`)과 대조할 문자열이고, `instanceId`는 방 안 아이템을 완전 일치로 지목한다. 서버는 어느 쪽이든 행위자의 현재 방 스코프 안에서만 해석한다.
  - 스키마 위반(빈 `target` 등)은 라우터가 `bad_payload`로 거부하고 핸들러를 부르지 않는다. `id`가 64자 이하 문자열이면 같은 값을 `correlationId`로 싣는다. 게임 규칙 거부(초인의 돌·경비·실명·대상 없음·줍기 불가·`not-yet`·`overflow`·`too-heavy`·`quest-done`)는 `error{rule_rejected}`이고 `id`를 `correlationId`로 반향한다. 성공 통지(`item:gotGold`·`item:got`)는 상태 이벤트라 상관 키를 싣지 않는다. 주운 아이템을 소유 문서로 바꾸지 못한 경우(내용물이 저장 스키마 밖)는 `error{internal}`이다.
  - 금화(MONEY)는 `item:gotGold`, 일반 아이템은 `item:got` → `inventory:added`로 답한다. 무게·개수 초과는 `too-heavy`, 이미 완료한 임무 아이템은 `quest-done`, `type > 14`는 `not-yet`이다. 임무 아이템을 처음 주우면 `world:room` 앞에 `quest:completed`와 `character:stats`가 온다([`quests.md`](quests.md)). 기준은 [`items-equipment.md`](items-equipment.md) §줍기다.
  - `all`(`모두`·`모든X`)은 (임무 아이템마다) `quest:completed` → `item:gotAll` → `inventory:added`×N → (금화나 임무 아이템) `character:stats` 1회 → `world:room`으로 답한다([`protocol-events.md`](protocol-events.md)의 `모두` 응답 순서). 판정 기준은 [`items-equipment.md`](items-equipment.md) §버리기·`냥` 버리기·넣기·꺼내기·`모두`다.
- `{ type: 'item:drop', target?: string(min 1, max 32), ordinal?: int(min 1, max 99), objectId?: string(min 1, max 64), all?: true, id?: string }` — 소지품(미착용) 아이템 버리기(#224). 지목은 `item:get`과 같은 3형태다 — `objectId`(소지품 항목 id, `inventory:snapshot`의 `id`)·이름(+서수)·`all`(선택 `target` 이름 필터) 중 정확히 하나(`refine` `hasExactlyOneItemForm('objectId')`, 술어는 `item:get`·`item:put`(아이템)과 공유한다). 게이트·제물 방(RDUMPR) 판정은 전부 서버가 담당한다. 결과 `item:dropped`는 상태 이벤트라 상관 키를 싣지 않고, 거부 `error{rule_rejected}`가 `id`를 `correlationId`로 반향한다.
- `{ type: 'item:dropGold', amount: int(min 1, max Number.MAX_SAFE_INTEGER), id?: string }` — `냥` 버리기(#224). 금액만 받는다. `냥` 문자열 해석은 명령 입력란 파서(#264, `packages/client/src/commandLine/`) 몫이고 소지금 게이트는 서버가 담당한다. `id`는 상관 키(선택)다.
- `{ type: 'item:give', target, ordinal?, recipient, recipientOrdinal?, id? }`·`{ type: 'item:giveGold', amount, recipient, recipientOrdinal?, id? }` — 줘(v57). 이름은 1..32자, 서수 1..99, `amount`는 `item:dropGold`와 같은 범위다. 결과 이벤트는 `item:given`(본인)·`item:received`(받는 사람, 투명한 주는 사람은 `giverName: null`)·`item:giveObserved`(관찰자)이고 `itemName`·`amount` 중 정확히 하나를 싣는다. `item:given`만 transient 오류를 해제한다. 기준은 [`item-give.md`](item-give.md)다.
- `{ type: 'item:incinerate', target, ordinal?, id? }` — 태워·소각(v58). 이름 1..32자, 서수 1..99, 전체·id 지목 없음. 결과는 본인 `inventory:removed` → `item:incinerated{itemName, jackpot}` → `character:stats`, 관찰자 `item:incinerateObserved{actor, itemName, jackpot}`이고 `item:incinerated`만 transient 오류를 해제한다. 감정은 `info:query` action `appraise`다. 기준은 [`item-burn-appraise.md`](item-burn-appraise.md)다.
- `{ type: 'forge:open', variant: 'forge'|'newforge', id? }` · `{ type: 'forge:make', variant, kind: 1..5, material: 1..3, temper: 1..5, name, id? }` — 제련·무기만들기(#345). `forge:open`은 대장간 방 게이트(무기만들기는 방 611)만 보고 본인 `forge:composing{variant, classBarred}`로 composer `forge` 갈래를 연다. `forge:make`는 이름 규칙(괄호 없음, 원본 바이트 폭 3~20, 금지 문자 없음)을 스키마가 보고, 서버가 이름의 이어진 결합 문자를 셋까지만 남긴 뒤(#304) 방·611·금강석 직업·금화를 다시 판정한다. 성공은 본인 `inventory:added` → `character:stats` → `forge:made`, 관찰자 `forge:observed{actor}`이고 거부는 `error{rule_rejected, 원문}`이다. 기준은 [`smithy-forge.md`](smithy-forge.md)다.
- `{ type: 'item:rename', target, ordinal?, name, id? }` · `{ type: 'item:remember', target, ordinal?, id? }` — 명명·기억(#346). `item:rename`의 `name`은 원본 바이트 폭 79 이하·이름 금지 문자 없음을 스키마가 보고 빈 문자열을 허용하며(대상·OCNAME 판정 뒤 응답 없음) 공백만 있는 이름은 거부한다. 서버는 이름의 이어진 결합 문자를 셋까지만 남기고(#304), 미착용 소지품 해석, OCNAME(명명) 또는 광장·빈 돌 값 1001(기억)을 판정한다. 성공은 본인 `inventory:updated` → `item:renamed` | `item:remembered`, 관찰자 `item:renameObserved{actor}` | `item:rememberObserved{actor}`이고 거부는 `error{rule_rejected, 원문}`이다. 기준은 [`growth-personal-commands.md`](growth-personal-commands.md)다.
- `{ type: 'item:put', objectId?: string(min 1, max 64), target?: string(min 1, max 32), ordinal?: int(min 1, max 99), all?: true, containerObjectId?: string(min 1, max 64), containerInstanceId?: string(min 1, max 64), containerTarget?: string(min 1, max 32), containerOrdinal?: int(min 1, max 99), id?: string }` — 소지품 아이템을 컨테이너에 넣기(#224). 넣을 아이템은 `item:drop`과 같은 3형태다. 컨테이너는 소지품 id(`containerObjectId`)·방 바닥 id(`containerInstanceId`)·이름(`containerTarget`) 중 정확히 하나이고(`refine` `hasExactlyOneContainer`) `containerOrdinal`은 `containerTarget`이 있을 때만 허용한다. 서버가 컨테이너를 소지품 → 방 바닥 → 착용품 순으로 찾는다. 두 `refine` 위반은 라우터가 `bad_payload`로 거부한다.
- `{ type: 'item:take', target?: string(min 1, max 32), ordinal?: int(min 1, max 99), all?: true, containerObjectId?, containerInstanceId?, containerTarget?, containerOrdinal?, id?: string }` — 컨테이너에서 아이템 꺼내기(#224). 내용물은 클라이언트가 볼 수 없어 아이템 id 지목이 없고 **이름(+서수)·`all`(선택 `target` 이름 필터) 중 정확히 하나**다(`hasExactlyOneItemForm()`, id 필드 없이 호출). 컨테이너 지목은 `item:put`과 같다.
  - `item:drop`·`item:dropGold`·`item:put`·`item:take` 모두 게임 규칙 거부는 `error{rule_rejected}`이고 `id`를 `correlationId`로 반향한다. 성공 통지는 상태 이벤트라 상관 키를 싣지 않는다. 지목 필드는 `commandIdSchema`·`targetOrdinalPayloadSchema.shape`에서 필드 단위로 가져와 형태·상한의 단일 출처를 지킨다.
- `{ type: 'item:wear', objectId?: string(min 1, max 64), target?: string(min 1, max 32), ordinal?: int(min 1, max 99), all?: true, id?: string }` — 소지품(미착용) 아이템 입기(#201). 지목은 `item:drop`과 같은 3형태다 — `objectId`·이름(+서수)·`all`(`모두` 착용) 중 정확히 하나(`refine` `hasExactlyOneItemForm('objectId')`)이고, 입기에는 `모든X` 필터가 없어 `all`은 `target`과 함께 올 수 없다(`refine` `hasNoTargetWithAll`, 위반은 `bad_payload`). `ordinal`은 이름 지목일 때만 허용한다.
- `{ type: 'item:remove', objectId?: string(min 1, max 64), target?: string(min 1, max 32), ordinal?: int(min 1, max 99), all?: true, id?: string }` — 착용품 벗기(#201). `item:wear`와 같은 형태·술어이고 `objectId`는 착용품 id를 지목한다. `all`은 저주 아닌 착용품을 전부 벗긴다.
- `{ type: 'item:wield', objectId?: string(min 1, max 64), target?: string(min 1, max 32), ordinal?: int(min 1, max 99), id?: string }`·`{ type: 'item:hold', … }` — 무기 무장·아이템 쥐기(#201). `all` 키가 없어(`strictObject`가 거부한다) `모두`는 이름으로 다룬다. `objectId`·이름(+서수) 중 정확히 하나이고(`hasExactlyOneItemForm('objectId')`, `all` 미정의) 필드 구성은 두 명령이 같다.
- `{ type: 'equipment:list', id?: string }` — 착용 장비 조회(#201). 인자가 없다(`inventory:list` 선례). 착용품이 없거나 PBLIND면 `error{rule_rejected}` 1개로 거부하고(착용 없음 판정이 실명보다 앞이다), 아니면 `inventory:snapshot{reason:'equipment'}` 1개로 답한다.
  - 다섯 명령 모두 `id`는 상관 키(선택)이고 게임 규칙 거부 `error{rule_rejected}`와 저장 전 검증 실패 `error{internal}`가 `id`를 `correlationId`로 반향한다. 스키마 위반은 라우터가 `bad_payload`로 거부하고 핸들러를 부르지 않는다. 결과 이벤트 5종(`item:equipped`·`item:unequipped`·`item:burned`·`item:bounced`·`inventory:updated`)과 `inventory:snapshot`은 상태 이벤트라 상관 키가 없다. 지목 필드는 `commandIdSchema`·`targetOrdinalPayloadSchema.shape`에서 필드 단위로 가져온다. 게이트·저주·실명 판정은 전부 서버가 담당하고 거부 문구는 [`items-equipment.md`](items-equipment.md) §착용·벗기·무장·쥐기·장비 명령이 기준이다.
- `{ type: 'item:drink', objectId?: string(min 1, max 64), target?: string(min 1, max 32), ordinal?: int(min 1, max 99), id?: string }` — 물약 마시기(`마셔`·`먹어`, #205). 아이템 지목은 `objectId` 또는 `target`(+`ordinal`) 중 최대 하나이고(`refine`, `ordinal`은 `target`이 있을 때만) 생략도 받는다 — 서버가 1단계 "인자 없음" 문구로 거부한다. 주문 대상 필드가 없다(strict가 거부).
- `{ type: 'item:read' | 'item:zap', objectId?, target?, ordinal?, castTarget?: string(min 1, max 32), castOrdinal?: int(min 1, max 99), instanceId?: string(min 1, max 64), characterId?: string(min 1, max 64), id?: string }` — 두루마리 읽기(`읽어`)·막대 쓰기(`zap`)(#205). 아이템 지목은 `item:drink`와 같다. 주문 대상은 `castTarget`·`instanceId`·`characterId` 중 최대 하나이고 `castOrdinal`은 `castTarget`이 있을 때만 허용한다. 접두를 다는 것은 아이템 지목의 `target`·`ordinal`과 이름이 겹치지 않게 하려는 것이며 뜻과 상한은 `progress:cast`의 `target`·`ordinal`과 같다.
- `{ type: 'item:use', objectId?, target?, ordinal?, castTarget?, castOrdinal?, instanceId?, characterId?, all?: true, id?: string }` — 사용(`사용`, #205). 필드는 `item:read`와 같고 `all: true`(`사용 모두`)는 아이템 지목·주문 대상과 함께 올 수 없다(`refine`). 서버가 소지품 타입별로 무장·착용·쥐기·마셔·읽어·zap에 위임한다.
  - 네 명령 모두 `id`는 상관 키(선택)이고 게임 규칙 거부 `error{rule_rejected}`가 `id`를 `correlationId`로 반향한다. 결과는 상관 키 없는 상태 이벤트(`magic:cast`·`item:consumed`·`inventory:updated`·`inventory:removed` 등)다. 게이트 순서와 거부 문구는 [`items-equipment.md`](items-equipment.md) §소비 아이템 사용 명령이 기준이다.
- `{ type: 'inventory:list', id?: string }` — 소지품 조회(#222). 인자가 없다(`progress:train` 선례). `id`는 상관 키(선택)이며 거부 시 `error`가 이를 `correlationId`로 반향한다.
  - PBLIND면 `error{rule_rejected, "당신은 눈이 멀어서 아무것도 볼 수가 없습니다!"}` 1개로 거부한다. 아니면 `inventory:snapshot{reason:'list'}` 1개로 답한다. 응답은 상태 이벤트라 상관 키를 싣지 않는다.
- `{ type: 'combat:attack', target?: string(min 1, max 32), ordinal?: int(min 1, max 99), instanceId?: string(min 1, max 64), id?: string }` — 근접 공격(#121).
  - `target`·`ordinal`은 `targetOrdinalPayloadSchema.shape`에서 필드 단위로 가져와(상한 정의를 두 곳에 흩지 않는다. `target`만 optional) `progress:study`와 같은 지목 문법을 쓴다. `target`은 방 안 몬스터 이름이나 별칭과 대조할 문자열이고, `ordinal`은 같은 이름의 몬스터 중 몇 번째인지다.
  - **`target`·`instanceId` 중 정확히 하나**가 있어야 하고(`refine`), `ordinal`은 `target`이 있을 때만 허용한다(`refine`, 위반은 `ordinal` 경로의 `bad_payload`). `instanceId`는 방 안 몬스터를 완전 일치로 지목한다. 클라가 다른 방 개체를 지목할 여지를 없애기 위해 대상 해석은 서버가 행위자의 현재 방 스코프 안에서만 한다.
  - 사람을 지목하면(`target` 이름 경로) 몬스터 다음으로 사람을 찾아 PvP 게이트(안전지대·선악 동의·패거리)를 거친다. 거부는 `rule_rejected`이고 통과 결과는 `combat:pvpAttacked`·`combat:pvpReceived`·`combat:pvpObserved`다. `instanceId` 지목은 몬스터만 해석한다.
  - 기준은 [`combat.md`](combat.md)다.
- `{ type: 'combat:flee', id?: string }` — 도망(#198). 인자가 없다(`progress:train` 선례). `id`는 상관 키(선택)이며 거부 시 `error`가 이를 `correlationId`로 반향한다.
  - 출구 선택·도착 판정은 전부 서버가 담당하고 클라는 명령만 보낸다.
  - 비전투 도망은 `error{rule_rejected, "누구에게서 도망가시려구요?"}` 1개로 거부하고 `id`를 반향한다. 라이브 상태·출발 방을 해석하지 못하면 `error{internal}`이다. 굴림 실패·되돌아옴은 명령이 실행된 결과라 거부가 아니라 `combat:flee` 이벤트의 outcome이다.
  - 기준은 [`movement-rooms.md`](movement-rooms.md) §도망 경로와 [`combat.md`](combat.md) §도망 명령이다.
- `{ type: 'world:hide', id?: string }` — 숨어(#247). 인자가 없다(`progress:train` 선례). 물건 숨기기는 아래 `world:hideItem`이 맡는다. `id`는 상관 키(선택)다.
  - 대기 간격·성공률·실명 상한은 전부 서버가 판정한다. 대기 중이면 `error{rule_rejected, "N초동안 기다리세요."}`(1초면 `1초만 기다리세요.`)로 거부하고 `id`를 `correlationId`로 반향한다. 라이브 상태·방을 해석하지 못하면 `error{internal}`이며 대기를 소모하지 않는다.
  - 시도가 성공이든 실패든 대기를 소모하고 `world:hid` 1개로 답한다. 기준은 [`character-flags.md`](character-flags.md) §은신 라이브 작성자와 해제 지점이다.
- `{ type: 'world:hideItem', target?, ordinal?, instanceId?, id? }` — 방 바닥 물건 숨기기(#206, `hideItemCommands.ts`). `target`(1~32자)과 `instanceId`(1~64자) 중 하나만 싣고 `ordinal`(1~99)은 `target`과만 쓴다(strict, 줍기의 지목 필드와 같다).
  - 대기 중·못 찾음·숨길 수 없음은 `error{rule_rejected, 원문}`, 라이브 상태·방 미해석은 `error{internal}`이고 `id`를 `correlationId`로 반향한다. 굴림까지 가면 `world:itemHid`로 답하고, 물건의 표시가 바뀌었으면 `world:room`이 뒤따른다.
  - 기준은 [`movement-rooms.md`](movement-rooms.md) §물건 숨기기다.
- `{ type: 'world:search', id?: string }` · `{ type: 'world:track', id?: string }` — 검색·찾아·추적(#344, v59). 인자가 없다(strict). 대기 거부와 추적의 직업(포졸·INVINCIBLE 이상)·실명 거부는 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 굴림까지 가면 본인 `world:searched`·`world:tracked` 1개로 답한다. 기준은 [`thief-search-skills.md`](thief-search-skills.md)다.
- `{ type: 'world:peek', target, ordinal?, id? }` · `{ type: 'world:steal', target, ordinal?, victim, victimOrdinal?, id? }` — 엿봐·훔쳐(#344). `target`은 엿봐 대상·훔칠 물건 이름, `victim`은 훔칠 대상 이름이다(strict). 굴림 전 거부(직업·실명·대기·대상 없음·대상 보호·물건 없음)는 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 굴림까지 가면 본인 `world:peeked`·`world:stole`로 답한다. 기준은 [`thief-search-skills.md`](thief-search-skills.md)다.
- `{ type: 'world:recall', id?: string }` — 귀환·귀(v45, `protocol/movementCommands.ts`). 인자가 없다(strict). 원본이 인자를 읽지 않으므로 클라가 인자를 버린다. `id`는 상관 키(선택)다.
  - 전투 중(`당신은 싸우고 있는 중입니다!!`)·이미 광장(`당신은 이미 광장에 와 있습니다!`)은 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 라이브 상태·출발 방·목적지(1001)를 해석하지 못하면 `error{internal}`이다.
  - 성공은 `world:recalled` → (도력 박탈이면) `character:stats` → `world:room`(1001)이다. 방 이동은 기존 `world:presence`(`exited`·`entered`)가 알린다. 기준은 [`movement-rooms.md`](movement-rooms.md) §귀환이다.
- `{ type: 'world:prepare', id?: string }` — 경계(v45). 인자가 없다(strict). `id`는 상관 키(선택)다.
  - 이미 경계 중(`당신은 이미 함정들을 주의하고 있습니다.`)·대기 중(`N초동안 기다리세요.`, 1초면 `1초만 기다리세요.`)은 `error{rule_rejected}`이고 `id`를 반향한다. 라이브 상태·방을 해석하지 못하면 `error{internal}`이며 대기를 소모하지 않는다.
  - 성공은 `world:prepared` 1개다. 기준은 [`movement-rooms.md`](movement-rooms.md) §경계와 도착 해제다.
- `{ type: 'world:go', exit?: string, exitOrdinal?: int, id?: string }` — 가·들어가(v55). `exit`는 출구 이름 접두(max COMMAND_TARGET_MAX), `exitOrdinal`(1..99)은 `exit`가 있을 때만 허용한다. 결과·거부는 `world:move`와 같다. 기준은 [`movement-rooms.md`](movement-rooms.md) §가·들어가다.
- `{ type: 'world:push', target?: string(max COMMAND_TARGET_MAX), ordinal?, id?: string }` — 눌러·밀어(v45). `target`·`ordinal`은 `targetOrdinalPayloadSchema.shape`에서 가져오고(`target`만 optional), `ordinal`(1..99)은 `target`이 있을 때만 허용한다(`refine`, 위반은 `ordinal` 경로의 `bad_payload`).
  - `target` 생략이 원본 "인자 없음"이다. 서버가 `무얼 누릅니까?`로 거부한다(빈 문자열 지목 대신 생략을 쓴다). 클라는 서수가 와이어 범위 밖이면 `그같은 물건이 없습니다.`로 로컬 거부한다.
  - 도달 가능한 결과는 거부뿐이라 성공 이벤트가 없다 — 미해석 `그같은 물건이 없습니다.`, 조합 자물쇠가 아닌 물건 `무얼 하려고 하는데요?.`(모두 `error{rule_rejected}`, `id` 반향). SP_COMBO 물건은 조합 자물쇠 미이식이라 `error{internal}`이다. 기준은 [`movement-rooms.md`](movement-rooms.md) §눌러다.
- `{ type: 'world:door', action: 'open'|'close'|'lock'|'unlock'|'pick', exit: string(max COMMAND_TARGET_MAX), exitOrdinal?, key?: string(max COMMAND_TARGET_MAX), keyOrdinal?, id?: string }` — 문 명령 열어·닫아·잠궈·풀어·따(#272). 다섯 명령이 출구 지목 형태를 공유해 variant 하나에 `action`으로 가른다. `exit`는 출구 이름 **접두**다(`world:move`의 정확 일치와 다르다).
  - `exit`·`key`는 빈 문자열을 허용한다. 인자가 모자라면 서버가 명령별 원문("무엇을 열고 싶으세요?"·"뭘 가지고 열려구요?" 등)으로 거부한다. 서수는 1..99다.
  - `refine` 두 개가 "`keyOrdinal`은 `key`가 있을 때만"과 "`key`·`keyOrdinal`은 `lock`·`unlock`에서만"을 강제한다.
  - 거부는 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 결과는 상관 키 없는 상태 이벤트(`world:doorResult`)다. 기준은 [`door-commands.md`](door-commands.md)다.
- `{ type: 'item:shop', action: 'list'|'buy'|'sell'|'value'|'repair', target?: string(max COMMAND_TARGET_MAX), ordinal?, objectId?: string(1~64자), id?: string }` — 방 상점 명령 품목·사·팔아·가치(가격)·수리(#203). 다섯 명령이 물건 지목 형태를 공유해 variant 하나에 `action`으로 가른다(`world:door` 선례). action 목록은 `shopActionSchema` 하나가 명령과 이벤트에 공통이다.
  - 서수는 1..99이고 `target`이 있을 때만 허용한다(`refine`). 인자가 비면 서버가 명령별 원문("무엇을 사시려구요?" 등)으로 거부한다. list는 `target`을 무시한다.
  - `objectId`는 본인 소지품 항목의 id다(#559). `refine` 두 개가 "`target`·`ordinal`과 함께 싣지 못한다"와 "`sell`·`value`·`repair`에서만"을 강제한다.
  - 거부는 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 결과는 상관 키 없는 상태 이벤트다. 기준은 [`shop-commands.md`](shop-commands.md)다.
- `{ type: 'item:merchant', action: 'list'|'buy', merchant?: string(max COMMAND_TARGET_MAX), merchantOrdinal?: int(min 1, max 99), target?: string(max COMMAND_TARGET_MAX), ordinal?: int(min 1, max 99), id?: string }` — 몬스터 상점 명령 선택·구입(#277, 오라클 `command10.c`). 몬스터 지목·매진 칸·문구가 방 상점과 달라 `item:shop`을 넓히지 않고 별도 variant로 두며, action 목록은 `merchantActionSchema` 하나가 명령과 서버 판정 표에 공통이다. `merchant`는 몬스터 이름, `target`은 물건 이름이다.
  - `merchantOrdinal`은 `merchant`가 있을 때만, `ordinal`은 `target`이 있을 때만 허용한다(`refine` 둘). 인자가 비면 서버가 명령별 원문("누구의 물건을 봅니까?"·"무엇을 구입하시려구요?"·"사용법: <괴물이름> <물건> 구입")으로 거부한다. list는 `target`·`ordinal`을 무시한다.
  - 거부는 금화 부족을 포함해 모두 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 결과는 상관 키 없는 상태 이벤트다. 기준은 [`shop-commands.md`](shop-commands.md)다.
- `{ type: 'item:bank', id?: string } & ({ action: 'balance' } | { action: 'deposit'|'withdraw', amount?: int(1..MAX_SAFE_INTEGER), all?: true } | { action: 'list' } | { action: 'store', target, ordinal? } | { action: 'store', all: true, target? } | { action: 'retrieve', target?, ordinal? } | { action: 'retrieve', all: true, target? })` — 은행 명령 잔액·입금·출금·보관물·받아(#275, 오라클 `bank.c`, `bankCommands.ts`). action 판별 유니온이다. `amount`와 `all`은 함께 올 수 없고(`refine`), `target`은 `COMMAND_TARGET_MAX` 상한, 서수는 1..99이며 `target`이 있을 때만 허용한다. `all`의 `target`은 `모든X`의 X다. 계좌 id는 싣지 않는다 — 서버가 행위자의 owner 조회로 정한다([`bank-items.md`](bank-items.md)).
- `{ type: 'info:query', action: 'compare'|'status', target: string(max COMMAND_TARGET_MAX), ordinal?: int(min 1, max 99), id?: string }` / `{ type: 'info:query', action: 'time', id?: string }` — 정보 명령 비교·상태·시간(#202 첫 하위 토픽, 원본 `obj_compare`·`enemy_status`·`prt_time`). `action` 판별 유니온 하나에 variant를 둔다(상점 선례). 이후 정보 하위 토픽(봐·누구)은 action만 늘린다.
  - `{ type: 'info:query', action: 'look', target: string(max COMMAND_TARGET_MAX), ordinal?: int(min 1, max 99), id?: string }` — 봐(#202 둘째 하위 토픽, 원본 `look`, command2.c:34). compare·status와 같은 `infoTargetShape`를 쓴다. 빈 `target`은 **인자 없는 봐**(현재 방 표시)이며 거부가 아니다.
  - `{ type: 'info:query', action: 'who', long: boolean, id?: string }` / `{ type: 'info:query', action: 'whois', target: string(max CHARACTER_NAME_MAX), id?: string }` — 누구·사용자검색(#202 셋째 하위 토픽, v39, 원본 `who`·`whois`). whois는 서수가 없고 빈 `target`은 서버가 "누구를 검색하시려구요?"로 거부한다.
  - compare·status의 `target`은 **빈 문자열을 허용**한다. 인자를 생략하면 클라이언트가 `target: ''`을 보내고 서버가 원문("무엇을 비교하시려고요?"·"누구의 상태를 보시겠습니까?")으로 거부한다(`world:door` 빈 출구 선례). 서수는 1..99다.
  - time은 `strictObject`라 `target`·`ordinal`이 오면 라우터가 `bad_payload`로 거부한다.
  - who·whois도 `strictObject`다. who의 `long`은 입력 인자가 정확히 `l` 하나일 때 true다. whois의 `target`은 빈 문자열을 허용하고(서버가 "누구를 검색하시려구요?"로 거부) 상한은 지목 상한(32)이 아니라 캐릭터 이름 상한 40이며 서수는 받지 않는다.
  - `{ type: 'info:query', action: 'health'|'info', id?: string }` — 건강·점수·정보(#349, v56, 원본 `health`·`info`). `strictObject`이고 인자를 싣지 않는다. 건강만 실명이면 "당신은 눈이 멀어 있습니다!"로 거부한다.
  - `{ type: 'info:query', action: 'help', topic: string(max COMMAND_TARGET_MAX), handler: string(1..COMMAND_TARGET_MAX)|null, id?: string }` / `{ type: 'info:query', action: 'welcome', id?: string }` — 도움말·환영(#347, 원본 `help`·`welcome`). 둘 다 `strictObject`이고 결과는 `info:result{action:'help'|'welcome', lines: string[≤200]}`이다. 상세는 [`help-welcome.md`](help-welcome.md)가 담당한다.
  - 거부는 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 결과 `info:result`는 상관 키 없는 상태 이벤트다. 기준은 [`info-commands.md`](info-commands.md)다.
- `{ type: 'combat:upDmg', id?: string }` — 잠력격발(#249, 원본 `up_dmg`). 인자가 없다(`progress:train` 선례). `id`는 상관 키(선택)다. 네임스페이스는 효과가 맨손 피해·다중공격과 체력·도력에 걸리므로 `combat`이다.
  - 자격(무적 이상)·사용 중·대기·성공률 판정은 전부 서버가 한다. 클래스 미달은 `error{rule_rejected, "무적만 사용할 수 있는 기술입니다."}`, 사용 중은 `"당신은 지금 잠력격발을 사용중입니다."`, 대기 중은 `"N분 NN초 기다리세요."`로 거부하고 `id`를 `correlationId`로 반향한다. 거부는 대기를 소모하지 않고 굴리지 않는다. 라이브 상태·방을 해석하지 못하거나 전투상태 재조립이 실패하면 `error{internal}`이다.
  - 굴림까지 간 시도는 성공이든 실패든 `combat:upDmgResult` 1개로 답한다(성공은 `character:stats`가 뒤따른다). 기준은 [`combat.md`](combat.md)·[`character-flags.md`](character-flags.md)다.
- `{ type: 'skill:melee', skill: 'backstab'|'circle'|'bash'|'kick', target: string, ordinal?: int, id?: string }` — 직업 전투 기술 네 개(기습·교란·맹공·차기, v51, `protocol/skillCommands.ts`). 몬스터·같은 방 사람을 이름으로 지목한다. 판정·대기·문구 상세는 [`class-skills.md`](class-skills.md)가 담당하고 거부는 `error{rule_rejected, 원문}`(`id` 반향)이다.
- `{ type: 'skill:turnCooldown', skill: 'magic_stop'|'poison_mon'|'turn'|'absorb', target: string, ordinal?: int, id?: string }` — 직업 대기 공유 기술 네 개(혈도봉쇄·독살포·방혼술·흡성대법, v53). 몬스터만 지목하고 상세·거부는 [`class-skills.md`](class-skills.md)가 담당한다.
- `{ type: 'skill:selfBuff', skill: 'haste'|'pray'|'power'|'accurate'|'meditate', id?: string }` — 직업 자기 강화 기술 다섯 개(활보법·신원법·기공집결·살기충전·참선, v48, `protocol/skillCommands.ts`). 인자 없는 시간제 자기 효과이고 판정·효과·와이어 상세는 [`class-skills.md`](class-skills.md)가 담당한다. 거부는 `error{rule_rejected, 원문}`이고 `id`를 반향한다.
- `{ type: 'character:setOption', option?: 'wimpy'|'familyRecall'|'manualAttack'|'tells'|'broadcast'|'cheer', value?: int(−2147483648..2147483647), id?: string }` — 설정(#198, 원본 `설정 <키>`; #206이 키를 넓히고 `option`을 생략 가능하게 했고, #37이 수신 거부 키 `tells`·`broadcast`·`cheer`를 더했다). `option`은 `optionKeySchema`(`z.enum(['wimpy', 'familyRecall', 'manualAttack', 'tells', 'broadcast', 'cheer'])`)다. `value`는 `wimpy`에만 허용한다(`refine`, 위반은 `value` 경로의 `bad_payload`).
  - **`option` 생략 = 설정 목록 요청**이다(원본 `설정` 무인자·미지정 키). 서버는 상태를 바꾸지 않고(확정·마킹 없음) `character:options` 1개만 돌려준다.
  - `value` 생략은 원본 인자 없음(`val[1] = 1`)이다. 범위는 원본 인자인 C `long`(32비트)이고 그 밖·비정수는 `bad_payload`다. 해석(1·생략 → 10, 하위 16비트 부호 잘림, 최소 2)은 서버 `resolveWimpyThreshold`(`character/wimpyThreshold.ts`)가 한다.
  - `wimpy`: PWIMPY를 켜고 해석한 임계값을 `wimpy{threshold}`에 저장한 뒤 `character:options` 1개로 답한다. `familyRecall`: 패거리원(`family != null`)이면 `familyRecall = true`로 확정하고 `[character:optionSet{familyRecall, set}, character:options]`(순서 고정)로, 아니면 확정 없이 `[optionSet{familyRecall, notInFamily}, options]`로 답한다. `manualAttack`: 상태가 없어 확정 없이 `[optionSet{manualAttack, set}, options]`로 답한다.
  - **수신 거부 키(#37)**: `tells`(이야기듣기, PIGNOR)·`broadcast`(잡담듣기, PNOBRD)·`cheer`(환호듣기, PNOBR2)는 원본 `set()`처럼 **토글**이다 — 설정할 때마다 해당 거부 필드(`noTells`·`noBroadcast`·`noCheer`)가 켜지고 꺼지기를 반복한다. 확정은 라이브 `register` 뒤 마킹 1회(write-behind)이고, `[character:options]` 1개로 답한다(`optionSet`은 없다). 기준은 [`character-flags.md`](character-flags.md)다.
  - 라이브 상태를 해석하지 못하면 `error{internal}`이고 `id`를 `correlationId`로 반향한다. 저장한 값은 전투상태 재조립 없이 다음 판정부터 쓰인다.
  - 클라는 명령 입력란의 해석으로만 보낸다. 설정의 표, `설정` 버튼, 추천도 같은 글을 이 경로로 넘긴다([`transport-shell.md`](transport-shell.md#로그-안의-표)). 입력란(`commandLine/interpretAccountCommand.ts`)은 `설정`·`색 설정`(미지정 키)을 키 없는 목록 요청으로, `도망수치 30 설정`·`패거리귀환 설정`·`수동공격 설정`·`이야기듣기 설정`·`잡담듣기 설정`·`환호듣기 설정`을 키별 명령으로 보낸다. 도망수치 값은 첫 인자의 서수이고 `1`(숫자 없음 포함)이면 `value`를 생략하며 int32 밖은 `정수를 입력하세요.`로 로컬 거부한다.
- `{ type: 'character:clearOption', option: 'wimpy'|'familyRecall'|'manualAttack'|'tells'|'broadcast', id?: string }` — 해제(#198, 원본 `해제 <키>`). 인자를 받지 않는다(`value`가 있으면 `bad_payload`). `option`은 필수다. 해제 키는 `clearableOptionKeySchema = optionKeySchema.exclude(['cheer'])`다 — 원본 `clear()`에 환호듣기거부 갈래가 없어 `cheer`는 `bad_payload`로 거부한다(#37). 수신 거부 키 해제(`tells`·`broadcast`)는 해당 거부 필드에 `false`를 대입한다.
  - `wimpy`는 PWIMPY를 끄고(`wimpy = null`), `familyRecall`은 `familyRecall = false`를 대입해(키를 지우지 않는다) 확정한다. `manualAttack`은 상태가 없어 확정하지 않는다. 모두 `character:optionCleared` 1개로 답한다. 원본 `clear()`처럼 이전 상태를 보지 않아 이미 꺼져 있어도 같은 결과다. 라이브 상태를 해석하지 못하면 `error{internal}`이다.
  - 무인자 `해제`와 해제 키 밖의 키(`색 해제`, 해제 키가 없는 `환호듣기거부` 포함)는 상태를 보지 않는 고정 문구라 클라가 **송신 없이 로컬 거부**한다. 무인자는 `[해제 도움말]이라고 치시면 모든 설정사항들을 볼 수 있습니다.`, 미지정 키는 `잘못 지정되었습니다.`다.
  - 기준은 [`character-flags.md`](character-flags.md)·[`combat.md`](combat.md) §자동 도주다.
- `{ type: 'session:quit', id?: string }` — 끝(#206, 원본 `끝`). 인자가 없다(`strictObject`). 방 안 몬스터와 싸우는 중이고 `now < nextAttackAt + 20`이면 `error{rule_rejected, '<N>초동안 기다리세요.'}`(남은 초 올림, 1초는 `1초만 기다리세요.`)로 거부하고 `id`를 `correlationId`로 반향한다. 라이브 엔트리·방을 해석하지 못하면 `error{internal}`이다. 통과하면 `[session:farewell]`만 돌려주고(핸들러는 상태를 바꾸지 않는다), plugin이 송신 뒤 `resolveDisconnect(binding, 'quit')`로 세션을 종결한다([`session-lifecycle.md`](session-lifecycle.md) §끝 명령 종결).
- `{ type: 'character:save', id?: string }` — 저장(#206, 원본 `저장`). 인자가 없다(`strictObject`). 전투상태 hp·mp를 얹은 라이브 문서(하한 0 클램프)를 register·`markCharacterDirty` 1회로 확정하고 `[character:saved]`로 답한다(동기 `saveNow`는 쓰지 않아 다른 상태와 같은 write-behind 주기로 영속된다). 라이브 엔트리를 해석하지 못하면 `error{internal}`이고 마킹하지 않는다.
- 클라 로컬 거부: `암호`·`목매달기`는 와이어 명령이 없고 송신하지 않는다. 각각 `암호가 변경되지 않았습니다. 암호는 로그인 계정에서 바꾸십시요.`, `삭제되지 않았습니다. 캐릭터 삭제는 캐릭터 선택 화면에서 하십시요.`로 로컬 거부한다([`account-character.md`](account-character.md)).
- `{ type: 'alias:list', purpose: 'show'|'sync', id? }`·`{ type: 'alias:define', name, body, id? }`·`{ type: 'alias:delete', name, id? }` — 줄임말 목록·정의·삭제(#206, v50, `protocol/aliasCommands.ts`). 성공은 표 전체를 싣는 `alias:table` 이벤트 하나이고, 중복·70바이트·50개·삭제 대상 없음은 `error{rule_rejected, 원문}`이다. 입력란의 `줄임말`·`줄`은 `interpretAliasCommand`가 해석하고, 이름이 줄임말인 입력란 줄은 클라이언트가 펼쳐 조각마다 기존 해석으로 보낸다. 판정·치환·실행 간격은 [`command-aliases.md`](command-aliases.md)가 담당한다.
- `{ type: 'progress:cast', spell: string(min 1, max 32), target?: string(min 1, max 32), ordinal?: int(min 1, max 99), instanceId?: string(min 1, max 64), characterId?: string(min 1, max 64), id?: string }` — 공격 주문 시전(#122)과 지원 주문(회복·치유 8종과 축지법·저주해소) 시전(#228, #405). 명령 형태는 같고 서버가 주문 종류로 경로를 가른다. 지원 주문의 `target`은 같은 방 플레이어 이름이다.
  - `spell`은 주문명(완전 일치 또는 유일 접두)이며 해석은 서버가 한다. `targetOrdinalPayloadSchema`를 통째로 spread하지 않고(그 블록의 `target`은 필수라 대상 생략과 충돌한다) 필드 단위로 가져와 형태·상한의 단일 출처를 지키되 `target`만 optional로 둔다.
  - **대상 필드 `target`·`instanceId`·`characterId`는 최대 하나**다(`refine`). `instanceId`는 방 안 몬스터, `characterId`는 방 안 사람을 완전 일치로 지목한다. 셋 다 없으면 대상 생략이고, 의미는 주문별 대상 생략 규칙이다(공격 주문·single은 자기대상 등 — [`magic.md`](magic.md) §플레이어 시전).
  - **`ordinal`은 `target`이 있을 때만 허용한다**(`refine`, 위반은 `ordinal` 경로의 `bad_payload`).
  - 사전 게이트 ①~⑧·대상 거부는 `error{rule_rejected}`이고 `id`를 `correlationId`로 반향한다. 성공 통지(`magic:cast`)는 상태 이벤트라 상관 키를 싣지 않는다. 라이브 상태·방을 해석하지 못하면 `error{internal}`이다.
  - 기준은 [`magic.md`](magic.md) §플레이어 시전이다.

## 다른 기준 문서가 다루는 명령

`board:*`처럼 적은 이름은 그 접두사로 시작하는 명령 전부를 뜻한다.

| 이름 | 기준 문서 |
|---|---|
| `admin:run` | [`admin-commands.md`](admin-commands.md) |
| `board:*` | [`bulletin-boards.md`](bulletin-boards.md) |
| `family:*` | [`family-guild.md`](family-guild.md) |
| `finger:*` | [`user-finger.md`](user-finger.md) |
| `group:*` | [`follow-group.md`](follow-group.md) |
| `house:*` | [`private-house.md`](private-house.md) |
| `item:trade` | [`item-trade.md`](item-trade.md) |
| `mail:*` | [`mail.md`](mail.md) |
| `map:view` | [`region-map.md`](region-map.md) |
| `marriage:*` | [`marriage.md`](marriage.md) |
| `memo:*`·`progress:statUpgrade` | [`growth-personal-commands.md`](growth-personal-commands.md) |
| `talk:*`(`talk:ask`의 지목은 `combat:attack`처럼 `target`(+`ordinal`)과 `instanceId` 중 정확히 하나) | [`monster-talk.md`](monster-talk.md) |
| `vote:*` | [`vote-ballot.md`](vote-ballot.md) |
