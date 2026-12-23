# 전송·프로토콜 기반 (E3-1)

> 다음을 정한 기준 문서다: `@fastify/websocket` 게임 소켓 연결, `shared` Zod 프로토콜 계약(단일 출처), 1회 버전 협상 핸드셰이크, 서버 주도 하트비트, `Map<type,handler>` 라우터. 무인증 `debug:echo` 왕복으로 end-to-end 검증한다.

## 개요

무한 포팅의 실시간 전송·프로토콜 계층의 기반이다. [`persistence.md`](persistence.md)(E2)가 만든 `buildApp()` Fastify 호스트와 `shared` 도메인 패키지를 그대로 쓰고, ADR([`architecture.md`](architecture.md) D0 전송·D4 프로토콜)이 규정한 **구조화 WebSocket+JSON** 연결을 구체화한다. 원작 무한의 telnet 방식, 곧 `parse()`+`cmdlist[]` 선형 탐색, `str_compare` deepness, IAC 에코 협상, identd는 전부 **구현 방식**으로 분류해 폐기한다(게임 분석 A2·A12 §7). 대신 클라이언트가 명령과 인자를 이미 분리해 보내는 구조화 프로토콜로 재설계한다.

이 토픽은 **transport-only**다. 연결 수락·종료 수명주기, 프로토콜 봉투 계약, 버전 협상, 하트비트, 라우팅만 확립한다. 핵심은 세 경계다.

1. **client→server 명령 ↔ server→client 이벤트 경계** — `shared/protocol/`은 두 방향을 명시적으로 분리된 두 판별 유니온(`clientCommandSchema`·`serverEventSchema`)으로 둔다. 서버는 입력을 command 유니온으로만 검증하고, 클라는 입력을 event 유니온으로만 검증한다.
2. **핸드셰이크 ↔ 라우팅 경계** — 첫 프레임은 버전 협상(`handleHandshakeFrame`)이 소비한다. 핸드셰이크가 완료된(`ctx.ready=true`) 뒤의 프레임만 라우터(`dispatch`)로 넘어간다. 두 단계 모두 부수효과 없는 순수 함수가 상태 전이와 응답을 계산하고, I/O는 message 핸들러가 실행한다.
3. **transport ↔ 인증 경계(seam)** — E3-1은 `verifyClient`나 `preValidation`을 쓰지 않고, 라우트 옵션 자리에 인증 seam만 주석으로 남겼다. 이후 **T2([`auth-session.md`](auth-session.md))가 이 자리에 `preValidation` 인증 게이트(세션 쿠키 검증·Origin allowlist)와 `SessionAuthPort`를 더했다**. `verifyClient`는 여전히 쓰지 않으며, 인증은 Fastify 수명주기 훅으로 upgrade 전에 게이트한다.

**범위 밖**(후속 토픽):

- 세션 쿠키 검증, 세션 FSM(`characterSelect→create→command`), prompt/response 다단 대화: **T2로 구현됨**([`auth-session.md`](auth-session.md))
- 재연결, 세션 레지스트리, 상태 복원: T3
- 실제 124 게임 명령 핸들러: 후속 명령 구현 토픽
- 브로드캐스트 채널: 월드 상태 엔진 에픽
- 프로덕션 TLS 종단, 프록시 설정: 배포/인프라 토픽

## 구조 / 스키마

### 프로토콜 계약 (`packages/shared/src/protocol/`)

`shared`의 기존 `schema/`(영속·도메인)와는 **별개 모듈**이다. 프로토콜은 와이어 메시지 계약이고, `schema/`는 저장 도메인 모델이다. 모든 TS 타입은 `z.infer`로만 파생하며 병렬로 손으로 쓴 타입을 두지 않는다. `index.ts` 배럴이 스키마, 타입, `PROTOCOL_VERSION`을 함께 재노출하고, `shared/src/index.ts`가 이를 `export *`로 상위에 노출한다. 파생 타입 이름은 DOM 전역(`Event`·`Command`)과 충돌하지 않도록 `ClientCommand`·`ServerEvent`로 한정한다. **웹 로그**: 클라이언트는 받은 이벤트를 `GameLog` 하나에 받은 순서로 쌓고, 줄마다 이벤트 타입 대신 분류 이름을 적는다. 이 문서에서 "전투 탭 대상"은 `combatLogFilter.ts`가 참이라 `전체`와 `전투` 탭에 함께 보인다는 뜻이다. `world:room`은 줄이 아니라 방 띠로 그린다([`world-view.md`](world-view.md) §로그의 방 띠). 탭과 채널 표시의 관계는 [`social-chat-ui.md`](social-chat-ui.md), 분류의 색은 [`DESIGN.md`](../../DESIGN.md)가 기준이다.

**`ServerEventPayload<T>`** — 서버 이벤트에서 판별자 `type`만 뺀 페이로드 타입이다(`events.ts`, 배럴 노출). 판별자 제외 페이로드는 손으로 `Omit<Extract<ServerEvent, …>, 'type'>`를 쓰지 않고 이 별칭으로 쓴다. 분배 조건부 타입이라 `T`가 복수 리터럴 유니온이면 각 이벤트 페이로드의 유니온이 되고, 공통 필드만 남는 타입으로 뭉개지지 않는다. 도메인 이름(server `RoomView`, client `RoomState`)은 유지하며 정의 우변에서만 별칭을 쓴다. 판별자를 유지하는 `Extract<ServerEvent, { type: … }>` 형태(타입가드 등)는 이 별칭의 대상이 아니다. 별칭 도입 전후의 타입 동등성을 고정하는 테스트(`events.payload.test.ts`·`roomView.test.ts`·`liveWorldEntry.test.ts`·`wsClient.types.test.ts`)만 비교 기준으로 수기 표현을 쓴다.

**`version.ts`** — `PROTOCOL_VERSION = 84`. 계약이 하위 비호환으로 바뀔 때마다 1씩 단조 증가시키는 정수다. semver는 쓰지 않는다. 와이어 호환성만 판단하면 되므로 정수 동등 비교가 더 단순하기 때문이다. 핸드셰이크가 이 값을 실어 보내, client와 server가 같은 계약 세대를 쓰는지 대조한다. 다른 기준 문서는 와이어 설명에 번호를 붙이지 않는다. 병합 이력을 적을 때만 예외다.

- 직전 bump(83 → 84, 프로토콜 v84)는 #37 개인 집의 명령 `house:invite`와 이벤트 `house:inviteList`·`house:inviteChanged` 신설이다(`protocol/houseCommands.ts`·`protocol/houseEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(83) + 1이며 상세는 [`private-house.md`](private-house.md)가 소유한다.
- 그 전 bump(82 → 83, 프로토콜 v83)는 #396 몬스터 처치 임무다. `quest:completed`의 `source`에 `kill`을 더하고 이벤트 `quest:alreadyCompleted`를 신설했다(`protocol/questEvents.ts`). 구버전이 새 값과 새 variant를 거부해 올렸고, 번호는 병합 직전 develop(82) + 1이며 상세는 [`quests.md`](quests.md)가 소유한다.
- 그 전 bump(81 → 82, 프로토콜 v82)는 #304의 이름 금지 집합 확장이다(`protocol/chatText.ts`). 거란 소자 채움 문자 `U+16FE4`를 더해 이름을 싣는 명령·이벤트의 refine이 좁아진다. 종류와 필드는 그대로지만 구버전과 섞이면 프레임을 거부해 올렸고, 번호는 병합 직전 develop(81) + 1이다. 집합은 아래 `chat:said`의 이름 금지 문자 규칙이 소유한다.
- 그 전 bump(80 → 81, 프로토콜 v81)는 #392의 이름 금지 집합 확장이다(`protocol/chatText.ts`·`protocol/aliasCommands.ts`·`protocol/memoEvents.ts`). 집합에 거의 보이지 않는 문자를 더해 이름을 싣는 명령·이벤트의 refine이 좁아지고, `memo:delivered`의 `sender`도 이름 금지 문자를 거부하며, `alias:delete`의 `name`은 금지 문자 검사가 빠져 넓어진다. 종류와 필드는 그대로지만 구버전과 섞이면 프레임을 거부해 올렸고, 번호는 병합 직전 develop(80) + 1이다. 집합은 아래 `chat:said`의 이름 금지 문자 규칙이, 줄임말 삭제와 메모 이름은 [`command-aliases.md`](command-aliases.md)·[`growth-personal-commands.md`](growth-personal-commands.md)가 소유한다.
- 그 전 bump(79 → 80, 프로토콜 v80)는 #396 몬스터의 경험치 흡수다. `combat:round`의 `received` 중 `melee`에 필수 필드 `expDrained`를 더하고 이벤트 `combat:drainObserved`를 신설했다(`protocol/combatEvents.ts`). `strictObject` 새 키와 판별 union variant로 구버전이 거부해 올렸고, 번호는 병합 직전 develop(79) + 1이며 상세는 [`combat.md`](combat.md)가 소유한다.
- 그 전 bump(78 → 79, 프로토콜 v79)는 #405 축지법·저주해소의 `SupportEffect` kind `uncurse`·`teleport{resisted}` 추가다(`protocol/magicEvents.ts`). `magic:cast` restored·`magic:received`·`talk:replied`가 함께 싣는다. 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(78) + 1이며 상세는 [`magic.md`](magic.md)가 소유한다.
- 그 전 bump(77 → 78, 프로토콜 v78)는 #37 패거리말·패거리공지의 명령 `family:say`·`family:news`·`family:newsWrite`와 이벤트 `family:said`·`family:newsShown` 신설, `family:composing` step `news`와 `family:result` kind `newsWritten`·`newsDeleted` 추가다(`protocol/familyCommands.ts`·`protocol/familyEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(77) + 1이며 상세는 [`family-guild.md`](family-guild.md)가 소유한다.
- 그 전 bump(76 → 77, 프로토콜 v77)는 #396 임무 완료의 이벤트 `quest:completed` 신설과 `info:result{action:'info'}`의 필수 필드 `questProgress` 추가다(`protocol/questEvents.ts`·`protocol/infoSheetEvents.ts`). 판별 union variant와 `strictObject` 새 키로 구버전이 거부해 올렸고, 번호는 병합 직전 develop(76) + 1이며 상세는 [`quests.md`](quests.md)가 소유한다.
- 그 전 bump(75 → 76, 프로토콜 v76)는 #37 패거리의 명령 `family:joinOpen`·`family:apply`·`family:approve`·`family:leaveOpen`·`family:leave`·`family:expel`·`family:who`·`family:members`·`family:list`와 이벤트 `family:composing`·`family:result`·`family:notice`·`family:listing` 신설, `chat:notice` kind `familyJoined`·`familyLeft`와 `info:result` 누구 접속자 `familyName` 추가다(`protocol/familyCommands.ts`·`protocol/familyEvents.ts`·`protocol/chatEvents.ts`·`protocol/infoEvents.ts`). 판별 union variant·공지 kind·`strictObject` 새 키로 구버전이 거부해 올렸고, 번호는 병합 직전 develop(75) + 1이며 상세는 [`family-guild.md`](family-guild.md)가 소유한다.
- 그 전 bump(74 → 75, 프로토콜 v75)는 #37 결혼의 명령 `marriage:marry`·`marriage:divorce`·`marriage:say`와 이벤트 `marriage:result`·`marriage:notice`·`marriage:said` 신설, `chat:notice` kind `married`·`divorced` 추가, 봐 결과(`info:result`)의 선택 키 `spouse` 추가다(`protocol/marriageCommands.ts`·`protocol/marriageEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(74) + 1이며 상세는 [`marriage.md`](marriage.md)가 소유한다.
- 그 전 bump(73 → 74, 프로토콜 v74)는 #401 대화 주문 행동의 `talk:replied` action variant `cast`·`castRefused`·`castApology`와 `talk:observed` action variant `cast` 추가다(`protocol/talkEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(73) + 1이며 상세는 [`monster-talk.md`](monster-talk.md)가 소유한다.
- 그 전 bump(72 → 73, 프로토콜 v73)는 #347 `투표`의 명령 `vote:open`·`vote:cast`와 이벤트 `vote:composing`·`vote:recorded` 신설이다(`protocol/voteCommands.ts`·`protocol/voteEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(72) + 1이며 상세는 [`vote-ballot.md`](vote-ballot.md)가 소유한다.
- 그 전 bump(71 → 72, 프로토콜 v72)는 #37 추종·그룹의 명령 `group:follow`·`group:lose`·`group:list`·`group:say`와 이벤트 `group:followed`·`group:lost`·`group:members`·`group:said`·`group:notice` 신설이다(`protocol/groupCommands.ts`·`protocol/groupEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(71) + 1이며 상세는 [`follow-group.md`](follow-group.md)가 소유한다.
- 그 전 bump(70 → 71, 프로토콜 v71)는 #347 `대화`의 명령 `talk:ask`와 이벤트 `talk:replied`·`talk:observed` 신설이다(`protocol/talkCommands.ts`·`protocol/talkEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(70) + 1이며 상세는 [`monster-talk.md`](monster-talk.md)가 소유한다.
- 그 전 bump(69 → 70, 프로토콜 v70)는 #343 `교환`의 명령 `item:trade`와 이벤트 `item:traded`·`item:tradeObserved` 신설이다(`protocol/tradeCommands.ts`·`protocol/tradeEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(69) + 1이며 상세는 [`item-trade.md`](item-trade.md)가 소유한다.
- 그 전 bump(68 → 69, 프로토콜 v69)는 #347 `사용자정보`의 명령 `finger:lookup`과 이벤트 `finger:result` 신설이다(`protocol/fingerCommands.ts`·`protocol/fingerEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(68) + 1이며 상세는 [`user-finger.md`](user-finger.md)가 소유한다.
- 그 전 bump(67 → 68, 프로토콜 v68)는 #304·#378·#384의 이름 위생 강화다(`protocol/chatText.ts`·`protocol/aliasCommands.ts`·`protocol/renameRememberCommands.ts`). 이름 금지 집합이 넓어져 이름을 싣는 이벤트·명령의 refine이 좁아지고, `item:rename`은 공백만 있는 이름을 거부하며, `alias:table`의 이름은 금지 문자 검사가 빠져 넓어진다. 필드 형태는 그대로지만 구버전이 보낸 이름을 신버전이 거부하거나 신버전의 `alias:table`을 구버전 클라이언트가 거부할 수 있어 올렸고, 번호는 병합 직전 develop(67) + 1이다. 집합은 아래 `chat:said`의 이름 금지 문자 규칙이, 명명·줄임말 규칙은 [`growth-personal-commands.md`](growth-personal-commands.md)·[`command-aliases.md`](command-aliases.md)가 소유한다.
- 그 전 bump(66 → 67, 프로토콜 v67)는 #346 `향상`의 명령 `progress:statUpgrade`와 이벤트 `progress:statUpgraded` 신설, `chat:notice` kind `statUpgrade` 추가다(`protocol/statUpgradeCommands.ts`·`protocol/statUpgradeEvents.ts`·`protocol/chatEvents.ts`). 판별 union variant와 공지 kind를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(66) + 1이며 상세는 [`growth-personal-commands.md`](growth-personal-commands.md)가 소유한다.
- 그 전 bump(65 → 66, 프로토콜 v66)는 #346 `메모`의 명령 `memo:write`와 이벤트 `memo:written`·`memo:delivered` 신설이다(`protocol/memoCommands.ts`·`protocol/memoEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(65) + 1이며 상세는 [`growth-personal-commands.md`](growth-personal-commands.md)가 소유한다.
- 그 전 bump(64 → 65, 프로토콜 v65)는 #346 `칭호`·`칭호삭제`·`묘사`의 명령 `character:showTitle`·`character:setTitle`·`character:clearTitle`·`character:setDescription`과 이벤트 `character:title`·`character:described` 신설, `info:result` 누구 접속자·사용자검색·건강·정보의 선택 키 `title` 추가다(`protocol/titleDescriptionCommands.ts`·`protocol/titleDescriptionEvents.ts`). 판별 union variant와 `strictObject` 새 키로 구버전이 거부해 올렸고, 번호는 병합 직전 develop(64) + 1이며 상세는 [`growth-personal-commands.md`](growth-personal-commands.md)가 소유한다.
- 그 전 bump(63 → 64, 프로토콜 v64)는 #346 `직업전환`의 명령 `progress:classChangeOpen`·`progress:classChange`와 이벤트 `progress:classChangeComposing`·`progress:classChanged` 신설이다(`protocol/classChangeCommands.ts`·`protocol/classChangeEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(63) + 1이며 상세는 [`growth-personal-commands.md`](growth-personal-commands.md)가 소유한다.
- 그 전 bump(62 → 63, 프로토콜 v63)는 #346 `명명`·`기억`의 명령 `item:rename`·`item:remember`와 이벤트 `item:renamed`·`item:renameObserved`·`item:remembered`·`item:rememberObserved` 신설이다(`protocol/renameRememberCommands.ts`·`protocol/renameRememberEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(62) + 1이며 상세는 [`growth-personal-commands.md`](growth-personal-commands.md)가 소유한다.
- 그 전 bump(61 → 62, 프로토콜 v62)는 #344 `엿봐`·`훔쳐`의 명령 `world:peek`·`world:steal`과 이벤트 `world:peeked`·`world:peekNoticed`·`world:peekObserved`·`world:stole`·`world:stealNoticed`·`world:stealObserved` 신설이다(`protocol/peekStealCommands.ts`·`protocol/peekStealEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(61) + 1이며 상세는 [`thief-search-skills.md`](thief-search-skills.md)가 소유한다.
- 그 전 bump(60 → 61, 프로토콜 v61)는 #345 `제련`·`무기만들기`의 명령 `forge:open`·`forge:make`와 이벤트 `forge:composing`·`forge:made`·`forge:observed` 신설이다(`protocol/forgeCommands.ts`·`protocol/forgeEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(60) + 1이며 상세는 [`smithy-forge.md`](smithy-forge.md)가 소유한다.
- 그 전 bump(59 → 60, 프로토콜 v60)는 #347 `도움말`·`?`·`환영`의 `info:query` action `help`·`welcome`과 `info:result` 도움말·환영 줄 배열 결과 추가다(`protocol/helpDocs.ts`). 판별 union variant 추가로 구버전이 거부해 올렸고, 번호는 병합 직전 develop(59) + 1이며 상세는 [`help-welcome.md`](help-welcome.md)가 소유한다.
- 그 전 bump(58 → 59, 프로토콜 v59)는 #344 `검색`·`찾아`·`추적`의 명령 `world:search`·`world:track`과 이벤트 `world:searched`·`world:searchObserved`·`world:tracked`·`world:trackObserved` 신설이다(`protocol/searchTrackCommands.ts`·`protocol/searchTrackEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(58) + 1이며 상세는 [`thief-search-skills.md`](thief-search-skills.md)가 소유한다.
- 그 전 bump(57 → 58, 프로토콜 v58)는 #343 `태워`·`소각`·`감정`의 명령 `item:incinerate`와 이벤트 `item:incinerated`·`item:incinerateObserved` 신설(`protocol/incinerateCommands.ts`·`protocol/incinerateEvents.ts`), `info:query` action `appraise`와 `info:result` 감정 결과 추가(`protocol/appraiseEvents.ts`)다. 판별 union variant와 action을 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(57) + 1이며 상세는 [`item-burn-appraise.md`](item-burn-appraise.md)가 소유한다.
- 그 전 bump(56 → 57, 프로토콜 v57)는 #343 `줘`의 명령 `item:give`·`item:giveGold`와 이벤트 `item:given`·`item:received`·`item:giveObserved` 신설이다(`protocol/giveCommands.ts`·`protocol/giveEvents.ts`). 판별 union variant를 더하면 구버전이 신규 `type`을 거부해 올렸고, 번호는 병합 직전 develop(56) + 1이며 상세는 [`item-give.md`](item-give.md)가 소유한다.
- 그 전 bump(55 → 56, 프로토콜 v56)는 #349 건강·점수·정보의 `info:query` action `health`·`info`와 `info:result` 건강·정보 결과 신설이다(`protocol/infoSheetEvents.ts`). 판별 union variant 추가로 구버전이 거부해 올렸고, 번호는 병합 직전 develop(55) + 1이며 상세는 [`info-commands.md`](info-commands.md)가 소유한다.
- 그 전 bump(54 → 55, 프로토콜 v55)는 `가`·`들어가`의 명령 `world:go` 하나 신설이다(이벤트 신설 없음). 판별 union variant를 더하면 구버전이 신규 `type`을 거부해 올렸고, 번호는 병합 직전 develop(54) + 1이며 상세는 [`movement-rooms.md`](movement-rooms.md) §가·들어가가 소유한다.
- 그 전 bump(53 → 54, 프로토콜 v54)는 #37 방 게시판의 `board:` 네임스페이스 신설이다(`protocol/boardCommands.ts`·`protocol/boardEvents.ts`). `board:list`·`board:compose`·`board:post`·`board:read`·`board:delete` 명령과 `board:listing`·`board:composing`·`board:posted`·`board:article`·`board:deleted`·`board:observed` 이벤트를 더했다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 거부하기 때문에 올렸다. 번호는 병합 직전 develop(53) + 1이고, 상세는 [`bulletin-boards.md`](bulletin-boards.md)가 소유한다.
- 그 전 bump(52 → 53, 프로토콜 v53)는 #206 직업 대기 공유 기술(혈도봉쇄·독살포·방혼술·흡성대법)의 와이어 추가다(`protocol/skillCommands.ts`·`protocol/skillEvents.ts`). `skill:turnCooldown` 명령과 `skill:turnCooldownResult`·`skill:turnCooldownObserved` 이벤트를 더했고 `world:unveiled.cause`에 `'turnCooldown'`을 더했다. 판별 union variant·열거 확대로 구버전이 거부해 올렸고, 번호는 병합 직전 develop(52) + 1이며 상세는 [`class-skills.md`](class-skills.md)가 소유한다.
- 그 전 bump(51 → 52, 프로토콜 v52)는 #37 우체국 우편의 `mail:` 네임스페이스 신설이다(`protocol/mailCommands.ts`·`protocol/mailEvents.ts`). `mail:compose`·`mail:send`·`mail:read`·`mail:delete` 명령과 `mail:composing`·`mail:sent`·`mail:letters`·`mail:deleted`·`mail:waiting` 이벤트를 더했다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 거부하기 때문에 올렸다. 번호는 병합 직전 develop(51) + 1이고, 상세는 [`mail.md`](mail.md)가 소유한다.
- 그 전 bump(50 → 51, 프로토콜 v51)는 #206 직업 전투 기술(기습·교란·맹공·차기)의 와이어 추가다(`protocol/skillCommands.ts`·`protocol/skillEvents.ts`). `skill:melee` 명령과 `skill:meleeResult`·`skill:meleeReceived`·`skill:meleeObserved` 이벤트를 더했고 `world:unveiled.cause`에 `'skill'`을 더했다. 판별 union에 variant를 더하고 열거가 넓어져 구버전 서버·클라가 거부하기 때문에 올렸다. 번호는 병합 직전 develop(50) + 1이고, 상세는 [`class-skills.md`](class-skills.md)가 소유한다.
- 그 전 bump(49 → 50, 프로토콜 v50)는 #206 줄임말의 `alias:` 네임스페이스 신설이다(`protocol/aliasCommands.ts`·`protocol/aliasEvents.ts`). `alias:list`·`alias:define`·`alias:delete` 명령과 `alias:table` 이벤트를 더했다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 거부하기 때문에 올렸다. 번호는 병합 직전 develop(49) + 1이고, 상세는 [`command-aliases.md`](command-aliases.md)가 소유한다.
- 그 전 bump(48 → 49, 프로토콜 v49)는 #37 감정표현과 전 서버 공지의 와이어 변경이다(`protocol/socialActions.ts`·`protocol/chatCommands.ts`·`protocol/chatEvents.ts`). `chat:emote` 명령을 삭제하고 `chat:action` 명령(40개 동사 허용 목록)으로 바꿨으며, `chat:acted`·`chat:notice` 이벤트를 신설하고 `chat:said.channel`에서 `emote`를 뺐다. 명령 삭제와 열거 축소로 구버전 서버·클라가 거부하기 때문에 올렸다. 병행 토픽 class-self-buff-skills(v48)가 먼저 병합되어 develop(48) + 1로 다시 매겼고, 상세는 [`social-chat.md`](social-chat.md)가 담당한다.
- 그 전 bump(47 → 48, 프로토콜 v48)는 #206 직업 자기 강화 기술의 `skill:` 네임스페이스 신설이다(`protocol/skillCommands.ts`·`protocol/skillEvents.ts`). `skill:selfBuff` 명령과 `skill:selfBuffResult`·`skill:selfBuffObserved`·`skill:selfBuffExpired` 이벤트를 더했다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 거부하기 때문에 올렸다. 번호는 병합 직전 develop(47) + 1이고, 상세는 [`class-skills.md`](class-skills.md)가 소유한다.
- 그 전 bump(46 → 47, 프로토콜 v47)는 #37 채팅 채널과 이야기의 와이어 변경이다(`protocol/chatCommands.ts`·`protocol/chatEvents.ts`). `chat:message.channel`에서 `broadcast`를 빼고 `pose`를 더했으며, `chat:global`·`chat:tell`·`chat:reply`·`chat:ignore` 명령과 `chat:yellEchoed`·`chat:tellSent`·`chat:told`·`chat:ignoreList`·`chat:ignoreChanged` 이벤트를 신설했다. `chat:said.channel`에 `pose`·`cheer`를 더했고, `character:setOption`·`character:clearOption`의 설정 키에 `tells`·`broadcast`·`cheer`를 더했으며(해제 키에는 `cheer`가 없다), `character:options`에 필수 불리언 세 개(`tells`·`broadcast`·`cheer`)를 더했다. 판별 union에 variant를 더하고 열거·필수 필드가 바뀌어 구버전 서버·클라가 거부하기 때문에 올렸다. 번호는 병합 직전 develop + 1이 규칙이다.
- 그 전 bump(45 → 46, 프로토콜 v46)는 #206 계정·환경 명령(`protocol/accountCommands.ts`·`protocol/accountEvents.ts`)이다. `session:quit`·`character:save` 명령과 `session:farewell`·`character:saved`·`character:optionSet` 이벤트를 신설하고, 설정 키를 `wimpy`·`familyRecall`·`manualAttack`으로 넓히며 `character:setOption`의 `option`을 생략 가능하게 하고 `character:options`에 필수 `familyRecall`을 더했다. 판별 union에 variant를 더하고 `strictObject`에 필드가 늘어 구버전 서버·클라가 거부하기 때문에 올렸다. 번호는 병합 직전 develop + 1이 규칙이고, 병행 토픽과 겹치면 나중에 병합하는 쪽이 고친다.
- 그 전 bump(44 → 45, 프로토콜 v45)는 이동 확장 명령(귀환·경계·눌러)의 `world:recall`·`world:prepare`·`world:push` 명령과 `world:recalled`·`world:recallObserved`·`world:prepared`·`world:prepareObserved` 이벤트 신설이다(`protocol/movementCommands.ts`·`protocol/movementEvents.ts`). 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 거부하기 때문에 올렸다. 병렬 토픽 #310이 먼저 44를 써서 develop 현재값 + 1로 매겼다.
- 그 전 bump(43 → 44, 프로토콜 v44)는 #310 공격 주문·디버프 PvP의 `magic:pvpReceived`·`magic:pvpObserved`·`magic:debuffReceived` 이벤트 신설이다(`protocol/pvpMagicEvents.ts`). 판별 union에 variant를 더하면 구버전 클라가 신규 `type`을 거부하기 때문에 올렸다. 병렬 토픽 #129가 먼저 43을 써서 develop 현재값 + 1로 다시 매겼다.
- 그 전 bump(42 → 43, 프로토콜 v43)는 #129 방 표시 광원·실명 게이트의 `roomViewShape` 선택 필드 `obscured`(`'dark' | 'blind'`) 신설이다. `world:room`과 봐 방 결과가 같은 shape를 쓰고 variant가 `z.strictObject`라 구버전 클라가 모르는 키로 거부하며, v42 클라가 가려진 뷰를 빈 방으로 그리지 않도록 올렸다.
- 그 전 bump(41 → 42, 프로토콜 v42)는 #275 은행 명령 연결의 `item:bank` 명령과 `bank:list`·`bank:result`·`bank:observed` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 거부하기 때문에 올렸다.
- 그 전 bump(40 → 41, 프로토콜 v41)는 #248 PvP의 `combat:pvpAttacked`·`combat:pvpReceived`·`combat:pvpObserved` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 클라가 신규 `type`을 거부하기 때문에 올렸다.
- 그보다 전 bump(39 → 40, 프로토콜 v40)는 #199 이동 등반 낙상의 `world:fell`·`world:fellObserved` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 클라가 신규 `type`을 거부하기 때문에 올렸다.
- 그 전 bump(38 → 39, 프로토콜 v39)는 #202 셋째 하위 토픽(누구·사용자검색)의 `info:query` `who`·`whois` action과 `info:result` `who`·`whois` 결과 신설이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `action`을 거부하기 때문에 올렸다.
- 그보다 전 bump(37 → 38, 프로토콜 v38)는 #202 둘째 하위 토픽(봐)의 `info:query` action `look`, `info:result` action `look`(kind room·item·creature), `info:observed` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 값을 거부하기 때문에 올렸다.
- 그 전 bump(36 → 37, 프로토콜 v37)는 #296의 `chat:said` 계약 강화다. `text` 금지 집합을 `\p{Bidi_Control}`와 보이지 않는 문자(폭 0 서식 문자·한글 채움 문자)까지 넓히고, `speakerName`에 이름 금지 문자 refine(`containsForbiddenNameChars`), `target`에 본문 금지 문자 refine을 걸었다. 필드 형태는 그대로지만 아웃바운드 계약이 좁아져 구버전 서버가 보낼 수 있던 프레임을 신버전 클라가 거부하기 때문에 올렸다. 인바운드 명령 스키마는 바뀌지 않았다.
- 그 전 bump(35 → 36, 프로토콜 v36)는 #237의 `chat:said` 계약 강화다. `text`에 제어문자·양방향 서식 문자·줄·문단 구분자 부재 refine을 걸고, `speakerName`에 상한 40(`CHARACTER_NAME_MAX`)을 걸었다. 아웃바운드 계약이 좁아져 구버전 서버가 보낼 수 있던 프레임을 신버전 클라가 거부하기 때문에 올렸다.
- 그 전 bump(34 → 35, 프로토콜 v35)는 #202의 `info:query` 명령과 `info:result` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 거부하기 때문에 올렸다.
- 그 전 bump(33 → 34, 프로토콜 v34)는 #277의 `item:merchant` 명령과 `merchant:list`·`merchant:result`·`merchant:observed` 이벤트 신설이다.
- 그 전 bump(32 → 33, 프로토콜 v33)는 #119의 `progress:teach` 명령과 `progress:taught`·`progress:learned`·`progress:teachObserved` 이벤트 신설이다.
- 그 전 bump(31 → 32, 프로토콜 v32)는 #203의 `item:shop` 명령과 `shop:list`·`shop:result`·`shop:observed` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 거부하기 때문에 올렸다.
- 그 전 bump(30 → 31, 프로토콜 v31)는 #272의 `world:door` 명령과 `world:doorResult`·`world:doorObserved` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 거부하기 때문에 올렸다.
- 그 전 bump(29 → 30, 프로토콜 v30)는 #226의 `inventory:snapshot` `reason` 확장(`death`)이다. 구버전 클라가 `reason`의 새 enum 값을 거부하기 때문에 올렸다.
- 그 전 bump(28 → 29, 프로토콜 v29)는 #205의 `InventoryItemView`에 선택 필드 `useVerb`(`drink`·`read`·`zap`) 추가다. 구버전 클라가 `strictObject`의 모르는 키를 거부하기 때문에 올렸다.
- 그 전 bump(27 → 28)는 #205의 `item:drink`·`item:read`·`item:zap`·`item:use` 명령 신설, `item:consumed` 이벤트 신설, `magic:cast`의 선택 필드 `delivery`·`notice` 추가, `item:observed` action 확장(`drink`)과 `item:bounced` action 확장(`drink`·`read`·`zap`)이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 `unknown_type`으로 거부하고, 구버전 클라가 모르는 키와 새 `action` 값을 거부하기 때문에 올렸다.
- 그 전 bump(26 → 27, 프로토콜 v27)는 #201의 `item:wear`·`item:remove`·`item:wield`·`item:hold`·`equipment:list` 명령 신설, `inventory:updated`·`item:equipped`·`item:unequipped`·`item:burned`·`item:bounced` 이벤트 신설, `item:observed`의 `action` 확장(`wear`·`remove`·`wield`·`hold`·`bounce`)과 필수 필드 `wearflag` 추가, `inventory:snapshot`의 `reason` 확장(`equipment`)이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 `unknown_type`으로 거부하고, 구버전 클라가 `strictObject`의 모르는 키(`wearflag`)와 새 `action`·`reason` 값을 거부하기 때문에 올렸다.
- 그 전 bump(25 → 26)는 #224의 `item:drop`·`item:dropGold`·`item:put`·`item:take` 명령 신설, `item:get`의 `all` 지목 추가, `inventory:removed`·`item:dropped`·`item:droppedGold`·`item:put`·`item:taken`·`item:gotAll` 이벤트 신설, `item:observed`의 `itemName` 필드를 `action`·`itemNames`·`containerName`·`amount`로 바꾼 변경이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 `unknown_type`으로 거부하고, 구버전 클라가 `strictObject`의 모르는 키와 `itemName` 없는 `item:observed`를 거부하기 때문에 올렸다.
- 그 전 bump(24 → 25)는 #259의 `chat:said` `speakerCharacterId`·`speakerName` nullable 쌍 확장이다. 투명한 화자의 발화를 못 보는 수신자에게 신원 없이 보내려고 두 필드가 함께 `null`이 될 수 있게 했다. 구버전 클라가 `null`을 거부하기 때문에 올렸다.
- 그 전 bump(23 → 24)는 #229의 `magic:cast` outcome `buffed`, `magic:buffReceived`·`magic:buffObserved`·`world:unveiled` 이벤트 신설과 `magic:received.actor`의 nullable 확장이다. 판별 union에 variant를 더하면 구버전 클라가 신규 `outcome`·`type`을 거부하고, 구버전 클라가 `actor: null`을 거부하기 때문에 올렸다.
- 그 전 bump(22 → 23)는 #230의 `magic:cast` outcome `debuffed`와 `magic:debuffObserved` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 클라가 신규 `outcome`·`type`을 거부하기 때문에 올렸다.
- 그 전 bump(21 → 22)는 #198의 `character:setOption`·`character:clearOption` 명령과 `character:options`·`character:optionCleared` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 `unknown_type`으로 거부하기 때문에 올렸다. 자동 도주는 기존 `combat:flee` 이벤트를 그대로 써서 bump 사유가 아니다.
- 그 전 bump(20 → 21)는 #249의 `combat:upDmg` 명령과 `combat:upDmgResult`·`combat:upDmgObserved`·`combat:upDmgExpired` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 `unknown_type`으로 거부하기 때문에 올렸다.
- 그 전 bump(19 → 20)는 #247의 `world:hide` 명령과 `world:hid`·`world:hideObserved`·`world:stealthFailed` 이벤트 신설, `world:presence`의 `change` 유니온에 `concealed`·`revealed` variant 추가다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`과 신규 `change`를 거부하기 때문에 올렸다.
- 그 전 bump(18 → 19)는 #198의 `combat:flee` 명령과 `combat:flee` 이벤트 신설, `world:presence` `moved-out`의 필수 필드 `fled` 추가다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 `unknown_type`으로 거부하고, 구버전 클라가 `strictObject`의 모르는 키 `fled`를 거부하기 때문에 올렸다.
- 그 전 bump(17 → 18)는 인벤 패널의 `inventory:added` 필드 추가다. 삽입 위치 `index`(0 이상 정수)가 필수 필드로 더해졌다. 구버전 클라가 `strictObject`의 모르는 키를 거부하고, 구버전 서버의 `inventory:added`는 새 필수 필드가 없어 신버전 클라가 거부하기 때문에 올렸다.
- 그 전 bump(16 → 17)는 스탯·전투 패널의 `character:stats` 필드 추가다. 능력치 5-튜플 `stats`와 `gold`가 필수 필드로 더해졌다. 구버전 클라가 `strictObject`의 모르는 키를 거부하고, 구버전 서버의 `character:stats`는 새 필수 필드가 없어 신버전 클라가 거부하기 때문에 올렸다.
- 그 전 bump(15 → 16)는 구조화 명령 UI의 명령 필드 추가다. `combat:attack`·`item:get`의 `target`이 선택이 되고 `instanceId`가 더해졌으며, `progress:cast`에 `instanceId`·`characterId`가, `chat:said`에 필수 `speakerName`이 더해졌다. 구버전 서버·클라가 `strictObject`의 모르는 키를 거부하고, 구버전 클라가 `speakerName` 없는 `chat:said`와 `target` 없는 명령 형태를 다루지 못하기 때문에 올렸다.
- 그 전 bump(14 → 15)는 #228의 `magic:cast` outcome `restored`, `magic:received` 이벤트 신설과 `magic:observed` target `player` 추가다. 새 `type`·`outcome`은 구버전 클라가 거부하고, `magic:observed`의 target 유니언에 variant가 늘면 구버전 클라가 `player` target을 파싱하지 못하기 때문에 올렸다.
- 그 전 bump(13 → 14)는 #122의 `progress:cast` 명령과 `magic:cast`·`magic:observed` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 `unknown_type`으로 거부하기 때문에 올렸다.
- 그 전 bump(12 → 13)는 #222의 `inventory:list` 명령과 `inventory:snapshot`·`inventory:added`·`item:got` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 `unknown_type`으로 거부하기 때문에 올렸다. 이 bump로 진입 이벤트 순서에도 `inventory:snapshot`이 붙는다(아래 §진입 이벤트 순서).
- 그 전 bump(11 → 12)는 #196의 `item:get` 명령과 `item:gotGold`·`item:observed` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 서버·클라가 신규 `type`을 `unknown_type`으로 거부하기 때문에 올렸다.
- 그 전 bump(10 → 11)는 #195의 `combat:aggro` 이벤트 신설이다. 선공 시작을 방 점유자 전원에게 알리는 variant라, 구버전 클라가 신규 `type`을 `unknown_type`으로 거부하지 않도록 올렸다.
- 그 전 bump(9 → 10)는 #212의 `world:room` 선택 필드 `refresh` 신설이다. optional 필드지만 variant가 `z.strictObject`라 구버전 클라가 모르는 키로 `safeParse`를 거부하므로 올렸다.
- 그보다 앞선 bump(8 → 9)는 #186의 `combat:observed` 이벤트 신설이다. 공격자 외 같은 방 점유자에게 공격 결과를 보내는 variant라, 구버전 클라가 신규 `type`을 `unknown_type`으로 거부하지 않도록 올렸다.
- 7 → 8은 `combat:round` 이벤트 신설이다. 몬스터 tick 라운드 결과를 수신자별로 보내는 variant라, 구버전 클라가 신규 `type`을 `unknown_type`으로 거부하지 않도록 올렸다.
- 그 전 bump(6 → 7)는 `world:presence` 이벤트 신설이다. 같은 방 점유자에게 다른 사람의 입·퇴장 델타를 보내는 variant라, 구버전 클라가 신규 `type`을 `unknown_type`으로 거부하지 않도록 올렸다.
- 그 전 bump(5 → 6)는 #121의 `combat:attack` 명령과 `combat:attacked`·`character:stats` 이벤트 신설이다. 판별 union에 variant를 더하면 구버전 서버가 신규 `type`을 `unknown_type`으로 거부하기 때문에 올렸다.
- 그 전 bump는 #120의 `progress:study` 명령·`progress:studied` 이벤트 신설(4 → 5)이었다.
- 그 전은 E11(#60)의 `world:room` 페이로드 확장이었다. 기존 variant가 `z.strictObject`라 required 필드를 추가하면 구버전 클라의 `safeParse`가 깨진다.

**`payloads.ts`** — 명령 인자 패턴의 building block 4종이다. 무한의 명령 어휘는 인자 구조로 보면 4패턴으로 수렴한다. 이 4패턴을 독립된 `z.strictObject`로 고정해 command 봉투가 재사용한다. 다단 대화(prompt/response) payload는 T2 경계라 여기에 두지 않는다.

| 스키마 | shape | 용도 |
|------|------|------|
| `noArgsPayloadSchema` | `{}` | (a) 무인자. 대상이나 텍스트 없이 동작만 한다(예: 둘러보기) |
| `targetOrdinalPayloadSchema` | `{ target: string(1..32), ordinal?: int(1..99) }` | (b) 대상+서수. 같은 이름의 대상이 여럿일 때 n번째를 지목한다(생략 시 첫 번째). 상한은 모듈 상수 `COMMAND_TARGET_MAX`(32)·`COMMAND_ORDINAL_MAX`(99)가 정하고, `progress:study`가 이 블록을 spread한다. `combat:attack`·`item:get`·`progress:cast`는 `target`이 선택이라 spread하지 않고 `shape.target`·`shape.ordinal`을 필드 단위로 가져와 형태·상한의 단일 출처를 지킨다 |
| `commandIdSchema` | `string(1..64)` | (4패턴 외 보조) 명령이 지목하는 개체·사람 id(`instanceId`·`characterId`). 상한은 `COMMAND_ID_MAX`(64)이고 입력 위생용이다. 완전 일치로 해석한다. 이벤트 쪽 id는 서버가 만드는 값이라 상한을 두지 않는다. 배럴이 `COMMAND_ID_MAX`·`CHAT_TEXT_MAX`·`COMMAND_TARGET_MAX`를 노출해 클라이언트 입력란의 `maxLength`가 같은 값을 쓴다 |
| `correlationIdFieldSchema` | `string(0..64)`, optional | (4패턴 외 보조) 모든 명령의 상관 키 `id`(아래 `commands.ts` 목록의 `id?: string`). 상한은 `CORRELATION_ID_MAX`(64)이고 입력 위생용이다. 서버가 뜻을 읽지 않고 되돌려 주기만 하는 값이라 빈 문자열도 받으며, 그래서 `commandIdSchema`와 따로 둔다. 새 명령의 `id`도 이 스키마를 쓴다. `correlationId.test.ts`가 `clientCommandSchema`의 모든 갈래를 열거해 강제한다 |
| `targetSecondaryPayloadSchema` | `{ target: string, secondary: string }` | (c) 대상+보조대상. 두 대상을 엮는다(예: 상자에 열쇠 사용) |
| `freeTextPayloadSchema` | `{ text: string }` | (d) 자유 텍스트. 임의 문자열 한 덩어리다(예: 말하기·echo) |

**`session.ts`** (T2) — 세션 계열 와이어 building block이다. `systemEvents.ts`가 `session:prompt`·`session:characterList` variant에서 재사용한다. import 방향은 systemEvents → session 단방향이라 순환이 없다. 영속 스키마(`schema/character.ts`)와 독립된 와이어 전용 스키마로 새로 만들었다(Pick이나 파생을 쓰지 않음).

| 스키마 | shape | 용도 |
|------|------|------|
| `promptKindSchema` | `z.enum(['selectCharacter', 'createField'])` | prompt 종류. 선택 단계와 생성 필드 입력 단계(확인도 createField) |
| `promptOptionSchema` | `{ value: string(min 1), label: string(min 1) }` | prompt 선택지. `value`는 `session:reply.value`와 일치하는 기계값, `label`은 사람이 보는 표시 |
| `characterSummarySchema` | `{ characterId, name, class: int, race: int, level: int }` | 캐릭터 선택 화면의 와이어 요약. 영속 `_id` 대신 `characterId`를 쓰고, persistence에는 없는 `level`을 포함 |

**`commands.ts`** — `clientCommandSchema = z.discriminatedUnion('type', [...])`. top-level `type` 리터럴로 명령을 판별하며, 각 variant는 리터럴 discriminator를 둔 `strictObject`다.

- `{ type: 'system:ready', protocolVersion: int }` — 핸드셰이크 개시. client가 아는 프로토콜 버전을 실어 첫 메시지로 보낸다.
- `{ type: 'debug:echo', text: string(min 1), id?: string }` — 진단용 echo 요청. `freeTextPayloadSchema.shape`를 새 strictObject에 spread해 재사용하되, 리터럴 discriminator와 strict는 유지한다. `id`는 client가 응답을 짝짓는 optional 상관 키다.
- `{ type: 'session:reply', promptId: string(min 1), value: string(min 1, max 256), id?: string }` — 세션 prompt 응답(T2). `promptId`가 가리키는 질문에 `value`로 답한다. `value`는 자유 사용자 입력이라 바깥쪽에 거친 상한 `max 256`을 둔다. 도메인별 세부 상한(캐릭터 이름 `max 40` 등)은 세션 핸들러가 추가로 강제한다(다층 방어).
- `{ type: 'session:selectCharacter', characterId: string(min 1), id?: string }` — 캐릭터 선택(T2). `characterId`로 입장할 캐릭터를 지목한다.
- `{ type: 'chat:message', channel: 'say'|'yell'|'pose', text: string(min 1, max 512), id?: string }` — 방 채팅(E3-4, v47). `channel`이 전파 범위를 정하고(`say`·`pose`는 방, `yell`은 방과 인접 방 1홉) `text`는 발화 내용이다. 채널로 전파되는 필드라 프레임 상한과 별도로 필드 단위 길이 상한을 둔다(DoS floor). `broadcast`(잡담)는 v47에서 삭제하고 `chat:global`로 옮겼다 — 옛 경로를 남기면 레벨·비용 게이트 없는 우회로가 된다. 정의는 `protocol/chatCommands.ts`다.
  - 서버는 본문 정규화 뒤 빈 본문이면 채널별 원문(`뭘 말하고 싶으세요?`·`무슨말을 외치려구요?`·`무슨말을 표현하시려구요?`)으로, 침묵(PSILNC)이면 채널별 침묵 원문으로 `error{rule_rejected}`(`id` 반향)를 돌려준다. 거부는 은신을 풀지 않는다. 감정표현은 `chat:action`이 맡는다(아래).
- `{ type: 'chat:global', channel: 'broadcast'|'cheer', text: string(min 1, max 512), id?: string }` — 전역 채널 잡담·환호(#37, v47, 원본 `broadsend`·`broadsend2`). 레벨(20 미만, CARETAKER 미만 클래스)·침묵·체력 비용·목숨 판정은 서버 `handlers/globalChat.ts`가 하고, 거부는 `error{rule_rejected, 원문}`이 `id`를 반향한다(라이브 미등록·화자 이름 미해석은 상태를 바꾸기 전에 `error{internal}`). 비용 곡선은 `chat/globalChatCost.ts`(직전 전역 발화 뒤 경과 시간 기반, 접속 단위 `lastGlobalAt`)이며 SUB_DM 이상은 차감·목숨 판정을 면제받는다. 일일 횟수 제한은 판정하지 않는다. 통과하면 수신 거부 필드(`noBroadcast`·`noCheer`)가 켜지지 않은 라이브 접속자 전원(발화자 포함)에게 가림 없는 `chat:said`를 보내고, 비용을 뺐으면 `character:stats` 1개로 답한다. 잡담·환호는 은신을 풀지 않는다. 기준은 [`freechat-permission-seam.md`](freechat-permission-seam.md)다.
- `{ type: 'chat:tell', target: string(min 1, max 40), text: string(min 1, max 512), id?: string }` — 이야기(#37, v47, 원본 `sendman`). `target`은 접속자 이름이며 서버가 `findTellTarget`(완전 일치 우선, 없으면 등록 순서의 마지막 접두 일치, [`name-matching.md`](name-matching.md))으로 찾는다. 발신자에게 `chat:tellSent` 1개, 대상에게 `chat:told`를 보낸다. 거부(`error{rule_rejected}`)는 대상 없음·투명 대상(`누구에게 말을 전하시려구요?`), 대상의 이야기 듣기 거부(`<대상>님은 이야기 듣기 거부 상태입니다.`), 대상의 듣기거부 목록(`<대상>님은 이야기 거부중입니다.`), 빈 본문, 발신자 침묵이다(발신자 라이브 미등록·이름 미해석은 `error{internal}`). 대상에게 보내다 예외가 나면 두 캐릭터 id만 실은 로그를 남기고 대상의 `replyTo`를 바꾸지 않으며, 발신자에게는 그대로 `chat:tellSent`를 보낸다. 판정에서 난 예외는 격리하지 않는다. 은신을 풀지 않으며 자기 자신에게도 보낼 수 있다.
- `{ type: 'chat:reply', text: string(min 1, max 512), id?: string }` — 대답(#37, v47, 원본 `resend`). 연결 단위로 기억한 마지막 이야기 상대에게 답한다(`findWhoTarget` 완전 일치). 기록·대상이 없으면 `누구에게 말을 전하시려구요?`이고, 나머지 판정·응답과 송신 실패의 처리는 `chat:tell`과 같다.
- `{ type: 'chat:ignore', target?: string(min 1, max 40), id?: string }` — 듣기거부(#37, v47, 원본 `ignore`). 연결 단위 목록이라 접속이 끝나면 사라진다. `target`이 없으면 `chat:ignoreList` 1개로 목록을 돌려주고, 있으면 목록에 있으면 빼고(`removed`) 없으면 접속 중인 캐릭터를 찾아 앞에 넣는다(`added`). 접속 중이 아니거나 DM 투명이면 `그 사용자는 접속중이 아닙니다.`로 거부한다. 세션 연결이 없으면 `error{internal}`이다. 목록 크기 상한은 두지 않는다.
- `{ type: 'chat:action', action: 40개 동사 enum, target?: string(min 1, max 64), ordinal?: int(≥ 1), text?: string(min 1, max 512), id?: string }` — 감정표현(#37, v49, 원본 `action`). `chat:emote`(E3-4)는 v49에서 삭제했다. `target`은 서버가 방에서 해석할 질의이고 `text`는 동사 앞 원문(부사 원문)이다. 침묵(PSILNC)이면 `error{rule_rejected, 한마디도 할수 없습니다!}`다.
- 결과는 시점별 `chat:acted`(`actor`·`target`·`observer`, 투명 행위자·대상은 이름 null)이고, 전 서버 공지는 `chat:notice{notice: kind 판별 union}`(`arrived`·`departed`·`died`·`levelUp`·`prestige`·`statUpgrade`·`married`·`divorced`·`familyJoined`·`familyLeft`)다. 둘 다 상태 이벤트라 `correlationId`를 싣지 않는다. 판정·와이어 상세는 [`social-chat.md`](social-chat.md)가 담당한다.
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
- `{ type: 'character:showTitle', id?: string }` · `{ type: 'character:setTitle', title: string, id?: string }` · `{ type: 'character:clearTitle', id?: string }` · `{ type: 'character:setDescription', description: string, id?: string }` — 칭호·칭호삭제·묘사(#346). `title`은 원본 바이트 폭 78 이하, `description`은 `''`(지우기) 또는 폭 28 이하이고 이름 금지 문자를 막는다. 칭호 셋의 성공은 `character:title`, 묘사는 `character:described`, 칭호가 없는 삭제는 `error{rule_rejected}`(`correlationId` = `id`)다. 기준은 [`growth-personal-commands.md`](growth-personal-commands.md)다.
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
  - `all`(`모두`·`모든X`)은 (임무 아이템마다) `quest:completed` → `item:gotAll` → `inventory:added`×N → (금화나 임무 아이템) `character:stats` 1회 → `world:room`으로 답한다(§`모두` 응답 순서). 판정 기준은 [`items-equipment.md`](items-equipment.md) §버리기·`냥` 버리기·넣기·꺼내기·`모두`다.
- `{ type: 'item:drop', target?: string(min 1, max 32), ordinal?: int(min 1, max 99), objectId?: string(min 1, max 64), all?: true, id?: string }` — 소지품(미착용) 아이템 버리기(#224). 지목은 `item:get`과 같은 3형태다 — `objectId`(소지품 항목 id, `inventory:snapshot`의 `id`)·이름(+서수)·`all`(선택 `target` 이름 필터) 중 정확히 하나(`refine` `hasExactlyOneItemForm('objectId')`, 술어는 `item:get`·`item:put`(아이템)과 공유한다). 게이트·제물 방(RDUMPR) 판정은 전부 서버가 담당한다. 결과 `item:dropped`는 상태 이벤트라 상관 키를 싣지 않고, 거부 `error{rule_rejected}`가 `id`를 `correlationId`로 반향한다.
- `{ type: 'item:dropGold', amount: int(min 1, max Number.MAX_SAFE_INTEGER), id?: string }` — `냥` 버리기(#224). 금액만 받는다. `냥` 문자열 해석은 명령 입력란 파서(#264, `packages/client/src/commandLine/`) 몫이고 소지금 게이트는 서버가 담당한다. `id`는 상관 키(선택)다.
- `{ type: 'item:give', target, ordinal?, recipient, recipientOrdinal?, id? }`·`{ type: 'item:giveGold', amount, recipient, recipientOrdinal?, id? }` — 줘(v57). 이름은 1..32자, 서수 1..99, `amount`는 `item:dropGold`와 같은 범위다. 결과 이벤트는 `item:given`(본인)·`item:received`(받는 사람, 투명한 주는 사람은 `giverName: null`)·`item:giveObserved`(관찰자)이고 `itemName`·`amount` 중 정확히 하나를 싣는다. `item:given`만 transient 오류를 해제한다. 기준은 [`item-give.md`](item-give.md)다.
- `{ type: 'item:incinerate', target, ordinal?, id? }` — 태워·소각(v58). 이름 1..32자, 서수 1..99, 전체·id 지목 없음. 결과는 본인 `inventory:removed` → `item:incinerated{itemName, jackpot}` → `character:stats`, 관찰자 `item:incinerateObserved{actor, itemName, jackpot}`이고 `item:incinerated`만 transient 오류를 해제한다. 감정은 `info:query` action `appraise`다. 기준은 [`item-burn-appraise.md`](item-burn-appraise.md)다.
- `{ type: 'forge:open', variant: 'forge'|'newforge', id? }` · `{ type: 'forge:make', variant, kind: 1..5, material: 1..3, temper: 1..5, name, id? }` — 제련·무기만들기(#345). `forge:open`은 대장간 방 게이트(무기만들기는 방 611)만 보고 본인 `forge:composing{variant, classBarred}`로 composer `forge` 갈래를 연다. `forge:make`는 이름 규칙(괄호 없음, 원본 바이트 폭 3~20, 금지 문자 없음)을 스키마가 보고, 서버가 방·611·금강석 직업·금화를 다시 판정한다. 성공은 본인 `inventory:added` → `character:stats` → `forge:made`, 관찰자 `forge:observed{actor}`이고 거부는 `error{rule_rejected, 원문}`이다. 기준은 [`smithy-forge.md`](smithy-forge.md)다.
- `{ type: 'item:rename', target, ordinal?, name, id? }` · `{ type: 'item:remember', target, ordinal?, id? }` — 명명·기억(#346). `item:rename`의 `name`은 원본 바이트 폭 79 이하·이름 금지 문자 없음을 스키마가 보고 빈 문자열을 허용하며(대상·OCNAME 판정 뒤 응답 없음) 공백만 있는 이름은 거부한다. 서버는 미착용 소지품 해석, OCNAME(명명) 또는 광장·빈 돌 값 1001(기억)을 판정한다. 성공은 본인 `inventory:updated` → `item:renamed` | `item:remembered`, 관찰자 `item:renameObserved{actor}` | `item:rememberObserved{actor}`이고 거부는 `error{rule_rejected, 원문}`이다. 기준은 [`growth-personal-commands.md`](growth-personal-commands.md)다.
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
- `{ type: 'world:hide', id?: string }` — 숨어(#247). 인자가 없다(`progress:train` 선례). 물건 숨기기(`숨겨 <물건>`)는 옮기지 않았고 `숨겨`·`숨어`는 둘 다 자기 은신 명령이다. `id`는 상관 키(선택)다.
  - 대기 간격·성공률·실명 상한은 전부 서버가 판정한다. 대기 중이면 `error{rule_rejected, "N초동안 기다리세요."}`(1초면 `1초만 기다리세요.`)로 거부하고 `id`를 `correlationId`로 반향한다. 라이브 상태·방을 해석하지 못하면 `error{internal}`이며 대기를 소모하지 않는다.
  - 시도가 성공이든 실패든 대기를 소모하고 `world:hid` 1개로 답한다. 기준은 [`character-flags.md`](character-flags.md) §은신 라이브 작성자와 해제 지점이다.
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
- `{ type: 'item:shop', action: 'list'|'buy'|'sell'|'value'|'repair', target?: string(max COMMAND_TARGET_MAX), ordinal?, id?: string }` — 방 상점 명령 품목·사·팔아·가치(가격)·수리(#203). 다섯 명령이 물건 지목 형태를 공유해 variant 하나에 `action`으로 가른다(`world:door` 선례). action 목록은 `shopActionSchema` 하나가 명령과 이벤트에 공통이다.
  - 서수는 1..99이고 `target`이 있을 때만 허용한다(`refine`). 인자가 비면 서버가 명령별 원문("무엇을 사시려구요?" 등)으로 거부한다. list는 `target`을 무시한다.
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
  - `{ type: 'info:query', action: 'help', topic: string(max COMMAND_TARGET_MAX), handler: string(1..COMMAND_TARGET_MAX)|null, id?: string }` / `{ type: 'info:query', action: 'welcome', id?: string }` — 도움말·환영(#347, 원본 `help`·`welcome`). 둘 다 `strictObject`이고 결과는 `info:result{action:'help'|'welcome', lines: string[≤200]}`이다. 상세는 [`help-welcome.md`](help-welcome.md)가 소유한다.
  - 거부는 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 결과 `info:result`는 상관 키 없는 상태 이벤트다. 기준은 [`info-commands.md`](info-commands.md)다.
- `{ type: 'combat:upDmg', id?: string }` — 잠력격발(#249, 원본 `up_dmg`). 인자가 없다(`progress:train` 선례). `id`는 상관 키(선택)다. 네임스페이스는 효과가 맨손 피해·다중공격과 체력·도력에 걸리므로 `combat`이다.
  - 자격(무적 이상)·사용 중·대기·성공률 판정은 전부 서버가 한다. 클래스 미달은 `error{rule_rejected, "무적만 사용할 수 있는 기술입니다."}`, 사용 중은 `"당신은 지금 잠력격발을 사용중입니다."`, 대기 중은 `"N분 NN초 기다리세요."`로 거부하고 `id`를 `correlationId`로 반향한다. 거부는 대기를 소모하지 않고 굴리지 않는다. 라이브 상태·방을 해석하지 못하거나 전투상태 재조립이 실패하면 `error{internal}`이다.
  - 굴림까지 간 시도는 성공이든 실패든 `combat:upDmgResult` 1개로 답한다(성공은 `character:stats`가 뒤따른다). 기준은 [`combat.md`](combat.md)·[`character-flags.md`](character-flags.md)다.
- `{ type: 'skill:melee', skill: 'backstab'|'circle'|'bash'|'kick', target: string, ordinal?: int, id?: string }` — 직업 전투 기술 네 개(기습·교란·맹공·차기, v51, `protocol/skillCommands.ts`). 몬스터·같은 방 사람을 이름으로 지목한다. 판정·대기·문구 상세는 [`class-skills.md`](class-skills.md)가 소유하고 거부는 `error{rule_rejected, 원문}`(`id` 반향)이다.
- `{ type: 'skill:turnCooldown', skill: 'magic_stop'|'poison_mon'|'turn'|'absorb', target: string, ordinal?: int, id?: string }` — 직업 대기 공유 기술 네 개(혈도봉쇄·독살포·방혼술·흡성대법, v53). 몬스터만 지목하고 상세·거부는 [`class-skills.md`](class-skills.md)가 소유한다.
- `{ type: 'skill:selfBuff', skill: 'haste'|'pray'|'power'|'accurate'|'meditate', id?: string }` — 직업 자기 강화 기술 다섯 개(활보법·신원법·기공집결·살기충전·참선, v48, `protocol/skillCommands.ts`). 인자 없는 시간제 자기 효과이고 판정·효과·와이어 상세는 [`class-skills.md`](class-skills.md)가 소유한다. 거부는 `error{rule_rejected, 원문}`이고 `id`를 반향한다.
- `{ type: 'character:setOption', option?: 'wimpy'|'familyRecall'|'manualAttack'|'tells'|'broadcast'|'cheer', value?: int(−2147483648..2147483647), id?: string }` — 설정(#198, 원본 `설정 <키>`; #206이 키를 넓히고 `option`을 생략 가능하게 했고, #37이 수신 거부 키 `tells`·`broadcast`·`cheer`를 더했다). `option`은 `optionKeySchema`(`z.enum(['wimpy', 'familyRecall', 'manualAttack', 'tells', 'broadcast', 'cheer'])`)다. `value`는 `wimpy`에만 허용한다(`refine`, 위반은 `value` 경로의 `bad_payload`).
  - **`option` 생략 = 설정 목록 요청**이다(원본 `설정` 무인자·미지정 키). 서버는 상태를 바꾸지 않고(확정·마킹 없음) `character:options` 1개만 돌려준다.
  - `value` 생략은 원본 인자 없음(`val[1] = 1`)이다. 범위는 원본 인자인 C `long`(32비트)이고 그 밖·비정수는 `bad_payload`다. 해석(1·생략 → 10, 하위 16비트 부호 잘림, 최소 2)은 서버 `resolveWimpyThreshold`(`character/wimpyThreshold.ts`)가 한다.
  - `wimpy`: PWIMPY를 켜고 해석한 임계값을 `wimpy{threshold}`에 저장한 뒤 `character:options` 1개로 답한다. `familyRecall`: 패거리원(`family != null`)이면 `familyRecall = true`로 확정하고 `[character:optionSet{familyRecall, set}, character:options]`(순서 고정)로, 아니면 확정 없이 `[optionSet{familyRecall, notInFamily}, options]`로 답한다. `manualAttack`: 상태가 없어 확정 없이 `[optionSet{manualAttack, set}, options]`로 답한다.
  - **수신 거부 키(#37)**: `tells`(이야기듣기, PIGNOR)·`broadcast`(잡담듣기, PNOBRD)·`cheer`(환호듣기, PNOBR2)는 원본 `set()`처럼 **토글**이다 — 설정할 때마다 해당 거부 필드(`noTells`·`noBroadcast`·`noCheer`)가 켜지고 꺼지기를 반복한다. 확정은 라이브 `register` 뒤 마킹 1회(write-behind)이고, `[character:options]` 1개로 답한다(`optionSet`은 없다). 기준은 [`character-flags.md`](character-flags.md)다.
  - 라이브 상태를 해석하지 못하면 `error{internal}`이고 `id`를 `correlationId`로 반향한다. 저장한 값은 전투상태 재조립 없이 다음 판정부터 쓰인다.
  - 클라는 두 경로로 보낸다. `OptionsForm`(라벨 `도망수치`, 정수 입력, 버튼 `설정`·`해제`)은 입력을 비우면 `value`를 싣지 않고, 정수가 아니거나 범위 밖이면 보내지 않고 폼 안에 `정수를 입력하세요.`를 보이며 입력란에 `aria-invalid`를 붙인다(입력이 유효해지거나 유효한 설정을 보내면 지운다). 명령 입력란(`commandLine/interpretAccountCommand.ts`)은 `설정`·`색 설정`(미지정 키)을 키 없는 목록 요청으로, `도망수치 30 설정`·`패거리귀환 설정`·`수동공격 설정`·`이야기듣기 설정`·`잡담듣기 설정`·`환호듣기 설정`을 키별 명령으로 보낸다. 도망수치 값은 첫 인자의 서수이고 `1`(숫자 없음 포함)이면 `value`를 생략하며 int32 밖은 폼과 같은 `정수를 입력하세요.`로 로컬 거부한다.
- `{ type: 'character:clearOption', option: 'wimpy'|'familyRecall'|'manualAttack'|'tells'|'broadcast', id?: string }` — 해제(#198, 원본 `해제 <키>`). 인자를 받지 않는다(`value`가 있으면 `bad_payload`). `option`은 필수다. 해제 키는 `clearableOptionKeySchema = optionKeySchema.exclude(['cheer'])`다 — 원본 `clear()`에 환호듣기거부 갈래가 없어 `cheer`는 `bad_payload`로 거부한다(#37). 수신 거부 키 해제(`tells`·`broadcast`)는 해당 거부 필드에 `false`를 대입한다.
  - `wimpy`는 PWIMPY를 끄고(`wimpy = null`), `familyRecall`은 `familyRecall = false`를 대입해(키를 지우지 않는다) 확정한다. `manualAttack`은 상태가 없어 확정하지 않는다. 모두 `character:optionCleared` 1개로 답한다. 원본 `clear()`처럼 이전 상태를 보지 않아 이미 꺼져 있어도 같은 결과다. 라이브 상태를 해석하지 못하면 `error{internal}`이다.
  - 무인자 `해제`와 해제 키 밖의 키(`색 해제`, 해제 키가 없는 `환호듣기거부` 포함)는 상태를 보지 않는 고정 문구라 클라가 **송신 없이 로컬 거부**한다. 무인자는 `[해제 도움말]이라고 치시면 모든 설정사항들을 볼 수 있습니다.`, 미지정 키는 `잘못 지정되었습니다.`다.
  - 기준은 [`character-flags.md`](character-flags.md)·[`combat.md`](combat.md) §자동 도주다.
- `{ type: 'session:quit', id?: string }` — 끝(#206, 원본 `끝`). 인자가 없다(`strictObject`). 방 안 몬스터와 싸우는 중이고 `now < nextAttackAt + 20`이면 `error{rule_rejected, '<N>초동안 기다리세요.'}`(남은 초 올림, 1초는 `1초만 기다리세요.`)로 거부하고 `id`를 `correlationId`로 반향한다. 라이브 엔트리·방을 해석하지 못하면 `error{internal}`이다. 통과하면 `[session:farewell]`만 돌려주고(핸들러는 상태를 바꾸지 않는다), plugin이 송신 뒤 `resolveDisconnect(binding, 'quit')`로 세션을 종결한다([`session-lifecycle.md`](session-lifecycle.md) §끝 명령 종결).
- `{ type: 'character:save', id?: string }` — 저장(#206, 원본 `저장`). 인자가 없다(`strictObject`). 전투상태 hp·mp를 얹은 라이브 문서(하한 0 클램프)를 register·`markCharacterDirty` 1회로 확정하고 `[character:saved]`로 답한다(동기 `saveNow`는 쓰지 않아 다른 상태와 같은 write-behind 주기로 영속된다). 라이브 엔트리를 해석하지 못하면 `error{internal}`이고 마킹하지 않는다.
- 클라 로컬 거부: `암호`·`목매달기`는 와이어 명령이 없고 송신하지 않는다. 각각 `암호가 변경되지 않았습니다. 암호는 로그인 계정에서 바꾸십시요.`, `삭제되지 않았습니다. 캐릭터 삭제는 캐릭터 선택 화면에서 하십시요.`로 로컬 거부한다([`account-character.md`](account-character.md)).
- `{ type: 'alias:list', purpose: 'show'|'sync', id? }`·`{ type: 'alias:define', name, body, id? }`·`{ type: 'alias:delete', name, id? }` — 줄임말 목록·정의·삭제(#206, v50, `protocol/aliasCommands.ts`). 성공은 표 전체를 싣는 `alias:table` 이벤트 하나이고, 중복·70바이트·50개·삭제 대상 없음은 `error{rule_rejected, 원문}`이다. 입력란의 `줄임말`·`줄`은 `interpretAliasCommand`가 해석하고, 이름이 줄임말인 입력란 줄은 클라이언트가 펼쳐 조각마다 기존 해석으로 보낸다. 판정·치환·실행 간격은 [`command-aliases.md`](command-aliases.md)가 소유한다.
- `{ type: 'progress:cast', spell: string(min 1, max 32), target?: string(min 1, max 32), ordinal?: int(min 1, max 99), instanceId?: string(min 1, max 64), characterId?: string(min 1, max 64), id?: string }` — 공격 주문 시전(#122)과 지원 주문(회복·치유 8종과 축지법·저주해소) 시전(#228, #405). 명령 형태는 같고 서버가 주문 종류로 경로를 가른다. 지원 주문의 `target`은 같은 방 플레이어 이름이다.
  - `spell`은 주문명(완전 일치 또는 유일 접두)이며 해석은 서버가 한다. `targetOrdinalPayloadSchema`를 통째로 spread하지 않고(그 블록의 `target`은 필수라 대상 생략과 충돌한다) 필드 단위로 가져와 형태·상한의 단일 출처를 지키되 `target`만 optional로 둔다.
  - **대상 필드 `target`·`instanceId`·`characterId`는 최대 하나**다(`refine`). `instanceId`는 방 안 몬스터, `characterId`는 방 안 사람을 완전 일치로 지목한다. 셋 다 없으면 대상 생략이고, 의미는 주문별 대상 생략 규칙이다(공격 주문·single은 자기대상 등 — [`magic.md`](magic.md) §플레이어 시전).
  - **`ordinal`은 `target`이 있을 때만 허용한다**(`refine`, 위반은 `ordinal` 경로의 `bad_payload`).
  - 사전 게이트 ①~⑧·대상 거부는 `error{rule_rejected}`이고 `id`를 `correlationId`로 반향한다. 성공 통지(`magic:cast`)는 상태 이벤트라 상관 키를 싣지 않는다. 라이브 상태·방을 해석하지 못하면 `error{internal}`이다.
  - 기준은 [`magic.md`](magic.md) §플레이어 시전이다.

**`events.ts`** — `serverEventSchema = z.discriminatedUnion('type', [...])`의 합집합 등록과 재수출만 둔다. 초기 이벤트의 정의는 영역별로 `systemEvents.ts`(`system:*`·`debug:echo:result`·`error`·`session:*`), `worldEvents.ts`(`world:room`·`world:presence`·은신·투명 해제), `progressEvents.ts`(`progress:*`·`character:stats`), `combatEvents.ts`(`combat:*`), `inventoryEvents.ts`(`item:gotGold`·`item:got`·`inventory:snapshot`·`inventory:added`)에 있다. 같은 접두사라도 나중에 더한 이벤트(`session:farewell`·`combat:pvp*`·`progress:classChange*`·`progress:statUpgraded` 등)는 각자의 파일에 있다. `errorCodeSchema`는 `systemEvents.ts`에 정의하고 `events.ts`가 다시 export한다. `magic:*` 이벤트 스키마(`magic:cast`·`magic:observed`·`magic:received`·`magic:debuffObserved`·`magic:buffReceived`·`magic:buffObserved`와 효과 종류 스키마)는 800줄 한도 때문에 `magicEvents.ts`에 두고 `events.ts`가 합친다. PvP 주문·디버프 이벤트 3종(`magic:pvpReceived`·`magic:pvpObserved`·`magic:debuffReceived`)은 `pvpMagicEvents.ts`에 두고 `events.ts`는 import와 유니온 세 줄만 더한다(`pvpEvents.ts` 선례).

- `{ type: 'system:hello', protocolVersion: int }` — 연결 직후 서버가 자기 버전을 push한다.
- `{ type: 'system:reload', reason: string(min 1) }` — 버전이 맞지 않을 때 재연결과 재동기를 지시한다. `reason`은 사람이 읽는 사유다.
- `{ type: 'debug:echo:result', text: string(min 1), correlationId?: string }` — echo 응답. `correlationId`는 요청 `id`와 짝을 맞추는 상관 키다.
- `{ type: 'error', code: ErrorCode, message: string(min 1), correlationId?: string }` — 오류 통지. `code`는 기계가 읽고 `message`는 사람이 읽는다.
- `{ type: 'session:prompt', promptId: string(min 1), kind: PromptKind, options?: PromptOption[] }` — 세션 prompt 제시(T2). `promptId`로 질문을 식별하고, `kind`로 단계(`selectCharacter`/`createField`)를, `options`로 선택지를 싣는다.
- `{ type: 'session:characterList', characters: CharacterSummary[] }` — 캐릭터 선택 화면에 보낼 와이어 전용 요약 배열(T2).
- `{ type: 'session:entered', characterId: string(min 1) }` — 지목한 캐릭터로 월드에 입장했음을 확정하는 통지(T2).
- `{ type: 'world:room', roomId: int(min 0), exits: string[], name: string, longDesc: string, occupants: {characterId: string(min 1), name: string(min 1)}[], items: {instanceId: string(min 1), name: string}[], creatures: {instanceId: string(min 1), name: string, level: int(min 0)}[], refresh?: true, obscured?: 'dark' | 'blind' }` — 방 상태 스냅샷. 입장이나 이동에 성공하면 본인에게 1회 보낸다. 방의 몬스터가 죽으면(tick 라운드, 플레이어 공격) 그 방의 점유자에게 갱신된 스냅샷을 보낸다(공격 명령에서는 공격자 외 점유자에게, 공격자는 핸들러 반환으로 받는다). 월드 틱(배회 몬스터 등장·wander-out·scavenge)이 방을 바꾸면 그 방 점유자 전원에게 `refresh: true`를 단 스냅샷을 보낸다([`creature-spawn.md`](creature-spawn.md)). `refresh`는 플레이어 조작의 결과가 아닌 같은 방 갱신이라는 표지이며, 다른 경로는 싣지 않는다. `refresh`를 뺀 필드 묶음은 `protocol/roomView.ts`의 공용 `roomViewShape`로, 봐 방 결과(`info:result{action:'look', kind:'room'}.view`)와 같다(v38).
  - `obscured`(v43, #129)는 관찰자가 어둠(`'dark'`)이나 실명(`'blind'`)으로 방을 볼 수 없다는 표지다. **있으면 `name`·`longDesc`는 빈 문자열, `exits`·`occupants`·`items`·`creatures`는 빈 배열이다**(`roomId`만 남는다). 이 불변식은 서버의 가려진 뷰 생성 함수 하나가 보장하고 스키마 refine은 두지 않는다. 클라이언트는 원문 문구(blind면 "당신은 눈이 멀어 아무것도 볼 수 없습니다."와 "너무 어두워서 볼 수가 없습니다." 두 줄, dark면 둘째 줄)만 그린다. 판정은 [`world-view.md`](world-view.md) §광원·실명 게이트를 따른다.
  - `exits`는 출구 **이름** 목록이다(인덱스가 아니며, `world:move.direction`과 같은 어휘). 문 상태(`XLOCKD`/`XCLOSD`)를 노출하지 않도록 `z.array(z.string())`을 유지한다. 잠긴 문은 이동을 시도했을 때 `error{rule_rejected}`로 답한다.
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
- `{ type: 'world:hid', succeeded: boolean }` — 숨어 결과 통지(#247). `world:hide`가 은신 굴림까지 간 경우 **본인에게만** 1회 보낸다(핸들러 반환). `succeeded`는 굴림 성공 여부다.
  - 상태 이벤트라 **`correlationId`를 싣지 않는다**. 대기 중 거부는 이 이벤트가 아니라 `error{rule_rejected}`다. 관찰자 목록 변화는 `world:presence`의 `concealed`·`revealed`가 따로 알린다.
  - 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['world:hid'] = true`, 실패도 해제).
  - 클라는 `당신은 애써 숨어보려고 합니다.`를 항상 그리고, `succeeded`이면 `당신은 성공적으로 숨었습니다.`를 이어 그린다. 전투 탭 대상이 아니라 로그의 `전체` 탭에만 보인다(`combatLogFilter`는 false).
- `{ type: 'world:hideObserved', actor: { characterId: string(min 1), name: string(min 1) }, succeeded: boolean }` — 숨어 관찰자 통지(#247). 같은 방의 **본인을 뺀** 점유자 각자에게 1건씩 보낸다(`item:observed` 선례). 원본은 성공해도 방에 알리므로(as-shipped) `succeeded`와 무관하게 보내고, 이미 숨은 채 다시 시도해도 보낸다 — 숨은 사람의 이름이 그 방에 드러나는 의도적 노출이다. 단 행위자가 투명(PINVIS)이면 PDINVI가 없는 수신자에게는 보내지 않는다(#229).
  - 문장 전용이라 점유자 목록은 건드리지 않는다(목록 델타는 `world:presence`가 단일 출처). 클라는 `X이/가 그림자 사이로 숨었습니다.`(`succeeded`) 또는 `X이/가 애써 숨어보려고 합니다.`를 그린다.
  - **`correlationId`를 싣지 않는다.** 다른 사람이 일으킨 통지이고 **transient 오류를 해제하지 않는다**(`CLEARS_TRANSIENT_ERROR['world:hideObserved'] = false`). 전투 탭 대상이 아니다.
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
- `{ type: 'shop:list', items: { name: string(min 1), price: int(min 0) }[] }` — 품목 결과(#203). **행위자 본인에게만** 1건. 창고 바닥 물건을 방 순서대로, `price`는 `buyPrice(value)`다.
- `{ type: 'shop:result', action: 'buy'|'sell'|'value'|'repair', item: string(min 1), amount: int(min 0), lucky?, broken?, downgraded?, valueKind?: 'pawn'|'repair' }` — 상점 명령 본인 결과(#203). **행위자 본인에게만** 핸들러 반환으로 1건. `amount`는 buy=가격, sell=받은 금액(lucky면 두 배), value=판매가 또는 수리비, repair=건넨 수리비다.
  - 선택 플래그는 일어났을 때만 `true`로 싣는다. `refine`이 `lucky`는 sell에서만, `broken`·`downgraded`는 repair에서만, `valueKind`는 value에서 필수(다른 action은 불허), `broken`과 `downgraded`의 동시 `true` 불허를 강제한다. `downgraded`는 수리 인챈트 하향 때의 주인 대사(c8:278)를 그리기 위한 필드다.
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
    - room: `{ action: 'look', kind: 'room', view: RoomView }` — `RoomView`는 `protocol/roomView.ts`의 `roomViewShape`(`roomId`·`name`·`longDesc`·`exits`·`occupants`·`items`·`creatures`, 선택 `obscured`)로, `world:room`도 같은 shape를 펼쳐 쓴다(와이어 불변). 인자 없는 봐와 출구 엿보기가 싣는다.
    - item: `{ action: 'look', kind: 'item', name: string(min 1), description: string, goodGlow: bool, evilGlow: bool, contents: string[] | null, weaponClass: 'sharp'|'thrust'|'blunt'|'pole'|'missile'|null, condition: 'broken'|'worn'|null }`
    - creature: `{ action: 'look', kind: 'creature', subject: 'monster'|'self'|'player', name: string(min 1), mirror: bool, male: bool, description: string, glow: 'red'|'blue'|null, wound: 'light'|'several'|'many'|'serious'|'dying'|null, angry: bool, fighting: { you: true } | { name: string(min 1) } | null, consider: int(−4..4) | null, equipment: { slot: int(0..19), name: string }[], spouse?: string(1..40, 이름 금지 문자 거부) }` — `refine` 하나: `consider === null` ⇔ `subject === 'player'`. `spouse`는 기혼인 자신·사람에게만 싣는다([`marriage.md`](marriage.md)). subject별 나머지 조합(self의 `angry=false` 등)은 서버가 보장한다.
    - 판정 순서와 문구는 [`info-commands.md`](info-commands.md) §봐가 기준이다.
- `{ type: 'info:observed', actor: string(min 1), mirror: bool, target: string(min 1) | null }` — 봐 관찰 통지(#202 둘째 하위 토픽, v38, `infoEvents.ts`). 생물(몬스터·자신·사람) 결과 뒤 같은 방의 **본인을 뺀** 점유자에게 `sendToRoom`으로 보낸다. `mirror`가 참이면 거울(자신이나 제 이름으로 시작하는 몬스터를 봄)이고 `target`은 `null`이다(`refine`: `mirror` ⇒ `target === null`). 방·아이템 결과와 거부에는 보내지 않는다.
  - **대상 이름 가림**: 대상이 사람이고 그 수신자에게 투명(PINVIS이고 수신자에게 PDINVI가 없음, `isInvisibleTo`)하면 그 수신자 몫은 `mirror: false`·`target: null`이다. 원본 `broadcast_rom`의 `%M`이 수신자마다 `crt_str`(misc.c:138-140)로 투명 플레이어를 "누군가"로 찍는 동작이고, 클라이언트도 "누군가"로 그린다(`chat:said` 화자 null 관례). 대상 본인은 자기 이름을 받는다. 몬스터 대상은 가리지 않는다. DM 투명(PDMINV)은 `isInvisibleTo`와 같이 다루지 않는다(#206).
  - 행위자가 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 점유자에게 보내지 않는다(`actorObservedFor`, #259). 행위자 이름이 해석되지 않으면 보내지 않는다. 전송 실패는 격리되어 본인 결과를 막지 않는다.
  - transient 오류를 해제하지 않고(`false`, `item:observed` 선례) `correlationId`를 싣지 않으며 전투 탭 대상이 아니다.
- `{ type: 'chat:said', channel: 'say'|'yell'|'pose'|'broadcast'|'cheer', speakerCharacterId: string(min 1) | null, speakerName: string(min 1, max 40, 이름 금지 문자 없음) | null, text: string(min 1, max 512, 금지 문자 없음), target?: string(min 1, max 64, 금지 문자 없음) }` — 채널 fan-out을 받는 쪽에 보내는 통지. `ChannelDeliveryContext`와 1:1로 매핑되며, 발화자는 `speakerCharacterId`로 평탄화하고 `speakerName`은 그대로 옮긴다. `speakerName`은 서버가 전달 전에 해석한 발화 시점의 표시 이름이고, 이름을 해석하지 못한 화자의 발화는 서버가 전달하지 않는다. 인바운드 `chat:message`와 이름을 다르게 해(said vs message) 방향을 구분한다. 길이 상한은 인바운드 chat 명령과 같은 값을 아웃바운드에도 적용한다.
  - **화자 null 쌍(#259, v25)**: 화자가 수신자에게 투명(PINVIS이고 수신자에게 PDINVI가 없음)이면 `speakerCharacterId`와 `speakerName`이 둘 다 `null`이다. 한쪽만 `null`인 페이로드는 스키마가 거부한다. 송신은 막지 않고 신원만 비우며 `text`·`channel`·`target`은 그대로다. 오라클이 투명한 화자를 "누군가"로 전하는 동작이다(command2.c:679 say, command6.c:53 yell, action.c:24·27 소셜).
  - 가림은 방 채널(`say`·`yell`·`pose`)에만 적용하고 전역 채널(`broadcast` 잡담·`cheer` 환호)은 가리지 않는다. 원본 `broadsend`·`broadsend2`가 이름을 `%s`로 찍기 때문이다(command4.c:550·613). `pose`·`cheer`는 v47에서 더했다(#37). 화자 본인과 PDINVI 수신자에게는 이름을 그대로 보낸다. 수신자별 투명 판정이 실패하면 가림 쪽으로 처리한다(fail-closed). 클라이언트는 `null` 화자를 `[채널] 누군가: 본문` 한 줄로 그린다.
  - **본문 정규화·금지 문자(#237 v36, #296 v37, #304 v68·v82, #392 v81)**: 신뢰 경계는 서버 채팅 핸들러다. `handlers/chat.ts`가 전달 전에 본문(`chat:message.text`)을 `normalizeChatText`(`shared` `protocol/chatText.ts`)로 한 줄로 만든다. 순서는 고정이다. ① 제거 대상 문자를 지운다 → ② `\p{Cc}`(C0·`U+007F`·C1) 연속 구간을 공백 하나로 바꾼다(`\r\n`도 공백 1개) → ③ 앞뒤 공백을 지운다 → ④ 공백과 보이지 않는 문자(ZWNJ `U+200C`·ZWJ `U+200D`를 포함한 `Default_Ignorable_Code_Point` 전체, 점자 빈칸 `U+2800`, 아래 이름 규칙의 거의 보이지 않는 문자)만 남았으면 빈 본문으로 본다 → 결과가 비면 전달하지 않는다(화자 이름 미해석과 같은 규칙, 은신 해제는 그 앞이라 그대로 일어난다). ①이 먼저라 `\n\u200E\n` 같은 입력도 공백 하나로 접힌다. 제거 대상(#296)은 `\p{Bidi_Control}`(LRM·RLM·ALM `U+061C`, `U+202A–U+202E`, `U+2066–U+2069`), 줄·문단 구분자(`U+2028`·`U+2029`), 보이지 않는 문자 중 일부(폭 0 서식 문자 `U+00AD`·`U+180E`·`U+200B`·`U+2060–U+2064`·`U+FEFF`, 한글 채움 문자 `U+115F`·`U+1160`·`U+3164`·`U+FFA0`)다. `\p{Cf}` 전체를 막지는 않는다. ZWNJ·ZWJ와 변이 선택자·태그 문자는 결합 이모지·문자 결합에 쓰인다. 그래서 제거 대상이 아닌 Default_Ignorable 문자는 본문에 남기고, 점자 빈칸과 거의 보이지 않는 문자도 지우지 않는다. 셋 다 빈 판정에서만 보이지 않는 문자로 센다. 아웃바운드 `text`는 본문 금지 집합(`\p{Cc}` + 제거 대상, `containsForbiddenChatChars`, 같은 파일)으로 refine해 금지 문자를 담은 프레임을 거부한다. 본문 안의 `[말] 나래:` 같은 머리말 흉내 자체는 계약 위반이 아니다 — 표시 분리가 막는다.
  - **채팅 대상 정규화(#296, v37)**: `chat:emote`는 v49에서 삭제했고(`chat:action`의 `target`은 질의라 표시하지 않는다) 방 채널 핸들러가 정규화한 `target`을 옮기는 규칙은 그대로다. 아웃바운드 `chat:said.target`은 `containsForbiddenChatChars`로 refine한다. 방 채널 포트 조립(`roomChannelPortAssembly.ts`)은 정규화된 값을 그대로 옮긴다.
  - **화자 이름 상한(#237, v36)**: `speakerName`은 `CHARACTER_NAME_MAX`(40)를 상한으로 한다. 정의는 `protocol/payloads.ts` 하나이고 protocol 배럴이 내보낸다. `schema/character.ts`는 그것을 같은 이름으로 다시 내보내 캐릭터 영속 `name`의 `max`에 쓴다. 두 배럴이 같은 정의를 가리키므로 `shared/src/index.ts`의 `export *`에서 충돌하지 않는다. 서버 생성 이름 검증 `createNameSchema`와 클라이언트 입력란 해석도 이 값을 쓴다. 같은 정의인지와 1·40·41자 accept/reject 일치는 `chatEvents.test.ts`가 강제한다.
  - **이름 금지 문자 규칙(#296 v37, #304 v68·v82, #392 v81)**: `containsForbiddenNameChars`(`protocol/chatText.ts`, protocol 배럴로 노출)는 본문 금지 집합에 ZWNJ·ZWJ, `Default_Ignorable_Code_Point` 전체(변이 선택자·태그 문자 등), 점자 빈칸(`U+2800`), 거의 보이지 않는 문자(`U+FFF9–U+FFFC`·`U+110BD`·`U+110CD`·`U+13430–U+13440`·`U+16FE4`·`U+1D159`), 짝 없는 서로게이트(`\p{Cs}`)를 더한 집합으로 이름을 판정한다. Default_Ignorable은 브라우저와 Node의 유니코드 버전이 달라도 판정이 같도록 속성 대신 17개 범위로 열거하고, Node의 속성과 어긋나면 `chatText.invisible.test.ts` 드리프트 테스트가 실패한다. 짝 없는 서로게이트는 두 반쪽 사이의 금지 문자를 지울 때 붙어서 새 금지 문자(`U+E0041` 등)가 되므로 막는다. `U+3000` 같은 비 ASCII 공백과 화면에 보이는 서식 문자(아랍 숫자 기호 `U+0600` 등)는 금지하지 않는다. 명명·칭호·묘사 입력란(`stripForbiddenNameChars`)과 우편·메모의 받는 사람은 같은 집합의 문자를 지워 보내고, 줄임말은 정의할 이름만 로컬 거부한다(삭제할 이름은 그대로 보낸다). 서버 생성 이름 검증(`sessionFsm` `createNameSchema`)과 `chat:said.speakerName` refine이 `containsForbiddenNameChars`를 함께 쓴다. 생성 이름은 정규화하지 않고 거부하며(`session_state`, 현재 단계 유지), 검사는 앞뒤 공백 trim **전에** 한다 — `String.prototype.trim()`이 `U+FEFF`·`U+2028`·`\n` 같은 앞뒤 금지 문자를 지워 조용히 통과시키지 않게 하기 위해서다. 두 경로가 같은 이름에 같은 판정을 내는지는 서버 `createNameRule.cross.test.ts` 교차 테스트가 강제하고, 개발·테스트 시드 이름의 통과는 `devSeedSessionAuth.test.ts`가 고정한다. 영속 `name` 스키마에는 refine을 걸지 않는다([`persistence.md`](persistence.md)). 저장된 패거리 이름도 읽을 때는 이 집합으로 검사하지 않는다. 패거리 이름을 싣는 이벤트(`family:composing`·`family:result`·`family:listing`, `chat:notice`의 `familyJoined`·`familyLeft`, `info:result` 누구의 `familyName`)는 서버가 금지 문자를 지운 이름(쓸 수 없는 이름이 되면 `이름없음`)을 싣고, 목록의 두목 이름도 정리한다([`family-guild.md`](family-guild.md) 「보내는 이름」).
  - **웹 로그 표시 분리(#237)**: 웹 클라이언트의 로그(`GameLog`)는 `chat:said` 줄의 문장을 `ChatSaidLine`으로 그린다. 채널은 줄의 분류 이름이 전하고, 문장은 화자 이름 `<strong data-testid="chat-speaker">`(방향 격리 `<bdi>`로 감싸 이름 속 양방향 문자가 뒤 본문 표시를 뒤집지 못한다), `: 본문` 텍스트 노드로 나눠, 본문 속 머리말 흉내가 화자 요소로 보이지 않는다. 조각 규칙은 `chatSaidParts`(`null` 화자 → `누군가`) 하나이고, `describeChatSaid` 문자열 출력(`<speaker>: <text>`)도 같은 조각을 쓴다. 채널의 이름(v47, #37)은 `say` → `말`, `yell` → `외침`, `pose` → `표현`, `broadcast` → `잡담`, `cheer` → `환호`이고 `streamChannel.ts`의 `CHAT_STREAM_CHANNELS`에 있다. `chat:said`의 채널을 여기에 잇는 `SAID_CHANNEL`이 채널 열거 전체를 키로 요구하는 `Record`라 채널이 늘면 누락이 컴파일 오류가 된다.
  - **전역 채널 전파(#37)**: `broadcast`·`cheer`는 `ChannelPort`를 거치지 않고 `chat:global` 핸들러가 `broadcastGlobalChat`(`ws/globalChatBroadcast.ts`)으로 `liveRegistry.list()`의 라이브 접속자에게 `sendToCharacter`로 보낸다. 수신자 하나의 송신 예외는 로그 1건으로 격리하고 다음 수신자로 잇는다.
  - 상태 통지라 `chat:said`는 `correlationId`를 싣지 않고 transient 오류를 해제하지 않으며(`CLEARS_TRANSIENT_ERROR['chat:said'] = false`) 전투 탭 대상이 아니다(`combatLogFilter` false).
- 채팅 결과 이벤트 다섯 종(#37, v47, `protocol/chatEvents.ts`) — 모두 상태 통지라 `correlationId`를 싣지 않고(거부만 `error`가 상관 키를 반향한다) 전투 탭 대상이 아니다(`combatLogFilter` false). 본문은 `chat:said.text`와 같은 금지 문자 refine을 걸고, 이름은 `chat:said.speakerName`과 같은 이름 금지 문자 refine과 상한 40을 건다.
  - `{ type: 'chat:yellEchoed', text: string(min 1, max 512) }` — 외침의 인접 방 1홉 익명 전파. 발화자 방의 출구가 가리키는 인접 방(현재 방 제외·중복 제거)의 점유자(발화자 제외)에게 화자 필드 없이 1회씩 보낸다. 문 상태는 보지 않고 못 찾은 방은 건너뛴다(`roomChannelPortAssembly.ts`). 클라는 `누군가가 "<text>!"라고 외쳤습니다.`를 그린다. transient 오류를 해제하지 않는다(`false`).
  - `{ type: 'chat:tellSent', targetName: string(min 1, max 40), text }` — 이야기·대답의 발신 확인. 발신자에게만 보낸다. `targetName`은 대상의 실명이다. 클라는 `당신은 <targetName>에게 "<text>"라고 이야기합니다.`를 그린다. 본인 조작 결과라 transient 오류를 해제한다(`true`).
  - `{ type: 'chat:told', speakerName: string(min 1, max 40) | null, text }` — 이야기 수신. 대상에게만 보낸다. 발신자가 대상에게 투명(`isInvisibleTo`)이면 `speakerName`이 `null`이고 클라가 `누군가`로 그린다(`<이름>이/가 당신에게 "<text>"라고 이야기합니다.`). transient 오류를 해제하지 않는다(`false`).
  - `{ type: 'chat:ignoreList', names: string(min 1, max 40)[] }` — 듣기거부 목록(최근 추가가 앞, 빈 배열 유효). 클라는 `듣기 거부된 사용자: <이름들>.`(없으면 `없음`)을 그린다. transient 오류를 해제한다(`true`).
  - `{ type: 'chat:ignoreChanged', name: string(min 1, max 40), change: 'added'|'removed' }` — 듣기거부 토글 결과. 클라는 `<name>님을 이야기 듣기 거부 대상에 추가합니다.`·`…에서 삭제합니다.`를 그린다. transient 오류를 해제한다(`true`).
  - **알려진 원본 차이(#206 DM 투명에서 다룬다)**: `chat:told`의 가림은 `isInvisibleTo` 기준이라 원본 `crt_str`보다 좁다(발신자의 DM 투명 PDMINV와 본인 가림은 반영하지 않는다). `chat:tellSent.targetName`은 항상 실명이다. 둘 다 DM 전용 경우다.
  - 입력란(`commandLine/interpretChatCommand.ts`)은 자유 텍스트 채팅 동사(잡담·잡·환호·외쳐·표현·얘기·이야기·대답·`/`)의 마지막 단어를 기존 동사 해석기로 풀어 원문(동사 앞 head)을 그대로 보낸다. 듣기거부는 토크나이저 경로라 첫 인자만 대상으로 보내고, 인자가 없으면 목록을 요청한다. 빈 본문·대상 없음(`무슨 말을 하시려구요?`·`무슨말을 외치려구요?`·`무슨말을 표현하시려구요?`·`무슨 말을 전하시려구요?`·`누구에게 말을 전하시려구요?`)과 상한 초과(`너무 깁니다.`)는 송신 없이 **클라이언트에서 로컬 거부**한다. 상한은 shared 와이어 스키마(zod `max` — UTF-16 길이가 넘으면 코드 포인트로 다시 센다)로 판정한다. 말하기 줄(끝 글자 공백·`.`·`!`·`?`)과 `말`·`"`·`'` 동사 줄은 `chat:message{channel:'say'}`로 보내고, 빈 본문은 `뭘 말하고 싶으세요?`로 로컬 거부한다([command-line-verbs.md](command-line-verbs.md) §말하기).
- `{ type: 'progress:trained', level: int(min 1), levelsGained: int(min 0), experience: int(min 0), gold: int(min 0), hpCurrent: int(min 0), mpCurrent: int(min 0), stats: [int×5], prestige: 'invincible'|'caretaker'|'none' }` — 수련 성공 통지. `train()`이 확정한 성장 결과 스냅샷을 본인에게 1회 보낸다.
  - `world:room` 선례를 따라 **`correlationId`를 싣지 않는다**. 상태 이벤트이기 때문이다. 거부할 때만 `error`로 상관 키를 돌려준다.
  - train이 실제로 바꾸는 필드만 싣는다. 전체 캐릭터 상태 직렬화는 후속 토픽이 맡는다.
  - `levelsGained`가 0이어도 유효하다. 승급(무적·초인) 경로는 레벨을 올리지 않고 전이만 하기 때문이다.
  - `stats`는 `characterSchema.stats`와 같은 5-튜플이며, numeric 하한도 `characterSchema`를 그대로 따른다. 클라 `wsClient`가 인바운드 프레임을 이 스키마로 `safeParse`하므로, 형식상의 일치가 아니라 실제 입력 검증 지점이다.
  - 기준은 [`progression.md`](progression.md)다.
- `{ type: 'progress:classChangeComposing' }` · `{ type: 'progress:classChanged' }` — 직업전환(#346) 본인 상태 이벤트. 필드가 없고 `correlationId`를 싣지 않으며, 결과 수치는 뒤이은 `character:stats`가 싣는다. 기준은 [`growth-personal-commands.md`](growth-personal-commands.md)다.
- `{ type: 'character:title', change: 'current'|'set'|'cleared', name: string(min 1), class: int, level: int(min 1), title: string | null }` · `{ type: 'character:described', description: string }` — 칭호·묘사(#346) 본인 상태 이벤트. 본인에게만 1건 가고 `correlationId`를 싣지 않는다. `title`이 `null`이면 클라이언트가 직업·레벨 칭호를 그린다. 기준은 [`growth-personal-commands.md`](growth-personal-commands.md)다.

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
  - 클라는 `당신의 기가 빠져나갑니다.`를 그린다. 시스템 통지라 **transient 오류를 해제하지 않고**(`CLEARS_TRANSIENT_ERROR['combat:upDmgExpired'] = false`) `correlationId`도 싣지 않는다. 전송은 보장하지 않는다(소켓 부재·재시작 경계에서 누락·재통지 가능).
- 직업 대기 공유 기술 이벤트 두 종(v53) — `skill:turnCooldownResult`(본인)·`skill:turnCooldownObserved`(같은 방 관찰자)와 `world:unveiled.cause`의 `'turnCooldown'`. 수신자별 순서·문구는 [`class-skills.md`](class-skills.md)가 소유한다.
- 직업 전투 기술 이벤트 세 종(v51, `protocol/skillEvents.ts`) — `skill:meleeResult`(본인)·`skill:meleeReceived`(사람 피해자)·`skill:meleeObserved`(같은 방 관찰자)와 `world:unveiled.cause`의 `'skill'`. 상태 이벤트라 `correlationId`가 없고 수신자별 순서·문구는 [`class-skills.md`](class-skills.md)가 소유한다.
- 직업 자기 강화 기술 이벤트 세 종(v48, `protocol/skillEvents.ts`) — `{ type: 'skill:selfBuffResult', skill, succeeded }`(본인), `{ type: 'skill:selfBuffObserved', skill, actor: { characterId, name }, succeeded }`(같은 방 다른 플레이어), `{ type: 'skill:selfBuffExpired', skill }`(본인, 만료 1건마다). 모두 상태 이벤트라 `correlationId`를 싣지 않는다. 응답 순서·문구·투명 필터 등 상세는 [`class-skills.md`](class-skills.md)가 소유한다.
- `{ type: 'character:options', wimpy: int(min 2) | null, familyRecall: boolean, tells: boolean, broadcast: boolean, cheer: boolean }` — 설정 목록(#198, v46에서 `familyRecall` 필수, v47에서 `tells`·`broadcast`·`cheer` 필수). `character:setOption` 결과로 **본인에게만** 1회 보낸다(핸들러 반환). 원본 `flag_list()`의 변환이고 수신 거부 세 줄·도망수치·패거리귀환 줄만 싣는다. `wimpy`는 해석된 임계값, 꺼짐은 `null`이다. `familyRecall`은 키 부재를 `false`로 싣는다(패거리 해체 뒤 남은 `true`는 그대로 싣는다). `tells`·`broadcast`·`cheer`는 듣는 중(거부 필드 꺼짐·부재)이면 `true`다.
  - 클라는 여섯 줄 `현재 설정 상태:` / `  이야기듣기: <설정 여부>` / `  잡담듣기  : <설정 여부>` / `  환호듣기  : <설정 여부>` / `  도망수치  : <값>` / `  패거리귀환: <설정 여부>`를 그린다(수신 거부 줄은 듣는 중이면 `" 설정 "`, 거부 중이면 `미설정`). 도망수치 값은 원문 `%-6d`대로 6칸 왼쪽 정렬(`padEnd(6)`), `null`은 `미설정`이다. 패거리귀환은 원문대로 `" 설정 "`(앞뒤 공백 포함) 또는 `미설정`이다. 미이식 키 줄과 꼬리 `[설정 도움말]…` 줄은 내지 않는다. 로그는 이 행의 `<code>`에만 `white-space: pre-wrap`을 걸어 개행과 정렬 공백을 보존한다.
  - 상태 이벤트라 **`correlationId`를 싣지 않는다**. 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['character:options'] = true`). 비전투 결과라 전투 탭 대상이 아니다(`combatLogFilter` false).
- `{ type: 'character:optionCleared', option: 'wimpy'|'familyRecall'|'manualAttack'|'tells'|'broadcast' }` — 해제 결과(#198, v47에서 `tells`·`broadcast` 추가, `cheer` 없음). `character:clearOption`이 **본인에게만** 1회 보낸다. 클라는 원본 문구를 그린다 — `도망수치 설정이 해제되었습니다.`·`광장으로 귀환합니다.`·`이제부터 자동으로 공격합니다.`·`이제부터 개인적인 이야기를 듣습니다.`·`이제부터 잡담을 듣습니다.`.
  - **`correlationId`를 싣지 않는다.** transient 오류를 해제하고(`CLEARS_TRANSIENT_ERROR['character:optionCleared'] = true`) 전투 탭 대상이 아니다(`combatLogFilter` false).
- `{ type: 'character:optionSet', option: 'familyRecall'|'manualAttack', outcome: 'set'|'notInFamily' }` — 설정 결과 원문 줄(#206). 패거리귀환·수동공격 설정이 `character:options`보다 **먼저** 보낸다. `option`은 `z.enum(['familyRecall', 'manualAttack'])`로 고정한다(`optionKeySchema` 파생이면 수신 거부 키까지 와이어가 조용히 넓어진다, #37). `notInFamily`는 패거리원이 아닐 때의 패거리귀환 거부뿐이다(`manualAttack`+`notInFamily`는 `refine`이 거부). 클라 문구는 `패거리 존으로 귀환을 합니다.`(familyRecall/set), `당신은 패거리에 가입되어 있지 않습니다.`(familyRecall/notInFamily), `수동으로 공격합니다.`(manualAttack/set)다. `correlationId`를 싣지 않고, transient 오류를 해제하며(`CLEARS_TRANSIENT_ERROR['character:optionSet'] = true`) 전투 탭 대상이 아니다(`combatLogFilter` false).
- `{ type: 'alias:table', reason: 'sync'|'list'|'set'|'deleted', entries: {name, body}[] (≤50) }` — 줄임말 표 전체(#206, v50, `protocol/aliasEvents.ts`). `alias:*` 명령 결과로 **본인에게만** 보낸다. `correlationId`를 싣지 않고, transient 오류를 해제하며(`CLEARS_TRANSIENT_ERROR['alias:table'] = true`) 전투 탭 대상이 아니다. 클라는 받을 때마다 스냅샷 `aliases`를 통째로 바꾸고 `sync`는 로그 줄을 그리지 않는다([`command-aliases.md`](command-aliases.md)).
- `{ type: 'session:farewell' }` — 끝 통과 작별(#206). 필드가 없고 종결 직전 마지막 프레임이다. 클라는 `안녕히 가십시요!`를 그린다. `correlationId`를 싣지 않고 transient 오류를 해제하며(`CLEARS_TRANSIENT_ERROR['session:farewell'] = true`) 전투 탭 대상이 아니다(`combatLogFilter` false).
- `{ type: 'character:saved' }` — 저장 완료(#206). 필드가 없다. 클라는 `저장하였습니다.`를 그린다. `correlationId`를 싣지 않고 transient 오류를 해제하며(`CLEARS_TRANSIENT_ERROR['character:saved'] = true`) 전투 탭 대상이 아니다(`combatLogFilter` false).
- `{ type: 'combat:attacked', targetName: string(min 1), targetInstanceId: string(min 1), hit: boolean, damage: int, critical: boolean, fumble: boolean, died: boolean, attacks: {hit, damage, critical, fumble, durabilityHit, weaponDropped}[] }` — 공격 결과 통지(#121). 공격한 본인에게 1회 보낸다.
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
  - `{ type: 'combat:pvpAttacked', target: occupantRef, …판정, fumble: boolean }` — 공격자 본인에게 1건(핸들러 반환, 사망 갈래는 push). `fumble`은 본인 정보라 이 이벤트에만 있다. 본인 조작 결과라 transient 오류를 해제한다(`CLEARS_TRANSIENT_ERROR['combat:pvpAttacked'] = true`).
  - `{ type: 'combat:pvpReceived', attacker: occupantRef | null, …판정 }` — 피해자에게 1건. 공격자가 피해자에게 투명(PINVIS이고 피해자에게 PDINVI 없음)이면 `attacker`는 `null`이다. null을 허용하는 것은 이 이벤트뿐이다. transient 오류를 해제하지 않는다(`false`).
  - `{ type: 'combat:pvpObserved', attacker: occupantRef, target: occupantRef, …판정 }` — 공격자·피해자를 **뺀** 같은 방 점유자 각자에게 1건씩. 공격자나 피해자 중 한쪽이라도 그 관찰자에게 투명이면(PDINVI 없음) 보내지 않는다(null로 가리지 않고 송신을 생략한다). transient 오류를 해제하지 않는다(`false`).
  - 세 이벤트 모두 전투 탭 대상이다(`combatLogFilter` true). 방 상태를 고치지 않는다 — 피해자 퇴장은 뒤이은 presence·`world:room`이 반영한다.
  - 사망 갈래의 소켓별 순서는 공격자 `pvpAttacked{died}` → `character:stats` → 피해자 퇴장 presence → `world:room`, 피해자 `pvpReceived{died}` → 부활 알림 → `inventory:snapshot{death}` → `character:stats`, 관찰자 `pvpObserved{died}` → 피해자 퇴장 presence → `world:room`이다.
  - 기준은 [`combat.md`](combat.md) §근접 공격의 사람 대상이다.
- `{ type: 'magic:cast', outcome, spellName: string(min 1), ... }` — 주문 시전 본인 결과(#122). `progress:cast`가 시전 판정까지 간 경우 **본인에게만** 1회 보낸다(핸들러 반환). `outcome`으로 판별하는 유니온이며 각 variant는 strict라 해당하지 않는 필드를 거부한다.
  - `hit`(몬스터 대상): `targetName: string(min 1)`, `damage: int`, `killed: boolean`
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
  - `InventoryItemView = { id: string(min 1), name: string, equipped: boolean, slot: int | null, useVerb?: 'drink' | 'read' | 'zap' }`. `useVerb`(v29, #205)는 물약·두루마리·막대만 싣고 그 밖의 종류는 생략한다(소지품 패널이 종류별 사용 버튼을 고르는 키). `id`는 아이템 인스턴스 id(`_id`)로, `progress:studied.consumedObjectId`·`inventory:removed.ids`가 같은 id로 짝짓는다. 착용하지 않으면 `slot`은 누락이 아니라 `null`이다. **OINVIS를 거르지 않고**(#222 D14), adjustment는 싣지 않는다(PDMAGI 관찰자 전용 정보, #222 D8). 스냅샷과 `inventory:added`·`inventory:updated`(#201)가 같은 `inventoryItemViewSchema` 상수를 직접 참조해 어긋나지 않는다.
  - **`correlationId`를 싣지 않는다**(상태 이벤트). 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR['inventory:snapshot'] = true`).
- `{ type: 'inventory:added', item: InventoryItemView, index: int(min 0) }` — 소지품 추가 델타(#222). `index`는 삽입한 뒤 라이브 인벤 배열에서 그 아이템의 위치로, `inventory:snapshot.items[]`와 같은 좌표계(착용품 포함)다. 서버 위치 판정의 단일 출처인 `insertByInventoryOrder`의 결과를 그대로 싣고, 클라는 같은 위치에 끼워 서버 배열과 같은 순서를 유지한다(길이보다 크면 끝에 붙인다). 본인 인벤에 아이템 하나가 들어왔을 때 보낸다(줍기·꺼내기, #224). `모두` 줍기·`모두` 꺼내기는 항목마다 하나씩 삽입 순서대로 보내며 `index`는 그 항목을 넣은 **그 시점** 위치다. 제거 델타는 `inventory:removed`다(#224). **`correlationId`를 싣지 않고** transient 오류를 해제한다(`CLEARS_TRANSIENT_ERROR['inventory:added'] = true`).
- `{ type: 'inventory:updated', items: InventoryItemView[](min 1) }` — 소지품 갱신 델타(#201). **본인에게만** 보낸다. 착용 상태(`equipped`·`slot`)가 바뀐 항목을 싣고, 클라이언트는 같은 `id` 항목을 같은 위치에서 제자리 교체하며 모르는 id는 무시한다(`inventory:added`·`inventory:removed`의 짝). 포트 착용품은 소지품 배열 안에 남아 있어 제거·추가 쌍이나 스냅샷 재전송 대신 이 델타를 쓴다. 로그 줄을 쓰지 않는다.
- `{ type: 'item:equipped', action: 'wear' | 'wield' | 'hold', items: string[](min 1), wearflag: int(1~20) | null }` — 착용·무장·쥐기 결과(#201). **본인에게만** 보낸다. `items`는 입은·무장한·쥔 이름이고(`모두` 착용이면 소지품 순서), `wearflag`는 단일 착용일 때만 그 아이템의 `wearflag`다(`모두` 착용·무장·쥐기는 `null`, `refine`: action이 `wear`가 아니거나 `items`가 둘 이상이면 `null`). 클라이언트가 `wearflag`로 문구를 고른다.
- `{ type: 'item:unequipped', items: string[](min 1) }` — 벗기 결과(#201). **본인에게만** 보낸다. `items`는 벗은 이름이다(슬롯 순서).
- `{ type: 'item:burned', action: 'wear' | 'wield', itemName: string }` — 착용·무장 게이트가 아이템을 소각한 결과(#201). **본인에게만** 보낸다. 소지품에서 빠진 것은 앞선 `inventory:removed`가 알린다. 관찰자 통지는 없다(오라클 방 문구 없음).
- `{ type: 'item:bounced', action: 'wear' | 'wield' | 'hold' | 'drink' | 'read' | 'zap', itemName: string }` — 성향 튕김 결과(#201, 사용 계열 #205). **본인에게만** 보낸다. 착용 튕김은 상태가 바뀌지 않고, 무장·쥐기·사용(`drink`·`read`·`zap`) 튕김은 아이템이 방 바닥으로 간다(앞선 `inventory:removed`·뒤이은 `world:room`이 알린다). 사용 튕김은 관찰자 통지가 없다.
- `{ type: 'item:consumed', action: 'drink' | 'read', itemName: string }` — 아이템 사용 소비 결과(#205). **본인에게만** 보낸다. `drink`는 물약을 먹음, `read`는 두루마리가 사라짐(명령 단계 `spell_fail` 실패도 같다)이다. zap은 소비 문구가 없어 이 이벤트를 쓰지 않는다. 충전 수·파괴는 `inventory:updated`·`inventory:removed`가 알린다. **`correlationId`를 싣지 않는다**(상태 이벤트). 관찰자는 `item:observed{drink}`를 받는다(물약만, 이름 하나·`containerName`·`amount`·`wearflag` `null`).
  - 위 다섯 이벤트(`inventory:updated`·`item:equipped`·`item:unequipped`·`item:burned`·`item:bounced`)는 상태 이벤트라 **`correlationId`를 싣지 않고** 본인 조작 결과라 **transient 오류를 해제한다**(`CLEARS_TRANSIENT_ERROR`의 각 항목 `= true`). `combatLogFilter`는 모두 false다. 거부만 `error{rule_rejected}`가 상관 키를 반향한다. `character:stats`는 보내지 않는다(AC·THAC0은 그 이벤트에 실리지 않는다).
- **진입 이벤트 순서**(소켓별 순서 계약, #222) — 신규 진입(`session:entered`)과 link-dead 재연결(`session:resumed`) 모두 `enterCommand`가 `session:entered|resumed` → `world:room` → `inventory:snapshot{reason:'entry'}` → `character:stats` 순서로 보낸다(v17에서 `character:stats` 추가 — 클라가 첫 전투 전에도 스탯을 안다). 재연결은 레지스트리 등록을 건너뛰지만 스냅샷은 `place`가 돌려준 레지스트리 기준 엔트리에서 투영하므로(겹친 hydrate가 버려지는 사본을 돌려줘도) 두 경로 모두 현재 인벤이 실린다. 미해석 방이면 `world:room`만 생략하고 `inventory:snapshot{reason:'entry'}` → `character:stats`는 보낸다. 라이브 월드 의존이 미주입이면 `world:room`과 두 스냅샷 모두 생략한다. 재접속 때 저장 대기 중이던 줍기·삭제도 반영된 인벤이 실린다([`save-policy.md`](save-policy.md) §재적재 시 미영속 objects 반영).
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
- `{ type: 'combat:round', creatureInstanceId: string(min 1), creatureName: string(min 1), received: null | { kind: 'melee', hit: boolean, damage: int, critical: boolean, fumble: boolean, expDrained: int(min 0) | null } | { kind: 'cast', damage: int }, counter: { hit: boolean, damage: int, critical: boolean, fumble: boolean } | null, monsterDied: boolean, youDied: boolean }` — 몬스터 tick 라운드 결과 통지. 몬스터가 행동한 라운드마다 라운드 수신자(표적·반격자) 각자에게 1건씩 보낸다.
  - 와이어 계약은 **수신자별 투영**이다. 같은 라운드라도 수신자마다 `received`·`counter`·`youDied`가 다르다.
  - `creatureInstanceId`·`creatureName`은 `combat:attacked`의 `targetInstanceId`·`targetName`과 같은 관용구(인스턴스 id와 표시 이름)로 몬스터를 식별한다.
  - `received`는 수신자가 이번 라운드의 표적이 아니면(반격만 한 플레이어) `null`이다. 표적이면 몬스터의 행동을 싣는다. `kind: 'melee'`는 근접 타격 결과이며 빗맞음은 `hit: false`·`damage: 0`이다. 사망 취소 상태 표적이 받는 근접도 `damage: 0`이다. `kind: 'cast'`는 시전이며 표적이 실제로 잃은 HP만 `damage`로 싣는다(피해 없는 시전은 0).
  - `expDrained`는 `melee`에만 있고, 표적이 흡수로 실제로 잃은 경험치다. 발동하지 않았으면 `null`, 발동했지만 가진 경험치가 없었으면 0이다. 1 이상이면 피해가 0이어도 새 경험치를 담은 `character:stats`가 이어진다.
  - `counter`는 수신자가 이번 라운드에 반격을 굴렸을 때만 채워지고, 굴리지 않았으면 `null`이다. 타격 필드는 `received`의 `melee`와 같고(`strikeResultShape` 공유) `expDrained`는 없다.
  - `monsterDied`는 이번 라운드에 몬스터가 죽었는지, `youDied`는 수신자가 이번 라운드에 사망 seam을 거쳤는지다.
  - `damage`에 하한을 두지 않는 것은 `combat:attacked`와 같다(값 범위 해석은 전투 규칙이 담당).
  - **`correlationId`를 싣지 않는다.** 조작 응답이 아닌 tick 통지(상태 이벤트)다.
  - `combat:attacked`(플레이어 공격 명령에 대한 오프너 응답)와는 별개 이벤트다. 몬스터 쪽 라운드를 한 메시지로 묶어 순서와 사망 표시를 맞춘다.
  - 기준은 [`combat.md`](combat.md)다.
- `{ type: 'character:stats', hpCurrent: int(min 0), hpMax: int, mpCurrent: int(min 0), mpMax: int, experience: int(min 0), level: int(min 1), stats: [int, int, int, int, int], gold: int(min 0) }` — 스탯 스냅샷(#121, v17에서 `stats`·`gold` 추가).
  - `stats`는 정수 5개 튜플로 `characterSchema.stats`와 같은 형태이며, 순서는 원작 순서 strength·dexterity·constitution·intelligence·piety다(`progress:trained.stats`와 같은 와이어 상수 `wireStatsSchema`를 공유한다). `gold`는 0 이상 정수(`min(0)`)로 `characterSchema.gold`를 미러한다. 형태·하한 일치는 `events.test.ts`의 교차 드리프트 테스트가 강제한다.
  - `combat:attack`·`progress:train`·`progress:study`·`progress:cast` **네 명령 모두** 성공하면(`progress:cast`는 `failed`·`mage-only`도 마나가 소비되므로 포함) 이 이벤트를 함께 보낸다. 스탯 변화 통지 경로를 하나로 통일해, 클라이언트가 이벤트 한 종만 보고 패널을 갱신하게 한다.
  - 그 밖의 발생 지점(아래 둘 외에 tick 라운드·재생 pulse·처치 기여자·지원 주문 대상 경로는 [`combat.md`](combat.md)·[`magic.md`](magic.md) 참조): 신규 진입·재연결 진입 뷰의 마지막 프레임(아래 §진입 이벤트 순서)과 금화 줍기 응답(`item:gotGold` 다음, 아래 §줍기 성공 뒤 후속 `world:room`). 금화·능력치를 바꾸는 새 경로는 같은 응답에 이 이벤트를 덧붙인다(`characterStatsEvent.ts` 규약). 본인에게만 보내고 관찰자 브로드캐스트에는 싣지 않는다.
  - 상태 이벤트라 `correlationId`를 싣지 않는다.
  - 최대치(`hpMax`·`mpMax`)는 저장하지 않고 `resolveHpMax`·`resolveMpMax`로 파생한다(`progression/maxResolvers.ts`의 compute-on-read 계약 유지). numeric 하한은 `characterSchema`를 그대로 따른다.
  - `progress:trained`·`progress:studied`의 기존 필드는 그대로 둔다. 두 이벤트는 "무엇이 일어났는지"를 서술하는 도메인 이벤트이고, 이 이벤트는 현재 스탯 스냅샷이라 역할이 다르다.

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

### 전송 연결 (`packages/server/src/ws/`)

`plugin.ts`가 연결의 중심이다. `GAME_SOCKET_PATH = '/game'`, `MAX_FRAME_BYTES = 64 * 1024`.

- **`connection.ts`** — 연결마다 하나씩 두는 컨텍스트. `ConnectionContext { protocolVersion: number(불변, 서버가 기준), ready: boolean(핸드셰이크 완료 여부), heartbeat: Heartbeat | null }`. `heartbeat` 슬롯은 하트비트 매니저에 대한 참조이고 타이머 핸들이 아니다(타이머는 매니저만 소유한다). `createConnectionContext()`가 `PROTOCOL_VERSION`·`ready=false`·`heartbeat=null`로 초기화한다. `cleanupConnection()`은 슬롯이 차 있으면 매니저의 `stop()`(멱등)을 부르고 슬롯을 `null`로 비운 뒤 레지스트리에서 컨텍스트를 제거한다. `connection.ts`는 `Heartbeat`를 `import type`으로만 가져오고 `clearInterval`을 직접 부르지 않는다.
- **`frame.ts`** — 파싱된 프레임(`unknown`)에서 payload 스키마 검증 전에 필드를 안전하게 읽는 primitive.
  - `readField(parsed, key)`: 객체이고 null이 아니며 키가 있는지 확인한 뒤 값을 반환한다. 아니면 undefined를 반환한다.
  - `readStringField(parsed, key)`: 문자열일 때만 반환한다. 빈 문자열도 유효하다.
  - null 가드는 반드시 필요하다. 없으면 `key in null`이 message 핸들러 안에서 throw한다. `key`는 호출부의 리터럴이라 동적 키를 주입할 수 있는 지점이 아니다.
- **`heartbeat.ts`** — 연결별 하트비트 매니저. 아래 §동작을 참조한다.
- **`router.ts`** — `Map<type, handler>` 레지스트리와 `dispatch` 순수 함수. 아래 §동작을 참조한다. E3-4가 actor·permission threading과 chat 엔트리를 더했다([`freechat-permission-seam.md`](freechat-permission-seam.md)).
- **`handlers/echo.ts`** — 무인증 `echoHandler`. **`handlers/chat.ts`** — 자유채팅 `createChatHandler(channelPort, resolveSpeakerName)`(E3-4). 전달 전에 `resolveSpeakerName(actor.characterId)`로 화자 이름을 해석해 컨텍스트의 `speakerName`에 싣고, 미해석(`undefined`·빈 문자열)이면 발화를 전달하지 않는다. 이어서 본문을 `normalizeChatText`로 한 줄로 정규화하고(위 `chat:said` 본문 정규화 규칙), 결과가 비면 역시 전달하지 않는다(#237). 방 채널 `target`도 같은 함수로 정규화하고, 비면 `target` 키만 뺀다(#296, `chat:emote`는 v49에서 삭제했다). 방 채널 포트 조립(`ws/roomChannelPortAssembly.ts`)이 `speakerName`을 `chat:said`로 복사한다. 명령 디스패치 seam(`actorContext.ts`·`channelPort.ts`·`permissionPort.ts`와 no-op/permissive 어댑터)은 [`freechat-permission-seam.md`](freechat-permission-seam.md)를 기준으로 한다.

`FastifyInstance`에 `wsConnections: Map<WebSocket, ConnectionContext>`를 module augmentation으로 선언하고 `app.decorate`로 노출한다. 진단, 하트비트 스윕, 테스트 관찰이 모두 이것을 단일 출처로 쓴다.

## 동작

### 앱 연결 (`packages/server/src/app.ts`)

`buildApp(deps?)`는 `/health` REST 다음에 `registerWebsocket(app)`을 무조건 호출한다. `deps.https`(`node:https` `ServerOptions`)를 넘기면 Fastify가 https 서버를 만들어 `wss` 종단을 지원한다(TLS-ready pass-through). Fastify 타입 오버로드가 http 경로에서 https 키를 거부하므로 두 경우를 분기한다. dev는 평문 loopback을 쓰므로 기본은 미주입이다.

`registerWebsocket(app)`은 먼저 `@fastify/websocket`을 `{ options: { maxPayload: MAX_FRAME_BYTES } }`로 등록한다. 그다음 별도의 encapsulated 플러그인에서 `/game` 라우트를 `{ websocket: true }`로 마운트한다. 이렇게 하면 "라우트보다 먼저 플러그인 등록" 관례를 top-level await 없이 지킬 수 있다. `verifyClient`는 쓰지 않는다(transport-only). `MAX_FRAME_BYTES`는 프로토콜 레이어(`maxPayload`)에서 강제하므로, 버퍼가 다 차기 전에 초과 프레임을 1009 close로 거부한다. 핸들러 안에서 크기를 재면 이미 버퍼링된 뒤라 방어가 되지 않는다. 등록 옵션에 `errorHandler`를 주지 않으므로, 연결된 소켓의 `'error'`(maxPayload 초과, 잘못된 프레임, 피어 ECONNRESET 등)는 `@fastify/websocket` 기본 핸들러가 받는다. 기본 핸들러는 요청 로거로 기록한 뒤 `socket.terminate()`를 호출한다. 이 경우 `ws`가 close 프레임(1009 등)을 먼저 쓰고 `'error'`를 내므로 close 코드는 terminate 전에 전송된다. 다만 실제 TCP에서 쓰기가 끝나기 전에 소켓이 끊기면 클라이언트는 1006을 받을 수 있다.

명령 레지스트리는 상태 없는 핸들러 연결표라 연결끼리 공유해도 안전하다. E3-4가 `ChannelPort`를 클로저로 주입하면서, 모듈 싱글턴이던 레지스트리를 `registerWebsocket` 스코프에서 `createCommandRegistry(channelPort)`로 1회 조립하도록 옮겼다. 레지스트리는 stateless Map이라 옮기는 비용은 없다(zero).

### 연결 수명주기

소켓을 accept하면 message 핸들러가 다음을 연결한다.

1. `createConnectionContext()`로 컨텍스트를 만들어 `wsConnections`에 등록한다.
2. `getConfig()`의 튜닝값으로 `createHeartbeat(socket, ...)`을 만들어 매니저를 `ctx.heartbeat`에 연결한 뒤 `start()`를 부른다. `socket.on('pong')`은 `notePong()`으로 미스 카운터를 리셋한다.
3. `setImmediate`로 `system:hello{protocolVersion}`를 push한다. 동기적으로 push하면 injectWS 클라이언트가 message 리스너를 붙이기 전에 프레임이 나가 드롭되는 레이스가 생긴다. 그래서 리스너 부착(promise 기반이라 `process.nextTick`보다 늦음) 뒤로 미룬다. 버전은 연결별 기준 값인 `ctx.protocolVersion`을 단일 출처로 쓴다.
4. `socket.on('close')`가 `heartbeat.stop()`과 `cleanupConnection()`으로 타이머를 멈추고 정리한다. 서버 주도 종결(`resolveDisconnect`의 `teardown`)은 `cleanupConnection()`이 먼저 `ctx.heartbeat.stop()`을 부른 뒤 `sock.close()`하므로, 상대가 종료 핸드셰이크에 응답하지 않아 `close` 이벤트가 늦어져도 하트비트는 곧바로 멈춘다. 두 경로가 각각 `stop()`을 불러도 멱등이라 안전하다.

서버에서 클라로 가는 전송은 모두 `safeSend(socket, event)`를 거친다. `readyState === OPEN`일 때만 전송하고, 프레임을 받은 뒤 응답하기 전에 피어가 닫아서 `send`가 throw하는 경우는 삼킨다(곧 `close`가 발생해 cleanup이 실행된다). 여기에 아웃바운드 backpressure 가드가 더해져 있다. payload를 미리 직렬화해 `bufferedAmount + payloadBytes > WS_MAX_BUFFERED_BYTES`이면 느린 소비자로 보고 `close(1013)`한다. 돌려주는 값은 소켓에 넘겼는지다. `send`를 예외 없이 불렀으면 `true`, 위 세 경우처럼 버렸으면 `false`이고, 도착했다는 뜻은 아니다. 이 값은 메모 전달만 본다([`growth-personal-commands.md`](growth-personal-commands.md) §메모). send 콜백 오류는 로깅한 뒤 코드 없는 `close()`로 끊는다(기준 [`ws-resource-guard.md`](ws-resource-guard.md)). 서버가 종료될 때 소켓 닫기는 `@fastify/websocket` 기본 `preClose`가 맡는다.

### 메시지 처리 파이프라인

`socket.on('message')`는 프레임마다 다음 순서로 실행한다.

0. **인바운드 유량 게이트**(#64) — `JSON.parse`보다 **앞**에 둔다. `ctx.rateLimiter.check(performance.now())`가 연결 토큰 버킷과 계정 토큰 버킷을 AND로 판정한다. 결과가 `accept`가 아니면 파싱, dispatch, idle 재-arm을 모두 건너뛰고 바로 반환한다(기준 [`ws-rate-limit.md`](ws-rate-limit.md)). flood 방어의 핵심은 파싱 CPU 소진을 막는 것이다. 그래서 파싱 비용이 들기 전에 초과분을 버려야 방어가 된다.
1. **JSON 파싱** — `frameToText(RawData)`로 nodebuffer/Array/기타를 UTF-8로 정규화한 뒤 `JSON.parse`한다. 실패하면 `error{bad_payload}`로 응답하고 끝낸다(type 판별보다 먼저).
2. **핸드셰이크 게이트** — `handleHandshakeFrame(ctx, parsed)`가 반환한 `HandshakeResult`를 message 핸들러가 해석한다. 전체를 try/catch로 감싸, 어떤 throw든 `error{internal}`로 격리하고 소켓을 살려 둔다. fastify errorHandler가 message 핸들러의 예외를 잡지 못하므로 방어 범위를 넓힌 것이다.

`handleHandshakeFrame`은 부수효과 없는 순수 함수이며, 상태 전이표는 다음과 같다. malformed JSON은 이 함수에 오기 전에 걸러진다.

| 상태 | 입력 | 결과 action | 부수효과 |
|------|------|-------------|----------|
| pre-ready | `system:ready` + 버전 정확 일치 | `accept` | `ctx.ready = true` |
| pre-ready | `system:ready` + 버전 불일치(누락·문자열·소수 포함) | `reload` | `system:reload` push 후 다음 tick에 `socket.close()` |
| pre-ready | `system:ready` 아님 | `error` | `error{handshake_required}` push |
| ready | `system:ready`(중복) | `error` | `error{handshake_required}` push |
| ready | 그 외 | `pass` | 라우터로 디스패치 |

버전 대조는 **서버 값이 기준인 정확 비교**다(`readField(parsed, 'protocolVersion') === ctx.protocolVersion`, 강제 변환 없음). 핸드셰이크는 type과 버전만 게이트하고 `clientCommandSchema` strict 파싱은 하지 않는다. 그래서 여분 필드가 있어도 `ready`로 전이한다. 하지만 ready 이후의 모든 command는 라우터가 strict 검증하므로 우회 경로는 없다. `reload`는 프레임을 먼저 보내고 `setImmediate`로 close한다. 같은 tick에 close하면 프레임 플러시보다 close가 먼저 일어나 클라이언트가 reload를 받지 못하는 injectWS 특이 동작이 있어서다.

3. **`pass` 위임 분기** — 핸드셰이크를 통과한 프레임을 어디로 넘길지는 세션 상태에 따라 갈린다. `ctx.state === command`이면 라우터(`dispatch`)로, 그 이전 단계(`characterSelect`·`create`)이면 FSM `handleInput`으로 보낸다. 이미 파싱된 객체를 다시 파싱하지 않고 넘긴다.

**바인딩 신원 가드 (dispatch 직전)** — `ctx.state === command`만 확인해서는 부족하다.

- 서버가 주도하는 종료(같은 캐릭터 재로그인 evict, grace 만료, shutdown 정리)의 teardown은 transport만 정리한다(`cleanupConnection` + `socket.close`). 옛 `ctx`의 `state`·`boundCharacterId`는 되돌리지 않는다. `ctx.closed`도 소켓 `'close'` 이벤트(별개 리스너, 다음 tick)가 와야 `true`가 된다.
- 그 사이에 이미 버퍼된 프레임의 `'message'`가 발생할 수 있다. 그러면 밀려난 옛 소켓이 `command` 상태와 바인딩 키를 그대로 가진 채 dispatch에 도달한다.
- 라이브 레지스트리는 `characterId`를 키로 쓰므로, 그 명령은 **새 세션의** 엔트리를 변경한다(이동, gold 소비). 세션 신뢰 경계를 침범하는 것이다.

따라서 이 `ctx`가 여전히 해당 캐릭터의 **현재 live 바인딩**일 때만 명령을 실행한다.

```ts
const binding = registry.get(actor.characterId)
const isCurrentBinding =
  binding !== undefined && binding.connection === ctx && binding.link === 'live'
if (!isCurrentBinding || ctx.closed) break   // 조용히 무시, idle 재-arm 없음
```

응답은 보내지 않는다. 이 소켓은 이미 종결 중이라 `safeSend`가 OPEN 가드 때문에 no-op이 될 가능성이 크고, 밀려난 연결에 응답할 계약도 없다. **idle 재-arm도 하지 않는다.** 무효 명령이 새 세션의 무입력 창을 늘리지 못하게 하기 위해서다(rejected-nonrearm, rate-limit drop과 같은 원리). `binding.link === 'live'` 조건은 defense-in-depth다. `markLinkDead`는 `'close'` 핸들러에서만 실행되고, 그 핸들러가 `ctx.closed = true`를 먼저 세운다. 그래서 link-dead인 경우는 이미 `|| ctx.closed`가 막는다. 세션 바인딩 계약은 [`session-lifecycle.md`](session-lifecycle.md)를 기준으로 한다.

4. **idle 재-arm 정책** — `dispatch` 결과가 `handled`인 경우, 곧 **유효한 명령을 성공적으로 처리한 경우에만** 무입력 타이머를 재-arm한다. 거부(`unknown_type`·`bad_payload`·`forbidden`·`internal`)로는 재-arm하지 않으므로, flood로 타이머를 끝없이 늘릴 수 없다.

### 라우터·핸들러 레지스트리 (`router.ts`)

`dispatch(registry, parsed, actor, permission)`는 핸드셰이크를 통과(`pass`)한 프레임을 O(1)로 디스패치하는 순수 함수다. E3-4가 `actor: ActorContext`(3번째)와 `permission: PermissionPort`(4번째) 파라미터를 추가했다([`freechat-permission-seam.md`](freechat-permission-seam.md)). 서로 다른 error code를 보장하려면 아래 레이어 순서를 반드시 지켜야 한다.

1. `readStringField(parsed, 'type')`이 없으면 `error{unknown_type}`(상관 키 없음).
2. `registry.get(type)`이 실패하면 `error{unknown_type}`. 등록되지 않았거나 알 수 없는 type을 막는 **allowlist 가드**다. 받은 `type`이 64자(`CORRELATION_ID_MAX`) 이하면 오류 문구에 그 이름을 싣고, 넘으면 이름을 뺀 `등록되지 않은 명령 type이다`만 보낸다. 레지스트리가 plain object가 아니라 실제 `Map`이라 `get('__proto__')`가 prototype 속성에 닿지 않고 undefined를 반환한다. 그래서 prototype-pollution 우회가 원천적으로 막힌다.
3. `clientCommandSchema.safeParse`가 실패하면 `error{bad_payload}`. 등록된 type이지만 payload가 잘못된 경우다. discriminator가 등록된 type인지 확인한 뒤 파싱하므로 정확히 그 variant를 검증한다(shared 계약이 단일 출처).
4. `permission.check(command, actor)`가 false이면 `error{forbidden}`(E3-4). 검증을 통과한 명령(`parseResult.data`)만 권한 판정에 넘긴다. 순서는 payload 검증 다음, 핸들러 이전이다. E3 permissive 어댑터는 항상 allow하므로 지금 이 레이어는 inert다(회귀 없음).
5. `permission.check`나 `handler(command, actor)`가 throw하면 `error{internal}`. 권한 판정과 핸들러의 예외를 같은 try/catch 격리 경계에서 잡아 소켓을 살려 둔다. `check`가 false를 반환하면 `forbidden`, throw하면 `internal`로 구분한다. throw하는 실제 어댑터(E5)의 예외가 dispatch 밖으로 빠져나가 correlationId를 잃지 않게 하려는 격리다.

상관 키 `id`는 type 판별 직후, payload 검증 전에 `readEchoableId`로 꺼낸다(빈 문자열도 유효하므로 `typeof`로 판별). 그래서 `bad_payload`·`forbidden`·`internal` 응답에도 상관 키를 실어, 클라이언트가 어느 요청이 실패했는지 짝지을 수 있다. `unknown_type`은 type 판별 이전 단계라 상관 키를 싣지 않는다. `makeErrorEvent()`는 `correlationId`가 있을 때만 키를 넣는다(undefined 키 금지).

**상관 키의 상한** (#338) — `id`는 64자까지 받는다. 넘으면 스키마가 거부하고, 라우터도 검증 전에 꺼낸 값을 없는 것으로 보므로 응답은 `correlationId` 없는 `error{bad_payload}` 하나다. 핸들러는 부르지 않는다. 캐릭터를 고르기 전 단계의 명령(`session:reply`·`session:selectCharacter`)은 라우터 대신 세션 FSM이 검증하므로 `correlationId` 없는 `error{session_state}`로 거부된다. 64자를 넘는 `id`를 보낸 쪽은 실패를 요청과 짝지을 수 없다.

`createCommandRegistry(channelPort, deps?)`는 무인증 `debug:echo`와 자유채팅 `chat:message`(→ `createChatHandler(channelPort, resolveSpeakerName)` 클로저)를 무조건 연결한다. 화자 이름 출처는 `deps.chat.resolveSpeakerName`이고, `chat` 미주입이면 항상 미해석 리졸버를 써서 chat 명령은 handled로 끝나되 발화는 전달되지 않는다. `plugin.ts`는 묶음 파생 바인딩 하나(`wiring.liveWorldBinding`)인 라이브 월드의 `resolveCharacterName`을 주입한다(`ws/commandRegistryDeps.ts` `buildGameCommandDeps`). 라이브 월드가 없으면 `chat`을 싣지 않는다. E3-4부터 `channelPort`는 필수 파라미터다. 레지스트리 팩토리가 어댑터를 소유하지 않고, `registerWebsocket`이 default를 주입한다. 또 모듈 싱글턴이던 레지스트리를 `registerWebsocket` 스코프로 옮겼다. 레지스트리는 의도적으로 `clientCommandSchema`보다 좁은 런타임 디스패치 집합이다. `system:ready`는 스키마에 있지만 핸드셰이크가 `pass` 전에 소비하므로 등록하지 않는다. 새 핸들러를 넣으면 반드시 `clientCommandSchema`에도 variant를 추가해야 한다. 스키마에 없는 type의 핸들러는 `safeParse`가 매칭하지 못해 언제나 `bad_payload`로 떨어진다.

**조건부 등록 deps 번들 (`GameCommandDeps`)** — 라이브 상태 seam이 필요한 게임 명령은 deps가 주입될 때만 등록된다. 명령 하나당 필드 하나를 갖는 번들 객체로 받는다.

```ts
export interface GameCommandDeps {
  readonly chat?: ChatCommandDeps // 등록 여부가 아니라 chat 화자 이름 출처(+ 선택 resolveActorFlags, 방 채팅 침묵 판정)만 공급
  readonly social?: SocialChatDeps // chat:global·chat:tell·chat:reply·chat:ignore
  readonly move?: MoveHandlerDeps
  readonly train?: TrainHandlerDeps
  readonly study?: StudyHandlerDeps
  readonly teach?: TeachHandlerDeps
  readonly attack?: AttackHandlerDeps
  readonly cast?: CastHandlerDeps
  readonly get?: GetHandlerDeps
  readonly item?: ItemCommandDeps
  readonly itemUse?: ItemUseDeps // item:use는 item과 함께 있을 때 등록
  readonly inventory?: InventoryHandlerDeps
  readonly flee?: FleeHandlerDeps
  readonly hide?: HideHandlerDeps
  readonly door?: DoorHandlerDeps
  readonly shop?: ShopHandlerDeps
  readonly bank?: BankHandlerDeps // 은행 입력이 있을 때만 실림
  readonly merchant?: MerchantHandlerDeps
  readonly info?: InfoHandlerDeps
  readonly upDmg?: UpDmgHandlerDeps
  readonly options?: OptionsHandlerDeps
  readonly recall?: RecallHandlerDeps
  readonly prepare?: PrepareHandlerDeps
  readonly push?: PushHandlerDeps
  readonly quit?: QuitHandlerDeps // session:quit
  readonly save?: SaveHandlerDeps // character:save
}
createCommandRegistry(channelPort: ChannelPort, deps?: GameCommandDeps): HandlerRegistry
```

필드와 명령의 대응은 `router.ts` `createCommandRegistry`의 `if` 블록이 유일한 출처다.

**핸들러 반환 계약 (#121에서 다중 이벤트로 확장)** — 한 명령이 여러 이벤트를 보내야 하는 경우가 생겨 계약을 넓혔다. `combat:attack`은 `combat:attacked`와 `character:stats`를 보내고, 사망 시에는 `world:room`까지 3종을 보낸다(처치 임무를 받았으면 `world:room` 앞에 `quest:*`가 더해진다).

```ts
type CommandHandler = (command, actor) => ServerEvent | readonly ServerEvent[] | undefined
type DispatchResult = { outcome: 'handled'; events: readonly ServerEvent[] }
                    | { outcome: 'rejected'; events: readonly [ServerEvent] }
```

성공과 거부 두 경로 모두 `events` 배열로 통일한다. 모양이 다르면 소비하는 곳에서 분기해야 하기 때문이다. `rejected`는 **길이-1 튜플**로 좁혀, "거부에는 error가 정확히 하나"라는 규칙을 타입으로 강제한다. 세 반환 형태(`undefined`·단일·배열)를 배열로 바꾸는 `normalizeHandlerEvents`를 export해, 테스트 하네스가 같은 정규화를 다시 구현하지 않게 한다. 소비하는 곳은 `ws/plugin.ts` 한 곳뿐이라 변경 범위가 거기서 끝난다(`result.events`를 순회해 `safeSend`).

명령이 늘 때마다 팩토리에 optional **위치 파라미터**를 덧붙이면, 호출부가 인자 순서에 묶인다. 중간 명령만 빼려면 `undefined`로 자리를 채워야 한다. 필드 번들은 이 결합을 끊는다.

- 호출부는 연결할 명령의 필드만 채운다. 필드가 없으면 그 명령은 등록되지 않고, dispatch가 `unknown_type`을 반환한다. 방 배치나 영속 seam이 아직 없는 컨텍스트에서는 이것이 기본 동작이다.
- 모든 필드가 optional이라 번들 자체도 optional이다. deps 없이 부르는 호출부(라우터 순수 단위 테스트 등)는 1-인자 형태 그대로 쓴다.
- 필드와 명령의 대응은 위 단일 출처를 따른다. `deps.chat`은 등록 여부가 아니라 화자 이름 출처다(`chat:message` 핸들러는 항상 등록된다). `ChatCommandDeps.resolveActorFlags`는 optional이고 방 채팅의 침묵(PSILNC) 판정에 쓰며, 미주입이면 `noActorFlags`(플래그 없음)라 침묵 판정을 건너뛴다. `deps.social`(`SocialChatDeps`: 시전 deps의 부분집합 + `resolveConnection` + 접속 단위 `chatSessions`)이 있을 때만 `chat:global`·`chat:tell`·`chat:reply`·`chat:ignore`가 등록된다. `buildGameCommandDeps`가 4번째 optional 인자 `resolveConnection`(기본 `noConnection`)으로 조립하고, 실 서버는 세션 레지스트리의 live 바인딩 연결을 찾는 `createResolveLiveConnection`을 넘긴다(link-dead는 연결 없음). 후속 규칙 명령도 같은 형태로 필드를 더한다.

`echoHandler(command, _actor)`는 `debug:echo{text, id?}`를 `debug:echo:result{text, correlationId?}`로 되돌려 준다. `actor`를 받지만 쓰지 않는, 권한 검사 없는 진단 핸들러다. 라우터가 이미 검증한 `ClientCommand`만 받으므로 payload를 다시 검증하지 않는다. `id`가 있을 때만(`!== undefined`, 빈 문자열도 유효) `correlationId` 키를 싣는다.

### 하트비트 (`heartbeat.ts`)

서버 주도 canonical 패턴(`ws` `isAlive`/`ping`/`terminate`)의 **단일 인터벌(isAlive) 모델**이다. `createHeartbeat(socket, opts)`는 상태(미스 카운트, `awaitingPong`, 타이머 핸들)를 클로저 안에 감추고 `{ start, stop, notePong }`을 반환한다.

- `start()` — 먼저 `stop()`으로 이전 타이머를 해제하고, `missedPongs=0`·`awaitingPong=false`로 초기화한 뒤 `pingIntervalMs`마다 `tick`을 실행하는 인터벌을 건다. 반환 타입은 `void`라 타이머 핸들이 매니저 밖으로 나가지 않는다. 다시 불러도 타이머는 하나만 돈다(`Deadline.rearm()`과 같은 규칙).
- `tick()` — `awaitingPong`이면(직전 ping의 pong을 받지 못함) `missedPongs += 1`하고, `maxMissed`에 도달하면 `socket.terminate()`와 `stop()`을 실행한다. 그다음 `awaitingPong=true`로 세우고 `socket.ping()`한다.
- `notePong()` — `missedPongs=0`·`awaitingPong=false`로 리셋한다(연결이 살아 있다는 신호).
- `stop()` — 타이머를 clear한다(멱등).

타이머는 `clock?: SchedulerClock` 단일 seam으로 주입할 수 있다(`util/clock.ts` 공유 계약, saveScheduler·WorldClock과 같은 관용구). 그래서 fake clock으로 결정적인 단위 테스트를 할 수 있고, 주입하지 않으면 `defaultClock`(전역 타이머)을 쓴다. 첫 인터벌은 미스를 세지 않고 ping만 보내므로, 종료까지 걸리는 시간은 ≈ `pingIntervalMs × (maxMissed + 1)`이다(기본값 25s·3 → ≈ 100s).

### Env config (`packages/server/src/config/env.ts`)

`EnvSchema`에 하트비트 튜닝 필드 3개를 추가한다(모두 `z.coerce.number().int().min(1)`).

- `WS_HEARTBEAT_PING_INTERVAL_MS`(기본 25000) — ping 간격이자 실질적인 pong별 마감 시간.
- `WS_HEARTBEAT_MAX_MISSED`(기본 3) — 연속으로 몇 번 놓치면 종료할지 정하는 임계값.
- `WS_HEARTBEAT_PONG_TIMEOUT_MS`(기본 10000) — **예약 seam**. 현재 단일 인터벌 모델은 이 값을 쓰지 않는다. 실질 마감은 이 값이 아니라 `PING_INTERVAL`이다. 나중에 이중 타이머 모델을 도입하면 쓴다. 운영자가 오해하지 않도록 지금은 효과가 없다는 점을 스키마 주석에 밝혀 둔다.

`plugin.ts`는 연결마다 `getConfig()`를 읽어 `createHeartbeat`에 `pingIntervalMs`·`maxMissed`를 넘긴다.

E3 하드닝(#54)은 자원 한도 필드 3개(`WS_MAX_CONNECTIONS`·`WS_MAX_CONNECTIONS_PER_ACCOUNT`·`WS_MAX_BUFFERED_BYTES`)를 같은 `EnvSchema`에 더했다. 연결 정원과 아웃바운드 backpressure 튜닝값이며, 기준은 [`ws-resource-guard.md`](ws-resource-guard.md)다. E3 하드닝 후속(#64)은 인바운드 유량 상한 필드 5개를 더했다.

- `WS_MSG_RATE_CAPACITY`
- `WS_MSG_RATE_REFILL_PER_SEC`
- `WS_MSG_RATE_ACCOUNT_CAPACITY`
- `WS_MSG_RATE_ACCOUNT_REFILL_PER_SEC`
- `WS_MSG_RATE_MAX_VIOLATIONS`

연결·계정 토큰 버킷 튜닝값이며, 기준은 [`ws-rate-limit.md`](ws-rate-limit.md)다.

### 테스트 전략 (`packages/server/src/ws/`)

이 스택에는 **실서버(포트 0)+실 `ws` 클라이언트+Vitest** 조합이 가장 알맞다(리서치 `ws-e2e-cli-tools-20260706.md`에서 확정). `wsTestClient.testutil.ts`는 injectWS 클라이언트(단위)와 실 `ws` 클라이언트(E2E)를 함께 관찰하는 헬퍼를 제공한다.

- `waitForMessage(ws)`/`waitForClose(ws)`/`waitForOpen(ws)` — 최소 emitter 계약(`{ once(event, cb) }`)에만 의존하므로 injectWS와 실 `ws` 클라이언트가 똑같이 충족한다. `waitForMessage`는 `serverEventSchema.parse`로 검증·파싱하고, 계약 밖 이벤트는 깔끔하게 reject한다. `send` 전에 리스너를 먼저 걸어 `system:hello` 드롭 레이스를 없앤다.
- `waitFor(predicate)` — 서버측 상태 전이(연결 레지스트리 크기 등)를 경합 없이 폴링한다.
- `startTestServer(app)` — 포트 0과 `127.0.0.1`로 리슨시키고 `ws://` URL을 반환한다. IPv4 loopback을 명시하는 이유는 `localhost`가 ::1로 resolve되어 생기는 간헐적인 ECONNREFUSED를 피하기 위해서다.
- `newClient(url, opts)` — open을 기다리지 않고 동기적으로 반환해, 리스너를 먼저 걸 수 있게 한다. `autoPong: false`로 프로토콜 레벨의 자동 pong을 끄면, 하트비트 miss로 인한 terminate를 실제 소켓으로 일으킬 수 있다.

각 패키지에 vitest 커버리지 80%+ 게이트를 둔다(연결 엔트리 제외, 앱 팩토리는 injectWS 스모크).

## 제약사항

- **인증·세션은 T2에서 구현됨** — E3-1 handshake 자체는 transport-only다. 세션 쿠키 검증, Origin 체크, `SessionAuthPort`, `preValidation` 훅, 세션 FSM(`characterSelect→create→command`), prompt/response 다단 대화는 T2([`auth-session.md`](auth-session.md))가 이 계층에 더했다. 평문→해시 비밀번호 교체는 Firebase Auth에 위임해(발급은 E5) 해소했다. checkdouble 동시접속 방어는 T3 세션 레지스트리 경계다.
- **재연결은 T3** — 세션 레지스트리와 상태 복원(onReconnect)은 이 토픽에 없다.
- **실 게임 명령 핸들러는 후속 토픽** — 이 계층은 5 인자 패턴 스키마와 무인증 `debug:echo` 하나만 연결한다. 실제 124 게임 명령(이동, 전투, 마법, 아이템, 소셜, DM) 핸들러와 명령→구조화 이벤트 매핑은 후속 명령 구현 토픽에서 한다. 어떤 실게임 command가 "직접 응답 있음(질의형)"이라 correlationId를 돌려줘야 하는지도 그때 정한다.
- **다단 대화 payload 없음** — `payloads.ts`는 4패턴(무인자/대상+서수/대상+보조대상/자유텍스트)만 정의한다. 5번째인 prompt/response 다단 payload는 T2 경계다.
- **`debug:echo`는 무권한 노출** — 진단과 파이프라인 검증 전용이다. 프로덕션 빌드에서 제거할지, 플래그로 게이트할지는 후속 하드닝에서 다시 검토한다.
- **`WS_HEARTBEAT_PONG_TIMEOUT_MS`는 미소비 예약 seam** — 현재 단일 인터벌 모델에서 pong별 실질 마감은 `PING_INTERVAL`이다. 이 필드를 낮춰도 종료 타이밍은 바뀌지 않는다.
- **TLS는 TLS-ready pass-through만** — `buildApp`이 `https` 서버 옵션을 Fastify로 그대로 넘겨 `wss`를 지원한다. dev는 평문 loopback `ws`를 쓴다. 프로덕션 TLS 종단 지점(Fastify https vs 리버스 프록시)과 하트비트 인터벌 확정값(프록시 idle timeout 75% 규칙)은 배포/인프라 토픽에서 다시 조정한다.
- **`protocolVersion` bump 정책 미확정** — 형식은 단조 증가 정수로 확정했다(현재 `37`). 지금까지의 변경 이력은 다음과 같다.
  - 1→2: 라이브 월드 foundation의 `world:move`·`world:room`·`chat:said` 신설
  - 2→3: `progress:train` 명령·`progress:trained` 이벤트 신설
  - 3→4: E11 `world:room` 페이로드 확장
  - 4→5: #120 `progress:study` 명령·`progress:studied` 이벤트 신설
  - 5→6: #121 `combat:attack` 명령과 `combat:attacked`·`character:stats` 이벤트 신설
  - 6→7: `world:presence` 이벤트 신설
  - 7→8: `combat:round` 이벤트 신설
  - 8→9: #186 `combat:observed` 이벤트 신설
  - 9→10: #212 `world:room` 선택 필드 `refresh` 신설
  - 10→11: #195 `combat:aggro` 이벤트 신설
  - 11→12: #196 `item:get` 명령과 `item:gotGold`·`item:observed` 이벤트 신설
  - 12→13: #222 `inventory:list` 명령과 `inventory:snapshot`·`inventory:added`·`item:got` 이벤트 신설
  - 13→14: #122 `progress:cast` 명령과 `magic:cast`·`magic:observed` 이벤트 신설
  - 14→15: #228 `magic:cast` outcome `restored`·`magic:received` 이벤트 신설, `magic:observed` target `player` 추가
  - 15→16: `combat:attack`·`item:get`의 `target` 선택화와 `instanceId` 추가, `progress:cast`의 `instanceId`·`characterId` 추가, `chat:said` 필수 `speakerName` 추가
  - 16→17: `character:stats`에 `stats`(능력치 5-튜플)·`gold` 추가
  - 17→18: `inventory:added`에 필수 `index`(삽입 위치) 추가
  - 18→19: #198 `combat:flee` 명령과 `combat:flee` 이벤트 신설, `world:presence` `moved-out`에 필수 `fled` 추가
  - 19→20: #247 `world:hide` 명령과 `world:hid`·`world:hideObserved`·`world:stealthFailed` 이벤트 신설, `world:presence` `change`에 `concealed`·`revealed` 추가
  - 20→21: #249 `combat:upDmg` 명령과 `combat:upDmgResult`·`combat:upDmgObserved`·`combat:upDmgExpired` 이벤트 신설
  - 21→22: #198 `character:setOption`·`character:clearOption` 명령과 `character:options`·`character:optionCleared` 이벤트 신설
  - 22→23: #230 `magic:cast` outcome `debuffed`와 `magic:debuffObserved` 이벤트 신설
  - 23→24: #229 `magic:cast` outcome `buffed`와 `magic:buffReceived`·`magic:buffObserved`·`world:unveiled` 이벤트 신설, `magic:received.actor` nullable
  - 24→25: #259 `chat:said` `speakerCharacterId`·`speakerName` nullable 쌍
  - 25→26: #224 아이템 버리기·넣기·꺼내기 명령, inventory:removed, item:observed action
  - 26→27: #201 착용·벗기·무장·쥐기·장비 조회 명령 5종, inventory:updated·item:equipped·item:unequipped·item:burned·item:bounced, item:observed action·필수 wearflag, inventory:snapshot reason `equipment`
  - 27→28: #205 `item:drink`·`item:read`·`item:zap`·`item:use` 명령, `item:consumed` 이벤트, `magic:cast` 선택 필드 `delivery`·`notice`, item:observed action `drink`, item:bounced action `drink`·`read`·`zap`
  - 28→29: #205 `InventoryItemView` 선택 필드 `useVerb`
  - 29→30: #226 `inventory:snapshot` reason `death`
  - 30→31: #272 `world:door` 명령, `world:doorResult`·`world:doorObserved` 이벤트
  - 31→32: #203 `item:shop` 명령, `shop:list`·`shop:result`·`shop:observed` 이벤트
  - 32→33: #119 `progress:teach` 명령, `progress:taught`·`progress:learned`·`progress:teachObserved` 이벤트
  - 33→34: #277 `item:merchant` 명령, `merchant:list`·`merchant:result`·`merchant:observed` 이벤트
  - 34→35: #202 `info:query` 명령, `info:result` 이벤트
  - 35→36: #237 chat:said 본문 금지 문자 refine, speakerName 상한
  - 36→37: #296 chat:said 본문 금지 집합 확장(`\p{Bidi_Control}`·보이지 않는 문자), speakerName 이름 금지 문자 refine, target 금지 문자 refine
  - 37→38: #202 `info:query` action `look`, `info:result` action `look`(kind room·item·creature), `info:observed` 이벤트
  - 38→39: #202 `info:query` action `who`·`whois`, `info:result` action `who`·`whois`
  - 39→40: #199 `world:fell`·`world:fellObserved` 이벤트 신설
  - 40→41: #248 PvP `combat:pvpAttacked`·`combat:pvpReceived`·`combat:pvpObserved` 이벤트 신설
  - 41→42: #275 `item:bank` 명령, `bank:list`·`bank:result`·`bank:observed` 이벤트
  - 42→43: #129 `roomViewShape` 선택 필드 `obscured`(`world:room`·봐 방 결과)
  - 43→44: #310 공격 주문·디버프 PvP `magic:pvpReceived`·`magic:pvpObserved`·`magic:debuffReceived` 이벤트 신설
  - 44→45: 이동 확장 `world:recall`·`world:prepare`·`world:push` 명령, `world:recalled`·`world:recallObserved`·`world:prepared`·`world:prepareObserved` 이벤트 신설
  - 45→46: #206 `session:quit`·`character:save` 명령, `session:farewell`·`character:saved`·`character:optionSet` 이벤트, 설정 키 확장·`setOption.option` 생략 가능, `character:options` 필수 `familyRecall`
  - 46→47: #37 `chat:message` 채널(`broadcast` 삭제·`pose` 추가), `chat:global`·`chat:tell`·`chat:reply`·`chat:ignore` 명령, `chat:yellEchoed`·`chat:tellSent`·`chat:told`·`chat:ignoreList`·`chat:ignoreChanged` 이벤트, `chat:said` 채널 확장, 수신 거부 설정 키·`character:options` 필수 불리언 세 개
  - 47→48: #206 `skill:selfBuff` 명령, `skill:selfBuffResult`·`skill:selfBuffObserved`·`skill:selfBuffExpired` 이벤트 신설
  - 48→49: #37 `chat:emote` 삭제·`chat:action` 명령, `chat:acted`·`chat:notice` 이벤트 신설, `chat:said.channel`에서 `emote` 삭제
  - 49→50: #206 `alias:list`·`alias:define`·`alias:delete` 명령, `alias:table` 이벤트 신설
  - 50→51: #206 `skill:melee` 명령, `skill:meleeResult`·`skill:meleeReceived`·`skill:meleeObserved` 이벤트 신설, `world:unveiled.cause` `'skill'` 추가
  - 51→52: #37 `mail:compose`·`mail:send`·`mail:read`·`mail:delete` 명령, `mail:composing`·`mail:sent`·`mail:letters`·`mail:deleted`·`mail:waiting` 이벤트 신설
  - 52→53: #206 `skill:turnCooldown` 명령, `skill:turnCooldownResult`·`skill:turnCooldownObserved` 이벤트 신설, `world:unveiled.cause` `'turnCooldown'` 추가
  - 53→54: #37 `board:list`·`board:compose`·`board:post`·`board:read`·`board:delete` 명령, `board:listing`·`board:composing`·`board:posted`·`board:article`·`board:deleted`·`board:observed` 이벤트 신설
  - 54→55: `world:go` 명령 신설(가·들어가)
  - 55→56: #349 `info:query` action `health`·`info`, `info:result` action `health`·`info`(`infoSheetEvents.ts`)
  - 56→57: #343 `item:give`·`item:giveGold` 명령, `item:given`·`item:received`·`item:giveObserved` 이벤트 신설(`giveCommands.ts`·`giveEvents.ts`)
  - 57→58: #343 `item:incinerate` 명령, `item:incinerated`·`item:incinerateObserved` 이벤트 신설(`incinerateCommands.ts`·`incinerateEvents.ts`), `info:query`·`info:result` action `appraise`(`appraiseEvents.ts`)
  - 58→59: #344 `world:search`·`world:track` 명령, `world:searched`·`world:searchObserved`·`world:tracked`·`world:trackObserved` 이벤트 신설(`searchTrackCommands.ts`·`searchTrackEvents.ts`)
  - 59→60: #347 `info:query`·`info:result` action `help`·`welcome`(`helpDocs.ts`)
  - 60→61: #345 `forge:open`·`forge:make` 명령, `forge:composing`·`forge:made`·`forge:observed` 이벤트 신설(`forgeCommands.ts`·`forgeEvents.ts`)
  - 61→62: #344 `world:peek`·`world:steal` 명령, `world:peeked`·`world:peekNoticed`·`world:peekObserved`·`world:stole`·`world:stealNoticed`·`world:stealObserved` 이벤트 신설(`peekStealCommands.ts`·`peekStealEvents.ts`)
  - 62→63: #346 `item:rename`·`item:remember` 명령, `item:renamed`·`item:renameObserved`·`item:remembered`·`item:rememberObserved` 이벤트 신설(`renameRememberCommands.ts`·`renameRememberEvents.ts`)
  - 63→64: #346 `progress:classChangeOpen`·`progress:classChange` 명령, `progress:classChangeComposing`·`progress:classChanged` 이벤트 신설(`classChangeCommands.ts`·`classChangeEvents.ts`)
  - 64→65: #346 `character:showTitle`·`character:setTitle`·`character:clearTitle`·`character:setDescription` 명령, `character:title`·`character:described` 이벤트 신설, `info:result` who 접속자·whois·health·info에 선택 키 `title` 추가(`titleDescriptionCommands.ts`·`titleDescriptionEvents.ts`)
  - 65→66: #346 `memo:write` 명령, `memo:written`·`memo:delivered` 이벤트 신설(`memoCommands.ts`·`memoEvents.ts`)
  - 66→67: #346 `progress:statUpgrade` 명령, `progress:statUpgraded` 이벤트 신설, `chat:notice` kind `statUpgrade` 추가(`statUpgradeCommands.ts`·`statUpgradeEvents.ts`·`chatEvents.ts`)
  - 67→68: #304·#378·#384 이름 금지 집합 확장(Default_Ignorable 전체·`U+2800`·짝 없는 서로게이트), `item:rename` 공백만 있는 이름 거부, `alias:table` 이름의 금지 문자 검사 제거
  - 68→69: #347 `finger:lookup` 명령, `finger:result` 이벤트 신설(`fingerCommands.ts`·`fingerEvents.ts`)
  - 69→70: #343 `item:trade` 명령, `item:traded`·`item:tradeObserved` 이벤트 신설(`tradeCommands.ts`·`tradeEvents.ts`)
  - 70→71: #347 `talk:ask` 명령, `talk:replied`·`talk:observed` 이벤트 신설(`talkCommands.ts`·`talkEvents.ts`)
  - 71→72: #37 `group:*` 명령 넷, 이벤트 다섯 신설(`groupCommands.ts`·`groupEvents.ts`)
  - 72→73: #347 `vote:open`·`vote:cast` 명령, `vote:composing`·`vote:recorded` 이벤트 신설(`voteCommands.ts`·`voteEvents.ts`)
  - 73→74: #401 `talk:replied` action variant `cast`·`castRefused`·`castApology`, `talk:observed` action variant `cast` 추가(`talkEvents.ts`)
  - 74→75: #37 `marriage:*` 명령 셋, 이벤트 셋 신설(`marriageCommands.ts`·`marriageEvents.ts`), `chat:notice` kind 둘과 봐 `spouse` 키 추가
  - 75→76: #37 `family:*` 명령 아홉·이벤트 넷 신설(`familyCommands.ts`·`familyEvents.ts`), `chat:notice` kind 둘과 누구 `familyName` 키 추가
  - 76→77: #396 `quest:completed` 이벤트 신설(`questEvents.ts`), `info:result{action:'info'}` 필수 필드 `questProgress`(`infoSheetEvents.ts`)
  - 77→78: #37 `family:say`·`family:news`·`family:newsWrite` 명령, `family:said`·`family:newsShown` 이벤트 신설, `family:composing` step 하나와 `family:result` kind 둘 추가(`familyCommands.ts`·`familyEvents.ts`)
  - 78→79: #405 `SupportEffect` kind `uncurse`·`teleport` 추가(`magicEvents.ts`)
  - 79→80: #396 `combat:round` `melee`의 필수 필드 `expDrained`, `combat:drainObserved` 이벤트 신설(`combatEvents.ts`)
  - 80→81: #392 이름 금지 집합 확장(거의 보이지 않는 문자), `alias:delete` 이름의 금지 문자 검사 제거, `memo:delivered.sender` 이름 금지 문자 refine(`chatText.ts`·`aliasCommands.ts`·`memoEvents.ts`)
  - 81→82: #304 이름 금지 집합에 `U+16FE4` 추가(`chatText.ts`)
  - 82→83: #396 `quest:completed`의 `source`에 `kill` 추가, `quest:alreadyCompleted` 이벤트 신설(`questEvents.ts`)
  - 83→84: #37 `house:invite` 명령, `house:inviteList`·`house:inviteChanged` 이벤트 신설(`houseCommands.ts`·`houseEvents.ts`)

  *언제* 올리는가(호환 불가 변경의 기준과 문서화)는 프로토콜이 커질 때 따로 정한다. 지금까지의 실제 관행은 "`strictObject` variant에 필드가 늘거나(optional 포함 — 구버전 클라가 모르는 키를 거부한다) variant가 신설되면 올린다"이다.
- **한글 자유 텍스트 파서 없음** — E3-4가 자유채팅 입력을 `ChannelPort`로 넘기는 seam을 더했다([`freechat-permission-seam.md`](freechat-permission-seam.md)). 라이브 월드 foundation이 실제 방 채널 어댑터를 연결해, 같은 방 안 전파는 동작한다([`live-world-foundation.md`](live-world-foundation.md)). 나머지는 다른 토픽이 맡는다.
  - 전서버 방송(잡담·환호)과 외침 1홉 인접 전파는 #37이 붙였다(위 `chat:global`·`chat:yellEchoed`). 구독 필터는 수신 거부 필드로 대신한다.
  - 동사-후치 자유 텍스트 파서: 자유 모드 UI 토픽(구조화 명령은 클라가 이미 분리해 보냄)
  - 클라이언트 UI: 프론트엔드 토픽

## Decisions

| Decision | Rationale |
|---|---|
| 채팅 본문 정규화 vs 거부: 서버 인바운드에서 정규화한다(제어문자 구간 공백 치환·서식 문자 제거) (#237) | 원본은 한 줄 입력이라 줄바꿈이 발화를 가르지 않았다. 거부는 붙여넣기 같은 정상 입력을 통째로 버린다 |
| 정규화 위치: 서버 핸들러(신뢰 경계)에서 하고 아웃바운드 `chat:said.text` refine으로 고정한다 (#237) | 클라이언트만 막으면 다른 클라이언트·수정된 클라이언트가 그대로 보낸다. 아웃바운드 refine은 서버 보장을 계약으로 고정한다 |
| 표시 분리: 웹 로그가 화자 이름을 별도 요소로 렌더한다 (#237) | 정규화만으로는 본문 앞 `[말] 나래:` 흉내를 막지 못한다. 시각 구분이 남은 사칭 수단을 줄인다 |
| 이름 상한 값: 40자(생성 경로 현행값) (#237) | 원본 12바이트로 줄이면 기존 캐릭터를 깨뜨릴 수 있다. 와이어 상한은 이미 강제되는 값과 같아야 strict 파싱이 정상 프레임을 버리지 않는다 |
| 상한 적용 범위: 캐릭터 이름(생성·영속·`chat:said.speakerName`)만 (#237) | 몬스터·아이템 이름 필드는 데이터 출처가 달라(80바이트 원본 필드) 이번 위협과 무관하다 |
| 프로토콜: 35 → 36 (#237, #202가 먼저 35를 씀) | `chat:said`의 아웃바운드 계약이 좁아진다 |
| 양방향 서식 문자 지정: 낱개 나열 대신 `\p{Bidi_Control}`을 쓴다 (#296) | ALM(`U+061C`)처럼 빠지기 쉬운 문자까지 유니코드 속성 하나로 덮는다 |
| 보이지 않는 문자 범위: `\p{Cf}` 전체가 아니라 목록으로 지정한다 (#296) | `\p{Cf}`에는 아랍 숫자 기호(`U+0600`) 같은 표시용 서식 문자와 ZWNJ·ZWJ가 들어 있어 통째로 막으면 정상 입력이 깨진다 |
| ZWNJ·ZWJ: 본문에서는 남기고 빈 판정에서만 보이지 않는 문자로 센다. 이름에서는 금지한다 (#296) | 지우면 결합 이모지·문자 결합이 깨진다. 빈 줄 문제는 빈 판정이 막고, 사칭 위험은 이름 쪽 금지가 막는다 |
| 한글 채움 문자: `U+3164`·`U+FFA0`·`U+115F`·`U+1160`을 본문·이름 모두에서 금지한다 (#296) | 단독으로 보이지 않는다. 포트는 완성형 한글을 쓰므로 옛 한글 조합에 쓰이는 `U+115F`·`U+1160`을 막아도 정상 입력이 깨지지 않는다 |
| 이름 규칙 위치: `chatText.ts`에 `containsForbiddenNameChars` 하나를 두고 생성 검증·`speakerName` refine이 공유한다 (#296) | 금지 문자 단일 출처를 유지하고 교차 테스트로 두 경로의 일치를 강제한다 |
| 영속 스키마: 이름 금지 문자 refine을 걸지 않는다 (#296) | 저장 데이터를 점검하기 전에 읽기 거부를 늘리지 않는다. 새 이름은 생성 경로가 막고, 기존 이름은 운영 배포 전 점검이 확인한다 |
| 저장 데이터 점검: 시드 가드 테스트로 대신하고 운영 DB 조회는 하지 않는다 (#296) | 운영 배포(#208·#209) 전이라 지킬 실데이터가 없다. CI에 MongoDB 접근을 들이지 않는다 |
| 이름은 거부, 본문·`target`은 정규화 (#296) | 사용자가 고른 이름을 몰래 바꾸지 않는다. 본문·대상은 붙여넣기 같은 정상 입력을 통째로 버리지 않으려고 정규화한다 |
| 프로토콜: 36 → 37 (#296) | 필드 형태는 그대로지만 `chat:said`의 `text` 금지 집합이 넓어지고 `speakerName`·`target`에 refine이 생겨 아웃바운드 계약이 좁아진다 |
| 프로토콜: 37 → 38 (#202 봐, #296이 먼저 37을 씀) | `info:query`·`info:result` action `look`과 `info:observed` variant가 늘어난다 |
| 프로토콜: 38 → 39 (#202 누구·사용자검색, #296·봐가 먼저 37·38을 씀) | `info:query`·`info:result` 판별 유니온에 action `who`·`whois`가 늘어난다 |
| 프로토콜: 39 → 40 (#199 이동 등반 낙상, #296·봐·누구가 먼저 37~39를 씀) | `world:fell`·`world:fellObserved` variant가 늘어난다 |
| 프로토콜: 45 → 46 (#206 계정·환경 명령) | `session:quit`·`character:save` 명령, `session:farewell`·`character:saved`·`character:optionSet` 이벤트, 설정 키 확장과 `character:options.familyRecall` 필수 필드를 모르는 클라이언트를 핸드셰이크에서 막는다. 병행 토픽과 겹치면 나중에 병합하는 쪽이 develop + 1로 다시 번호를 매긴다 |
| 프로토콜: 46 → 47 (#37 채팅 채널과 이야기) | 채팅 명령·이벤트 variant와 `chat:said` 채널 열거, 설정 키, `character:options` 필수 필드를 모르는 클라이언트를 핸드셰이크에서 막는다. 병행 토픽과 겹치면 나중에 병합하는 쪽이 develop + 1로 다시 번호를 매긴다 |
| 프로토콜: 47 → 48 (#206 직업 자기 강화 기술) | `skill:selfBuff` 명령과 `skill:selfBuff*` 이벤트 variant를 모르는 클라이언트를 핸드셰이크에서 막는다. 병행 토픽 chat-channels-and-tell이 먼저 47을 써서 develop + 1로 다시 매겼다 |
| 프로토콜: 48 → 49 (#37 감정표현과 전 서버 공지) | `chat:emote` 삭제, `chat:action` 명령, `chat:acted`·`chat:notice` 이벤트 variant와 `chat:said` 채널 축소를 모르는 클라이언트를 핸드셰이크에서 막는다. 병행 토픽 class-self-buff-skills가 먼저 48을 써서 develop + 1로 다시 매겼다 |
| 끝의 게이트: 방 안 몬스터와 전투 중이고 `now < nextAttackAt + 20`이면 남은 초(올림)로 대기 문구를 낸다 (#206) | 원본 c5:1085-1091 그대로다. `nextAttackAt`이 원본 `LT(LT_ATTCK)`에 해당한다 |
| 끝의 종결: 핸들러는 `[session:farewell]`만 돌려주고 plugin이 송신 뒤 `resolveDisconnect(binding, 'quit')`로 grace 없이 끝낸다 (#206) | 종결의 단일 수렴점과 저장·점유 해제 어댑터를 그대로 쓰고 plugin 변경을 두 줄로 줄인다. 송신 뒤 종결이라 farewell이 close보다 먼저 간다 |
| 저장: 전투상태 hp·mp를 얹은 라이브 문서를 register·마킹하고 `saveNow`(동기 쓰기)를 쓰지 않는다 (#206) | 동기 쓰기는 수락 대기 엔트리를 막지 못하는 틈이 있다. 원본도 실패 때 같은 문구를 내므로 관찰 결과가 같다 |
| 설정 무인자·미지정 키는 서버가 목록만 돌려주고, 해제 무인자·미지정 키는 클라이언트가 원문으로 로컬 거부한다 (#206) | 원본 분기 그대로다. 해제의 두 문구는 상태를 보지 않는 고정 문구다 |
| 패거리귀환: optional `familyRecall`, 패거리원일 때만 켜고 해체 때 끄지 않는다. 귀환 목적지는 `3300 + (family?.id ?? 0)`, "이미 광장" 판정이 먼저다 (#206) | 원본 PFRTUN(58)·c1:782-815 순서다. 원본은 해체 때 PFAMIL만 끈다 |
| 수동공격: 설정·해제 모두 원문만 내고 상태를 남기지 않는다 (#206) | 원본에서 PNOAAT를 읽는 곳이 주석 처리돼 효과가 없다 |
| 나머지 설정 키와 설정 도움말 줄은 이식하지 않는다 (#206) | 소비자가 없거나 웹 UI가 대체했다. 효과 없는 원문은 사용자를 속인다 |
| 암호·목매달기: 와이어 없이 클라이언트가 계정·캐릭터 선택 화면 안내 문구로 로컬 거부한다 (#206) | 게임 비밀번호가 없고, 게임 안 삭제 대화는 FSM 전이를 새로 만들어야 한다 |
| 계정 와이어·표시는 `accountCommands.ts`·`accountEvents.ts`·`describeAccountEvent.ts`에 두고 원래 파일에는 union 등록만 남긴다 (#206) | `events.ts`·`commands.ts`·`describeEvent.ts`가 800줄 상한에 가깝다 |
| 이벤트 정의는 이벤트 이름의 영역별 파일에 두고 `events.ts`에는 합집합 등록과 재수출만 둔다. 예외로 `character:stats`는 `progressEvents.ts`에 둔다 (#396) | `events.ts`가 800줄 상한에 닿으면 이벤트를 더할 수 없다. 기존 영역별 파일과 같은 기준이라 찾기 쉽고, `character:stats`는 `progress:trained`와 능력치 튜플 `wireStatsSchema`를 함께 쓴다 |
| 초기 이벤트는 합집합에 스키마 이름을 한 줄씩 등록하고 묶음 튜플을 만들지 않는다 (#396) | 합집합 순서를 그대로 둘 수 있고 여유 줄이 충분하다 |
| 새 영역별 파일의 스키마는 배럴에 노출하지 않고, 소비처는 배럴이나 `events.ts`를 쓴다 (#396) | 공개 이름을 유지해 변경을 `protocol/` 폴더 안으로 묶는다 |
| `commands.ts`는 나누지 않는다. 명령을 더하는 토픽이 같은 방법으로 나눈다 (#396) | 먼저 막히는 곳은 이벤트 파일이다 |
| 줄임말·줄은 하위 토픽으로 나눈다 (#206) | 영속 필드·확장 엔진·연쇄 실행을 함께 정해야 하고 다른 동사와 공유하는 코드가 거의 없다. 하위 토픽 command-aliases가 v50에서 이식했다([`command-aliases.md`](command-aliases.md)) |
| 전역 채널 명령: 새 명령 `chat:global{channel}`로 받고 `chat:message.channel`에서 `broadcast`를 뺀다 (#37) | 전역 채널은 게이트·비용·응답(거부·stats)이 있어 fire-and-forget인 `ChannelPort`와 성격이 다르다. 옛 경로를 남기면 게이트 없는 우회로가 된다. `chat:said`는 그대로 써서 표시·가림 계약을 하나로 둔다 |
| 전역 fan-out 위치: `ChannelPort`를 거치지 않고 `ws/globalChatBroadcast.ts`가 `liveRegistry.list()` + `sendToCharacter`로 보낸다 (#37) | 방 어댑터는 방 점유자 집합이 단위다. 전역은 접속자 전원이 단위이고 수신 필터가 다르다. `sendToCharacter`가 미등록·정리된 소켓을 건너뛰므로 link-dead 처리가 따로 필요 없다 |
| 비용 곡선과 hp: `dc_table`·초인 가중·SUB_DM 면제를 그대로 이식하고, hp는 전투상태 권위값에서 빼고 `commitRefreshedCharacter`로 확정한다 (#37) | 콘텐츠다. 세션 중 hp 권위가 전투상태라 문서만 고치면 다음 되쓰기가 덮는다. 차감 뒤 hp ≥ 1이라 사망 경로가 없다 |
| 일일한도: 판정하지 않고 `CHANNEL_METADATA`의 `dailyLimit: 10` 선언도 지운다 (#37) | 원본은 PBRSND 보유자에게만 걸고 PBRSND를 켜는 게임 경로가 없다. 기준 시각 `all_broad_time`은 전역 공지를 들일 때 다시 봤고 계속 판정하지 않는다([`social-chat.md`](social-chat.md), v49) |
| 비용 기준 시각: 세션 연결 단위 `lastGlobalAt`(잡담·환호 공유, 처음은 null → 비용 2) (#37) | 원본 `broad_time[fd]`는 fd 배열이고 두 함수가 공유한다. 재접속하면 새 fd라 초기화된다 |
| 외침 인접 전파: 출구의 목적 방을 중복 없이 모으고 현재 방을 뺀다. 닫힌 문도 포함하고 본문은 동사를 뗀 텍스트다 (#37) | 1홉 익명 전파는 콘텐츠다. 중복 송신·되돌이 출구·동사 섞임은 원본 구현 결함이다. 문 상태를 보지 않는 것은 원본 규칙이다 |
| 표현: `chat:message{channel: 'pose'}`로 방 채널을 타고 가림·은신 해제는 말과 같다 (#37) | 원본 `emote`는 방 방송 하나다. 기존 방 채널 seam을 쓰면 투명 가림이 그대로 적용된다. 감정표현은 `chat:action`(v49)이라 섞지 않는다 |
| 표시와 가림: `chat:said`는 `화자: 본문` 행으로 그리고 채널은 분류 이름(말·외침·표현·잡담·환호)으로 보인다. 전역 채널은 가리지 않고, `chat:told`는 발신자가 대상에게 투명이면 이름을 null로 보내 "누군가"로 그린다 (#37) | 화자를 본문과 다른 요소로 그리는 규칙(#237)을 지킨다. 원본 잡담은 `%s`라 가림이 없고(c4:550), 이야기 수신 문구는 `%M`이라 가림이 있다(c4:466) |
| 접속 단위 상태: 거부 목록·대답 상대·마지막 전역 발화 시각을 `WeakMap<ConnectionContext, …>`에 두고 `resolveConnection(characterId)`로 찾는다 (#37) | 원본 세 값은 접속 구조체·fd 배열에 있어 접속이 끝나면 사라진다. 연결 객체에 묶으면 종료 훅 없이 수명이 맞고, 저장 대상이 되지 않는다 |
| 운영자 도청: 이식하지 않는다 (#37) | 수신자 조건(PEAVES)을 켜는 설정이 운영자용으로 빠졌고 포트에 운영자 도구가 없다 |
| 수신 거부 저장: 캐릭터 문서 optional `noTells`·`noBroadcast`·`noCheer`, 키 부재 = 꺼짐 (#37) | 원본 비트는 플레이어 파일에 저장된다. 비트 의미(켜면 안 들음)를 이름에 그대로 둔다 |
| 설정·해제 의미: 설정은 토글, 해제는 끄기. 해제 키는 이야기·잡담 듣기거부 둘뿐이고 환호 해제는 미지정 키다 (#37) | 원본 c5:926-935·993-996·1045-1048·1062 그대로다 |
| 채팅 와이어·표시는 `chatCommands.ts`·`chatEvents.ts`·`describeChatEvent.ts`에 두고 원래 파일에는 union 등록·재노출·위임만 남긴다 (#37) | 상한 근접 파일에 새 스키마를 넣지 않는다(#206 선례) |
| 이야기 대상 찾기: 완전 일치(ASCII 대소문자 무시) 우선, 없으면 라이브 등록 순서의 마지막 접두 일치. class < DM 발신자에게서 `dmInvisible` 대상을 뺀다 (#37) | 원본 c4:409-420의 fd 순서를 등록 순서로 옮긴다. 대상·주문명 규칙과 다른 세 번째 규칙이라 따로 둔다 |
| 이야기·대답의 송신 실패: 예외를 격리하고 발신자에게 알리지 않는다 (#332) | 전역 채널·그룹말과 같다. 연결이 막 끊긴 상대는 전부터 송신만 사라졌다 |
| 송신이 예외로 끝나면 대상의 `replyTo`를 바꾸지 않는다: 보낸 다음에 바꾼다 (#332) | 예외로 받지 못한 이야기에 대답하게 되지 않는다. 닫히는 소켓처럼 예외 없이 버려지는 송신은 구분하지 않는다 |
| 거부 목록 문구: 이야기·대답 모두 "%s님은 이야기 거부중입니다."를 쓴다 (#37) | 원본 이야기만 영문 "%s is ignoring you."이고 같은 규칙의 대답은 한글이다. 같은 판정은 같은 문구로 낸다 |
| 에코 문구: 발신자 확인은 `당신은 X에게 "…"라고 이야기합니다.`로 고정한다 (#37) | 새 캐릭터는 PLECHO를 켠 채 만들어지고 포트는 반향 설정을 이식하지 않는다 |
| 빈 본문·침묵: 방 채팅도 `error{rule_rejected}` 원문으로 돌려준다 (#37) | 원본은 모든 갈래에 문구가 있고, 침묵은 상태 효과라 사용자가 이유를 알아야 한다 |
| 자유 텍스트 원문 전달: 채팅 동사는 토크나이저를 거치지 않고 동사 앞 원문을 넘긴다. 얘기·이야기는 첫 공백으로 대상과 본문을 나누고, 상한 초과는 자르지 않고 로컬 거부한다 (#37) | 원본은 본문을 `fullstr`에서 읽어 소문자화·절단을 받지 않는다. 절단은 의도와 다른 말을 남에게 전하므로 거부가 안전하고, 서버 스키마 상한과 같아 기준이 일치한다 |
| 이름 금지 집합 확장: Default_Ignorable 전체와 점자 빈칸(`U+2800`), 짝 없는 서로게이트를 더한다 (#304·#384) | 보이지 않는 문자는 겉보기가 같은 이름을 만들어 사칭에 쓰인다. `U+2800`은 Default_Ignorable도 공백도 아니지만 빈칸으로 그려진다. 짝 없는 서로게이트는 사이의 금지 문자를 지울 때 붙어 새 금지 문자가 된다 |
| Default_Ignorable 지정: 유니코드 속성 대신 17개 범위를 열거하고 드리프트 테스트로 속성과 대조한다 (#304) | 브라우저와 Node의 유니코드 버전이 다르면 속성 판정이 갈려 입력란을 통과한 이름을 서버가 거부할 수 있다. `\p{Bidi_Control}`은 고정 집합이라 그대로 둔다 |
| 비 ASCII 공백(`U+3000` 등): 이름에서 금지하지 않고 빈 판정에서 공백으로 센다 (#304) | `trim`·`\s`가 이미 공백으로 처리한다. `U+3000`은 원본 문자 집합(KS X 1001)에도 있고, 이름 안쪽 공백은 이미 허용한다 |
| 본문: 제거 대상·금지 집합은 그대로 두고 빈 판정만 Default_Ignorable 전체와 `U+2800`으로 넓힌다 (#304) | 변이 선택자·ZWJ·태그 문자는 정상 이모지에 쓰여 지우면 깨진다. 남은 위험은 보이는 글자가 없는 빈 줄이고 빈 판정이 막는다 |
| 저장된 캐릭터 이름: 마이그레이션이나 송출 때 재검증을 두지 않는다 (#304). 우편·메모의 보낸이, 게시판의 올린이, 패거리 목록의 두목 이름은 송출 때 정리한다 | 운영 배포 전이라 실데이터가 없다. 저장 이름을 거부할지 정규화할지는 운영 배포 절차와 함께 정한다. 그 전까지는 새 집합에 걸리는 이름이 저장돼 있으면 그 이름을 실은 프레임을 클라이언트가 버린다 |
| 월드 데이터 이름: `worldNames.forbidden.test.ts`가 제어문자를 포함한 이름 금지 문자 0건을 고정한다 (#304·#388) | 원본 이름의 백스페이스와 색 코드는 변환기가 푼다([`creature-spawn.md`](creature-spawn.md) §원본 글 정리). 제어문자가 든 이름이 데이터에 다시 들어오면 그 생물이 대상·살해자인 `chat:acted`·`chat:notice`가 본문 금지 문자 규칙에 걸려 받는 쪽에서 버려진다 |
| 제련 이름: 이름 금지 집합이 아니라 본문 금지 집합을 쓴다 (#304) | 물건 이름은 사람을 가리는 판정에 쓰이지 않아 사칭 경로가 없다 |
| 프로토콜: 67 → 68 (#304·#378·#384) | 이름 refine과 `item:rename` 이름은 좁아지고 `alias:table` 이름은 넓어져, 구버전과 섞이면 프레임 거부가 생긴다 |
| 거의 보이지 않는 문자: 글자 모양이 없거나 거의 없는 문자만 이름 금지 집합에 더하고, 점자 빈칸처럼 본문에서는 빈 판정에만 쓴다 (#392) | 이 문자로도 겉보기가 같은 이름이나 빈 말을 만들 수 있다. 아랍 숫자 기호(`U+0600` 등)는 서식 문자로 분류되지만 화면에 보이므로 막지 않는다 |
| 프로토콜: 80 → 81 (#392) | 이름 refine과 `memo:delivered.sender`는 좁아지고 `alias:delete` 이름은 넓어져, 구버전과 섞이면 프레임 거부가 생긴다 |
| 프로토콜: 81 → 82 (#304) | 이름 refine이 `U+16FE4`만큼 좁아져 구버전과 섞이면 프레임 거부가 생긴다 |
| 상관 키 상한: 64자 (#338) | 개체 id 상한과 같다. UUID(36자)와 ObjectId hex(24자)가 넉넉히 든다 |
| 상한을 넘는 상관 키: 잘라 싣지 않고 뺀다 (#338) | 잘린 키는 보낸 쪽의 어떤 요청과도 맞지 않는다 |
| 상관 키의 빈 문자열: 모든 명령이 받는다 (#338) | 라우터와 `makeErrorEvent`가 빈 문자열을 유효한 키로 다룬다. 칭호·묘사 명령 네 개만 `commandIdSchema`를 써서 거부하던 것을 공통 스키마로 맞췄다. 당시 계획에는 없던 변경이다 |
| 프로토콜: 상관 키 상한으로는 올리지 않는다 (#338) | 클라이언트가 `id`를 보내지 않아 옛 클라이언트와 새 서버가 섞여도 거부되는 프레임이 없고, 이벤트의 모양도 그대로다 |
