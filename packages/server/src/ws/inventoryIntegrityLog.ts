import type { ObjectInstance } from 'shared'
import { diagnoseInventory, type InventoryIntegrityReport } from '../items/inventoryIntegrity.js'
import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import { isolateCall, safeLogError } from './presenceBroadcaster.js'

/**
 * 세션 진입 아이템 결합 진단의 로그 형식(#197 스펙 §3.5 G3) — 진입 래퍼(`liveWorldWiring.ts`의 `entry.place`)가
 * 라이브 엔트리를 새로 등록할 때 1회 부른다. 형식을 이 파일에 모아 래퍼에는 호출 한 줄만 남긴다.
 *
 * 로그는 종류별 1건 `warn({ characterId, count, items }, 메시지)`다. `items`는 앞 `MAX_LOGGED_ITEMS`개까지
 * `{ _id, objnum, slot }`만 싣고 초과분은 `count`(전체 개수)로만 알린다 — 인스턴스 전체 문서(`owner` 등)는
 * 싣지 않고, 소유자는 최상위 `characterId`로만 식별한다. 목록이 비면 그 종류는 로그를 내지 않는다.
 */

/** 경고 1건에 싣는 항목 수 상한. 초과분은 `count`로만 드러난다. */
export const MAX_LOGGED_ITEMS = 20

const MESSAGES: Readonly<Record<keyof InventoryIntegrityReport, string>> = {
  unresolved: 'inventory: 템플릿 미해석 인스턴스 — 조회에서 조용히 빠진다',
  invalidSlot: 'inventory: 착용인데 slot이 무효인 인스턴스 — 이름으로 지목할 수 없다',
}

/** 진단 결과를 종류별 경고 1건씩 남긴다. 빈 종류는 로그 없음. 로거 예외는 호출자로 전파된다. */
export function logInventoryIntegrity(
  logger: Pick<EntryLogger, 'warn'>,
  characterId: string,
  report: InventoryIntegrityReport,
): void {
  for (const kind of ['unresolved', 'invalidSlot'] as const) {
    const instances = report[kind]
    if (instances.length === 0) continue
    const items = instances
      .slice(0, MAX_LOGGED_ITEMS)
      .map(({ _id, objnum, slot }) => ({ _id, objnum, slot }))
    logger.warn({ characterId, count: instances.length, items }, MESSAGES[kind])
  }
}

/**
 * 진단 → 로그를 한 번에 하고 **어떤 예외도 던지지 않는다** — 관측이 진입(전투상태 등록 포함)을 막지
 * 않게 한다. 진단·경고 로그가 던지면 `{ err, step: 'inventoryIntegrity', characterId }` error 로그 1건으로
 * 삼키고, 그 error 로그마저 던지면 `safeLogError`가 삼킨다.
 */
export function reportInventoryIntegrity(
  logger: EntryLogger,
  characterId: string,
  inventory: readonly ObjectInstance[],
  index: ObjectTemplateIndex,
): void {
  isolateCall(
    safeLogError(logger),
    { step: 'inventoryIntegrity', characterId },
    'inventory: 진입 결합 진단 실패 — 진입은 계속한다',
    () => logInventoryIntegrity(logger, characterId, diagnoseInventory(inventory, index)),
  )
}
