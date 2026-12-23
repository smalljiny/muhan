import { describe, expect, it, vi } from 'vitest'
import type { Character, ClientCommand, RoomNode } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { FIGHTER, PALADIN } from '../../combat/constants.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { SHARP, WIELD_SLOT } from '../../items/taxonomy.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import {
  makeCreature,
  makeExitTo,
  makeRoom,
  makeRoomViewSources,
} from '../../world/roomFixtures.testutil.js'
import { noopReleaseStealth } from '../../world/tryMove.js'
import { createFleeHandler, runFlee, type FleeHandlerDeps } from './flee.js'

/**
 * 도망의 숙련 손실 — 레벨 21 이상 무사가 잃은 경험치만큼 숙련이 줄고, 등록된 전투상태가 같은 객체인 채 새 값을
 * 갖는지 본다(스펙 §3.3). 레벨 21의 손실은 trunc((21 + 3) / 4) × 10 = 60이다.
 */

const ME = 'char-1'
const SOURCE = 100
const TARGET = 200
/** 그래프에 없는 방 — 이 출구로 도망하면 되돌아온다. */
const MISSING = 999
const NOW = 50
const STALE = 77

/** 스펙 §3.4 표의 "무사 도망, 경험치 60 손실" 줄. */
const BEFORE = {
  weaponProficiency: [100_000, 1000, 0, 0, 0],
  realm: [500, 0, 0, 20_000],
} satisfies Partial<Character>
const AFTER = {
  weaponProficiency: [99_994, 994, 0, 0, 0],
  realm: [488, 0, 0, 19_964],
} satisfies Partial<Character>

const blade = makeObjectInstance({
  _id: 'blade',
  name: '장검',
  type: SHARP,
  equipped: true,
  slot: WIELD_SLOT,
  ndice: 1,
  sdice: 6,
})

interface Options {
  readonly character?: Partial<Character>
  readonly bounce?: boolean
  readonly roll?: number
}

function setup({ character = {}, bounce = false, roll = 1 }: Options = {}) {
  const seed = makeCharacter({
    _id: ME,
    class: PALADIN,
    level: 21,
    experience: 1000,
    currentRoom: SOURCE,
    ...BEFORE,
    ...character,
  })
  const graph = new Map<number, RoomNode>([
    [
      SOURCE,
      makeRoom({
        roomId: SOURCE,
        exits: [makeExitTo('북', bounce ? MISSING : TARGET)],
        occupants: new Set([ME]),
        creatures: [makeCreature('100:c0', '고블린', { enemies: [ME] })],
      }),
    ],
    [TARGET, makeRoom({ roomId: TARGET })],
  ])
  const liveRegistry = createLiveCharacterRegistry()
  const live = { character: seed, inventory: [blade] }
  liveRegistry.register(live)
  const register = vi.spyOn(liveRegistry, 'register')
  const combatRegistry = createCombatRegistry()
  const combat = assemblePlayerCombatState(live, composeCharacterFlags(seed, NOW))
  combatRegistry.register(combat)
  const onRoomEntered = vi.fn()
  const markCharacterDirty = vi.fn<(id: string, character: Character) => void>()
  const deps: FleeHandlerDeps = {
    liveRegistry,
    combatRegistry,
    tryMoveDeps: {
      resolveRoom: (roomId: number) => graph.get(roomId),
      currentHour: () => 12,
      broadcastLeave: vi.fn(),
      broadcastJoin: vi.fn(),
      onRoomEntered,
      onRoomLeft: vi.fn(),
      stealthRng: vi.fn(() => 1),
      releaseStealth: noopReleaseStealth,
    },
    rng: () => roll,
    now: () => NOW,
    markCharacterDirty,
    ...makeRoomViewSources(),
    resolveCharacterName: () => undefined,
    resolveActorFlags: () => '',
    releaseStealth: () => undefined,
  }
  /** 재배치 훅이 라이브 문서를 바꾸게 한다. */
  const changeOnArrival = (change: Partial<Character>): void => {
    onRoomEntered.mockImplementation(() => {
      liveRegistry.register({ ...live, character: { ...seed, ...change } })
      register.mockClear()
    })
  }
  return {
    seed,
    live,
    deps,
    combat,
    combatRegistry,
    register,
    onRoomEntered,
    markCharacterDirty,
    changeOnArrival,
    doc: () => liveRegistry.get(ME)?.character,
  }
}

type Scene = ReturnType<typeof setup>

/** 등록과 저장 표시가 한 번씩이고 같은 문서임을 확인한다. */
function expectWrittenOnce(s: Scene): void {
  expect(s.register).toHaveBeenCalledTimes(1)
  expect(s.markCharacterDirty).toHaveBeenCalledTimes(1)
  expect(s.markCharacterDirty.mock.calls[0]?.[1]).toBe(s.doc())
}

const PATHS = [
  { name: '통과', bounce: false, room: TARGET },
  { name: '되돌아옴', bounce: true, room: SOURCE },
] as const

const FLEE: ClientCommand = { type: 'combat:flee' }
const RUNNERS = [
  {
    name: '명령',
    run: (deps: FleeHandlerDeps) =>
      createFleeHandler(deps)(FLEE, { accountId: 'acct-1', characterId: ME }),
  },
  { name: '자동 도주의 runFlee', run: (deps: FleeHandlerDeps) => runFlee(deps, ME, NOW) },
] as const

describe.each(PATHS)('도망 숙련 손실 — $name', ({ bounce, room }) => {
  it.each(RUNNERS)('$name: 잃은 경험치 60만큼 줄고 한 번만 등록·저장 표시한다', ({ run }) => {
    const s = setup({ bounce })

    run(s.deps)

    expect(s.doc()).toMatchObject({ ...AFTER, experience: 940, currentRoom: room })
    expectWrittenOnce(s)
  })

  it('등록된 전투상태는 같은 객체로 남아 새 환산값과 영역을 갖고 THAC0는 그대로다', () => {
    const s = setup({
      bounce,
      character: { weaponProficiency: [64_000, 0, 4096, 0, 0] },
    })
    const { thaco } = s.combat
    expect(s.combat.weapon?.proficiency).toBe(50)
    expect(s.combat.bareHandProficiency).toBe(20)

    runFlee(s.deps, ME, NOW)

    // 60 = 도 6 + 봉 7 + 땅 11 + 물 36.
    expect(s.doc()).toMatchObject({
      weaponProficiency: [63_994, 0, 4089, 0, 0],
      realm: [489, 0, 0, 19_964],
    })
    expect(s.combatRegistry.get(ME)).toBe(s.combat)
    expect(s.combat.weapon?.proficiency).toBe(49)
    expect(s.combat.bareHandProficiency).toBe(19)
    expect(s.combat.realm).toEqual([489, 0, 0, 19_964])
    expect(s.combat.thaco).toBe(thaco)
  })

  it.each([
    ['무사가 아니면', { class: FIGHTER }],
    ['레벨 20이면', { level: 20 }],
    ['경험치가 0이면', { experience: 0 }],
  ])('%s 숙련과 전투상태가 그대로다', (_label, character) => {
    const s = setup({ bounce, character })
    s.combat.bareHandProficiency = STALE

    runFlee(s.deps, ME, NOW)

    expect(s.doc()).toMatchObject({ ...BEFORE, experience: s.seed.experience, currentRoom: room })
    expect(s.combat.bareHandProficiency).toBe(STALE)
    // 되돌아오면 잃은 것이 없어 쓰지 않고, 통과하면 위치가 바뀌어 한 번 쓴다.
    if (bounce) expect(s.markCharacterDirty).not.toHaveBeenCalled()
    else expectWrittenOnce(s)
  })

  it('전투상태가 등록돼 있지 않아도 문서는 줄어든다', () => {
    const s = setup({ bounce })
    s.combatRegistry.remove(ME)

    runFlee(s.deps, ME, NOW)

    expect(s.doc()).toMatchObject(AFTER)
    expectWrittenOnce(s)
  })
})

describe('도망 숙련 손실 — 경계', () => {
  it('도망에 실패하면 문서를 쓰지 않는다', () => {
    const s = setup({ roll: 100 })
    runFlee(s.deps, ME, NOW)
    expect(s.doc()).toBe(s.seed)
    expect(s.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('잃은 경험치가 9면 숙련이 그대로라 전투상태에 대입하지 않는다', () => {
    const s = setup({ character: { experience: 9 } })
    s.combat.bareHandProficiency = STALE

    runFlee(s.deps, ME, NOW)

    expect(s.doc()).toMatchObject({ ...BEFORE, experience: 0 })
    expect(s.combat.bareHandProficiency).toBe(STALE)
  })

  it('재배치 훅이 경험치를 40으로 줄였으면 실제로 뺀 40만큼만 줄인다', () => {
    const s = setup()
    s.changeOnArrival({ experience: 40 })

    runFlee(s.deps, ME, NOW)

    // 40 = 도 4 + 검 4 + 땅 8 + 물 24.
    expect(s.doc()).toMatchObject({
      experience: 0,
      weaponProficiency: [99_996, 996, 0, 0, 0],
      realm: [492, 0, 0, 19_976],
    })
    expectWrittenOnce(s)
  })

  it('재배치 훅이 경험치를 0으로 만들었으면 숙련은 그대로다', () => {
    const s = setup()
    s.changeOnArrival({ experience: 0 })

    runFlee(s.deps, ME, NOW)

    expect(s.doc()).toMatchObject({ ...BEFORE, experience: 0 })
    expectWrittenOnce(s)
  })

  it('재배치 훅이 전투상태를 새로 등록했으면 그 객체에 대입한다', () => {
    const s = setup()
    const replaced = { ...s.combat }
    s.onRoomEntered.mockImplementation(() => s.combatRegistry.register(replaced))

    runFlee(s.deps, ME, NOW)

    expect(s.combatRegistry.get(ME)).toBe(replaced)
    expect(replaced.realm).toEqual(AFTER.realm)
  })
})
