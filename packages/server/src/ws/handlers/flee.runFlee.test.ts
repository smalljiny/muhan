import { describe, expect, it, vi } from 'vitest'
import { SPELL_NO, type Character, type ObjectInstance, type RoomNode } from 'shared'
import {
  exitFlags,
  makeCreature,
  makeExitTo,
  makeRoom,
  makeRoomViewSources,
} from '../../world/roomFixtures.testutil.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { XCLIMB, XFEMAL, XFLYSP, XMALES, XNAKED } from '../../world/moveGates.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { noopReleaseStealth, type TryMoveBaseDeps } from '../../world/tryMove.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { normalizeHandlerEvents } from '../router.js'
import { createFleeHandler, runFlee, type FleeHandlerDeps } from './flee.js'

/**
 * `runFlee` 실행 코어 직접 테스트 — FleeRun 세 갈래(비전투·이벤트·내부 오류)와 명령 경로와의 굴림 수 동일성을
 * 고정한다. 명령 응답 매핑은 flee.test.ts가 따로 고정한다.
 */

const ME = 'char-1'
const SOURCE = 100
const TARGET = 200
const NOW = 50
/** 후보 없음·전 굴림 실패의 runFlee 결과 — 손실 없는 combat:flee{failed} 하나. */
const FLEE_FAILED = {
  kind: 'events',
  events: [{ type: 'combat:flee', outcome: { kind: 'failed' }, expLost: 0 }],
}

interface SetupOptions {
  readonly fighting?: boolean
  readonly live?: boolean
  readonly rooms?: boolean
  /** 출구 `북`의 flags 비트. 기본은 플래그 없음. */
  readonly exitBits?: readonly number[]
  /** 라이브 캐릭터 문서 override. */
  readonly character?: Partial<Character>
  /** 라이브 인벤토리. 기본은 빈 인벤토리. */
  readonly inventory?: ObjectInstance[]
}

function setup(options: SetupOptions = {}) {
  const { fighting = true, live = true, rooms = true, exitBits = [], inventory = [] } = options
  const graph = new Map<number, RoomNode>()
  if (rooms) {
    graph.set(
      SOURCE,
      makeRoom({
        roomId: SOURCE,
        name: '출발방',
        exits: [makeExitTo('북', TARGET, exitFlags(...exitBits))],
        occupants: new Set([ME]),
        creatures: [makeCreature('100:c0', '고블린', { enemies: fighting ? [ME] : [] })],
      }),
    )
    graph.set(
      TARGET,
      makeRoom({ roomId: TARGET, name: '도착방', exits: [makeExitTo('남', SOURCE)] }),
    )
  }
  const registry = createLiveCharacterRegistry()
  if (live) {
    registry.register({
      character: makeCharacter({
        _id: ME,
        currentRoom: SOURCE,
        experience: 1000,
        ...options.character,
      }),
      inventory,
    })
  }
  const tryMoveDeps: TryMoveBaseDeps = {
    resolveRoom: (roomId: number) => graph.get(roomId),
    currentHour: () => 12,
    broadcastLeave: vi.fn(),
    broadcastJoin: vi.fn(),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    stealthRng: vi.fn(() => 1),
    releaseStealth: noopReleaseStealth,
  }
  const rng = vi.fn((_min: number, _max: number): number => 1)
  const deps: FleeHandlerDeps = {
    liveRegistry: registry,
    combatRegistry: createCombatRegistry(),
    tryMoveDeps,
    rng,
    now: () => NOW,
    markCharacterDirty: vi.fn<(id: string, character: Character) => void>(),
    ...makeRoomViewSources(),
    resolveCharacterName: () => undefined,
    resolveActorFlags: () => '',
    releaseStealth: vi.fn(() => undefined),
  }
  return { deps, rng }
}

describe('runFlee', () => {
  it('비전투면 not-fighting이고 굴림·이벤트가 없다', () => {
    const { deps, rng } = setup({ fighting: false })
    expect(runFlee(deps, ME, NOW)).toEqual({ kind: 'not-fighting' })
    expect(rng).not.toHaveBeenCalled()
  })

  it('라이브 미등록이면 internal이다(error 이벤트를 만들지 않는다)', () => {
    const { deps, rng } = setup({ live: false })
    const run = runFlee(deps, ME, NOW)
    expect(run.kind).toBe('internal')
    expect(run).not.toHaveProperty('events')
    expect(rng).not.toHaveBeenCalled()
  })

  it('출발 방을 해석하지 못하면 internal이다(error 이벤트를 만들지 않는다)', () => {
    const { deps, rng } = setup({ rooms: false })
    const run = runFlee(deps, ME, NOW)
    expect(run.kind).toBe('internal')
    expect(run).not.toHaveProperty('events')
    expect(rng).not.toHaveBeenCalled()
  })

  it('전 굴림 실패면 events([combat:flee{failed}])다', () => {
    const { deps, rng } = setup()
    rng.mockImplementation(() => 100)
    expect(runFlee(deps, ME, NOW)).toEqual(FLEE_FAILED)
  })

  it('fled면 events가 combat:flee → world:room 순서다', () => {
    const { deps } = setup()
    const run = runFlee(deps, ME, NOW)
    expect(run.kind).toBe('events')
    if (run.kind !== 'events') return
    expect(run.events.map((event) => event.type)).toEqual(['combat:flee', 'world:room'])
    expect(run.events[0]).toMatchObject({ outcome: { kind: 'fled', direction: '북' } })
  })

  it('fled로 trap 없는(0으로 보는) 도착 방에 가면 자동 경로도 경계를 끈다(D8)', () => {
    const { deps } = setup({ character: { trapPrepare: { active: true, readyAt: 65 } } })
    runFlee(deps, ME, NOW)
    expect(deps.liveRegistry.get(ME)?.character).toMatchObject({
      currentRoom: TARGET,
      trapPrepare: { active: false, readyAt: 65 },
    })
  })

  it('rng 호출 수가 같은 시나리오의 명령 경로와 같다', () => {
    const direct = setup()
    runFlee(direct.deps, ME, NOW)
    const viaCommand = setup()
    const handler = createFleeHandler(viaCommand.deps)
    normalizeHandlerEvents(
      handler({ type: 'combat:flee' }, { accountId: 'acct-1', characterId: ME }),
    )
    expect(direct.rng.mock.calls.length).toBeGreaterThan(0)
    expect(direct.rng.mock.calls.length).toBe(viaCommand.rng.mock.calls.length)
  })

  describe('후보 필터 입력 — 성별·소지 무게(이동 핸들러와 같은 출처)', () => {
    it.each([
      [
        'XNAKED 출구에서 인벤토리 무게가 있으면',
        { exitBits: [XNAKED], inventory: [makeObjectInstance({ name: '돌', weight: 5 })] },
      ],
      [
        'XNAKED 출구에서 착용품 무게도 소지 무게로 세어(D2)',
        {
          exitBits: [XNAKED],
          inventory: [makeObjectInstance({ name: '돌', weight: 5, equipped: true })],
        },
      ],
      ['XFEMAL 출구에서 gender 1(남성) 캐릭터는', { exitBits: [XFEMAL], character: { gender: 1 } }],
      ['XMALES 출구에서 gender 2(여성) 캐릭터는', { exitBits: [XMALES], character: { gender: 2 } }],
      ['XFLYSP 출구에서 비행 버프가 없으면', { exitBits: [XFLYSP] }],
      ['XCLIMB 출구에서 부양 버프가 없으면', { exitBits: [XCLIMB] }],
    ])('%s failed이고 굴리지 않는다', (_label, options) => {
      const { deps, rng } = setup(options)
      expect(runFlee(deps, ME, NOW)).toEqual(FLEE_FAILED)
      expect(rng).not.toHaveBeenCalled()
    })

    it.each([
      ['XNAKED 출구라도 인벤토리가 비었으면', { exitBits: [XNAKED] }],
      ['XFEMAL 출구에서 gender 미설정 캐릭터는', { exitBits: [XFEMAL] }],
      [
        'XFLYSP 출구라도 비행 버프(SFLYSP)가 합성 flags의 PFLYSP로 들어오면',
        { exitBits: [XFLYSP], character: { buffs: { [String(SPELL_NO.SFLYSP)]: { until: 100 } } } },
      ],
      [
        'XCLIMB 출구라도 부양 버프(SLEVIT)가 합성 flags의 PLEVIT로 들어오면',
        { exitBits: [XCLIMB], character: { buffs: { [String(SPELL_NO.SLEVIT)]: { until: 100 } } } },
      ],
    ])('%s 북으로 도망간다', (_label, options) => {
      const run = runFlee(setup(options).deps, ME, NOW)
      expect(run.kind === 'events' ? run.events[0] : run).toMatchObject({
        outcome: { kind: 'fled', direction: '북' },
      })
    })
  })
})
