import { vi, type Mock } from 'vitest'
import type { RoomNode, ServerEvent } from 'shared'
import type { AttackOutcome, CombatRoundReport } from '../combat/index.js'
import { createCombatRegistry, type CombatRegistry } from '../combat/combatRegistry.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { DEFAULT_REVIVE_ROOM } from '../progression/death.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import {
  HIDDEN_FLAGS,
  makeCreature,
  makeRoom,
  makeRoomViewSources,
} from '../world/roomFixtures.testutil.js'
import { createPresenceBroadcaster } from './presenceBroadcaster.js'
import { createRoomBroadcast } from './roomBroadcast.js'
import type { CombatRoundNotifierDeps } from './combatRoundNotifier.js'

/**
 * 라운드 통지기 단위 테스트 공용 하네스(test-only) — `combatRoundNotifier.test.ts`의 픽스처를 파일 크기 관리를
 * 위해 옮겼다(동작 동일). 실물 라이브·전투 레지스트리와 presence 방송기, 전송 spy 하나로 통지기 deps를 만든다.
 */

export const FIGHT_ROOM = 50
/** 라운드 처리 시점 틱(`deps.now`) — `character:stats` 유효 최대치 판정 기준. */
export const NOW = 5000
export const NAMES: Record<string, string> = {
  t1: '표적',
  c1: '반격자',
  x1: '기여자',
  o1: '구경꾼',
  r1: '부활방손님',
}

export function makeOutcome(overrides: Partial<AttackOutcome> = {}): AttackOutcome {
  return {
    hit: true,
    damage: 5,
    critical: false,
    fumble: false,
    died: false,
    specialAttack: null,
    droppedWeapon: null,
    messageInputs: { attacks: [] },
    ...overrides,
  }
}

export function makeState(
  characterId: string,
  hpCurrent: number,
  mpCurrent: number,
): PlayerCombatState {
  return {
    characterId,
    hpCurrent,
    mpCurrent,
    level: 7,
    class: 4,
    effectiveStrength: 16,
    effectiveIntelligence: 10,
    piety: 0,
    armor: 5,
    thaco: 18,
    dexterity: 18,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    flags: '0'.repeat(16),
    alignment: 1,
    weapon: null,
    nextAttackAt: 0,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
  }
}

/** 통지기 deps — 테스트가 spy로 조작·관측하는 필드만 Mock 타입으로 좁힌다. */
interface NotifierTestDeps extends CombatRoundNotifierDeps {
  readonly sendToCharacter: Mock<(to: string, event: ServerEvent) => void>
  readonly markCharacterDirty: Mock<MarkCharacterDirty>
  readonly grantStatuses: Mock<(report: CombatRoundReport) => void>
  readonly now: Mock<() => number>
}

export interface NotifierHarness {
  readonly deps: NotifierTestDeps
  readonly liveRegistry: LiveCharacterRegistry
  readonly combatRegistry: CombatRegistry
  readonly sent: Array<{ to: string; event: ServerEvent }>
  readonly logger: { readonly warn: Mock; readonly error: Mock }
  /** 이번 tick 경험치 수령자 — 테스트가 `ids`를 직접 채운다. */
  readonly awarded: { ids: Set<string> }
  readonly hidden: Set<string>
  /** 라이브 문서와 전투상태를 함께 등록한다. */
  place(id: string, doc: { hp: number; mp: number; exp?: number; room?: number }): void
  /** 전송 순서 `type>수신자` 목록. */
  order(): string[]
}

export function setup(rooms: readonly RoomNode[]): NotifierHarness {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    sent.push({ to, event })
  })
  const logger = { warn: vi.fn(), error: vi.fn() }
  const resolveCharacterName = (id: string): string | undefined => NAMES[id]
  const roomsById = new Map(rooms.map((room) => [room.roomId, room]))
  const awarded = { ids: new Set<string>() }
  // 숨은(PHIDDN) 점유자 — 테스트가 직접 채운다. 방 뷰 생산자(4·5단계)가 관찰자 기준으로 뺀다.
  const hidden = new Set<string>()
  // presence 방송기와 통지기가 같은 방 송신기 인스턴스를 공유한다(wiring과 같은 조립).
  const sendToRoom = createRoomBroadcast({
    sendToCharacter: (to, event) => sendToCharacter(to, event),
    logger,
  })
  const deps: NotifierTestDeps = {
    liveRegistry,
    combatRegistry,
    markCharacterDirty: vi.fn<MarkCharacterDirty>(),
    sendToCharacter,
    resolveRoomById: (roomId: number) => roomsById.get(roomId),
    ...makeRoomViewSources(),
    resolveCharacterName,
    resolveActorFlags: (id: string) => (hidden.has(id) ? HIDDEN_FLAGS : ''),
    sendToRoom,
    presence: createPresenceBroadcaster({
      resolveCharacterName,
      resolveActorFlags: () => '',
      sendToRoom,
      logger,
    }),
    awardedPlayerIds: () => awarded.ids,
    takeKillQuests: () => [],
    grantStatuses: vi.fn<(report: CombatRoundReport) => void>(),
    now: vi.fn(() => NOW),
    logger,
  }
  const place: NotifierHarness['place'] = (id, doc) => {
    liveRegistry.register({
      character: makeCharacter({
        _id: id,
        name: NAMES[id],
        hpCurrent: doc.hp,
        mpCurrent: doc.mp,
        experience: doc.exp ?? 0,
        currentRoom: doc.room ?? FIGHT_ROOM,
      }),
      inventory: [],
    })
  }
  const order = () => sent.map(({ to, event }) => `${event.type}>${to}`)
  return { deps, liveRegistry, combatRegistry, sent, logger, awarded, hidden, place, order }
}

export function fightRoom(...occupants: string[]): RoomNode {
  return makeRoom({ roomId: FIGHT_ROOM, occupants: new Set(occupants) })
}

export function reviveRoom(...occupants: string[]): RoomNode {
  return makeRoom({ roomId: DEFAULT_REVIVE_ROOM, name: '부활의 방', occupants: new Set(occupants) })
}

export function makeReport(
  room: RoomNode,
  overrides: Partial<CombatRoundReport> = {},
): CombatRoundReport {
  return {
    creature: makeCreature('m1', '고블린'),
    room,
    targetId: 't1',
    incoming: { kind: 'melee', outcome: makeOutcome({ damage: 20 }) },
    counters: [],
    monsterDied: false,
    playerDeaths: [],
    expDrained: null,
    statsBefore: new Map([['t1', { hpCurrent: 50, mpCurrent: 10 }]]),
    ...overrides,
  }
}
