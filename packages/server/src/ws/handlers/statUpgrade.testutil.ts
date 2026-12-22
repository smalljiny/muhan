import { vi } from 'vitest'
import type { Character, ClientCommand, ServerEvent, StatUpgradeTarget } from 'shared'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { CARETAKER } from '../../combat/constants.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
} from '../../world/liveCharacterRegistry.js'
import { createMarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { WorldMrand } from '../../world/worldRng.js'
import type { ActorContext } from '../actorContext.js'
import { normalizeHandlerEvents } from '../router.js'
import type { WorldAnnouncer } from '../worldNotice.js'
import { createStatUpgradeHandler, type StatUpgradeHandlerDeps } from './statUpgrade.js'

/** 향상 핸들러 테스트 공용 픽스처 — `statUpgrade*.test.ts`와 `router.statUpgrade.test.ts`가 공유한다. */

/** 핸들러 시계 seam이 돌려주는 명령 시각. */
export const NOW = 7000
export const ACTOR_ID = 'char-1'
export const ACTOR_NAME = '철수'
export const actor: ActorContext = { accountId: 'acct-1', characterId: ACTOR_ID }

export function upgradeCommand(target?: StatUpgradeTarget): ClientCommand {
  return { type: 'progress:statUpgrade', id: 'su-1', ...(target === undefined ? {} : { target }) }
}

/** 행위자 기본값 — 초인·경험치 103,000,000(units 3)·금화 10,000,000. */
export function makeActor(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ACTOR_ID,
    name: ACTOR_NAME,
    class: CARETAKER,
    level: 127,
    experience: 103_000_000,
    gold: 10_000_000,
    ...overrides,
  })
}

export interface SetupOptions {
  readonly character?: Character
  /** false면 라이브 레지스트리에 올리지 않는다. */
  readonly live?: boolean
  /** 주면 이 hp·mp를 실은 전투상태를 등록한다. */
  readonly combat?: { hpCurrent: number; mpCurrent: number }
  readonly failCombatRegister?: boolean
  readonly roll?: number
  /** false면 공지 송신기 없이 조립한다. */
  readonly withAnnounce?: boolean
  /** 원시 마킹 seam — 마킹 순서 테스트가 실 `DirtyTracker`를 꽂는다. */
  readonly markDirty?: (collection: string, id: string, snapshot: unknown) => void
}

/** 핸들러 deps 조립기 — 레지스트리는 실물이고 쓰기 지점·굴림·공지는 spy로 감싼다. */
export function setup(options: SetupOptions = {}) {
  const character = options.character ?? makeActor()
  const registry = createLiveCharacterRegistry()
  const realCombat = createCombatRegistry()
  const live: LiveCharacter = { character, inventory: [] }
  if (options.live !== false) registry.register(live)
  if (options.combat !== undefined) {
    realCombat.register(
      assemblePlayerCombatState(live, composeCharacterFlags(character, NOW), {
        ...options.combat,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      }),
    )
  }
  const combatRegister = vi.fn((state: PlayerCombatState) => {
    if (options.failCombatRegister === true) throw new Error('재조립 실패 주입')
    realCombat.register(state)
  })
  const liveRegister = vi.fn((next: LiveCharacter) => registry.register(next))
  const markCharacterDirty = vi.fn(
    createMarkCharacterDirty(options.markDirty ?? (() => undefined), () => NOW),
  )
  const announce = vi.fn<WorldAnnouncer>()
  const mrand = vi.fn<WorldMrand>(() => options.roll ?? 0)
  const now = vi.fn(() => NOW)
  const deps: StatUpgradeHandlerDeps = {
    liveRegistry: { get: (id) => registry.get(id), register: liveRegister },
    combatRegistry: { get: (id) => realCombat.get(id), register: combatRegister },
    resolveRoom: () => undefined,
    markCharacterDirty,
    now,
    mrand,
    ...(options.withAnnounce === false ? {} : { announce }),
  }
  const handler = createStatUpgradeHandler(deps)
  return {
    deps,
    realCombat,
    combatRegister,
    liveRegister,
    markCharacterDirty,
    announce,
    mrand,
    now,
    /** 지금 라이브 문서. */
    current: (): Character | undefined => registry.get(ACTOR_ID)?.character,
    run: (command: ClientCommand): readonly ServerEvent[] =>
      normalizeHandlerEvents(handler(command, actor)),
  }
}

/** 부수효과 호출 수 묶음. */
export function sideEffectCounts(h: ReturnType<typeof setup>) {
  return {
    combatRegister: h.combatRegister.mock.calls.length,
    register: h.liveRegister.mock.calls.length,
    mark: h.markCharacterDirty.mock.calls.length,
    announce: h.announce.mock.calls.length,
    roll: h.mrand.mock.calls.length,
  }
}

export const NO_SIDE_EFFECTS = { combatRegister: 0, register: 0, mark: 0, announce: 0, roll: 0 }
