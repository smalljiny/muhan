import type { Character } from 'shared'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { CombatTickDeps } from '../combat/combatTick.js'
import { syncProficiency } from '../combat/proficiencySync.js'
import { lowerProficiency } from '../progression/proficiencyLoss.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { isolateCall, safeLogError, type IsolateLogger } from './isolate.js'

/**
 * 몬스터의 경험치 흡수 확정 — 굴린 양을 라이브 문서의 경험치로 자르고, 뺀 양만큼 숙련도 줄인다
 * (update.c:426-436).
 *
 * 전투상태에는 경험치가 없어 상한을 여기서 적용한다. 뒤이은 사망 처리와 되쓰기는 라이브 문서를 다시 읽으므로
 * 여기서 등록한 값에서 이어진다. 원본처럼 레벨은 내리지 않는다.
 */

/** 전투 틱이 부르는 흡수 통지 — `CombatTickDeps`의 seam과 같은 타입이다. */
export type DrainExperience = NonNullable<CombatTickDeps['drainExperience']>

export interface ExperienceDrainDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  readonly markCharacterDirty: MarkCharacterDirty
  readonly logger: IsolateLogger
}

interface Drained {
  readonly amount: number
  readonly character: Character
  readonly proficiencyChanged: boolean
}

/** 줄어든 문서를 등록한다. 뺄 것이 없으면(미등록·경험치 0) 아무것도 바꾸지 않고 `null`을 돌려준다. */
function registerDrained(
  liveRegistry: ExperienceDrainDeps['liveRegistry'],
  characterId: string,
  rolled: number,
): Drained | null {
  const live = liveRegistry.get(characterId)
  if (live === undefined) return null
  const amount = Math.min(rolled, live.character.experience)
  if (amount <= 0) return null
  const paid = { ...live.character, experience: live.character.experience - amount }
  const character = lowerProficiency(paid, amount)
  liveRegistry.register({ ...live, character })
  return { amount, character, proficiencyChanged: character !== paid }
}

/**
 * 흡수 확정 함수를 만든다. 예외는 기록하고 삼켜 라운드를 끊지 않는다. 등록까지 끝나지 못했으면 문서가 그대로이므로
 * 0을, 그 뒤 단계가 던지면 이미 뺀 양을 돌려준다.
 */
export function createExperienceDrain(deps: ExperienceDrainDeps): DrainExperience {
  const { liveRegistry, combatRegistry, markCharacterDirty } = deps
  const logError = safeLogError(deps.logger)

  return (characterId, rolled) => {
    const message = (step: string): string => `경험치 흡수 단계 실패(${step})`
    const isolateStep = (step: string, work: () => void): boolean =>
      isolateCall(logError, { step, characterId }, message(step), work)

    let drained: Drained | null
    try {
      drained = registerDrained(liveRegistry, characterId, rolled)
    } catch (err) {
      logError({ err, step: 'register', characterId }, message('register'))
      return 0
    }
    if (drained === null) return 0
    const { amount, character, proficiencyChanged } = drained

    if (proficiencyChanged) {
      isolateStep('syncProficiency', () => {
        const state = combatRegistry.get(characterId)
        if (state !== undefined) syncProficiency(state, character)
      })
    }
    isolateStep('markCharacterDirty', () => markCharacterDirty(characterId, character))
    return amount
  }
}
