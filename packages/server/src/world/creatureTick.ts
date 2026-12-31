import type { CreatureInstance, RoomNode } from 'shared'
import type { WorldTickSlot } from './worldClock.js'
import type { ActiveSet } from './activeSet.js'
import { isDue, scheduleNextAction } from './nextAction.js'
import { runAutonomic, neverFireRng, type AutonomicRng, type AutonomicResult } from './autonomic.js'
import { F_ISSET, MAGGRE, MGAGGR, MEAGGR } from './hexFlags.js'
import type { OnRoomChanged } from './roomChangedBinding.js'
import type { OnCreatureWandered } from './wanderNoticeBinding.js'

/**
 * 크리처 tick 슬롯 — WorldClock(1Hz)에 얹혀 활성 방의 next-action 도래 몬스터만 autonomic 처리한다(플랜 T3.3·T3.4).
 *
 * 매 초 `activeSet.activeRooms()`를 순회하고, 방마다 도래(`isDue`) 몬스터에 대해:
 *   1. `runAutonomic`(§3.1~3.4, 순수)으로 새 상태·부수효과 서술자를 계산한다.
 *   2. 방 상태를 적용한다(carve-out) — 몬스터 상태 교체, scavenge 아이템 이동, wander-out 제거.
 *      wander-out으로 방에서 실제로 뺐으면 splice 직후 `onCreatureRemoved`(비사망 소멸 훅)를 원래 몬스터
 *      객체와 방으로 부른다. 전투 레이어의 원장 폐기는 이 훅에 지연 바인딩된다(`creatureRemovedBinding.ts`).
 *      이어서 `onCreatureWandered`(배회 퇴장)를 떠난 몬스터마다 1회 부른다(`wanderNoticeBinding.ts`에 지연
 *      바인딩된다). 이미 방에서 빠진 몬스터(사망 등)에는 둘 다 부르지 않는다.
 *      훅 예외는 여기서 잡지 않는다 — 삼키는 책임은 주입하는 쪽에 있다.
 *   3. wander-out으로 소멸하지 않았으면 §3.5 조기종료 게이트를 평가하고, 통과(적 있거나 공격형)한
 *      몬스터에 대해서만 `onCombatTick` seam을 호출한다(E4-2 기본 no-op, 전투·어그로는 E6).
 *   4. next-action을 `now+cadence`로 재스케줄한다.
 *
 * 방 하나를 다 돈 뒤, 그 방에서 이번 tick에 wander-out으로 몬스터가 실제로 빠졌거나 scavenge로 바닥 아이템이
 * 몬스터에게 옮겨졌으면 `onRoomChanged(room)`을 **방당 1회** 부른다(같은 방에서 여러 마리가 바뀌어도 1회).
 * 표시 변화가 없으면(재생·재스케줄만) 부르지 않는다. 플레이어 이동 없이 방이 바뀌는 경로라, 같은 방
 * 점유자에게 새 방 뷰를 보낼 계기가 이 통지뿐이다(전송은 `roomChangedBinding.ts`에 지연 바인딩된다).
 * 배회 퇴장 통지(`onCreatureWandered`)는 몬스터를 뺄 때 나가므로 항상 이 통지보다 먼저다.
 * 전투 디스패치가 방에서 뺀 몬스터(사망 등)는 이 통지 대상이 아니다 — 그 방송은 전투 경로의 몫이다.
 *
 * tick 도중 비활성화된 방은 그 시점부터 동결한다: 앞 몬스터의 전투 처리(사망 seam의 부활 이동 →
 * onRoomLeft 훅의 deactivate)로 방이 비활성화되면, 같은 tick의 그 방 후속 몬스터는 autonomic·재스케줄·
 * 전투 디스패치를 받지 않는다(빈 방=시간 정지 규칙). `activeRooms()`·`room.creatures` 스냅샷 순회가
 * 이 전이를 보지 못하므로 몬스터마다 `isActive`를 다시 확인한다. 동결 전까지 변화가 있었다면 그 방도 통지한다
 * — 점유자가 없으면 방 송신이 아무에게도 가지 않으므로 안전하고, 남은 점유자(관전 등)는 실제 상태를 받는다.
 *
 * clock seam은 WorldClock이 담당하므로 이 슬롯은 tick 트리거를 알지 못한다(gameTime 선례). `now`는
 * WorldClock이 넘기는 tickSec다 — activeSet의 activatedAt도 동일 clock(tickSec) 기준으로 세팅돼야
 * 재생 소급 baseline 비교가 성립한다(Story 6 조립 지점이 activate()를 tickSec로 호출).
 */

/** 전투 디스패치 seam — §3.5 게이트 통과 몬스터에 대해 호출된다. E4-2 기본 no-op, E6이 대체. */
export type OnCombatTick = (creature: CreatureInstance, room: RoomNode) => void

/** 기본 전투 디스패치 — 아무 것도 하지 않는다(E6이 실 전투로 대체). */
export const defaultOnCombatTick: OnCombatTick = () => undefined

/**
 * 비사망 소멸 seam — 몬스터가 사망이 아닌 이유(wander-out)로 `room.creatures`에서 빠진 직후 호출된다.
 * 호출 시점에 그 몬스터는 이미 방 배열에 없다. 기본 no-op.
 */
export type OnCreatureRemoved = (creature: CreatureInstance, room: RoomNode) => void

/** 기본 비사망 소멸 통지 — 아무 것도 하지 않는다. */
const defaultOnCreatureRemoved: OnCreatureRemoved = () => undefined

/** creatureTick 슬롯 의존성. */
export interface CreatureTickDeps {
  /** 활성 방·활성화 시각 조회 seam(activeSet). */
  readonly activeSet: Pick<ActiveSet, 'activeRooms' | 'activatedAt' | 'isActive'>
  /** scavenge/wander 확률 굴림 seam(기본 neverFireRng — 결정적으로 실행되지 않음). */
  readonly rng?: AutonomicRng
  /** §3.5 게이트 통과 몬스터 전투 디스패치(기본 no-op). */
  readonly onCombatTick?: OnCombatTick
  /** 비사망 소멸(wander-out) 통지(기본 no-op). 예외를 삼키는 책임은 주입하는 쪽에 있다. */
  readonly onCreatureRemoved?: OnCreatureRemoved
  /** 배회 퇴장 통지 — wander-out으로 실제로 뺀 몬스터마다 1회(기본 no-op). 예외를 삼키는 책임은 주입하는 쪽에 있다. */
  readonly onCreatureWandered?: OnCreatureWandered
  /** 방 표시 변화(wander-out·scavenge) 통지 — 방당 1회(기본 no-op). 예외를 삼키는 책임은 주입하는 쪽에 있다. */
  readonly onRoomChanged?: OnRoomChanged
}

/** 기본 배회 통지 — 아무 것도 하지 않는다. */
const defaultOnCreatureWandered: OnCreatureWandered = () => undefined

/** 기본 방 표시 변화 통지 — 아무 것도 하지 않는다. */
const defaultOnRoomChanged: OnRoomChanged = () => undefined

/** 공격형 몬스터인지 — MAGGRE(무차별)·MGAGGR(선 공격)·MEAGGR(악 공격) 중 하나. */
function isAggressive(flags: string): boolean {
  return F_ISSET(flags, MAGGRE) || F_ISSET(flags, MGAGGR) || F_ISSET(flags, MEAGGR)
}

/**
 * autonomic 결과를 방 상태에 적용한다(carve-out — tick 계층이 담당하는 in-place 변형).
 * 원본(`original`) 몬스터 객체를 방 배열에서 찾아 교체/제거한다.
 *
 * @returns 방 표시 내용이 바뀌었으면(몬스터를 실제로 뺐거나 바닥 아이템을 옮겼으면) `true`.
 */
function applyResult(
  room: RoomNode,
  original: CreatureInstance,
  result: AutonomicResult,
  now: number,
  onCreatureRemoved: OnCreatureRemoved,
  onCreatureWandered: OnCreatureWandered,
): boolean {
  const idx = room.creatures.indexOf(original)
  if (result.wanderOut) {
    // wander-out: 방·활성 시뮬레이션에서 몬스터 소멸(원본 free_crt). 활성집합은 방 단위라 별도 처리 불요.
    // 실제로 뺐을 때만 통지한다 — 방에 없던 몬스터를 통지하면 소멸하지 않은 개체의 원장이 폐기된다.
    if (idx < 0) return false
    room.creatures.splice(idx, 1)
    onCreatureRemoved(original, room)
    onCreatureWandered(room, original, { change: 'left' })
    return true
  }
  const updated = result.creature
  let moved = false
  // scavenge: 방 바닥 아이템을 몬스터 인벤토리로 이동(새 배열로 교체 — 원본 aliasing 회피).
  if (result.scavenge !== undefined) {
    const [item] = room.items.splice(result.scavenge.itemIndex, 1)
    if (item !== undefined) {
      updated.inventory = [...updated.inventory, item]
      moved = true
    }
  }
  scheduleNextAction(updated, now)
  if (idx >= 0) room.creatures[idx] = updated
  return moved
}

export function createCreatureTick(deps: CreatureTickDeps): WorldTickSlot {
  const rng = deps.rng ?? neverFireRng
  const onCombatTick = deps.onCombatTick ?? defaultOnCombatTick
  const onCreatureRemoved = deps.onCreatureRemoved ?? defaultOnCreatureRemoved
  const onCreatureWandered = deps.onCreatureWandered ?? defaultOnCreatureWandered
  const onRoomChanged = deps.onRoomChanged ?? defaultOnRoomChanged

  return {
    name: 'creatureTick',
    intervalSec: 1,
    run(tickSec: number): void {
      const now = tickSec
      for (const room of deps.activeSet.activeRooms()) {
        const activatedAt = deps.activeSet.activatedAt(room.roomId) ?? now
        let changed = false
        // 스냅샷 순회 — wander-out이 room.creatures를 변형하므로 원본 배열을 직접 순회하지 않는다.
        for (const creature of [...room.creatures]) {
          // tick 도중 비활성화된 방은 그 시점부터 동결한다(헤더 참조).
          if (!deps.activeSet.isActive(room.roomId)) break
          if (!isDue(creature, now)) continue
          const result = runAutonomic(creature, { now, activatedAt, room, rng })
          if (applyResult(room, creature, result, now, onCreatureRemoved, onCreatureWandered)) {
            changed = true
          }
          if (result.wanderOut) continue // 소멸한 몬스터는 전투 디스패치 대상이 아니다.
          // §3.5 조기종료 게이트 — 적 없고 비공격형이면 전투 디스패치 없이 종료.
          const updated = result.creature
          if (updated.enemies.length === 0 && !isAggressive(updated.flags)) continue
          onCombatTick(updated, room)
        }
        // 방당 1회 — 동결로 순회를 멈췄어도 그 전까지의 변화는 통지한다(헤더 참조).
        if (changed) onRoomChanged(room)
      }
    },
  }
}
