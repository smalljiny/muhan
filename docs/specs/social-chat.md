# 소셜 채팅 — 감정표현과 전 서버 공지 (E7 토픽 2)

> 에픽 #37 "E7: 소셜·채널"의 두 번째 토픽이 만든 기준 문서다. 원본 `action` 명령(감정표현 동사 40개)과 포트에 이미 있는 기능이 원본에서 내는 전 서버 공지(입장·퇴장·사망·레벨 상승·초인 승급)를 다룬다. 와이어는 `chat:action`(명령), `chat:acted`·`chat:notice`(이벤트)다. 현재 프로토콜 번호는 [`transport-protocol.md`](transport-protocol.md)에만 적는다. 첫 토픽(방·전역 채팅과 이야기)은 [`freechat-permission-seam.md`](freechat-permission-seam.md), [`protocol-commands.md`](protocol-commands.md)·[`protocol-events.md`](protocol-events.md)가 담당한다.

## 개요

E7은 네 토픽으로 나뉜다. 이 문서가 받는 범위는 2번이다.

| 순서 | 토픽 | 상태 |
|---|---|---|
| 1 | `chat-channels-and-tell` | 병합(PR #331, v47) |
| 2 | `social-actions-and-world-notices` (이 문서) | 감정표현 + 전역 공지 + 일일한도 재검토 |
| 3 | `mail-and-boards` | 후속 |
| 4 | `family-marriage-follow` | 결혼·이혼 공지는 `chat:notice` kind `married`·`divorced`로 더했다([`marriage.md`](marriage.md)). 패거리 가입·탈퇴 공지는 `familyJoined`·`familyLeft`로 더했다([`family-guild.md`](family-guild.md)). 선전포고와 문주 사망 공지는 `warDeclared`·`warCancelled`·`warAccepted`·`warLost`로 더했다. 운영자 공지는 `announcement`로 더했다([`admin-commands.md`](admin-commands.md)) |

이 토픽 안에는 두 묶음이 있고 서로의 코드를 쓰지 않는다. 한 PR로 낸 이유는 와이어 번호를 한 번만 올리고 같은 진입 문서와 표시 파일을 공유하기 때문이다.

- **2a 감정표현**: 공유 동사 표·와이어(`chat:action`·`chat:acted`), 서버 판정, 클라이언트 입력·문구.
- **2b 전역 공지**: `chat:notice`와 다섯 송신 지점, 일일한도 재검토 결론.

되돌리면 `chat:emote`·`chat:said{channel:'emote'}`가 돌아오고 공지가 사라진다. 다른 기능은 이 토픽의 새 파일을 쓰지 않는다.

## 감정표현

### 와이어 요약

- `chat:action{action, target?, ordinal?, text?, id?}` — `action`은 40개 정규 동사 enum이다. `target`은 서버가 방에서 해석할 질의일 뿐 표시에 쓰지 않는다. `ordinal`은 같은 이름 중 몇 번째(1 이상, `target` 없으면 금지)이고 `text`는 동사 앞 원문 전체(부사 원문)다.
- `chat:acted{action, perspective, actorCharacterId, actorName, target?, modifier?}` — 수신자마다 다른 시점(`actor`·`target`·`observer`)으로 보낸다. 자세한 필드는 §와이어.
- 옛 `chat:emote`는 삭제했다. `chat:said.channel`·`ChannelDeliveryContext.channel`·`CHANNEL_METADATA`에서도 `emote`를 뺐다.

### 동사 표

원본 `global.c`의 `보아`(:251)와 `감정표현`~`껴안아`(:390-428) 40개 항목이 모두 `action`(action.c:43-276)이다. 별칭 다섯 쌍을 묶으면 35갈래다. 동사 목록·갈래·대상 갈래 여부는 shared `protocol/socialActions.ts`에 데이터로 있고 문구는 서버가 갖지 않는다.

| 항목 | 내용 |
|---|---|
| 정규 동사 40개 | `SOCIAL_ACTION_VERBS`(원본 순서, 클라이언트 `oracleVerbTable.ts`의 `handler: 'action'` 항목과 같은 집합·순서) |
| 별칭 다섯 쌍 | `응`→`끄덕`, `감사`→`감`, `담배`→`흡연`, `잘가`→`바이`, `껴안아`→`안아`(`SOCIAL_ACTION_GROUP`) |
| 대상 갈래가 있는 32갈래 | `TARGETED_GROUPS` |
| 대상 갈래가 없는 3갈래 | `감정표현`·`생각`·`부끄러`. `부끄러`는 대상을 찾아도 무대상 문구로 낸다 |
| 부사를 쓰지 않는 갈래 | `NO_MODIFIER_GROUPS` = `감정표현` |
| 부사에서 대상 단어를 떼지 않는 갈래 | `NEVER_TARGET_GROUPS` = `생각`. 대상은 해석하지만 대상 문구가 없어(`TARGETED_GROUPS` 밖) 결과는 무대상이다 |

시점별 문구(행위자·대상·관찰자, 기본 부사, 조사 코드)는 client `components/socialActionPhrases.ts`에 원문을 옮겨 적은 데이터로 있고 `describeSocialEvent.ts`가 그린다.

### 판정 흐름

서버 핸들러는 `ws/handlers/socialAction.ts`, 순수 판정은 `chat/socialAction.ts`다. 원본 `action`(action.c:58-103) 순서를 따른다.

1. **은신 해제** — 거부보다 먼저 푼다(침묵이어도 푼다).
2. **침묵(PSILNC)** — `error{rule_rejected, "한마디도 할수 없습니다!"}`(`id` 반향). 클래스 예외는 없다.
3. **행위자 방·이름 해석** — 하나라도 없으면 아무것도 보내지 않는다.
4. **대상 해석** — `target`이 있으면 방 몬스터 → 방 플레이어 순으로 행위자 시야·서수로 해석한다(기존 `resolveRoomCreature`·`resolveRoomPlayer`). 해석 실패와 자기 자신 지목은 거부가 아니라 "대상 없음"이다. 자기 자신을 지목하면 대상 단어까지 부사가 된다(원문 전체가 부사).
5. **부사** — `resolveModifier`. 대상을 찾았고 갈래가 `생각`이 아니면 `text`의 첫 단어(대상) 뒤를, 아니면 `text` 전체를 `normalizeChatText`로 정규화해 쓴다. 비면 부사 없음(클라이언트가 갈래의 기본 부사를 쓴다). `감정표현`은 항상 부사가 없다. 서수 숫자는 첫 단어 뒤에 있으므로 부사에 남는다(`고블린 2 웃어` → 부사 `2`).
6. **갈래** — 대상을 찾았고 `TARGETED_GROUPS`에 속하면 대상 갈래, 아니면 무대상 갈래다.
7. **송신** — `sendToRoom(room, 수신자별 빌더)`. `ChannelPort`를 거치지 않는다(수신자마다 시점이 달라 방 어댑터의 "같은 이벤트를 방 전원에게" 모델과 맞지 않는다).
8. 반환 없음(fire-and-forget).

핸들러 deps는 시전 deps의 부분집합 `Pick<CastHandlerDeps, 'resolveRoom' | 'resolveRoomCreature' | 'resolveRoomPlayer' | 'resolveActorFlags' | 'resolveCharacterName' | 'sendToRoom' | 'releaseStealth' | 'logger'>`다. `logger`는 가림 판정 실패 로그용이다. 라우터의 `deps.cast` 블록에서 `createSocialActionHandler(deps.cast)`로 등록한다. `SocialChatDeps`(소셜 채팅 묶음)는 은신 해제 헬퍼를 싣지 않는 것이 계약이라 넓히지 않았다.

### 시점·수신자·가림

- **수신자**: 행위자 방 점유자 전원(행위자 포함)이다. 시야·어둠·은신·듣기거부를 보지 않는다(원본 `broadcast_rom`·`broadcast_rom2`). 몬스터 대상은 점유자가 아니라 받지 않는다.
- **시점**: 행위자 본인 `actor`, 플레이어 대상 본인 `target`, 나머지 `observer`. 무대상 갈래면 `target` 키를 싣지 않고 대상 본인도 `observer`다(원본 `broadcast_rom`).
- **이름 가림**: `buildActedEvent(input, recipientId, deps)`가 수신자마다 계산한다. 수신자 flags 조회를 `deps.resolveActorFlags`로 주입받는다. 행위자가 수신자에게 투명(PINVIS이고 수신자에게 PDINVI 없음)이면 `actorCharacterId`·`actorName`을 둘 다 null로 싣는다. 플레이어 대상 이름도 같은 규칙이다(행위자는 지목에 성공했으므로 행위자에게는 늘 보인다). 몬스터 대상 이름은 가리지 않는다. 투명 후보가 없으면 수신자 flags를 읽지 않고, 조회가 던지면 후보를 모두 가린다(fail-closed).
- **대상 이름**: 서버가 방에서 해석한 표시 이름만 싣는다. 자유 문자열 `target`이 그대로 퍼지던 사칭 경로(`chat:emote.target`)가 사라졌다.

### 클라이언트

- `interpretSocialAction(verb, parsed, head)`가 동사 앞 원문(`head`)을 `text`로, 첫 인자 단어·서수를 `target`·`ordinal`로 보낸다. 서수 1은 생략한다. 대상 단어가 상한(`CHAT_TARGET_MAX`)을 넘거나 서수가 1 미만이면 `target`·`ordinal`을 함께 뺀다(어떤 대상과도 맞지 않아 서버 결과가 같다). `text`가 상한을 넘으면 송신하지 않고 "너무 깁니다."로 로컬 거부한다.
- `resolveVerbEntry(verb)`가 `process_cmd`와 같은 순서·접두 규칙으로 정규 동사를 돌려준다(`웃`을 치면 `웃어`).
- 문구 토큰: `{행이}`는 `<이름>님이`/`누군가가`, `{대}`는 `<이름>님`/`누군가`/몬스터 이름, `{j}`는 `{대}`에 넣은 이름의 받침으로 고른 조사(을/를 또는 과/와), `{s}`는 사용자 부사 + 공백 또는 기본 부사다. 원문 앞뒤 줄바꿈만 버린다.
- 문구 결함(원문 그대로 유지): `아니`·`하이파이브`의 관찰자 문구에 부사가 없다, `설레`의 대상 문구는 `당황` 문구를 복사했다, `당황`의 대상 문구는 띄어쓰기가 다르다. 원문이 대상 이름 뒤에 `을`·`를`을 고정한 `떨어`·`해`·`하품`은 결함으로 남기지 않고 [조사 규칙](transport-shell.md#이름-뒤-조사)대로 고른다.

## 전 서버 공지

`chat:notice{notice}`는 원본의 `broadcast`·`broadcast_all` 공지를 한 이벤트로 보낸다. 바깥은 한 variant이고 종류는 `notice.kind` 판별 union이다(`serverEventSchema`가 `type` 판별 union이라 같은 `type`의 variant를 여러 개 둘 수 없다). 문구는 클라이언트가 그린다(`describeSocialEvent.ts`).

| kind | 필드 | 클라이언트 문구 | 원본 |
|---|---|---|---|
| `arrived` | `name`, `characterClass`(0..12) | `### <직업> <이름>님이 들어오셨습니다.`(`classLabel`) | `player.c:87-90`, `broadcast` |
| `departed` | `name` | `### <이름>님이 나가셨습니다.` | `player.c:326-329`, `broadcast` |
| `died` | `name`, `killer`(`null` \| `{kind:'creature', name}` \| `{kind:'player', name: string \| null}`) | `### 애석하게도 <이름>님이 죽었습니다.` / `… <이름>님이 <처치자>에게 죽었습니다.` | `creature.c:499-506`, `broadcast_all` |
| `levelUp` | `name`, `level`, `levelsGained`(≥ 1) | `### <이름>님이 <레벨>레벨로 올랐습니다!` / `… <레벨>레벨로 <n>단계 올랐습니다!` | `command7.c:640-660`, `broadcast_all` |
| `prestige` | `name` | `### <이름>님께서 초인이 되셨습니다!!` | `command7.c:617-634`, `broadcast_all` |
| `statUpgrade` | `name` | `### <이름>님의 능력치가 향상이 되었습니다!` | `command11.c:1103`, `broadcast_all` |
| `married` | `first`(신청한 사람), `second`(받아들인 사람) | `### <first>님과 <second>님이 결혼을 하였습니다.` | `command11.c:1214`, `broadcast_all` |
| `divorced` | `first`(받아들인 사람), `second`(신청한 사람) | `### <first>님과 <second>님이 이혼을 하였습니다.` | `command11.c:1335-1336`, `broadcast` |
| `familyJoined` | `name`, `family`(패거리 이름) | `### <이름>님이 <패거리>에 가입을 하였습니다.` | `command11.c:642`, `broadcast_all` |
| `familyLeft` | `name`, `family` | `### <이름>님이 <패거리>에서 탈퇴를 하였습니다.` | `command11.c:716`, `broadcast_all` |
| `warDeclared` | `family`(건 패거리), `target`(받은 패거리) | `### <family> 패거리가 <target>에게 선전포고를 합니다.` | `special1.c:178-256`, `broadcast_all` |
| `warCancelled` | `family` | `### <family> 패거리에서 선전포고를 취소합니다.` | `special1.c:178-256`, `broadcast` |
| `warAccepted` | `family` | `### <family> 패거리에서 선전포고를 받아들였습니다.` | `special1.c:178-256`, `broadcast` |
| `warLost` | `family` | `### [<family>] 패거리의 문주가 죽었습니다.` / `### [<family>] 패거리는 전쟁에서 패했습니다.` (두 줄) | `creature.c:405-517`, `broadcast_all` |
| `announcement` | `text` | `### <내용>` | `dm4.c:164`, `broadcast_all` |

처치자는 원본 `%1m`이라 플레이어여도 "님"이 없고, 수신자에게 가려지면 `누군가`다. 공지 주인공(입장자·퇴장자·사망자·레벨 상승자) 이름은 가리지 않는다(원본 `%s`).

### 송신 조건과 지점

| 공지 | 송신 지점 | 조건 | 수신자 |
|---|---|---|---|
| 입장 | `ws/worldNoticeWiring.ts`의 `withWorldNotices`가 감싼 `entry.place` | 호출 전 라이브 레지스트리에 없던 캐릭터(새 배치), class < DM(12), `dmInvisible` 아님 | `noBroadcast`가 아닌 라이브 접속자, **입장자 본인 제외** |
| 퇴장 | 감싼 `lifecyclePort.onSessionEnd` | 사유가 `shutdown`이 아님, class < DM(12), `dmInvisible` 아님(입장과 같은 `announcesPresence`), 라이브 엔트리가 있음. 엔트리가 해제되기 전에 이름·class를 읽는다 | `noBroadcast`가 아닌 라이브 접속자, 떠나는 본인 제외 |
| 사망(라운드) | `ws/combatRoundNotifier.ts` 5단계, 사망자마다 부활 알림 앞(`death-notice` 격리 단계) | 사망한 방이 RSUVIV(대련장)가 아님. 처치자는 `report.creature` | 라이브 접속자 전원(사망자·`noBroadcast` 포함) |
| 사망(그 밖) | `ws/playerDeathNotice.ts`의 `notifyPlayerDeath`, 사망 seam 뒤 부활 알림 앞 | RSUVIV가 아님. `killerId`가 있으면 플레이어 처치자(PvP 근접·주문), 없고 `creatureKillerName`이 있으면 몬스터 처치자(대화 주문), 둘 다 없으면 `killer: null`(DoT·등반 낙상) | 라이브 접속자 전원 |
| 레벨·초인 | `ws/handlers/train.ts`가 성공 결과를 확정한 뒤 `deps.announce` | `prestige === 'caretaker'`면 `prestige`, 아니면 `levelsGained >= 1`이면 `levelUp`, 나머지는 없음 | 라이브 접속자 전원 중 수련자 본인 제외, 본인은 응답 끝에서 받는다 |
| 향상 | `ws/handlers/statUpgrade.ts`가 구입 결과를 확정한 뒤 `deps.announce` | 구입 성공 | 라이브 접속자 전원 중 본인 제외, 본인은 응답 첫 이벤트로 받는다 |
| 패거리 가입·탈퇴 | `ws/handlers/familyCommand.ts`의 `announceFamily` | 가입허가·탈퇴를 확정한 뒤 | 라이브 접속자 전원(본인·`noBroadcast` 포함) |
| 선전포고 | `ws/handlers/familyWar.ts` | 선포, 취소, 수락으로 상태를 바꾼 뒤 | 선포는 라이브 접속자 전원. 취소와 수락은 `noBroadcast`가 아닌 접속자와, `noBroadcast`여도 명령을 친 본인 |
| 패전 | `ws/familyWarDeath.ts`의 `settleWarDefeat`. 사망 공지 바로 뒤 | 죽은 사람이 전쟁 중인 패거리의 두목. 원인과 대련장인지는 보지 않는다 | 라이브 접속자 전원 |
| 운영자 공지 | `ws/handlers/admin.ts`의 `broadcast` | 역할이 `dm` 이상이고 정리한 글이 비지 않음([`admin-commands.md`](admin-commands.md)) | 라이브 접속자 전원(보낸 사람·`noBroadcast` 포함) |

- fan-out은 `ws/worldNotice.ts`의 `broadcastWorldNotice`다. `liveRegistry.list()`를 돌며 `noBroadcast` 필터(`refuseNoBroadcast`)와 `exclude`를 적용하고 수신자마다 `isolateCall`로 예외를 격리한다. 던지지 않는다.
- 입장·퇴장·이혼·선전포고의 취소와 수락은 잡담듣기 거부(`noBroadcast`)를 따르고(원본 `broadcast`의 PNOBRD), 사망·레벨·초인·향상·결혼·패거리 가입·탈퇴·선포·패전·운영자 공지는 거르지 않는다(원본 `broadcast_all`).
- **입장 공지가 입장자 본인에게 가지 않는 이유**: FSM은 `place`를 `session:entered` emit보다 앞에서 부른다. 본인에게 보내면 본인 소켓의 첫 프레임이 `chat:notice`가 되어 진입 이벤트 순서(`session:* → world:room → inventory:snapshot → character:spells → character:stats`) 계약이 깨진다.
- **수련 공지는 본인을 응답 배열 끝에 붙인다**: 응답은 `progress:trained → character:stats → chat:notice`다. 핸들러 안에서 `sendToCharacter`로 본인에게 직접 보내면 반환 응답보다 먼저 도착해 순서가 뒤집힌다. `announce(notice, actorId)`는 수련자 본인을 뺀 접속자에게 보낸다.
- **rebind 무공지**: link-dead 여유 시간 안의 재연결은 엔트리가 남아 있어 새 배치가 아니고 월드를 떠난 적도 없다. 입장·퇴장 공지가 모두 없다.
- **같은 캐릭터 새 로그인(evict)**: 형제 세션 종결(퇴장 공지) 뒤 새 `place`(입장 공지) 순서로 퇴장 → 입장이 나간다.
- **서버 종료(`shutdown`)**: 모든 소켓을 닫는 중이라 퇴장 공지를 보내지 않는다. 나머지 종결 사유(`quit`·`graceExpired`·`idleTimeout`·`evictedByNewLogin`·`restricted`)는 공지한다.
- **통지기 deps**: `CombatRoundNotifierDeps.liveRegistry`·`PlayerDeathNoticeDeps.liveRegistry`의 `list`는 선택이다. 없으면 사망 공지를 건너뛴다(기존 fake와 `move.ts`·`pvpWiring.ts`·`healthPulseWiring.ts`를 바꾸지 않으려는 선택이고, 프로덕션 조립은 모두 전체 레지스트리를 넘긴다).
- `ws/liveWorldWiring.ts`·`ws/fsm/sessionFsm.ts`·`ws/assembleDeathSeams.ts`·`ws/resolveDisconnect.ts`·`ws/sessionLifecycle.ts`는 바꾸지 않았다. `withWorldNotices`는 입장과 퇴장 공지만 붙이고, 다른 접속 처리와의 순서는 `ws/liveWorldEntryWiring.ts`의 `withEntryWirings`가 정한다.

## 일일한도 재검토

**결론: 공지를 들인 뒤에도 일일한도를 판정하지 않고 서버 전역 시각을 기록하지 않는다(D16).**

원본은 잡담 한도(`dec_daily(DL_BROAD)`)를 PBRSND 보유자(class < SUB_DM)에게만 걸고(`command4.c:516-523`·579-586), 판정 기준 시각 `all_broad_time`(`command4.c:491`)은 잡담이 아니라 공지가 갱신한다. PBRSND(`mtype.h:394`)를 켜는 코드는 전체 소스에 없다(운영자 일반 플래그 명령뿐). `all_broad_time`의 유일한 소비자가 그 판정이라 기록해도 읽는 곳이 없다.

공지는 서버 전역 시각을 기록하지 않는다 — PBRSND 생산자(운영자 플래그 명령)를 이식할 때 위 표의 공지 송신 지점마다 시각을 기록하고 `globalChat.ts` 판정 2를 더한다.

## 와이어

모두 `protocol/chatCommands.ts`·`protocol/chatEvents.ts`·`protocol/socialActions.ts`에 있다. 이벤트는 상태 통지라 `correlationId`를 싣지 않고 거부만 `error{rule_rejected, message, correlationId}`다. 클라이언트 분류표(`transport/errorLifetime.ts`·`components/combatLogFilter.ts`)는 `chat:acted`·`chat:notice`를 둘 다 false(transient 오류 해제 안 함, 전투 탭 대상 아님)로 둔다.

| type | 방향 | 필드 |
|---|---|---|
| `chat:action` | 명령 | `action`(40개 enum), `target?`(1..`CHAT_TARGET_MAX`), `ordinal?`(int ≥ 1, `target` 없으면 거부), `text?`(1..`CHAT_TEXT_MAX`), `id?` |
| `chat:acted` | 이벤트 | `action`, `perspective`(`actor`·`target`·`observer`), `actorCharacterId`·`actorName`(함께 null, `actor` 시점은 null 불가), `target?`(`{kind:'player', name: string\|null}` 또는 `{kind:'creature', name}`), `modifier?` |
| `chat:notice` | 이벤트 | `notice`: `kind`로 갈리는 판별 union(위 표의 종류) |
| `chat:said` | 이벤트 | `channel`에서 `emote` 삭제(`say`·`yell`·`pose`·`broadcast`·`cheer`) |

- 이름 필드에는 `containsForbiddenNameChars`, `modifier`·몬스터 이름에는 `containsForbiddenChatChars` refine을 건다.
- **옛 `chat:emote` 프레임은 `unknown_type`으로 거부된다.** 라우터가 명령 레지스트리 조회를 먼저 하고 레지스트리에 그 type이 없어서다(스키마 단계 `bad_payload`가 아니다). 감정표현 핸들러는 `deps.cast` 블록에서 등록하므로 `deps.cast`가 없으면 `chat:action`도 `unknown_type`이다.
- **이 토픽은 `PROTOCOL_VERSION`을 49로 올렸다.** `chat:emote` 삭제와 `chat:said.channel` 축소가 하위 비호환이기 때문이다. 번호 규칙(D17)은 병합 직전 develop의 `PROTOCOL_VERSION` + 1이다. 병행 토픽 class-self-buff-skills(PR #333, v48)가 먼저 병합되어 이 토픽은 48 → 49로 다시 매겼다. 와이어를 바꾸는 병행 토픽과 겹치면 나중에 병합하는 쪽이 develop을 병합한 뒤 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·이 문서·스키마 테스트 단언을 다시 맞춘다.

## 결정

| # | 결정 | 근거 |
|---|---|---|
| D1 | 동사 목록·갈래는 shared 데이터, 문구는 client에 원문을 옮겨 적은 데이터로 둔다. 서버는 문구를 갖지 않는다 | 서버는 허용 목록·대상 갈래 여부·부사 규칙만 쓴다 |
| D2 | `chat:emote` → `chat:action`·`chat:acted`, `chat:said.channel`에서 `emote` 삭제 | 원본 함수 이름과 맞추고 오라클 handler `emote`(표현 `pose`)와의 이름 겹침을 없앤다 |
| D3 | `target`은 서버가 해석할 질의. 이벤트 대상 이름은 해석된 표시 이름만 싣는다 | 자유 문자열 사칭 경로 제거. 원본도 `find_crt` 성공 뒤에만 `%M`으로 그린다 |
| D4 | 대상은 몬스터 → 플레이어 순, 기존 리졸버 | 지목 가시성·서수 규칙을 새로 만들지 않는다 |
| D5 | 클라이언트가 동사 앞 원문을 `text`로 보내고 서버가 부사를 정한다 | 부사 시작점이 대상 해석 결과에 달려 있다. 대소문자·숫자를 보존한다 |
| D6 | 시점·가림은 서버가 수신자마다 계산하고 `ChannelPort`를 거치지 않는다 | 원본 출력이 수신자별 `%M` 가림이다 |
| D7 | 문구는 원문 그대로(결함 포함), 줄 앞뒤 줄바꿈만 버린다 | 1993년 문구가 콘텐츠다. 결함 수정은 문구 취향 문제라 이 토픽이 정하지 않는다 |
| D8 | 은신 해제 → 침묵 거부 → 해석 → 송신. 대상 해석 실패는 거부가 아니다 | action.c:58-63 |
| D9 | 상한 초과 대상 단어는 대상 생략, 상한 초과 본문은 로컬 거부 | 서버 결과가 같거나(대상) 절단이 의도와 다른 말을 남에게 전하기 때문(본문) |
| D10 | 공지는 `chat:notice` 하나에 `kind` 판별 union, 문구는 클라이언트가 그린다 | 공지마다 이벤트를 두면 분류표·문서가 공지 수만큼 는다. 토픽 4가 kind를 더한다 |
| D11 | 입장·퇴장은 `noBroadcast`를 따르고 사망·레벨·초인·향상은 거르지 않는다 | 원본 `broadcast`·`broadcast_all` |
| D12 | 입장 = 새 배치, 퇴장 = 종결(`shutdown` 제외), rebind 무공지, evict는 퇴장 → 입장 | 원본은 접속 = 월드 진입이고 여유 시간이 없다. 여유 시간 안의 재연결은 월드를 떠난 적이 없다 |
| D13 | 입장·퇴장 훅은 `withWorldNotices(wiring)` 한 지점 | `liveWorldWiring.ts`·`sessionFsm.ts` 등을 바꾸지 않는다 |
| D14 | 사망 공지는 통지 지점 두 곳에서 부활 알림 앞에 보낸다. RSUVIV 방은 공지 안 한다 | 사망 seam은 전송하지 않는다. 원본은 공지를 부활 이동보다 먼저 낸다 |
| D15 | 레벨·초인 공지는 수련 deps의 선택 `announce` | 수련은 포트에 연결돼 있고 원본이 같은 `broadcast_all`로 알린다 |
| D16 | 일일한도·`all_broad_time` 판정하지 않음 | §일일한도 재검토 |
| D17 | `PROTOCOL_VERSION` = 병합 직전 develop + 1, 겹치면 나중 쪽이 다시 매김 | 하위 비호환 변경 |
| D18 | 와이어·판정 상세는 이 문서, `transport-protocol.md`에는 버전·이력·링크만 | `transport-protocol.md`가 상한을 넘어 분할이 별도 작업이다 |
| D19 | 공지 주인공 이름은 가리지 않고 PvP 처치자만 수신자별로 가린다 | 원본 `%s`·`%1m` |
| D20 | 감정표현 수신자는 행위자 방 점유자 전원, 시야·은신·듣기거부를 보지 않는다 | 원본 `broadcast_rom`·`broadcast_rom2` |

계획 단계의 Open Questions 결정도 이 문서가 받는다.

| # | 결정 |
|---|---|
| OQ1 | 무적 전환은 공지하지 않는다. `prestige === 'invincible'`은 `levelsGained: 0`·level 1로 끝나 "올랐다"고 알릴 값이 없다 |
| OQ2 | `resolveRoomPlayer`를 `find_crt`와 같은 규칙으로 쓴다. 차이는 CARETAKER+ PDMINV 플레이어를 빼는지뿐인데 PDMINV를 켜는 명령이 없어 관측되지 않는다 |
| OQ3 | `withWorldNotices`는 스프레드로 `entry.place`·`lifecyclePort`만 바꿔 감싼다(`wrapLiveEntryWithCombat` 선례) |
| OQ4 | 통지기 deps `liveRegistry.list`는 선택이고 없으면 사망 공지를 건너뛴다 |
| OQ5 | 문구 결함은 원문 그대로 유지한다 |
| OQ6 | `assembleDeathSeams.ts` 헤더(:199-202)의 "알려진 차이" 문장은 파일 동결로 그대로 두고 해결은 이 문서·`combat.md`에만 적는다 |
| OQ7 | PvP 처치자 가림 코드는 그대로 둔다. 공격 전 투명 해제 때문에 실제로는 거의 일어나지 않는다 |
| OQ8 | 퇴장 공지가 link-dead 여유 시간(`WS_RECONNECT_GRACE_MS` 기본 30초) 뒤에 나가는 차이를 유지한다 |

## 원본과의 알려진 차이

- **문구 결함 유지**: 위 §클라이언트의 네 종류를 원문 그대로 옮겼다.
- **"(*)" 미표기, PDMINV 가림 없음**: PDINVI 수신자에게 붙이는 "(*)"는 싣지 않는다. PDMINV(DMF) 가림은 포트에 없다(#325, #332).
- **무적 전환 공지 없음**: 원본은 무적 전환 뒤 레벨 상승 루프로 떨어져 "2레벨로 올랐습니다!"를 낸다. 포트는 level 1에서 끝나므로 공지하지 않는다([`progression.md`](progression.md)).
- **퇴장 공지 시점**: 끊김은 link-dead 여유 시간(기본 30초)이 끝난 뒤, `끝`(quit)은 즉시다. 원본은 끊기는 즉시다.
- **입장자 본인 미수신**: 원본은 입장 공지를 입장자 본인도 받는다. 포트는 진입 이벤트 순서 계약 때문에 본인에게 보내지 않는다.
- **퇴장자 본인 제외**: 떠나는 사람은 자기 퇴장 공지를 받지 않는다(원본 `FD_CLR` 선행과 같다).
- **수련 공지 위치**: 수련자 본인은 별도 송신이 아니라 응답 배열 끝에서 받는다.
- **PvP 처치자 가림이 사실상 일어나지 않음**: 공격이 투명을 먼저 풀기 때문이다.
- **DM 투명 캐릭터의 사망·수련 공지**: 입장·퇴장은 DM 투명(`dmInvisible`)을 공지하지 않지만 사망·레벨·초인·향상 공지는 거르지 않는다. 원본 `broadcast_all` 경로를 그대로 따른 것이며(D19), 투명 노출 정책은 #332·#325가 DM 투명 명령과 함께 정한다.
- **사망 공지 범위**: 사망자 본인과 잡담듣기 거부자도 받는다(원본 `broadcast_all`). 대련장(RSUVIV) 사망은 공지하지 않는다.
- **범위 밖**: 자살 신청·문주 사망·DM 공지·서버 종료·낮밤·월드 이벤트 공지, 감정표현 문구 결함 수정, 감정표현 UI(#62), 채널별 스트림은 social-chat-ui.md, `감정표현 도움` 목록.

## 관련 문서

- [`freechat-permission-seam.md`](freechat-permission-seam.md) — 방 채팅 seam. 감정표현 허용 목록 제약이 이 문서로 해결됐다.
- [`transport-protocol.md`](transport-protocol.md) — 프로토콜 번호. 이력은 [`protocol-history.md`](protocol-history.md).
- [`mail.md`](mail.md) — 같은 에픽의 세 번째 토픽(우체국 우편). 접속 알림 배치 기준이 이 문서의 입장 공지와 같다.
- [`monster-talk.md`](monster-talk.md) — 몬스터가 행위자인 사회 행동. 이 문서의 동사·문구 표를 쓴다.
- [`bulletin-boards.md`](bulletin-boards.md) — 세 번째 토픽의 뒤쪽(방 게시판). 방 관찰자 통지가 이 문서의 투명 행위자 규칙을 따른다.
- [`combat.md`](combat.md)·[`items-equipment.md`](items-equipment.md) — 사망 공지, [`progression.md`](progression.md) — 수련 공지, [`session-lifecycle.md`](session-lifecycle.md) — 입장·퇴장 공지, [`character-flags.md`](character-flags.md) — 수신 거부 필드.
- 원본: `legacy/muhan/src/global.c:251,390-428`, `action.c:15-276`, `player.c:87-90,326-329`, `creature.c:29-60,499-506`, `command7.c:606-660`, `io.c:895-940,1002-1043`, `command4.c:491,516-523`.
