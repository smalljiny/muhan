# 프로토콜 이벤트 목록

> 서버가 클라이언트로 보내는 이벤트의 기준 문서다. 이벤트 목록(`events.ts`)과 소켓별 응답 순서, 오류 코드를 담는다. 프로토콜 계약의 규칙, 전송 연결, 처리 순서는 [`transport-protocol.md`](transport-protocol.md), 클라이언트가 보내는 명령은 [`protocol-commands.md`](protocol-commands.md)가 기준이다.

스키마 파일은 `packages/shared/src/protocol/`에 있다. `chat:acted`·`chat:notice`, `forge:*`, 주기·소각·명명·기억의 결과 이벤트는 [`protocol-commands.md`](protocol-commands.md)의 명령 항목에 함께 적혀 있다. [§이벤트 목록](#이벤트-목록)에 없는 이벤트는 [§다른 기준 문서가 다루는 이벤트](#다른-기준-문서가-다루는-이벤트)의 표에서 기준 문서를 찾는다. "전투 탭 대상"의 뜻은 [`transport-protocol.md`](transport-protocol.md) §프로토콜 계약에 있다.

## 이벤트 목록

**`events.ts`** — `serverEventSchema = z.discriminatedUnion('type', [...])`의 합집합 등록과 재수출만 둔다. 초기 이벤트의 정의는 영역별로 `systemEvents.ts`(`system:*`·`debug:echo:result`·`error`·`session:*`), `worldEvents.ts`(`world:room`·`world:presence`·은신·투명 해제. 나중에 더한 `world:wandered`도 여기 있다), `progressEvents.ts`(`progress:*`·`character:stats`), `combatEvents.ts`(`combat:*`), `inventoryEvents.ts`(`item:gotGold`·`item:got`·`inventory:snapshot`·`inventory:added`)에 있다. 같은 접두사라도 나중에 더한 이벤트(`session:farewell`·`combat:pvp*`·`progress:classChange*`·`progress:statUpgraded` 등)는 각자의 파일에 있다. `errorCodeSchema`는 `systemEvents.ts`에 정의하고 `events.ts`가 다시 export한다. `magic:*` 이벤트 스키마(`magic:cast`·`magic:observed`·`magic:received`·`magic:debuffObserved`·`magic:buffReceived`·`magic:buffObserved`와 효과 종류 스키마)는 800줄 한도 때문에 `magicEvents.ts`에 두고 `events.ts`가 합친다. PvP 주문·디버프 이벤트 3종(`magic:pvpReceived`·`magic:pvpObserved`·`magic:debuffReceived`)은 `pvpMagicEvents.ts`에 두고 `events.ts`는 import와 유니온 세 줄만 더한다(`pvpEvents.ts` 선례).

- `{ type: 'system:hello', protocolVersion: int }` — 연결 직후 서버가 자기 버전을 push한다.
- `{ type: 'system:reload', reason: string(min 1) }` — 버전이 맞지 않을 때 재연결과 재동기를 지시한다. `reason`은 사람이 읽는 사유다.
- `{ type: 'debug:echo:result', text: string(min 1), correlationId?: string }` — echo 응답. `correlationId`는 요청 `id`와 짝을 맞추는 상관 키다.
- `{ type: 'error', code: ErrorCode, message: string(min 1), correlationId?: string }` — 오류 통지. `code`는 기계가 읽고 `message`는 사람이 읽는다.
- `{ type: 'session:nameRejected', reason: 'empty'|'too_long'|'forbidden_char'|'space'|'stacked_marks'|'taken', correlationId?: string }` — 만들려는 이름을 쓸 수 없다(#547). `taken`만 저장소를 봐야 알고 나머지는 `checkCharacterName`이 판정한다. `correlationId`는 만들기 명령의 `id`다.
- `{ type: 'session:characterList', characters: CharacterSummary[] }` — 캐릭터 선택 화면에 보낼 와이어 전용 요약 배열(T2).
- `{ type: 'session:entered', characterId: string(min 1) }` — 지목한 캐릭터로 월드에 입장했음을 확정하는 통지(T2).
- `{ type: 'world:room', roomId: int(min 0), exits: string[], exitPlaces: (string | null)[], name: string, longDesc: string, occupants: {characterId: string(min 1), name: string(min 1)}[], items: {instanceId: string(min 1), name: string}[], creatures: {instanceId: string(min 1), name: string, level: int(min 0), unkillable: boolean}[], trainingClass: int(1~8) | null, services: ('shop' | 'bank' | 'post' | 'board' | 'pawn' | 'repair')[], refresh?: true, obscured?: 'dark' | 'blind' }` — 방 상태 스냅샷. 입장이나 이동에 성공하면 본인에게 1회 보낸다. 방의 몬스터가 죽으면(tick 라운드, 플레이어 공격) 그 방의 점유자에게 갱신된 스냅샷을 보낸다(공격 명령에서는 공격자 외 점유자에게, 공격자는 핸들러 반환으로 받는다). 월드 틱(배회 몬스터 등장·wander-out·scavenge)이 방을 바꾸면 그 방 점유자 전원에게 `refresh: true`를 단 스냅샷을 보낸다([`creature-spawn.md`](creature-spawn.md)). `refresh`는 플레이어 조작의 결과가 아닌 같은 방 갱신이라는 표지이며, 다른 경로는 싣지 않는다. `refresh`를 뺀 필드 묶음은 `protocol/roomView.ts`의 공용 `roomViewShape`로, 봐 방 결과(`info:result{action:'look', kind:'room'}.view`)와 같다(v38).
  - `creatures[].unkillable`(v93, #557)은 해칠 수 없는 대상인지다. 몬스터의 `MUNKIL` 비트로 정하며 보는 사람과 상관없이 같다. 봐 방 결과의 `view.creatures`에도 같은 필드가 있다.
  - `trainingClass`(v93, #560)는 수련장의 직업이다. 방에 `RTRAIN` 비트가 있으면 직업 비트로 정한 1~8, 없으면 `null`이다. 보는 사람과 상관없이 같지만 가려진 방에서는 `null`이다. 봐 방 결과의 `view`에도 같은 필드가 있다.
  - `services`(v98, #559)는 그 방에서 쓸 수 있는 시설의 목록이다. 방에 `RSHOPP` 비트가 있으면 `shop`, `RBANK`는 `bank`, `RPOSTO`는 `post`, `RPAWNS`는 `pawn`, `RREPAI`는 `repair`다. `board`(v99, #559)는 방 플래그가 아니라 방 바닥의 물건으로 정하며, 보는 사람이 그 방에서 `게시판` 명령을 쓰면 통과할 때만 있다([`bulletin-boards.md`](bulletin-boards.md)). `shop`, `bank`, `post`, `board`, `pawn`, `repair`의 차례로 싣고 거듭 싣지 않는다. 없으면 빈 배열이다. 차례와 중복은 서버가 지키고 스키마로 검사하지 않는다. 방의 게시판이 투명한 것뿐이면 `board`는 투명체를 감지하는 사람에게만 있고, 나머지는 보는 사람과 상관없이 같다. 가려진 방에서는 빈 배열이다. 게시판 물건의 이름과 id는 싣지 않는다. 봐 방 결과의 `view`에도 같은 필드가 있다.
  - `obscured`(v43, #129)는 관찰자가 어둠(`'dark'`)이나 실명(`'blind'`)으로 방을 볼 수 없다는 표지다. **있으면 `name`·`longDesc`는 빈 문자열, `exits`·`exitPlaces`·`occupants`·`items`·`creatures`·`services`는 빈 배열, `trainingClass`는 `null`이다**(`roomId`만 남는다). 이 불변식은 서버의 가려진 뷰 생성 함수 하나가 보장하고 스키마 refine은 두지 않는다. 클라이언트는 원문 문구(blind면 "당신은 눈이 멀어 아무것도 볼 수 없습니다."와 "너무 어두워서 볼 수가 없습니다." 두 줄, dark면 둘째 줄)만 그린다. 판정은 [`world-view.md`](world-view.md) §광원·실명 게이트를 따른다.
  - `exits`는 출구 **이름** 목록이다(인덱스가 아니며, `world:move.direction`과 같은 어휘). 문 상태(`XLOCKD`/`XCLOSD`)를 노출하지 않도록 `z.array(z.string())`을 유지한다. 잠긴 문은 이동을 시도했을 때 `error{rule_rejected}`로 답한다.
  - `exitPlaces`(v91, #551)는 출구마다 가는 곳의 이름이다. `exits`와 길이와 순서가 같고, 길이가 다르면 스키마가 거부한다. 수신자가 아는 방이면 이름(이름이 빈 방은 빈 문자열), 모르면 `null`이다. 방 번호는 싣지 않는다. 아는 방의 뜻과 가림 규칙은 [`region-map.md`](region-map.md)가 기준이다.
  - `name`·`longDesc`는 빈 문자열도 유효하다(각각 97방·433방). 그래서 `.min(1)`을 걸지 않고, 표시 fallback은 클라이언트가 맡는다.
  - `occupants`는 **본인을 포함**하며, 본인을 빼는 것은 클라이언트 책임이다. 수신자마다 다른 페이로드를 만들면 방 단위 fan-out 캐시를 쓸 수 없기 때문이다.
  - `shortDesc`는 싣지 않는다(2341방 중 2327방이 빈 문자열).
  - 서버가 싣는 목록은 오라클 방 표시 규칙으로 걸러진 것이다. 점유자는 수신자(관찰자)에게 은신이거나 투명인 사람을 뺀다. 수신자가 PDINVI(은둔감지)이면 투명 점유자와 MINVIS 몬스터·OINVIS 아이템·XINVIS 출구도 싣는다. 그래서 같은 방이어도 수신자마다 페이로드가 다르다. [`movement-rooms.md`](movement-rooms.md) §방 표시 가시성 필터를 참조한다. 기준은 [`live-world-foundation.md`](live-world-foundation.md)다.
- `{ type: 'world:presence', roomId: int(min 0), subject: {kind: 'player', characterId: string(min 1), name: string(min 1)}, change: ... }` — 방 입·퇴장 델타. 같은 방의 **다른** 점유자가 들어오거나 나갈 때 그 방에 남은(또는 도착 시점에 있는) 수신자에게 보낸다. `roomId`는 통지가 일어난 방이다.
  - `change`는 `change` 키로 판별하는 유니온이다: `moved-out`(이동 퇴장, `direction: string(min 1)`·`fled: boolean` 필수) · `moved-in`(이동 도착) · `entered`(접속 진입) · `exited`(세션 종료) · `concealed`(은신 시작, v20) · `revealed`(은신 해제, v20). `moved-out`·`moved-in`·`entered`는 `announce: boolean`을 싣고, `exited`·`concealed`·`revealed`는 `announce: false` 리터럴만 허용한다(원본이 접속 종료·은신 전이를 알리지 않는다). 방향 필수·무음 규칙은 `refine` 없이 strict 판별 유니온이 파싱 단계에서 강제하므로, 다른 변화에 `direction`이 붙으면 거부된다.
  - `concealed`·`revealed`는 같은 방의 은신 전이로 점유자 목록만 바꾼다. 같은 방 점유자가 숨어에 성공하면 `concealed`(목록에서 제거), 숨어 실패·해제 지점 명령·이동 은신 실패로 다시 보이게 되면 `revealed`(목록에 추가, 이미 있으면 멱등)다. 주체 본인에게는 보내지 않는다. arrived 성격(목록에 추가)은 `moved-in`·`entered`·`revealed`, departed 성격(목록에서 제거)은 `moved-out`·`exited`·`concealed`다.
  - **수신자별 전달 판정**(#247, #229): 이벤트가 `subject`를 싣고 클라가 `announce`와 무관하게 목록에 넣으므로 목록에 없어야 할 사람의 이벤트는 그 수신자에게 보내지 않는다. 판정은 방 뷰의 점유자 목록과 같은 `occupantVisibility` 함수이며 주체(숨은 사람·투명한 사람)와 수신자의 합성 flags로 수신자마다 한다. 투명은 PINVIS이고 수신자에게 PDINVI(은둔감지)가 없을 때다. 본인은 항상 보인다.

    | `change` | 그 수신자에게 보내지 않는 조건 |
    |----------|----------------------------|
    | `moved-in`·`entered`·`exited` | 주체가 은신(PHIDDN)이거나 수신자에게 투명 |
    | `moved-out` | 주체가 수신자에게 투명(은신은 원본대로 보낸다) |
    | `concealed` | audience `all`(숨어 성공)이면 주체가 수신자에게 투명. audience `invisibleTo`(은둔법 적용)면 수신자가 PDINVI이거나 주체가 은신 |
    | `revealed` | audience `all`(은신 해제)이면 주체가 수신자에게 투명. audience `invisibleTo`(투명 해제)면 수신자가 PDINVI이거나 주체가 은신 |

    - audience는 와이어 필드가 아니라 서버 방송 범위다. `all`은 방의 다른 사람 전원이 후보이고, `invisibleTo`는 투명을 못 보던 사람만 후보다. 은신 전이는 `all`, 은둔법 적용·투명 해제는 `invisibleTo`다.
    - `revealed`(`all`)는 `isHiddenFrom`이 아니라 `isInvisibleTo`로 판정한다. 은신 해제 헬퍼가 **PHIDDN을 먼저 지운 뒤** `revealed`를 보내므로 실제 상태에서 결과가 같고, 은신이 풀려 목록에 들어갈 사람이 투명이 남아 있으면 감지 없는 수신자에게는 보내지 않는다. 이 순서(PHIDDN 해제 → `revealed` 송신)가 송신자의 계약이다. `invisibleTo` `revealed`에는 은신 방어가 한 겹 더 있다(주체가 아직 PHIDDN이면 보내지 않는다).
    - `concealed`(`all`)는 `!isInvisibleTo`다. 투명(PINVIS)인 사람이 숨어도 감지 없는 수신자 목록에는 원래 없으므로 이름을 새로 내지 않는다.
    - 투명 이동자의 도착·출발(`moved-in`·`moved-out`)은 감지 없는 수신자에게 가지 않는다. 오라클은 "누군가 도착하였습니다."로 알리지만 포트는 노출만 막는다.
  - 숨은 주체(PHIDDN)의 `moved-in`·`entered`·`exited`는 이벤트 자체를 보내지 않는다(위 표). `moved-out`은 원본대로 보낸다.
  - `fled`는 `moved-out`에만 있고(다른 변화에 붙으면 거부) 도망(`combat:flee`)으로 떠났는지를 가른다(v19). 표시 문구만 달라지고 점유자 목록 갱신은 걸어 나간 경우와 같다. 생산자가 빠뜨리지 않도록 필수이며 서버가 방송 ctx의 `mode === 'flee'`로 채운다. `announce` 규칙(`PDMINV` 등)은 이동과 같다.
  - `announce`는 원본 문장을 출력할지 여부다. DM 투명(`PDMINV`) 억제는 이벤트를 막지 않고 `announce`만 `false`로 만든다 — 점유자 목록 갱신은 일어난다. 은신(`PHIDDN`) 주체의 등장·종료는 이벤트를 보내지 않는다(위). `announce` 판정은 이동자 플래그만 보며 수신자별로 달라지지 않는다. 이벤트 전달 여부만 수신자별이다(위 표, [`character-flags.md`](character-flags.md)).
  - `subject.kind`는 확장용 판별자다(지금은 `'player'`뿐). `subject.name`은 `world:room`의 `occupants[].name`과 같은 출처다. 이름을 해석하지 못하면 서버가 이벤트를 생략한다.
  - `world:room` 선례를 따라 **`correlationId`를 싣지 않는다**(상태 이벤트). 이동자 본인에게는 보내지 않는다.
  - 기준은 [`movement-rooms.md`](movement-rooms.md)·[`live-world-foundation.md`](live-world-foundation.md)다.
- `{ type: 'world:wandered', roomId: int(min 0), name: string(min 1), change: { change: 'arrived', count: int(min 1) } | { change: 'left' } }` — 배회 몬스터의 등장과 퇴장 알림(#555). 월드 틱이 배회 몬스터를 방에 넣거나 떠나보내면 그 방의 점유자에게 보낸다. 상주 몬스터의 리스폰, 처치, 소환, 침공은 내지 않는다([`creature-spawn.md`](creature-spawn.md)).
  - 등장은 방마다 1건이고 `count`는 실제로 나타난 마릿수다. 퇴장은 떠난 몬스터마다 1건이고 `count`가 붙으면 거부된다.
  - 투명(`MINVIS`) 몬스터의 등장은 아무에게도 보내지 않고, 퇴장은 투명체 감지(`PDINVI`)가 있는 사람에게만 보낸다. 상주(`MPERMT`) 몬스터의 등장도 보내지 않는다. 은신(`MHIDDN`), 받는 사람의 실명, 방의 어둠은 보지 않는다.
  - 문장 전용이라 방의 몬스터 목록은 건드리지 않는다. 목록은 뒤따르는 `world:room`(`refresh: true`)이 바꾼다. 클라는 `이동` 줄로 `X이/가 도착하였습니다.`(여러 마리면 앞에 `(xN) `) 또는 `X이/가 주위를 방황하다 떠났습니다.`를 그린다.
  - **`correlationId`를 싣지 않고** 일시 오류를 해제하지 않는다(본인 조작 결과가 아니다).
- `{ type: 'world:hid', succeeded: boolean }` — 숨어 결과 통지(#247). `world:hide`가 은신 굴림까지 간 경우 **본인에게만** 1회 보낸다(핸들러 반환). `succeeded`는 굴림 성공 여부다.
  - 상태 이벤트라 **`correlationId`를 싣지 않는다**. 대기 중 거부는 이 이벤트가 아니라 `error{rule_rejected}`다. 관찰자 목록 변화는 `world:presence`의 `concealed`·`revealed`가 따로 알린다.
  - 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['world:hid'] = true`, 실패도 해제).
  - 클라는 `당신은 애써 숨어보려고 합니다.`를 항상 그리고, `succeeded`이면 `당신은 성공적으로 숨었습니다.`를 이어 그린다. 전투 탭 대상이 아니라 로그의 `전체` 탭에만 보인다(`combatLogFilter`는 false).
- `{ type: 'world:hideObserved', actor: { characterId: string(min 1), name: string(min 1) }, succeeded: boolean }` — 숨어 관찰자 통지(#247). 같은 방의 **본인을 뺀** 점유자 각자에게 1건씩 보낸다(`item:observed` 선례). 원본은 성공해도 방에 알리므로(as-shipped) `succeeded`와 무관하게 보내고, 이미 숨은 채 다시 시도해도 보낸다 — 숨은 사람의 이름이 그 방에 드러나는 의도적 노출이다. 단 행위자가 투명(PINVIS)이면 PDINVI가 없는 수신자에게는 보내지 않는다(#229).
  - 문장 전용이라 점유자 목록은 건드리지 않는다(목록 델타는 `world:presence`가 단일 출처). 클라는 `X이/가 그림자 사이로 숨었습니다.`(`succeeded`) 또는 `X이/가 애써 숨어보려고 합니다.`를 그린다.
  - **`correlationId`를 싣지 않는다.** 다른 사람이 일으킨 통지이고 **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['world:hideObserved'] = false`). 전투 탭 대상이 아니다.
- `{ type: 'world:itemHid', succeeded: boolean }` — 물건 숨기기 결과(#206, `hideItemEvents.ts`). `world:hideItem`이 굴림까지 간 경우 **본인에게만** 1회 보낸다. transient 오류를 해제한다(실패도 해제). 클라는 `당신은 그것을 숨겨보려고 합니다.`를 그리고, `succeeded`이면 `당신은 성공적으로 숨겼습니다.`를 이어 그린다.
- `{ type: 'world:itemHideObserved', actor: { characterId: string(min 1), name: string(min 1) }, itemName: string(min 1), succeeded: boolean }` — 물건 숨기기 관찰자 통지(#206). 성공·실패와 무관하게 같은 방의 **본인을 뺀** 점유자 각자에게 1건씩 보내고, 행위자가 투명하면 PDINVI가 없는 수신자는 건너뛴다(`world:hideObserved`와 같다). transient 오류를 해제하지 않는다. 클라는 `X이/가 Y을/를 숨겨보려고 합니다.`를 그리고, `succeeded`이면 `X이/가 Y을/를 어딘가 숨깁니다.`를 이어 그린다.
  - 둘 다 `correlationId`가 없고 전투 탭 대상이 아니다. 바뀐 물건 목록은 뒤이은 `world:room`이 알린다. 기준은 [`movement-rooms.md`](movement-rooms.md) §물건 숨기기다.
- `{ type: 'world:searched', finds: { kind: 'exit'|'item'|'player'|'creature', name }[] }` · `{ type: 'world:searchObserved', actor, found, actorMale }` · `{ type: 'world:tracked', outcome: 'failed'|'none'|'found', direction: string|null }` · `{ type: 'world:trackObserved', actor }` — 검색·추적 결과와 관찰자 통지(#344, v59). 본인 둘은 transient 오류를 해제하고 관찰 둘은 본인을 뺀 방 전원에게 보내며(투명 행위자면 PDINVI 없는 수신자 생략, `trackObserved`는 성공 때만) 해제하지 않는다. `tracked`는 `found` ⇔ `direction !== null`이다. 넷 다 `correlationId`가 없고 전투 탭 대상이 아니다. 기준은 [`thief-search-skills.md`](thief-search-skills.md)다.
- `{ type: 'world:peeked', outcome: 'failed'|'seen', targetMale: boolean|null, items: string[] }` · `{ type: 'world:peekNoticed', actor }` · `{ type: 'world:peekObserved', actor, targetName, targetKind }` · `{ type: 'world:stole', outcome: 'stolen'|'failed', victimKind, itemName }` · `{ type: 'world:stealNoticed', actor, itemName }` · `{ type: 'world:stealObserved', actor, victimName, victimKind }` — 엿봐·훔쳐 결과와 대상·관찰자 통지(#344). 본인 둘(`peeked`·`stole`)은 transient 오류를 해제하고 나머지 넷은 해제하지 않는다. `*Noticed`는 사람 대상에게만, `*Observed`는 행위자와 사람 대상을 뺀 방 전원에게 간다. `peeked`는 `failed` ⇔ `targetMale === null`이고 failed면 `items`가 비었다. 여섯 다 `correlationId`가 없고 전투 탭 대상이 아니다. 기준은 [`thief-search-skills.md`](thief-search-skills.md)다.
- `{ type: 'world:unveiled', actor: { characterId: string(min 1), name: string(min 1) }, cause: 'offensive' | 'befuddle' | 'blind' | 'fear' | 'silence' | 'attack' }` — 투명 해제 통지(#229). 투명(PINVIS, 은둔법)한 플레이어의 투명이 풀린 순간 그 방 점유자 전원(본인 포함)에게 1건씩 보낸다.
  - 본인 몫은 해제를 일으킨 명령(공격 주문·디버프 4종·근접 공격)의 응답 배열 첫 이벤트이고, 방 송신은 본인을 제외한 점유자에게 간다(중복 수신 없음). 활성 투명이 아니었으면(키 없음·이미 만료) 보내지 않는다.
  - `cause`는 해제 지점이며 지점마다 본인·방 원문이 달라 클라이언트가 이 값으로 문구를 고른다: `offensive`(공격 주문) · `befuddle`·`blind`·`fear`·`silence`(디버프 4종) · `attack`(근접 공격). 지원 주문·이혼대법·백치술·버프는 오라클도 풀지 않아 `cause`에 없다. 본인은 `actor.characterId`가 자기 id인지로 본인 문구를 고른다. 방 문구는 해제 뒤에 보내므로 관찰자 모두가 이름을 본다.
  - 문장 전용이라 점유자 목록은 건드리지 않는다. 투명을 못 보던 관찰자(PDINVI 없음)의 목록 복귀는 `world:presence revealed`가 알린다.
  - **`correlationId`를 싣지 않는다.** 시전·공격 응답 배열에 함께 실려도 상태 통지이고 **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['world:unveiled'] = false`). 전투 탭 대상이다(`combatLogFilter`는 true).
  - 투명을 거는 은둔법은 이 이벤트를 쓰지 않는다. 걸린 투명의 목록 변화는 `world:presence concealed`(투명을 못 보는 관찰자에게만)가 알린다.
- `{ type: 'world:stealthFailed' }` — 이동 은신 실패 통지(#247). 숨은 채 이동하다 은신 유지 굴림에 져(`lost-roll`) 은신이 풀렸을 때만 **이동하는 본인에게** 보낸다. 필드가 없다(원본 문구에 인자가 없다). 은신 이동 자격이 없어 굴림 없이 풀리는 경우는 원본에 문구가 없어 보내지 않는다.
  - 이동 결과(`world:room`)나 거부 응답(`error`)보다 먼저 반환 배열에 실린다. 이동이 목적지 측 게이트에서 거부돼도 실패 알림 뒤에 거부 응답이 간다.
  - 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['world:stealthFailed'] = true`). 전투 탭 대상이 아니다. 클라 문장은 `당신은 은신술을 사용하는데 실패하였습니다.`다.
  - 기준은 [`movement-rooms.md`](movement-rooms.md) §은신 유지 단계다.
- `{ type: 'world:fell', outcome: { kind: 'hurt', damage: int(min 1) } | { kind: 'died' } }` — 이동 등반 낙상 본인 결과(#199, v40, `fallEvents.ts`). 등반 출구(`XCLIMB`·`XREPEL`)에서 낙상 굴림에 진 **본인에게만** 1건 보낸다. `hurt`는 피해량, `died`는 낙상 피해로 체력이 바닥난 경우다.
  - 부상은 반환 배열 앞쪽에 `world:fell` → `character:stats` 순으로 실리고, `XCLIMB` 부상은 이 둘로 끝난다(`error`·`world:room` 없음). `XREPEL` 부상은 이어서 `world:room` 또는 거부 `error`가 뒤따른다. 사망은 핸들러가 `world:fell{died}`를 먼저 push한 뒤 공용 사망 통지가 이어지고 반환 이벤트는 없다([`combat.md`](combat.md) §플레이어 사망 통지).
  - 상태 이벤트라 **`correlationId`를 싣지 않는다.** 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['world:fell'] = true`). 전투 탭 대상이 아니다(`combatLogFilter`는 false). 클라 문구는 `hurt`가 `당신은 구덩이에 떨어져서 <damage> 만큼의 상처를 입었습니다`, `died`가 `당신은 죽음이 다가오는것같은 느낌이 듭니다.`다.
- `{ type: 'world:fellObserved', actor: { characterId: string(min 1), name: string(min 1) }, died: boolean }` — 이동 등반 낙상 관찰자 통지(#199, v40). 출발 방의 **본인을 뺀** 점유자 각자에게 1건씩 보낸다(`world:hideObserved` 선례). 행위자가 투명(PINVIS)이고 수신자가 그를 보지 못하면(`isInvisibleTo`) 그 수신자에게는 보내지 않으므로 `actor`는 항상 occupantRef다(null 마스킹 없음). 은신(PHIDDN) 행위자의 낙상은 그대로 통지한다. 이름을 해석하지 못하면 생략한다.
  - **`correlationId`를 싣지 않는다.** 다른 사람이 일으킨 통지이고 **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['world:fellObserved'] = false`). 전투 탭 대상이 아니다(`combatLogFilter`는 false). 클라 문구는 `<actor>이/가 구덩이에 떨어졌습니다.`(`died`가 거짓), `<actor>이/가 구덩이에 떨어져서 죽었습니다.`(`died`가 참)다.
  - 기준은 [`movement-rooms.md`](movement-rooms.md) §등반 낙상 단계다.
- `{ type: 'world:doorResult', action, exit: string(min 1), succeeded: boolean, useOutput?: string(min 1) }` — 문 명령 본인 결과(#272). **행위자 본인에게만** 핸들러 반환으로 1건 보낸다. `exit`는 해석된 출구 이름이다.
  - `succeeded: false`는 따기 굴림 실패뿐이다(`refine`). 그 밖의 거부는 이 이벤트가 아니라 `error`다.
  - `useOutput`은 풀어 성공 때 열쇠의 `use_output` 문구이고 `unlock`에서만 허용한다(`refine`). 비어 있으면 싣지 않아 클라가 `## 찰칵 ##`을 보인다. 풀어 성공은 열쇠 소모를 알리는 `inventory:updated`가 뒤따른다.
  - 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['world:doorResult'] = true`). 전투 탭 대상이 아니다.
- `{ type: 'world:doorObserved', action, actor: { characterId: string(min 1), name: string(min 1) }, exit: string(min 1), phase?: 'attempt'|'success' }` — 문 명령 관찰자 통지(#272). 같은 방의 **본인을 뺀** 점유자 각자에게 1건씩 보낸다(`world:hideObserved` 선례). 행위자가 투명(PINVIS)이고 수신자가 그를 보지 못하면 그 수신자에게는 보내지 않는다.
  - `phase`는 `pick`에서만 필수이고 그 밖의 action에서는 허용하지 않는다(`refine`). 따기는 굴림 전 시도(`attempt`, 항상)와 성공(`success`)을 따로 보낸다.
  - `correlationId`를 싣지 않고 **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['world:doorObserved'] = false`). 전투 탭 대상이 아니다.
- `{ type: 'world:recalled', mpDrained: boolean }` — 귀환 본인 결과(v45, `protocol/movementEvents.ts`). 귀환한 **본인에게만** 핸들러 반환으로 1건 보낸다. `mpDrained`는 레벨 21 이상 비무적이라 도력을 빼앗겼는지다.
  - 상태 이벤트라 **`correlationId`를 싣지 않는다.** 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['world:recalled'] = true`). 전투 탭 대상이 아니다(`combatLogFilter`는 false).
  - 클라는 `mpDrained`이면 `당신이 귀환하려하자 흑암의 세력이 당신의 도력을 뺏습니다.` 다음에 공백 하나로 `당신이 "귀환!"이라고 외치자 이상한 힘에 의해 어딘가로 빨려들어갑니다.`를 이어 로그 한 행으로 그린다.
- `{ type: 'world:recallObserved', actor: { characterId: string(min 1), name: string(min 1) }, phase: 'vanished'|'appeared' }` — 귀환 관찰자 통지(v45). 출발 방(`vanished`)과 도착 방(`appeared`)의 **본인을 뺀** 점유자 각자에게 1건씩 보낸다. 행위자가 PDMINV면 보내지 않고, 투명(PINVIS) 행위자는 PDINVI 없는 수신자에게 보내지 않아 `actor`는 항상 occupantRef다. 은신(PHIDDN) 행위자는 그대로 통지한다.
  - 순서는 출발 방 `vanished` → `world:presence exited` → 도착 방 `world:presence entered` → `appeared`다. 문장 전용이라 점유자 목록은 건드리지 않는다.
  - **`correlationId`를 싣지 않고** **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['world:recallObserved'] = false`). 전투 탭 대상이 아니다. 클라 문구는 `<이름>님이 갑자기 사라집니다!`·`<이름>님이 갑자기 자욱한 연기와 함께 나타났습니다!`다.
- `{ type: 'world:prepared' }` — 경계 본인 결과(v45). 경계를 시작한 **본인에게만** 1건. 필드가 없다(원본 문구에 인자가 없다). 실명이라 경계 상태가 켜지지 않아도 보낸다.
  - 상태 이벤트라 **`correlationId`를 싣지 않는다.** **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['world:prepared'] = true`). 전투 탭 대상이 아니다. 클라 문구는 `당신은 이제부터 함정이 있나 살펴보며 갑니다.`다.
- `{ type: 'world:prepareObserved', actor: { characterId: string(min 1), name: string(min 1) } }` — 경계 관찰자 통지(v45). 같은 방의 **본인을 뺀** 점유자 각자에게 1건씩 보낸다. 투명 행위자는 PDINVI 없는 수신자에게 보내지 않는다. PDMINV는 억제하지 않는다(원본 그대로).
  - **`correlationId`를 싣지 않고** **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['world:prepareObserved'] = false`). 전투 탭 대상이 아니다. 클라 문구는 `<이름>님이 함정을 조심하며 갑니다.`다.
- `{ type: 'shop:list', items: { name: string(min 1), price: int(min 0), kind: 'sharp'|'thrust'|'blunt'|'pole'|'missile'|'armor'|'potion'|'scroll'|'wand'|'container'|'key'|'light'|null }[] }` — 품목 결과(#203). **행위자 본인에게만** 1건. 창고 바닥 물건을 방 순서대로, `price`는 `buyPrice(value)`다. `kind`(#459)는 아이템의 종류이고 산 아이템을 감정한 `weaponClass`나 `category`와 같은 값이다. 감정이 `misc`나 `none`으로 답하는 아이템은 `null`이다.
- `{ type: 'shop:result', action: 'buy'|'sell'|'value'|'repair', item: string(min 1), amount: int(min 0), lucky?, broken?, downgraded?, valueKind?: 'pawn'|'repair', objectId?: string(min 1) }` — 상점 명령 본인 결과(#203). **행위자 본인에게만** 핸들러 반환으로 1건. `amount`는 buy=가격, sell=받은 금액(lucky면 두 배), value=판매가 또는 수리비, repair=건넨 수리비다.
  - 선택 플래그는 일어났을 때만 `true`로 싣는다. `refine`이 `lucky`는 sell에서만, `broken`·`downgraded`는 repair에서만, `valueKind`와 `objectId`는 value에서 필수(다른 action은 불허), `broken`과 `downgraded`의 동시 `true` 불허를 강제한다. `downgraded`는 수리 인챈트 하향 때의 주인 대사(c8:278)를 그리기 위한 필드다. `objectId`(#559)는 값을 매긴 물건의 id이고, 이름으로 물었을 때도 싣는다.
  - 수리 파손은 거부가 아니라 `broken: true` 결과다. 금화·소지품 변화는 `character:stats`·`inventory:*`가 함께 간다.
- `{ type: 'shop:observed', action: 'buy'|'sell'|'value'|'repair', actor: { characterId: string(min 1), name: string(min 1) }, item: string(min 1), phase?: 'handover'|'broken' }` — 상점 명령 관찰자 통지(#203). 같은 방의 **본인을 뺀** 점유자 각자에게 1건씩 보낸다. 행위자가 투명(PINVIS)이고 수신자가 그를 보지 못하면 그 수신자에게는 보내지 않는다. `phase`는 repair에서 필수이고 다른 action에서는 불허한다(`refine`).
  - `shop:list`·`shop:result`는 **transient 오류를 해제하고**, `shop:observed`는 해제하지 않는다. 세 이벤트 모두 `correlationId`를 싣지 않고 전투 탭 대상이 아니다.
- `{ type: 'merchant:list', merchant: string(min 1), items: ({ name: string(min 1), price: int(min 0) } | null)[] }` — 몬스터 상점 선택 결과(#277). **행위자 본인에게만** 1건. 판매 슬롯을 순서대로 싣고 `price`는 `mobBuyPrice(value)`(`max(10, value)`)다. `null`은 템플릿 해석에 실패한 매진 칸이다.
- `{ type: 'merchant:result', merchant: string(min 1), item: string(min 1), amount: int(min 0) }` — 몬스터 상점 구입 본인 결과(#277). **행위자 본인에게만** 핸들러 반환으로 1건. `item`은 새로 만든 물건 이름, `amount`는 건넨 금화다. 금화·소지품 변화는 `character:stats`·`inventory:added`가 함께 간다.
- `{ type: 'merchant:observed', actor: { characterId: string(min 1), name: string(min 1) }, merchant: string(min 1), item: string(min 1), amount: int(min 0) }` — 몬스터 상점 구입 관찰자 통지(#277). 같은 방의 **본인을 뺀** 점유자 각자에게 1건씩 보낸다. 행위자가 투명(PINVIS)이고 수신자가 그를 보지 못하면 그 수신자에게는 보내지 않는다. 선택은 관찰 통지가 없다.
  - `merchant:list`·`merchant:result`는 **transient 오류를 해제하고**(`CLEARS_TRANSIENT_ERROR` 값 `true`), `merchant:observed`는 해제하지 않는다(`false`). 세 이벤트 모두 `correlationId`를 싣지 않고 전투 탭 대상이 아니다.
- `{ type: 'bank:list', hasAccount: boolean, items: string[] }` — 보관물(인자 없음) 결과(#275, `bankEvents.ts`). **행위자 본인에게만** 1건. `hasAccount: false`는 계좌를 막 만든 경우다(`items` 빈 배열).
- `{ type: 'bank:result', action: 'balance', bankGold } | { action: 'deposit'|'withdraw', amount, bankGold } | { action: 'store', items: string[], failed?: true } | { action: 'retrieve', items: string[], failed?: true, vanished?: string[], goldNow?: int[] }` — 은행 명령 본인 결과(#275). **행위자 본인에게만** 1건. `bankGold` 상한은 `MAX_BANK_GOLD`다. `failed`는 store의 "더이상 물건을 보관시킬 수 없습니다."·retrieve의 "가지고 있는 물건이 너무 무거워 들 수가 없습니다." 안내가 붙는 경우만 `true`다. `vanished`는 받은 직후 사라진 OEVENT·비ONEWEV 물건 이름, `goldNow`는 `모두` 받아에서 MONEY 물건마다 더한 뒤의 소지금이다. 금화·소지품 변화는 `character:stats`·`inventory:*`가 먼저 간다.
- `{ type: 'bank:observed', action: 'store'|'retrieve', actor: { characterId: string(min 1), name: string(min 1) }, items: string[] }` — 은행 물품 명령 관찰자 통지(#275). 명령한 방의 **본인을 뺀** 점유자 각자에게 1건씩 보낸다. 행위자가 투명(PINVIS)이고 수신자가 그를 보지 못하면 그 수신자에게는 보내지 않는다.
  - `bank:list`·`bank:result`는 **transient 오류를 해제하고**, `bank:observed`는 해제하지 않는다. 세 이벤트 모두 `correlationId`를 싣지 않고 전투 탭 대상이 아니다. 판정 거부는 `error{rule_rejected, 원문}`이 명령 `id`를 `correlationId`로 반향한다.
- `{ type: 'quest:completed', source: 'get'|'getAll'|'trade'|'talk'|'kill', experience: int(min 0) }` — 임무 완료 통지(#396, v77·v83, `questEvents.ts`). **완료한 본인에게만** 임무마다 1건 보낸다. 핸들러 반환으로 가고, `kill`은 받은 사람이 명령한 본인이 아니면 push로 간다. 문구는 클라이언트가 `source`로 고른다. 기준은 [`quests.md`](quests.md)다.
- `{ type: 'quest:alreadyCompleted' }` — 이미 완료한 임무의 몬스터를 처치했다는 안내(#396, v83, `questEvents.ts`). 받을 사람 본인에게만 `character:stats` 바로 뒤에 보낸다. transient 오류를 해제하지 않는다. 기준은 [`quests.md`](quests.md)다.
- `{ type: 'info:result', action: 'compare'|'status'|'time'|'look'|'who'|'whois'|'health'|'info', … }` — 정보 명령 결과(#202 하위 토픽, `infoEvents.ts`). **행위자 본인에게만** 핸들러 반환으로 1건. `action` 판별 유니온이고 compare·status·time·who·whois 모양은 여섯과 health·info 둘, look은 아래 중첩 유니온 셋이다.
  - compare 방어구: `{ action: 'compare', item: string(min 1), kind: 'armor', minLevel: int | null }`
  - compare 무기: `{ action: 'compare', item: string(min 1), kind: 'weapon', minLevel: int | null, perClass: { fighter, assassinThief, paladinRanger, others: int } | null }`
  - status: `{ action: 'status', name: string(min 1), cells: int(0..15), tier: 'cyan'|'green'|'yellow'|'magenta'|'red' }`
  - time: `{ action: 'time', gameHour: int(0..23), realTimeMs: int(min 0) }`
  - who: `{ action: 'who', layout: 'wide'|'compact', players: [{ name: string(min 1), marked: boolean, level: int(min 1), class: int, race: int, familyId: int(min 1) | null, familyName: string | null }] }` (v39, `familyName`은 v76). 직업·종족은 정수 코드만 싣고 클라이언트가 shared 카탈로그로 그린다. 패거리는 운영자가 정한 이름이라 카탈로그에 없어 이름을 싣는다.
  - whois: `{ action: 'whois', name: string(min 1), gender: 'male'|'female', level: int(min 1), class: int, race: int }` (v39)
  - health·info: `protocol/infoSheetEvents.ts`의 `healthResultSchema`·`infoSheetResultSchema`(v56) — 값만 싣고 문구는 클라이언트가 원본 printf 형식으로 그린다. 필드는 [`info-commands.md`](info-commands.md) §건강·점수·§정보가 기준이다.
  - info는 필수 필드 `questProgress: int(0..128)`(1번부터 이어서 완료한 임무 개수, v77, #396)를 싣는다.
  - who 접속자·whois·health·info는 선택 키 `title?`(고른 칭호 원문, 없으면 키 없음, #346)을 싣는다. 건강·봐 자신·사람의 `description`은 캐릭터 묘사 저장값이다.
  - compare는 strictObject 하나에 `refine` 둘을 건다(판별 유니온 멤버는 같은 `action` 값을 둘 수 없다): armor면 `perClass` 키가 없고, weapon이면 `perClass` 키가 반드시 있으며(객체 또는 `null`), `perClass`가 객체면 `minLevel`은 `null`이다.
  - transient 오류를 **해제하고**(`CLEARS_TRANSIENT_ERROR` 값 `true`, `shop:list` 선례) `correlationId`를 싣지 않으며 전투 탭 대상이 아니다.
  - **봐(look, v38)**: `action: 'look'` 멤버는 `kind`로 다시 가르는 **중첩 판별 유니온**이다(Zod 4는 판별 유니온을 다른 판별 유니온의 멤버로 둘 수 있다). 세 멤버 모두 `strictObject`다.
    - room: `{ action: 'look', kind: 'room', view: RoomView }` — `RoomView`는 `protocol/roomView.ts`의 `roomViewShape`(`roomId`·`name`·`longDesc`·`exits`·`exitPlaces`·`occupants`·`items`·`creatures`·`trainingClass`·`services`, 선택 `obscured`)로, `world:room`도 같은 shape를 펼쳐 쓴다(와이어 불변). 인자 없는 봐와 출구 엿보기가 싣는다.
    - item: `{ action: 'look', kind: 'item', name: string(min 1), description: string, goodGlow: bool, evilGlow: bool, contents: string[] | null, weaponClass: 'sharp'|'thrust'|'blunt'|'pole'|'missile'|null, condition: 'broken'|'worn'|null }`
    - creature: `{ action: 'look', kind: 'creature', subject: 'monster'|'self'|'player', name: string(min 1), mirror: bool, male: bool, description: string, glow: 'red'|'blue'|null, wound: 'light'|'several'|'many'|'serious'|'dying'|null, angry: bool, fighting: { you: true } | { name: string(min 1) } | null, consider: int(−4..4) | null, equipment: { slot: int(0..19), name: string }[], spouse?: string(1..40, 이름 금지 문자 거부) }` — `refine` 하나: `consider === null` ⇔ `subject === 'player'`. `spouse`는 기혼인 자신·사람에게만 싣는다([`marriage.md`](marriage.md)). subject별 나머지 조합(self의 `angry=false` 등)은 서버가 보장한다.
    - 판정 순서와 문구는 [`info-commands.md`](info-commands.md) §봐가 기준이다.
- `{ type: 'info:observed', actor: string(min 1), mirror: bool, target: string(min 1) | null }` — 봐 관찰 통지(#202 둘째 하위 토픽, v38, `infoEvents.ts`). 생물(몬스터·자신·사람) 결과 뒤 같은 방의 **본인을 뺀** 점유자에게 `sendToRoom`으로 보낸다. `mirror`가 참이면 거울(자신이나 제 이름으로 시작하는 몬스터를 봄)이고 `target`은 `null`이다(`refine`: `mirror` ⇒ `target === null`). 방·아이템 결과와 거부에는 보내지 않는다.
  - **대상 이름 가림**: 대상이 사람이고 그 수신자에게 투명(PINVIS이고 수신자에게 PDINVI가 없음, `isInvisibleTo`)하면 그 수신자 몫은 `mirror: false`·`target: null`이다. 원본 `broadcast_rom`의 `%M`이 수신자마다 `crt_str`(misc.c:138-140)로 투명 플레이어를 "누군가"로 찍는 동작이고, 클라이언트도 "누군가"로 그린다(`chat:said` 화자 null 관례). 대상 본인은 자기 이름을 받는다. 몬스터 대상은 가리지 않는다. DM 투명(PDMINV)은 `isInvisibleTo`와 같이 다루지 않는다(#533).
  - 행위자가 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 점유자에게 보내지 않는다(`actorObservedFor`, #259). 행위자 이름이 해석되지 않으면 보내지 않는다. 전송 실패는 격리되어 본인 결과를 막지 않는다.
  - transient 오류를 해제하지 않고(`false`, `item:observed` 선례) `correlationId`를 싣지 않으며 전투 탭 대상이 아니다.
- `{ type: 'chat:said', channel: 'say'|'yell'|'pose'|'broadcast'|'cheer', speakerCharacterId: string(min 1) | null, speakerName: string(min 1, max 40, 이름 금지 문자 없음) | null, text: string(min 1, max 512, 금지 문자 없음), target?: string(min 1, max 64, 금지 문자 없음) }` — 채널 fan-out을 받는 쪽에 보내는 통지. `ChannelDeliveryContext`와 1:1로 매핑되며, 발화자는 `speakerCharacterId`로 평탄화하고 `speakerName`은 그대로 옮긴다. `speakerName`은 서버가 전달 전에 해석한 발화 시점의 표시 이름이고, 이름을 해석하지 못한 화자의 발화는 서버가 전달하지 않는다. 인바운드 `chat:message`와 이름을 다르게 해(said vs message) 방향을 구분한다. 길이 상한은 인바운드 chat 명령과 같은 값을 아웃바운드에도 적용한다.
  - **화자 null 쌍(#259, v25)**: 화자가 수신자에게 투명(PINVIS이고 수신자에게 PDINVI가 없음)이면 `speakerCharacterId`와 `speakerName`이 둘 다 `null`이다. 한쪽만 `null`인 페이로드는 스키마가 거부한다. 송신은 막지 않고 신원만 비우며 `text`·`channel`·`target`은 그대로다. 오라클이 투명한 화자를 "누군가"로 전하는 동작이다(command2.c:679 say, command6.c:53 yell, action.c:24·27 소셜).
  - 가림은 방 채널(`say`·`yell`·`pose`)에만 적용하고 전역 채널(`broadcast` 잡담·`cheer` 환호)은 가리지 않는다. 원본 `broadsend`·`broadsend2`가 이름을 `%s`로 찍기 때문이다(command4.c:550·613). `pose`·`cheer`는 v47에서 더했다(#37). 화자 본인과 PDINVI 수신자에게는 이름을 그대로 보낸다. 수신자별 투명 판정이 실패하면 가림 쪽으로 처리한다(fail-closed). 클라이언트는 `null` 화자를 `[채널] 누군가: 본문` 한 줄로 그린다.
  - **본문 정규화·금지 문자(#237 v36, #296 v37, #304 v68·v82, #392 v81)**: 신뢰 경계는 서버 채팅 핸들러다. `handlers/chat.ts`가 전달 전에 본문(`chat:message.text`)을 `normalizeChatText`(`shared` `protocol/chatText.ts`)로 한 줄로 만든다. 순서는 고정이다. ① 제거 대상 문자를 지운다 → ② `\p{Cc}`(C0·`U+007F`·C1) 연속 구간을 공백 하나로 바꾸고(`\r\n`도 공백 1개), 이어진 결합 문자를 셋까지만 남긴다(아래 「이어진 결합 문자」) → ③ 앞뒤 공백을 지운다 → ④ 공백과 보이지 않는 문자(ZWNJ `U+200C`·ZWJ `U+200D`를 포함한 `Default_Ignorable_Code_Point` 전체, 점자 빈칸 `U+2800`, 아래 이름 규칙의 거의 보이지 않는 문자)만 남았으면 빈 본문으로 본다 → 결과가 비면 전달하지 않는다(화자 이름 미해석과 같은 규칙, 은신 해제는 그 앞이라 그대로 일어난다). ①이 먼저라 `\n\u200E\n` 같은 입력도 공백 하나로 접힌다. 제거 대상(#296)은 `\p{Bidi_Control}`(LRM·RLM·ALM `U+061C`, `U+202A–U+202E`, `U+2066–U+2069`), 줄·문단 구분자(`U+2028`·`U+2029`), 보이지 않는 문자 중 일부(폭 0 서식 문자 `U+00AD`·`U+180E`·`U+200B`·`U+2060–U+2064`·`U+FEFF`, 한글 채움 문자 `U+115F`·`U+1160`·`U+3164`·`U+FFA0`)다. `\p{Cf}` 전체를 막지는 않는다. ZWNJ·ZWJ와 변이 선택자·태그 문자는 결합 이모지·문자 결합에 쓰인다. 그래서 제거 대상이 아닌 Default_Ignorable 문자는 본문에 남기고, 점자 빈칸과 거의 보이지 않는 문자도 지우지 않는다. 셋 다 빈 판정에서만 보이지 않는 문자로 센다. 아웃바운드 `text`는 본문 금지 집합(`\p{Cc}` + 제거 대상, `containsForbiddenChatChars`, 같은 파일)으로 refine해 금지 문자를 담은 프레임을 거부한다. 본문 안의 `[말] 나래:` 같은 머리말 흉내 자체는 계약 위반이 아니다 — 표시 분리가 막는다.
  - **채팅 대상 정규화(#296, v37)**: `chat:emote`는 v49에서 삭제했고(`chat:action`의 `target`은 질의라 표시하지 않는다) 방 채널 핸들러가 정규화한 `target`을 옮기는 규칙은 그대로다. 아웃바운드 `chat:said.target`은 `containsForbiddenChatChars`로 refine한다. 방 채널 포트 조립(`roomChannelPortAssembly.ts`)은 정규화된 값을 그대로 옮긴다.
  - **화자 이름 상한(#237, v36)**: `speakerName`은 `CHARACTER_NAME_MAX`(40)를 상한으로 한다. 정의는 `protocol/payloads.ts` 하나이고 protocol 배럴이 내보낸다. `schema/character.ts`는 그것을 같은 이름으로 다시 내보내 캐릭터 영속 `name`의 `max`에 쓴다. 두 배럴이 같은 정의를 가리키므로 `shared/src/index.ts`의 `export *`에서 충돌하지 않는다. 생성 이름 검증 `checkCharacterName`과 클라이언트 입력란 해석도 이 값을 쓴다. 같은 정의인지와 1·40·41자 accept/reject 일치는 `chatEvents.test.ts`가 강제한다.
  - **이름 금지 문자 규칙(#296 v37, #304 v68·v82, #392 v81)**: `containsForbiddenNameChars`(`protocol/chatText.ts`, protocol 배럴로 노출)는 본문 금지 집합에 ZWNJ·ZWJ, `Default_Ignorable_Code_Point` 전체(변이 선택자·태그 문자 등), 점자 빈칸(`U+2800`), 거의 보이지 않는 문자(`U+FFF9–U+FFFC`·`U+110BD`·`U+110CD`·`U+13430–U+13440`·`U+16FE4`·`U+1D159`), 짝 없는 서로게이트(`\p{Cs}`)를 더한 집합으로 이름을 판정한다. Default_Ignorable은 브라우저와 Node의 유니코드 버전이 달라도 판정이 같도록 속성 대신 17개 범위로 열거하고, Node의 속성과 어긋나면 `chatText.invisible.test.ts` 드리프트 테스트가 실패한다. 짝 없는 서로게이트는 두 반쪽 사이의 금지 문자를 지울 때 붙어서 새 금지 문자(`U+E0041` 등)가 되므로 막는다. `U+3000` 같은 비 ASCII 공백과 화면에 보이는 서식 문자(아랍 숫자 기호 `U+0600` 등)는 이 집합에 없다. 새 캐릭터 이름의 안쪽 공백은 서버의 생성 검증이 따로 거부한다(#459, [`auth-session.md`](auth-session.md) 「입력 검증」). 이미 있는 이름에는 공백이 남아 있을 수 있어 이 집합은 공백을 막지 않는다. 명명·칭호·묘사 입력란(`stripForbiddenNameChars`)과 우편·메모의 받는 사람은 같은 집합의 문자를 지워 보내고, 줄임말은 정의할 이름만 로컬 거부한다(삭제할 이름은 그대로 보낸다). 생성 이름 검증(`checkCharacterName`)과 `chat:said.speakerName` refine이 `containsForbiddenNameChars`를 함께 쓴다. 생성 이름은 정규화하지 않고 거부하며(`session:nameRejected`, 현재 단계 유지), 검사는 앞뒤 공백 trim **전에** 한다 — `String.prototype.trim()`이 `U+FEFF`·`U+2028`·`\n` 같은 앞뒤 금지 문자를 지워 조용히 통과시키지 않게 하기 위해서다. 앞뒤 공백이 없는 이름이면 두 경로의 판정은 안쪽 공백과 넷 이상 이어진 결합 문자에서만 갈린다. 생성은 거부하고 화자 이름은 받으므로, 만들 수 있는 이름은 모두 화자 이름으로 쓸 수 있다. 그 밖의 이름에서 판정이 같은지는 서버 `createNameRule.cross.test.ts` 교차 테스트가, 안쪽 공백은 `createNameRule.space.test.ts`가, 결합 문자의 생성 판정은 `sessionFsm.stackedMarks.test.ts`가 강제하고, 개발·테스트 시드 이름의 통과는 `devSeedSessionAuth.test.ts`가 고정한다. 영속 `name` 스키마에는 refine을 걸지 않는다([`persistence.md`](persistence.md)). 저장된 패거리 이름도 읽을 때는 이 집합으로 검사하지 않는다. 패거리 이름을 싣는 이벤트(`family:composing`·`family:result`·`family:listing`, `chat:notice`의 `familyJoined`·`familyLeft`, `info:result` 누구의 `familyName`)는 서버가 금지 문자를 지운 이름(쓸 수 없는 이름이 되면 `이름없음`)을 싣고, 목록의 두목 이름도 정리한다([`family-guild.md`](family-guild.md) 「보내는 이름」).
  - **이어진 결합 문자(#304)**: 한 글자에 결합 문자를 수십 개 쌓으면 다른 사람 화면에서 이웃 줄을 덮는다. 그래서 이어진 결합 문자는 앞의 셋(`MAX_STACKED_MARKS`, `protocol/chatText.ts`)만 남긴다. 이어진 구간은 결합 문자(`\p{M}`)와 Default_Ignorable 문자(ZWNJ·ZWJ 포함)가 잇달아 있는 곳이고, 그 안에서 결합 문자만 센다. 연결자나 태그를 사이에 끼워도 수를 다시 시작하지 못하고, 연결자와 태그는 지우지 않아 이모지가 그대로 남는다. 변이 선택자는 결합 문자로 센다. 풀어 쓴 한글의 자모는 결합 문자가 아니라 세지 않는다.
    - **글은 지운다**: `normalizeChatText`·`stripForbiddenChatChars`(대화, 편지, 메모, 게시글, 패거리 공지, 제련 이름, 대화 키워드)와 `cleanGivenNameText`(칭호, 묘사, 명명한 물건 이름)가 금지 문자를 지운 뒤에 적용한다. 서버가 저장하거나 보내기 전에 거치므로 소켓으로 직접 보낸 글도 같다. 와이어 스키마는 이 규칙을 보지 않아 프로토콜 번호는 그대로다.
    - **칭호는 그려질 모양으로 센다**: 화면이 색 표지와 `}`를 지우고 그리므로 `emittedTitle`은 이들을 건너뛰며 센다. 표지 자체는 지우지 않는다.
    - **새 캐릭터 이름은 거부한다**: [`auth-session.md`](auth-session.md) 「입력 검증」.
    - **사람과 패거리를 가리키는 이름은 줄이지 않는다**: 보낸이, 올린이, 받는 사람, 찾는 이름, 패거리 이름을 정리할 때는 금지 문자만 지운다(`stripForbiddenNameChars` 등). 줄어든 이름이 다른 사람의 이름과 같아지면 답장과 조회가 그 사람에게 간다.
    - **한계**: 규칙이 생기기 전에 만든 캐릭터 이름과 저장한 물건 이름은 그대로여서 화면에 길게 보인다. 감정표현의 대상 질의는 본문과 함께 `normalizeChatText`를 거치므로, 결합 문자가 넷 이상 이어진 옛 이름은 찾지 못하거나 앞의 셋이 같은 다른 사람을 고를 수 있다. Default_Ignorable이 아니면서 거의 보이지 않는 문자(`U+FFF9` 등), 비문자(`U+FFFE` 등), 미할당 문자를 사이에 끼우면 수를 다시 센다. 비문자와 미할당 문자는 새 이름에서도 통과한다. 이때 브라우저가 실제로 겹쳐 그리는지는 확인하지 않았다.
  - **웹 로그 표시 분리(#237)**: 웹 클라이언트의 로그(`GameLog`)는 `chat:said` 줄의 문장을 `ChatSaidLine`으로 그린다. 채널은 줄의 분류 이름이 전하고, 문장은 화자 이름 `<strong data-testid="chat-speaker">`(방향 격리 `<bdi>`로 감싸 이름 속 양방향 문자가 뒤 본문 표시를 뒤집지 못한다), `: 본문` 텍스트 노드로 나눠, 본문 속 머리말 흉내가 화자 요소로 보이지 않는다. 조각 규칙은 `chatSaidParts`(`null` 화자 → `누군가`) 하나이고, `describeChatSaid` 문자열 출력(`<speaker>: <text>`)도 같은 조각을 쓴다. 채널의 이름(v47, #37)은 `say` → `말`, `yell` → `외침`, `pose` → `표현`, `broadcast` → `잡담`, `cheer` → `환호`이고 `streamChannel.ts`의 `CHAT_STREAM_CHANNELS`에 있다. `chat:said`의 채널을 여기에 잇는 `SAID_CHANNEL`이 채널 열거 전체를 키로 요구하는 `Record`라 채널이 늘면 누락이 컴파일 오류가 된다.
  - **전역 채널 전파(#37)**: `broadcast`·`cheer`는 `ChannelPort`를 거치지 않고 `chat:global` 핸들러가 `broadcastGlobalChat`(`ws/globalChatBroadcast.ts`)으로 `liveRegistry.list()`의 라이브 접속자에게 `sendToCharacter`로 보낸다. 수신자 하나의 송신 예외는 로그 1건으로 격리하고 다음 수신자로 잇는다.
  - 상태 통지라 `chat:said`는 `correlationId`를 싣지 않고 transient 오류를 해제하지 않으며(`CLEARS_TRANSIENT_ERROR['chat:said'] = false`) 전투 탭 대상이 아니다(`combatLogFilter` false).
- 채팅 결과 이벤트 다섯 종(#37, v47, `protocol/chatEvents.ts`) — 모두 상태 통지라 `correlationId`를 싣지 않고(거부만 `error`가 상관 키를 반향한다) 전투 탭 대상이 아니다(`combatLogFilter` false). 본문은 `chat:said.text`와 같은 금지 문자 refine을 걸고, 이름은 `chat:said.speakerName`과 같은 이름 금지 문자 refine과 상한 40을 건다.
  - `{ type: 'chat:yellEchoed', text: string(min 1, max 512) }` — 외침의 인접 방 1홉 익명 전파. 발화자 방의 출구가 가리키는 인접 방(현재 방 제외·중복 제거)의 점유자(발화자 제외)에게 화자 필드 없이 1회씩 보낸다. 문 상태는 보지 않고 못 찾은 방은 건너뛴다(`roomChannelPortAssembly.ts`). 클라는 `누군가가 "<text>!"라고 외쳤습니다.`를 그린다. transient 오류를 해제하지 않는다(`false`).
  - `{ type: 'chat:tellSent', targetName: string(min 1, max 40), text }` — 이야기·대답의 발신 확인. 발신자에게만 보낸다. `targetName`은 대상의 실명이다. 클라는 `당신은 <targetName>에게 "<text>"라고 이야기합니다.`를 그린다. 본인 조작 결과라 transient 오류를 해제한다(`true`).
  - `{ type: 'chat:told', speakerName: string(min 1, max 40) | null, text }` — 이야기 수신. 대상에게만 보낸다. 발신자가 대상에게 투명(`isInvisibleTo`)이면 `speakerName`이 `null`이고 클라가 `누군가`로 그린다(`<이름>이/가 당신에게 "<text>"라고 이야기합니다.`). transient 오류를 해제하지 않는다(`false`).
  - `{ type: 'chat:ignoreList', names: string(min 1, max 40)[] }` — 듣기거부 목록(최근 추가가 앞, 빈 배열 유효). 클라는 `듣기 거부된 사용자: <이름들>.`(없으면 `없음`)을 그린다. transient 오류를 해제한다(`true`).
  - `{ type: 'chat:ignoreChanged', name: string(min 1, max 40), change: 'added'|'removed' }` — 듣기거부 토글 결과. 클라는 `<name>님을 이야기 듣기 거부 대상에 추가합니다.`·`…에서 삭제합니다.`를 그린다. transient 오류를 해제한다(`true`).
  - **알려진 원본 차이(#533 DM 투명에서 다룬다)**: `chat:told`의 가림은 `isInvisibleTo` 기준이라 원본 `crt_str`보다 좁다(발신자의 DM 투명 PDMINV와 본인 가림은 반영하지 않는다). `chat:tellSent.targetName`은 항상 실명이다. 둘 다 DM 전용 경우다.
  - 입력란(`commandLine/interpretChatCommand.ts`)은 자유 텍스트 채팅 동사(잡담·잡·환호·외쳐·표현·얘기·이야기·대답·`/`)의 마지막 단어를 기존 동사 해석기로 풀어 원문(동사 앞 head)을 그대로 보낸다. 듣기거부는 토크나이저 경로라 첫 인자만 대상으로 보내고, 인자가 없으면 목록을 요청한다. 빈 본문·대상 없음(`무슨 말을 하시려구요?`·`무슨말을 외치려구요?`·`무슨말을 표현하시려구요?`·`무슨 말을 전하시려구요?`·`누구에게 말을 전하시려구요?`)과 상한 초과(`너무 깁니다.`)는 송신 없이 **클라이언트에서 로컬 거부**한다. 상한은 shared 와이어 스키마(zod `max` — UTF-16 길이가 넘으면 코드 포인트로 다시 센다)로 판정한다. 말하기 줄(끝 글자 공백·`.`·`!`·`?`)과 `말`·`"`·`'` 동사 줄은 `chat:message{channel:'say'}`로 보내고, 빈 본문은 `뭘 말하고 싶으세요?`로 로컬 거부한다([command-line-verbs.md](command-line-verbs.md) §말하기).
- `{ type: 'progress:trained', level: int(min 1), levelsGained: int(min 0), experience: int(min 0), gold: int(min 0), hpCurrent: int(min 0), mpCurrent: int(min 0), stats: [int×5], prestige: 'invincible'|'caretaker'|'none' }` — 수련 성공 통지. `train()`이 확정한 성장 결과 스냅샷을 본인에게 1회 보낸다.
  - `world:room` 선례를 따라 **`correlationId`를 싣지 않는다**. 상태 이벤트이기 때문이다. 거부할 때만 `error`로 상관 키를 돌려준다.
  - train이 실제로 바꾸는 필드만 싣는다. 전체 캐릭터 상태 직렬화는 후속 토픽이 맡는다.
  - `levelsGained`가 0이어도 유효하다. 승급(무적·초인) 경로는 레벨을 올리지 않고 전이만 하기 때문이다.
  - `stats`는 `characterSchema.stats`와 같은 5-튜플이며, numeric 하한도 `characterSchema`를 그대로 따른다. 클라 `wsClient`가 인바운드 프레임을 이 스키마로 `safeParse`하므로, 형식상의 일치가 아니라 실제 입력 검증 지점이다.
  - 기준은 [`progression.md`](progression.md)다.
- `{ type: 'progress:classChangeComposing' }` · `{ type: 'progress:classChanged' }` — 직업전환(#346) 본인 상태 이벤트. 필드가 없고 `correlationId`를 싣지 않으며, 결과 수치는 뒤이은 `character:stats`가 싣는다. 기준은 [`growth-personal-commands.md`](growth-personal-commands.md)다.
- `{ type: 'character:title', change: 'current'|'set'|'cleared', name: string(min 1), class: int, level: int(min 1), title: string | null }` · `{ type: 'character:described', description: string }` — 칭호·묘사(#346) 본인 상태 이벤트. 명령마다 둘 가운데 1건이 본인에게만 가고 `correlationId`를 싣지 않는다. 칭호를 바꾼 `set`과 `cleared`에는 `character:stats`가 뒤따른다(#459). `title`이 `null`이면 클라이언트가 직업·레벨 칭호를 그린다. 기준은 [`growth-personal-commands.md`](growth-personal-commands.md)다.

- `{ type: 'progress:studied', spellNo: int(0..127), spellName: string(min 1), spells: [int(0..255) × 16], consumedObjectId: string(min 1) }` — 비법서 연마 성공 통지(#120). `study()`가 확정한 지식 상태를 본인에게 1회 보낸다.
  - `progress:trained` 선례를 따라 **`correlationId`를 싣지 않는다**(상태 이벤트).
  - `spells`는 갱신된 주문 지식 비트마스크 전체다. `consumedObjectId`는 소멸한 비법서의 인스턴스 id이며, 클라가 인벤 뷰에서 해당 항목을 지우는 데 쓴다.
  - `spellNo` 상한과 `spells` 길이는 모듈 상수 `SPELL_MASK_BYTES = 16`에서 파생한다. 이 상수는 `magic/spellStore.ts`·`schema/character.ts`와 같은 값이지만, import하지 않고 따로 선언한다. 와이어 계약이 도메인 상수를 따라 조용히 바뀌면 안 되기 때문이다(바뀌면 version bump 대상).
  - 형태가 어긋나면 `events.test.ts`의 `characterSchema.spells` 교차 드리프트 테스트가 잡는다.
  - 기준은 [`magic-progression.md`](magic-progression.md)다.
- 전수 결과 세 종(#119) — 원본 `teach`가 세 수신자에게 서로 다른 문장을 보내므로 수신자별 variant로 나눈다. 셋 다 상태 이벤트라 `correlationId`를 싣지 않는다. `spellNo` 상한은 `progress:studied`처럼 `SPELL_MASK_BYTES`에서 파생한다.
  - `{ type: 'progress:taught', targetName: string(min 1), spellNo: int(0..127), spellName: string(min 1) }` — 시전자 통지(`magic1.c:241`).
  - `{ type: 'progress:learned', teacherName: string(min 1) | null, spellNo: int(0..127), spellName: string(min 1), spells: [int(0..255) × 16] }` — 대상 통지(`magic1.c:238`). `spells`는 전수 후 대상 주문 지식 비트마스크 전체다(`progress:studied`와 같은 형태, 교차 테스트가 강제). `teacherName`이 `null`이면 시전자가 대상에게 투명하다는 뜻이고 클라는 `누군가가`로 표시한다(`magic:received.actor` null 선례).
  - `{ type: 'progress:teachObserved', teacherName: string(min 1), targetName: string(min 1), spellName: string(min 1) }` — 같은 방 관찰자 통지(`magic1.c:244`, 시전자·대상 제외). 투명한 당사자를 못 보는 관찰자에게는 보내지 않으므로 이름은 non-null이다.

- `{ type: 'combat:weaponDropped' }` — 무기 떨굼 통지. 공격 실수로 든 무기를 떨어뜨린 **본인에게만** 1회 보낸다. 필드가 없고, 착용이 풀린 무기는 바로 앞의 `inventory:updated`가 알린다. 클라는 `당신은 무기를 떨어뜨렸습니다.`를 그린다.
  - **순서**: 공격 결과(`combat:attacked`·`combat:pvpAttacked`·`combat:round`) → `inventory:updated` → `combat:weaponDropped` → `character:stats`다. 자동 반격에서 스탯이 바뀌지 않은 사람에게는 `character:stats`가 없다.
  - **`correlationId`를 싣지 않는다**(상태 이벤트). 명령 없이도 오므로 **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['combat:weaponDropped'] = false`). `공격` 명령에서는 함께 오는 공격 결과가 해제한다. 전투 탭 대상이다.
  - 기준은 [`combat.md`](combat.md) §무기 떨굼이다.
- `{ type: 'combat:flee', outcome: {kind:'fled', direction: string(min 1)} | {kind:'failed'} | {kind:'bounced', reason: string(min 1)}, expLost: int(min 0) }` — 도망 결과 통지(#198). 명령이 출구 판정까지 간 경우 도망한 **본인에게만** 1회 보낸다. `outcome`은 `kind`로 판별하는 유니온이다.
  - `fled`: 도망 성공. `direction`은 떠난 출구 이름(`ExitEdge.name`)이다. `failed`: 후보 출구가 없거나 모든 굴림이 실패해 그 자리에 남았다. `bounced`: 출구는 정했지만 대상 방(지도 없음·레벨 제한·정원)에 막혀 되돌아왔고 `reason`이 표시 문구다.
  - `expLost`는 이번 도망으로 잃은 경험치(팔라딘 level>20)다. `bounced`여도 손실은 유지된다.
  - **응답 순서**: `fled`는 `combat:flee` → (잃었으면) `character:stats` → 도착 방 `world:room`, `failed`·`bounced`는 `combat:flee` → (잃었으면) `character:stats`다.
  - `combat:attacked` 선례를 따라 **`correlationId`를 싣지 않는다**(상태 이벤트). 거부(비전투)만 `error`로 상관 키를 반향한다. 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['combat:flee'] = true`, `failed`·`bounced` 포함).
  - 출발 방의 다른 점유자는 이 이벤트가 아니라 `world:presence` `moved-out`(`fled: true`)을 받는다.
  - **자동 도주 push 경로(#198)**: 몬스터 근접에 맞은 PWIMPY·PFEARS 플레이어가 자동으로 도망하면 서버가 명령과 같은 실행 코어의 결과를 위 응답 순서 그대로 본인에게 push한다. 자동임을 표시하는 필드는 없고, 클라 분류(전투 탭 대상 true, transient 오류 해제 true)도 명령 경로와 같다. 자동 경로의 실행 실패는 이벤트 없이 서버 로그로만 남는다. 기준은 [`combat.md`](combat.md) §자동 도주다.
- `{ type: 'combat:upDmgResult', succeeded: boolean }` — 잠력격발 본인 결과 통지(#249). `combat:upDmg`가 성공 굴림까지 간 경우 **본인에게만** 1회 보낸다(핸들러 반환). `succeeded`는 굴림 성공 여부다.
  - 성공 응답은 `combat:upDmgResult` → `character:stats`(늘어난 최대치·회복된 현재치) 순서이고, 실패는 `combat:upDmgResult` 1개다.
  - 상태 이벤트라 **`correlationId`를 싣지 않는다**. 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['combat:upDmgResult'] = true`, 실패도 해제). 전투 탭 대상이다(`combatLogFilter` true).
  - 클라는 성공이면 `당신은 자신의 혈도를 짚으며 몸의 잠력을 격발시킵니다.`와 `온몸으로 기가 퍼져나가는것을 느낍니다.`를 `joinSentences`로 공백 연결한 한 행으로, 실패이면 `힘을 격발시키는데 실패했습니다.`를 그린다.
- `{ type: 'combat:upDmgObserved', actor: { characterId: string(min 1), name: string(min 1) }, succeeded: boolean }` — 잠력격발 관찰자 통지(#249). 같은 방의 **본인을 뺀** 점유자 각자에게 1건씩 보낸다(`world:hideObserved` 선례). 이름을 해석하지 못하면 생략한다. 행위자가 투명(PINVIS)이면 PDINVI가 없는 수신자에게는 보내지 않는다(#259). 원본은 "누군가"로 알리지만 포트는 이름을 가리지 않고 송신을 생략한다.
  - 문장 전용이다. 클라는 `X이/가 자신의 혈도를 짚으며 힘을 끌어들입니다.`(`succeeded`) 또는 `X이/가 잠력격발을 시도합니다.`를 그린다.
  - **`correlationId`를 싣지 않는다.** **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['combat:upDmgObserved'] = false`). 전투 탭 대상이다.
- `{ type: 'combat:upDmgExpired' }` — 잠력격발 만료 통지(#249). 만료 정리 루틴이 효과를 정리했을 때 **본인에게만** 1회 보낸다. 필드가 없다(원본 문구에 인자가 없다). 기본 최대치로 돌아간 값은 이어서 오는 `character:stats`가 알린다.
  - 클라는 `당신의 기가 빠져나갑니다.`를 그린다. 시스템 통지라 **transient 오류를 해제하지 않고**(`CLEARS_TRANSIENT_ERROR['combat:upDmgExpired'] = false`) `correlationId`도 싣지 않는다. 전송은 보장하지 않는다(소켓 없음·재시작 경계에서 누락·재통지 가능).
- 직업 대기 공유 기술 이벤트 두 종(v53) — `skill:turnCooldownResult`(본인)·`skill:turnCooldownObserved`(같은 방 관찰자)와 `world:unveiled.cause`의 `'turnCooldown'`. 수신자별 순서·문구는 [`class-skills.md`](class-skills.md)가 담당한다.
- 직업 전투 기술 이벤트 세 종(v51, `protocol/skillEvents.ts`) — `skill:meleeResult`(본인)·`skill:meleeReceived`(사람 피해자)·`skill:meleeObserved`(같은 방 관찰자)와 `world:unveiled.cause`의 `'skill'`. 상태 이벤트라 `correlationId`가 없고 수신자별 순서·문구는 [`class-skills.md`](class-skills.md)가 담당한다.
- 직업 자기 강화 기술 이벤트 세 종(v48, `protocol/skillEvents.ts`) — `{ type: 'skill:selfBuffResult', skill, succeeded }`(본인), `{ type: 'skill:selfBuffObserved', skill, actor: { characterId, name }, succeeded }`(같은 방 다른 플레이어), `{ type: 'skill:selfBuffExpired', skill }`(본인, 만료 1건마다). 모두 상태 이벤트라 `correlationId`를 싣지 않는다. 응답 순서·문구·투명 필터 등 상세는 [`class-skills.md`](class-skills.md)가 담당한다.
- `{ type: 'character:options', wimpy: int(min 2) | null, familyRecall: boolean, tells: boolean, broadcast: boolean, cheer: boolean }` — 설정 목록(#198, v46에서 `familyRecall` 필수, v47에서 `tells`·`broadcast`·`cheer` 필수). `character:setOption` 결과로 **본인에게만** 1회 보낸다(핸들러 반환). 원본 `flag_list()`의 변환이고 수신 거부 세 줄·도망수치·패거리귀환 줄만 싣는다. `wimpy`는 해석된 임계값, 꺼짐은 `null`이다. `familyRecall`은 키 없음을 `false`로 싣는다(패거리 해체 뒤 남은 `true`는 그대로 싣는다). `tells`·`broadcast`·`cheer`는 듣는 중(거부 필드 꺼짐·없음)이면 `true`다.
  - 클라는 로그 안의 표로 그리거나, 값이 바뀌었으면 바뀐 것만 한 줄로 그린다. `character:optionSet` 바로 뒤에 온 목록은 그리지 않는다. 값의 글은 `설정`·`미설정`이고 도망수치는 수 또는 `미설정`이다. 규칙은 [`transport-shell.md`](transport-shell.md#로그-안의-표)에 있다. 미이식 키 줄과 꼬리 `[설정 도움말]…` 줄은 내지 않는다.
  - 상태 이벤트라 **`correlationId`를 싣지 않는다**. 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['character:options'] = true`). 비전투 결과라 전투 탭 대상이 아니다(`combatLogFilter` false).
- `{ type: 'character:optionCleared', option: 'wimpy'|'familyRecall'|'manualAttack'|'tells'|'broadcast' }` — 해제 결과(#198, v47에서 `tells`·`broadcast` 추가, `cheer` 없음). `character:clearOption`이 **본인에게만** 1회 보낸다. 클라는 원본 문구를 그린다 — `도망수치 설정이 해제되었습니다.`·`광장으로 귀환합니다.`·`이제부터 자동으로 공격합니다.`·`이제부터 개인적인 이야기를 듣습니다.`·`이제부터 잡담을 듣습니다.`.
  - **`correlationId`를 싣지 않는다.** transient 오류를 해제하고(`CLEARS_TRANSIENT_ERROR['character:optionCleared'] = true`) 전투 탭 대상이 아니다(`combatLogFilter` false).
- `{ type: 'character:optionSet', option: 'familyRecall'|'manualAttack', outcome: 'set'|'notInFamily' }` — 설정 결과 원문 줄(#206). 패거리귀환·수동공격 설정이 `character:options`보다 **먼저** 보낸다. `option`은 `z.enum(['familyRecall', 'manualAttack'])`로 고정한다(`optionKeySchema` 파생이면 수신 거부 키까지 와이어가 조용히 넓어진다, #37). `notInFamily`는 패거리원이 아닐 때의 패거리귀환 거부뿐이다(`manualAttack`+`notInFamily`는 `refine`이 거부). 클라 문구는 `패거리 존으로 귀환을 합니다.`(familyRecall/set), `당신은 패거리에 가입되어 있지 않습니다.`(familyRecall/notInFamily), `수동으로 공격합니다.`(manualAttack/set)다. `correlationId`를 싣지 않고, transient 오류를 해제하며(`CLEARS_TRANSIENT_ERROR['character:optionSet'] = true`) 전투 탭 대상이 아니다(`combatLogFilter` false).
- `{ type: 'alias:table', reason: 'sync'|'list'|'set'|'deleted', entries: {name, body}[] (≤50) }` — 줄임말 표 전체(#206, v50, `protocol/aliasEvents.ts`). `alias:*` 명령 결과로 **본인에게만** 보낸다. `correlationId`를 싣지 않고, transient 오류를 해제하며(`CLEARS_TRANSIENT_ERROR['alias:table'] = true`) 전투 탭 대상이 아니다. 클라는 받을 때마다 스냅샷 `aliases`를 통째로 바꾸고 `sync`는 로그 줄을 그리지 않는다([`command-aliases.md`](command-aliases.md)).
- `{ type: 'session:farewell' }` — 끝 통과 작별(#206). 필드가 없고 종결 직전 마지막 프레임이다. 클라는 `안녕히 가십시요!`를 그린다. `correlationId`를 싣지 않고 transient 오류를 해제하며(`CLEARS_TRANSIENT_ERROR['session:farewell'] = true`) 전투 탭 대상이 아니다(`combatLogFilter` false).
- `{ type: 'character:saved' }` — 저장 완료(#206). 필드가 없다. 클라는 `저장하였습니다.`를 그린다. `correlationId`를 싣지 않고 transient 오류를 해제하며(`CLEARS_TRANSIENT_ERROR['character:saved'] = true`) 전투 탭 대상이 아니다(`combatLogFilter` false).
- `{ type: 'combat:attacked', targetName: string(min 1), targetInstanceId: string(min 1), hit: boolean, damage: int, critical: boolean, fumble: boolean, died: boolean, attacks: {hit, damage, critical, fumble, durabilityHit, weaponDropped}[], targetHealth: healthBar | null }` — 공격 결과 통지(#121). 공격한 본인에게 1회 보낸다.
  - `targetHealth`는 맞은 대상의 체력 막대 `{ cells: 0~15 정수, tier: 'cyan' | 'green' | 'yellow' | 'magenta' | 'red' }`(`protocol/healthBar.ts`, strict)다. `hit`이 true일 때만 있고 아니면 `null`이며, 어긋나면 스키마가 거부한다. `combat:pvpAttacked`, `combat:round`의 `counter`, `skill:meleeResult`, `magic:cast{hit}`도 같은 막대를 싣고, 피해자와 관찰자의 이벤트에는 없다. 읽는 때와 경로는 [`combat.md`](combat.md) §대상의 체력 막대가 기준이다(#553).
  - `world:room` 선례를 따라 **`correlationId`를 싣지 않는다**(상태 이벤트).
  - `targetInstanceId`를 이름과 함께 싣는 이유는, 같은 이름의 몬스터가 방에 여럿일 때 클라가 어느 개체를 맞혔는지 짝지어야 하기 때문이다.
  - `attacks`는 타격별 배열이다. 잠력격발(`PUPDMG`) 중인 무적·초인의 다중공격이 성립하면 원소가 둘 이상이고, 그 밖에는 1개다. 배열 형태가 처음부터 고정돼 있어 타수가 늘어도 version bump가 필요 없었고, #61이 타격별 연출을 붙일 때도 같다.
  - 서버측 원천은 `combat/resolveAttack.ts`의 `AttackDescriptor`다. shared는 server를 import할 수 없으므로, 일치 여부는 반대편(`combat/attackDescriptorWire.test.ts` 컴파일타임 대조)에서 강제한다.
  - 기준은 [`combat.md`](combat.md)다.
- `{ type: 'combat:observed', attacker: { characterId: string(min 1), name: string(min 1) }, targetName: string(min 1), targetInstanceId: string(min 1), hit: boolean, damage: int, critical: boolean, died: boolean, attacks: {hit, damage, critical, fumble, durabilityHit, weaponDropped}[] }` — 공격 관찰자 통지(#186). 플레이어 공격 명령이 게이트를 통과할 때마다 **공격자를 뺀** 같은 방 점유자 각자에게 1건씩 보낸다. 몬스터가 죽었으면 이어서 `world:room`을 같은 수신자에게 보낸다.
  - `attacker`는 공격자를 식별한다. 서버가 공격자 이름을 해석하지 못하면 이 이벤트를 생략한다.
  - `targetName`·`targetInstanceId`·`hit`·`damage`·`critical`·`died`·`attacks`는 `combat:attacked`의 같은 필드와 같은 값이다. `attacks` 원소 스키마는 두 variant가 같은 상수 하나(`wireAttackSchema`)를 참조한다. `wireAttackSchema`는 `protocol/wireAttack.ts`에 정의하고 `events.ts`가 import해 다시 export한다(PvP 이벤트 모듈과의 순환 import를 막는다).
  - **top-level `fumble`을 싣지 않는다.** 관찰자에게 필요한 요약이 아니다(타격별 `attacks[].fumble`은 그대로 싣는다). `durabilityHit`은 무기 파손 신호가 아니다.
  - 빗맞음도 보낸다(`hit: false`).
  - `combat:attacked` 선례를 따라 **`correlationId`를 싣지 않는다**(상태 이벤트). 공격자 본인에게는 보내지 않는다.
  - `combat:attacked`와 별개 타입이라 클라가 본인 공격과 관찰을 타입으로 구분한다.
  - 기준은 [`combat.md`](combat.md)다.
- `{ type: 'combat:aggro', creature: { instanceId: string(min 1), name: string(min 1) }, target: { characterId: string(min 1), name: string(min 1) } }` — 선공 시작 통지(#195). 공격형 몬스터가 몬스터 tick에서 선공 표적에게 적대를 걸 때마다 방 점유자 전원(표적 포함)에게 **같은 페이로드**로 1건씩 보낸다. correlationId는 싣지 않는다(tick 통지).
  - 클라이언트는 `target.characterId`를 자기 id와 비교해 "X이/가 당신을 공격합니다." 또는 "X이/가 Y을/를 공격합니다."를 고른다.
  - 선공 tick에는 타격이 없으므로 결과 필드가 없다. 실제 타격은 몬스터의 다음 행동 시각에 `combat:round`가 알린다.
  - 서버가 몬스터나 표적 이름을 해석하지 못하면(빈 문자열 포함) 이 통지를 생략한다. 적대 등록은 그대로 일어난다.
- `{ type: 'combat:drainObserved', creature: { instanceId: string(min 1), name: string(min 1) }, target: { characterId: string(min 1), name: string(min 1) } }` — 경험치 흡수의 관찰자 통지(#396). 몬스터의 근접이 경험치를 흡수하면 싸운 방에서 **표적을 뺀** 점유자에게 1건씩, 그 라운드의 `combat:round`보다 먼저 보낸다. correlationId는 싣지 않는다(tick 통지).
  - 양은 싣지 않는다. 원본도 방에는 사실만 알린다. 표적 본인은 `combat:round`의 `expDrained`로 받는다.
  - 표적이 투명해 보이지 않는 관찰자에게는 보내지 않고, 몬스터나 표적 이름이 비면 통지를 생략한다.
  - 일시 오류를 해제하지 않는다(본인 조작 결과가 아니다).
- PvP 이벤트 3종(`protocol/pvpEvents.ts`) — 근접 공격의 사람 대상이 게이트를 통과할 때 수신자별로 나뉜다. 세 variant는 판정 필드 `hit: boolean, damage: int, critical: boolean, died: boolean, attacks: {hit, damage, critical, fumble, durabilityHit, weaponDropped}[]`(원소는 `wireAttackSchema`)를 공유하고 모두 strict다. 상태 이벤트라 **`correlationId`를 싣지 않는다**(거부는 기존 `error{rule_rejected}`가 상관 키를 반향한다). 빗맞음도 보낸다. 기존 `combat:attacked`·`combat:observed`는 몬스터 `instanceId`가 계약이라 바꾸지 않는다.
  - `{ type: 'combat:pvpAttacked', target: occupantRef, …판정, fumble: boolean, targetHealth: healthBar | null }` — 공격자 본인에게 1건(핸들러 반환, 사망 갈래는 push). `fumble`과 `targetHealth`(`hit`이 true일 때만 막대)는 본인 정보라 이 이벤트에만 있다. 본인 조작 결과라 transient 오류를 해제한다(`CLEARS_TRANSIENT_ERROR['combat:pvpAttacked'] = true`).
  - `{ type: 'combat:pvpReceived', attacker: occupantRef | null, …판정 }` — 피해자에게 1건. 공격자가 피해자에게 투명(PINVIS이고 피해자에게 PDINVI 없음)이면 `attacker`는 `null`이다. null을 허용하는 것은 이 이벤트뿐이다. transient 오류를 해제하지 않는다(`false`).
  - `{ type: 'combat:pvpObserved', attacker: occupantRef, target: occupantRef, …판정 }` — 공격자·피해자를 **뺀** 같은 방 점유자 각자에게 1건씩. 공격자나 피해자 중 한쪽이라도 그 관찰자에게 투명이면(PDINVI 없음) 보내지 않는다(null로 가리지 않고 송신을 생략한다). transient 오류를 해제하지 않는다(`false`).
  - 세 이벤트 모두 전투 탭 대상이다(`combatLogFilter` true). 방 상태를 고치지 않는다 — 피해자 퇴장은 뒤이은 presence·`world:room`이 반영한다.
  - 사망 갈래의 소켓별 순서는 공격자 `pvpAttacked{died}` → `character:stats` → 피해자 퇴장 presence → `world:room`, 피해자 `pvpReceived{died}` → 부활 알림 → `inventory:snapshot{death}` → `character:stats`, 관찰자 `pvpObserved{died}` → 피해자 퇴장 presence → `world:room`이다.
  - 기준은 [`combat.md`](combat.md) §근접 공격의 사람 대상이다.
- `{ type: 'magic:cast', outcome, spellName: string(min 1), ... }` — 주문 시전 본인 결과(#122). `progress:cast`가 시전 판정까지 간 경우 **본인에게만** 1회 보낸다(핸들러 반환). `outcome`으로 판별하는 유니온이며 각 variant는 strict라 해당하지 않는 필드를 거부한다.
  - `hit`(몬스터나 다른 사람 대상): `targetName: string(min 1)`, `damage: int`, `killed: boolean`, `targetHealth: healthBar`(명중에만 있는 갈래라 `null`이 없다)
  - `self`(자기대상): `damage: int`, `clampedToOne: boolean` — 자기대상은 사망하지 않아 HP가 1에서 멈췄는지만 싣는다.
  - **아이템 경로 필드(#205)**: `hit`·`self`·`failed`·`restored`·`debuffed`·`buffed`는 선택 필드 `delivery: 'scroll' | 'potion' | 'wand'`를 가진다. 생략이 CAST이고 `cast` 명시는 거부한다. `restored`·`buffed`·`debuffed`는 선택 필드 `notice`도 가진다(`delivery`가 있을 때만 허용). `restored`는 `'item' | 'itemAfflicted' | 'silent'`, `buffed`는 `'item' | 'itemAnnounced'`, `debuffed`는 `'silent'`이고 생략이 CAST 문구다. `mage-only`에는 두 필드가 없다. 관찰·대상 통지(`magic:observed`·`magic:received`·`magic:buffReceived`·`magic:buffObserved`·`magic:debuffObserved`·`magic:pvpReceived`·`magic:pvpObserved`·`magic:debuffReceived`)는 경로 필드를 싣지 않는다. 사람 대상이면 `hit`·`debuffed`의 `targetName`은 피해자 이름이다.
  - `failed`: 주문 실패(`spell_fail`). 추가 필드 없음
  - `mage-only`: tier5 도술사 전용 주문을 다른 클래스가 시전. 추가 필드 없음
  - `debuffed`(디버프 주문, #230): `targetName: string(min 1)`, `effect: DebuffEffectKind`, `resisted: boolean`. 몬스터 대상에 걸렸거나(`resisted: false`) 대상이 반탄·면역했다(`resisted: true`). 디버프의 spell_fail은 `failed`를 그대로 쓴다.
    - `DebuffEffectKind` = `'befuddle' | 'blind' | 'charm' | 'drainExp' | 'fear' | 'silence'`(`debuffEffectKindSchema`, `magic:debuffObserved`와 공유).
    - `resisted: true`는 `fear`(MPERMT 면역)·`charm`(레벨·MNOCHA 반탄)에서만 허용한다(`refine`, 경로 `resisted`).
    - 백치술 손실량은 싣지 않는다. 오라클은 손실량을 대상에게만 출력하고 시전자·관찰자에게는 출력하지 않는다(magic7.c:508-517).
  - `restored`(지원 주문 성공, #228): `target: SupportTarget`, `effect: SupportEffect`. 지원 주문의 spell_fail은 `failed`를 그대로 쓴다.
    - `SupportTarget`(`kind` 판별, strict): `{kind:'self'}` · `{kind:'player', name: string(min 1)}` · `{kind:'room'}`(전회복). 대상 id는 싣지 않는다.
    - `SupportEffect`(`kind` 판별, strict, `magic:received`와 같은 `supportEffectSchema` 상수를 공유): `{kind:'heal', amount: int(min 0)}`(회복·원기회복·전회복) · `{kind:'fullHeal'}`(완치) · `{kind:'restore', amount: int(min 0), manaRestored: boolean}`(도력반, `manaRestored: false`는 오라클의 "아무 반응 없음" 분기) · `{kind:'cure', status: 'poison' | 'disease' | 'blind'}`(해독·치료·개안술).
    - `SupportEffect`의 나머지 두 kind(#405): `{kind:'uncurse'}`(저주해소) · `{kind:'teleport', resisted: boolean}`(축지법, `true`는 대상이 버텨 옮기지 못함). `magic:cast` restored에서 두 kind의 `target`은 `room`이 아니어야 하고, `resisted: true`는 `target.kind`가 `player`일 때만 받는다.
    - **`amount`는 최대 HP 상한을 적용하기 전의 굴림값이다**(`max(0, 굴림)`). 실제 HP 증가량과 다를 수 있다. 정확한 현재 HP는 `character:stats`가 싣는다.
  - `buffed`(버프 주문 적용, #229): `target: BuffTarget`, `effect: BuffEffectKind`, `extended: boolean`. 버프의 spell_fail은 `failed`를 그대로 쓰고, 마나 부족·습득 거부·대상 없음·은둔법 전투 중 거부는 `error{rule_rejected}`다.
    - `BuffTarget`(`kind` 판별, strict): `{kind:'self'}` · `{kind:'player', name: string(min 1)}`. 방 전체·몬스터 대상은 버프에 없다. 대상 id는 싣지 않는다.
    - `BuffEffectKind` = `'light' | 'protection' | 'bless' | 'invisibility' | 'detectInvisible' | 'detectMagic' | 'levitate' | 'resistFire' | 'fly' | 'resistMagic' | 'knowAlignment' | 'resistCold' | 'breatheWater' | 'earthShield'`(`buffEffectKindSchema`, 주문과 1:1이며 `magic:buffReceived`·`magic:buffObserved`와 공유). 클라이언트는 한글 주문명이 아니라 이 값으로 문구를 고른다.
    - `extended`는 CAST이고 시전 방이 RPMEXT인지다(아이템 경로는 항상 `false`). 클라이언트가 주문별 RPMEXT 원문 줄을 붙일지 정한다(시전자에게만 나가므로 대상·관찰자 이벤트에는 싣지 않는다).
    - 발광(`light`)은 자기 시전만 있어 `target.kind: 'player'`와의 조합을 거부한다(`refine`, 경로 `target`).
  - `damage`에 하한을 두지 않는다(`combat:attacked` 선례). **`correlationId`를 싣지 않는다**(상태 이벤트). 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['magic:cast'] = true`).
- `{ type: 'magic:received', actor: { characterId: string(min 1), name: string(min 1) } | null, spellName: string(min 1), effect: SupportEffect }` — 지원 주문 대상 통지(#228). `actor`는 시전자다.
  - `actor`가 `null`이면 시전자가 그 수신자에게 투명(PINVIS이고 수신자에게 PDINVI가 없음)이라는 뜻이다(#229, v24). 송신은 막지 않고 이름만 비운다. 클라이언트는 "누군가"로 그린다. 오라클 `%M`이 수신자에게 투명한 시전자를 "누군가"로 찍는 동작이다(misc.c:138-140). PDINVI 수신자의 이름 뒤 "(*)" 표지는 싣지 않는다.
  - 타인 시전의 대상, 그리고 전회복에서 시전자를 뺀 방 안 플레이어 각자에게 1건씩 보낸다. **실제로 효과가 반영된 대상에게만** 보낸다(시전 사이 라이브에서 이탈한 대상은 반영과 통지가 모두 빠진다). 시전자 본인에게는 보내지 않는다(본인은 `magic:cast restored`를 받는다).
  - **`correlationId`를 싣지 않는다.** 다른 사람이 일으킨 상태 통지이고 **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['magic:received'] = false`, `magic:observed` 선례).
- `{ type: 'magic:observed', actor: { characterId: string(min 1), name: string(min 1) }, spellName: string(min 1), target: { kind: 'self' } | { kind: 'creature', name: string(min 1) } | { kind: 'player', name: string(min 1) }, killed?: boolean }` — 주문 시전 관찰자 통지(#122, `player` target은 #228). 시전자를 뺀 같은 방 점유자 각자에게 1건씩 보낸다. 서버가 시전자 이름을 해석하지 못하면 생략한다.
  - **공격 주문은 `hit`·`self` 결과에만** 보낸다. `failed`·`mage-only`는 오라클도 시전자에게만 출력하므로 관찰자에게 보내지 않는다.
  - **지원 주문은 `restored` 중 자기 시전·타인 시전에만** 보낸다(전회복과 `failed`에는 보내지 않는다). 수신자는 아래 표를 따른다.
  - `killed` 규칙: `target.kind === 'creature'`이면 **필수**, `'self'`·`'player'`이면 **금지**한다(`refine`, 경로 `killed`). 자기대상·지원 주문은 사망이 없기 때문이다. 추론 타입은 `killed?: boolean`으로 느슨하므로 정확한 판별 타입 `MagicObservedEvent`(target 세 갈래 모두 포함)와 같은 판정을 쓰는 타입 가드 `isWellFormedMagicObserved`를 함께 export한다.
  - **`correlationId`를 싣지 않는다.** 다른 사람이 일으킨 상태 통지이고 **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['magic:observed'] = false`, `combat:observed` 선례).
- `{ type: 'magic:debuffObserved', actor: { characterId: string(min 1), name: string(min 1) }, spellName: string(min 1), effect: DebuffEffectKind, targetName: string(min 1), resisted: boolean }` — 디버프 시전 관찰자 통지(#230). 시전자를 뺀 같은 방 점유자 각자에게 1건씩 보낸다. 서버가 시전자 이름을 해석하지 못하면 생략한다.
  - **디버프 적용 전부와 이혼대법 반탄에만** 보낸다. spell_fail과 공포 면역은 오라클도 시전자에게만 출력하므로 보내지 않는다. 그래서 `resisted: true`는 `charm`에서만 허용한다(`refine`, 경로 `resisted`).
  - `magic:observed`의 creature·`killed` refine을 건드리지 않으려고 별도 이벤트로 둔다.
  - **`correlationId`를 싣지 않는다.** 다른 사람이 일으킨 상태 통지이고 **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['magic:debuffObserved'] = false`, `magic:observed` 선례).
  - 사람 대상 디버프의 관찰자도 이 이벤트를 받는다(시전자·피해자 제외, 둘 중 하나라도 못 보는 관찰자는 제외). 피해자는 아래 `magic:debuffReceived`를 받는다.
- PvP 주문·디버프 이벤트 3종(`protocol/pvpMagicEvents.ts`, v44) — 공격 주문·디버프가 사람을 대상으로 할 때 피해자·관찰자에게 나간다. 모두 strict이고 상태 이벤트라 **`correlationId`를 싣지 않으며 transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR` 셋 다 `false`). 거부는 기존 `error{rule_rejected}`가 상관 키를 반향한다. 시전자 본인 결과는 기존 `magic:cast`(`hit`·`debuffed`, `targetName`은 피해자 이름)가 담는다. 셋 다 전투 탭 대상이다(`combatLogFilter` true).
  - `{ type: 'magic:pvpReceived', actor: { characterId, name } | null, spellName: string(min 1), damage: int(min 0), died: boolean }` — 공격 주문 피해자 1명에게 1건. 시전자가 피해자에게 투명하면 `actor`는 `null`이다(`magic:received` 선례, 클라이언트는 "누군가"로 그린다).
  - `{ type: 'magic:pvpObserved', actor: occupantRef, target: occupantRef, spellName: string(min 1), died: boolean }` — 시전자·피해자를 **뺀** 같은 방 점유자 각자에게 1건씩. 둘 중 하나라도 그 관찰자에게 투명하면 보내지 않으므로 `actor`·`target`은 null이 아니다. 원본 방 문구에 피해량이 없어 `damage`를 싣지 않는다. 처치(`died: true`)면 뒤에 피해자 퇴장 presence·`world:room`이 따른다.
  - `{ type: 'magic:debuffReceived', actor: { characterId, name } | null, spellName: string(min 1), effect: DebuffEffectKind, resisted: boolean, expLoss?: int(min 0) }` — 디버프 피해자 1명에게 1건. `refine` 두 개: `resisted: true`는 `effect`가 `charm`일 때만 허용(이혼대법 반탄, 경로 `resisted`), `expLoss`는 `effect`가 `drainExp`이고 `resisted: false`일 때만 필수이고 그 밖에는 금지(경로 `expLoss`). spell_fail은 알리지 않는다.
  - 소켓별 순서: 공격 주문 피해자 `magic:pvpReceived` → `character:stats`(처치면 `pvpReceived{died}` → 부활 알림 → `inventory:snapshot{death}` → `character:stats`), 디버프 피해자 `magic:debuffReceived` → (문서가 바뀐 효과면) `character:stats`, 관찰자 공격 주문 `magic:pvpObserved`·디버프 `magic:debuffObserved`.
  - `magic:cast`·`magic:observed`·`magic:debuffObserved` 스키마는 바꾸지 않는다(`magic:observed`의 `player` 대상은 지원 주문용으로 `killed` 금지 refine을 유지한다).
  - 기준은 [`magic.md`](magic.md) §공격 주문의 사람 대상·§디버프 주문 경로다.
- `{ type: 'magic:buffReceived', actor: { characterId: string(min 1), name: string(min 1) } | null, spellName: string(min 1), effect: BuffEffectKind }` — 버프 주문 대상 통지(#229). 타인 시전의 대상 1명에게만 보낸다.
  - `actor`는 시전자다. `null`이면 시전자가 대상에게 투명하다는 뜻이고 클라이언트가 "누군가"로 그린다(`magic:received`와 같다). 자기 시전에는 보내지 않는다(본인은 `magic:cast buffed`를 받는다).
  - **적용(`applied`) 결과에만 보낸다**(반영 전에 보내므로 해석과 반영 사이 이탈한 대상에게도 간다). `failed`·거부에는 보내지 않는다. RPMEXT 줄은 시전자에게만 나가므로 싣지 않는다.
  - **`correlationId`를 싣지 않는다.** 다른 사람이 일으킨 상태 통지이고 **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['magic:buffReceived'] = false`, `magic:debuffObserved` 선례). 전투 탭 대상이다(`combatLogFilter`는 true).
- `{ type: 'magic:buffObserved', actor: { characterId: string(min 1), name: string(min 1) }, spellName: string(min 1), effect: BuffEffectKind, target: { kind: 'self' } | { kind: 'player', name: string(min 1) } }` — 버프 시전 관찰자 통지(#229). 시전자(와 타인 시전의 대상)를 뺀 같은 방 점유자 각자에게 1건씩 보낸다. 서버가 시전자 이름을 해석하지 못하면 생략한다.
  - **버프 적용(`applied`)에만** 보낸다. spell_fail은 오라클도 시전자에게만 출력하므로 보내지 않는다.
  - 시전자 또는 플레이어 대상이 그 관찰자에게 투명(PINVIS이고 관찰자에게 PDINVI가 없음)이면 그 관찰자에게는 보내지 않는다. 원본은 "누군가 …"로 알리지만 포트는 이름을 가리지 않고 노출만 막는다. 그래서 `actor`는 `null`이 될 수 없다. 은신(PHIDDN)은 이 필터에 쓰지 않는다.
  - 발광은 자기 시전만 있어 `effect: 'light'`와 `target.kind: 'player'` 조합을 거부한다(`refine`, 경로 `target`). `magic:observed`의 `killed` refine을 건드리지 않으려고 별도 이벤트로 둔다.
  - **`correlationId`를 싣지 않는다.** 다른 사람이 일으킨 상태 통지이고 **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['magic:buffObserved'] = false`, `magic:debuffObserved` 선례). 전투 탭 대상이다(`combatLogFilter`는 true).
- **지원 주문 수신자 표**(#228)

  | 시전 형태 | 시전자 | `magic:received` | `magic:observed` |
  |----------|--------|------------------|------------------|
  | 자기 시전 | `magic:cast restored`(target self) | 없음 | 시전자를 뺀 방 안 전원(target self) |
  | 타인 시전 | `magic:cast restored`(target player) | 대상 1명 | 시전자와 대상을 뺀 방 안 전원(target player) |
  | 전회복 | `magic:cast restored`(target room) | 시전자를 뺀 방 안 라이브 플레이어 전원(각자 1건) | 보내지 않음 |
  | `failed` | `magic:cast failed` | 없음 | 없음 |

  `magic:observed`는 서버가 `magic:received` 수신자를 제외 목록(`alsoExclude`)에 넣어 같은 사람에게 두 이벤트가 가지 않는다.
- **디버프 주문 수신자 표**(#230)

  | 결과 | 시전자 | `magic:debuffObserved`(시전자를 뺀 방 안 전원) |
  |------|--------|-----------------------------------------------|
  | `applied`(6종 모두) | `magic:cast debuffed`(`resisted: false`) | `resisted: false` |
  | 이혼대법 반탄 | `magic:cast debuffed`(`effect: charm`, `resisted: true`) | `resisted: true` |
  | 공포 면역(MPERMT) | `magic:cast debuffed`(`effect: fear`, `resisted: true`) | 보내지 않음 |
  | `failed`(spell_fail) | `magic:cast failed` | 보내지 않음 |

  시전자는 항상 `[magic:cast, character:stats]` 둘을 핸들러 반환으로 받는다. 처치가 없어 `world:room`은 붙지 않는다.
- **버프 주문 수신자 표**(#229)

  | 시전 형태 | 시전자 | `magic:buffReceived` | `magic:buffObserved` |
  |----------|--------|----------------------|----------------------|
  | 자기 시전(`applied`) | `magic:cast buffed`(target self) | 없음 | 시전자를 뺀 방 안 전원(target self). 시전자가 그 관찰자에게 투명이면 제외 |
  | 타인 시전(`applied`) | `magic:cast buffed`(target player) | 대상 1명(시전자가 대상에게 투명이면 `actor: null`) | 시전자와 대상을 뺀 방 안 전원(target player). 시전자 또는 대상이 그 관찰자에게 투명이면 제외 |
  | `failed`(spell_fail) | `magic:cast failed` | 없음 | 없음 |
  | 은둔법 전투 중 거부, 게이트·대상 거부 | `error{rule_rejected}` | 없음 | 없음 |

  시전자는 `[magic:cast, character:stats]` 둘을 핸들러 반환으로 받는다(`buffed`·`failed` 모두). 대상에게 `character:stats`는 보내지 않는다. 버프가 스탯 스냅샷 필드를 바꾸지 않기 때문이다. `magic:buffObserved`는 대상을 제외 목록(`alsoExclude`)에 넣어 같은 사람에게 두 이벤트가 가지 않는다. 대상·관찰자 통지는 효과 반영 전에 보낸다(소켓별 순서만 보장하고 시전자와 수신자 사이 상대 순서는 계약하지 않는다). 은둔법이 반영되면 방의 관찰자 중 PDINVI가 없는 사람에게 `world:presence concealed`가 간다.
- **주문 시전 응답 순서**(소켓별 순서 계약, #122·#228) — 본인은 `magic:cast` → `character:stats`를 핸들러 반환으로 받고, 몬스터를 처치했으면 `world:room`이 마지막에 붙는다(처치 임무를 받았으면 그 앞에 `quest:*`, [`quests.md`](quests.md)). 지원 주문은 `[magic:cast, character:stats]` 둘뿐이다(`restored`·`failed` 모두). 공격 주문의 관찰자(`hit`·`self`에만)는 `magic:observed`를 받고 처치면 이어서 `world:room`을 받는다. 지원 주문의 대상 플레이어는 **`character:stats` → `magic:received`** 순서로 받는다(대상 반영 뒤 stats, 이어서 통지). 순서는 소켓마다 보장하고 시전자와 대상·관찰자 사이의 상대 순서는 계약하지 않는다. 처치 시 오프너 보상을 받은 기여자(시전자 외)에게는 최신 문서 기준 통지가 따로 간다. 대상 stats와 `magic:received`의 송신 실패는 수신자별로 격리되어 다른 수신자·시전자 응답에 영향을 주지 않는다. 버프 주문은 `[magic:cast, character:stats]` 둘뿐이다(#229). 시전자의 투명을 푸는 공격 주문·디버프 4종·근접 공격은 활성 투명이었을 때 응답 맨 앞에 `world:unveiled`가 붙는다(거부 응답 포함).
  - 축지법의 예외(#405): 자기 시전이 성공하면 `[magic:cast, character:stats]` 뒤에 도착 방 `world:room`이 붙는다. 옮겨진 다른 사람은 `character:stats` 없이 `magic:received` → `world:room` 순으로 받고, 저항이면 `magic:received`만 받는다. 저항한 축지법은 `magic:observed`를 보내지 않는다.
- `{ type: 'item:gotGold', name: string, amount: int(min 0), gold: int(min 0) }` — 금화 줍기 성공 통지(#196). **줍는 본인에게만** 1회 보낸다(핸들러 반환).
  - `name`은 주운 금화의 표시 이름(`N냥`), `amount`는 더한 금액, `gold`는 더한 뒤 소지금이다. `progress:trained`처럼 그 연산이 바꾼 필드를 싣는다.
  - `progress:trained` 선례를 따라 **`correlationId`를 싣지 않는다**(상태 이벤트).
  - 본인 조작 성공이라 **transient 오류를 해제한다**(클라이언트 `CLEARS_TRANSIENT_ERROR['item:gotGold'] = true`).
- `{ type: 'item:observed', actor: { characterId: string(min 1), name: string(min 1) }, action: 'get' | 'drop' | 'put' | 'take' | 'wear' | 'remove' | 'wield' | 'hold' | 'bounce' | 'drink', itemNames: string[], containerName: string | null, amount: int(min 1) | null, wearflag: int(1~20) | null }` — 아이템 관찰자 통지(줍기 #196·#222, 버리기·넣기·꺼내기·`모두` #224, 착용·벗기·무장·쥐기·튕김 #201). 착용 계열 action은 `wear`·`remove`·`wield`·`hold`·`bounce`이고 `wearflag`는 단일 착용(`wear`)일 때만 그 아이템의 `wearflag`(문구 선택용), 그 밖의 모든 action(기존 action 포함)과 `모두` 착용은 `null`이다(`refine`: action이 `wear`가 아니거나 `itemNames`가 둘 이상이면 `wearflag`는 `null`). 착용 계열 action은 `itemNames`가 하나 이상이고 `containerName`·`amount`가 `null`이다(`refine`). `wearflag` 범위 1~20은 오라클 착용 슬롯 1..MAXWEAR다. 필수 필드라 기존 줍기·버리기·넣기·꺼내기 송신부도 `wearflag: null`을 싣는다. 행위자를 뺀 같은 방 점유자 각자에게 `sendToRoom`으로 보낸다. 행위자가 투명(PINVIS)이면 PDINVI가 없는 수신자에게는 보내지 않는다(#259). 원본은 "누군가"로 알리지만 포트는 송신을 생략한다.
  - `actor`는 `world:presence`·`combat:observed`와 같은 점유자 참조 형태다. 서버가 행위자 이름을 해석하지 못하면(빈 문자열 포함) 이 통지만 생략한다.
  - `action`은 행동이다. `itemNames`는 대상 이름 목록이고(단일 행동도 목록 1개), `containerName`은 넣기·꺼내기의 컨테이너 이름(그 밖은 `null`), `amount`는 `냥` 버리기 금액(그 밖은 `null`)이다. `냥` 버리기는 `itemNames`가 비고 `amount`를 싣는다 — `itemNames`가 비어 있으면 `amount`가 `null`이 아니어야 한다(`refine`). 방 바닥 목록 변화는 함께 오는 `world:room`이 알린다.
  - **`correlationId`를 싣지 않는다**(다른 사람이 일으킨 상태 통지). **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['item:observed'] = false`, `world:presence` 선례).
- `{ type: 'item:got', itemName }` — 일반 아이템 줍기 성공 통지(#222). `itemName`은 주운 아이템 이름(문자열)이다. **줍는 본인에게만** 1회 보낸다(핸들러 반환). 본인 문구 전용이라 `itemName`만 싣는다 — 인벤 상태 변화는 뒤이은 `inventory:added`가, 방 바닥 변화는 `world:room`이 알린다.
  - `item:gotGold` 선례를 따라 **`correlationId`를 싣지 않는다**(상태 이벤트). 본인 조작 성공이라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['item:got'] = true`).
- `{ type: 'item:dropped', items: string[](min 1), sacrificed: boolean, all: boolean }` — 버리기 결과(#224). **버리는 본인에게만** 보낸다. `items`는 버린 이름 목록(소지품 순서, 단일도 1개)이고 `sacrificed`는 제물 방(RDUMPR)에서 아이템이 사라졌는지, `all`은 `모두` 버리기인지다(제물 보상이 단일은 금화·경험치, `모두`는 금화만이라 클라이언트가 보상 문구를 가른다). 바뀐 소지금·경험치는 뒤이은 `character:stats`가 알린다.
- `{ type: 'item:droppedGold', amount: int(min 1), gold: int(min 0) }` — `냥` 버리기 결과(#224). **본인에게만** 보낸다. `amount`는 버린 금액, `gold`는 버린 뒤 소지금이다(`item:gotGold` 선례).
- `{ type: 'item:put', items: string[], containerName: string, destroyed: string[] }` — 넣기 결과(#224). **본인에게만** 보낸다. `items`는 컨테이너에 들어간 이름이고 `destroyed`는 OCNDES 컨테이너가 삼켜 사라진 이름이다. 두 목록의 합이 1 이상이어야 한다(`refine`) — 단일 넣기는 둘 중 한쪽에 1개, 전부 사라진 `모두` 넣기는 `items: []`에 `destroyed`가 찬다.
- `{ type: 'item:taken', items: string[], containerName: string, gold: int(min 0) | null }` — 꺼내기 결과(#224). **본인에게만** 보낸다. `items`는 꺼낸 이름이고 `gold`는 금화를 꺼냈으면 새 소지금(아니면 `null`)이다. 단일 꺼내기는 금화 이름도 `items`에 싣고, `모두` 꺼내기는 금화 이름을 빼고 `gold`로만 알린다. 그래서 `items`가 비면 `gold`가 `null`이 아니어야 한다(`refine`).
- `{ type: 'item:gotAll', items: string[](min 1), gold: int(min 0) | null }` — `모두` 줍기 결과(#224). **본인에게만** 보낸다. `items`는 주운 이름(금화 이름 포함, 바닥 순서)이고 `gold`는 금화를 주웠으면 새 소지금(아니면 `null`)이다.
  - 위 다섯 결과 이벤트(`item:dropped`·`item:droppedGold`·`item:put`·`item:taken`·`item:gotAll`)는 `item:got` 선례를 따라 **`correlationId`를 싣지 않고**(상태 이벤트) 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR`의 각 항목 `= true`, 클라이언트 `errorLifetime.ts`). `combatLogFilter`는 모두 false다(전투 탭 대상이 아니다). `item:observed`는 `CLEARS_TRANSIENT_ERROR['item:observed'] = false`다.
- `{ type: 'inventory:removed', ids: string[](min 1, 각 id min 1) }` — 소지품 제거 델타(#224). **본인에게만** 보낸다. `ids`는 소지품에서 빠진 항목 id(`InventoryItemView.id`)로, 버림·넣음·OCNDES 소멸·제물과 착용 계열의 소각·무장/쥐기 튕김(#201)이 모두 싣는다. 결과 이벤트보다 **먼저** 보낸다. 클라이언트는 각 id를 `removeById`로 소지품 상태에서 뺀다(`inventory:added`의 짝). **`correlationId`를 싣지 않고** transient 오류를 해제한다(`CLEARS_TRANSIENT_ERROR['inventory:removed'] = true`). 로그 줄은 쓰지 않는다.
- `{ type: 'inventory:snapshot', reason: 'entry' | 'list' | 'equipment' | 'death', items: InventoryItemView[] }` — 소지품 스냅샷(#222). 착용품을 포함한 본인 인벤 전체를 싣는다. 델타가 아니라 스냅샷이라 놓친 `inventory:added`가 있어도 다음 스냅샷에서 수렴한다(`world:room` 선례).
  - `reason: 'entry'`는 신규 진입·재연결 때 `world:room` 다음에 1회 보내는 상태 동기화이고, `reason: 'list'`는 `inventory:list` 응답이고 `reason: 'equipment'`는 `equipment:list` 응답(#201)이다(`items`는 착용품을 포함한 소지품 전체로 기존 `InventoryItemView` 형태 그대로이고, 클라이언트가 착용 칸만 골라 로그 한 줄로 그린다). `entry`는 실명(PBLIND)과 무관하게 이름을 그대로 싣고 로그 줄을 쓰지 않는다.
  - `reason: 'death'`(v30, #226)는 플레이어 사망 1건마다 사망 통지 지점(라운드 통지기·health-pulse)이 **본인에게만** 보낸다. 부활 이동 알림 다음이고 사망한 방 점유자의 `world:room` 앞이다. `items`는 사망 장비 처리 뒤 다시 읽은 최신 라이브 소지품 전체이며, 낙하한 것이 없어도(RSUVIV 등) 보낸다. 클라이언트는 소지품 상태를 교체하고 목록 대신 오라클 문구 "당신은 죽으면서 몇가지 물건을 떨어뜨렸습니다."를 로그 한 줄로 그린다(오라클은 낙하 여부와 무관하게 출력한다).
  - `InventoryItemView = { id: string(min 1), name: string, equipped: boolean, slot: int | null, useVerb?: 'drink' | 'read' | 'zap', equipVerb?: 'wear' | 'wield' | 'hold' }`. `useVerb`(v29, #205)는 물약·두루마리·막대만 싣고 그 밖의 종류는 생략한다(소지품 패널이 종류별 사용 버튼을 고르는 키). `equipVerb`(v97, #559)는 그 물건을 착용하는 명령의 종류로, `item:wear`·`item:wield`·`item:hold`에 대응한다. 착용할 수 없는 물건과, HELD 가운데 사용 동사가 있거나 누가 쥐어도 거부되는 물건은 생략한다. 착용한 물건에도 싣는다. 한 항목에 `useVerb`와 함께 있을 수 있다. 규칙은 [items-equipment.md](items-equipment.md) §착용·벗기·무장·쥐기·장비 명령이 담당한다. `id`는 아이템 인스턴스 id(`_id`)로, `progress:studied.consumedObjectId`·`inventory:removed.ids`가 같은 id로 짝짓는다. 착용하지 않으면 `slot`은 누락이 아니라 `null`이다. **OINVIS를 거르지 않고**(#222 D14), adjustment는 싣지 않는다(PDMAGI 관찰자 전용 정보, #222 D8). 스냅샷과 `inventory:added`·`inventory:updated`(#201)가 같은 `inventoryItemViewSchema` 상수를 직접 참조해 어긋나지 않는다.
  - **`correlationId`를 싣지 않는다**(상태 이벤트). 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['inventory:snapshot'] = true`).
- `{ type: 'inventory:added', item: InventoryItemView, index: int(min 0) }` — 소지품 추가 델타(#222). `index`는 삽입한 뒤 라이브 인벤 배열에서 그 아이템의 위치로, `inventory:snapshot.items[]`와 같은 좌표계(착용품 포함)다. 서버 위치 판정의 단일 출처인 `insertByInventoryOrder`의 결과를 그대로 싣고, 클라는 같은 위치에 끼워 서버 배열과 같은 순서를 유지한다(길이보다 크면 끝에 붙인다). 본인 인벤에 아이템 하나가 들어왔을 때 보낸다(줍기·꺼내기, #224). `모두` 줍기·`모두` 꺼내기는 항목마다 하나씩 삽입 순서대로 보내며 `index`는 그 항목을 넣은 **그 시점** 위치다. 제거 델타는 `inventory:removed`다(#224). **`correlationId`를 싣지 않고** transient 오류를 해제한다(`CLEARS_TRANSIENT_ERROR['inventory:added'] = true`).
- `{ type: 'inventory:updated', items: InventoryItemView[](min 1), refresh?: true }` — 소지품 갱신 델타(#201). **본인에게만** 보낸다. 착용 상태(`equipped`·`slot`)가 바뀐 항목을 싣고, 클라이언트는 같은 `id` 항목을 같은 위치에서 제자리 교체하며 모르는 id는 무시한다(`inventory:added`·`inventory:removed`의 짝). 포트 착용품은 소지품 배열 안에 남아 있어 제거·추가 쌍이나 스냅샷 재전송 대신 이 델타를 쓴다. 로그 줄을 쓰지 않는다. `refresh`는 본인 명령 없이 바뀐 갱신의 표지이고 자동 반격에서 무기를 떨어뜨렸을 때만 싣는다. 클라이언트는 표지가 있으면 항목은 교체하되 transient 오류는 해제하지 않는다(`clearsTransientErrorOn`, `world:room` 선례).
- `{ type: 'item:equipped', action: 'wear' | 'wield' | 'hold', items: string[](min 1), wearflag: int(1~20) | null }` — 착용·무장·쥐기 결과(#201). **본인에게만** 보낸다. `items`는 입은·무장한·쥔 이름이고(`모두` 착용이면 소지품 순서), `wearflag`는 단일 착용일 때만 그 아이템의 `wearflag`다(`모두` 착용·무장·쥐기는 `null`, `refine`: action이 `wear`가 아니거나 `items`가 둘 이상이면 `null`). 클라이언트가 `wearflag`로 문구를 고른다.
- `{ type: 'item:unequipped', items: string[](min 1) }` — 벗기 결과(#201). **본인에게만** 보낸다. `items`는 벗은 이름이다(슬롯 순서).
- `{ type: 'item:burned', action: 'wear' | 'wield', itemName: string }` — 착용·무장 게이트가 아이템을 소각한 결과(#201). **본인에게만** 보낸다. 소지품에서 빠진 것은 앞선 `inventory:removed`가 알린다. 관찰자 통지는 없다(오라클 방 문구 없음).
- `{ type: 'item:bounced', action: 'wear' | 'wield' | 'hold' | 'drink' | 'read' | 'zap', itemName: string }` — 성향 튕김 결과(#201, 사용 계열 #205). **본인에게만** 보낸다. 착용 튕김은 상태가 바뀌지 않고, 무장·쥐기·사용(`drink`·`read`·`zap`) 튕김은 아이템이 방 바닥으로 간다(앞선 `inventory:removed`·뒤이은 `world:room`이 알린다). 사용 튕김은 관찰자 통지가 없다.
- `{ type: 'item:consumed', action: 'drink' | 'read', itemName: string }` — 아이템 사용 소비 결과(#205). **본인에게만** 보낸다. `drink`는 물약을 먹음, `read`는 두루마리가 사라짐(명령 단계 `spell_fail` 실패도 같다)이다. zap은 소비 문구가 없어 이 이벤트를 쓰지 않는다. 충전 수·파괴는 `inventory:updated`·`inventory:removed`가 알린다. **`correlationId`를 싣지 않는다**(상태 이벤트). 관찰자는 `item:observed{drink}`를 받는다(물약만, 이름 하나·`containerName`·`amount`·`wearflag` `null`).
  - 위 다섯 이벤트(`inventory:updated`·`item:equipped`·`item:unequipped`·`item:burned`·`item:bounced`)는 상태 이벤트라 **`correlationId`를 싣지 않고** 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR`의 각 항목 `= true`, `refresh`가 붙은 `inventory:updated`는 예외). `combatLogFilter`는 모두 false다. 거부만 `error{rule_rejected}`가 상관 키를 반향한다. `character:stats`는 보내지 않는다(AC·THAC0은 그 이벤트에 실리지 않는다).
- **진입 이벤트 순서**(소켓별 순서 계약, #222) — 신규 진입(`session:entered`)과 link-dead 재연결(`session:resumed`) 모두 `enterCommand`가 `session:entered|resumed` → `world:room` → `inventory:snapshot{reason:'entry'}` → `character:spells` → `character:stats` → `combat:state` 순서로 보낸다(v17에서 `character:stats` 추가 — 클라가 첫 전투 전에도 스탯을 안다. v87에서 배운 주문 목록 `character:spells` 추가, #507. v96에서 싸움 상태 `combat:state` 추가, #559). `combat:state`는 진입 뷰의 마지막 프레임이고, 서버가 값을 만들지 못하면 이것만 생략한다. 재연결은 레지스트리 등록을 건너뛰지만 스냅샷은 `place`가 돌려준 레지스트리 기준 엔트리에서 변환하므로(겹친 hydrate가 버려지는 사본을 돌려줘도) 두 경로 모두 현재 인벤이 실린다. 미해석 방이면 `world:room`과 `combat:state`를 생략하고 `inventory:snapshot{reason:'entry'}` → `character:spells` → `character:stats`는 보낸다. 라이브 월드 의존이 미주입이면 `world:room`과 뒤의 네 이벤트 모두 생략한다. 재접속 때 저장 대기 중이던 줍기·삭제도 반영된 인벤이 실린다([`save-policy.md`](save-policy.md) §재적재 시 미영속 objects 반영).
- **줍기 성공 뒤 후속 `world:room`**(소켓별 순서 계약) — 줍는 사람은 금화면 `item:gotGold` → `character:stats` → `world:room`(`character:stats`는 가산 뒤 문서로 만들어 `gold`가 `item:gotGold.gold`와 같다), 일반 아이템이면 `item:got` → `inventory:added` → `world:room`을 핸들러 반환으로(임무 아이템의 추가 이벤트는 [`quests.md`](quests.md) §본인 응답 순서), 관찰자는 `item:observed` → `world:room`을 `sendToRoom`으로 받는다(`item:observed`는 금화·일반 아이템 공용이다). 방 뷰는 주운 아이템을 뺀 뒤 변환한다. 순서는 소켓마다 보장하고 줍는 사람과 관찰자 사이의 상대 순서는 계약하지 않는다. 이 `world:room`은 `refresh` 표지가 없는 플레이어 조작 경로 산출이라 관찰자의 transient 오류도 해제한다(다른 플레이어의 처치가 만든 `world:room`과 같은 기존 규칙). 처치로 방 바닥에 생긴 금화는 기존 통지기가 보내는 `world:room`의 `items`로 보인다.
- **버리기·넣기·꺼내기·`모두` 응답 순서**(소켓별 순서 계약, #224) — 본인은 핸들러 반환 배열로, 관찰자는 `sendToRoom`(본인 제외)으로 받는다. 순서는 소켓마다 보장하고 본인과 관찰자 사이의 상대 순서는 계약하지 않는다. 소지품에서 빠진 항목은 모두 `inventory:removed`에 싣고 결과 이벤트보다 먼저 보낸다. 일부 실패 안내는 본인 반환 끝의 `error{rule_rejected, 오라클 문구}`이고, 상태가 하나도 바뀌지 않으면 결과 이벤트 없이 `error` 하나만 보낸다. `world:room`은 방 바닥 목록이 실제로 바뀐 명령에서만 본인과 관찰자에게 보낸다.

  | 명령 | 본인 | 관찰자 |
  |------|------|--------|
  | `item:drop` | `inventory:removed` → `item:dropped` → `world:room` | `item:observed{drop}` → `world:room` |
  | `item:drop`(제물 방) | `inventory:removed` → `item:dropped{sacrificed:true}` → `character:stats` | `item:observed{drop}` |
  | `item:dropGold` | `item:droppedGold` → `character:stats` → `world:room` | `item:observed{drop, itemNames:[], amount}` → `world:room` |
  | `item:put` | `inventory:removed` → `item:put` | `item:observed{put}` |
  | `item:take`(일반) | `item:taken` → `inventory:added` | `item:observed{take}` |
  | `item:take`(금화) | `item:taken{gold}` → `character:stats` | `item:observed{take}` |
  | `item:get{all}` | (임무 아이템마다) `quest:completed` → `item:gotAll` → `inventory:added`×N → (금화나 임무 아이템) `character:stats` 1회 → `world:room` → (실패 안내) `error` | `item:observed{get}` → `world:room` |
  | `item:drop{all}` | `inventory:removed` → `item:dropped{all:true}` → `world:room`(제물 방은 `character:stats`) | `item:observed{drop}` → `world:room`(제물 방은 `item:observed`만) |
  | `item:put{all}` | `inventory:removed` → `item:put` → (실패 안내) `error` | 컨테이너에 들어간 이름이 있을 때만 `item:observed{put}` |
  | `item:take{all}` | `item:taken` → `inventory:added`×N → (금화) `character:stats` → (실패 안내) `error` | 꺼낸 일반 아이템 이름이 있을 때만 `item:observed{take}` |

  바닥 컨테이너 내용물만 바뀌는 넣기·꺼내기와 제물 방의 버리기는 `world:room`을 보내지 않는다. 게이트 순서·문구는 [`items-equipment.md`](items-equipment.md) §버리기·`냥` 버리기·넣기·꺼내기·`모두`가 기준이다.
- **착용·벗기·무장·쥐기·장비 응답 순서**(소켓별 순서 계약, #201) — 본인은 핸들러 반환 배열로, 관찰자는 `sendToRoom`(본인 제외, 투명 행위자는 PDINVI 없는 관찰자에게 생략)으로 받는다. 순서는 소켓마다 보장하고 본인과 관찰자 사이의 상대 순서는 계약하지 않는다. 게이트 거부는 결과 이벤트 없이 `error{rule_rejected, 오라클 문구}` 1개이고 관찰 전송이 없다.

  | 결과 | 본인 | 관찰자 |
  |------|------|--------|
  | 착용·무장·쥐기 성공(단일·`모두` 착용) | `inventory:updated` → `item:equipped` | `item:observed{wear\|wield\|hold}` |
  | 벗기 성공(단일·`모두`) | `inventory:updated` → `item:unequipped` | `item:observed{remove}` |
  | 소각(착용·무장) | `inventory:removed` → `item:burned` | 없음 |
  | 튕김(착용) | `item:bounced` | `item:observed{bounce}` |
  | 튕김(무장·쥐기) | `inventory:removed` → `item:bounced` → `world:room` | `item:observed{bounce}` → `world:room` |
  | `equipment:list` | `inventory:snapshot{reason:'equipment'}` | 없음 |

  `world:room`은 방 바닥 목록이 바뀌는 무장·쥐기 튕김에서만 보낸다. 판정 기준·문구는 [`items-equipment.md`](items-equipment.md) §착용·벗기·무장·쥐기·장비 명령이 기준이다.
- `{ type: 'combat:round', creatureInstanceId: string(min 1), creatureName: string(min 1), received: null | { kind: 'melee', hit: boolean, damage: int, critical: boolean, fumble: boolean, expDrained: int(min 0) | null } | { kind: 'cast', damage: int }, counter: { hit: boolean, damage: int, critical: boolean, fumble: boolean, targetHealth: healthBar | null } | null, monsterDied: boolean, youDied: boolean }` — 몬스터 tick 라운드 결과 통지. 몬스터가 행동한 라운드마다 라운드 수신자(표적·반격자) 각자에게 1건씩 보낸다.
  - 와이어 계약은 **수신자별 변환**이다. 같은 라운드라도 수신자마다 `received`·`counter`·`youDied`가 다르다.
  - `creatureInstanceId`·`creatureName`은 `combat:attacked`의 `targetInstanceId`·`targetName`과 같은 관용구(인스턴스 id와 표시 이름)로 몬스터를 식별한다.
  - `received`는 수신자가 이번 라운드의 표적이 아니면(반격만 한 플레이어) `null`이다. 표적이면 몬스터의 행동을 싣는다. `kind: 'melee'`는 근접 타격 결과이며 빗맞음은 `hit: false`·`damage: 0`이다. 사망 취소 상태 표적이 받는 근접도 `damage: 0`이다. `kind: 'cast'`는 시전이며 표적이 실제로 잃은 HP만 `damage`로 싣는다(피해 없는 시전은 0).
  - `expDrained`는 `melee`에만 있고, 표적이 흡수로 실제로 잃은 경험치다. 발동하지 않았으면 `null`, 발동했지만 가진 경험치가 없었으면 0이다. 1 이상이면 피해가 0이어도 새 경험치를 담은 `character:stats`가 이어진다.
  - `counter`는 수신자가 이번 라운드에 반격을 굴렸을 때만 채워지고, 굴리지 않았으면 `null`이다. 타격 필드 넷은 `received`의 `melee`와 같고(`strikeResultShape` 공유) `expDrained`는 없다. `targetHealth`는 `counter`에만 있고, 자기 반격 직후 몬스터의 체력 막대다(빗나가면 `null`).
  - `monsterDied`는 이번 라운드에 몬스터가 죽었는지, `youDied`는 수신자가 이번 라운드에 사망 seam을 거쳤는지다.
  - `damage`에 하한을 두지 않는 것은 `combat:attacked`와 같다(값 범위 해석은 전투 규칙이 담당).
  - **`correlationId`를 싣지 않는다.** 조작 응답이 아닌 tick 통지(상태 이벤트)다.
  - `combat:attacked`(플레이어 공격 명령에 대한 오프너 응답)와는 별개 이벤트다. 몬스터 쪽 라운드를 한 메시지로 묶어 순서와 사망 표시를 맞춘다.
  - 기준은 [`combat.md`](combat.md)다.
- `{ type: 'combat:state', fighting: boolean, opponentIds: string(min 1)[] }` — 본인의 싸움 상태(#559, v96, `combatStateEvents.ts`).
  - `fighting`은 같은 방에 본인을 적으로 둔 몬스터가 있는지다. `opponentIds`는 그 가운데 본인에게 보이는 몬스터이고, `world:room`의 `creatures[].instanceId`와 같은 값을 방의 몬스터 차례로 싣는다.
  - `fighting`이 거짓인데 `opponentIds`가 있으면 스키마가 거부한다. `fighting`이 참이어도 상대가 보이지 않으면 `opponentIds`는 빈다.
  - 본인에게만 보낸다. 진입 뷰의 끝, 명령의 결과 뒤, 1초 틱의 끝이며, 진입이 아니면 값이 바뀐 때만 보낸다. 기준은 [`combat.md`](combat.md) §본인의 싸움 상태 알림이다.
  - 상태 이벤트라 `correlationId`를 싣지 않는다. transient 오류를 해제하지 않고(`CLEARS_TRANSIENT_ERROR['combat:state'] = false`) 전투 탭 대상이 아니며 로그에 줄을 쓰지 않는다. 클라이언트는 스냅샷의 `combat`에 둔다.
- `{ type: 'character:spells', spells: ListedSpell[](max 56) }` — 배운 주문 목록(#507, `spellListEvents.ts`). `ListedSpell = { name: string(min 1), group: 'attack'|'heal'|'aid', manaCost: int(min 0), targets: ('self'|'creature'|'player')[](min 1, 겹치지 않음) }`.
  - `name`은 주문의 한글 이름이고 `progress:cast.spell`에 그대로 넣을 수 있다. 상한 56은 주문 표의 종류 수다.
  - 지금 걸 수 있는 종류의 주문만 주문 번호 순서로 싣는다. 배운 주문이 없으면 빈 목록이다. 묶음과 대상을 정하는 표와 보내는 때는 [`magic-progression.md`](magic-progression.md) §배운 주문 목록이 담당한다.
  - 본인에게만 보낸다. 입장 뷰에서 `character:stats` 바로 앞(아래 §진입 이벤트 순서), 연마 응답의 `progress:studied` 바로 뒤, 전수로 배운 사람의 `progress:learned` 바로 뒤다.
  - 상태 이벤트라 `correlationId`를 싣지 않고, 바깥과 원소 모두 모르는 키를 거부한다. transient 오류를 해제하지 않고(`CLEARS_TRANSIENT_ERROR['character:spells'] = false`) 전투 탭 대상이 아니다. 클라는 로그에 줄을 쓰지 않으며 아직 상태로 저장하지 않는다.
- `{ type: 'character:stats', hpCurrent: int(min 0), hpMax: int, mpCurrent: int(min 0), mpMax: int, experience: int(min 0), level: int(min 1), stats: [int, int, int, int, int], gold: int(min 0), class: int, name: string(min 1), title: string | null }` — 스탯 스냅샷(#121, v17에서 `stats`·`gold` 추가, v93에서 `class` 추가, v102에서 `name`·`title` 추가).
  - `stats`는 정수 5개 튜플로 `characterSchema.stats`와 같은 형태이며, 순서는 원작 순서 strength·dexterity·constitution·intelligence·piety다(`progress:trained.stats`와 같은 와이어 상수 `wireStatsSchema`를 공유한다). `gold`는 0 이상 정수(`min(0)`)로 `characterSchema.gold`를 미러한다. `class`는 지금의 직업 번호이고 하한 없는 정수로 `characterSchema.class`를 미러한다. 직업전환과 승급 뒤에도 이 이벤트가 오므로 클라이언트는 접속 중에 바뀐 직업을 이 값으로 안다. 형태·하한 일치는 `events.stats.test.ts`의 교차 드리프트 테스트가 강제한다.
  - `name`은 캐릭터 이름이고 `title`은 고른 칭호의 원문(색 코드 포함, 폭 78 이하)이다. 둘 다 `character:title`의 같은 필드와 형태와 뜻이 같다. 고른 칭호가 없거나 금지 문자를 지운 뒤 공백만 남으면 `null`이고, 직업과 레벨의 칭호는 클라이언트가 `class`와 `level`로 그린다.
  - `combat:attack`·`progress:train`·`progress:study`·`progress:cast` **네 명령 모두** 성공하면(`progress:cast`는 `failed`·`mage-only`도 마나가 소비되므로 포함) 이 이벤트를 함께 보낸다. 스탯 변화 통지 경로를 하나로 통일해, 클라이언트가 이벤트 한 종만 보고 패널을 갱신하게 한다.
  - 그 밖의 발생 지점(아래 셋 외에 tick 라운드·재생 pulse·처치 기여자·지원 주문 대상 경로는 [`combat.md`](combat.md)·[`magic.md`](magic.md) 참조): 신규 진입·재연결 진입 뷰의 `combat:state` 바로 앞(위 §진입 이벤트 순서), 금화 줍기 응답(`item:gotGold` 다음, 위 §줍기 성공 뒤 후속 `world:room`), 칭호를 정하거나 지운 응답(`character:title` 다음, #459). 금화·능력치·칭호처럼 이 이벤트가 싣는 값을 바꾸는 새 경로는 같은 응답에 이 이벤트를 덧붙인다(`characterStatsEvent.ts` 규약). 본인에게만 보내고 관찰자 브로드캐스트에는 싣지 않는다.
  - 상태 이벤트라 `correlationId`를 싣지 않는다.
  - 최대치(`hpMax`·`mpMax`)는 저장하지 않고 `resolveHpMax`·`resolveMpMax`로 파생한다(`progression/maxResolvers.ts`의 compute-on-read 계약 유지). numeric 하한은 `characterSchema`를 그대로 따른다.
  - `progress:trained`·`progress:studied`의 기존 필드는 그대로 둔다. 두 이벤트는 "무엇이 일어났는지"를 서술하는 도메인 이벤트이고, 이 이벤트는 현재 스탯 스냅샷이라 역할이 다르다.

## 다른 기준 문서가 다루는 이벤트

`board:*`처럼 적은 이름은 그 접두사로 시작하는 이벤트 전부를 뜻한다.

| 이름 | 기준 문서 |
|---|---|
| `admin:result` | [`admin-commands.md`](admin-commands.md) |
| `board:*` | [`bulletin-boards.md`](bulletin-boards.md) |
| `chat:acted`·`chat:notice` | [`social-chat.md`](social-chat.md) |
| `family:*` | [`family-guild.md`](family-guild.md) |
| `finger:*` | [`user-finger.md`](user-finger.md) |
| `forge:*` | [`smithy-forge.md`](smithy-forge.md) |
| `group:*` | [`follow-group.md`](follow-group.md) |
| `house:*` | [`private-house.md`](private-house.md) |
| `item:given`·`item:received`·`item:giveObserved` | [`item-give.md`](item-give.md) |
| `item:incinerated`·`item:incinerateObserved` | [`item-burn-appraise.md`](item-burn-appraise.md) |
| `item:renamed`·`item:renameObserved`·`item:remembered`·`item:rememberObserved` | [`growth-personal-commands.md`](growth-personal-commands.md) |
| `item:traded`·`item:tradeObserved` | [`item-trade.md`](item-trade.md) |
| `mail:*` | [`mail.md`](mail.md) |
| `map:result` | [`region-map.md`](region-map.md) |
| `marriage:*` | [`marriage.md`](marriage.md) |
| `memo:*`·`progress:statUpgraded` | [`growth-personal-commands.md`](growth-personal-commands.md) |
| `session:resumed` | [`session-lifecycle.md`](session-lifecycle.md) |
| `talk:*` | [`monster-talk.md`](monster-talk.md) |
| `vote:*` | [`vote-ballot.md`](vote-ballot.md) |

## 오류 코드

`errorCodeSchema = z.enum(['handshake_required', 'unknown_type', 'bad_payload', 'internal', 'unauthorized', 'session_state', 'forbidden', 'rate_limited', 'rule_rejected'])`의 각 코드는 다음과 같다.

- `handshake_required`: 핸드셰이크 전에 명령을 받음
- `unknown_type`: 알 수 없는 discriminator
- `bad_payload`: payload 형식 위반
- `internal`: 핸들러나 처리 중 서버 내부 오류
- `unauthorized`: 소유하지 않은 캐릭터를 지목하는 등 **미인증** 세션의 인가 실패(T2)
- `session_state`: 현재 세션 단계에서 허용되지 않는 명령(T2)
- `forbidden`: **인증됐지만** RBAC 권한이 부족해 거부(E3-4)
- `rate_limited`: 인바운드 프레임이 연결·계정 속도 상한을 넘어 `JSON.parse` 전에 drop됨(#64). 연속으로 버려지는 구간에서 첫 폐기에만 1회 통지한다. 기준은 [`ws-rate-limit.md`](ws-rate-limit.md)다.
- `rule_rejected`: 형식, 권한, 단계는 옳지만 **게임 세계의 규칙**이 명령을 막음(잠긴 문, 소지하지 않은 비법서, study 게이트 탈락)

`unauthorized`(신원 없음, 재인증 유도)와 `forbidden`(신원은 있으나 자격 없음, 권한 없음 안내)은 클라이언트에 보이는 의미가 다르다. WS upgrade **전** 게이트의 거부(`401 unauthenticated`·`403 forbidden_origin`)는 프로토콜 error 이벤트가 아니라 HTTP 응답이므로 이 열거에 없다(auth-session.md 참조).
