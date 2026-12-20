import { expect, vi, type Mock } from 'vitest'
import type { Character, ClientCommand, RoomNode } from 'shared'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { makeCharacter as makeCharacterFixture } from '../../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { WIELD_SLOT } from '../../items/taxonomy.js'
import type { SendToRoom } from '../roomBroadcast.js'
import type { UpDmgExpire, UpDmgExpiryOutcome } from '../upDmgExpiry.js'
import { createSelfBuffHandler } from './selfBuff.js'

/**
 * skill:selfBuff 핸들러 테스트 공용 하네스(selfBuff.test.ts·selfBuff.reject.test.ts). 원 설명: 스펙 §3.3 흐름(만료 우선 → 판정 → 굴림 → 성공/실패 확정 → 관찰 통지)을 고정한다
 * (G1, D6·D7·D8·D12, OQ5). 하네스는 잠력격발 `upDmg.test.ts` 형식이다 — 라이브·전투 레지스트리는 Map·실
 * 레지스트리, 만료 정리 루틴은 fake.
 */

export const NOW = 5000
export const ACTOR = 'char-sb'
export const OBSERVER = 'char-obs'
export const RANGER = 7
export const FIGHTER = 4
export const ASSASSIN = 1
export const LEVEL = 5
/** dex 17 → bonus 2. L5 chance = min(85, trunc(8/4)*20 + 2) = 42. */
export const DEX_B2 = 17
export const CHANCE = 42

export function makeCharacter(over: Partial<Character> = {}): Character {
  return makeCharacterFixture({
    _id: ACTOR,
    class: RANGER,
    level: LEVEL,
    stats: [10, DEX_B2, 10, 10, 10],
    currentRoom: 5,
    hpCurrent: 3,
    mpCurrent: 2,
    ...over,
  })
}

export const weapon = makeObjectInstance({
  _id: 'obj-w',
  owner: { type: 'character', id: ACTOR },
  slot: WIELD_SLOT,
  equipped: true,
})

export interface HarnessOptions {
  readonly character?: Character
  readonly inventory?: LiveCharacter['inventory']
  readonly registered?: boolean
  readonly combat?: boolean
  /** 등록 전투상태의 hp·mp — 문서와 다르게 두어 기준 문서를 가린다. */
  readonly combatVitals?: { readonly hpCurrent: number; readonly mpCurrent: number }
  readonly room?: RoomNode | undefined
  readonly rolls?: readonly number[]
  readonly expire?: (entries: Map<string, LiveCharacter>, now: number) => UpDmgExpiryOutcome
  readonly failCombatRegister?: boolean
  readonly sendToRoomThrows?: boolean
  readonly name?: string | undefined
}

/** 핸들러 하네스 — 호출 순서 기록(`calls`)과 각 seam의 spy. */
export interface Harness {
  readonly calls: string[]
  readonly entries: Map<string, LiveCharacter>
  readonly realCombat: ReturnType<typeof createCombatRegistry>
  readonly combatRegistry: {
    readonly get: (id: string) => PlayerCombatState | undefined
    readonly register: Mock<(state: PlayerCombatState) => void>
  }
  readonly register: Mock<(l: LiveCharacter) => void>
  readonly markCharacterDirty: Mock<MarkCharacterDirty>
  readonly sendToRoom: Mock<SendToRoom>
  readonly selfBuffRng: Mock<() => number>
  readonly upDmgExpiry: Mock<UpDmgExpire>
  readonly now: Mock<() => number>
  readonly error: Mock
  readonly room: RoomNode | undefined
  readonly run: (command?: ClientCommand) => ReturnType<ReturnType<typeof createSelfBuffHandler>>
}

export function makeHarness(opts: HarnessOptions = {}): Harness {
  const calls: string[] = []
  const entries = new Map<string, LiveCharacter>()
  const character = opts.character ?? makeCharacter()
  const live: LiveCharacter = { character, inventory: opts.inventory ?? [] }
  if (opts.registered !== false) entries.set(ACTOR, live)

  const realCombat = createCombatRegistry()
  if (opts.combat === true) {
    realCombat.register(
      assemblePlayerCombatState(live, composeCharacterFlags(character, NOW), {
        hpCurrent: opts.combatVitals?.hpCurrent ?? character.hpCurrent,
        mpCurrent: opts.combatVitals?.mpCurrent ?? character.mpCurrent,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      }),
    )
  }
  const combatRegistry = {
    get: (id: string) => realCombat.get(id),
    register: vi.fn((state: PlayerCombatState) => {
      calls.push('combat.register')
      if (opts.failCombatRegister === true) throw new Error('재조립 실패 주입')
      realCombat.register(state)
    }),
  }

  const register = vi.fn((l: LiveCharacter) => {
    calls.push('live.register')
    entries.set(l.character._id, l)
  })
  const markCharacterDirty = vi.fn<MarkCharacterDirty>(() => {
    calls.push('mark')
  })
  const sendToRoom = vi.fn<SendToRoom>(() => {
    calls.push('sendToRoom')
    if (opts.sendToRoomThrows === true) throw new Error('관찰자 송신 실패')
  })
  const room =
    'room' in opts ? opts.room : makeRoom({ roomId: 5, occupants: new Set([ACTOR, OBSERVER]) })
  const rolls = [...(opts.rolls ?? [1])]
  const selfBuffRng = vi.fn(() => {
    calls.push('roll')
    const n = rolls.shift()
    if (n === undefined) throw new Error('굴림 스크립트 소진')
    return n
  })
  const now = vi.fn(() => NOW)
  const expireImpl = opts.expire ?? (() => 'none' as const)
  const upDmgExpiry = vi.fn<UpDmgExpire>((_id, t) => {
    calls.push('expire')
    return expireImpl(entries, t)
  })
  const name = 'name' in opts ? opts.name : '가람'
  const error = vi.fn()
  const handler = createSelfBuffHandler({
    liveRegistry: { get: (id: string) => entries.get(id), register },
    combatRegistry,
    resolveRoom: () => room,
    now,
    markCharacterDirty,
    selfBuffRng,
    upDmgExpiry,
    resolveCharacterName: () => name,
    resolveActorFlags: () => '',
    sendToRoom,
    logger: { error },
  })
  return {
    calls,
    entries,
    realCombat,
    combatRegistry,
    register,
    markCharacterDirty,
    sendToRoom,
    selfBuffRng,
    upDmgExpiry,
    now,
    error,
    room,
    run: (command: ClientCommand = { type: 'skill:selfBuff', skill: 'haste' }) =>
      handler(command, { accountId: 'a-1', characterId: ACTOR }),
  }
}

/** 거부 공통 단언 — 문서·전투상태 불변, 굴림·확정·송신 0회. */
export function expectNothingCommitted(h: Harness, before: Character): void {
  expect(h.entries.get(ACTOR)?.character).toBe(before)
  expect(h.selfBuffRng).not.toHaveBeenCalled()
  expect(h.register).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
  expect(h.sendToRoom).not.toHaveBeenCalled()
  expect(h.combatRegistry.register).not.toHaveBeenCalled()
}
