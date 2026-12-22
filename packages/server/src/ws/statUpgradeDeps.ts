import { defaultCombatRng } from '../combat/dice.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { StatUpgradeHandlerDeps } from './handlers/statUpgrade.js'
import type { TrainHandlerDeps } from './handlers/train.js'
import { createWorldAnnouncer } from './worldNotice.js'

/**
 * 향상 명령 의존 묶음을 조립한다(stat-upgrade-purchase 스펙 §3.1, D11·D13).
 *
 * - 라이브·전투 레지스트리·마킹·시계는 수련 deps 인스턴스를 참조 그대로 싣는다.
 * - `announce`는 시전 deps에서 만든 전 서버 공지 송신기다(수련 공지와 같은 생산자).
 * - `mrand`는 부팅과 같은 전투 RNG다(`[min, max]` 양끝 포함).
 */
export function assembleStatUpgradeDeps(
  trainDeps: TrainHandlerDeps,
  castDeps: CastHandlerDeps,
): StatUpgradeHandlerDeps {
  return { ...trainDeps, announce: createWorldAnnouncer(castDeps), mrand: defaultCombatRng }
}
