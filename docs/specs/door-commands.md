# 문 명령 (열어·닫아·풀어·잠궈·따)

> 오라클 문 명령 5종(`command6.c:365-713`)을 라이브 세션에 연결한다. 출구 해석, 명령별 판정 순서와 원문 거부 문구, 상태 전이, 따기 확률과 대기, 같은 방 관찰 통지, `사용 <열쇠>` 위임, 웹 클라이언트 입력·표시를 다룬다(#272, 에픽 #206).

## 개요

무한의 문은 별도 엔티티가 아니라 출구 플래그 조합이다([`movement-rooms.md`](movement-rooms.md) §문 상태머신). 이 계층은 그 상태머신을 바꾸는 플레이어 명령을 제공한다.

- 열어·닫아는 열쇠 없이 출구를 열고 닫는다.
- 풀어·잠궈는 소지품의 열쇠(`type == KEY`, `ndice == exit.key`)로 잠금을 풀고 건다. 풀어는 열쇠를 1회 소모하고 열쇠의 `use_output` 문구(없으면 `## 찰칵 ##`)를 보인다.
- 따는 도둑(또는 INVINCIBLE 이상)이 확률로 자물쇠를 연다. 10초 대기가 있다.
- 성공한 명령과 따기 시도는 같은 방의 다른 점유자에게 알려진다. 각 명령은 오라클 위치에서 행위자의 은신(PHIDDN)을 푼다.

판정 순서와 문구는 핸들러 쪽 규칙 표(`ws/doorGates.ts`)가, 상태 변화는 전이 함수(`world/door.ts`)가 맡는다. `moveGates`·`castGates`와 같은 분리다.

연 문은 누군가 그 방에 새로 들어오는 순간(1초 이상 지난 뒤) 다시 닫히고 잠긴다. 출구 interval이 0이고 재설정이 방 입장 때 일어나기 때문이다([`movement-rooms.md`](movement-rooms.md) §출구 자동 재잠금). 그전까지는 방에 있는 누구나 지나갈 수 있다.

## 구조 / 스키마

### 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `world/findExit.ts` | server | 출구 이름 접두·서수 해석(오라클 `find_ext`, room.c:736) |
| `world/door.ts` | server | 전이 `openexit`·`closeexit`·`lock`·`unlock`·`picklock`, `canPickLock`, `picklockChance` |
| `ws/doorGates.ts` | server | 명령별 판정 순서 표 `checkDoorGates`와 원문 문구 `DOOR_MESSAGES` |
| `ws/doorDeps.ts` | server | `DoorUnlockDeps`·`DoorHandlerDeps` 타입과 `assembleDoorDeps` |
| `ws/pickCooldowns.ts` | server | 따기 대기 저장소(`PICK_COOLDOWN_SECONDS = 10`) |
| `ws/handlers/doorPrepare.ts` | server | 공통 준비 단계 — 라이브 범위 해석·출구·열쇠 해석·판정 |
| `ws/handlers/doorCommand.ts` | server | `createDoorHandler`(action 분기), 열어·닫아·잠궈, `runUnlock` |
| `ws/handlers/doorPick.ts` | server | `runPick` — 은신 해제·대기·굴림 |
| `ws/handlers/doorObservers.ts` | server | `notifyDoorObservers` — 같은 방 관찰자 통지 |
| `protocol/doorEvents.ts` | shared | `world:doorResult`·`world:doorObserved` 스키마 |
| `commandLine/interpretDoorCommand.ts` | client | 입력란 문장 → `world:door` 또는 로컬 거부 |
| `components/describeDoorEvent.ts` | client | 결과·관찰 이벤트의 로그 문구 |

새 핸들러와 `doorDeps.ts`는 라우터를 import하지 않는다. deps는 아이템 사용 묶음의 부분집합이다(`DoorUnlockDeps = Pick<ItemUseDeps, …>`). 그래서 `사용` 핸들러는 자기 deps를 그대로 `runUnlock`에 넘긴다.

### 와이어 계약

명령 하나(`world:door`)와 이벤트 둘을 둔다. 정의는 [`protocol-commands.md`](protocol-commands.md)·[`protocol-events.md`](protocol-events.md)가 기준이다.

```ts
// 명령
{ type: 'world:door', action: 'open' | 'close' | 'lock' | 'unlock' | 'pick',
  exit: string, exitOrdinal?: number, key?: string, keyOrdinal?: number, id?: string }
// 본인 결과 — 행위자에게만 1건
{ type: 'world:doorResult', action, exit: string, succeeded: boolean, useOutput?: string }
// 관찰 — 본인을 뺀 같은 방 점유자에게 1건씩
{ type: 'world:doorObserved', action, actor: OccupantRef, exit: string, phase?: 'attempt' | 'success' }
```

- `exit`·`key`는 빈 문자열을 허용하고 길이 상한(`COMMAND_TARGET_MAX`)만 둔다. 인자가 비면 서버가 "무엇을 …" 원문으로 거부한다. 서수는 1..99다.
- `key`·`keyOrdinal`은 lock·unlock에서만, `keyOrdinal`은 `key`가 있을 때만 허용한다.
- `useOutput`은 길이 1 이상이고 unlock에서만 허용한다. `phase`는 pick 관찰에만 있고 pick 관찰에는 반드시 있다.
- `succeeded: false`는 따기 굴림 실패뿐이다. 그 밖의 거부는 모두 `error{rule_rejected, 원문}`이다.

## 동작

### 출구 해석 (`findExit`)

행위자 현재 방의 출구 목록 순서로, 가시성 필터를 먼저 통과한 출구 중 이름이 입력으로 시작하는 n번째(기본 1)를 고른다. 오라클 `find_ext`와 같다.

- `XNOSEE` 출구는 고를 수 없다.
- `XINVIS` 출구는 행위자에게 PDINVI가 있을 때만 고를 수 있다.
- `XSECRT` 출구는 이름을 알면 고를 수 있다.

이동(`tryMove`)은 정확 일치로 출구를 해석하므로 다른 함수다.

### 명령별 판정 순서

| 명령 | 판정 순서 → 거부 문구 | 성공 시 상태 변화 |
|---|---|---|
| 열어 :365 | 대상 없음 "무엇을 열고 싶으세요?" → 미해석 "그런 출구는 없습니다." → `XLOCKD` "그것은 잠겨져 있습니다." → `XCLOSD` 아님 "벌써 열려져 있습니다." | 은신 해제, `XCLOSD` 해제, `ltime = now` |
| 닫아 :419 | "무엇을 닫고 싶으세요?" → "그런 출구는 없습니다." → `XCLOSD` "벌써 닫혀져 있습니다." → `XCLOSS` 아님 "당신은 그 출구를 닫을 수 없습니다." | 은신 해제, `XCLOSD` 설정(ltime 유지) |
| 풀어 :472 | "무엇을 풀고 싶으세요?" → 미해석도 같은 문구 → `XLOCKD` 아님 "그것은 잠궈져 있지 않습니다." → 열쇠 인자 없음 "뭘 가지고 열려구요?" → 소지품 미해석 "당신은 그런것을 갖고 있지 않습니다." → 열쇠 아님 "그것은 열쇠가 아닙니다." → `shotscur < 1` "{I}이/가 부숴져 버렸습니다." → `ndice ≠ key` "열쇠가 맞지 않습니다." | 은신 해제, `XLOCKD` 해제, `ltime = now`, 열쇠 `shotscur − 1` |
| 잠궈 :553 | "무엇을 잠굴려구요?" → 미해석도 같은 문구 → `XLOCKD` "그것은 이미 잠궈져 있습니다." → 열쇠 인자 없음 "뭘 가지고 잠구려구요?" → 소지품 미해석 "당신은 그런것을 가지고 있지 않습니다." → 열쇠 아님 "{I}은/는 열쇠가 아닙니다." → `XLOCKS` 아님 "당신은 그것을 잠굴수 없습니다." → `XCLOSD` 아님 "먼저 문을 닫아야 될것 같군요." → `shotscur < 1` "{I}이/가 부서져 버렸습니다." → `ndice ≠ key` "열쇠가 맞지 않습니다." | 은신 해제, `XLOCKD` 설정(열쇠 소모 없음, ltime 유지) |
| 따 :641 | 클래스 "도둑만 자물쇠를 딸 수 있습니다." → "무엇을 따시려구요?" → 미해석 "그런건 여기 없습니다." → 실명(PBLIND) "당신은 눈이 멀어 있어 딸 수 없습니다." → `XLOCKD` 아님 "그것은 잠궈져 있지 않습니다." | §따기 단계 |

- 열쇠는 본인 소지품의 미착용 아이템에서만 찾는다.
- 잠궈는 "열쇠 아님"을 `XLOCKS`보다 먼저 본다(원본 순서).
- 풀어(부숴져)와 잠궈(부서져)의 깨진 열쇠 문구 철자 차이는 원문 그대로다.
- 깨진 열쇠(`shotscur` 0)도 소지품에 남는다.
- 열쇠 소모는 해제에 성공한 뒤 `spendItemCharge`(새 문서로 교체 → `markObjectDirty` → `inventory:updated`)로 한다. 전이 함수 `unlock`은 열쇠를 바꾸지 않는다.
- 판정과 전이가 어긋나면(방어선) `error{internal, "문 상태 전이가 판정과 어긋났다"}`다.

### 본인 응답

| 명령 | 응답 | 클라이언트 문구 |
|---|---|---|
| 열어 | `world:doorResult{open}` | "당신은 {출구}쪽 출구를 열었습니다."(:404) |
| 닫아 | `world:doorResult{close}` | "당신은 {출구}쪽 출구를 닫습니다."(:457) |
| 풀어 | `world:doorResult{unlock, useOutput?}`, `inventory:updated` | `useOutput`, 없으면 "## 찰칵 ##"(:536-539) |
| 잠궈 | `world:doorResult{lock}` | "## 찰칵 ##"(:625) |
| 따 | `world:doorResult{pick, succeeded}` | 성공 "당신은 문을 따는데 성공했습니다."(:703) / 실패 "실패하였습니다!"(:709) |

서버는 열쇠의 `use_output`이 빈 문자열일 때만 `useOutput`을 빼고 보낸다. 공백 한 칸 같은 문구도 비어 있지 않은 문구로 싣는다(오라클 `use_output[0]` 판정).

### 따기 단계 (`runPick`)

판정을 통과한 뒤 다음 순서로 진행한다(:679-709).

1. 은신을 푼다.
2. 대기 중이면 대기 문구(`pleaseWaitMessage`)로 거부한다.
3. 굴림 **전에** 10초 대기를 기록한다. 실패한 시도도 대기를 쓴다.
4. 확률을 계산한다: `chance = (THIEF ? 10 : 5) × trunc((level + 3) / 4) + bonusOf(dexterity) × 2`. `XUNPCK`이면 0이다.
5. 관찰자에게 시도를 알린다(`phase: 'attempt'`, 굴림 전, 항상).
6. `rng(1, 100) ≤ chance`이면 `XLOCKD`만 해제하고 ltime은 바꾸지 않는다. 관찰자에게 성공을 알린다(`phase: 'success'`).

클래스 게이트는 `canPickLock(cls)`로 THIEF(8) 또는 INVINCIBLE(9) 이상이다. 딴 문은 ltime이 그대로라 다음 입장 때 곧바로 다시 잠긴다(as-shipped).

### 관찰 통지 (`notifyDoorObservers`)

본인을 뺀 같은 방 점유자에게 `world:doorObserved`를 1건씩 보낸다. 행위자가 투명(PINVIS)이고 관찰자가 그를 보지 못하면 그 관찰자에게는 보내지 않는다(`world:hideObserved` 선례). 한 관찰자에게 보내다 실패해도 나머지에게는 계속 보낸다.

| 동작 | 클라이언트 문구 |
|---|---|
| open·close | "{M}이/가 {출구}쪽 출구를 열었습니다."(:405) / "… 닫습니다."(:458) |
| unlock·lock | "… 풀었습니다."(:540) / "… 잠궜습니다."(:626) |
| pick attempt | "{M}이/가 {출구}쪽 출구를 따려고 합니다."(:699) |
| pick success | "{M}이/가 문을 땄습니다."(:705) |

### `사용 <열쇠>` 위임

`item:use`가 소지품에서 찾은 아이템이 열쇠(`type == KEY`)면, `사용` 자체의 은신 해제(command9.c:516) 뒤 **같은 인자**로 `runUnlock`을 부른다(:544-545). 오라클이 `cmnd`를 그대로 넘기므로 첫 인자(열쇠 이름)가 출구 이름으로, 둘째 인자가 열쇠 이름으로 해석된다(as-shipped 특이 동작).

| `item:use` 입력 | `exit` | `key` |
|---|---|---|
| `target`(+`ordinal`) 텍스트 | `target`, `ordinal` | `castTarget`(+`castOrdinal`)이 있으면 그 값 |
| `objectId`만(UI 클릭) | 찾은 열쇠의 이름, 서수 1 | 없음 |
| `instanceId`·`characterId` 주문 대상 | 위 두 행과 같음 | 없음 |

그래서 보통 출구를 못 찾아 "무엇을 풀고 싶으세요?"가 되고, 출구가 잠겼는데 둘째 인자가 없으면 "뭘 가지고 열려구요?"가 된다.

### 클라이언트 입력 (`interpretDoorCommand`)

명령 입력란이 동사 후치 문장을 `world:door`로 바꾼다. 동사는 동사 표(`oracleVerbTable`)의 열어·닫아·풀어·잠궈·따이고, `따라`(follow)와 `따`(picklock)는 정확 일치 우선으로 갈린다.

- `<출구> [n] 열어|닫아|따` — 첫 인자가 출구다. 둘째 이후 인자는 버린다.
- `<출구> [n] <열쇠> [n] 풀어|잠궈` — 둘째 인자가 열쇠다. 셋째 이후는 버린다.
- 인자가 없으면 `exit: ''`로 보낸다. 열쇠 인자가 없으면 `key`를 싣지 않는다.
- 이름은 32자로 자르고 서수 1은 생략한다.
- 와이어가 받지 못하는 서수(0·음수·100 이상)는 보내지 않고 원문으로 로컬 거부한다. 출구 서수는 열어·닫아 "그런 출구는 없습니다.", 풀어 "무엇을 풀고 싶으세요?", 잠궈 "무엇을 잠굴려구요?", 따 "그런건 여기 없습니다."다. 열쇠 서수는 풀어 "당신은 그런것을 갖고 있지 않습니다.", 잠궈 "당신은 그런것을 가지고 있지 않습니다."다.

## 제약사항

- **문 상태는 라이브 메모리만** — DB에 저장하지 않는다. 재부팅하면 데이터 초기 상태로 돌아간다. 오라클의 방 캐시 축출 저장(`files2.c:124`)은 이식하지 않았다.
- **방 15 '로손' 출구는 다시 닫히지 않는다** — `XCLOSD`이지만 `XCLOSS`·`XLOCKS`가 없는 유일한 출구다(실데이터 테스트로 고정). 한 번 열면 재부팅 전까지 열린 채다. 오라클은 방 캐시 축출로 열린 상태가 디스크에 남는다(divergence).
- **반대편 출구는 연동하지 않는다** — 오라클처럼 출구는 방마다 독립이다.
- **따기 대기는 비영속** — 메모리에만 두고 세션이 끝나도 이어진다(#426). 오라클은 lasttime을 저장하고 나가 있던 시간만큼 뒤로 밀지만, 포트의 대기는 서버를 다시 시작하면 사라지고 나가 있는 동안에도 줄어든다.
- **조사는 이름의 받침으로 고른다** — 오라클은 `%j`로 조사를 고르고 방 문구는 `%M이`로 고정하지만, 포트는 둘 다 [조사 규칙](transport-shell.md#이름-뒤-조사)을 따른다.
- **클라이언트 로컬 거부는 서버 앞 단계를 건너뛴다** — 범위 밖 서수는 따의 클래스 게이트나 풀어·잠궈의 잠김 검사보다 먼저 지목 실패 문구로 끝난다(#264 D6 선례).
- **숨은 출구 이름이 관찰자에게 보인다** — 관찰 통지는 행위자 투명만 거르고 출구 가시성은 보지 않는다. 비밀·투명 출구를 열면 그 출구를 못 보는 관찰자도 이름이 담긴 문구를 받는다. 오라클 `broadcast_rom`과 같은 동작이다.
- **기존 열쇠 문서는 `## 찰칵 ##`** — `use_output` 필드가 생기기 전에 저장된 열쇠 문서는 스키마 기본값(빈 문자열)으로 읽혀 고유 문구 대신 "## 찰칵 ##"을 보인다. 개발 DB만 해당해 마이그레이션하지 않았다.
- **문 상태는 `world:room`에 표시하지 않는다** — 오라클 `display_rom`도 표시하지 않는다.
- **범위 밖** — 특수 아이템·이벤트가 출구를 여는 경로(`special1.c:171`·`sp.c:171`), DM 출구 편집과 interval 설정, 열쇠 외 `use_output` 출력(마셔·읽어·zap).

## 관련 문서

- [`movement-rooms.md`](movement-rooms.md) — 문 상태머신, 출구 자동 재잠금, 이동 게이트
- [`protocol-commands.md`](protocol-commands.md)(`world:door`)·[`protocol-events.md`](protocol-events.md)(`world:doorResult`·`world:doorObserved`)
- [`items-equipment.md`](items-equipment.md) — `use_output` 속성, `사용` 명령, 텍스트 입력
- 오라클: `legacy/muhan/src/command6.c:365-713`, `room.c:20-50`·`:469`·`:736`, `command9.c:516-545`
