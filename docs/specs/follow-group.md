# 추종·그룹 — 따라·내보내·그룹·그룹말 (follow-group)

입력란 `<이름> 따라`·`[<이름>] 내보내`·`그룹`(`무리`)·`<말> 그룹말`(`무리말`·`=`)을 원본 `follow`(`legacy/muhan/src/command4.c:626-718`)·`lose`(`:728-808`)·`group`(`:817-871`)·`gtalk`(`command10.c:244-318`)의 판정 순서와 문구대로 처리하는 기준 문서(#37 토픽 4의 추종·그룹). 추종 관계가 원본에서 영향을 주는 세 지점도 다룬다. 대장이 움직이면 따르는 사람이 따라오고, 접속이 끝나면 관계를 정리하며, 그룹에 속해 있으면 귀환을 거부한다. 관계는 저장하지 않는다(D1).

## 개요

| 구성 요소 | 위치 |
|---|---|
| 원문 문구 표 `GROUP_TEXT` | `packages/shared/src/protocol/groupText.ts` |
| 와이어 명령 `group:follow`·`group:lose`·`group:list`·`group:say` | `packages/shared/src/protocol/groupCommands.ts` |
| 와이어 이벤트 `group:followed`·`group:lost`·`group:members`·`group:said`·`group:notice` | `packages/shared/src/protocol/groupEvents.ts` |
| 라이브 추종 저장소 `createFollowRegistry`·`FollowRegistry` | `packages/server/src/group/followRegistry.ts` |
| 순수 판정 `judgeFollow`·`judgeLose`·`resolveFollowerByName`·`judgeGroupList`·`planGroupSay` | `packages/server/src/group/followRules.ts` |
| 핸들러 `createFollowHandler`·`createLoseHandler` | `packages/server/src/ws/handlers/follow.ts` |
| 핸들러 `createGroupListHandler`·`createGroupSayHandler` | `packages/server/src/ws/handlers/groupTalk.ts` |
| 수신자 시점 이름 `nameSeenBy`·`subjectOf` | `packages/server/src/ws/handlers/groupSubject.ts` |
| 이동 래퍼 `withFollowers(inner, deps)` | `packages/server/src/ws/followMovement.ts` |
| 세션 종료 래퍼 `withFollowGroups(wiring)` | `packages/server/src/ws/followGroupWiring.ts` |
| deps 조립 `assembleGroupDeps` | `packages/server/src/ws/groupDeps.ts` |
| 등록 | `router.ts`의 `group?` 묶음(있을 때만 네 명령 등록과 이동 래핑), `commandRegistryDeps.ts`의 조립, `liveWorldEntryWiring.ts`의 래퍼 |
| 입력란 해석 `interpretGroupCommand`·`interpretGroupSay`·`GROUP_LOCAL_REJECT` | `packages/client/src/commandLine/interpretGroupCommand.ts` |
| 표시 문구 `describeGroupEvent` | `packages/client/src/components/describeGroupEvent.ts` |

**그룹**은 별도 객체가 아니라 "대장 + 대장을 따르는 사람들"이다. 대장이 있으면 (대장, 대장의 목록), 없으면 (나, 내 목록)이고 목록이 비면 그룹이 없다. 한 단계만 보므로 대장의 대장이나 따르는 사람을 다시 따르는 사람은 같은 그룹이 아니다. 목록 순서는 최근에 따른 사람이 먼저다.

## 원본 판정 표

문구 열은 `GROUP_TEXT` 키다(§문구).

### 따라 — `follow`(command4.c:626-718)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| F1 | :642-645 | 인자 없음 | `followNoArgs` |
| F2 | :647 | 은신 해제. 대상 해석 전이라 거부돼도 풀린다 | — |
| F3 | :648-650 | 인자가 정확히 `나`면 자기 자신, 아니면 방 플레이어에서 찾는다(몬스터는 찾지 않는다) | — |
| F4 | :652-655 | 대상 없음 | `followNotHere` |
| F5 | :657-660 | 대상이 자기 자신이고 대장이 없음 | `followSelf` |
| F6 | :662-666 | 대상이 이미 나를 따름. 남성이면 `그`, 아니면 `그녀` | `alreadyFollowingYou` |
| F7 | :668-689 | 대장이 있으면 먼저 떠난다 | 본인 `stoppedFollowing`, 옛 대장 `followerSwitched` |
| F8 | :691-692 | 대상이 자기 자신이면 여기서 끝난다(`나 따라`는 해제만) | — |
| F9 | :694-707 | 새 대장 목록 맨 앞에 넣는다 | — |
| F10 | :709-714 | 결과와 통지 | 본인 `nowFollowing`, 대장 `followStarted`, 방(두 사람 제외) `followObserved` |

같은 대장을 다시 따르면 F7·F9·F10이 모두 일어난다. 전투·실명·대기 판정이 없고, 다른 사람을 따르는 사람도 따를 수 있다.

### 내보내 — `lose`(command4.c:728-808)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| L1 | :738-743 | 인자 없음, 대장 없음 | `loseNotFollowing` |
| L2 | :745-764 | 인자 없음 — 내 대장을 떠난다. 은신을 풀지 않는다 | 본인 `quitFollowing`, 대장 `followerQuit` |
| L3 | :767-769 | 인자 있음 — 은신 해제 | — |
| L4·L5 | :770-781 | 방이 아니라 나를 따르는 사람 목록에서 찾는다. 다른 방에 있어도 된다 | `loseNotFollower` |
| L6·L7 | :783-801 | 관계를 끊는다 | 본인 `expelledFollower`, 상대 `expelled` |
| L8 | :802-803 | 방 통지. 원본은 방 번호 인자가 빠져 아무에게도 가지 않는다 | (출력 없음) |

### 그룹 — `group`(command4.c:817-871)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| R1 | :833-843 | 그룹 없음 | `groupNone` |
| R2 | :846-849 | 머리 줄과 대장 줄 | (표, §표시) |
| R3 | :851-858 | DM 투명(PDMINV)이 아닌 그룹원마다 한 줄 | (표, §표시) |
| R4 | :860-863 | 보일 그룹원이 없음 | `groupNone` |

방이 달라도 모두 나온다. 투명한 사람은 관찰자의 감지와 무관하게 `이름(*)님`으로 보인다.

### 그룹말 — `gtalk`(command10.c:244-318)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| G1 | :255-269 | 그룹 없음 | `gtalkNone` |
| G2 | :270-276 | 본문이 빔 | `gtalkEmpty` |
| G3 | :277-280 | 화자가 침묵(PSILNC) | `gtalkSilenced` |
| G5 | :297-300 | PDMINV가 아닌 그룹원이 없음. 원본은 전달한 뒤에 판정한다 | `gtalkNone` |
| G4 | :284-295 | 그룹원마다 듣기 거부를 보고 전달 | 화자 `refusingMember`, 그룹원 `gtalkSaid` |
| G6 | :302-310 | 대장에게도 같은 판정과 전달 | 화자 `refusingLeader`, 대장 `gtalkSaid` |

화자 자신도 받는다. 은신을 풀지 않는다. `이야기 듣기 거부`(`noTells`)만 보고 듣기 거부 목록(`ignore`)은 보지 않는다.

## 라이브 추종 저장소

캐릭터 id → 대장 id, 대장 id → 따르는 사람 목록(최근 순) 두 Map이다. 캐릭터 문서·`LiveCharacter`·DB에는 아무것도 더하지 않는다.

| 메서드 | 동작 |
|---|---|
| `leaderOf(id)`·`followersOf(id)` | 내 대장, 나를 따르는 사람. 배열은 복사본이다 |
| `groupOf(id)` | `{ leaderId, memberIds }`. 대장은 `memberIds`에 없다. 목록이 비면 undefined |
| `follow(followerId, leaderId)` | 옛 대장 목록에서 빼고 새 대장 목록 맨 앞에 넣는다. 같은 사람이면 던진다 |
| `unfollow(followerId)` | 관계를 끊고 옛 대장 id를 돌려준다 |
| `release(id)` | 양방향을 모두 끊고 끊은 관계를 돌려준다 |

- 불변식: `leaderOf(f) === l`이면 `followersOf(l)`에 `f`가 정확히 한 번 있고, 그 역도 같다.
- `withFollowGroups`가 인스턴스를 1회 만들어 묶음 필드 `followRegistry`로 내보낸다. 명령·이동·귀환·세션 종료가 같은 참조를 쓴다. 저장소가 없는 조립에는 네 명령, 이동 래핑, 귀환 게이트가 모두 없다.

## 서버 흐름

공통: `resolveLiveScope`(라이브·방 없으면 `error{internal}`) → 행위자 flags 1회 합성. 거부는 원문 문구의 `error{rule_rejected}` 1건이고 상태·통지가 없다. 송신은 수신자마다 격리한다. 저장 마킹은 은신 해제에서만 일어난다.

| 명령 | 흐름 |
|---|---|
| `group:follow` | `releaseStealth` → 대상 해석 → `judgeFollow` → 응답에 쓸 이름 해석(없으면 `error{internal}`, 관계 불변) → 옛 대장 해제·통지 → 새 대장 등록·통지 → `group:followed` |
| `group:lose` | 이름이 있을 때만 `releaseStealth`와 목록 탐색 → `judgeLose` → 해제·통지 → `group:lost` |
| `group:list` | 그룹 사람 해석 → `judgeGroupList` → `group:members` |
| `group:say` | 그룹 사람 해석 → `planGroupSay` → 화자를 뺀 수신자에게 `group:said` → 반환 `[group:notice{refusing}…, group:said]` |

- **이름 가림**: 원본이 `%M`으로 찍는 이름은 수신자가 투명을 못 보면 null이다. `%s`로 찍는 이름(`group:followed`, `leaderLeft`, `followerLeft`, `refusing`)은 가리지 않는다. 그룹말 화자 본인은 자기 이름을 가리지 않는다.
- **DM 투명**: 본인이 PDMINV면 따라·내보내의 통지를 아무에게도 보내지 않는다.
- **체력·도력**: 세션 중 기준인 전투상태를 먼저 쓰고 없으면 문서 값을 쓴다. 음수는 0으로 자른다.
- **그룹말 본문**: `normalizeChatText`로 정규화한다. 정규화한 뒤 비면 G2다.

## 따르는 사람 이동

`withFollowers`가 `world:move`·`world:go` 핸들러를 감싼다. 원본 `move`(`command2.c:573-584`)·`go`(`command6.c:308-319`)가 목록 순서로 자신을 재귀 호출하는 부분이다.

1. 출발 방을 읽고 안쪽 핸들러를 실행한다.
2. 결과에 `world:room`이 있고 방이 바뀌었을 때만 이동으로 본다. 거부, 등반 부상, 낙상 사망에는 따라가지 않는다. 함께 움직일 사람이 한 명도 없으면 직접 보내지 않고 결과를 그대로 돌려준다. 따르는 사람이 없거나, 모두 다른 방에 있거나 연결이 없거나 이 명령에서 이미 처리한 경우다.
3. 대장의 이벤트를 먼저 보낸다. 따르는 사람의 도착 presence가 대장의 새 방 화면보다 먼저 가지 않게 하기 위해서다.
4. 최근 순으로, 출발 방에 남아 있고 연결이 살아 있는 사람마다 상관 id를 뺀 같은 명령을 그 사람의 행위로 다시 실행한다. 게이트·낙상·은신 굴림을 사람마다 다시 탄다. 그 사람이 움직이면 그 사람을 따르는 사람도 같은 방식으로 데려간다.
5. `undefined`를 돌려준다. 대장 응답은 3단계에서 이미 나갔다.

- 따르는 사람이 거부되면 그 사람만 거부를 받는다. 관계는 남고 대장에게 알리지 않는다.
- 한 명령에서 같은 사람은 많아야 한 번 움직인다. 순환해서 따라도 처리 표시 집합 때문에 반드시 끝난다.
- 도망·귀환·순간이동·특수 물약·사망 재배치는 따르는 사람을 데려가지 않는다. 원본도 같다.
- 명령 권한(`PermissionPort`)과 레이트 리밋은 대장의 명령만 거친다. 실제 권한 구현을 붙이면 따르는 사람도 이 래퍼에서 판정해야 한다.

## 세션 종료와 귀환

**세션 종료**(원본 `player.c:283-314`): 모든 사유에서 `release`로 양방향을 끊는다. `shutdown`이 아니면 따르던 사람마다 `leaderLeft`를, 대장에게 `followerLeft`를 보낸다. 떠나는 사람이 PDMINV면 `followerLeft`는 보내지 않는다. `liveWorldEntryWiring.ts`의 `withEntryWirings`가 추종을 공지보다 안쪽에 감싸므로 추종 통지가 퇴장 공지(`:326-327`)보다 먼저 나간다.

| 상황 | 관계 |
|---|---|
| 소켓이 끊겨 재접속 여유 기간 중 | 남는다. 그동안 대장이 움직여도 데려가지 않는다 |
| 여유 기간 안에 재접속(rebind) | 남는다. 같은 방에서 대장이 움직이면 다시 따라온다 |
| 여유 기간 만료·`끝`·유휴·새 로그인 축출 | 끊긴다 |
| 사망·순간이동 계열 | 남는다 |

**귀환**: `judgeRecall`이 전투 → 광장 → 그룹 → 도력 박탈 순서로 보고, 대장이 있거나 따르는 사람이 있으면 "먼저 그룹에서 나오세요."(`command1.c:787-796`)로 거부한다. PDMINV인 따르는 사람도 센다. 귀환 전체는 [`movement-rooms.md`](movement-rooms.md)가 담당한다.

## 와이어

메시지 형태는 이 절이 기준이고, 번호 이력은 [`protocol-history.md`](protocol-history.md)에 있다.

```text
group:follow   { target: string(1..32), ordinal?: int(1..99), id?: string }   // '나'는 자기 자신
group:lose     { target?, ordinal?, id? }      // target 없음 = 내 대장 떠나기. ordinal만 있으면 거부
group:list     { id? }
group:say      { text: string(0..CHAT_TEXT_MAX), id? }   // 빈 문자열을 받는다(G1이 G2보다 먼저)

group:followed { previousLeader|null, leader|null }              // 본인. 둘 다 null은 거부
group:lost     { role: 'leader'|'follower', name|null }          // 본인. 잃은 상대
group:members  { leader: View, members: View[] }                 // View = { name|null, invisible, hp, mp }
group:said     { speakerCharacterId|null, speakerName|null, text }   // 둘은 함께 null
group:notice   { notice: { kind, … } }                           // 본인 명령 결과가 아닌 통지
```

| notice kind | 필드 | 받는 사람 |
|---|---|---|
| `followStarted` | `name\|null` | 새 대장 |
| `followerSwitched` | `name\|null` | 다른 사람을 따르러 떠난 사람의 옛 대장 |
| `followerQuit` | `name\|null` | 인자 없는 내보내로 떠난 사람의 대장 |
| `followObserved` | `follower\|null`, `leader\|null` | 두 사람을 뺀 방 사람 |
| `expelled` | `name\|null` | 내보내진 사람 |
| `leaderLeft` | `name` | 대장이 접속을 끊은 사람 |
| `followerLeft` | `name` | 따르던 사람이 접속을 끊은 대장 |
| `refusing` | `name`, `leader: boolean` | 그룹말 화자 |

- 스키마는 모두 strict다. 결과는 상태 이벤트라 correlationId를 싣지 않고, 거부 `error`만 `id`를 되돌린다.
- `group:followed`의 null은 "없음", 그 밖의 null은 가려진 이름이다.
- `group:followed`·`group:lost`·`group:members`는 transient 오류를 해제하고 `group:said`·`group:notice`는 해제하지 않는다. 다섯 모두 전투 탭 대상이 아니다.
- `group:said`는 스트림 채널 `group`(라벨 `그룹말`), 나머지는 `game`이다([`social-chat-ui.md`](social-chat-ui.md)).

## 문구

`GROUP_TEXT`는 서버 거부 문구와 클라이언트 표시 문구의 단일 출처다. `n`은 이름, `m`은 `이름님` 또는 `누군가`다. 원문의 띄어쓰기 차이는 그대로 두고, 이름 뒤 조사는 원문이 고정한 자리도 [받침으로 고른다](transport-shell.md#이름-뒤-조사)(`누군가가`). `p`(`그`·`그녀`)와 `님` 뒤의 조사는 고정이다.

| 키 | 문구 | 원본 |
|---|---|---|
| `followNoArgs` | 누구를 따라 가시고 싶으세요? | command4.c:643 |
| `followNotHere` | 그런 사람은 여기 없습니다. | :653 |
| `followSelf` | 자기자신을 따라 갈순 없습니다. | :658 |
| `alreadyFollowingYou(p)` | 이미 ${p}는 당신을 따라다니고 있습니다. | :663-664 |
| `stoppedFollowing(n)` | 당신은 ${n}님을 그만 따라 다니기로 하였습니다. | :685 |
| `followerSwitched(m)` | ${m}은/는 이제 당신을 따라다니지 않습니다. | :687 |
| `nowFollowing(n)` | 당신은 이제부터 ${n}님을 따라다닙니다. | :709 |
| `followStarted(m)` | ${m}이/가 이제부터 당신을 따라다닙니다. | :711 |
| `followObserved(a, b)` | ${a}이/가 이제부터 ${b}을/를 따라다닙니다. | :713 |
| `loseNotFollowing` | 당신은 누구를 따라다니고 있지 않습니다. | :741 |
| `quitFollowing(m)` | 당신은 ${m}을/를 그만 따라다니기로 하였습니다. | :761 |
| `followerQuit(m)` | ${m}은/는 이제 당신을 따라 다니지 않습니다. | :763 |
| `loseNotFollower` | 그 사람은 당신을 따라다니고 있지 않습니다. | :774·:779 |
| `expelledFollower(m)` | 당신은 ${m}이/가 당신을 못따라 오도록 하였습니다. | :799 |
| `expelled(m)` | ${m}이/가 당신이 못따라 오도록 하였습니다. | :801 |
| `groupNone` | 당신은 그룹에 속해 있지 않습니다. | :841·:862 |
| `gtalkNone` | 당신은 그룹에 속해있지 않습니다. | command10.c:267·:299 |
| `gtalkEmpty` | 그룹원들에게 무슨말을 하시려구요? | :274 |
| `gtalkSilenced` | 입이 막혀 말이 나오질 않습니다. | :278 |
| `gtalkSaid(m, t)` | ${m}이/가 그룹원들에게 "${t}"라고 말합니다. | :290·:308 |
| `refusingMember(n)` | ${n}은/는 이야기 듣기 거부 상태입니다. | :287 |
| `refusingLeader(n)` | ${n}님은 이야기 듣기 거부 상태입니다. | :305 |
| `leaderLeft(n)` | 당신은 ${n}님을 그만 따라다닙니다. | player.c:286 |
| `followerLeft(n)` | ${n}님이 당신을 그만 따라다닙니다. | player.c:312 |

## 입력란 해석

| 입력 | 결과 |
|---|---|
| `따라` | 로컬 거부 `followNoArgs` |
| `철수 0 따라`(서수 1..99 밖) | 로컬 거부 `followNotHere` |
| `철수 따라`, `철수 2 따라`, `나 따라` | `group:follow{target, ordinal?}` |
| `내보내` | `group:lose{}` |
| `철수 0 내보내` | 로컬 거부 `loseNotFollower` |
| `철수 내보내` | `group:lose{target, ordinal?}` |
| `그룹`, `무리`(인자는 보지 않는다) | `group:list` |
| `안녕 그룹말`, `안녕 무리말`, `안녕 =` | `group:say{text}` |
| `그룹말` | `group:say{text: ''}` — 그룹 없음을 먼저 보도록 서버가 판정한다 |
| `CHAT_TEXT_MAX`를 넘는 그룹말 | 로컬 거부 "너무 깁니다." |

따라·내보내는 첫 인자만 읽는다.

## 표시

- `group:followed`에서 대장을 바꾸면 `stoppedFollowing`과 `nowFollowing`을 줄을 나눠 그린다.
  `GameLogRow.tsx`의 `MULTILINE_EVENT_TYPES`에 있어 줄바꿈을 보존한다.
- `group:members`는 문구 없이 로그 안의 표로 그린다. 제목은 `그룹`, 덧붙이는 말은 대장을 포함한 `N명`이고, 줄마다 이름, 대장이면 `대장`, `체력 N`, `도력 N`을 둔다. 대장이 첫 줄이다. 대장이 늘 있어 빈 목록이 없다. 규칙은 [`transport-shell.md`](transport-shell.md#로그-안의-표)에 있다.

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 그룹원 목록의 모양 | `그룹원:` 머리와 공백으로 칸을 맞춘 줄 | 로그 안의 표 |
| 그룹말 듣기 거부 | 중괄호가 빠져 거부한 사람도 받고, 화자는 거부 문구도 받는다 | 거부한 사람은 받지 않고 화자만 거부 문구를 받는다(D9) |
| PDMINV 그룹원뿐인 그룹의 그룹말 | 전달한 뒤 거부 문구 | 전달하지 않고 거부한다(D9) |
| 화자 자기 가림 | 투명하고 감지가 없으면 자기 말이 `누군가`로 보인다 | 본인은 가리지 않는다 |
| 운영자 도청 | 있음(`command10.c:312-314`) | 옮기지 않는다 |
| 그룹 목록의 PDMINV 대장 | DM에게도 `누군가`로 가린다(`command4.c:848`이 감지 플래그만 넘긴다) | DM에게는 이름이 보인다(D11) |
| 그룹 목록의 음수 체력·도력 | 그대로 찍는다 | 0으로 자른다 |
| DM 투명 후보·화자 | 대상 탐색에서 빼고 화자 이름을 가린다 | 빼거나 가리지 않는다. 켜는 명령이 없고 #533이 맡는다 |
| 영문 이름 내보내 | 첫 글자를 대문자로 올려 `Kim`을 찾는다(`command4.c:769`) | 입력란이 소문자로 보내고 대소문자를 구분해 찾지 못한다. 따라는 원본도 올리지 않는다 |
| `나 0 따라` | 서수를 보지 않고 자기 자신으로 본다 | 로컬 거부 `followNotHere` |
| 대장 이동 뒤 순서 | 따르는 사람 → 적대 몬스터 추격 → 대장 함정 | 추격과 함정이 포트에 없다 |
| 끊긴 사람 | 즉시 정리 | 여유 기간이 끝날 때 정리하고 알린다(D6) |
| 그룹말 길이 | 255바이트 절단 | 상한을 넘으면 로컬 거부 |
| 색 | 그룹말 자홍색 | 원본 색은 옮기지 않는다. 로그의 분류 색을 쓴다 |

## 알려진 위험

원본과 같은 동작이라 그대로 둔 것이다.

- **이동 송신량**: 따르는 사람 수에 상한이 없다. 이동 한 번에 사람 수만큼 이동이 실행되고, 방 방송까지 더하면 송신이 사람 수의 제곱에 비례한다. 레이트 리밋은 대장의 명령만 센다.
- **귀환 방해**: 따라에는 상대의 동의가 필요 없다. 투명한 사람이 따라오면 감지가 없는 대장은 `내보내`로 찾지 못하고, 그 사람이 떠나거나 둘 중 한 사람의 접속이 끝날 때까지 귀환이 막힌다(여유 기간 안 재접속으로는 풀리지 않는다).
- **듣기 거부 우회**: 듣기 거부 목록에 있는 사람도 따라를 하면 대장에게 그룹말을 보낼 수 있다. `이야기 듣기 거부`는 그룹말도 막는다. 화자가 CARETAKER 이상이면 막지 못한다.

## 범위 밖

- 패거리(#37 토픽 4의 나머지)와 결혼([`marriage.md`](marriage.md)).
- DM 명령 `*cfollow`·`*group`, DM 순간이동의 그룹 게이트(`dm1.c:42-50`).
- 몬스터 추종(MDMFOL), 적대 몬스터 추격(MFOLLO), 함정.
- 그룹 경험치·전리품 분배. 원본에 없다. 몬스터 경험치의 그룹킬 보너스는 기여자 기준이다([`combat.md`](combat.md)).

## Decisions

| Decision | Rationale |
|---|---|
| D1 상태 모델: 라이브 전용 `FollowRegistry` 하나. 캐릭터 문서·`LiveCharacter`·DB에 넣지 않는다 | 원본이 저장하지 않는다(`files1.c:448·452`). 엔트리는 상태마다 새 객체로 교체되어 필드를 실으면 모든 교체 지점이 옮겨야 한다 |
| D2 저장소 수명: `withFollowGroups`가 1회 만들고 없으면 명령·래핑·게이트가 모두 없다 | 저장소가 없으면 그룹이 생길 수 없어 게이트를 빼도 원본과 같다 |
| D3 순환: 직접 2-순환만 판정으로 막고 3-순환은 허용한다 | 원본과 같다. 막으면 원본에서 되던 따라가 거부된다. 이동의 종료는 처리 표시 집합이 보장한다 |
| D4 따르는 사람 이동: 같은 명령을 그 사람의 행위로 재귀 실행하고 대장 응답을 먼저 보낸다 | 원본이 게이트·낙상·은신 굴림을 사람마다 다시 탄다. 순서를 바꾸면 도착 presence가 옛 방에 붙는다 |
| D5 래퍼 위치: 핸들러 바깥 `followMovement.ts` | 이동 판정은 이미 원본 순서로 검증돼 있고, 추종은 같은 명령을 다른 행위자로 실행하는 일이다 |
| D6 재접속 여유: 끊긴 사람은 데려가지 않고 관계는 남긴다 | 원본에는 끊긴 사람이 움직이는 일이 없다 |
| D7 종료·사망·순간이동: 세션 종료만 관계를 정리한다. 래퍼는 퇴장 공지 래퍼 안쪽이다 | 원본 `uninit_ply` 순서. 원본 `die`는 플레이어 관계를 정리하지 않는다 |
| D8 순서·문구: 원문 그대로. 내보내의 방 통지는 보내지 않는다 | 원본의 방 통지는 결함으로 아무에게도 가지 않아 결과가 같다 |
| D9 그룹말 듣기 거부: 거부한 사람에게 전달하지 않는다 | 원본의 중괄호 결함을 옮기면 사용자 설정이 무의미해진다. 들여쓰기와 문구로 의도가 분명하다 |
| D10 그룹말 범위: 대장과 목록 전원, 방과 무관. `ignore`는 보지 않는다 | 원본 `gtalk`이 `PIGNOR`만 읽는다 |
| D11 그룹 목록: 체력·도력은 전투상태 우선. PDMINV 대장은 DM 미만에게 `누군가`. 서버는 구조 데이터만 보낸다 | 세션 중 기준이 전투상태다. 문구 조립은 클라이언트가 하는 와이어 관례를 따른다 |
| D12 와이어: 명령 넷, 이벤트 다섯. 통지는 `group:notice` 하나에 kind로 가른다 | `chat:notice` 선례. `chat:said` 채널 포트는 그룹 수신자 집합을 표현하지 못한다 |
| D14 입력란: 와이어가 받지 못하는 형태와 인자 없는 따라만 로컬 거부한다 | 관계와 침묵은 서버만 안다. 빈 그룹말도 보내야 판정 순서가 원본과 같다 |
| D15 채널: 채널 표시 필터에 `그룹말`을 따로 둔다 | 이야기와 묶으면 한쪽만 끌 수 없다 |
| D16 귀환 게이트: 입력과 deps를 선택 필드로 둔다 | 저장소가 없는 조립과 기존 귀환 테스트를 바꾸지 않는다 |
| D17 대상: 방 플레이어만 따른다 | 원본 `follow`가 플레이어 목록만 찾는다 |
| D18 경험치·전리품 분배를 두지 않는다 | 원본에 없다 |
| D21 골든 fixture를 두지 않는다 | 새 수식이 없다. 원본 줄 번호 표, property, 실소켓 통합으로 고정한다 |

## 테스트

- 저장소·판정: `group/followRegistry.test.ts`·`followRules.test.ts`(원본 줄 번호 대조 표)와 각 `.property.test.ts`
- 핸들러: `ws/handlers/follow.follow.test.ts`·`follow.lose.test.ts`·`groupTalk.list.test.ts`·`groupTalk.say.test.ts`
- 이동: `ws/followMovement.test.ts`·`.property.test.ts`(종료, 한 번만 이동, 대장 먼저), `ws/router.followMovement.test.ts`
- 조립·종료: `ws/groupDeps.test.ts`·`router.group.test.ts`·`followGroupWiring.test.ts`
- 귀환: `world/recall.group.test.ts`·`ws/recall.group.test.ts`
- 실소켓 통합: `ws/followGroupLiveWorld.integration.test.ts`, `ws/followMovementLiveWorld.integration.test.ts`(사슬·순환·레벨 거부·끊김과 재접속)
- 와이어·클라이언트: `protocol/groupCommands.test.ts`·`groupEvents.test.ts`·`groupWire.test.ts`·`groupText.test.ts`, `interpretGroupCommand.test.ts`·`.property.test.ts`, `describeGroupEvent.test.ts`, `peopleTable.test.ts`, `streamChannel.group.test.ts`, `GameLog.group.test.tsx`, `e2e/peopleTables.spec.ts`
