import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type RoomNode } from 'shared'
import { CARETAKER, CLERIC, INVINCIBLE } from '../combat/constants.js'
import { SUPPORT_SPELLS, type SupportSpell } from '../magic/supportSpells.js'
import { makeCreatureTarget, makeRoom } from '../magic/offensiveSpell.testutil.js'
import {
  createRoomPlayerByIdResolver,
  createRoomPlayerResolver,
  type ResolveCharacterName,
  type RoomPlayerByIdResolver,
  type RoomPlayerResolver,
} from '../world/roomTargetResolvers.js'
import {
  resolveSupportTarget,
  type CastTargetSelector,
  type SupportTargetDeps,
} from './castGates.js'

/**
 * 지원 주문 대상 해석(`resolveSupportTarget`) — 스펙 §3.3, D3·D17, 계획 P8.
 * 게이트 ⑧(`checkSupportGates`)은 `supportGates.test.ts`가 본다(800줄 상한으로 분리).
 */

function spellOf(spellNo: number): SupportSpell {
  const spell = SUPPORT_SPELLS.get(spellNo)
  if (spell === undefined) throw new Error(`SUPPORT_SPELLS에 ${spellNo}가 없다`)
  return spell
}

// ── resolveSupportTarget ─────────────────────────────────────────────────────

const targetRejected = (message: string) => ({ kind: 'rejected', message })

const ME = 'char-me'
const OTHER = 'char-other'
/**
 * 시전자 합성 P-flag hex — 감지(PDINVI) 없음. 플레이어 리졸버의 투명 게이트 관찰자 쪽 인자다. 빈 문자열이 아닌
 * 0 바이트로 둬 호출 단언이 "빈 flags로 대체" 회귀를 잡게 한다.
 */
const CASTER_FLAGS = '000000'
/** 점유자 합성 flags 리졸버 — 전원 빈 hex(투명 없음). */
const NO_ACTOR_FLAGS = (): string => ''
const THIRD = 'char-third'
const NAMES: ReadonlyMap<string, string> = new Map([
  [ME, '나그네'],
  [OTHER, '길동'],
  [THIRD, '춘향'],
])

const NONE: CastTargetSelector = { kind: 'none' }

/** 이름 selector — 서수가 없으면 키를 두지 않는다(와이어 변환과 같은 형태). */
function byName(query: string, ordinal?: number): CastTargetSelector {
  return ordinal === undefined ? { kind: 'name', query } : { kind: 'name', query, ordinal }
}

function roomWith(occupants: readonly string[]): RoomNode {
  const room = makeRoom()
  for (const id of occupants) room.occupants.add(id)
  return room
}

function makeDeps(over: Partial<SupportTargetDeps> = {}): SupportTargetDeps {
  const resolveCharacterName: ResolveCharacterName = (id) => NAMES.get(id)
  return {
    resolveRoomPlayer: vi.fn<RoomPlayerResolver>(
      createRoomPlayerResolver(resolveCharacterName, NO_ACTOR_FLAGS),
    ),
    resolveRoomPlayerById: vi.fn<RoomPlayerByIdResolver>(
      createRoomPlayerByIdResolver(resolveCharacterName, NO_ACTOR_FLAGS),
    ),
    resolveCharacterName,
    isLive: () => true,
    // HP 0 분기(#234)는 supportGates.hpZero.test.ts가 본다 — 여기서는 전원 HP 양수로 기존 결과를 고정한다.
    hasPositiveHp: () => true,
    ...over,
  }
}

describe('resolveSupportTarget — single', () => {
  const spell = spellOf(SPELL_NO.SVIGOR)
  const noTarget = targetRejected('그런 사람은 존재하지 않습니다.')

  it('대상이 없으면 self다(리졸버를 부르지 않는다)', () => {
    const deps = makeDeps()
    expect(
      resolveSupportTarget(deps, roomWith([ME, OTHER]), ME, CASTER_FLAGS, CLERIC, spell, NONE),
    ).toEqual({
      kind: 'self',
    })
    expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
  })

  it('자기 이름이면 self다(D3)', () => {
    expect(
      resolveSupportTarget(
        makeDeps(),
        roomWith([ME, OTHER]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        spell,
        byName('나그네'),
      ),
    ).toEqual({ kind: 'self' })
  })

  it('다른 플레이어면 player{characterId, name}이다', () => {
    expect(
      resolveSupportTarget(
        makeDeps(),
        roomWith([ME, OTHER]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        spell,
        byName('길동'),
      ),
    ).toEqual({ kind: 'player', characterId: OTHER, name: '길동' })
  })

  it('서수를 플레이어 리졸버에 그대로 넘긴다', () => {
    const deps = makeDeps()
    const room = roomWith([ME, OTHER])
    resolveSupportTarget(deps, room, ME, CASTER_FLAGS, CLERIC, spell, byName('길동', 2))
    expect(deps.resolveRoomPlayer).toHaveBeenCalledWith(
      room,
      '길동',
      { characterId: ME, flags: CASTER_FLAGS },
      2,
    )
  })

  it('해석되지 않으면(몬스터 이름 포함) 주문별 noTarget 문구다', () => {
    const room = roomWith([ME])
    room.creatures.push(makeCreatureTarget({ instanceId: 'crt-g', name: '고블린' }))
    expect(
      resolveSupportTarget(makeDeps(), room, ME, CASTER_FLAGS, CLERIC, spell, byName('고블린')),
    ).toEqual(noTarget)
  })

  it('주문마다 다른 noTarget 문구를 쓴다(원기회복)', () => {
    expect(
      resolveSupportTarget(
        makeDeps(),
        roomWith([ME]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        spellOf(SPELL_NO.SMENDW),
        byName('없음'),
      ),
    ).toEqual(targetRejected('그러한 사람은 존재하지 않습니다.'))
  })

  it('리졸버가 찾은 id의 이름이 해석되지 않으면 noTarget이다', () => {
    const deps = makeDeps({
      resolveRoomPlayer: () => OTHER,
      resolveCharacterName: (id) => (id === OTHER ? undefined : NAMES.get(id)),
    })
    expect(
      resolveSupportTarget(
        deps,
        roomWith([ME, OTHER]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        spell,
        byName('길동'),
      ),
    ).toEqual(noTarget)
  })

  it('지목한 다른 플레이어가 라이브 미등록이면 noTarget이다(반영 없는 마나 소모 방지)', () => {
    const deps = makeDeps({ isLive: (id) => id !== OTHER })
    expect(
      resolveSupportTarget(
        deps,
        roomWith([ME, OTHER]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        spell,
        byName('길동'),
      ),
    ).toEqual(noTarget)
  })
})

describe('resolveSupportTarget — room', () => {
  const spell = spellOf(SPELL_NO.SRVIGO)

  it('대상 인자를 무시하고 라이브 점유자 전원(시전자 포함, 도착 순서)을 담는다', () => {
    const deps = makeDeps({ isLive: (id) => id !== THIRD })
    const room = roomWith([OTHER, ME, THIRD])
    expect(
      resolveSupportTarget(deps, room, ME, CASTER_FLAGS, CLERIC, spell, byName('길동', 1)),
    ).toEqual({
      kind: 'room',
      characterIds: [OTHER, ME],
    })
    expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
  })

  it('대상이 없어도 같은 규칙이다', () => {
    expect(
      resolveSupportTarget(
        makeDeps(),
        roomWith([ME, THIRD]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        spell,
        NONE,
      ),
    ).toEqual({
      kind: 'room',
      characterIds: [ME, THIRD],
    })
  })
})

describe('resolveSupportTarget — restore', () => {
  const spell = spellOf(SPELL_NO.SRESTO)
  const noTarget = targetRejected('그런 사람은 존재하지 않습니다.')

  it('대상 없음 + CARETAKER면 self다', () => {
    expect(
      resolveSupportTarget(makeDeps(), roomWith([ME]), ME, CASTER_FLAGS, CARETAKER, spell, NONE),
    ).toEqual({
      kind: 'self',
    })
  })

  it('대상 없음 + INVINCIBLE이면 selfForbidden 원문으로 거부한다', () => {
    expect(
      resolveSupportTarget(makeDeps(), roomWith([ME]), ME, CASTER_FLAGS, INVINCIBLE, spell, NONE),
    ).toEqual(targetRejected('자신에게 외울수 없습니다.'))
  })

  it('자기 이름이면 noTarget이다(D3 — 도력반만 자기 지목 거부)', () => {
    expect(
      resolveSupportTarget(
        makeDeps(),
        roomWith([ME, OTHER]),
        ME,
        CASTER_FLAGS,
        CARETAKER,
        spell,
        byName('나그네'),
      ),
    ).toEqual(noTarget)
  })

  it('부재면 noTarget이다', () => {
    expect(
      resolveSupportTarget(
        makeDeps(),
        roomWith([ME]),
        ME,
        CASTER_FLAGS,
        CARETAKER,
        spell,
        byName('길동'),
      ),
    ).toEqual(noTarget)
  })

  it('다른 플레이어면 player다', () => {
    expect(
      resolveSupportTarget(
        makeDeps(),
        roomWith([ME, OTHER]),
        ME,
        CASTER_FLAGS,
        INVINCIBLE,
        spell,
        byName('길동'),
      ),
    ).toEqual({ kind: 'player', characterId: OTHER, name: '길동' })
  })

  it('지목한 다른 플레이어가 라이브 미등록이면 noTarget이다', () => {
    const deps = makeDeps({ isLive: (id) => id !== OTHER })
    expect(
      resolveSupportTarget(
        deps,
        roomWith([ME, OTHER]),
        ME,
        CASTER_FLAGS,
        INVINCIBLE,
        spell,
        byName('길동'),
      ),
    ).toEqual(noTarget)
  })
})

describe('resolveSupportTarget — 표 조립 오류', () => {
  it('single 주문에 noTarget 문구가 없으면 던진다', () => {
    const broken: SupportSpell = { ...spellOf(SPELL_NO.SVIGOR), messages: {} }
    expect(() =>
      resolveSupportTarget(
        makeDeps(),
        roomWith([ME]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        broken,
        byName('없음'),
      ),
    ).toThrow(/messages\.noTarget가 없다/)
  })
})

describe('resolveSupportTarget — id 지목(스펙 §3.2 지원 주문 표)', () => {
  const GONE = 'char-gone'
  const NAMELESS = 'char-nameless'
  const creatureSel: CastTargetSelector = { kind: 'creature', instanceId: 'crt-g' }
  const playerSel = (characterId: string): CastTargetSelector => ({ kind: 'player', characterId })

  describe('room(전회복) — 대상 인자를 무시한다', () => {
    const spell = spellOf(SPELL_NO.SRVIGO)
    const selectors: ReadonlyArray<readonly [string, CastTargetSelector]> = [
      ['creature', creatureSel],
      ['player(다른 사람)', playerSel(OTHER)],
      ['player(떠난 사람)', playerSel(GONE)],
      ['none', NONE],
    ]

    for (const [label, selector] of selectors) {
      it(`${label}여도 라이브 점유자 전원이다`, () => {
        const deps = makeDeps()
        expect(
          resolveSupportTarget(
            deps,
            roomWith([ME, OTHER]),
            ME,
            CASTER_FLAGS,
            CLERIC,
            spell,
            selector,
          ),
        ).toEqual({ kind: 'room', characterIds: [ME, OTHER] })
        expect(deps.resolveRoomPlayerById).not.toHaveBeenCalled()
      })
    }
  })

  describe('single', () => {
    const spell = spellOf(SPELL_NO.SVIGOR)
    const noTarget = targetRejected('그런 사람은 존재하지 않습니다.')

    it('creature면 self로 바뀌지 않고 noTarget이다', () => {
      const room = roomWith([ME])
      room.creatures.push(makeCreatureTarget({ instanceId: 'crt-g', name: '고블린' }))
      expect(
        resolveSupportTarget(makeDeps(), room, ME, CASTER_FLAGS, CLERIC, spell, creatureSel),
      ).toEqual(noTarget)
    })

    it('player 본인이면 self다', () => {
      expect(
        resolveSupportTarget(
          makeDeps(),
          roomWith([ME, OTHER]),
          ME,
          CASTER_FLAGS,
          CLERIC,
          spell,
          playerSel(ME),
        ),
      ).toEqual({ kind: 'self' })
    })

    it('다른 라이브 사람이면 player{characterId, name}이고 이름 리졸버는 부르지 않는다', () => {
      const deps = makeDeps()
      const room = roomWith([ME, OTHER])
      expect(
        resolveSupportTarget(deps, room, ME, CASTER_FLAGS, CLERIC, spell, playerSel(OTHER)),
      ).toEqual({
        kind: 'player',
        characterId: OTHER,
        name: '길동',
      })
      expect(deps.resolveRoomPlayerById).toHaveBeenCalledWith(room, OTHER, {
        characterId: ME,
        flags: CASTER_FLAGS,
      })
      expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
    })

    it('방에 없는 사람(떠난 사람)이면 noTarget이다', () => {
      expect(
        resolveSupportTarget(
          makeDeps(),
          roomWith([ME]),
          ME,
          CASTER_FLAGS,
          CLERIC,
          spell,
          playerSel(OTHER),
        ),
      ).toEqual(noTarget)
    })

    it('표시 이름이 해석되지 않는 점유자면 noTarget이다', () => {
      expect(
        resolveSupportTarget(
          makeDeps(),
          roomWith([ME, NAMELESS]),
          ME,
          CASTER_FLAGS,
          CLERIC,
          spell,
          playerSel(NAMELESS),
        ),
      ).toEqual(noTarget)
    })

    it('라이브 미등록이면 noTarget이다', () => {
      const deps = makeDeps({ isLive: (id) => id !== OTHER })
      expect(
        resolveSupportTarget(
          deps,
          roomWith([ME, OTHER]),
          ME,
          CASTER_FLAGS,
          CLERIC,
          spell,
          playerSel(OTHER),
        ),
      ).toEqual(noTarget)
    })

    it('characterId=가람별이면 가람별이고 이름 가람은 이름 순서로 앞선 가람이다(입장 순서와 무관)', () => {
      const GARAMBYEOL = 'char-garambyeol'
      const GARAM = 'char-garam'
      const names = new Map([
        [ME, '나그네'],
        [GARAMBYEOL, '가람별'],
        [GARAM, '가람'],
      ])
      const resolveCharacterName: ResolveCharacterName = (id) => names.get(id)
      const deps = makeDeps({
        resolveRoomPlayer: createRoomPlayerResolver(resolveCharacterName, NO_ACTOR_FLAGS),
        resolveRoomPlayerById: createRoomPlayerByIdResolver(resolveCharacterName, NO_ACTOR_FLAGS),
        resolveCharacterName,
      })
      // 가람별이 먼저 입장했어도 이름 순서는 '가람' < '가람별'이다 — 두 지목이 다른 대상을 가리킨다.
      const room = roomWith([ME, GARAMBYEOL, GARAM])

      expect(
        resolveSupportTarget(deps, room, ME, CASTER_FLAGS, CLERIC, spell, playerSel(GARAMBYEOL)),
      ).toEqual({
        kind: 'player',
        characterId: GARAMBYEOL,
        name: '가람별',
      })
      expect(
        resolveSupportTarget(deps, room, ME, CASTER_FLAGS, CLERIC, spell, byName('가람')),
      ).toEqual({
        kind: 'player',
        characterId: GARAM,
        name: '가람',
      })
    })
  })

  describe('restore(도력반)', () => {
    const spell = spellOf(SPELL_NO.SRESTO)
    const noTarget = targetRejected('그런 사람은 존재하지 않습니다.')

    it('creature면 noTarget이다(CARETAKER여도 self로 바뀌지 않는다)', () => {
      expect(
        resolveSupportTarget(
          makeDeps(),
          roomWith([ME]),
          ME,
          CASTER_FLAGS,
          CARETAKER,
          spell,
          creatureSel,
        ),
      ).toEqual(noTarget)
    })

    it('player 본인이면 noTarget이다', () => {
      expect(
        resolveSupportTarget(
          makeDeps(),
          roomWith([ME]),
          ME,
          CASTER_FLAGS,
          CARETAKER,
          spell,
          playerSel(ME),
        ),
      ).toEqual(noTarget)
    })

    it('다른 라이브 사람이면 player다', () => {
      expect(
        resolveSupportTarget(
          makeDeps(),
          roomWith([ME, OTHER]),
          ME,
          CASTER_FLAGS,
          INVINCIBLE,
          spell,
          playerSel(OTHER),
        ),
      ).toEqual({ kind: 'player', characterId: OTHER, name: '길동' })
    })

    it('떠난 사람·이름 미해석·라이브 미등록이면 noTarget이다', () => {
      expect(
        resolveSupportTarget(
          makeDeps(),
          roomWith([ME]),
          ME,
          CASTER_FLAGS,
          INVINCIBLE,
          spell,
          playerSel(OTHER),
        ),
      ).toEqual(noTarget)
      expect(
        resolveSupportTarget(
          makeDeps(),
          roomWith([ME, NAMELESS]),
          ME,
          CASTER_FLAGS,
          INVINCIBLE,
          spell,
          playerSel(NAMELESS),
        ),
      ).toEqual(noTarget)
      expect(
        resolveSupportTarget(
          makeDeps({ isLive: (id) => id !== OTHER }),
          roomWith([ME, OTHER]),
          ME,
          CASTER_FLAGS,
          INVINCIBLE,
          spell,
          playerSel(OTHER),
        ),
      ).toEqual(noTarget)
    })
  })
})
