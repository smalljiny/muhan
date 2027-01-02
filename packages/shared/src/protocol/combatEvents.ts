import { z } from 'zod'
import { TARGET_HEALTH_MISMATCH, hasBarOnlyWhen, healthBarSchema } from './healthBar.js'
import { occupantRefShape } from './occupantRef.js'
import { wireAttackSchema } from './wireAttack.js'

/**
 * 전투 라운드·관찰·선공·도망·무기 떨굼·잠력격발 이벤트. events.ts가 상한에 가까워 doorEvents.ts 선례대로 따로 둔다.
 */

/**
 * 한 번의 타격 결과 필드 — combat:round의 근접 피격(`received` melee)과 반격(`counter`)이 같은 형태를
 * 쓰도록 한 곳에서 정의한다(occupantRefShape 관용구). 필드 의미·damage 하한 미설정은 combat:attacked의
 * 같은 이름 필드를 따른다.
 */
const strikeResultShape = {
  hit: z.boolean(),
  damage: z.int(),
  critical: z.boolean(),
  fumble: z.boolean(),
}

/** 반격 결과 — 받은 피해와 달리 때린 사람의 것이라 대상의 막대가 붙는다. 함께 쓰는 모양에는 넣지 않는다. */
const counterSchema = z
  .strictObject({ ...strikeResultShape, targetHealth: healthBarSchema.nullable() })
  .refine((c) => hasBarOnlyWhen(c.hit, c.targetHealth), TARGET_HEALTH_MISMATCH)

// 전투 라운드 결과 통지 — 한 번의 공격 라운드가 확정한 결과를 본인에게 1회 발생시킨다.
// progress:trained 선례대로 correlationId를 싣지 않는다(상태 이벤트 — 거부만 error로 상관 키를 반향한다).
//
// 대상은 instanceId와 표시 이름을 함께 싣는다 — world:room의 items·creatures가 쓰는 것과 같은
// 관용구다. 이름만으로는 짝지을 수 없다: 방에 같은 이름 몬스터가 여럿일 수 있고(명령이 ordinal을
// 두는 이유가 그것이다), 그러면 클라이언트가 world:room 목록에서 어느 개체를 때렸는지 알 수 없다.
// instanceId는 방별 monotonic 발급기(world/spawn.ts의 createInstanceIdAllocator)가 내주므로 사망·
// 리스폰 뒤에도 재사용되지 않는다 — 프로세스 수명 동안 개체를 유일하게 가리킨다.
// died가 true면 그 인스턴스는 **이미 방에서 제거된 뒤**다. 조회용 키가 아니라 "방금 지목했던 그
// 개체" 식별자이므로, 클라이언트는 이것으로 자기 방 모델에서 정확히 그 개체를 지운다.
//
// top-level hit·damage·critical·fumble은 라운드 전체의 집계이고(다중공격 타격들의 합·OR),
// attacks는 그 집계를 만든 개별 타격의 목록이다. 표시 계층이 타격별 문장을 쓰려면 목록이 필요하고,
// 요약만 쓰려면 집계 필드로 충분하다 — 둘 다 싣는 이유다.
// damage에 하한을 두지 않는다 — 서버 집계 결과를 그대로 싣고, 값 범위 해석은 전투 규칙이 담당한다.
//
// attacks 원소 6필드는 server/src/combat/resolveAttack.ts의 AttackDescriptor 7필드에서
// specialAttack을 뺀 것이다(D11). 몬스터 특수공격 마커는 이슈 #99 담당이라 이 토픽의 와이어 계약에
// 넣지 않는다 — 그때 필드를 추가하면 version bump 대상이다. strict라서 지금 실어 보내면 거부된다.
//
// progress:studied의 spells와 같은 상황이다 — 저쪽 형태를 **따로 선언한 것**이지 파생한 것이 아니다.
// shared는 server를 import할 수 없어(의존 방향이 server → shared) 그 대응을 여기서 강제할 수 없다.
// 강제는 반대편이 한다 — server/src/combat/attackDescriptorWire.test.ts가 두 타입을 함께 놓고
// 컴파일 타임에 대조한다. 이 주석만으로는 아무것도 강제되지 않는다.
//
// targetHealth는 마지막 타격 뒤 대상의 체력 막대다(v95). 빗나가면 null이고, 처치하면 0칸이다.
export const combatAttackedEventSchema = z
  .strictObject({
    type: z.literal('combat:attacked'),
    targetInstanceId: z.string().min(1),
    targetName: z.string().min(1),
    hit: z.boolean(),
    damage: z.int(),
    critical: z.boolean(),
    fumble: z.boolean(),
    died: z.boolean(),
    attacks: z.array(wireAttackSchema),
    targetHealth: healthBarSchema.nullable(),
  })
  .refine((e) => hasBarOnlyWhen(e.hit, e.targetHealth), TARGET_HEALTH_MISMATCH)

// 공격 관찰자 통지 — 플레이어 공격 명령이 게이트를 통과할 때마다 **공격자를 뺀** 같은 방 점유자
// 전원에게 1건씩 발생시킨다. 공격자 본인은 combat:attacked(핸들러 반환)로 받으므로 타입으로 본인/
// 관찰을 나눈다(D2 — combat:round 선례). 클라이언트가 매번 자기 id와 비교할 필요가 없다.
// 빗맞음 공격도 보낸다(D4) — 포트 와이어에 "첫 교전" 판정이 없어, 매 공격을 알려 관찰자가 교전
// 사실을 놓치지 않게 한다. 오라클(첫 교전만 알림)과의 의도된 divergence다.
//
// 대상 식별(targetInstanceId·targetName)과 top-level 집계(hit·damage·critical·died)·attacks는
// combat:attacked와 같은 의미·같은 값이다. 다만 top-level fumble과 targetHealth는 싣지 않는다 — 공격자 본인
// 정보라서다. 타격별 fumble은 attacks[]에 그대로 남는다(원소 스키마를 combat:attacked와 공유한다).
// 관찰자 문장 "무기를 떨어뜨렸습니다"는 원소의 weaponDropped가 대응한다. durabilityHit은 내구도를
// 1 깎는 굴림 결과일 뿐 파손 신호가 아니다 — 오라클도 이 굴림을 방에 알리지 않는다.
//
// correlationId는 싣지 않는다 — 다른 사람이 일으킨 상태 통지라 수신자의 요청과 짝지을 것이 없다.
// 공격자 이름은 방 뷰와 같은 이름 리졸버로 해석하며, 해석되지 않으면 서버가 이 통지를 생략한다.
export const combatObservedEventSchema = z.strictObject({
  type: z.literal('combat:observed'),
  attacker: z.strictObject({ characterId: z.string().min(1), name: z.string().min(1) }),
  targetInstanceId: z.string().min(1),
  targetName: z.string().min(1),
  hit: z.boolean(),
  damage: z.int(),
  critical: z.boolean(),
  died: z.boolean(),
  attacks: z.array(wireAttackSchema),
})

// 선공 시작 통지 — 공격형 몬스터가 몬스터 tick에서 방의 플레이어 하나를 선공 표적으로 골라 적대를
// 걸 때마다 1건 발생시킨다. 방 점유자 전원(표적 포함)에게 **같은 페이로드**를 보낸다 — combat:observed
// 처럼 본인/관찰을 타입으로 나누지 않고, 클라이언트가 target.characterId를 자기 id와 비교해 문구
// (당신을 공격 / 다른 이를 공격)를 고른다. 선공 tick에는 타격이 없으므로 결과 필드를 싣지 않는다 —
// 실제 타격은 다음 행동 시각의 combat:round가 알린다.
//
// correlationId는 싣지 않는다 — 조작 응답이 아닌 tick 통지(상태 이벤트)다. 몬스터 식별은
// instanceId·표시 이름, 표적 식별은 characterId·이름이다. 표적·몬스터 이름이 해석되지 않으면(빈
// 문자열 포함) 서버가 이 통지를 생략한다.
export const combatAggroEventSchema = z.strictObject({
  type: z.literal('combat:aggro'),
  creature: z.strictObject({ instanceId: z.string().min(1), name: z.string().min(1) }),
  target: z.strictObject({ characterId: z.string().min(1), name: z.string().min(1) }),
})

// 경험치 흡수 관찰자 통지 — 몬스터의 근접이 경험치를 흡수하면 **표적을 뺀** 같은 방 점유자에게 1건씩 발생시킨다.
// 표적 본인은 combat:round의 expDrained로 받는다. 양은 싣지 않는다 — 원본도 방에는 사실만 알린다.
// 표적이 투명해 보이지 않는 관찰자에게는 보내지 않고, 이름이 비면 combat:aggro처럼 통지를 생략한다.
export const combatDrainObservedEventSchema = z.strictObject({
  type: z.literal('combat:drainObserved'),
  creature: z.strictObject({ instanceId: z.string().min(1), name: z.string().min(1) }),
  target: z.strictObject(occupantRefShape),
})

// 몬스터 tick 라운드 결과 통지 — 몬스터가 행동한 라운드마다 라운드 수신자(표적·반격자) 각자에게
// 1건씩 발생시킨다. correlationId는 싣지 않는다(조작 응답이 아닌 tick 통지 — 상태 이벤트).
//
// 와이어 계약은 **수신자별 투영**이다 — 같은 라운드라도 수신자마다 값이 다르다. 서버 통지기가
// 라운드 보고서의 표적 id·반격 목록으로 수신자마다 received·counter·youDied를 만든다.
// - received: 수신자가 표적이 아니면(반격만 한 플레이어) null. 표적이면 몬스터 행동 — 근접은
//   kind 'melee'(빗맞음은 hit false·damage 0, 사망 취소 상태 표적도 damage 0), 시전은 kind 'cast'에
//   표적이 실제로 잃은 HP(피해 없는 시전은 0)만 싣는다. 근접의 expDrained는 흡수로 실제로 잃은 경험치다 —
//   발동하지 않았으면 null, 발동했지만 가진 경험치가 없었으면 0이다.
// - counter: 수신자가 이번 라운드에 반격을 굴리지 않았으면 null. targetHealth는 자기 반격 직후 몬스터의 체력
//   막대다(빗나가면 null, v95).
// - monsterDied: 이번 라운드에 몬스터가 죽었는지. youDied: 수신자가 이번 라운드에 사망 seam을 거쳤는지.
//
// combat:attacked(플레이어 공격 명령에 대한 오프너 응답)와는 별개 이벤트다(D2) — 몬스터 쪽 라운드를
// 한 메시지로 묶어 순서와 사망 표시를 맞춘다. 몬스터 식별은 combat:attacked와 같은 instanceId·표시
// 이름 관용구이고, damage에 하한을 두지 않는 것도 combat:attacked 선례다(값 범위 해석은 전투 규칙).
export const combatRoundEventSchema = z.strictObject({
  type: z.literal('combat:round'),
  creatureInstanceId: z.string().min(1),
  creatureName: z.string().min(1),
  received: z.union([
    z.null(),
    z.strictObject({
      kind: z.literal('melee'),
      ...strikeResultShape,
      expDrained: z.int().min(0).nullable(),
    }),
    z.strictObject({ kind: z.literal('cast'), damage: z.int() }),
  ]),
  counter: counterSchema.nullable(),
  monsterDied: z.boolean(),
  youDied: z.boolean(),
})

// 도망 결과 — combat:flee 명령이 출구 판정까지 간 경우 **본인에게만** 1회 발생시킨다(핸들러 반환).
// 비전투 등 명령 전제가 틀린 거부는 이 이벤트가 아니라 error{rule_rejected}다.
// 자동 도주 경로(#198)도 같은 이벤트를 낸다 — 몬스터 근접 명중 뒤 도망수치·공포 판정이 도망하면 연결 계층이
// 명령과 같은 실행 코어의 결과를 아래 응답 순서 그대로 본인에게 push한다(D3). 자동임을 표시하는 필드는 두지
// 않는다(D11 — 클라이언트 분류도 명령 경로와 같다). 자동 경로의 실행 실패는 이벤트 없이 서버 로그로만 남는다.
// outcome은 kind 판별 유니언이다(오라클 command7.c flee() 문구에 대응 — 표시는 클라 describeEvent 담당).
// - fled: 도망 성공. direction은 떠난 출구 이름(ExitEdge.name)이다.
// - failed: 후보 출구가 없거나 모든 굴림이 실패해 그 자리에 남았다("겁에 질려 다리가 떨어지지 않습니다").
// - bounced: 출구는 정했지만 대상 방(지도 없음·레벨 제한·정원)에 막혀 되돌아왔다. reason은 표시 문구다.
// expLost는 이번 도망으로 잃은 경험치(팔라딘 level>20)다. bounced여도 손실은 유지된다.
// 응답 순서: fled는 combat:flee → (잃었으면) character:stats → 도착 방 world:room,
// failed·bounced는 combat:flee → (잃었으면) character:stats다.
// correlationId는 싣지 않는다 — 상태 이벤트라 거부만 error로 상관 키를 반향한다(combat:attacked 선례).
export const combatFleeEventSchema = z.strictObject({
  type: z.literal('combat:flee'),
  outcome: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('fled'), direction: z.string().min(1) }),
    z.strictObject({ kind: z.literal('failed') }),
    z.strictObject({ kind: z.literal('bounced'), reason: z.string().min(1) }),
  ]),
  expLost: z.int().min(0),
})

// 무기 떨굼 통지 — 공격 실수로 든 무기를 떨어뜨렸을 때 **본인에게만** 1회 발생한다(오라클 "당신은 무기를
// 떨어뜨렸습니다."). 원본 문구에 인자가 없어 필드가 없다. 착용이 풀린 무기는 앞서 오는 inventory:updated가
// 알린다. 상태 이벤트라 correlationId를 싣지 않는다.
export const combatWeaponDroppedEventSchema = z.strictObject({
  type: z.literal('combat:weaponDropped'),
})

// 잠력격발 본인 결과 — combat:upDmg 명령이 성공 굴림까지 간 경우 **본인에게만** 1회 발생시킨다(핸들러
// 반환). succeeded는 굴림 성공 여부다(오라클 command9.c up_dmg). 자격·사용 중·대기 거부는 이 이벤트가
// 아니라 error{rule_rejected}다. 성공 시 늘어난 최대치·회복된 현재치는 뒤이어 오는 character:stats가
// 알린다. 상태 이벤트라 correlationId를 싣지 않는다(world:hid 선례).
export const combatUpDmgResultEventSchema = z.strictObject({
  type: z.literal('combat:upDmgResult'),
  succeeded: z.boolean(),
})

// 잠력격발 관찰자 통지 — 같은 방의 **본인을 뺀** 점유자 전원에게 1건씩 발생한다(world:hideObserved 선례).
// actor는 occupantRefShape이고 succeeded는 combat:upDmgResult와 같다. 문장 전용이며 correlationId는 싣지
// 않는다.
export const combatUpDmgObservedEventSchema = z.strictObject({
  type: z.literal('combat:upDmgObserved'),
  actor: z.strictObject(occupantRefShape),
  succeeded: z.boolean(),
})

// 잠력격발 만료 통지 — 만료 정리 루틴이 효과를 정리했을 때 **본인에게만** 1회 발생한다(오라클 "당신의
// 기가 빠져나갑니다."). 원본 문구에 인자가 없어 필드가 없다. 기본 최대치로 돌아간 값은 뒤이어 오는
// character:stats가 알린다. 상태 이벤트라 correlationId를 싣지 않는다.
export const combatUpDmgExpiredEventSchema = z.strictObject({
  type: z.literal('combat:upDmgExpired'),
})
