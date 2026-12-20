import { vi } from 'vitest'
import {
  neededExp,
  type Character,
  type ClientCommand,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { setFlag } from '../../world/door.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { goldToTrain } from '../../progression/train.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
} from '../../world/liveCharacterRegistry.js'
import { createMarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { ActorContext } from '../actorContext.js'
import { createTrainHandler, type TrainHandlerDeps } from './train.js'
import { normalizeHandlerEvents } from '../router.js'

/**
 * progress:train 핸들러 테스트 공용 픽스처 — `train.test.ts`(성공·거부·격리·등록)와 `train.upDmg.test.ts`
 * (#249 실명·잠력격발 해제·전투상태 동기화)가 공유한다. progression/train.test.ts의 픽스처를 미러한다.
 */

/** 지정 비트들을 세팅한 방 flags(number[] 바이트 배열)를 만든다. */
export function roomFlags(...bits: number[]): number[] {
  const flags: number[] = [0]
  for (const b of bits) setFlag(flags, b)
  return flags
}

/** 주어진 flags를 가진 최소 유효 RoomNode. train()은 flags만 읽지만 deps 계약은 RoomNode다. */
export function makeRoom(roomId: number, flags: number[]): RoomNode {
  return {
    roomId,
    name: `방-${roomId}`,
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags,
    occupants: new Set<string>(),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
  }
}

/**
 * 유효 Character 픽스처 — progression/train.test.ts의 makeChar 미러.
 *
 * `alignment`는 v6에서 **required로 올라가** 더는 생략할 수 없다(필드가 없는 문서의 sentinel 0 시딩은
 * backfillCharacterV6 담당). train 경로가 alignment를 한 번도 읽지 않는다는 사실(checkLocation·
 * neededExp·goldToTrain·classifyPrestige·upLevel·resync 전 구간)은 그대로이나, 그 사실을 "필드를
 * 생략한 문서"로 표현하는 것이 타입상 불가해졌으므로 형제 픽스처 관례대로 `1`을 싣는다.
 */
export function makeChar(overrides: Partial<Character> = {}): Character {
  return {
    _id: 'char-1',
    name: '타이',
    class: 1,
    race: 2,
    stats: [10, 10, 10, 10, 10],
    gold: 0,
    currentRoom: 1,
    level: 1,
    hpCurrent: 55,
    mpCurrent: 40,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 6,
    accountId: 'acc-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...overrides,
  }
}

export const actor: ActorContext = { accountId: 'acc-1', characterId: 'char-1' }

/** 정확히 1레벨분 exp·gold를 가진 class1 L2 캐릭터(성공 경로 표준 픽스처). */
export const SUCCESS_LEVEL = 2
/** 무적 승급 경계 레벨(shared prestige의 INVINCIBLE_LEVEL). class<9면 이 레벨에서 승급한다. */
export const PRESTIGE_LEVEL = 100
/** 무적 class 인덱스 — 승급 후 상태의 최대치 파생 입력이다. */
export const INVINCIBLE_CLASS = 9
export const SUCCESS_EXP = neededExp(SUCCESS_LEVEL)
const SUCCESS_GOLD = goldToTrain(SUCCESS_LEVEL)
/** 핸들러 시계 seam이 돌려주는 명령 시각(`character:stats` 유효 최대치 판정 시점). */
export const NOW = 5000

export function makeSuccessChar(overrides: Partial<Character> = {}): Character {
  return makeChar({
    class: 1,
    level: SUCCESS_LEVEL,
    experience: SUCCESS_EXP,
    gold: SUCCESS_GOLD,
    ...overrides,
  })
}

/**
 * 핸들러 deps 조립기 — 라이브 엔트리·방을 주입하고 markCharacterDirty spy를 노출한다.
 *
 * `live.inventory`는 생략 가능하다(기본 빈 인벤). 연마는 소지품을 읽지도 쓰지도 않으므로 대부분의
 * 케이스가 인벤을 진술할 이유가 없고, 인벤 보존 회귀 테스트만 명시적으로 채워 넣는다.
 *
 * `combat`을 주면 그 hp·mp를 실은 전투상태를 실 레지스트리에 등록한다(플래그는 NOW 합성). 확정 순서는
 * `calls`에 `combat.register`·`live.register`·`mark` 순으로 기록한다. `failCombatRegister`는 재조립 실패 주입이다.
 */
export function makeDeps(options: {
  live?: { character: Character; inventory?: readonly ObjectInstance[] }
  room?: RoomNode
  registry?: ReturnType<typeof createLiveCharacterRegistry>
  combat?: { hpCurrent: number; mpCurrent: number }
  failCombatRegister?: boolean
}) {
  const calls: string[] = []
  const markDirty = vi.fn(() => {
    calls.push('mark')
  })
  const registry = options.registry ?? createLiveCharacterRegistry()
  const realCombat = createCombatRegistry()
  if (options.live !== undefined) {
    const live: LiveCharacter = {
      character: options.live.character,
      inventory: options.live.inventory ?? [],
    }
    registry.register(live)
    if (options.combat !== undefined) {
      realCombat.register(
        assemblePlayerCombatState(live, composeCharacterFlags(live.character, NOW), {
          ...options.combat,
          nextAttackAt: 0,
          nextCastAt: 0,
          charmList: [],
          charmedPlayers: [],
          charmedUntil: 0,
        }),
      )
    }
  }
  const combatRegistry = {
    get: (id: string) => realCombat.get(id),
    register: vi.fn((state: PlayerCombatState) => {
      calls.push('combat.register')
      if (options.failCombatRegister === true) throw new Error('재조립 실패 주입')
      realCombat.register(state)
    }),
  }
  const liveRegister = vi.fn((l: LiveCharacter) => {
    calls.push('live.register')
    registry.register(l)
  })
  const resolveRoom = vi.fn((_characterId: string) => options.room)
  const now = vi.fn(() => NOW)
  return {
    calls,
    markDirty,
    registry,
    realCombat,
    combatRegistry,
    liveRegister,
    resolveRoom,
    now,
    deps: {
      liveRegistry: { get: (id: string) => registry.get(id), register: liveRegister },
      combatRegistry,
      resolveRoom,
      markCharacterDirty: createMarkCharacterDirty(markDirty),
      now,
    },
  }
}

/**
 * 핸들러 반환을 항상 배열로 정규화한다 — 성공 경로는 2개(`[progress:trained, character:stats]`),
 * 거부 경로는 1개다.
 *
 * 프로덕션 `dispatch`가 쓰는 것과 **같은** 정규화 함수를 쓴다. 여기서 `Array.isArray` 분기를 손으로
 * 다시 적으면 배열 판별 규칙의 출처가 둘이 되어, 라우터가 정규화 규칙을 바꿔도 이 테스트는 계속 통과한다.
 */
export function run(deps: TrainHandlerDeps, command: ClientCommand): readonly ServerEvent[] {
  return normalizeHandlerEvents(createTrainHandler(deps)(command, actor))
}
