import { describe, expect, it, vi } from 'vitest'
import type { Character, RoomNode, ServerEvent } from 'shared'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { FallActor, FallOutcome } from '../world/climb.js'
import { F_SET, PDINVI, PINVIS } from '../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { createApplyFall, type ApplyFallDeps } from './climbFall.js'
import { createRoomBroadcast } from './roomBroadcast.js'

/**
 * 낙상 피해 반영·관찰자 통지(스펙 §3.1 `applyFall`, D11). 라이브·전투 레지스트리와 방 송신기는 실물을 쓰고,
 * 전송·마킹·이름·flags 리졸버·logger만 fake로 둔다.
 */

const ACTOR = 'char-actor'
const OBSERVER = 'char-observer'
const SEER = 'char-seer'
const ROOM_ID = 100
const NAME = '테스토스'
const HP = 40

interface SetupOptions {
  /** false면 전투상태를 등록하지 않는다. */
  readonly withCombatState?: boolean
  /** false면 라이브 엔트리를 등록하지 않는다. */
  readonly withLive?: boolean
  readonly observerFlags?: Readonly<Record<string, string>>
  readonly resolveCharacterName?: ApplyFallDeps['resolveCharacterName']
}

function setup(options: SetupOptions = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const character: Character = makeCharacter({ _id: ACTOR, hpCurrent: HP, currentRoom: ROOM_ID })
  const live = { character, inventory: [] }
  if (options.withLive !== false) liveRegistry.register(live)
  if (options.withCombatState !== false) {
    combatRegistry.register({ ...assemblePlayerCombatState(live, NO_FLAGS), hpCurrent: HP })
  }
  const room: RoomNode = makeRoom({
    roomId: ROOM_ID,
    occupants: new Set([ACTOR, OBSERVER, SEER]),
  })
  const logger = { error: vi.fn<(fields: Record<string, unknown>, msg: string) => void>() }
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = (to: string, event: ServerEvent) => {
    sent.push({ to, event })
  }
  const markCharacterDirty = vi.fn<ApplyFallDeps['markCharacterDirty']>()
  const register = vi.spyOn(liveRegistry, 'register')
  const flags = options.observerFlags ?? {}
  const deps = {
    liveRegistry,
    combatRegistry,
    markCharacterDirty,
    resolveRoomById: (roomId: number) => (roomId === ROOM_ID ? room : undefined),
    resolveCharacterName: options.resolveCharacterName ?? (() => NAME),
    resolveActorFlags: (id: string) => flags[id] ?? NO_FLAGS,
    sendToRoom: createRoomBroadcast({ sendToCharacter, logger }),
    logger,
  } satisfies ApplyFallDeps
  const applyFall = createApplyFall(deps)
  const actor = (actorFlags = NO_FLAGS): FallActor => ({
    characterId: ACTOR,
    currentRoomId: ROOM_ID,
    flags: actorFlags,
  })
  const fellObservedTo = () =>
    sent.filter(({ event }) => event.type === 'world:fellObserved').map(({ to }) => to)
  return {
    liveRegistry,
    combatRegistry,
    markCharacterDirty,
    register,
    logger,
    sent,
    applyFall,
    actor,
    fellObservedTo,
  }
}

const hurt = (damage: number): FallOutcome => ({ kind: 'hurt', damage, halts: true })
const died: FallOutcome = { kind: 'died' }
const observed = (isDied: boolean): ServerEvent => ({
  type: 'world:fellObserved',
  actor: { characterId: ACTOR, name: NAME },
  died: isDied,
})

describe('createApplyFall — 부상', () => {
  it('전투상태 hp를 깎고 라이브 문서에 되써 1회 마킹한 뒤 관찰자에게 died:false를 보낸다', () => {
    const h = setup()

    h.applyFall(h.actor(), hurt(12))

    expect(h.combatRegistry.get(ACTOR)?.hpCurrent).toBe(HP - 12)
    const doc = h.liveRegistry.get(ACTOR)?.character
    expect(doc?.hpCurrent).toBe(HP - 12)
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledExactlyOnceWith(ACTOR, doc)
    expect(h.sent).toEqual([
      { to: OBSERVER, event: observed(false) },
      { to: SEER, event: observed(false) },
    ])
  })

  it('라이브 엔트리가 없으면 전투상태를 건드리지 않고 로그만 남긴다', () => {
    const h = setup({ withLive: false })

    expect(() => h.applyFall(h.actor(), hurt(12))).not.toThrow()

    expect(h.combatRegistry.get(ACTOR)?.hpCurrent).toBe(HP)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sent).toEqual([])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('createApplyFall — 사망', () => {
  it('전투상태 hp를 0으로 두고 등록·마킹 없이 관찰자에게 died:true를 보낸다', () => {
    const h = setup()

    h.applyFall(h.actor(), died)

    expect(h.combatRegistry.get(ACTOR)?.hpCurrent).toBe(0)
    expect(h.liveRegistry.get(ACTOR)?.character.hpCurrent).toBe(HP)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sent).toEqual([
      { to: OBSERVER, event: observed(true) },
      { to: SEER, event: observed(true) },
    ])
  })
})

describe('createApplyFall — 관찰자 필터·방어', () => {
  it('투명 행위자의 통지는 PDINVI 관찰자만 받고 본인은 받지 않는다', () => {
    const h = setup({ observerFlags: { [SEER]: F_SET('', PDINVI) } })

    h.applyFall(h.actor(F_SET('', PINVIS)), hurt(5))

    expect(h.fellObservedTo()).toEqual([SEER])
  })

  it.each([
    ['hurt', hurt(5)],
    ['died', died],
  ] as const)('전투상태가 없으면(%s) 송신 0건·로그 1건이고 던지지 않는다', (_label, outcome) => {
    const h = setup({ withCombatState: false })

    expect(() => h.applyFall(h.actor(), outcome)).not.toThrow()

    expect(h.sent).toEqual([])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('이름이 해석되지 않으면 통지를 생략하고 피해는 반영한다', () => {
    const h = setup({ resolveCharacterName: () => undefined })

    h.applyFall(h.actor(), hurt(5))

    expect(h.sent).toEqual([])
    expect(h.combatRegistry.get(ACTOR)?.hpCurrent).toBe(HP - 5)
  })

  it('출발 방을 해석하지 못하면 통지 없이 로그를 남기고 피해는 반영한다', () => {
    const h = setup()

    h.applyFall({ ...h.actor(), currentRoomId: ROOM_ID + 1 }, hurt(5))

    expect(h.sent).toEqual([])
    expect(h.liveRegistry.get(ACTOR)?.character.hpCurrent).toBe(HP - 5)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('이름 리졸버가 던져도 격리해 로그를 남기고 피해 반영은 유지한다', () => {
    const h = setup({
      resolveCharacterName: () => {
        throw new Error('boom')
      },
    })

    expect(() => h.applyFall(h.actor(), hurt(5))).not.toThrow()

    expect(h.liveRegistry.get(ACTOR)?.character.hpCurrent).toBe(HP - 5)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})
