import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, type Character } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { CLERIC } from '../../combat/constants.js'
import { NOW, actor, callsOfType, run } from './attack.testutil.js'
import { castCommand, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { castSetupFor, type CastHarness } from './cast.testutil.js'

/**
 * 지원 시전의 관찰자 통지 투명 필터(스펙 §3.9 행 5, D13) — `magic:observed`는 시전자 또는 player 대상이
 * 관찰자에게 투명(`isInvisibleTo`, 관찰자 PDINVI 없음)이면 그 관찰자에게 보내지 않는다. 대상은
 * `subjectIds`로 넘긴다.
 *
 * `castSupport.test.ts`(938줄)는 손대지 않고 이 파일에 둔다(PD16). 시전자는 은둔감지술 버프를 가져 투명한
 * 대상을 지목할 수 있다(리졸버는 시전자 합성 flags로 투명 게이트를 판정한다, Story 7).
 */

// attack `setup`이 `composeCharacterFlags` 호출 계수를 비우므로 같은 부분 mock을 둔다(cast.testutil.ts 주석).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

const CASTER_ID = actor.characterId
const TARGET_ID = 'char-2'
const PLAIN_ID = 'char-3'
const SEER_ID = 'char-4'

const INVISIBLE = F_SET('', PINVIS)
const SEER = F_SET('', PDINVI)

function caster(): Character {
  return makeCharacter({
    _id: CASTER_ID,
    name: '시전자',
    class: CLERIC,
    level: 7,
    stats: [16, 18, 12, 10, 10],
    hpCurrent: 10,
    mpCurrent: 50,
    spells: knownSpells(SPELL_NO.SVIGOR),
    buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } },
  })
}

const occupant = (characterId: string, name: string, accountId: string): Character =>
  makeCharacter({ _id: characterId, name, accountId, hpCurrent: 5 })

/** 대상 B·감지 없는 관찰자 C·PDINVI 관찰자 D가 있는 방. `flagsById`는 방 송신 시점의 합성 flags다. */
function castSetup(flagsById: Readonly<Record<string, string>>): CastHarness {
  return castSetupFor(caster, {
    others: [
      occupant(TARGET_ID, '조력자', 'acc-2'),
      occupant(PLAIN_ID, '구경꾼', 'acc-3'),
      occupant(SEER_ID, '감지자', 'acc-4'),
    ],
    resolveActorFlags: (id) => flagsById[id] ?? '',
  })
}

const observedRecipients = (h: CastHarness): string[] =>
  callsOfType(h.sendToCharacter, 'magic:observed').map(([id]) => id)

describe('지원 시전 — 관찰자 통지의 투명 필터', () => {
  it('투명 대상 B에게 건 회복의 magic:observed는 감지 없는 C에게 0건, PDINVI D에게 1건이다', () => {
    const h = castSetup({ [CASTER_ID]: SEER, [TARGET_ID]: INVISIBLE, [SEER_ID]: SEER })

    const [cast] = run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' }))

    expect(cast).toMatchObject({ type: 'magic:cast', outcome: 'restored' })
    expect(observedRecipients(h)).toEqual([SEER_ID])
    expect(callsOfType(h.sendToCharacter, 'magic:received').map(([id]) => id)).toEqual([TARGET_ID])
  })

  it('대상이 투명하지 않으면 C·D 모두 magic:observed를 받는다', () => {
    const h = castSetup({ [CASTER_ID]: SEER, [SEER_ID]: SEER })

    run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' }))

    expect(observedRecipients(h)).toEqual([PLAIN_ID, SEER_ID])
  })

  it('투명 시전자의 자기 시전 magic:observed는 감지 없는 관찰자에게 가지 않는다', () => {
    const h = castSetup({ [CASTER_ID]: orSeer(INVISIBLE), [SEER_ID]: SEER })

    run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR)))

    expect(observedRecipients(h)).toEqual([SEER_ID])
  })
})

describe('지원 시전 — 대상 해석이 시전자 flags(input.flags)로 투명 사람을 거른다 (스펙 §3.9 행 4)', () => {
  it('은둔감지 없는 시전자가 투명 B를 이름 지목하면 noTarget이고 B는 회복되지 않는다', () => {
    const h = castSetupFor(() => ({ ...caster(), buffs: {} }), {
      others: [occupant(TARGET_ID, '조력자', 'acc-2')],
      resolveActorFlags: (id) => (id === TARGET_ID ? INVISIBLE : ''),
    })

    const events = run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' }))

    expect(events).toEqual([
      expect.objectContaining({ code: 'rule_rejected', message: '그런 사람은 존재하지 않습니다.' }),
    ])
    expect(h.liveRegistry.get(TARGET_ID)?.character.hpCurrent).toBe(5)
    expect(callsOfType(h.sendToCharacter, 'magic:received')).toEqual([])
  })
})

describe('지원 시전 — 대상 통지의 투명 시전자 가리기 (D20)', () => {
  const receivedActors = (h: CastHarness) =>
    callsOfType(h.sendToCharacter, 'magic:received').map(([id, event]) => [
      id,
      event.type === 'magic:received' ? event.actor : undefined,
    ])

  it('투명 시전자가 PDINVI 없는 대상에게 건 회복의 magic:received는 actor: null이다', () => {
    const h = castSetup({ [CASTER_ID]: orSeer(INVISIBLE), [SEER_ID]: SEER })

    const [cast] = run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' }))

    expect(cast).toMatchObject({ type: 'magic:cast', outcome: 'restored' })
    expect(receivedActors(h)).toEqual([[TARGET_ID, null]])
  })

  it('투명 시전자가 PDINVI 대상에게 건 회복의 magic:received는 시전자 이름을 싣는다', () => {
    const h = castSetup({ [CASTER_ID]: orSeer(INVISIBLE), [TARGET_ID]: SEER, [SEER_ID]: SEER })

    run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' }))

    expect(receivedActors(h)).toEqual([[TARGET_ID, { characterId: CASTER_ID, name: '시전자' }]])
  })

  it('시전자가 투명하지 않으면 PDINVI 없는 대상도 시전자 이름을 받는다', () => {
    const h = castSetup({ [CASTER_ID]: SEER })

    run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' }))

    expect(receivedActors(h)).toEqual([[TARGET_ID, { characterId: CASTER_ID, name: '시전자' }]])
  })
})

/** 시전자 자신도 PDINVI를 가진 합성 hex — 시전자 doc의 은둔감지술 버프와 맞춘다. */
function orSeer(flags: string): string {
  return F_SET(flags, PDINVI)
}
