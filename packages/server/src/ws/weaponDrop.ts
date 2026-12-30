import type { ObjectInstance } from 'shared'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { ResolveContext } from '../combat/resolveAttack.js'
import { replaceById } from '../items/containerContents.js'
import { unequip } from '../items/equip.js'
import { findWieldedPair } from '../items/equipStats.js'
import { pairObjects } from '../items/objectPairing.js'
import type { MarkObjectDirty } from '../save/markObjectDirty.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { isolateCall, safeLogError, type IsolateLogger } from './isolate.js'

/** 공격 실수로 떨어뜨린 무기의 착용을 푼다(command5.c:302-313). 무기는 소지품의 같은 자리에 남는다. */

/** 타격 해석이 부르는 떨굼 함수 — `ResolveContext`의 seam과 같은 타입이다. */
export type DropWeapon = NonNullable<ResolveContext['dropWeapon']>

interface WeaponDropDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly markObjectDirty: MarkObjectDirty
  readonly logger: IsolateLogger
}

/** 반영할 값 — 상태를 바꾸기 전에 모두 계산한다. */
interface PreparedDrop {
  readonly weapon: ObjectInstance
  readonly live: LiveCharacter
  readonly thaco: number
}

/** 라이브 문서나 든 무기가 없으면 던진다. 명중 수치는 전투 조립과 같은 규칙으로 구한다. */
function prepareDrop(
  liveRegistry: WeaponDropDeps['liveRegistry'],
  state: PlayerCombatState,
): PreparedDrop {
  const current = liveRegistry.get(state.characterId)
  if (current === undefined) throw new Error('라이브 엔트리가 없다')
  const wielded = findWieldedPair(pairObjects(current.inventory))
  if (wielded === undefined) throw new Error('든 무기가 없다')
  const weapon = unequip(wielded.instance)
  const live = { ...current, inventory: replaceById(current.inventory, weapon) }
  return { weapon, live, thaco: assemblePlayerCombatState(live, state.flags).thaco }
}

/**
 * 떨굼 함수를 만든다. 내부 상태가 없어 공격 명령과 전투 tick이 각각 만들어도 된다.
 *
 * 진행 중인 라운드가 전투상태 객체를 쥐고 있어 같은 객체에 대입한다. armor는 원본처럼 다음 조립에서 바뀐다.
 * 등록까지 끝나지 못하면 아무것도 바꾸지 않고 `undefined`를, 저장 표시만 던지면 이미 벗긴 문서를 돌려준다.
 * 예외는 기록하고 삼킨다.
 */
export function createWeaponDrop(deps: WeaponDropDeps): DropWeapon {
  const { liveRegistry, markObjectDirty } = deps
  const logError = safeLogError(deps.logger)

  return (state) => {
    const { characterId } = state
    const isolateStep = (step: string, work: () => void): boolean =>
      isolateCall(logError, { step, characterId }, `무기 떨굼 단계 실패(${step})`, work)

    let dropped: ObjectInstance | undefined
    isolateStep('unequip', () => {
      const { weapon, live, thaco } = prepareDrop(liveRegistry, state)
      liveRegistry.register(live)
      state.weapon = null
      state.thaco = thaco
      dropped = weapon
      isolateStep('markObjectDirty', () => markObjectDirty(weapon))
    })
    return dropped
  }
}
