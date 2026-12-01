import type { RoomNode } from 'shared'
import { clearCharacterEnmity } from '../combat/clearCharacterEnmity.js'
import type { CreatureLedgers } from '../combat/creatureLedgers.js'
import type { OnCreatureRemoved } from '../world/creatureTick.js'
import { isolateCall, safeLogError, type PresenceBroadcasterLogger } from './presenceBroadcaster.js'

/**
 * enmityLifecycleWiring — 원장·적 목록 수명의 조립 조각 두 개(#197 G2a·G2c). `createLiveWorldWiring`이 공유
 * 원장 라우터(`ledgers`)를 넘겨 1회씩 만든다 — 공격 핸들러·전투 tick·사망 seam이 쓰는 것과 **같은 인스턴스**여야
 * 한다. 다른 인스턴스를 주면 폐기·정리가 빈 라우터를 상대로 일어나 조용히 아무것도 하지 않는다.
 *
 * 두 조각 모두 **어떤 경우에도 던지지 않는다**. 하나는 creatureTick이 try/catch 없이 부르는 훅이고, 다른 하나는
 * 세션 종결의 점유 해제 앞에서 불리기 때문이다.
 */

/**
 * 비사망 소멸 핸들러를 만든다(#197 스펙 §3.3·G2a). wander-out으로 방에서 빠진 몬스터의 원장을 공유
 * 라우터에서 폐기한다 — 사망 seam의 폐기와 같은 인스턴스다.
 *
 * 예외는 핸들러가 스스로 삼키고 `{ err, step: 'onCreatureRemoved', creatureInstanceId, roomId }` 로그 1건을
 * 남긴다. creatureTick은 훅을 try/catch 없이 부르므로, 올리면 그 tick의 나머지 방·몬스터가 건너뛰어진다.
 *
 * 식별자(`roomId`·`instanceId`)는 `try` **안에서** 한 번씩만 읽어 지역 변수에 담고, catch는 그 변수만
 * 로그에 싣는다. `try` 밖에서 읽거나 catch에서 다시 읽으면 던지는 getter가 핸들러 밖으로 예외를 올린다.
 * 읽기에 실패한 식별자는 `undefined`로 남는다.
 */
export function createCreatureRemovedHandler(
  ledgers: Pick<CreatureLedgers, 'discard'>,
  logger: PresenceBroadcasterLogger,
): OnCreatureRemoved {
  const logError = safeLogError(logger)
  return (creature, room) => {
    let roomId: number | undefined
    let creatureInstanceId: string | undefined
    try {
      roomId = room.roomId
      creatureInstanceId = creature.instanceId
      ledgers.discard(creatureInstanceId)
    } catch (err) {
      logError(
        { err, step: 'onCreatureRemoved', creatureInstanceId, roomId },
        '비사망 소멸 원장 폐기 실패 — 이 몬스터만 건너뛴다',
      )
    }
  }
}

/**
 * 세션 종결 적대 정리를 만든다(#197 스펙 §3.4b·G2c) — 월드 그래프 전 방의 몬스터에서 그 캐릭터의 적 항목과
 * 원장 항목을 짝으로 지운다(`combat/clearCharacterEnmity.ts`). 진입 래퍼의 `release`가 점유 해제·전투상태 제거
 * **앞에서** 부른다.
 *
 * 예외는 삼키고 `{ err, step: 'clearCharacterEnmity', characterId }` 로그 1건을 남긴다 — 방 하나에 속하지
 * 않는 정리라 `roomId`가 없다. 던지게 두면 뒤따르는 점유 해제와 전투상태 제거가 건너뛰어져 종결된 캐릭터가
 * 방에 남는다.
 *
 * 격리 단위는 정리 함수 호출 **전체**다(의도). 손상된 몬스터 하나가 던지면 그 뒤에 순회할 방·몬스터는 이번
 * 종결에서 정리되지 않고 로그 1건만 남는다. 몬스터 단위로 더 잘게 격리하지 않는 이유: 정리 함수가 로거를
 * 모르는 순수 함수로 남고, 손상 데이터는 이 로그로 드러나 고칠 대상이 된다(정상 데이터에서는 던질 경로가 없다).
 *
 * 비용은 종결 1회당 전 방 순회 1회다. shutdown은 등록된 세션 수만큼 반복한다.
 */
export function createReleaseEnmityCleanup(
  worldGraph: ReadonlyMap<number, RoomNode>,
  ledgers: Pick<CreatureLedgers, 'forget'>,
  logger: PresenceBroadcasterLogger,
): (characterId: string) => void {
  const logError = safeLogError(logger)
  return (characterId) => {
    isolateCall(
      logError,
      { step: 'clearCharacterEnmity', characterId },
      '세션 종결 적대 정리 실패 — 점유 해제와 전투상태 제거는 계속한다',
      () => clearCharacterEnmity(worldGraph.values(), ledgers, characterId),
    )
  }
}
