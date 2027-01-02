import { vi, type Mock } from 'vitest'
import {
  class_stats,
  type Character,
  type ClientCommand,
  type CreatureInstance,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { unequip } from '../../items/equip.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { SHARP, WIELD_SLOT } from '../../items/taxonomy.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeCreature, makeRoom, makeRoomViewSources } from '../../world/roomFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import {
  createRoomPlayerByIdResolver,
  createRoomPlayerResolver,
  resolveRoomCreature,
  resolveRoomCreatureById,
} from '../../world/roomTargetResolvers.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../../world/spawn.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { createCombatRegistry, type CombatRegistry } from '../../combat/combatRegistry.js'
import { createCreatureLedgers, type CreatureLedgers } from '../../combat/creatureLedgers.js'
import {
  assemblePlayerCombatState,
  type CombatStateCarry,
} from '../../combat/assemblePlayerCombatState.js'
import { SUB_DM } from '../../combat/constants.js'
import type { CombatRng } from '../../combat/dice.js'
import { maxRollRng, seqRng } from '../../combat/dice.testutil.js'
import { assembleDeathSeams } from '../assembleDeathSeams.js'
import { createTickAwardCollector, type TickAwardCollector } from '../tickAwardCollector.js'
import { normalizeHandlerEvents } from '../router.js'
import { createRoomBroadcast, type SendToRoom } from '../roomBroadcast.js'
import type { ActorContext } from '../actorContext.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { createStealthRelease, type ReleaseStealth } from '../stealthRelease.js'
import {
  createInvisibilityRelease,
  noReleaseInvisibility,
  type ReleaseInvisibility,
} from '../invisibilityRelease.js'
import { createPresenceBroadcaster, type BroadcastVisibility } from '../presenceBroadcaster.js'
import { createPvpAttackDeps } from '../pvpWiring.js'
import type { DropWeapon } from '../weaponDrop.js'
import { createAttackHandler } from './attack.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'

/**
 * attack 핸들러 테스트 공용 하네스 — `attack.test.ts`와 `attack.observers.test.ts`가 함께 쓴다.
 * `vi.mock`은 각 테스트 파일이 선언한다(호이스팅이 그 파일 모듈 그래프에 적용된다).
 */

/** 현재 틱(고정). 쿨다운 비교·flags 만료 판정 기준이 이 값이다. */
export const NOW = 100

export const actor: ActorContext = { accountId: 'acc-1', characterId: 'char-1' }

/** 공격 명령 팩토리 — 와이어 계약 필드만 싣는다. */
export function attackCommand(
  target: string,
  extra: { ordinal?: number; id?: string } = {},
): ClientCommand {
  return { type: 'combat:attack', target, ...extra }
}

/** id 지목 공격 명령 팩토리 — 버튼이 보내는 `instanceId` 지목(ordinal 없음). */
export function attackByIdCommand(instanceId: string, extra: { id?: string } = {}): ClientCommand {
  return { type: 'combat:attack', instanceId, ...extra }
}

/**
 * 죽일 수 있는 몬스터 — hpmax·hpcur 1, exp 100이라 한 대 맞으면 죽고 보상이 정확히 100이다
 * (expdiv = trunc(exp * dmg / hpmax) = 100).
 */
export function makeFragileCreature(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeCreature('1:c0', '고블린', { hpmax: 1, hpcur: 1, experience: 100, ...overrides })
}

/** 레지스트리와 독립된 정적 이름 리졸버(T5.1) — 공격자·조력자 이름만 안다. */
const STATIC_NAMES: ReadonlyMap<string, string> = new Map([
  ['char-1', '공격자'],
  ['char-2', '조력자'],
])
export const staticNames = (characterId: string): string | undefined =>
  STATIC_NAMES.get(characterId)

/** 잘 버티는 몬스터 — 한 대로는 죽지 않는다(비-킬 경로 기본). */
export function makeToughCreature(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeCreature('1:c0', '고블린', { hpmax: 500, hpcur: 500, experience: 100, ...overrides })
}

/** 공격자가 든 장검. 숙련이 0이라 불발 굴림 5 이하에서 떨어뜨린다. */
const WIELDED_SWORD = makeObjectInstance({
  _id: 'obj-wielded',
  name: '장검',
  type: SHARP,
  equipped: true,
  slot: WIELD_SLOT,
  ndice: 1,
  sdice: 6,
  shotsmax: 10,
  shotscur: 10,
})

/** 명중 → 무기 주사위 → 치명타 아님 → 불발. */
const DROP_STRIKE = [30, 4, 100, 1]

/** 첫 타격에서 장검을 떨어뜨리는 `setup` 옵션. 떨굼 함수는 전투상태의 무기를 비우고 벗긴 문서를 돌려준다. */
export const dropsWeapon = (): Pick<SetupOptions, 'inventory' | 'rng' | 'dropWeapon'> => ({
  inventory: [WIELDED_SWORD],
  rng: seqRng(DROP_STRIKE),
  dropWeapon: (state) => {
    state.weapon = null
    return unequip(WIELDED_SWORD)
  },
})

/** 타격이 둘인 공격자 문서 필드 — {@link dropsThenHits}와 함께 쓴다. */
export const DOUBLE_STRIKER: Partial<Character> = {
  class: SUB_DM,
  upDmg: { until: NOW + 600, readyAt: NOW + 1200 },
}

/** 첫 타격에서 떨어뜨리고 둘째 맨손 타격을 맞히는 `setup` 옵션. */
export const dropsThenHits = (): ReturnType<typeof dropsWeapon> => ({
  ...dropsWeapon(),
  rng: seqRng([
    ...[0, 1], // 횟수 굴림 — 둘째 값 1이 타격을 하나 더한다.
    ...DROP_STRIKE,
    ...[30, ...new Array<number>(class_stats[SUB_DM]!.ndice).fill(1), 100],
  ]),
})

/** {@link dropsWeapon}이 떨어뜨린 무기를 본인에게 알리는 이벤트. */
export const WEAPON_DROP_NOTICES: readonly ServerEvent[] = [
  {
    type: 'inventory:updated',
    items: [{ id: WIELDED_SWORD._id, name: '장검', equipped: false, slot: null }],
  },
  { type: 'combat:weaponDropped' },
]

export interface SetupOptions {
  readonly character?: Character
  readonly inventory?: readonly ObjectInstance[]
  readonly others?: readonly Character[]
  readonly creatures?: readonly CreatureInstance[]
  readonly carry?: CombatStateCarry
  readonly rng?: CombatRng
  readonly roomless?: boolean
  readonly now?: number
  readonly openerAwards?: TickAwardCollector
  /**
   * 방 송신기 감싸기 — 하네스가 만든 실 송신기(`createRoomBroadcast({ sendToCharacter, logger })`, wiring과
   * 같은 결합)를 받아 핸들러에 줄 송신기를 돌려준다. 미지정이면 실 송신기를 그대로 쓴다.
   */
  readonly sendToRoom?: (real: SendToRoom) => SendToRoom
  /**
   * 레지스트리와 독립된 이름 리졸버. 주면 `resolveCharacterName`·`resolveRoomPlayer`가 이 함수를 쓴다 —
   * 이름 조회가 `liveRegistry.get` 호출 수에 섞이지 않아 재조회 지점을 정확히 겨눌 수 있다.
   */
  readonly resolveCharacterName?: (characterId: string) => string | undefined
  /** 캐릭터 합성 flags(방 뷰 점유자 은신·투명 판정). 미지정이면 아무도 숨지 않았다(`() => ''`). */
  readonly resolveActorFlags?: (characterId: string) => string
  /**
   * true면 투명 해제 헬퍼를 실 구현(같은 레지스트리·전투 레지스트리·마킹·방 송신기·presence spy)으로 조립한다(#229).
   * 미지정이면 미연결 조립 `noReleaseInvisibility`다 — 투명이 아닌 시전·공격 동작 불변을 지키는 기본값.
   */
  readonly invisibilityRelease?: boolean
  /**
   * 부활 방 — 사망 seam의 `playerDeathDeps.resolveRoom`과 `pvp.resolveRoomById`가 방 번호와 무관하게 이 방을
   * 해석한다(PvP 사망 테스트용). 미지정이면 부활 방 없음(사망 seam은 조회 실패 로그만 남긴다).
   */
  readonly reviveRoom?: RoomNode
  /**
   * true면 `others` 각자의 전투상태도 등록한다(PvP 피해자용) — 프로덕션 진입 래퍼처럼 라이브 엔트리와 짝으로
   * carry 없이 문서 값으로 조립한다. 미지정이면 공격자만(`carry`) 등록한다.
   */
  readonly othersInCombat?: boolean
  /** `others`의 소지품(캐릭터 id → 소유 문서). 미지정 캐릭터는 빈 소지품이다. */
  readonly otherInventories?: Readonly<Record<string, readonly ObjectInstance[]>>
  /** 공격 방 flags(`RoomNode.flags`, 예: `roomFlags(RNOKIL)`). 미지정이면 makeRoom 기본값이다. */
  readonly roomFlags?: readonly number[]
  /** 떨굼 함수. 미지정이면 연결하지 않는다. */
  readonly dropWeapon?: DropWeapon
}

/** `setup`이 돌려주는 하네스 — 반환 타입을 명시해 vitest 내부 타입이 선언 추론에 새지 않게 한다. */
export interface AttackHarness {
  readonly handler: ReturnType<typeof createAttackHandler>
  readonly deps: AttackHandlerDeps
  readonly liveRegistry: LiveCharacterRegistry
  readonly combatRegistry: CombatRegistry
  readonly ledgers: CreatureLedgers
  readonly room: ReturnType<typeof makeRoom>
  readonly markCharacterDirty: Mock<MarkCharacterDirty>
  readonly logger: { error: Mock; debug: Mock }
  readonly liveGet: Mock<LiveCharacterRegistry['get']>
  readonly now: number
  readonly nowFn: Mock<() => number>
  readonly sendToCharacter: SendToCharacterSpy
  /** 은신 해제 헬퍼 spy — 실 헬퍼(같은 레지스트리·마킹)에 위임한다(#247). */
  readonly releaseStealth: Mock<ReleaseStealth>
  /** 해제 헬퍼의 `revealed` 전이 방송 spy. */
  readonly broadcastVisibility: Mock<BroadcastVisibility>
  /** 투명 해제 헬퍼 spy(#229) — 기본은 `noReleaseInvisibility`, `invisibilityRelease: true`면 실 헬퍼에 위임한다. */
  readonly releaseInvisibility: Mock<ReleaseInvisibility>
}

/**
 * 핸들러 하네스 — 라이브 레지스트리·전투 레지스트리·원장·사망 seam을 실 구현으로 조립하고
 * 관측 지점(마킹·시각·방 해석·라이브 조회)만 spy로 감싼다.
 */
export function setup(options: SetupOptions = {}): AttackHarness {
  const now = options.now ?? NOW
  const nowFn = vi.fn(() => now)
  const character = options.character ?? makeCharacter({ _id: 'char-1' })
  const inventory = options.inventory ?? []

  const liveRegistry = createLiveCharacterRegistry()
  liveRegistry.register({ character, inventory })
  const otherInventory = (id: string): readonly ObjectInstance[] =>
    options.otherInventories?.[id] ?? []
  for (const other of options.others ?? [])
    liveRegistry.register({ character: other, inventory: [...otherInventory(other._id)] })

  const occupants = new Set<string>([
    character._id,
    ...(options.others ?? []).map((other) => other._id),
  ])
  const room = makeRoom({
    roomId: 1,
    occupants,
    creatures: [...(options.creatures ?? [])],
    ...(options.roomFlags === undefined ? {} : { flags: [...options.roomFlags] }),
  })

  const combatRegistry = createCombatRegistry()
  const ledgers = createCreatureLedgers()
  const markCharacterDirty = vi.fn<MarkCharacterDirty>()
  const logger = { error: vi.fn(), debug: vi.fn() }
  // 오프너 범위 수집기 — wiring처럼 사망 seam 관찰자가 여기에 record한다(OQ3).
  const openerAwards = options.openerAwards ?? createTickAwardCollector()
  const sendToCharacter = vi.fn<(characterId: string, event: ServerEvent) => void>()
  // 부활 방 해석 — 사망 seam과 PvP 사망 통지가 같은 방을 보도록 한 함수를 공유한다.
  const resolveReviveRoom = (): RoomNode | undefined => options.reviveRoom
  const seams = assembleDeathSeams({
    liveRegistry,
    ledgers,
    markCharacterDirty,
    onCreatureDeathAwards: (ids, quest) => openerAwards.record(ids, quest),
    creatureDeathDeps: {
      templates: buildSpawnTemplateIndex([]),
      alloc: createInstanceIdAllocator(),
    },
    logger,
    // 플레이어 사망 경로 — 부활 방을 주지 않으면 부활 방 없는 스텁(조회 실패 시 로그만).
    playerDeathDeps: {
      resolveRoom: resolveReviveRoom,
      combatRegistry,
      onRoomEntered: vi.fn(),
      onRoomLeft: vi.fn(),
      markObjectDirty: vi.fn(),
      markObjectDeleted: vi.fn(),
    },
  })
  const resolveCharacterName =
    options.resolveCharacterName ??
    ((characterId: string): string | undefined => liveRegistry.get(characterId)?.character.name)
  // wiring과 같은 결합 — 같은 sendToCharacter·logger로 만든 실 방 송신기.
  const realSendToRoom = createRoomBroadcast({ sendToCharacter, logger })
  const sendToRoom = options.sendToRoom?.(realSendToRoom) ?? realSendToRoom
  // 은신 해제 헬퍼(#247) — 실 헬퍼를 같은 레지스트리·마킹으로 조립해 spy로 감싼다. 조회는 관측 spy(`liveGet`)
  // 설치 **전**의 원본 get에 묶는다 — 핸들러의 재조회 계수·`mockReturnValueOnce` 시퀀스에 해제 조회가 섞이지
  // 않게 한다. 쓰기는 레지스트리 메서드를 그때그때 불러 테스트의 register spy가 해제 쓰기를 볼 수 있게 한다.
  const broadcastVisibility = vi.fn<BroadcastVisibility>()
  const rawGet = liveRegistry.get.bind(liveRegistry)
  const releaseStealth = vi.fn<ReleaseStealth>(
    createStealthRelease({
      liveRegistry: { get: rawGet, register: (entry) => liveRegistry.register(entry) },
      markCharacterDirty,
      resolveRoom: () => (options.roomless === true ? undefined : room),
      presence: { broadcastVisibility },
    }),
  )

  // 투명 해제 헬퍼(#229) — 은신 해제 헬퍼와 같은 원본 get·레지스트리·마킹·presence spy에 전투 레지스트리·방 송신기를
  // 더한다. 시계는 관측 spy(`nowFn`) 대신 같은 값의 상수 함수다 — 핸들러의 `now()` 호출 계수에 섞이지 않게 한다.
  const releaseInvisibility = vi.fn<ReleaseInvisibility>(
    options.invisibilityRelease === true
      ? createInvisibilityRelease({
          liveRegistry: { get: rawGet, register: (entry) => liveRegistry.register(entry) },
          combatRegistry,
          markCharacterDirty,
          now: () => now,
          resolveRoom: () => (options.roomless === true ? undefined : room),
          sendToRoom,
          presence: { broadcastVisibility },
        })
      : noReleaseInvisibility,
  )

  // 리졸버 투명 게이트와 방 뷰 생산자가 같은 flags 리졸버를 본다(liveWorldWiring #3과 같은 구성).
  const resolveActorFlags = options.resolveActorFlags ?? ((): string => '')
  // PvP 사망 통지 의존 — wiring처럼 하네스의 레지스트리·송신기와 실 presence 방송기(leave/join)로 조립한다.
  const revivalPresence = createPresenceBroadcaster({
    resolveCharacterName,
    resolveActorFlags,
    sendToRoom,
    logger,
  })
  const pvp = createPvpAttackDeps(
    { liveRegistry, sendToCharacter, sendToRoom },
    {
      ...makeRoomViewSources(),
      resolveCharacterName,
      resolveActorFlags,
      tryMoveDeps: {
        resolveRoom: resolveReviveRoom,
        broadcastLeave: revivalPresence.broadcastLeave,
        broadcastJoin: revivalPresence.broadcastJoin,
      },
    },
  )
  const deps: AttackHandlerDeps = {
    liveRegistry,
    combatRegistry,
    resolveRoom: vi.fn(() => (options.roomless === true ? undefined : room)),
    resolveRoomCreature,
    resolveRoomCreatureById,
    resolveRoomPlayer: createRoomPlayerResolver(resolveCharacterName, resolveActorFlags),
    resolveRoomPlayerById: createRoomPlayerByIdResolver(resolveCharacterName, resolveActorFlags),
    ...makeRoomViewSources(),
    resolveCharacterName,
    resolveActorFlags,
    now: nowFn,
    rng: options.rng ?? maxRollRng,
    ledgers,
    fireCreatureDeath: seams.fireCreatureDeath,
    firePlayerDeath: seams.firePlayerDeath,
    firePvpDeath: seams.firePvpDeath,
    markCharacterDirty,
    openerAwards,
    sendToCharacter,
    sendToRoom,
    releaseStealth,
    releaseInvisibility,
    // 버프 경로의 은둔법 concealed(#229) — 해제 헬퍼와 같은 presence spy(기본 no-op).
    presence: { broadcastVisibility },
    logger,
    pvp,
    ...(options.dropWeapon !== undefined && { dropWeapon: options.dropWeapon }),
  }

  if (options.carry !== undefined) {
    combatRegistry.register(
      assemblePlayerCombatState(
        { character, inventory },
        composeCharacterFlags(character, now),
        options.carry,
      ),
    )
  }

  if (options.othersInCombat === true) {
    for (const other of options.others ?? []) {
      const entry = { character: other, inventory: [...otherInventory(other._id)] }
      combatRegistry.register(assemblePlayerCombatState(entry, composeCharacterFlags(other, now)))
    }
  }

  // 시드 조립에서 쓴 호출은 계수에서 제외한다(명령당 1회 단언의 기준선).
  vi.mocked(composeCharacterFlags).mockClear()
  const liveGet = vi.spyOn(liveRegistry, 'get')

  return {
    handler: createAttackHandler(deps),
    deps,
    liveRegistry,
    combatRegistry,
    ledgers,
    room,
    markCharacterDirty,
    logger,
    liveGet,
    now,
    nowFn,
    sendToCharacter,
    releaseStealth,
    broadcastVisibility,
    releaseInvisibility,
  }
}

export type SendToCharacterSpy = Mock<(characterId: string, event: ServerEvent) => void>

/** `sendToCharacter` 호출 중 한 이벤트 종류만 — 방 송신기도 같은 spy로 흘러 관찰자 통지가 함께 잡힌다. */
export function callsOfType(
  spy: SendToCharacterSpy,
  type: ServerEvent['type'],
): Array<[string, ServerEvent]> {
  return spy.mock.calls.filter(([, event]) => event.type === type)
}

/** `sendToCharacter` 호출 중 `character:stats`만 — 기여자 통지 단언이 관찰자 이벤트와 섞이지 않게 거른다. */
export function statsCalls(spy: SendToCharacterSpy): Array<[string, ServerEvent]> {
  return callsOfType(spy, 'character:stats')
}

/**
 * 방 송신기에 넘긴 이벤트의 type — 수신자별 빌더(`world:room` 관찰자 투영)는 임의 수신자로 빌드해 읽는다.
 * 빌더는 순수 투영이라 미리 빌드해도 부작용이 없다. 빌더가 그 수신자를 건너뛰면(undefined) undefined다.
 */
export function sentEventType(event: Parameters<SendToRoom>[1]): ServerEvent['type'] | undefined {
  return typeof event === 'function' ? event('type-probe')?.type : event.type
}

/** 한 캐릭터가 `sendToCharacter`로 받은 이벤트를 순서대로. */
export function receivedBy(spy: SendToCharacterSpy, characterId: string): ServerEvent[] {
  return spy.mock.calls.filter(([id]) => id === characterId).map(([, event]) => event)
}

/** 한 사람을 뺀 나머지가 `sendToCharacter`로 받은 이벤트 전부 — 공격자에게만 싣는 값이 새지 않는지 볼 때 쓴다. */
export function receivedByOthers(spy: SendToCharacterSpy, characterId: string): ServerEvent[] {
  return spy.mock.calls.filter(([id]) => id !== characterId).map(([, event]) => event)
}

/** 핸들러 반환을 라우터와 같은 규칙으로 배열 정규화한다. */
export function run(
  handler: ReturnType<typeof createAttackHandler>,
  command: ClientCommand,
  who: ActorContext = actor,
): readonly ServerEvent[] {
  return normalizeHandlerEvents(handler(command, who))
}
