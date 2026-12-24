import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { RNOKIL } from '../world/moveGates.js'
import { F_ISSET, PCHAOS } from '../world/hexFlags.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { SPELL_PVP_RULES, checkPvpGate } from '../combat/pvp.js'
import { composeCharacterFlags } from '../character/flags.js'
import {
  SPELL_CHARM_REFUSAL_MESSAGE,
  checkSpellPlayerTarget,
  type SpellPvpGateInput,
} from './spellPvpGate.js'

/**
 * 공격 주문 사람 대상 PvP 게이트(pvp-spell-debuff-opening 스펙 §3.2, D2·D6·D15) — 원본 offensive_spell 사람 분기
 * (magic1.c:1048-1084) 순서: 안전지대 → 저레벨 보호 → 선악·패거리 → 매혹 거부. 읽기만 한다.
 */

const NOW = 100
const CASTER_ID = 'char-1'
const VICTIM_ID = 'char-2'
const PCHAOS_FLAGS = composeCharacterFlags(makeCharacter({ chaos: true }), NOW)

function victimDoc(over: Partial<Character> = {}): Character {
  return makeCharacter({ _id: VICTIM_ID, name: '피해자', accountId: 'acc-2', chaos: true, ...over })
}

interface World {
  readonly liveRegistry: ReturnType<typeof createLiveCharacterRegistry>
  readonly combatRegistry: ReturnType<typeof createCombatRegistry>
}

/** 피해자를 라이브·전투 레지스트리에 등록한다(null이면 미등록). `charmedPlayers`는 피해자 매혹 목록(매혹한 사람 id). */
function world(
  victim: Character | null = victimDoc(),
  options: { readonly registerState?: boolean; readonly charmedPlayers?: readonly string[] } = {},
): World {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  if (victim !== null) {
    const entry = { character: victim, inventory: [] }
    liveRegistry.register(entry)
    if (options.registerState !== false) {
      const state = assemblePlayerCombatState(entry, composeCharacterFlags(victim, NOW))
      combatRegistry.register({ ...state, charmedPlayers: options.charmedPlayers ?? [] })
    }
  }
  return { liveRegistry, combatRegistry }
}

function input(over: Partial<SpellPvpGateInput> = {}): SpellPvpGateInput {
  return {
    casterFlags: PCHAOS_FLAGS,
    caster: { level: 20 },
    casterState: { characterId: CASTER_ID, charmedUntil: 0 },
    room: makeRoom(),
    victimId: VICTIM_ID,
    now: NOW,
    ...over,
  }
}

const rejected = (message: string) => ({ ok: false, code: 'rule_rejected', message })

describe('checkSpellPlayerTarget — 피해자 조회', () => {
  it('피해자 라이브 엔트리가 없으면 internal 판정이다', () => {
    const result = checkSpellPlayerTarget(world(null), input())
    expect(result).toEqual({
      ok: false,
      code: 'internal',
      message: '대상 캐릭터 상태를 찾을 수 없습니다',
    })
  })

  it('피해자 전투상태가 없으면 internal 판정이다', () => {
    const result = checkSpellPlayerTarget(world(victimDoc(), { registerState: false }), input())
    expect(result).toMatchObject({ ok: false, code: 'internal' })
  })
})

describe('checkSpellPlayerTarget — 주문 규칙표 거부 4종(magic1.c:1049-1077)', () => {
  it('RNOKIL 방 — "이 방에선 전투가 금지되있습니다."', () => {
    const result = checkSpellPlayerTarget(
      world(),
      input({ room: makeRoom({ flags: roomFlags(RNOKIL) }) }),
    )
    expect(result).toEqual(rejected('이 방에선 전투가 금지되있습니다.'))
  })

  it('저레벨 보호 — 시전자 12·대상 21이면 거부한다', () => {
    const result = checkSpellPlayerTarget(
      world(victimDoc({ level: 21 })),
      input({ caster: { level: 12 } }),
    )
    expect(result).toEqual(rejected('!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!'))
  })

  it('시전자가 선하면(¬PCHAOS) — "미안하지만 당신은 선합니다."', () => {
    const result = checkSpellPlayerTarget(world(), input({ casterFlags: '' }))
    expect(result).toEqual(rejected('미안하지만 당신은 선합니다.'))
  })

  it('대상이 선하면 — "미안하지만 그사람은 선합니다."(PCHAOS는 피해자 문서 chaos에서 합성)', () => {
    const result = checkSpellPlayerTarget(world(victimDoc({ chaos: false })), input())
    expect(result).toEqual(rejected('미안하지만 그사람은 선합니다.'))
  })

  it('판정은 checkPvpGate(SPELL_PVP_RULES)와 같다 — 피해자 flags는 composeCharacterFlags(피해자, now)', () => {
    const victim = victimDoc({ chaos: false, level: 30 })
    const expected = checkPvpGate(
      {
        attacker: { flags: PCHAOS_FLAGS, level: 20 },
        defender: { flags: composeCharacterFlags(victim, NOW), level: 30 },
        room: makeRoom(),
        checkWarResult: true,
      },
      SPELL_PVP_RULES,
    )
    expect(F_ISSET(composeCharacterFlags(victim, NOW), PCHAOS)).toBe(false)
    expect(checkSpellPlayerTarget(world(victim), input())).toEqual(
      expected.ok ? expect.anything() : rejected(expected.reason),
    )
  })
})

describe('checkSpellPlayerTarget — 매혹 거부(magic1.c:1080-1084, D15)', () => {
  const charmed = { characterId: CASTER_ID, charmedUntil: NOW }

  it('시전자가 매혹 중이고 피해자 목록에 시전자가 있으면 영어 원문으로 거부한다', () => {
    const result = checkSpellPlayerTarget(
      world(victimDoc(), { charmedPlayers: [CASTER_ID] }),
      input({ casterState: charmed }),
    )
    expect(result).toEqual(rejected("You just can't bring yourself to do that."))
    expect(SPELL_CHARM_REFUSAL_MESSAGE).toBe("You just can't bring yourself to do that.")
  })

  it('매혹이 만료됐으면(charmedUntil = now - 1) 통과한다', () => {
    const result = checkSpellPlayerTarget(
      world(victimDoc(), { charmedPlayers: [CASTER_ID] }),
      input({ casterState: { characterId: CASTER_ID, charmedUntil: NOW - 1 } }),
    )
    expect(result).toMatchObject({ ok: true })
  })

  it('피해자 목록에 시전자가 없으면 통과한다', () => {
    const result = checkSpellPlayerTarget(
      world(victimDoc(), { charmedPlayers: ['char-9'] }),
      input({ casterState: charmed }),
    )
    expect(result).toMatchObject({ ok: true })
  })

  it('RNOKIL 거부가 매혹 거부보다 먼저다', () => {
    const result = checkSpellPlayerTarget(
      world(victimDoc(), { charmedPlayers: [CASTER_ID] }),
      input({ casterState: charmed, room: makeRoom({ flags: roomFlags(RNOKIL) }) }),
    )
    expect(result).toEqual(rejected('이 방에선 전투가 금지되있습니다.'))
  })

  it('매혹 거부 갈래는 피해자 목록을 지우지 않는다', () => {
    const w = world(victimDoc(), { charmedPlayers: [CASTER_ID] })
    checkSpellPlayerTarget(w, input({ casterState: charmed }))
    expect(w.combatRegistry.get(VICTIM_ID)?.charmedPlayers).toEqual([CASTER_ID])
  })
})

describe('checkSpellPlayerTarget — 통과는 읽기만 한다(D6)', () => {
  it('통과하면 피해자 라이브 엔트리와 등록 전투상태를 돌려주고 레지스트리를 바꾸지 않는다', () => {
    const w = world()
    const liveBefore = w.liveRegistry.get(VICTIM_ID)
    const stateBefore = w.combatRegistry.get(VICTIM_ID)
    const register = vi.spyOn(w.combatRegistry, 'register')
    const liveRegister = vi.spyOn(w.liveRegistry, 'register')

    const result = checkSpellPlayerTarget(w, input())

    expect(result).toEqual({ ok: true, victim: liveBefore, victimState: stateBefore })
    expect(w.liveRegistry.get(VICTIM_ID)).toBe(liveBefore)
    expect(w.combatRegistry.get(VICTIM_ID)).toBe(stateBefore)
    expect(register).not.toHaveBeenCalled()
    expect(liveRegister).not.toHaveBeenCalled()
  })

  it('패거리 둘 다 가입이고 checkWar가 1이면 선악 검사를 한다(가문 id는 피해자 문서 family)', () => {
    const famFlags = composeCharacterFlags(makeCharacter({ chaos: false, family: { id: 1 } }), NOW)
    const result = checkSpellPlayerTarget(
      world(victimDoc({ family: { id: 2 } })),
      input({ casterFlags: famFlags, caster: { level: 20, family: { id: 1 } } }),
    )
    expect(result).toEqual(rejected('미안하지만 당신은 선합니다.'))
  })
})
