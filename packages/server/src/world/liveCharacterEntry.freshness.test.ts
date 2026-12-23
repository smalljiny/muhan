import { describe, it, expect } from 'vitest'
import type { Character, ObjectInstance, RoomNode } from 'shared'
import { makeCharacter } from './characterFixtures.testutil.js'
import {
  createLiveCharacterEntry,
  DEFAULT_START_ROOM,
  type LiveCharacterEntry,
} from './liveCharacterEntry.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
  type LiveCharacterRegistry,
} from './liveCharacterRegistry.js'
import { makeRoom } from './roomFixtures.testutil.js'

/**
 * 진입 코어의 낡음 판정(`isFresh`)과 종결 엔트리 잡기(`captureRelease`).
 *
 * 순서는 테스트가 직접 푸는 Promise(`Gate`)로 만든다. `reached`를 기다리면 hydrate가 그 지점에서 멈춰
 * 있음이 확정되고, `open`을 부르면 이어 간다. 실제 시간은 기다리지 않는다.
 */
const CHAR = 'char-1'
const OTHER = 'char-2'
const ORPHAN_ROOM = 9999

interface Gate {
  readonly reached: Promise<void>
  readonly open: () => void
  /** 멈출 지점에서 부른다 — 도달을 알리고 열릴 때까지 기다린다. */
  readonly pass: () => Promise<void>
}

function deferred(): { readonly promise: Promise<void>; readonly resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

function makeGate(): Gate {
  const reached = deferred()
  const opened = deferred()
  return {
    reached: reached.promise,
    open: opened.resolve,
    pass: () => {
      reached.resolve()
      return opened.promise
    },
  }
}

interface Gates {
  readonly fence?: Gate
  readonly findById?: Gate
  readonly inventory?: Gate
}

interface Harness {
  readonly entry: LiveCharacterEntry
  readonly registry: LiveCharacterRegistry
}

function setup(
  gates: Gates = {},
  currentRoom = DEFAULT_START_ROOM,
  onRoomLeft: (registry: LiveCharacterRegistry) => void = () => {},
): Harness {
  const registry = createLiveCharacterRegistry()
  const startRoom: RoomNode = makeRoom({ roomId: DEFAULT_START_ROOM })
  const entry = createLiveCharacterEntry({
    characterRepo: {
      findById: async (id): Promise<Character> => {
        await gates.findById?.pass()
        return makeCharacter({ _id: id, currentRoom })
      },
      hydrateInventory: async (): Promise<ObjectInstance[]> => {
        await gates.inventory?.pass()
        return []
      },
    },
    liveRegistry: registry,
    resolveRoom: (roomId) => (roomId === DEFAULT_START_ROOM ? startRoom : undefined),
    onRoomEntered: () => {},
    onRoomLeft: () => onRoomLeft(registry),
    broadcastJoin: () => {},
    broadcastLeave: () => {},
    peekPendingCharacter: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: async () => {
      await gates.fence?.pass()
    },
    now: () => 0,
    shiftTimers: (character) => character,
    logger: { warn: () => {}, error: () => {} },
  })
  return { entry, registry }
}

function makeLive(id: string, gold = 100): LiveCharacter {
  return {
    character: makeCharacter({ _id: id, currentRoom: DEFAULT_START_ROOM, gold }),
    inventory: [],
  }
}

/** 다른 세션이 들어왔다 나간 것을 흉내 낸다. */
function visit(entry: LiveCharacterEntry, id: string): void {
  entry.place(makeLive(id))
  entry.release(id)
}

describe('isFresh', () => {
  it('종결 없이 읽은 결과는 참이다', async () => {
    const { entry } = setup()
    expect(entry.isFresh(await entry.hydrate(CHAR))).toBe(true)
  })

  it.each(['findById', 'inventory'] as const)(
    '%s를 기다리는 동안 같은 캐릭터가 배치됐다가 종결되면 거짓이다',
    async (point) => {
      const gate = makeGate()
      const { entry } = setup({ [point]: gate })
      const hydrating = entry.hydrate(CHAR)
      await gate.reached

      visit(entry, CHAR)
      gate.open()

      expect(entry.isFresh(await hydrating)).toBe(false)
    },
  )

  it('hydrate가 끝난 뒤의 종결도 거짓으로 만든다', async () => {
    const { entry } = setup()
    const live = await entry.hydrate(CHAR)
    visit(entry, CHAR)
    expect(entry.isFresh(live)).toBe(false)
  })

  it('종결 뒤에 다시 읽은 결과는 참이다', async () => {
    const { entry } = setup()
    visit(entry, CHAR)
    expect(entry.isFresh(await entry.hydrate(CHAR))).toBe(true)
  })

  it('등록된 엔트리를 그대로 돌려준 hydrate 뒤에 그 엔트리가 종결되면 거짓이다', async () => {
    const { entry } = setup()
    // 앞선 종결이 있어야 "등록 엔트리의 짝 = 그 시점의 횟수"가 0과 구분된다.
    visit(entry, CHAR)
    const placed = entry.place(makeLive(CHAR))
    const live = await entry.hydrate(CHAR)
    expect(live).toBe(placed)
    expect(entry.isFresh(live)).toBe(true)

    entry.release(CHAR)
    expect(entry.isFresh(live)).toBe(false)
  })

  it('fence 대기 중 등록된 엔트리를 돌려준 뒤 그 엔트리가 종결되면 거짓이다', async () => {
    const fence = makeGate()
    const { entry } = setup({ fence })
    const hydrating = entry.hydrate(CHAR)
    await fence.reached
    const placed = entry.place(makeLive(CHAR))
    fence.open()

    const live = await hydrating
    expect(live).toBe(placed)
    entry.release(CHAR)
    expect(entry.isFresh(live)).toBe(false)
  })

  it.each(['등록 조기 반환', 'fence 뒤 조기 반환'])(
    '%s도 그 시점의 횟수를 짝짓는다 — 종결 없이 레지스트리에서만 빠지면 참이다',
    async (branch) => {
      const fence = makeGate()
      const { entry, registry } = setup({ fence })
      visit(entry, CHAR)
      let hydrating: Promise<LiveCharacter>
      if (branch === '등록 조기 반환') {
        entry.place(makeLive(CHAR))
        hydrating = entry.hydrate(CHAR)
      } else {
        hydrating = entry.hydrate(CHAR)
        await fence.reached
        entry.place(makeLive(CHAR))
        fence.open()
      }
      const live = await hydrating
      // release를 거치지 않고 지워 "라이브에 있음" 갈래를 벗기고 짝만 본다.
      registry.remove(CHAR)
      expect(entry.isFresh(live)).toBe(true)
    },
  )

  it('라이브에 있으면 낡은 읽기도 hydrate가 만들지 않은 객체도 참이다', async () => {
    const { entry } = setup()
    const stale = await entry.hydrate(CHAR)
    visit(entry, CHAR)
    entry.place(makeLive(CHAR))
    expect(entry.isFresh(stale)).toBe(true)
    expect(entry.isFresh(makeLive(CHAR))).toBe(true)
  })

  it('다른 캐릭터의 종결은 영향이 없다', async () => {
    const findById = makeGate()
    const { entry } = setup({ findById })
    const hydrating = entry.hydrate(CHAR)
    await findById.reached
    visit(entry, OTHER)
    findById.open()
    expect(entry.isFresh(await hydrating)).toBe(true)
  })

  it('hydrate가 만들지 않은 객체는 라이브에 없으면 거짓이다', async () => {
    const { entry } = setup()
    const live = await entry.hydrate(CHAR)
    expect(entry.isFresh(makeLive(CHAR))).toBe(false)
    // 짝은 객체 단위다 — 내용이 같은 사본도 짝이 없다.
    expect(entry.isFresh({ ...live })).toBe(false)
  })

  it('fence를 기다리는 동안의 종결은 읽기 전이므로 참이다', async () => {
    const fence = makeGate()
    const { entry } = setup({ fence })
    const hydrating = entry.hydrate(CHAR)
    await fence.reached
    visit(entry, CHAR)
    fence.open()
    expect(entry.isFresh(await hydrating)).toBe(true)
  })

  it('orphan 방 폴백으로 만든 결과도 같은 판정을 받는다', async () => {
    const inventory = makeGate()
    const { entry } = setup({ inventory }, ORPHAN_ROOM)
    const hydrating = entry.hydrate(CHAR)
    await inventory.reached
    visit(entry, CHAR)
    inventory.open()
    const stale = await hydrating
    expect(stale.character.currentRoom).toBe(DEFAULT_START_ROOM)
    expect(entry.isFresh(stale)).toBe(false)

    // 문이 이미 열려 있어 그대로 끝까지 읽는다.
    expect(entry.isFresh(await entry.hydrate(CHAR))).toBe(true)
  })

  it('등록되지 않은 캐릭터의 release는 횟수를 올리지 않는다', async () => {
    const { entry } = setup()
    const live = await entry.hydrate(CHAR)
    entry.release(CHAR)
    expect(entry.isFresh(live)).toBe(true)
  })
})

describe('captureRelease', () => {
  it('run 안에서 종결되면 그 엔트리와 run의 결과를 함께 준다', () => {
    const { entry, registry } = setup()
    const live = entry.place(makeLive(CHAR))
    const result = { ok: true }

    const captured = entry.captureRelease(CHAR, () => {
      entry.release(CHAR)
      return result
    })

    expect(captured.released).toBe(live)
    expect(captured.result).toBe(result)
    expect(registry.has(CHAR)).toBe(false)
  })

  it('종결 전에 새 객체로 교체 등록했으면 그 새 객체를 준다', () => {
    const { entry, registry } = setup()
    entry.place(makeLive(CHAR))
    const settled = makeLive(CHAR, 777)

    const { released } = entry.captureRelease(CHAR, () => {
      registry.register(settled)
      entry.release(CHAR)
    })

    expect(released).toBe(settled)
  })

  it('퇴장 훅이 엔트리를 교체 등록하면 교체된 엔트리를 준다', () => {
    const settled = makeLive(CHAR, 777)
    const { entry } = setup({}, DEFAULT_START_ROOM, (registry) => registry.register(settled))
    entry.place(makeLive(CHAR))
    expect(entry.captureRelease(CHAR, () => entry.release(CHAR)).released).toBe(settled)
  })

  it('종결이 없거나 다른 캐릭터만 종결되면 없음을 준다', () => {
    const { entry } = setup()
    entry.place(makeLive(CHAR))
    entry.place(makeLive(OTHER))

    expect(entry.captureRelease(CHAR, () => 7)).toEqual({ result: 7, released: undefined })
    expect(entry.captureRelease(CHAR, () => entry.release(OTHER)).released).toBeUndefined()
  })

  it('등록되지 않은 캐릭터의 release는 잡지 않는다', () => {
    const { entry } = setup()
    expect(entry.captureRelease(CHAR, () => entry.release(CHAR)).released).toBeUndefined()
  })

  it('run 밖의 종결은 잡지 않는다', () => {
    const { entry } = setup()
    visit(entry, CHAR)
    expect(entry.captureRelease(CHAR, () => undefined).released).toBeUndefined()
  })

  it('run이 던지면 그대로 던지고 다음 호출에 앞의 것이 새지 않는다', () => {
    const { entry } = setup()
    entry.place(makeLive(CHAR))
    const failure = new Error('종결 실패')

    expect(() =>
      entry.captureRelease(CHAR, () => {
        entry.release(CHAR)
        throw failure
      }),
    ).toThrow(failure)

    expect(entry.captureRelease(CHAR, () => undefined).released).toBeUndefined()
  })

  it('안쪽 호출이 던져도 바깥 호출은 이어서 자기 캐릭터의 종결을 잡는다', () => {
    const { entry } = setup()
    const live = entry.place(makeLive(CHAR))

    const { released } = entry.captureRelease(CHAR, () => {
      expect(() =>
        entry.captureRelease(OTHER, () => {
          throw new Error('안쪽 실패')
        }),
      ).toThrow('안쪽 실패')
      entry.release(CHAR)
    })

    expect(released).toBe(live)
  })

  it('안쪽 호출 안에서 일어난 종결도 바깥 호출이 잡는다', () => {
    const { entry } = setup()
    const live = entry.place(makeLive(CHAR))
    const other = entry.place(makeLive(OTHER))

    const outer = entry.captureRelease(CHAR, () =>
      entry.captureRelease(OTHER, () => {
        entry.release(CHAR)
        entry.release(OTHER)
      }),
    )

    expect(outer.released).toBe(live)
    expect(outer.result.released).toBe(other)
  })
})
