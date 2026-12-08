import { expect } from 'vitest'
import {
  SPELL_NO,
  emptySpellStore,
  serverEventSchema,
  setKnown,
  spellByNo,
  type ClientCommand,
  type ServerEvent,
} from 'shared'
import { ospOrThrow } from '../magic/offensiveSpell.testutil.js'

/**
 * 주문 시전 테스트 공용 픽스처(test-only) — 라이브 통합(`castLiveWorld.integration`·`castLiveWorld.save.integration`·
 * `castLiveWorld.e2e`)과 게이트·핸들러 단위(`castGates.test`·`handlers/cast.test`·`handlers/castSupport.test`)가
 * 함께 쓴다. 굴림 값은 스크립트 큐(`scriptedCombatRng.testutil`)에 싣는 값이다.
 */

/** 삭풍(SHURTS) 주문번호. */
export const SHURTS = SPELL_NO.SHURTS
/** 삭풍 카탈로그 osp(WIND, 1d8, mp 3). */
export const SHURTS_OSP = ospOrThrow(SHURTS)
/** spell_fail 통과 굴림 — chance ≥ 1이면 성공. */
export const CAST_OK = 1
/** 삭풍 피해 주사위 최댓값 `rng(1,8)`. */
export const SHURTS_MAX = SHURTS_OSP.sdice

/** 카탈로그 한국어 주문명 — 테스트가 이름을 직접 적지 않고 조회한다. 없는 번호면 던진다. */
export function nameOf(spellNo: number): string {
  const entry = spellByNo(spellNo)
  if (entry === undefined) throw new Error(`카탈로그에 없는 주문: ${spellNo}`)
  return entry.koreanName
}

/** 지정 주문만 습득한 주문 저장소 — 빈 저장소에 `setKnown`을 차례로 적용한다. */
export function knownSpells(...spellNos: readonly number[]): number[] {
  return spellNos.reduce((store, no) => setKnown(store, no), emptySpellStore())
}

/** `progress:cast` 명령 팩토리 — 와이어 계약 필드만 싣는다. */
export function castCommand(
  spell: string,
  extra: {
    target?: string
    ordinal?: number
    instanceId?: string
    characterId?: string
    id?: string
  } = {},
): ClientCommand {
  return { type: 'progress:cast', spell, ...extra }
}

/** 각 이벤트가 와이어 스키마(`serverEventSchema`)를 통과하는지 단언한다. */
export function expectWireValid(events: readonly ServerEvent[]): void {
  for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
}
