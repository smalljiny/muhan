import { describe, it, expect, vi } from 'vitest'
import {
  StatIndex,
  UP_DMG_VITAL_BONUS,
  resolveHpMax,
  type Character,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import {
  makeCreature,
  makeExitTo,
  makeRoom,
  makeRoomViewSources,
} from '../world/roomFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { noopReleaseStealth, type TryMoveBaseDeps } from '../world/tryMove.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { makePlayer } from '../combat/combatTick.testutil.js'
import type { FleeHandlerDeps } from './handlers/flee.js'
import { createAutoFlee, type AutoFleeDeps } from './autoFleeWiring.js'

/**
 * createAutoFlee(#198) — 자동 도주 seam의 판정 입력(profile, PD2)과 실행 격리(execute, PD3·D7)를 고정한다.
 * 실행은 실제 `runFlee`를 거친다(도망 명령과 같은 실행 코어) — 실패 조건은 주입 deps로 만든다.
 */

const ME = 'char-1'
const SOURCE = 100
const TARGET = 200
const NOW = 50
const FLAGS = '00000000000000ff'

interface SetupOptions {
  readonly fighting?: boolean
  readonly live?: boolean
  readonly character?: Partial<Character>
  readonly resolveRoom?: TryMoveBaseDeps['resolveRoom']
  readonly resolveActorFlags?: AutoFleeDeps['resolveActorFlags']
  readonly sendToCharacter?: AutoFleeDeps['sendToCharacter']
}

function setup(options: SetupOptions = {}) {
  const { fighting = true, live = true } = options
  const graph = new Map<number, RoomNode>([
    [
      SOURCE,
      makeRoom({
        roomId: SOURCE,
        name: '출발방',
        exits: [makeExitTo('북', TARGET)],
        occupants: new Set([ME]),
        creatures: [makeCreature('100:c0', '고블린', { enemies: fighting ? [ME] : [] })],
      }),
    ],
    [TARGET, makeRoom({ roomId: TARGET, name: '도착방', exits: [makeExitTo('남', SOURCE)] })],
  ])
  const liveRegistry = createLiveCharacterRegistry()
  if (live) {
    liveRegistry.register({
      character: makeCharacter({ _id: ME, currentRoom: SOURCE, ...options.character }),
      inventory: [],
    })
  }
  const tryMoveDeps: TryMoveBaseDeps = {
    resolveRoom: options.resolveRoom ?? ((roomId: number) => graph.get(roomId)),
    currentHour: () => 12,
    broadcastLeave: vi.fn(),
    broadcastJoin: vi.fn(),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    stealthRng: vi.fn(() => 1),
    releaseStealth: noopReleaseStealth,
  }
  const fleeDeps: FleeHandlerDeps = {
    liveRegistry,
    combatRegistry: createCombatRegistry(),
    tryMoveDeps,
    // 출구 굴림 최솟값 — 성공(도착 방 레벨·정원 제한 없음).
    rng: vi.fn((_min: number, _max: number): number => 1),
    now: () => NOW,
    markCharacterDirty: vi.fn<(id: string, character: Character) => void>(),
    ...makeRoomViewSources(),
    resolveCharacterName: () => undefined,
    resolveActorFlags: () => '',
    releaseStealth: vi.fn(() => undefined),
  }
  const send = vi.fn<(characterId: string, event: ServerEvent) => void>(
    options.sendToCharacter ?? (() => undefined),
  )
  const resolveActorFlags = vi.fn<(characterId: string) => string>(
    options.resolveActorFlags ?? (() => FLAGS),
  )
  const logger = { error: vi.fn() }
  const seam = createAutoFlee({
    fleeDeps,
    liveRegistry,
    resolveActorFlags,
    sendToCharacter: send,
    logger,
  })
  return { seam, send, logger, resolveActorFlags, liveRegistry, room: graph.get(SOURCE)! }
}

describe('createAutoFlee — profile (PD2)', () => {
  it('라이브 미등록이면 undefined이고 플래그를 합성하지 않는다', () => {
    const { seam, resolveActorFlags } = setup({ live: false })

    expect(seam.profile(makePlayer({ characterId: ME }), NOW)).toBeUndefined()
    expect(resolveActorFlags).not.toHaveBeenCalled()
  })

  it('등록이면 FleePlayer를 라이브 문서·전투상태·주입 플래그로 조립한다', () => {
    const { seam, resolveActorFlags, liveRegistry } = setup({
      character: { wimpy: { threshold: 30 }, class: 3 },
    })
    const character = liveRegistry.get(ME)!.character

    const profile = seam.profile(makePlayer({ characterId: ME, hpCurrent: 17 }), NOW)

    expect(resolveActorFlags).toHaveBeenCalledWith(ME)
    expect(profile).toEqual({
      flags: FLAGS,
      hpCurrent: 17,
      hpMax: resolveHpMax(character),
      constitution: character.stats[StatIndex.constitution],
      class: 3,
      wimpyValue: 30,
    })
  })

  it('wimpy가 null이거나 없으면 wimpyValue는 0이다', () => {
    expect(
      setup({ character: { wimpy: null } }).seam.profile(makePlayer({ characterId: ME }), NOW),
    ).toMatchObject({ wimpyValue: 0 })
    expect(setup().seam.profile(makePlayer({ characterId: ME }), NOW)).toMatchObject({
      wimpyValue: 0,
    })
  })

  it('hpMax는 profile의 now로 본 유효 최대치다 — 활성 잠력격발이면 +100', () => {
    const { seam, liveRegistry } = setup({
      character: { upDmg: { until: NOW, readyAt: NOW + 1000 } },
    })
    const base = resolveHpMax(liveRegistry.get(ME)!.character)

    expect(seam.profile(makePlayer({ characterId: ME }), NOW)?.hpMax).toBe(
      base + UP_DMG_VITAL_BONUS,
    )
    expect(seam.profile(makePlayer({ characterId: ME }), NOW + 1)?.hpMax).toBe(base)
  })

  it('플래그 합성이 던지면 undefined를 돌려주고 로그 1건만 남긴다(던지지 않음)', () => {
    const { seam, logger } = setup({
      resolveActorFlags: () => {
        throw new Error('합성 실패')
      },
    })

    let result: unknown = 'unset'
    expect(() => {
      result = seam.profile(makePlayer({ characterId: ME }), NOW)
    }).not.toThrow()
    expect(result).toBeUndefined()
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error.mock.calls[0]![0]).toMatchObject({ characterId: ME })
  })
})

describe('createAutoFlee — execute 격리 (PD3, D7)', () => {
  it('fled면 combat:flee → world:room을 본인에게 순서대로 보내고 로그가 없다', () => {
    const { seam, send, logger, room } = setup()

    seam.execute(ME, room, NOW)

    expect(send.mock.calls.map(([id, e]) => [id, e.type])).toEqual([
      [ME, 'combat:flee'],
      [ME, 'world:room'],
    ])
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('runFlee가 던지면 예외가 밖으로 나가지 않고 roomId를 담은 로그 1건을 남긴다', () => {
    const { seam, send, logger, room } = setup({
      resolveRoom: () => {
        throw new Error('방 해석 실패')
      },
    })

    expect(() => seam.execute(ME, room, NOW)).not.toThrow()
    expect(send).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error.mock.calls[0]![0]).toMatchObject({ characterId: ME, roomId: SOURCE })
  })

  it('첫 송신이 던져도 둘째 이벤트를 보내고 로그 1건만 남긴다', () => {
    let calls = 0
    const { seam, send, logger, room } = setup({
      sendToCharacter: () => {
        calls += 1
        if (calls === 1) throw new Error('송신 실패')
      },
    })

    expect(() => seam.execute(ME, room, NOW)).not.toThrow()
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1]![1].type).toBe('world:room')
    expect(logger.error).toHaveBeenCalledTimes(1)
  })

  it('internal(라이브 미등록)이면 송신 0, 로그 1건', () => {
    const { seam, send, logger, room } = setup({ live: false })

    seam.execute(ME, room, NOW)

    expect(send).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error.mock.calls[0]![0]).toMatchObject({ characterId: ME, roomId: SOURCE })
  })

  it('not-fighting이면 송신 0, 로그 0', () => {
    const { seam, send, logger, room } = setup({ fighting: false })

    seam.execute(ME, room, NOW)

    expect(send).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('로거 자체가 던져도 execute는 던지지 않는다', () => {
    const { seam, logger, room } = setup({ live: false })
    logger.error.mockImplementation(() => {
      throw new Error('로거 실패')
    })

    expect(() => seam.execute(ME, room, NOW)).not.toThrow()
  })
})
