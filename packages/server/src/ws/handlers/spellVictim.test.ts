import { describe, it, expect } from 'vitest'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { makeErrorEvent } from '../serverEvent.js'
import { prepareSpellVictim, spellVictimMissing } from './spellVictim.js'

/**
 * 사람 대상 주문의 피해자 준비 — 라이브 엔트리 조회와 전투상태 재조립, 둘 중 하나라도 없을 때의 실패 응답.
 * 레지스트리는 실물을 쓴다(등록 여부가 계약이다).
 */

const NOW = 100
const VICTIM_ID = 'char-2'

function victimEntry(level = 1) {
  return { character: makeCharacter({ _id: VICTIM_ID, level }), inventory: [] }
}

function registries() {
  return {
    liveRegistry: createLiveCharacterRegistry(),
    combatRegistry: createCombatRegistry(),
  }
}

/** 옛 문서로 조립해 hp·mp·대기시간을 바꿔 둔 등록 상태. */
function staleState() {
  return {
    ...assemblePlayerCombatState(victimEntry(), NO_FLAGS),
    hpCurrent: 3,
    mpCurrent: 1,
    nextAttackAt: 107,
    nextCastAt: 113,
  }
}

describe('prepareSpellVictim', () => {
  it('둘 다 있으면 라이브 문서로 재조립해 등록하고 hp·mp·대기시간을 이어받는다', () => {
    const deps = registries()
    const entry = victimEntry(9)
    const stale = staleState()
    deps.liveRegistry.register(entry)
    deps.combatRegistry.register(stale)

    const prepared = prepareSpellVictim(deps, VICTIM_ID, NOW)

    expect(prepared?.victim).toBe(entry)
    expect(prepared?.victimState).not.toBe(stale)
    expect(deps.combatRegistry.get(VICTIM_ID)).toBe(prepared?.victimState)
    expect(prepared?.victimState).toMatchObject({
      level: 9,
      hpCurrent: 3,
      mpCurrent: 1,
      nextAttackAt: 107,
      nextCastAt: 113,
    })
  })

  it('라이브 엔트리가 없으면 undefined이고 등록 상태를 바꾸지 않는다', () => {
    const deps = registries()
    const stale = staleState()
    deps.combatRegistry.register(stale)

    expect(prepareSpellVictim(deps, VICTIM_ID, NOW)).toBeUndefined()
    expect(deps.combatRegistry.get(VICTIM_ID)).toBe(stale)
  })

  it('전투상태가 없으면 undefined이고 새로 등록하지 않는다', () => {
    const deps = registries()
    deps.liveRegistry.register(victimEntry())

    expect(prepareSpellVictim(deps, VICTIM_ID, NOW)).toBeUndefined()
    expect(deps.combatRegistry.has(VICTIM_ID)).toBe(false)
  })
})

describe('spellVictimMissing', () => {
  const lead = makeErrorEvent('rule_rejected', '선두')
  const missing = {
    type: 'error',
    code: 'internal',
    message: '대상 캐릭터 상태를 찾을 수 없습니다',
  }

  it('해제 선두 뒤에 internal 오류를 싣고 상관 키를 반향한다', () => {
    expect(spellVictimMissing([lead], 'cmd-1')).toEqual([
      lead,
      { ...missing, correlationId: 'cmd-1' },
    ])
  })

  it('상관 키가 없으면 correlationId 키를 넣지 않는다', () => {
    expect(spellVictimMissing([], undefined)).toStrictEqual([missing])
  })
})
