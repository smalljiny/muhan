import { describe, expect, it, vi } from 'vitest'
import type { RoomNode, ServerEvent } from 'shared'

// 굴림 결정성 — `fleeLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

// 말뭉치를 넣을 자리가 조립에 없어 파일을 읽는 함수만 합성 말뭉치로 바꾼다(`talkLiveWorld`와 같다). 키는
// `roomHookFailure.testutil.ts`의 대화 몬스터(이름-레벨)와 키워드다 — 그 파일을 여기서 import하면 순환으로 멈춘다.
vi.mock('../talk/talkCorpus.js', async (importOriginal) => {
  const action = { kind: 'cast', spell: '축지법' } as const
  return {
    ...(await importOriginal<typeof import('../talk/talkCorpus.js')>()),
    loadTalkCorpus: () => new Map([['길잡이-25', [{ key: '이동', response: '가거라', action }]]]),
  }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import {
  AUTO_FLEE,
  COMMAND_MOVES,
  createHookControl,
  DEST,
  harnessOptions,
  MOVER,
  openExit,
  SOURCE,
  TALK_TELEPORT,
  WALK,
  type HookControl,
  type HookName,
  type MoveCase,
} from './roomHookFailure.testutil.js'

/**
 * 방 훅이 던질 때의 이동과 접속(room-hook-isolation G1~G4) — 실제 `createLiveWorldWiring` 조립에 던지는 훅을 싣고
 * 라우터·전투 tick·접속 코어를 관통한다. 훅은 접속을 마친 뒤에 켜서 그 이동만 시험한다.
 */

const HOOK_ERROR = new Error('방 훅 실패')
const SOURCE_WATCHER = 'char-source-watcher'
const DEST_WATCHER = 'char-dest-watcher'
/** 훅마다 부르는 방 — 나갈 때는 출발 방, 들어올 때는 도착 방이다. */
const HOOK_ROOM: Readonly<Record<HookName, number>> = { onRoomLeft: SOURCE, onRoomEntered: DEST }

const harness = useTrackedHarness()

function roomOf(h: LiveWorldHarness, roomId: number): RoomNode {
  const room = h.wiring.resolveRoomById(roomId)
  if (room === undefined) throw new Error(`${String(roomId)}번 방 없음`)
  return room
}

/** 이동자가 점유한 방 번호. */
const occupiedRooms = (h: LiveWorldHarness): number[] =>
  [SOURCE, DEST].filter((roomId) => roomOf(h, roomId).occupants.has(MOVER))

function expectOneHookLog(h: LiveWorldHarness, hook: HookName, roomId: number): void {
  expect(h.logger.error.mock.calls).toEqual([
    [
      expect.objectContaining({ err: HOOK_ERROR, hook, roomId, characterId: MOVER }),
      expect.any(String),
    ],
  ])
}

/** 이동자를 출발 방에 접속시키고 출구를 연다. */
async function enterSource(move: MoveCase, control: HookControl): Promise<LiveWorldHarness> {
  const h = harness(harnessOptions(move, control))
  openExit(h)
  await h.enter(MOVER)
  h.clearSent()
  return h
}

/** 이동을 일으키고 이동자가 받은 이벤트(응답과 push)를 돌려준다. */
function move(h: LiveWorldHarness, moveCase: MoveCase): readonly ServerEvent[] {
  combatRngScript.load(moveCase.rolls)
  const response = moveCase.act(h)
  expect(combatRngScript.remaining()).toBe(0)
  return [...response, ...h.eventsFor(MOVER)]
}

/** 점유·라이브 문서·저장 표시·본인 화면이 모두 도착 방이다. */
function expectArrived(h: LiveWorldHarness, received: readonly ServerEvent[]): void {
  expect(occupiedRooms(h)).toEqual([DEST])
  expect(h.live(MOVER).currentRoom).toBe(DEST)
  expect(h.lastSaved(MOVER)?.currentRoom).toBe(DEST)
  expect(only(received, 'world:room').roomId).toBe(DEST)
}

const FAILING_MOVES: ReadonlyArray<readonly [string, HookName, MoveCase]> = [
  ...COMMAND_MOVES.flatMap((moveCase) =>
    (['onRoomLeft', 'onRoomEntered'] as const).map(
      (hook) => [moveCase.name, hook, moveCase] as const,
    ),
  ),
  // 같은 재배치 함수를 거치므로 한 사례씩만 둔다.
  [AUTO_FLEE.name, 'onRoomEntered', AUTO_FLEE],
  [TALK_TELEPORT.name, 'onRoomLeft', TALK_TELEPORT],
]

describe('방 훅이 던지는 이동', () => {
  it.each(FAILING_MOVES)('%s: %s가 던져도 도착 방에서 끝난다', async (_name, hook, moveCase) => {
    const control = createHookControl()
    const h = await enterSource(moveCase, control)
    control.arm(hook, HOOK_ERROR)

    const received = move(h, moveCase)

    expectArrived(h, received)
    expectOneHookLog(h, hook, HOOK_ROOM[hook])
  })
})

describe('방 훅이 던지는 접속과 해제', () => {
  it('접속할 때 onRoomEntered가 던져도 접속된다', async () => {
    const control = createHookControl()
    const h = harness(harnessOptions({}, control))
    control.arm('onRoomEntered', HOOK_ERROR)

    await h.enter(MOVER)

    expect(occupiedRooms(h)).toEqual([SOURCE])
    expect(h.live(MOVER).currentRoom).toBe(SOURCE)
    expect(h.state(MOVER).characterId).toBe(MOVER)
    expectOneHookLog(h, 'onRoomEntered', SOURCE)
  })

  it('나갈 때 onRoomLeft가 던져도 점유와 라이브 엔트리가 남지 않는다', async () => {
    const control = createHookControl()
    const h = await enterSource(WALK, control)
    control.arm('onRoomLeft', HOOK_ERROR)

    h.wiring.lifecyclePort.onSessionEnd({
      accountId: `acct-${MOVER}`,
      characterId: MOVER,
      reason: 'graceExpired',
    })

    expect(occupiedRooms(h)).toEqual([])
    expect(h.liveRegistry.get(MOVER)).toBeUndefined()
    expect(h.wiring.combatRegistry.get(MOVER)).toBeUndefined()
    expect(h.lastSaved(MOVER)?.currentRoom).toBe(SOURCE)
    expectOneHookLog(h, 'onRoomLeft', SOURCE)
  })
})

describe('방 훅이 던지지 않을 때(회귀 확인)', () => {
  /** 구경꾼이 받은 이동자의 방송과 훅을, 그때 이동자가 있던 방과 함께 일어난 순서대로 적는다. */
  async function setupTimeline() {
    const control = createHookControl()
    const h = harness(
      harnessOptions(WALK, control, [
        player(SOURCE_WATCHER, '문지기', SOURCE),
        player(DEST_WATCHER, '광장지기', DEST),
      ]),
    )
    openExit(h)
    await h.enter(SOURCE_WATCHER)
    await h.enter(DEST_WATCHER)
    const timeline: string[] = []
    const note = (what: string): void => {
      timeline.push(`${what} @${occupiedRooms(h).join(',') || '없음'}`)
    }
    control.onCall((hook, roomId) => note(`${hook}(${String(roomId)})`))
    h.send.mockImplementation((_id, event) => {
      if (event.type === 'world:presence') note(event.change.change)
    })
    return { h, timeline }
  }

  it('접속 → 걷기 → 해제의 방송·점유·훅 순서가 그대로다', async () => {
    const { h, timeline } = await setupTimeline()

    await h.enter(MOVER)
    expect(timeline.splice(0)).toEqual([
      `entered @${String(SOURCE)}`,
      `onRoomEntered(${String(SOURCE)}) @${String(SOURCE)}`,
    ])

    h.send.mockClear()
    expectArrived(h, move(h, WALK))
    expect(timeline.splice(0)).toEqual([
      `moved-out @${String(SOURCE)}`,
      `onRoomLeft(${String(SOURCE)}) @없음`,
      `moved-in @${String(DEST)}`,
      `onRoomEntered(${String(DEST)}) @${String(DEST)}`,
    ])

    h.wiring.liveWorldBinding.entry.release(MOVER)
    expect(timeline).toEqual([`exited @${String(DEST)}`, `onRoomLeft(${String(DEST)}) @없음`])
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
