import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SPELL_NO, type Character } from 'shared'
import { DM, MAGE } from '../../combat/constants.js'
import { spyRng } from '../../combat/dice.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { castCommand, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { actor, run } from './attack.testutil.js'
import { castSetupFor, type CastHarness } from './cast.testutil.js'

// 하네스가 `composeCharacterFlags` 호출 계수를 초기화하므로 같은 부분 mock(실 구현 위임)을 둔다.
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

/**
 * 사람이 맞은 백치술의 숙련 손실 — 라이브 문서·저장 표시·재조립한 전투상태가 같은 값인지 본다.
 *
 * 운영자 레벨 49의 손실은 (13d13 + 1) × 30이다. 모두 13이 나오면 5100이라 피해자 경험치 5000이 상한이 되고,
 * combat.md "하향" 표의 "경험치 5000 손실" 줄이 된다.
 */

const CASTER = actor.characterId
const VICTIM = 'char-2'
const VICTIM_NAME = '피해자'
const MAX_DRAIN = new Array<number>(13).fill(13)

const PROFICIENCY = {
  weaponProficiency: [100_000, 1000, 0, 0, 0],
  realm: [500, 0, 0, 20_000],
} satisfies Partial<Character>

interface Scenario {
  readonly caster?: Partial<Character>
  readonly victim?: Partial<Character>
}

function scene({ caster, victim }: Scenario = {}): CastHarness {
  return castSetupFor(
    () =>
      makeCharacter({
        _id: CASTER,
        name: '시전자',
        class: DM,
        level: 49,
        mpCurrent: 50,
        spells: knownSpells(SPELL_NO.SDREXP),
        ...PROFICIENCY,
        ...caster,
      }),
    {
      others: [
        makeCharacter({
          _id: VICTIM,
          name: VICTIM_NAME,
          accountId: 'acc-2',
          level: 30,
          experience: 5000,
          ...PROFICIENCY,
          ...victim,
        }),
      ],
      othersInCombat: true,
      rng: spyRng(MAX_DRAIN).rng,
      resolveCharacterName: (id) => (id === VICTIM ? VICTIM_NAME : '시전자'),
    },
  )
}

const cast = (h: CastHarness) =>
  run(h.handler, castCommand(nameOf(SPELL_NO.SDREXP), { target: VICTIM_NAME, id: 'q1' }))

const docOf = (h: CastHarness, id: string) => h.liveRegistry.get(id)?.character

/** 피해자의 저장 표시 문서들. */
const savedVictims = (h: CastHarness) =>
  h.markCharacterDirty.mock.calls.filter(([id]) => id === VICTIM).map(([, doc]) => doc)

describe('사람 대상 백치술 — 숙련 손실', () => {
  it('맞은 사람의 문서·저장 표시·전투상태가 줄어든 같은 값이다', () => {
    const h = scene()

    cast(h)

    const expected = {
      experience: 0,
      level: 30,
      weaponProficiency: [99_445, 445, 0, 0, 0],
      realm: [0, 0, 0, 16_610],
    }
    expect(docOf(h, VICTIM)).toMatchObject(expected)
    expect(savedVictims(h)).toEqual([docOf(h, VICTIM)])
    expect(h.combatRegistry.get(VICTIM)?.realm).toEqual([0, 0, 0, 16_610])
  })

  it('다시 조립한 전투상태의 맨손 환산값도 줄어든다', () => {
    const h = scene({ victim: { weaponProficiency: [0, 0, 16_000, 0, 0], realm: [0, 0, 0, 0] } })
    expect(h.combatRegistry.get(VICTIM)?.bareHandProficiency).toBe(50)

    cast(h)

    // 한 칸에서만 빼다가 9가 남으면 멈춘다: 16000 − (5000 − 9) = 11009.
    // 검사 환산값은 40 + trunc((11009 − 1910) × 10 / (16000 − 1910)) = 46.
    expect(docOf(h, VICTIM)?.weaponProficiency).toEqual([0, 0, 11_009, 0, 0])
    expect(h.combatRegistry.get(VICTIM)?.bareHandProficiency).toBe(46)
  })

  it('시전자의 숙련은 바뀌지 않는다', () => {
    const h = scene()
    cast(h)
    expect(docOf(h, CASTER)).toMatchObject(PROFICIENCY)
    expect(h.combatRegistry.get(CASTER)?.realm).toEqual(PROFICIENCY.realm)
  })

  it('맞은 사람의 경험치가 0이면 숙련은 그대로다', () => {
    const h = scene({ victim: { experience: 0 } })
    cast(h)
    expect(docOf(h, VICTIM)).toMatchObject(PROFICIENCY)
  })

  // 백치술에는 저항 판정도 실패 굴림도 없다(magic7.c:487-522). 걸리지 않는 경우는 시전 거부뿐이다.
  it('운영자가 아니라 시전이 거부되면 맞은 사람의 문서를 쓰지 않는다', () => {
    const h = scene({ caster: { class: MAGE } })
    const before = docOf(h, VICTIM)

    const events = cast(h)

    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(docOf(h, VICTIM)).toBe(before)
    expect(savedVictims(h)).toEqual([])
  })
})
