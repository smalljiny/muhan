import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type RoomNode } from 'shared'
import { CARETAKER, CLERIC, INVINCIBLE } from '../combat/constants.js'
import { SUPPORT_SPELLS, type SupportSpell } from '../magic/supportSpells.js'
import { makeRoom } from '../magic/offensiveSpell.testutil.js'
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
 * 지원 주문 대상 해석의 HP 0 분기(#234 D9·D12, 스펙 §3.5 분기표 6행) — 순수 `resolveSupportTarget`에
 * 페이크 `SupportTargetDeps`를 준다. 기존 분기 결과는 `supportGates.test.ts`가 고정하고(모두 `hasPositiveHp`
 * 통과), 이 파일은 HP ≤ 0일 때 덧붙는 판정만 본다. 각 케이스는 HP 판정 앞의 단계(리졸버·자기 판정·`isLive`)를
 * 모두 통과하는 입력으로 만든다(다층 guard 원칙).
 */

function spellOf(spellNo: number): SupportSpell {
  const spell = SUPPORT_SPELLS.get(spellNo)
  if (spell === undefined) throw new Error(`SUPPORT_SPELLS에 ${spellNo}가 없다`)
  return spell
}

const rejectedWith = (message: string) => ({ kind: 'rejected', message })

const ME = 'char-me'
const OTHER = 'char-other'
/** 시전자 합성 P-flag hex — 감지(PDINVI) 없음. 플레이어 리졸버의 투명 게이트 관찰자 쪽 인자다. */
const CASTER_FLAGS = ''
/** 점유자 합성 flags 리졸버 — 전원 빈 hex(투명 없음). */
const NO_ACTOR_FLAGS = (): string => ''
const THIRD = 'char-third'
const NAMES: ReadonlyMap<string, string> = new Map([
  [ME, '나그네'],
  [OTHER, '길동'],
  [THIRD, '춘향'],
])

const NONE: CastTargetSelector = { kind: 'none' }
const byName = (query: string): CastTargetSelector => ({ kind: 'name', query })
const byId = (characterId: string): CastTargetSelector => ({ kind: 'player', characterId })

function roomWith(occupants: readonly string[]): RoomNode {
  const room = makeRoom()
  for (const id of occupants) room.occupants.add(id)
  return room
}

/** `hpZero`에 든 id만 HP ≤ 0으로 본다. 나머지 seam은 실 리졸버·전원 라이브다. */
function makeDeps(
  hpZero: readonly string[],
  over: Partial<SupportTargetDeps> = {},
): SupportTargetDeps {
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
    hasPositiveHp: vi.fn((id: string) => !hpZero.includes(id)),
    ...over,
  }
}

describe('resolveSupportTarget — HP 0 대상(#234 §3.5 분기표)', () => {
  const vigor = spellOf(SPELL_NO.SVIGOR)
  const vigorNoTarget = rejectedWith('그런 사람은 존재하지 않습니다.')
  const restore = spellOf(SPELL_NO.SRESTO)
  const restoreNoTarget = rejectedWith('그런 사람은 존재하지 않습니다.')

  it('single + 지목 없음: 시전자 HP 0이면 주문별 noTarget이다(원기회복 문구)', () => {
    const room = roomWith([ME, OTHER])
    expect(
      resolveSupportTarget(
        makeDeps([ME]),
        room,
        ME,
        CASTER_FLAGS,
        CLERIC,
        spellOf(SPELL_NO.SMENDW),
        NONE,
      ),
    ).toEqual(rejectedWith('그러한 사람은 존재하지 않습니다.'))
    expect(
      resolveSupportTarget(makeDeps([ME]), room, ME, CASTER_FLAGS, CLERIC, vigor, NONE),
    ).toEqual(vigorNoTarget)
  })

  it('single + 자기 지목(이름·id): 시전자 HP 0이면 noTarget이다', () => {
    const room = roomWith([ME, OTHER])
    expect(
      resolveSupportTarget(makeDeps([ME]), room, ME, CASTER_FLAGS, CLERIC, vigor, byName('나그네')),
    ).toEqual(vigorNoTarget)
    expect(
      resolveSupportTarget(makeDeps([ME]), room, ME, CASTER_FLAGS, CLERIC, vigor, byId(ME)),
    ).toEqual(vigorNoTarget)
  })

  it('restore + 자기 지목: 시전자 HP와 무관하게 기존대로 noTarget이다(HP 판정을 하지 않는다)', () => {
    const deps = makeDeps([ME])
    expect(
      resolveSupportTarget(
        deps,
        roomWith([ME, OTHER]),
        ME,
        CASTER_FLAGS,
        CARETAKER,
        restore,
        byName('나그네'),
      ),
    ).toEqual(restoreNoTarget)
    expect(deps.hasPositiveHp).not.toHaveBeenCalled()
  })

  it('single·restore + 타인 지목: 대상 HP 0이면 noTarget이다(이름·id)', () => {
    const room = roomWith([ME, OTHER])
    expect(
      resolveSupportTarget(
        makeDeps([OTHER]),
        room,
        ME,
        CASTER_FLAGS,
        CLERIC,
        vigor,
        byName('길동'),
      ),
    ).toEqual(vigorNoTarget)
    expect(
      resolveSupportTarget(makeDeps([OTHER]), room, ME, CASTER_FLAGS, CLERIC, vigor, byId(OTHER)),
    ).toEqual(vigorNoTarget)
    expect(
      resolveSupportTarget(
        makeDeps([OTHER]),
        room,
        ME,
        CASTER_FLAGS,
        INVINCIBLE,
        restore,
        byName('길동'),
      ),
    ).toEqual(restoreNoTarget)
  })

  it('타인 지목: HP 판정은 isLive 뒤다 — 라이브 미등록이면 HP를 묻지 않고 기존 noTarget이다', () => {
    const deps = makeDeps([], { isLive: (id) => id !== OTHER })
    expect(
      resolveSupportTarget(
        deps,
        roomWith([ME, OTHER]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        vigor,
        byName('길동'),
      ),
    ).toEqual(vigorNoTarget)
    expect(deps.hasPositiveHp).not.toHaveBeenCalled()
  })

  it('타인 지목: 시전자 HP 0이어도 대상 HP가 양수면 player다(시전자 HP는 보지 않는다)', () => {
    expect(
      resolveSupportTarget(
        makeDeps([ME]),
        roomWith([ME, OTHER]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        vigor,
        byName('길동'),
      ),
    ).toEqual({ kind: 'player', characterId: OTHER, name: '길동' })
  })

  it('restore + 지목 없음 + class < CARETAKER: 시전자 HP 0이어도 selfForbidden이 우선한다', () => {
    const deps = makeDeps([ME])
    expect(
      resolveSupportTarget(deps, roomWith([ME]), ME, CASTER_FLAGS, INVINCIBLE, restore, NONE),
    ).toEqual(rejectedWith('자신에게 외울수 없습니다.'))
    expect(deps.hasPositiveHp).not.toHaveBeenCalled()
  })

  it('restore + 지목 없음 + class ≥ CARETAKER: 시전자 HP 0이면 noTarget이다', () => {
    expect(
      resolveSupportTarget(
        makeDeps([ME]),
        roomWith([ME]),
        ME,
        CASTER_FLAGS,
        CARETAKER,
        restore,
        NONE,
      ),
    ).toEqual(restoreNoTarget)
  })

  it('room(전회복): HP 0 점유자(시전자 포함)를 빼고 도착 순서를 유지한다', () => {
    const deps = makeDeps([ME, OTHER])
    expect(
      resolveSupportTarget(
        deps,
        roomWith([OTHER, THIRD, ME]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        spellOf(SPELL_NO.SRVIGO),
        NONE,
      ),
    ).toEqual({ kind: 'room', characterIds: [THIRD] })
  })

  it('room(전회복): 라이브 미등록 점유자는 HP를 묻지 않고 빠진다', () => {
    const deps = makeDeps([], { isLive: (id) => id !== OTHER })
    expect(
      resolveSupportTarget(
        deps,
        roomWith([ME, OTHER, THIRD]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        spellOf(SPELL_NO.SRVIGO),
        NONE,
      ),
    ).toEqual({ kind: 'room', characterIds: [ME, THIRD] })
    expect(deps.hasPositiveHp).not.toHaveBeenCalledWith(OTHER)
  })

  it('room(전회복): 점유자 전원 HP 0이면 빈 목록이다(거부하지 않는다 — D13)', () => {
    expect(
      resolveSupportTarget(
        makeDeps([ME, OTHER]),
        roomWith([ME, OTHER]),
        ME,
        CASTER_FLAGS,
        CLERIC,
        spellOf(SPELL_NO.SRVIGO),
        NONE,
      ),
    ).toEqual({ kind: 'room', characterIds: [] })
  })

  it('HP가 양수면 모든 분기가 기존 결과 그대로다', () => {
    const deps = makeDeps([])
    const room = roomWith([ME, OTHER])
    expect(resolveSupportTarget(deps, room, ME, CASTER_FLAGS, CLERIC, vigor, NONE)).toEqual({
      kind: 'self',
    })
    expect(
      resolveSupportTarget(deps, room, ME, CASTER_FLAGS, CLERIC, vigor, byName('나그네')),
    ).toEqual({
      kind: 'self',
    })
    expect(resolveSupportTarget(deps, room, ME, CASTER_FLAGS, CARETAKER, restore, NONE)).toEqual({
      kind: 'self',
    })
    expect(
      resolveSupportTarget(deps, room, ME, CASTER_FLAGS, CLERIC, vigor, byName('길동')),
    ).toEqual({
      kind: 'player',
      characterId: OTHER,
      name: '길동',
    })
  })
})
