import type { CreatureInstance, RoomNode } from 'shared'
import type { WorldTickSlot } from './worldClock.js'
import type { ActiveSet } from './activeSet.js'
import { isDue, scheduleNextAction } from './nextAction.js'
import { runAutonomic, neverFireRng, type AutonomicRng, type AutonomicResult } from './autonomic.js'
import { F_ISSET, MAGGRE, MGAGGR, MEAGGR } from './hexFlags.js'

/**
 * 크리처 tick 슬롯 — WorldClock(1Hz)에 얹혀 활성 방의 next-action 도래 몬스터만 autonomic 처리한다(플랜 T3.3·T3.4).
 *
 * 매 초 `activeSet.activeRooms()`를 순회하고, 방마다 도래(`isDue`) 몬스터에 대해:
 *   1. `runAutonomic`(§3.1~3.4, 순수)으로 새 상태·부수효과 서술자를 계산한다.
 *   2. 방 상태를 적용한다(carve-out) — 몬스터 상태 교체, scavenge 아이템 이동, wander-out 제거.
 *      wander-out으로 방에서 실제로 뺐으면 splice 직후 `onCreatureRemoved`(비사망 소멸 훅)를 원래 몬스터
 *      객체와 방으로 부른다. 전투 레이어의 원장 폐기는 이 훅에 지연 바인딩된다(`creatureRemovedBinding.ts`).
 *      훅 예외는 여기서 잡지 않는다 — 바인딩된 핸들러가 스스로 삼킨다(liveWorldWiring).
 *   3. wander-out으로 소멸하지 않았으면 §3.5 조기종료 게이트를 평가하고, 통과(적 있거나 공격형)한
 *      몬스터에 대해서만 `onCombatTick` seam을 호출한다(E4-2 기본 no-op, 전투·어그로는 E6).
 *   4. next-action을 `now+cadence`로 재스케줄한다.
 *
 * tick 도중 비활성화된 방은 그 시점부터 동결한다: 앞 몬스터의 전투 처리(사망 seam의 부활 이동 →
 * onRoomLeft 훅의 deactivate)로 방이 비활성화되면, 같은 tick의 그 방 후속 몬스터는 autonomic·재스케줄·
 * 전투 디스패치를 받지 않는다(빈 방=시간 정지 규칙). `activeRooms()`·`room.creatures` 스냅샷 순회가
 * 이 전이를 보지 못하므로 몬스터마다 `isActive`를 다시 확인한다.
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
}

/** 공격형 몬스터인지 — MAGGRE(무차별)·MGAGGR(선 공격)·MEAGGR(악 공격) 중 하나. */
function isAggressive(flags: string): boolean {
  return F_ISSET(flags, MAGGRE) || F_ISSET(flags, MGAGGR) || F_ISSET(flags, MEAGGR)
}

/**
 * autonomic 결과를 방 상태에 적용한다(carve-out — tick 계층이 담당하는 in-place 변형).
 * 원본(`original`) 몬스터 객체를 방 배열에서 찾아 교체/제거한다.
 */
function applyResult(
  room: RoomNode,
  original: CreatureInstance,
  result: AutonomicResult,
  now: number,
  onCreatureRemoved: OnCreatureRemoved,
): void {
  const idx = room.creatures.indexOf(original)
  if (result.wanderOut) {
    // wander-out: 방·활성 시뮬레이션에서 몬스터 소멸(원본 free_crt). 활성집합은 방 단위라 별도 처리 불요.
    // 실제로 뺐을 때만 통지한다 — 방에 없던 몬스터를 통지하면 소멸하지 않은 개체의 원장이 폐기된다.
    if (idx >= 0) {
      room.creatures.splice(idx, 1)
      onCreatureRemoved(original, room)
    }
    return
  }
  const updated = result.creature
  // scavenge: 방 바닥 아이템을 몬스터 인벤토리로 이동(새 배열로 교체 — 원본 aliasing 회피).
  if (result.scavenge !== undefined) {
    const [item] = room.items.splice(result.scavenge.itemIndex, 1)
    if (item !== undefined) updated.inventory = [...updated.inventory, item]
  }
  scheduleNextAction(updated, now)
  if (idx >= 0) room.creatures[idx] = updated
}

export function createCreatureTick(deps: CreatureTickDeps): WorldTickSlot {
  const rng = deps.rng ?? neverFireRng
  const onCombatTick = deps.onCombatTick ?? defaultOnCombatTick
  const onCreatureRemoved = deps.onCreatureRemoved ?? defaultOnCreatureRemoved

  return {
    name: 'creatureTick',
    intervalSec: 1,
    run(tickSec: number): void {
      const now = tickSec
      for (const room of deps.activeSet.activeRooms()) {
        const activatedAt = deps.activeSet.activatedAt(room.roomId) ?? now
        // 스냅샷 순회 — wander-out이 room.creatures를 변형하므로 원본 배열을 직접 순회하지 않는다.
        for (const creature of [...room.creatures]) {
          // tick 도중 비활성화된 방은 그 시점부터 동결한다(헤더 참조).
          if (!deps.activeSet.isActive(room.roomId)) break
          if (!isDue(creature, now)) continue
          const result = runAutonomic(creature, { now, activatedAt, room, rng })
          applyResult(room, creature, result, now, onCreatureRemoved)
          if (result.wanderOut) continue // 소멸한 몬스터는 전투 디스패치 대상이 아니다.
          // §3.5 조기종료 게이트 — 적 없고 비공격형이면 전투 디스패치 없이 종료.
          const updated = result.creature
          if (updated.enemies.length === 0 && !isAggressive(updated.flags)) continue
          onCombatTick(updated, room)
        }
      }
    },
  }
}
