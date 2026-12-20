import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  SPELL_NO,
  serverEventSchema,
  type Character,
  type ClientCommand,
  type ServerEvent,
  type UnveilCause,
} from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { F_ISSET, PINVIS } from '../../world/hexFlags.js'
import { DM, MAGE } from '../../combat/constants.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { NOW, receivedBy, run } from './attack.testutil.js'
import { castCommand, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { castSetupFor, type CastHarness, type CastSetupOptions } from './cast.testutil.js'
import { DEBUFF_CAST_RULES } from '../../magic/debuffSpells.js'

/**
 * progress:cast 핸들러의 투명 해제(#229, 스펙 §3.8, D9·D10·D11).
 *
 * 오라클은 공격 주문(magic1.c:846, 습득 게이트 뒤·대상 탐색 전)과 혼동(magic3.c:691)·실명(magic8.c:209)·
 * 공포(:321)·봉합구(:459)(게이트 뒤·탐색 전)에서만 PINVIS를 푼다. 회복·치유·이혼대법·백치술은 풀지 않는다.
 * 포트는 ⑦·⑧(공격)·⑧(디버프) 통과 직후·대상 해석 전에 풀고, 활성 투명이었으면 응답(대상 거부 포함) 첫 자리에
 * `world:unveiled`를 싣는다. ①~⑧ 거부는 풀지 않는다.
 *
 * cast.test.ts(941줄)에 더하지 않고 파일을 나눴다. 하네스는 cast.test.ts와 같고 투명 해제만 실 헬퍼로 조립한다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

const CASTER_ID = 'char-1'
const OBSERVER_ID = 'char-2'
const VICTIM_NAME = '고블린'
const SINVIS_KEY = String(SPELL_NO.SINVIS)

const OFFENSIVE = SPELL_NO.SHURTS
const DEBUFF_REVEALING: ReadonlyArray<readonly [number, UnveilCause]> = [
  [SPELL_NO.SBEFUD, 'befuddle'],
  [SPELL_NO.SBLIND, 'blind'],
  [SPELL_NO.SFEARS, 'fear'],
  [SPELL_NO.SSILNC, 'silence'],
]

/** 투명한 시전자 — DM이라 디버프 클래스 하한을 모두 통과하고 spell_fail 표 밖이다. 공격 주문은 MAGE로 덮는다. */
function caster(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: CASTER_ID,
    name: '시전자',
    class: DM,
    level: 20,
    mpCurrent: 50,
    buffs: { [SINVIS_KEY]: { until: NOW + 30 } },
    spells: knownSpells(
      OFFENSIVE,
      SPELL_NO.SVIGOR,
      SPELL_NO.SBEFUD,
      SPELL_NO.SBLIND,
      SPELL_NO.SFEARS,
      SPELL_NO.SSILNC,
      SPELL_NO.SCHARM,
      SPELL_NO.SDREXP,
    ),
    ...overrides,
  })
}

const observer = (): Character =>
  makeCharacter({ _id: OBSERVER_ID, name: '구경꾼', accountId: 'acc-2' })

/** 투명 해제를 실 헬퍼로 조립하고 flags 리졸버를 라이브 레지스트리 합성으로 둔다. */
function invisibleSetup(
  over: Partial<Character> = {},
  options: CastSetupOptions = {},
): CastHarness {
  // 리졸버가 하네스의 라이브 레지스트리를 읽는다 — 조립 뒤에 채우는 참조 칸.
  const ref: { harness?: CastHarness } = {}
  const harness = castSetupFor(() => caster(over), {
    others: [observer()],
    creatures: [makeCreature('1:c0', VICTIM_NAME, { level: 3, hpmax: 500, hpcur: 500 })],
    invisibilityRelease: true,
    resolveActorFlags: (id) => {
      const live = ref.harness?.liveRegistry.get(id)
      return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
    },
    ...options,
  })
  ref.harness = harness
  return harness
}

function hasSinvis(h: CastHarness): boolean {
  return SINVIS_KEY in (h.liveRegistry.get(CASTER_ID)?.character.buffs ?? {})
}

function unveiledEvent(cause: UnveilCause): ServerEvent {
  return { type: 'world:unveiled', actor: { characterId: CASTER_ID, name: '시전자' }, cause }
}

function castAt(spellNo: number, extra: Parameters<typeof castCommand>[1] = {}): ClientCommand {
  return castCommand(nameOf(spellNo), { target: VICTIM_NAME, ...extra })
}

function expectWire(events: readonly ServerEvent[]): void {
  for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
}

describe('공격 주문 — 투명 해제', () => {
  it('성공 응답의 첫 이벤트는 world:unveiled{cause: offensive}이고 투명이 풀린다', () => {
    const h = invisibleSetup({ class: MAGE, level: 7 })

    const events = run(h.handler, castAt(OFFENSIVE))

    expect(events.map((e) => e.type)).toEqual(['world:unveiled', 'magic:cast', 'character:stats'])
    expect(events[0]).toEqual(unveiledEvent('offensive'))
    expectWire(events)
    expect(h.releaseInvisibility).toHaveBeenCalledWith(CASTER_ID, 'offensive')
    expect(hasSinvis(h)).toBe(false)
    expect(F_ISSET(h.combatRegistry.get(CASTER_ID)?.flags ?? '', PINVIS)).toBe(false)
  })

  it('방의 다른 점유자는 world:unveiled 뒤에 magic:observed를 받는다(해제 뒤라 투명 필터에 걸리지 않는다)', () => {
    const h = invisibleSetup({ class: MAGE, level: 7 })

    run(h.handler, castAt(OFFENSIVE))

    const received = receivedBy(h.sendToCharacter, OBSERVER_ID)
    expect(received.map((e) => e.type)).toEqual(['world:unveiled', 'magic:observed'])
    expect(received[0]).toEqual(unveiledEvent('offensive'))
    expect(h.broadcastVisibility).toHaveBeenCalledWith(
      h.room,
      { characterId: CASTER_ID },
      'revealed',
      'invisibleTo',
    )
  })

  it('대상 거부도 투명은 풀리고 응답은 [world:unveiled, error]다', () => {
    const h = invisibleSetup({ class: MAGE, level: 7 })

    const events = run(h.handler, castCommand(nameOf(OFFENSIVE), { target: '없는놈', id: 'r-1' }))

    expect(events.map((e) => e.type)).toEqual(['world:unveiled', 'error'])
    expect(events[1]).toMatchObject({ code: 'rule_rejected', correlationId: 'r-1' })
    expect(hasSinvis(h)).toBe(false)
  })

  it('⑧ 마나 부족 거부는 해제하지 않는다', () => {
    const h = invisibleSetup({ class: MAGE, level: 7, mpCurrent: 0 })

    const events = run(h.handler, castAt(OFFENSIVE))

    expect(events.map((e) => e.type)).toEqual(['error'])
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(hasSinvis(h)).toBe(true)
  })

  it('⑧ 미습득 거부는 해제하지 않는다', () => {
    const h = invisibleSetup({ class: MAGE, level: 7, spells: knownSpells() })

    const events = run(h.handler, castAt(OFFENSIVE))

    expect(events.map((e) => e.type)).toEqual(['error'])
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(hasSinvis(h)).toBe(true)
  })

  it('①~⑥ 거부(모르는 주문명)는 해제하지 않는다', () => {
    const h = invisibleSetup({ class: MAGE, level: 7 })

    const events = run(h.handler, castCommand('없는주문'))

    expect(events.map((e) => e.type)).toEqual(['error'])
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(hasSinvis(h)).toBe(true)
  })

  it('⑤ 대기시간 거부는 해제하지 않는다', () => {
    const h = invisibleSetup(
      { class: MAGE, level: 7 },
      {
        carry: {
          hpCurrent: 30,
          mpCurrent: 50,
          nextAttackAt: 0,
          nextCastAt: NOW + 5,
          charmList: [],
          charmedPlayers: [],
          charmedUntil: 0,
        },
      },
    )

    const events = run(h.handler, castAt(OFFENSIVE))

    expect(events.map((e) => e.type)).toEqual(['error'])
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(hasSinvis(h)).toBe(true)
  })

  it('만료된 SINVIS 엔트리는 키만 지우고 응답에 world:unveiled가 없다', () => {
    const h = invisibleSetup({
      class: MAGE,
      level: 7,
      buffs: { [SINVIS_KEY]: { until: NOW - 1 } },
    })

    const events = run(h.handler, castAt(OFFENSIVE))

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(hasSinvis(h)).toBe(false)
  })
})

describe('디버프 — 투명 해제', () => {
  it.each(DEBUFF_REVEALING)('%s 시전은 cause %s로 푼다', (spellNo, cause) => {
    const h = invisibleSetup()

    const events = run(h.handler, castAt(spellNo))

    expect(events[0]).toEqual(unveiledEvent(cause))
    expect(events.slice(1).map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expectWire(events)
    expect(h.releaseInvisibility).toHaveBeenCalledWith(CASTER_ID, cause)
    expect(hasSinvis(h)).toBe(false)
    expect(F_ISSET(h.combatRegistry.get(CASTER_ID)?.flags ?? '', PINVIS)).toBe(false)
    expect(receivedBy(h.sendToCharacter, OBSERVER_ID)[0]).toEqual(unveiledEvent(cause))
  })

  it('디버프 대상 거부도 투명은 풀리고 응답은 [world:unveiled, error]다', () => {
    const h = invisibleSetup()

    const events = run(
      h.handler,
      castCommand(nameOf(SPELL_NO.SBEFUD), { target: '없는놈', id: 'r-2' }),
    )

    expect(events.map((e) => e.type)).toEqual(['world:unveiled', 'error'])
    expect(events[0]).toEqual(unveiledEvent('befuddle'))
    expect(hasSinvis(h)).toBe(false)
  })

  it('디버프 ⑧ 거부(마나 부족)는 해제하지 않는다', () => {
    const h = invisibleSetup({ mpCurrent: 0 })

    const events = run(h.handler, castAt(SPELL_NO.SBEFUD))

    expect(events.map((e) => e.type)).toEqual(['error'])
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(hasSinvis(h)).toBe(true)
  })

  it.each([SPELL_NO.SCHARM, SPELL_NO.SDREXP])(
    '이혼대법·백치술(%s)은 풀지 않는다 — buffs[SINVIS] 유지 (D9)',
    (spellNo) => {
      const h = invisibleSetup()

      const events = run(h.handler, castAt(spellNo))

      expect(events.map((e) => e.type)).not.toContain('world:unveiled')
      expect(h.releaseInvisibility).not.toHaveBeenCalled()
      expect(hasSinvis(h)).toBe(true)
    },
  )
})

describe('지원 — 투명 유지 (D9)', () => {
  it('회복 자기 시전은 풀지 않는다 — buffs[SINVIS] 유지', () => {
    const h = invisibleSetup({ hpCurrent: 1 })

    const events = run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR)))

    expect(events.map((e) => e.type)).toContain('magic:cast')
    expect(events.map((e) => e.type)).not.toContain('world:unveiled')
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(hasSinvis(h)).toBe(true)
  })
})

describe('디버프 — 대상 해석이 시전자 flags(input.flags)로 투명 사람을 거른다 (스펙 §3.9 행 4)', () => {
  const charmNotFound = DEBUFF_CAST_RULES.get(SPELL_NO.SCHARM)?.messages.notFound

  it('이혼대법으로 투명한 사람(시전자 PDINVI 없음)을 이름 지목하면 없음 문구다', () => {
    // 시전자는 투명하지 않고 은둔감지도 없다 — 관찰자 쪽 flags가 리졸버 투명 게이트를 가른다.
    const over = { buffs: { [SINVIS_KEY]: { until: NOW + 30 } } }
    const target = makeCharacter({ _id: OBSERVER_ID, name: '구경꾼', accountId: 'acc-2', ...over })
    const h = invisibleSetup({ buffs: {} }, { others: [target] })

    const events = run(h.handler, castCommand(nameOf(SPELL_NO.SCHARM), { target: '구경꾼' }))

    expect(events).toEqual([
      expect.objectContaining({ code: 'rule_rejected', message: charmNotFound }),
    ])
  })

  it('이혼대법으로 보이는 사람을 이름 지목하면 사람 대상으로 시전된다(거부 없음)', () => {
    const target = makeCharacter({ _id: OBSERVER_ID, name: '구경꾼', accountId: 'acc-2' })
    const h = invisibleSetup({ buffs: {} }, { others: [target], othersInCombat: true })

    const events = run(h.handler, castCommand(nameOf(SPELL_NO.SCHARM), { target: '구경꾼' }))

    expect(events.map((e) => e.type)).not.toContain('error')
    expect(events.map((e) => e.type)).toContain('magic:cast')
  })
})

describe('공격 주문 — 투명 해제 뒤 재조회 실패', () => {
  it('되쓰기 직전 재조회가 빈손이어도 error{internal} 앞에 world:unveiled 선두를 유지한다', () => {
    const h = invisibleSetup({ class: MAGE, level: 7 })
    // 관찰자 통지(재조회 앞) 시점에 시전자 엔트리를 지워 되쓰기 직전 재조회를 빈손으로 만든다.
    h.sendToCharacter.mockImplementation((id, event) => {
      if (id === OBSERVER_ID && event.type === 'magic:observed') h.liveRegistry.remove(CASTER_ID)
    })

    const events = run(h.handler, castAt(OFFENSIVE, { id: 'z' }))

    expect(events.map((e) => e.type)).toEqual(['world:unveiled', 'error'])
    expect(events[0]).toEqual(unveiledEvent('offensive'))
    expect(events[1]).toMatchObject({ code: 'internal', correlationId: 'z' })
  })
})
