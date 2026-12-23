import type { EntryLogger } from '../world/liveCharacterEntry.js'
import { createFamilySweep, type FamilySweepDeps } from './familySweep.js'

/**
 * 패거리 표 캐시의 주기 갱신과 소속 점검을 함께 시작하고, 둘을 함께 멈추는 함수를 돌려준다
 * (family-sweep-recovery 스펙 §3.3).
 *
 * 부팅은 테스트가 부를 수 없다. 종료 절차가 돌려받은 함수로만 멈추므로 부팅에서 시작을 지우면 컴파일되지 않는다.
 * 돌려준 함수는 여러 번 불러도 안전하다.
 */
export function startFamilyUpkeep(
  deps: FamilySweepDeps,
  logger: Pick<EntryLogger, 'warn'>,
): () => void {
  const { directory } = deps.store
  const sweep = createFamilySweep(deps)
  directory.start((err) => logger.warn({ err }, '패거리 표 갱신 실패'))
  sweep.start((err, target) => logger.warn({ err, ...target }, '패거리 소속 점검 실패'))
  return () => {
    directory.stop()
    sweep.stop()
  }
}
