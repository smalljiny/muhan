import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { ExitEdge, RoomNode } from 'shared'
import { setFlag, XLOCKD, XNOSEE } from './door.js'
import { RONEPL, RONFML } from './moveGates.js'
import type { PresenceJoinContext, PresenceLeaveContext } from './presence.js'
import {
  noopApplyFall,
  tryMove,
  relocateOccupant,
  type TryMoveActor,
  type TryMoveDeps,
} from './tryMove.js'
import type { MoveActor } from './moveTypes.js'
import { flagsHex, makeCreature } from './roomFixtures.testutil.js'
import { MPGUAR, PBLIND, PHIDDN } from './hexFlags.js'
import { XMALES, XNAKED, XPGUAR } from './moveGates.js'

// ── 테스트 픽스처 팩토리 ──────────────────────────────────────────────────────

// 게이트가 읽는 이동자 능력치의 중립 값 — level 10·FIGHTER(4)·플래그 없음·dex 10(bonus 0)·남성(1)·소지 무게 0·hp 50·낙상 저항 0.
// 레벨·경비·성별·무소지 게이트에 걸리지 않고, 숨지 않았으니 은신 단계(14)도 굴리지 않는다.
const GATE_STATS = {
  level: 10,
  class: 4,
  flags: flagsHex(),
  dexterity: 10,
  gender: 1,
  carriedWeight: 0,
  familyId: 0,
  houseId: 0,
  isInvitedTo: () => false,
  hpCurrent: 50,
  fallResistance: () => 0,
} as const

// 출구 엣지(4바이트=32비트 flags). name·targetRoomId·세팅 비트만 지정.
function makeExit(name: string, targetRoomId: number, bits: number[] = []): ExitEdge {
  const flags = [0, 0, 0, 0]
  for (const bit of bits) setFlag(flags, bit)
  return { name, targetRoomId, flags, key: 0, ltime: 0, interval: 60 }
}

// 방(8바이트=64비트 flags). exits·점유자·세팅 비트를 지정.
function makeRoom(
  roomId: number,
  exits: ExitEdge[],
  occupantIds: string[] = [],
  bits: number[] = [],
): RoomNode {
  const flags = [0, 0, 0, 0, 0, 0, 0, 0]
  for (const bit of bits) setFlag(flags, bit)
  return {
    roomId,
    name: `방${roomId}`,
    shortDesc: '',
    longDesc: '',
    exits,
    items: [],
    flags,
    occupants: new Set(occupantIds),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
  }
}

// deps 조립기 — 방 Map + 호출 로그를 가진 fake 방송/시각/rng seam을 주입한다. roll은 은신 유지 굴림 값이다.
function makeDeps(rooms: RoomNode[], currentHour = 12, roll = 1) {
  const graph = new Map<number, RoomNode>()
  for (const room of rooms) graph.set(room.roomId, room)

  // 호출 순서·시점 스냅샷을 기록하는 공유 로그.
  const log: Array<{ event: 'leave' | 'join' | 'release'; room: number; hasActor: boolean }> = []

  const deps: TryMoveDeps = {
    resolveRoom: (roomId) => graph.get(roomId),
    currentHour: () => currentHour,
    broadcastLeave: vi.fn((room: RoomNode, a: MoveActor, _ctx: PresenceLeaveContext) => {
      // leave 시점: actor는 아직 출발 방 점유자여야 한다(재배치 前).
      log.push({ event: 'leave', room: room.roomId, hasActor: room.occupants.has(a.characterId) })
    }),
    broadcastJoin: vi.fn((room: RoomNode, a: MoveActor, _ctx: PresenceJoinContext) => {
      // join 시점: actor는 이미 도착 방 점유자여야 한다(재배치 後).
      log.push({ event: 'join', room: room.roomId, hasActor: room.occupants.has(a.characterId) })
    }),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    stealthRng: vi.fn(() => roll),
    climbRng: () => 100,
    applyFall: noopApplyFall,
    releaseStealth: vi.fn((a: MoveActor) => {
      // 해제 시점: actor는 아직 출발 방 점유자여야 한다(leave 방송 前).
      const room = graph.get(a.currentRoomId)
      log.push({
        event: 'release',
        room: a.currentRoomId,
        hasActor: room?.occupants.has(a.characterId) ?? false,
      })
    }),
  }
  return { deps, graph, log }
}

// ── tryMove — mode별 출구 해석 ────────────────────────────────────────────────

describe('tryMove 출구 해석', () => {
  it('source room을 actor.currentRoomId로 해석하지 못하면 거부한다', () => {
    const { deps } = makeDeps([])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 999, ...GATE_STATS }
    const result = tryMove(deps, actor, '동', 'directional')
    expect(result).toMatchObject({
      ok: false,
      kind: 'rejected',
      reason: '길이 막혀 있습니다',
      fall: { kind: 'none' },
    })
  })

  it.each(['directional', 'named', 'sneak'] as const)(
    '%s mode는 이름/방향으로 출구를 선형 탐색해 target으로 이동한다',
    (mode) => {
      const target = makeRoom(200, [])
      const source = makeRoom(100, [makeExit('동', 200)], ['me'])
      const { deps } = makeDeps([source, target])
      const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
      const result = tryMove(deps, actor, '동', mode)
      expect(result.ok).toBe(true)
      if (result.ok) expect(result.arrivedRoom.roomId).toBe(200)
    },
  )

  it('일치하는 출구가 없으면 "길이 막혀 있습니다"로 거부한다', () => {
    const source = makeRoom(100, [makeExit('동', 200)], ['me'])
    const { deps } = makeDeps([source, makeRoom(200, [])])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    const result = tryMove(deps, actor, '서', 'named')
    expect(result).toMatchObject({
      ok: false,
      kind: 'rejected',
      reason: '길이 막혀 있습니다',
      fall: { kind: 'none' },
    })
  })

  it('XNOSEE 출구는 이름/방향 탐색에서 제외되어 이름 이동이 거부된다(6번째 강제 게이트)', () => {
    const target = makeRoom(200, [])
    const source = makeRoom(100, [makeExit('비밀문', 200, [XNOSEE])], ['me'])
    const { deps } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    const result = tryMove(deps, actor, '비밀문', 'named')
    expect(result).toMatchObject({
      ok: false,
      kind: 'rejected',
      reason: '길이 막혀 있습니다',
      fall: { kind: 'none' },
    })
  })

  it('target을 exit.targetRoomId로 해석한다', () => {
    const target = makeRoom(555, [])
    const source = makeRoom(100, [makeExit('동', 555)], ['me'])
    const { deps } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    const result = tryMove(deps, actor, '동', 'directional')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.arrivedRoom.roomId).toBe(555)
  })
})

// ── tryMove — 통과 시 재배치 + 방송 ──────────────────────────────────────────

describe('tryMove 통과 시 재배치·방송', () => {
  it('점유자를 old.delete/new.add로 재배치한다', () => {
    const target = makeRoom(200, [])
    const source = makeRoom(100, [makeExit('동', 200)], ['me', 'other'])
    const { deps } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    tryMove(deps, actor, '동', 'directional')
    expect(source.occupants.has('me')).toBe(false)
    expect(source.occupants.has('other')).toBe(true)
    expect(target.occupants.has('me')).toBe(true)
  })

  it('broadcastLeave→(재배치)→broadcastJoin 순서로 호출하고, 방송 시점 점유가 정확하다', () => {
    const target = makeRoom(200, [])
    const source = makeRoom(100, [makeExit('동', 200)], ['me'])
    const { deps, log } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    tryMove(deps, actor, '동', 'directional')
    expect(log).toEqual([
      { event: 'leave', room: 100, hasActor: true }, // leave 시점: 아직 출발 방에 있다
      { event: 'join', room: 200, hasActor: true }, // join 시점: 이미 도착 방에 있다
    ])
    expect(deps.broadcastLeave).toHaveBeenCalledTimes(1)
    expect(deps.broadcastJoin).toHaveBeenCalledTimes(1)
  })

  it('통과 이동은 broadcastLeave에 moved-out, broadcastJoin에 moved-in 문맥(mode·선택 출구)을 넘긴다', () => {
    const exit = makeExit('동', 200)
    const target = makeRoom(200, [])
    const source = makeRoom(100, [exit], ['me'])
    const { deps } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    tryMove(deps, actor, '동', 'directional')

    expect(deps.broadcastLeave).toHaveBeenCalledTimes(1)
    expect(deps.broadcastLeave).toHaveBeenCalledWith(source, actor, {
      change: 'moved-out',
      mode: 'directional',
      exit,
    })
    expect(deps.broadcastJoin).toHaveBeenCalledTimes(1)
    expect(deps.broadcastJoin).toHaveBeenCalledWith(target, actor, {
      change: 'moved-in',
      mode: 'directional',
      exit,
    })
    // exit은 선택된 ExitEdge와 같은 참조다(복사본 아님).
    const leaveCtx = vi.mocked(deps.broadcastLeave).mock.calls[0]?.[2]
    const joinCtx = vi.mocked(deps.broadcastJoin).mock.calls[0]?.[2]
    expect(leaveCtx?.change === 'moved-out' && leaveCtx.exit).toBe(exit)
    expect(joinCtx?.change === 'moved-in' && joinCtx.exit).toBe(exit)
  })

  it('통과 시 onRoomEntered entry-hook을 도착 방·actor로 join 직후 1회 호출한다', () => {
    const target = makeRoom(200, [])
    const source = makeRoom(100, [makeExit('동', 200)], ['me'])
    const { deps } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    tryMove(deps, actor, '동', 'directional')
    expect(deps.onRoomEntered).toHaveBeenCalledTimes(1)
    expect(deps.onRoomEntered).toHaveBeenCalledWith(target, actor)
    // entry-hook 호출 시점: actor는 이미 도착 방 점유자다(join 경로).
    expect(target.occupants.has('me')).toBe(true)
  })

  it('거부 시 onRoomEntered를 호출하지 않는다(무변경)', () => {
    const target = makeRoom(200, [])
    const source = makeRoom(100, [makeExit('동', 200, [XLOCKD])], ['me'])
    const { deps } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    tryMove(deps, actor, '동', 'directional')
    expect(deps.onRoomEntered).not.toHaveBeenCalled()
  })

  it('통과 시 onRoomLeft leave-hook을 출발 방·actor로 점유자 delete 직후 1회 호출한다', () => {
    const target = makeRoom(200, [])
    const source = makeRoom(100, [makeExit('동', 200)], ['me'])
    const { deps } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    tryMove(deps, actor, '동', 'directional')
    expect(deps.onRoomLeft).toHaveBeenCalledTimes(1)
    expect(deps.onRoomLeft).toHaveBeenCalledWith(source, actor)
    // leave-hook 호출 시점: actor는 이미 출발 방 점유자에서 제거된 뒤다(deactivate가 빈 방을 요구).
    expect(source.occupants.has('me')).toBe(false)
  })

  it('거부 시 onRoomLeft를 호출하지 않는다(무변경)', () => {
    const target = makeRoom(200, [])
    const source = makeRoom(100, [makeExit('동', 200, [XLOCKD])], ['me'])
    const { deps } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    tryMove(deps, actor, '동', 'directional')
    expect(deps.onRoomLeft).not.toHaveBeenCalled()
  })
})

// ── tryMove — 거부 시 무변경 ─────────────────────────────────────────────────

describe('tryMove 게이트 거부 시 무변경', () => {
  it('XLOCKD 출구는 이동 취소 — 점유자·방송 불변', () => {
    const target = makeRoom(200, [])
    const source = makeRoom(100, [makeExit('동', 200, [XLOCKD])], ['me'])
    const { deps } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    const result = tryMove(deps, actor, '동', 'directional')
    expect(result.ok).toBe(false)
    expect(source.occupants.has('me')).toBe(true)
    expect(target.occupants.size).toBe(0)
    expect(deps.broadcastLeave).not.toHaveBeenCalled()
    expect(deps.broadcastJoin).not.toHaveBeenCalled()
  })

  it('dangling 대상(그래프에 없음)은 이동 취소 — 무변경', () => {
    const source = makeRoom(100, [makeExit('동', 777)], ['me'])
    const { deps } = makeDeps([source])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    const result = tryMove(deps, actor, '동', 'directional')
    expect(result.ok).toBe(false)
    expect(source.occupants.has('me')).toBe(true)
    expect(deps.broadcastLeave).not.toHaveBeenCalled()
  })

  it('정원 초과(RONEPL 방에 이미 1명) 시 이동 취소 — 무변경', () => {
    const target = makeRoom(200, [], ['resident'], [RONEPL])
    const source = makeRoom(100, [makeExit('동', 200)], ['me'])
    const { deps } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    const result = tryMove(deps, actor, '동', 'directional')
    expect(result.ok).toBe(false)
    expect(source.occupants.has('me')).toBe(true)
    expect(target.occupants.has('me')).toBe(false)
    expect(deps.broadcastLeave).not.toHaveBeenCalled()
  })
})

// ── tryMove — 게이트에 출발 방·이동자 능력치를 넘긴다 ──────────────────────────

describe('tryMove 게이트 입력 (출발 방·level·class·flags)', () => {
  it('출발 방에서 싸우는 중이면 전투 게이트로 거부하고 재배치·방송이 없다', () => {
    const target = makeRoom(200, [])
    const source = {
      ...makeRoom(100, [makeExit('동', 200)], ['me']),
      creatures: [makeCreature('m-1', '오크', { enemies: ['me'] })],
    }
    const { deps } = makeDeps([source, target])
    const actor: TryMoveActor = { characterId: 'me', currentRoomId: 100, ...GATE_STATS }
    const result = tryMove(deps, actor, '동', 'directional')
    expect(result).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '싸우는 중에는 이동할 수 없습니다',
      stealth: 'not-hidden',
      fall: { kind: 'none' },
    })
    expect(source.occupants.has('me')).toBe(true)
    expect(target.occupants.has('me')).toBe(false)
    expect(deps.broadcastLeave).not.toHaveBeenCalled()
  })

  it('이동자 level을 레벨 게이트에 넘긴다(lolevel 미달 거부, 충족 통과)', () => {
    const run = (level: number) => {
      const target = { ...makeRoom(200, []), lolevel: 11 }
      const source = makeRoom(100, [makeExit('동', 200)], ['me'])
      const { deps } = makeDeps([source, target])
      return tryMove(
        deps,
        { characterId: 'me', currentRoomId: 100, ...GATE_STATS, level },
        '동',
        'directional',
      )
    }
    expect(run(10)).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '레벨 11 이상이어야 그 곳으로 갈 수 있습니다',
      stealth: 'not-hidden',
      fall: { kind: 'none' },
    })
    expect(run(11).ok).toBe(true)
  })

  it('이동자 class·flags를 경비 게이트에 넘긴다(SUB_DM 면제)', () => {
    const run = (cls: number) => {
      const target = makeRoom(200, [])
      const source = {
        ...makeRoom(100, [makeExit('동', 200, [XPGUAR])], ['me']),
        creatures: [makeCreature('m-1', '문지기', { flags: flagsHex(MPGUAR) })],
      }
      const { deps } = makeDeps([source, target])
      return tryMove(
        deps,
        { characterId: 'me', currentRoomId: 100, ...GATE_STATS, class: cls },
        '동',
        'directional',
      )
    }
    expect(run(4)).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '문지기가 당신의 길을 막습니다',
      stealth: 'not-hidden',
      fall: { kind: 'none' },
    })
    expect(run(11).ok).toBe(true)
  })

  it('이동자 gender를 성별 게이트에 넘긴다(XMALES 출구: 미설정 거부, 남성 통과)', () => {
    const run = (gender: number | undefined) => {
      const target = makeRoom(200, [])
      const source = makeRoom(100, [makeExit('동', 200, [XMALES])], ['me'])
      const { deps } = makeDeps([source, target])
      return tryMove(
        deps,
        { characterId: 'me', currentRoomId: 100, ...GATE_STATS, gender },
        '동',
        'directional',
      )
    }
    expect(run(undefined)).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '남성만 들어갈수 있습니다',
      stealth: 'not-hidden',
      fall: { kind: 'none' },
    })
    expect(run(1).ok).toBe(true)
  })

  it('이동자 carriedWeight를 무소지 게이트에 넘긴다(XNAKED 출구: 소지 무게 있으면 거부)', () => {
    const run = (carriedWeight: number) => {
      const target = makeRoom(200, [])
      const source = makeRoom(100, [makeExit('동', 200, [XNAKED])], ['me'])
      const { deps } = makeDeps([source, target])
      return tryMove(
        deps,
        { characterId: 'me', currentRoomId: 100, ...GATE_STATS, carriedWeight },
        '동',
        'directional',
      )
    }
    expect(run(3)).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '뭘 가지고는 들어갈수 없습니다',
      stealth: 'not-hidden',
      fall: { kind: 'none' },
    })
    expect(run(0).ok).toBe(true)
  })

  it('이동자 familyId를 패거리 전용 게이트에 넘긴다(RONFML 방: special과 다르면 거부)', () => {
    const run = (familyId: number) => {
      const target = { ...makeRoom(200, [], [], [RONFML]), special: 3 }
      const source = makeRoom(100, [makeExit('동', 200)], ['me'])
      const { deps } = makeDeps([source, target])
      return tryMove(
        deps,
        { characterId: 'me', currentRoomId: 100, ...GATE_STATS, familyId },
        '동',
        'directional',
      )
    }
    expect(run(4)).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '그곳은 당신이 갈수 없는 곳입니다',
      stealth: 'not-hidden',
      fall: { kind: 'none' },
    })
    expect(run(3).ok).toBe(true)
  })
})

// ── tryMove — 은신 유지 단계 14 (command2.c:467-492, D9) ──────────────────────

describe('tryMove 은신 유지 단계 (14)', () => {
  // THIEF(8) L5 dex 17(bonus 2) → chance min(85, 5 + 6*2 + 3*2) = 23.
  const THIEF_HIDDEN = {
    level: 5,
    class: 8,
    flags: flagsHex(PHIDDN),
    dexterity: 17,
    gender: 1,
    carriedWeight: 0,
    familyId: 0,
    houseId: 0,
    isInvitedTo: () => false,
    hpCurrent: 50,
    fallResistance: () => 0,
  } as const
  const hiddenActor = (over: Partial<TryMoveActor> = {}): TryMoveActor => ({
    characterId: 'me',
    currentRoomId: 100,
    ...THIEF_HIDDEN,
    ...over,
  })
  const setup = (roll: number, targetOver: Partial<RoomNode> = {}, exitBits: number[] = []) => {
    const target = { ...makeRoom(200, []), ...targetOver }
    const source = makeRoom(100, [makeExit('동', 200, exitBits)], ['me'])
    return { source, target, ...makeDeps([source, target], 12, roll) }
  }

  it('숨지 않은 이동자는 굴림·해제 없이 not-hidden으로 이동한다', () => {
    const { deps } = setup(1)
    const result = tryMove(
      deps,
      { characterId: 'me', currentRoomId: 100, ...GATE_STATS },
      '동',
      'directional',
    )
    expect(result).toMatchObject({ ok: true, stealth: 'not-hidden' })
    expect(deps.stealthRng).not.toHaveBeenCalled()
    expect(deps.releaseStealth).not.toHaveBeenCalled()
  })

  it('도둑이 굴림 n = chance(23)면 은신을 유지하고 해제하지 않는다(dex는 bonusOf로 바꾼다)', () => {
    const { deps } = setup(23)
    const result = tryMove(deps, hiddenActor(), '동', 'directional')
    expect(result).toMatchObject({ ok: true, stealth: 'kept' })
    expect(deps.stealthRng).toHaveBeenCalledTimes(1)
    expect(deps.releaseStealth).not.toHaveBeenCalled()
  })

  it('도둑이 굴림 n = chance + 1이면 lost-roll이고 leave 방송 전에 1회 해제한 뒤 이동한다', () => {
    const { deps, log, target } = setup(24)
    const result = tryMove(deps, hiddenActor(), '동', 'directional')
    expect(result).toMatchObject({ ok: true, stealth: 'lost-roll' })
    expect(deps.releaseStealth).toHaveBeenCalledTimes(1)
    expect(deps.releaseStealth).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: 'me', currentRoomId: 100 }),
    )
    expect(log.map((entry) => entry.event)).toEqual(['release', 'leave', 'join'])
    expect(target.occupants.has('me')).toBe(true)
  })

  it('실명이면 chance를 20으로 자른다(L100 dex 44 → 85 → 20, n = 21은 lost-roll)', () => {
    const blindHidden = { level: 100, flags: flagsHex(PHIDDN, PBLIND), dexterity: 44 }
    const kept = setup(20)
    expect(tryMove(kept.deps, hiddenActor(blindHidden), '동', 'directional')).toMatchObject({
      stealth: 'kept',
    })
    const lost = setup(21)
    expect(tryMove(lost.deps, hiddenActor(blindHidden), '동', 'directional')).toMatchObject({
      stealth: 'lost-roll',
    })
  })

  it.each([
    ['FIGHTER', 4],
    ['RANGER', 7],
    ['INVINCIBLE', 9],
  ])('자격 없는 숨은 %s는 굴림 없이 lost-ineligible로 1회 해제하고 이동한다', (_name, cls) => {
    const { deps, log } = setup(1)
    const result = tryMove(deps, hiddenActor({ class: cls }), '동', 'directional')
    expect(result).toMatchObject({ ok: true, stealth: 'lost-ineligible' })
    expect(deps.stealthRng).not.toHaveBeenCalled()
    expect(deps.releaseStealth).toHaveBeenCalledTimes(1)
    expect(log.map((entry) => entry.event)).toEqual(['release', 'leave', 'join'])
  })

  it('출발 측 게이트(잠김)에 거부되면 굴림·해제가 없어 은신이 그대로다', () => {
    const { deps, source } = setup(99, {}, [XLOCKD])
    const result = tryMove(deps, hiddenActor(), '동', 'directional')
    expect(result).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '문이 잠겨 있습니다',
      stealth: 'not-hidden',
      fall: { kind: 'none' },
    })
    expect(deps.stealthRng).not.toHaveBeenCalled()
    expect(deps.releaseStealth).not.toHaveBeenCalled()
    expect(source.occupants.has('me')).toBe(true)
  })

  it('목적지 측 게이트(레벨)에 거부되면 이미 실행한 해제가 남고 lost-roll을 돌려준다', () => {
    const { deps, source, target } = setup(24, { lolevel: 11 })
    const result = tryMove(deps, hiddenActor(), '동', 'directional')
    expect(result).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '레벨 11 이상이어야 그 곳으로 갈 수 있습니다',
      stealth: 'lost-roll',
      fall: { kind: 'none' },
    })
    expect(deps.releaseStealth).toHaveBeenCalledTimes(1)
    expect(deps.broadcastLeave).not.toHaveBeenCalled()
    expect(source.occupants.has('me')).toBe(true)
    expect(target.occupants.has('me')).toBe(false)
  })

  it('목적지 측 거부에서 은신을 유지했으면 kept를 돌려주고 해제하지 않는다', () => {
    const { deps } = setup(1, { lolevel: 11 })
    const result = tryMove(deps, hiddenActor(), '동', 'directional')
    expect(result).toMatchObject({ ok: false, stealth: 'kept' })
    expect(deps.releaseStealth).not.toHaveBeenCalled()
  })
})

// ── flag-52 latent bug 비재현 (구조적 확인) ──────────────────────────────────

describe('flag-52 latent bug 비재현', () => {
  it('tryMove.ts 실행 코드에 상수 52·flag 52 검사가 존재하지 않는다', () => {
    const src = readFileSync(fileURLToPath(new URL('./tryMove.ts', import.meta.url)), 'utf8')
    // A4 §8 경고: F_ISSET(ext, 52)는 4바이트 exit flags 범위 밖 접근 → 재도입 방지.
    // 주석(오라클 경고 문서)은 52를 의도적으로 언급하므로 실행 코드만 검사한다:
    // 블록 주석(/* */)과 라인 주석(//)을 제거한 뒤 남은 코드에 리터럴 52가 없어야 한다.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
    expect(code).not.toMatch(/\b52\b/)
  })
})

// ── relocateOccupant (이동·도망 공용 재배치) ─────────────────────────────────

describe('relocateOccupant', () => {
  function setup() {
    const exit = makeExit('북', 200)
    const source = makeRoom(100, [exit], ['me'])
    const target = makeRoom(200, [])
    const actor: MoveActor = { characterId: 'me', currentRoomId: 100 }
    const log: string[] = []
    const deps = {
      broadcastLeave: vi.fn((room: RoomNode, a: MoveActor, _ctx: PresenceLeaveContext) => {
        log.push(`leave:src=${source.occupants.has(a.characterId)}`)
        expect(room).toBe(source)
      }),
      onRoomLeft: vi.fn((_room: RoomNode, a: MoveActor) => {
        log.push(`left:src=${source.occupants.has(a.characterId)}`)
      }),
      broadcastJoin: vi.fn((_room: RoomNode, a: MoveActor, _ctx: PresenceJoinContext) => {
        log.push(`join:dst=${target.occupants.has(a.characterId)}`)
      }),
      onRoomEntered: vi.fn((_room: RoomNode, a: MoveActor) => {
        log.push(`entered:dst=${target.occupants.has(a.characterId)}`)
      }),
    }
    return { exit, source, target, actor, log, deps }
  }

  it('leave 방송 → 출발 방 제거 → onRoomLeft → 도착 방 추가 → join 방송 → onRoomEntered 순서로 실행한다', () => {
    const { exit, source, target, actor, log, deps } = setup()
    relocateOccupant(deps, source, target, actor, { mode: 'directional', exit })
    expect(log).toEqual(['leave:src=true', 'left:src=false', 'join:dst=true', 'entered:dst=true'])
    expect(source.occupants.has('me')).toBe(false)
    expect(target.occupants.has('me')).toBe(true)
  })

  it('flee ctx를 leave·join 방송 문맥에 그대로 싣는다', () => {
    const { exit, source, target, actor, deps } = setup()
    relocateOccupant(deps, source, target, actor, { mode: 'flee', exit })
    expect(deps.broadcastLeave).toHaveBeenCalledWith(source, actor, {
      change: 'moved-out',
      mode: 'flee',
      exit,
    })
    expect(deps.broadcastJoin).toHaveBeenCalledWith(target, actor, {
      change: 'moved-in',
      mode: 'flee',
      exit,
    })
    expect(deps.onRoomLeft).toHaveBeenCalledWith(source, actor)
    expect(deps.onRoomEntered).toHaveBeenCalledWith(target, actor)
  })

  it('출구 없는 재배치는 같은 순서로 exited·entered 문맥을 싣는다', () => {
    const { source, target, actor, log, deps } = setup()
    relocateOccupant(deps, source, target, actor, { exitless: true })
    expect(log).toEqual(['leave:src=true', 'left:src=false', 'join:dst=true', 'entered:dst=true'])
    expect(deps.broadcastLeave).toHaveBeenCalledWith(source, actor, { change: 'exited' })
    expect(deps.broadcastJoin).toHaveBeenCalledWith(target, actor, { change: 'entered' })
  })
})
