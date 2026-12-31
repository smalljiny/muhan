import { describe, it, expect, vi } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import { F_SET, MHIDDN, MUNKIL, PDINVI, PINVIS } from '../world/hexFlags.js'
import {
  createRoomPlayerByIdResolver,
  createRoomPlayerResolver,
  resolveRoomCreature,
  resolveRoomCreatureById,
  type RoomCreatureByIdResolver,
  type RoomCreatureResolver,
  type RoomPlayerByIdResolver,
  type RoomPlayerResolver,
} from '../world/roomTargetResolvers.js'
import { makeCreatureTarget, makeRoom } from '../magic/offensiveSpell.testutil.js'
import {
  castTargetSelectorOf,
  resolveCastTarget,
  type CastTargetDeps,
  type CastTargetSelector,
} from './castGates.js'

/**
 * 시전 대상 해석 — 스펙 §3.3 대상 해석 표, 오라클 `magic1.c:1020-1060`(몬스터 → 플레이어 순).
 * 리졸버는 실제 방 스코프 리졸버를 쓴다(서수 전달 단언만 spy로 감싼다).
 */

const ACTOR_ID = 'char-me'
const OTHER_ID = 'char-other'
const NAMES: ReadonlyMap<string, string> = new Map([
  [ACTOR_ID, '나그네'],
  [OTHER_ID, '길동'],
])

/** 방 하나에 몬스터·플레이어를 배치한다. makeRoom은 매번 새 객체를 준다. */
function roomWith(creatures: CreatureInstance[], occupants: string[] = [ACTOR_ID]): RoomNode {
  const room = makeRoom()
  room.creatures.push(...creatures)
  for (const id of occupants) room.occupants.add(id)
  return room
}

const NONE: CastTargetSelector = { kind: 'none' }

/** 점유자 합성 flags 리졸버 — 전원 빈 hex(투명 없음). */
const NO_ACTOR_FLAGS = (): string => ''

/** 이름 selector — 서수가 없으면 키를 두지 않는다(와이어 변환과 같은 형태). */
function byName(query: string, ordinal?: number): CastTargetSelector {
  return ordinal === undefined ? { kind: 'name', query } : { kind: 'name', query, ordinal }
}

function realDeps(): CastTargetDeps {
  const resolveCharacterName = (id: string): string | undefined => NAMES.get(id)
  return {
    resolveRoomCreature,
    resolveRoomCreatureById,
    resolveRoomPlayer: createRoomPlayerResolver(resolveCharacterName, NO_ACTOR_FLAGS),
    resolveRoomPlayerById: createRoomPlayerByIdResolver(resolveCharacterName, NO_ACTOR_FLAGS),
  }
}

/** 리졸버 4종을 모두 spy로 둔 deps — 호출 여부 단언용. 지정하지 않은 리졸버는 미해석(undefined)을 돌려준다. */
function spyDeps(over: Partial<CastTargetDeps> = {}) {
  return {
    resolveRoomCreature: vi.fn<RoomCreatureResolver>(over.resolveRoomCreature),
    resolveRoomCreatureById: vi.fn<RoomCreatureByIdResolver>(over.resolveRoomCreatureById),
    resolveRoomPlayer: vi.fn<RoomPlayerResolver>(over.resolveRoomPlayer),
    resolveRoomPlayerById: vi.fn<RoomPlayerByIdResolver>(over.resolveRoomPlayerById),
  }
}

describe('resolveCastTarget', () => {
  it('target이 없으면 자기대상이다(리졸버를 부르지 않는다)', () => {
    const deps = spyDeps()
    expect(resolveCastTarget(deps, roomWith([]), ACTOR_ID, '', NONE)).toEqual({ kind: 'self' })
    expect(deps.resolveRoomCreature).not.toHaveBeenCalled()
    expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
  })

  it('몬스터가 적중하면 그 몬스터를 대상으로 돌려준다', () => {
    const goblin = makeCreatureTarget({ instanceId: 'crt-g', name: '고블린' })
    const result = resolveCastTarget(realDeps(), roomWith([goblin]), ACTOR_ID, '', byName('고블린'))
    expect(result).toEqual({ kind: 'creature', creature: goblin })
  })

  it('몬스터를 플레이어보다 먼저 찾는다(magic1.c:1026-1039)', () => {
    // 같은 이름의 몬스터와 플레이어가 함께 있으면 몬스터가 이긴다.
    const named = makeCreatureTarget({ instanceId: 'crt-k', name: '길동' })
    const result = resolveCastTarget(
      realDeps(),
      roomWith([named], [ACTOR_ID, OTHER_ID]),
      ACTOR_ID,
      '',
      byName('길동'),
    )
    expect(result).toEqual({ kind: 'creature', creature: named })
  })

  it('몬스터가 없고 다른 플레이어가 적중하면 사람 대상으로 돌려준다(magic1.c:1029-1039)', () => {
    const result = resolveCastTarget(
      realDeps(),
      roomWith([], [ACTOR_ID, OTHER_ID]),
      ACTOR_ID,
      '',
      byName('길동'),
    )
    expect(result).toEqual({ kind: 'player', characterId: OTHER_ID })
  })

  it('자기 이름을 지목하면 "그런 것은 여기에 존재하지 않습니다."로 거부한다(D15)', () => {
    const result = resolveCastTarget(
      realDeps(),
      roomWith([], [ACTOR_ID, OTHER_ID]),
      ACTOR_ID,
      '',
      byName('나그네'),
    )
    expect(result).toEqual({ kind: 'rejected', message: '그런 것은 여기에 존재하지 않습니다.' })
  })

  it('자기와 다른 플레이어가 함께 접두에 걸려 리졸버가 자기를 먼저 돌려주면 없음으로 거부한다(D15)', () => {
    // 오라클 find_crt는 첫 적중이 자신이면 거기서 끝난다 — 다음 후보로 넘어가지 않는다(magic1.c:1034).
    const deps = spyDeps({ resolveRoomPlayer: () => ACTOR_ID })
    const room = roomWith([], [ACTOR_ID, OTHER_ID])
    expect(resolveCastTarget(deps, room, ACTOR_ID, '', byName('나'))).toEqual({
      kind: 'rejected',
      message: '그런 것은 여기에 존재하지 않습니다.',
    })
  })

  it('몬스터·플레이어 모두 없으면 "그런 것은 여기에 존재하지 않습니다."로 거부한다', () => {
    const result = resolveCastTarget(realDeps(), roomWith([]), ACTOR_ID, '', byName('오크'))
    expect(result).toEqual({ kind: 'rejected', message: '그런 것은 여기에 존재하지 않습니다.' })
  })

  it('MUNKIL 몬스터는 "당신은 그것을 공격할 수 없습니다."로 거부한다(D12)', () => {
    const immune = makeCreatureTarget({ name: '수호신', flags: F_SET('', MUNKIL) })
    const result = resolveCastTarget(realDeps(), roomWith([immune]), ACTOR_ID, '', byName('수호신'))
    expect(result).toEqual({ kind: 'rejected', message: '당신은 그것을 공격할 수 없습니다.' })
    expect(immune.hpcur).toBe(30)
    expect(immune.enemies).toEqual([])
  })

  it('target·관찰자 flags·ordinal을 리졸버에 그대로 전달한다', () => {
    const second = makeCreatureTarget({ instanceId: 'crt-2', name: '고블린' })
    const deps = spyDeps()
    const room = roomWith([second])
    resolveCastTarget(deps, room, ACTOR_ID, 'ffff', byName('고블린', 2))
    expect(deps.resolveRoomCreature).toHaveBeenCalledWith(room, '고블린', 'ffff', 2)
    expect(deps.resolveRoomPlayer).toHaveBeenCalledWith(
      room,
      '고블린',
      { characterId: ACTOR_ID, flags: 'ffff' },
      2,
    )
  })

  it('ordinal로 같은 이름의 두 번째 몬스터를 고른다', () => {
    const first = makeCreatureTarget({ instanceId: 'crt-1', name: '고블린' })
    const second = makeCreatureTarget({ instanceId: 'crt-2', name: '고블린' })
    const result = resolveCastTarget(
      realDeps(),
      roomWith([first, second]),
      ACTOR_ID,
      '',
      byName('고블린', 2),
    )
    expect(result).toEqual({ kind: 'creature', creature: second })
  })

  it('몬스터가 적중하면 플레이어 리졸버를 부르지 않는다', () => {
    const goblin = makeCreatureTarget({ name: '고블린' })
    const deps = spyDeps({ resolveRoomCreature: () => goblin })
    resolveCastTarget(deps, roomWith([goblin]), ACTOR_ID, '', byName('고블린'))
    expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
  })
})

describe('resolveCastTarget — id 지목(스펙 §3.2 공격 주문 표)', () => {
  it('none이면 id 리졸버도 부르지 않고 자기대상이다', () => {
    const deps = spyDeps()
    expect(resolveCastTarget(deps, roomWith([]), ACTOR_ID, '', NONE)).toEqual({ kind: 'self' })
    expect(deps.resolveRoomCreatureById).not.toHaveBeenCalled()
    expect(deps.resolveRoomPlayerById).not.toHaveBeenCalled()
  })

  describe('creature(instanceId)', () => {
    it('id로 해석된 몬스터를 대상으로 돌려준다', () => {
      const first = makeCreatureTarget({ instanceId: 'crt-1', name: '고블린' })
      const second = makeCreatureTarget({ instanceId: 'crt-2', name: '고블린' })
      const result = resolveCastTarget(realDeps(), roomWith([first, second]), ACTOR_ID, '', {
        kind: 'creature',
        instanceId: 'crt-2',
      })
      expect(result).toEqual({ kind: 'creature', creature: second })
    })

    it('id·관찰자 flags를 id 리졸버에 그대로 넘기고 이름 리졸버는 부르지 않는다', () => {
      const room = roomWith([])
      const deps = spyDeps()
      resolveCastTarget(deps, room, ACTOR_ID, 'ffff', { kind: 'creature', instanceId: 'crt-x' })
      expect(deps.resolveRoomCreatureById).toHaveBeenCalledWith(room, 'crt-x', 'ffff')
      expect(deps.resolveRoomCreature).not.toHaveBeenCalled()
    })

    it('MUNKIL 몬스터는 "당신은 그것을 공격할 수 없습니다."로 거부한다', () => {
      const immune = makeCreatureTarget({
        instanceId: 'crt-u',
        name: '수호신',
        flags: F_SET('', MUNKIL),
      })
      const result = resolveCastTarget(realDeps(), roomWith([immune]), ACTOR_ID, '', {
        kind: 'creature',
        instanceId: 'crt-u',
      })
      expect(result).toEqual({ kind: 'rejected', message: '당신은 그것을 공격할 수 없습니다.' })
    })

    it.each([
      { name: 'PDINVI 없음', flags: '' },
      { name: 'PDINVI 있음', flags: F_SET('', PDINVI) },
    ])('숨은 몬스터(MHIDDN)의 id는 없는 id와 같은 notFound다 ($name)', ({ flags }) => {
      const hidden = makeCreatureTarget({ instanceId: 'crt-h', flags: F_SET('', MHIDDN) })
      const room = roomWith([hidden])
      const resolveById = (instanceId: string) =>
        resolveCastTarget(realDeps(), room, ACTOR_ID, flags, { kind: 'creature', instanceId })

      expect(resolveById('crt-h')).toEqual({
        kind: 'rejected',
        message: '그런 것은 여기에 존재하지 않습니다.',
      })
      expect(resolveById('crt-h')).toEqual(resolveById('crt-none'))
    })

    it('미해석이면 notFound이고 플레이어 해석으로 넘어가지 않는다(점유자 id여도)', () => {
      const deps = spyDeps({ resolveRoomPlayerById: () => OTHER_ID })
      const result = resolveCastTarget(deps, roomWith([], [ACTOR_ID, OTHER_ID]), ACTOR_ID, '', {
        kind: 'creature',
        instanceId: OTHER_ID,
      })
      expect(result).toEqual({ kind: 'rejected', message: '그런 것은 여기에 존재하지 않습니다.' })
      expect(deps.resolveRoomPlayerById).not.toHaveBeenCalled()
      expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
    })
  })

  describe('player(characterId)', () => {
    it('다른 사람으로 해석되면 사람 대상으로 돌려준다', () => {
      const result = resolveCastTarget(
        realDeps(),
        roomWith([], [ACTOR_ID, OTHER_ID]),
        ACTOR_ID,
        '',
        { kind: 'player', characterId: OTHER_ID },
      )
      expect(result).toEqual({ kind: 'player', characterId: OTHER_ID })
    })

    it('본인으로 해석되면 notFound다', () => {
      const result = resolveCastTarget(
        realDeps(),
        roomWith([], [ACTOR_ID, OTHER_ID]),
        ACTOR_ID,
        '',
        { kind: 'player', characterId: ACTOR_ID },
      )
      expect(result).toEqual({ kind: 'rejected', message: '그런 것은 여기에 존재하지 않습니다.' })
    })

    it('방에 없는 사람(떠난 사람)이면 notFound다', () => {
      const result = resolveCastTarget(realDeps(), roomWith([], [ACTOR_ID]), ACTOR_ID, '', {
        kind: 'player',
        characterId: OTHER_ID,
      })
      expect(result).toEqual({ kind: 'rejected', message: '그런 것은 여기에 존재하지 않습니다.' })
    })

    it('표시 이름이 해석되지 않는 점유자면 notFound다', () => {
      const result = resolveCastTarget(
        realDeps(),
        roomWith([], [ACTOR_ID, 'char-nameless']),
        ACTOR_ID,
        '',
        { kind: 'player', characterId: 'char-nameless' },
      )
      expect(result).toEqual({ kind: 'rejected', message: '그런 것은 여기에 존재하지 않습니다.' })
    })

    it('몬스터 리졸버를 부르지 않고 id 리졸버에 방·id를 넘긴다', () => {
      const room = roomWith([], [ACTOR_ID, OTHER_ID])
      const deps = spyDeps()
      resolveCastTarget(deps, room, ACTOR_ID, '', { kind: 'player', characterId: OTHER_ID })
      expect(deps.resolveRoomPlayerById).toHaveBeenCalledWith(room, OTHER_ID, {
        characterId: ACTOR_ID,
        flags: '',
      })
      expect(deps.resolveRoomCreature).not.toHaveBeenCalled()
      expect(deps.resolveRoomCreatureById).not.toHaveBeenCalled()
      expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
    })
  })
})

describe('resolveCastTarget — 사람 대상 이름 질의 길이 경계(D8, magic1.c:1034-1035)', () => {
  const NOT_FOUND = { kind: 'rejected', message: '그런 것은 여기에 존재하지 않습니다.' } as const
  /** 이름 리졸버가 질의와 무관하게 다른 사람을 돌려주는 deps — 길이 판정만 겨눈다. */
  const otherPlayerDeps = () => spyDeps({ resolveRoomPlayer: () => OTHER_ID })
  const room = () => roomWith([], [ACTOR_ID, OTHER_ID])

  it.each([
    ['ASCII 1자(1바이트)', 'g', NOT_FOUND],
    ['ASCII 2자(2바이트)', 'gi', { kind: 'player', characterId: OTHER_ID }],
    ['한글 1자(2바이트)', '길', { kind: 'player', characterId: OTHER_ID }],
  ] as const)('이름 질의 %s → %o', (_label, query, expected) => {
    expect(resolveCastTarget(otherPlayerDeps(), room(), ACTOR_ID, '', byName(query))).toEqual(
      expected,
    )
  })

  it('id 지목은 길이 검사가 없다', () => {
    const deps = spyDeps({ resolveRoomPlayerById: () => OTHER_ID })
    expect(
      resolveCastTarget(deps, room(), ACTOR_ID, '', { kind: 'player', characterId: OTHER_ID }),
    ).toEqual({ kind: 'player', characterId: OTHER_ID })
  })

  it('몬스터는 1바이트 질의여도 먼저 잡힌다(길이 검사는 사람 후보에만)', () => {
    const goblin = makeCreatureTarget({ instanceId: 'crt-g', name: 'g' })
    const deps = spyDeps({ resolveRoomCreature: () => goblin, resolveRoomPlayer: () => OTHER_ID })
    expect(
      resolveCastTarget(deps, roomWith([goblin], [ACTOR_ID, OTHER_ID]), ACTOR_ID, '', byName('g')),
    ).toEqual({
      kind: 'creature',
      creature: goblin,
    })
    expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
  })

  it('시전자에게 투명한 사람은 미해석이라 없음이다', () => {
    const invisible = F_SET('', PINVIS)
    const resolveCharacterName = (id: string): string | undefined => NAMES.get(id)
    const flagsOf = (id: string): string => (id === OTHER_ID ? invisible : '')
    const deps: CastTargetDeps = {
      resolveRoomCreature,
      resolveRoomCreatureById,
      resolveRoomPlayer: createRoomPlayerResolver(resolveCharacterName, flagsOf),
      resolveRoomPlayerById: createRoomPlayerByIdResolver(resolveCharacterName, flagsOf),
    }
    expect(resolveCastTarget(deps, room(), ACTOR_ID, '', byName('길동'))).toEqual(NOT_FOUND)
  })
})

describe('castTargetSelectorOf', () => {
  const base = { type: 'progress:cast', spell: '화염' } as const

  it('대상 필드가 모두 없으면 none이다', () => {
    expect(castTargetSelectorOf(base)).toEqual({ kind: 'none' })
  })

  it('target은 name이고 ordinal이 없으면 키를 두지 않는다', () => {
    expect(castTargetSelectorOf({ ...base, target: '고블린' })).toStrictEqual({
      kind: 'name',
      query: '고블린',
    })
    expect(castTargetSelectorOf({ ...base, target: '고블린', ordinal: 2 })).toEqual({
      kind: 'name',
      query: '고블린',
      ordinal: 2,
    })
  })

  it('instanceId는 creature, characterId는 player다', () => {
    expect(castTargetSelectorOf({ ...base, instanceId: 'crt-1' })).toEqual({
      kind: 'creature',
      instanceId: 'crt-1',
    })
    expect(castTargetSelectorOf({ ...base, characterId: 'char-1' })).toEqual({
      kind: 'player',
      characterId: 'char-1',
    })
  })

  it('대상 필드가 둘 이상이면(스키마가 막아 라이브 도달 불가) undefined다', () => {
    expect(castTargetSelectorOf({ ...base, target: '고블린', instanceId: 'crt-1' })).toBeUndefined()
    expect(castTargetSelectorOf({ ...base, instanceId: 'crt-1', characterId: 'c' })).toBeUndefined()
    expect(castTargetSelectorOf({ ...base, target: '고블린', characterId: 'c' })).toBeUndefined()
  })

  it('target 없이 ordinal이 실리면(스키마가 막아 라이브 도달 불가) undefined다', () => {
    expect(castTargetSelectorOf({ ...base, instanceId: 'crt-1', ordinal: 2 })).toBeUndefined()
    expect(castTargetSelectorOf({ ...base, characterId: 'c', ordinal: 2 })).toBeUndefined()
    expect(castTargetSelectorOf({ ...base, ordinal: 2 })).toBeUndefined()
  })
})
