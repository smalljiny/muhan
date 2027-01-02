import { describe, it, expect, expectTypeOf, vi } from 'vitest'
import { SPELL_NO, type CreatureInstance, type RoomNode } from 'shared'
import { CARETAKER, DM, MAGE, SUB_DM } from '../combat/constants.js'
import type { Caster } from '../magic/caster.js'
import { DEBUFF_CAST_RULES, type DebuffCastRule } from '../magic/debuffSpells.js'
import { makeCaster, makeCreatureTarget, makeRoom } from '../magic/offensiveSpell.testutil.js'
import { setFlag } from '../world/door.js'
import { F_SET, MHIDDN, MMALES, MUNKIL, PDINVI } from '../world/hexFlags.js'
import { RSUVIV } from '../world/moveGates.js'
import {
  resolveRoomCreatureById,
  type RoomCreatureByIdResolver,
  type RoomCreatureResolver,
  type RoomPlayerByIdResolver,
  type RoomPlayerResolver,
} from '../world/roomTargetResolvers.js'
import {
  SPELL_NOT_WIRED_MESSAGE,
  checkCastGates,
  checkSpellGates,
  type CastGateInput,
  type CastSpellGateInput,
  type CastTargetSelector,
} from './castGates.js'
import { nameOf } from './castFixtures.testutil.js'
import {
  checkDebuffGates,
  checkDebuffItemPreGates,
  resolveDebuffTarget,
} from './debuffCastGates.js'
import { ITEM_DELIVERIES, type ItemDelivery } from '../magic/castContext.js'

/**
 * 디버프 게이트 ⑧(`checkDebuffGates`)과 대상 해석(`resolveDebuffTarget`) — 스펙 §3.1·§3.4, D2·D3·D5·D7.
 *
 * 다층 guard 원칙(`.harness/rules/testing.md`): 각 거부 케이스는 `gateOrder`에서 검증 대상 단계보다 앞선 단계를
 * 모두 통과하는 시전자로 만든다. 문구는 표를 읽지 않고 오라클 원문을 직접 적는다(표 값 자체를 고정한다).
 */

function ruleOf(spellNo: number): DebuffCastRule {
  const rule = DEBUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`DEBUFF_CAST_RULES에 ${spellNo}가 없다`)
  return rule
}

const BEFUDDLE = ruleOf(SPELL_NO.SBEFUD)
const BLIND = ruleOf(SPELL_NO.SBLIND)
const FEAR = ruleOf(SPELL_NO.SFEARS)
const SILENCE = ruleOf(SPELL_NO.SSILNC)
const CHARM = ruleOf(SPELL_NO.SCHARM)
const DRAIN = ruleOf(SPELL_NO.SDREXP)

function caster(over: { mp: number; cls: number; knows: boolean }): Caster {
  return makeCaster({ mpCurrent: over.mp, class: over.cls, knows: () => over.knows })
}

const PLAIN_ROOM = makeRoom()

function arenaRoom(): RoomNode {
  const flags = [0, 0, 0, 0, 0, 0, 0, 0]
  setFlag(flags, RSUVIV)
  return makeRoom(flags)
}

/** 게이트 판정 뒤 MP가 그대로임을 함께 단언한다(순수 — MP 불변, G2). */
function expectGate(
  c: Caster,
  rule: DebuffCastRule,
  expected: unknown,
  room: Pick<RoomNode, 'flags'> = PLAIN_ROOM,
): void {
  const before = c.mpCurrent
  expect(checkDebuffGates(c, rule, room)).toEqual(expected)
  expect(c.mpCurrent).toBe(before)
}

const OK = { ok: true }
function rejected(message: string) {
  return { ok: false, message, passedWait: false }
}

describe('SPELL_NOT_WIRED_MESSAGE', () => {
  it('게이트 ⑥ 미연결 문구를 export한다', () => {
    expect(SPELL_NOT_WIRED_MESSAGE).toBe('아직 쓸 수 없는 주문입니다.')
  })
})

describe('checkDebuffGates — 마나 단계', () => {
  it.each([
    ['혼동', BEFUDDLE, 9, '당신의 도력이 부족합니다.'],
    ['실명', BLIND, 14, '당신의 도력이 부족합니다'],
    ['공포', FEAR, 14, '당신의 도력이 부족합니다.'],
    ['봉합구', SILENCE, 11, '당신의 도력이 부족합니다.'],
    ['이혼대법', CHARM, 14, '당신의 도력이 부족합니다'],
  ] as const)('%s: 마나 부족이면 mana 문구다', (_, rule, mp, message) => {
    expectGate(caster({ mp, cls: DM, knows: true }), rule, rejected(message))
  })

  it.each([
    ['혼동', BEFUDDLE, 10],
    ['실명', BLIND, 15],
    ['공포', FEAR, 15],
    ['봉합구', SILENCE, 12],
    ['이혼대법', CHARM, 15],
  ] as const)('%s: mpCurrent === manaCost면 통과한다', (_, rule, mp) => {
    expectGate(caster({ mp, cls: DM, knows: true }), rule, OK)
  })

  it('마나 부족 + 미습득이면 mana 문구가 먼저다(순서 고정)', () => {
    expectGate(
      caster({ mp: 0, cls: DM, knows: false }),
      BEFUDDLE,
      rejected('당신의 도력이 부족합니다.'),
    )
  })

  it('백치술은 마나 단계가 없어 마나 0이어도 통과한다', () => {
    expectGate(caster({ mp: 0, cls: DM, knows: true }), DRAIN, OK)
  })
})

describe('checkDebuffGates — 습득 단계', () => {
  it.each([
    ['혼동', BEFUDDLE, '당신은 아직 그 주술을 터득하지 못했습니다.'],
    ['실명', BLIND, '당신은 아직 그런 주문을 터득하지 못했습니다.'],
    ['공포', FEAR, '당신은 아직 그런 주문을 터득하지 못했습니다.'],
    ['봉합구', SILENCE, '당신은 아직 그런 주문을 터득하지 못했습니다.'],
    ['이혼대법', CHARM, '당신은 아직 그런 주문을 터득하지 못했습니다.'],
    ['백치술', DRAIN, '당신은 아직 그런 주문을 터득하지 못했습니다.'],
  ] as const)('%s: 마나 통과·미습득이면 knowledge 문구다', (_, rule, message) => {
    expectGate(caster({ mp: 100, cls: DM, knows: false }), rule, rejected(message))
  })

  it('습득 판정에 주문번호를 넘긴다', () => {
    const knows = vi.fn((spellNo: number) => spellNo === SPELL_NO.SFEARS)
    const c = makeCaster({ mpCurrent: 100, class: MAGE, knows })
    expect(checkDebuffGates(c, FEAR, PLAIN_ROOM)).toEqual(OK)
    expect(knows).toHaveBeenCalledWith(SPELL_NO.SFEARS)
  })
})

describe('checkDebuffGates — 클래스 단계', () => {
  it('실명: CARETAKER(10)는 class 문구, SUB_DM(11)은 통과', () => {
    expectGate(
      caster({ mp: 100, cls: CARETAKER, knows: true }),
      BLIND,
      rejected('당신은 사용할 권한이 없는 주문입니다.'),
    )
    expectGate(caster({ mp: 100, cls: SUB_DM, knows: true }), BLIND, OK)
  })

  it('봉합구: CARETAKER(10)는 class 문구, SUB_DM(11)은 통과', () => {
    expectGate(
      caster({ mp: 100, cls: CARETAKER, knows: true }),
      SILENCE,
      rejected('그 주문을 펼치기엔 당신의 능력이 부족합니다.'),
    )
    expectGate(caster({ mp: 100, cls: SUB_DM, knows: true }), SILENCE, OK)
  })

  it('백치술: SUB_DM(11)은 class 문구, DM(12)은 통과', () => {
    expectGate(
      caster({ mp: 100, cls: SUB_DM, knows: true }),
      DRAIN,
      rejected('그런 주문을 외울수 없습니다.'),
    )
    expectGate(caster({ mp: 100, cls: DM, knows: true }), DRAIN, OK)
  })

  it('클래스 단계는 습득 뒤다 — 미습득 + 클래스 미달이면 knowledge 문구', () => {
    expectGate(
      caster({ mp: 100, cls: MAGE, knows: false }),
      BLIND,
      rejected('당신은 아직 그런 주문을 터득하지 못했습니다.'),
    )
  })

  it('class 단계가 없는 주문은 class 0 시전자도 ⑦ 문구 없이 통과한다(D4)', () => {
    for (const rule of [BEFUDDLE, FEAR, CHARM]) {
      expectGate(caster({ mp: 100, cls: 0, knows: true }), rule, OK)
    }
  })
})

describe('checkDebuffGates — 대련장 단계', () => {
  it('이혼대법: RSUVIV 방이면 arena 문구다', () => {
    expectGate(
      caster({ mp: 100, cls: MAGE, knows: true }),
      CHARM,
      rejected('대련장에서는 이 주문을 사용할 수 없습니다.'),
      arenaRoom(),
    )
  })

  it('arena 단계가 없는 주문은 RSUVIV 방에서도 통과한다', () => {
    expectGate(caster({ mp: 100, cls: MAGE, knows: true }), FEAR, OK, arenaRoom())
  })

  it('이혼대법: 미습득이면 대련장보다 knowledge 문구가 먼저다', () => {
    expectGate(
      caster({ mp: 100, cls: MAGE, knows: false }),
      CHARM,
      rejected('당신은 아직 그런 주문을 터득하지 못했습니다.'),
      arenaRoom(),
    )
  })
})

describe('checkDebuffGates — 표 조립 오류', () => {
  it('gateOrder 단계의 문구가 비어 있으면 던진다', () => {
    const broken: DebuffCastRule = {
      ...CHARM,
      messages: { knowledge: CHARM.messages.knowledge, notFound: CHARM.messages.notFound },
    }
    expect(() =>
      checkDebuffGates(caster({ mp: 0, cls: MAGE, knows: true }), broken, PLAIN_ROOM),
    ).toThrow()
  })

  it('class 단계인데 minClass가 없으면 던진다', () => {
    const broken: DebuffCastRule = {
      spellNo: DRAIN.spellNo,
      manaCost: DRAIN.manaCost,
      gateOrder: DRAIN.gateOrder,
      failRoll: DRAIN.failRoll,
      lookup: DRAIN.lookup,
      enmity: DRAIN.enmity,
      effect: DRAIN.effect,
      revealsInvisible: DRAIN.revealsInvisible,
      itemPreGates: DRAIN.itemPreGates,
      itemNotice: DRAIN.itemNotice,
      messages: DRAIN.messages,
    }
    expect(() =>
      checkDebuffGates(caster({ mp: 0, cls: DM, knows: true }), broken, PLAIN_ROOM),
    ).toThrow()
  })
})

// ── 대상 해석 ──────────────────────────────────────────────────────────────────

const CASTER_ID = 'char-me'
const OTHER_ID = 'char-other'
const FLAGS = 'caster-flags'
/** 플레이어 리졸버가 받는 관찰자 — 시전자 id와 같은 flags. */
const CASTER_OBSERVER = { characterId: CASTER_ID, flags: FLAGS }

const NONE: CastTargetSelector = { kind: 'none' }
const BY_NAME: CastTargetSelector = { kind: 'name', query: '고블', ordinal: 2 }
const BY_CREATURE: CastTargetSelector = { kind: 'creature', instanceId: 'crt-1' }
function byPlayer(characterId: string): CastTargetSelector {
  return { kind: 'player', characterId }
}

interface FakeWorld {
  readonly creature?: CreatureInstance
  readonly player?: string
}

/** 리졸버 4종 fake — 호출을 기록한다. 몬스터 리졸버는 `creature`, 사람 리졸버는 `player`를 돌려준다. */
function fakeDeps(world: FakeWorld = {}) {
  return {
    resolveRoomCreature: vi.fn<RoomCreatureResolver>(() => world.creature),
    resolveRoomCreatureById: vi.fn<RoomCreatureByIdResolver>(() => world.creature),
    resolveRoomPlayer: vi.fn<RoomPlayerResolver>(() => world.player),
    resolveRoomPlayerById: vi.fn<RoomPlayerByIdResolver>(() => world.player),
  }
}
type FakeDeps = ReturnType<typeof fakeDeps>

function creatureCalls(deps: FakeDeps): number {
  return deps.resolveRoomCreature.mock.calls.length + deps.resolveRoomCreatureById.mock.calls.length
}
function playerCalls(deps: FakeDeps): number {
  return deps.resolveRoomPlayer.mock.calls.length + deps.resolveRoomPlayerById.mock.calls.length
}

const room = makeRoom()

function plainCreature(): CreatureInstance {
  return makeCreatureTarget({ instanceId: 'crt-1', name: '고블린' })
}
function unkillable(male: boolean): CreatureInstance {
  const munkil = F_SET(makeCreatureTarget().flags, MUNKIL)
  return makeCreatureTarget({ flags: male ? F_SET(munkil, MMALES) : munkil })
}

function rejectedTarget(message: string) {
  return { kind: 'rejected', message }
}
function playerTarget(characterId: string) {
  return { kind: 'player', characterId }
}

const CREATURE_FIRST = [
  ['혼동', BEFUDDLE, '그런 사람이 존재하지 않습니다.'],
  ['실명', BLIND, '그런 사람이 존재하지 않습니다.'],
  ['공포', FEAR, '그런 사람이 존재 하지 않습니다.'],
  ['봉합구', SILENCE, '그런 사람이 존재하지 않습니다.'],
] as const
const PLAYER_FIRST = [
  ['이혼대법', CHARM, '그런 사람이 존재하지 않습니다.'],
  ['백치술', DRAIN, '그런 사람이 존재하지 않습니다 .'],
] as const
const ALL = [...CREATURE_FIRST, ...PLAYER_FIRST]

describe('resolveDebuffTarget — none(D3)', () => {
  it.each(ALL)('%s: 대상 없음은 미연결 문구로 거부하고 리졸버를 부르지 않는다', (_, rule) => {
    const deps = fakeDeps({ creature: plainCreature(), player: CASTER_ID })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, NONE)).toEqual(
      rejectedTarget(SPELL_NOT_WIRED_MESSAGE),
    )
    expect(creatureCalls(deps) + playerCalls(deps)).toBe(0)
  })
})

describe('resolveDebuffTarget — creatureFirst name', () => {
  it.each(CREATURE_FIRST)('%s: 몬스터가 해석되면 creature다', (_, rule) => {
    const creature = plainCreature()
    const deps = fakeDeps({ creature, player: OTHER_ID })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, BY_NAME)).toEqual({
      kind: 'creature',
      creature,
    })
    expect(deps.resolveRoomCreature).toHaveBeenCalledWith(room, '고블', FLAGS, 2)
    expect(playerCalls(deps)).toBe(0)
  })

  it('혼동: MUNKIL + MMALES면 "그를 해칠수 없습니다"', () => {
    const deps = fakeDeps({ creature: unkillable(true) })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, BEFUDDLE, BY_NAME)).toEqual(
      rejectedTarget('당신은 그를 해칠수 없습니다.'),
    )
  })

  it('혼동: MUNKIL만이면 "그녀를 해칠수 없습니다"', () => {
    const deps = fakeDeps({ creature: unkillable(false) })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, BEFUDDLE, BY_NAME)).toEqual(
      rejectedTarget('당신은 그녀를 해칠수 없습니다.'),
    )
  })

  it.each([
    ['실명', BLIND],
    ['공포', FEAR],
    ['봉합구', SILENCE],
  ] as const)('%s: MUNKIL이면 주술 거부 문구(그/그녀)', (_, rule) => {
    expect(
      resolveDebuffTarget(
        fakeDeps({ creature: unkillable(true) }),
        room,
        CASTER_ID,
        FLAGS,
        rule,
        BY_NAME,
      ),
    ).toEqual(rejectedTarget('당신은 그에게 주술을 걸 수 없습니다.'))
    expect(
      resolveDebuffTarget(
        fakeDeps({ creature: unkillable(false) }),
        room,
        CASTER_ID,
        FLAGS,
        rule,
        BY_NAME,
      ),
    ).toEqual(rejectedTarget('당신은 그녀에게 주술을 걸 수 없습니다.'))
  })

  it.each(CREATURE_FIRST)('%s: 몬스터·사람 모두 미해석이면 없음 문구', (_, rule, notFound) => {
    const deps = fakeDeps()
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, BY_NAME)).toEqual(
      rejectedTarget(notFound),
    )
    expect(deps.resolveRoomPlayer).toHaveBeenCalledWith(room, '고블', CASTER_OBSERVER, 2)
  })

  it.each(CREATURE_FIRST)(
    '%s: 몬스터 없음 + 사람이 자기 자신이면 없음 문구',
    (_, rule, notFound) => {
      const deps = fakeDeps({ player: CASTER_ID })
      expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, BY_NAME)).toEqual(
        rejectedTarget(notFound),
      )
    },
  )

  it.each(CREATURE_FIRST)('%s: 몬스터 없음 + 다른 사람이면 player', (_, rule) => {
    const deps = fakeDeps({ player: OTHER_ID })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, BY_NAME)).toEqual(
      playerTarget(OTHER_ID),
    )
  })

  // D8 — magic3.c:751, magic8.c:256·377·515 `strlen(cmnd->str[2]) < 3`. EUC-KR 바이트 길이로 센다.
  const QUERY_LENGTHS = [
    ['ASCII 2자', 'ab', false],
    ['한글 1자(2바이트)', '고', false],
    ['ASCII 3자', 'abc', true],
    ['한글 2자(4바이트)', '고블', true],
  ] as const
  for (const [label, query, resolves] of QUERY_LENGTHS) {
    it.each(CREATURE_FIRST)(
      `%s: 이름 질의 ${label} → ${resolves ? 'player' : '없음'}`,
      (_, rule, notFound) => {
        const deps = fakeDeps({ player: OTHER_ID })
        const selector: CastTargetSelector = { kind: 'name', query, ordinal: 1 }
        expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, selector)).toEqual(
          resolves ? playerTarget(OTHER_ID) : rejectedTarget(notFound),
        )
      },
    )
  }

  it.each(CREATURE_FIRST)('%s: 몬스터가 잡히면 짧은 질의여도 creature', (_, rule) => {
    const creature = plainCreature()
    const selector: CastTargetSelector = { kind: 'name', query: 'a', ordinal: 1 }
    expect(
      resolveDebuffTarget(fakeDeps({ creature }), room, CASTER_ID, FLAGS, rule, selector),
    ).toEqual({ kind: 'creature', creature })
  })
})

describe('resolveDebuffTarget — playerFirst name', () => {
  it.each(PLAYER_FIRST)('%s: 다른 사람이 해석되면 player, 몬스터 리졸버 0회', (_, rule) => {
    const deps = fakeDeps({ creature: plainCreature(), player: OTHER_ID })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, BY_NAME)).toEqual(
      playerTarget(OTHER_ID),
    )
    expect(creatureCalls(deps)).toBe(0)
  })

  it.each(PLAYER_FIRST)('%s: 짧은 이름 질의(ASCII 1자)여도 길이 검사 없이 player', (_, rule) => {
    const deps = fakeDeps({ player: OTHER_ID })
    const selector: CastTargetSelector = { kind: 'name', query: 'a', ordinal: 1 }
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, selector)).toEqual(
      playerTarget(OTHER_ID),
    )
  })

  it.each(PLAYER_FIRST)(
    '%s: 자기 자신이 해석되면 미연결 문구(D9), 몬스터 리졸버 0회',
    (_, rule) => {
      const deps = fakeDeps({ creature: plainCreature(), player: CASTER_ID })
      expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, BY_NAME)).toEqual(
        rejectedTarget(SPELL_NOT_WIRED_MESSAGE),
      )
      expect(creatureCalls(deps)).toBe(0)
    },
  )

  it.each(PLAYER_FIRST)('%s: 사람 없음 + 몬스터 해석이면 creature(D5 포함)', (_, rule) => {
    const creature = plainCreature()
    const deps = fakeDeps({ creature })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, BY_NAME)).toEqual({
      kind: 'creature',
      creature,
    })
    expect(deps.resolveRoomPlayer).toHaveBeenCalledWith(room, '고블', CASTER_OBSERVER, 2)
    expect(deps.resolveRoomCreature).toHaveBeenCalledWith(room, '고블', FLAGS, 2)
  })

  it.each(PLAYER_FIRST)('%s: MUNKIL 몬스터도 통과한다(검사 없음)', (_, rule) => {
    const creature = unkillable(true)
    expect(
      resolveDebuffTarget(fakeDeps({ creature }), room, CASTER_ID, FLAGS, rule, BY_NAME),
    ).toEqual({ kind: 'creature', creature })
  })

  it.each(PLAYER_FIRST)('%s: 둘 다 없으면 없음 문구', (_, rule, notFound) => {
    expect(resolveDebuffTarget(fakeDeps(), room, CASTER_ID, FLAGS, rule, BY_NAME)).toEqual(
      rejectedTarget(notFound),
    )
  })
})

describe('resolveDebuffTarget — creature(id)', () => {
  it.each(ALL)('%s: id 몬스터 리졸버만 부르고 미해석이면 없음 문구', (_, rule, notFound) => {
    const deps = fakeDeps({ player: OTHER_ID })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, BY_CREATURE)).toEqual(
      rejectedTarget(notFound),
    )
    expect(deps.resolveRoomCreatureById).toHaveBeenCalledWith(room, 'crt-1', FLAGS)
    expect(playerCalls(deps)).toBe(0)
    expect(deps.resolveRoomCreature).not.toHaveBeenCalled()
  })

  it.each(ALL)('%s: 해석되면 creature', (_, rule) => {
    const creature = plainCreature()
    const deps = fakeDeps({ creature })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, BY_CREATURE)).toEqual({
      kind: 'creature',
      creature,
    })
    expect(playerCalls(deps)).toBe(0)
  })

  describe.each([
    { observer: 'PDINVI 없음', observerFlags: '' },
    { observer: 'PDINVI 있음', observerFlags: F_SET('', PDINVI) },
  ])('실제 id 리졸버와 숨은 몬스터 ($observer)', ({ observerFlags }) => {
    /** 그 몬스터만 있는 새 방에서 id로 지목한 결과. */
    const resolveById = (rule: DebuffCastRule, creature: CreatureInstance, instanceId: string) => {
      const ownRoom = makeRoom()
      ownRoom.creatures.push(creature)
      const deps = { ...fakeDeps({ player: OTHER_ID }), resolveRoomCreatureById }
      const selector: CastTargetSelector = { kind: 'creature', instanceId }
      return resolveDebuffTarget(deps, ownRoom, CASTER_ID, observerFlags, rule, selector)
    }

    it.each(ALL)('%s: MHIDDN 몬스터의 id는 없는 id와 같은 없음 문구', (_, rule, notFound) => {
      const visible = plainCreature()
      const hidden = { ...visible, flags: F_SET(visible.flags, MHIDDN) }

      expect(resolveById(rule, hidden, 'crt-1')).toEqual(rejectedTarget(notFound))
      expect(resolveById(rule, hidden, 'crt-1')).toEqual(resolveById(rule, hidden, 'crt-none'))
      // 같은 구성에서 MHIDDN만 빼면 해석된다 — 거부의 원인은 은신이다.
      expect(resolveById(rule, visible, 'crt-1')).toEqual({ kind: 'creature', creature: visible })
    })
  })

  it('creatureFirst: MUNKIL이면 거부한다', () => {
    expect(
      resolveDebuffTarget(
        fakeDeps({ creature: unkillable(false) }),
        room,
        CASTER_ID,
        FLAGS,
        FEAR,
        BY_CREATURE,
      ),
    ).toEqual(rejectedTarget('당신은 그녀에게 주술을 걸 수 없습니다.'))
  })

  it.each(PLAYER_FIRST)('%s: MUNKIL이어도 creature', (_, rule) => {
    const creature = unkillable(false)
    expect(
      resolveDebuffTarget(fakeDeps({ creature }), room, CASTER_ID, FLAGS, rule, BY_CREATURE),
    ).toEqual({ kind: 'creature', creature })
  })
})

describe('resolveDebuffTarget — player(id)', () => {
  it.each(CREATURE_FIRST)('%s: 미해석이면 없음 문구', (_, rule, notFound) => {
    const deps = fakeDeps({ creature: plainCreature() })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, byPlayer(OTHER_ID))).toEqual(
      rejectedTarget(notFound),
    )
    expect(deps.resolveRoomPlayerById).toHaveBeenCalledWith(room, OTHER_ID, CASTER_OBSERVER)
    expect(creatureCalls(deps)).toBe(0)
  })

  it.each(CREATURE_FIRST)('%s: 자기 자신이면 없음 문구', (_, rule, notFound) => {
    const deps = fakeDeps({ player: CASTER_ID })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, byPlayer(CASTER_ID))).toEqual(
      rejectedTarget(notFound),
    )
  })

  it.each(CREATURE_FIRST)('%s: 다른 사람이면 길이와 무관하게 player', (_, rule) => {
    const deps = fakeDeps({ player: 'x' })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, byPlayer('x'))).toEqual(
      playerTarget('x'),
    )
  })

  it.each(PLAYER_FIRST)('%s: 다른 사람이면 player, 자기면 미연결 문구(D9)', (_, rule) => {
    const other = fakeDeps({ player: OTHER_ID })
    expect(resolveDebuffTarget(other, room, CASTER_ID, FLAGS, rule, byPlayer(OTHER_ID))).toEqual(
      playerTarget(OTHER_ID),
    )
    const self = fakeDeps({ player: CASTER_ID })
    expect(resolveDebuffTarget(self, room, CASTER_ID, FLAGS, rule, byPlayer(CASTER_ID))).toEqual(
      rejectedTarget(SPELL_NOT_WIRED_MESSAGE),
    )
    expect(creatureCalls(other) + creatureCalls(self)).toBe(0)
  })

  it.each(PLAYER_FIRST)('%s: 미해석이면 없음 문구', (_, rule, notFound) => {
    const deps = fakeDeps({ creature: plainCreature() })
    expect(resolveDebuffTarget(deps, room, CASTER_ID, FLAGS, rule, byPlayer(OTHER_ID))).toEqual(
      rejectedTarget(notFound),
    )
    expect(creatureCalls(deps)).toBe(0)
  })
})

describe('resolveDebuffTarget — 부작용 없음(G2)', () => {
  const SELECTORS: readonly CastTargetSelector[] = [
    NONE,
    BY_NAME,
    BY_CREATURE,
    byPlayer(OTHER_ID),
    byPlayer(CASTER_ID),
  ]
  const WORLDS: readonly ((c: CreatureInstance) => FakeWorld)[] = [
    (c) => ({ creature: c }),
    (c) => ({ creature: c, player: OTHER_ID }),
    (c) => ({ creature: c, player: CASTER_ID }),
  ]

  it.each(ALL)('%s: 어떤 경로도 몬스터 인스턴스(flags·hp·enemies)를 바꾸지 않는다', (_, rule) => {
    for (const male of [true, false]) {
      for (const base of [plainCreature(), unkillable(male)]) {
        for (const world of WORLDS) {
          for (const selector of SELECTORS) {
            const creature: CreatureInstance = { ...base, enemies: ['char-x'] }
            const snapshot = structuredClone(creature)
            resolveDebuffTarget(fakeDeps(world(creature)), room, CASTER_ID, FLAGS, rule, selector)
            expect(creature).toEqual(snapshot)
          }
        }
      }
    }
  })
})

// ── 게이트 ⑥ 디버프 통과(Story 5) ────────────────────────────────────────────

describe('checkSpellGates ⑥ — 디버프 통과', () => {
  /** ①~⑤를 모두 통과하는 입력 — 플래그 없음·일반 방·대기 없음. */
  function spellGateInput(spellNo: number): CastSpellGateInput {
    return {
      flags: '0'.repeat(16),
      spellQuery: nameOf(spellNo),
      room: PLAIN_ROOM,
      now: 100,
      nextCastAt: 0,
    }
  }

  it.each(ALL)('%s: kind debuff와 표 행을 싣고 통과한다', (_, rule) => {
    expect(checkSpellGates(spellGateInput(rule.spellNo))).toEqual({
      ok: true,
      kind: 'debuff',
      spellNo: rule.spellNo,
      rule,
    })
  })

  it('이동(귀환)은 미연결 문구로 거부하고 ⑤ 통과(passedWait)를 알린다', () => {
    expect(checkSpellGates(spellGateInput(SPELL_NO.SRECAL))).toEqual({
      ok: false,
      message: SPELL_NOT_WIRED_MESSAGE,
      passedWait: true,
    })
  })

  it('checkCastGates는 디버프면 ①~⑥ 통과 결과를 그대로 돌려준다(⑧은 checkDebuffGates 몫)', () => {
    // 마나 0·미습득 시전자여도 합성 함수는 디버프 ⑧을 평가하지 않는다.
    const input: CastGateInput = {
      ...spellGateInput(SPELL_NO.SBEFUD),
      caster: caster({ mp: 0, cls: MAGE, knows: false }),
    }
    expect(checkCastGates(input)).toEqual({
      ok: true,
      kind: 'debuff',
      spellNo: SPELL_NO.SBEFUD,
      rule: BEFUDDLE,
    })
  })
})

/**
 * 디버프 아이템 사전 게이트(D11·D13 확장) — 명령 핸들러가 분류·대상 해석 직후, 부수효과(대기 기록·은신 해제·튕김·
 * 명령 단계 spell_fail) 전에 부르는 순수 판정이다. how 조건이 없는 게이트만 걸린다: 실명 `class < SUB_DM`
 * (magic8.c:204), 봉합구 `class < SUB_DM`(:454), 이혼대법 대련장(:684), 백치술 두루마리(magic7.c:447-450).
 * 마나·습득은 `how == CAST` 조건부라 아이템 경로에서 보지 않는다. 문구는 오라클 원문을 직접 적는다.
 */
describe('checkDebuffItemPreGates', () => {
  /** 마나 0·미습득 — CAST 전용 단계가 아이템 경로에서 걸리지 않음을 함께 보인다. */
  const lowly = (cls: number): Caster => caster({ mp: 0, cls, knows: false })

  describe.each(ITEM_DELIVERIES)('%s', (delivery) => {
    it.each([
      ['실명', BLIND, '당신은 사용할 권한이 없는 주문입니다.'],
      ['봉합구', SILENCE, '그 주문을 펼치기엔 당신의 능력이 부족합니다.'],
    ] as const)('%s는 SUB_DM 미만이면 messages.class로 거부한다', (_l, rule, message) => {
      expect(rule.messages.class).toBe(message)
      expect(checkDebuffItemPreGates(rule, delivery, lowly(CARETAKER), PLAIN_ROOM)).toEqual({
        ok: false,
        message,
      })
    })

    it.each([
      ['실명', BLIND],
      ['봉합구', SILENCE],
    ] as const)('%s는 SUB_DM 이상이면 마나 0·미습득이어도 통과한다', (_l, rule) => {
      expect(checkDebuffItemPreGates(rule, delivery, lowly(SUB_DM), PLAIN_ROOM)).toEqual({
        ok: true,
      })
    })

    it('이혼대법은 RSUVIV 방에서 messages.arena로 거부한다', () => {
      expect(CHARM.messages.arena).toBe('대련장에서는 이 주문을 사용할 수 없습니다.')
      expect(checkDebuffItemPreGates(CHARM, delivery, lowly(MAGE), arenaRoom())).toEqual({
        ok: false,
        message: '대련장에서는 이 주문을 사용할 수 없습니다.',
      })
    })

    it('이혼대법은 대련장이 아니면 마나 0·미습득이어도 통과한다', () => {
      expect(checkDebuffItemPreGates(CHARM, delivery, lowly(MAGE), PLAIN_ROOM)).toEqual({
        ok: true,
      })
    })

    it.each([
      ['혼동', BEFUDDLE],
      ['공포', FEAR],
    ] as const)('%s는 항상 통과한다 — 대련장·최하 클래스·마나 0·미습득이어도', (_l, rule) => {
      expect(checkDebuffItemPreGates(rule, delivery, lowly(0), arenaRoom())).toEqual({ ok: true })
    })
  })

  it('백치술 두루마리는 "그런 주문을 외울수 없습니다."로 거부한다 — DM이어도', () => {
    expect(checkDebuffItemPreGates(DRAIN, 'scroll', lowly(DM), PLAIN_ROOM)).toEqual({
      ok: false,
      message: '그런 주문을 외울수 없습니다.',
    })
  })

  it.each(['wand', 'potion'] as const)(
    '백치술 %s는 통과한다 — class < DM 게이트는 CAST만이다(magic7.c:442)',
    (delivery: ItemDelivery) => {
      expect(checkDebuffItemPreGates(DRAIN, delivery, lowly(MAGE), PLAIN_ROOM)).toEqual({
        ok: true,
      })
    },
  )

  it('판정 중 rng를 호출하지 않는다 — 서명에 굴림 seam이 없고 마나도 바꾸지 않는다', () => {
    expectTypeOf(checkDebuffItemPreGates).parameters.toEqualTypeOf<
      [DebuffCastRule, ItemDelivery, Caster, Pick<RoomNode, 'flags'>]
    >()
    const c = caster({ mp: 7, cls: MAGE, knows: true })
    for (const rule of DEBUFF_CAST_RULES.values()) {
      for (const delivery of ITEM_DELIVERIES) {
        checkDebuffItemPreGates(rule, delivery, c, arenaRoom())
      }
    }
    expect(c.mpCurrent).toBe(7)
  })
})
