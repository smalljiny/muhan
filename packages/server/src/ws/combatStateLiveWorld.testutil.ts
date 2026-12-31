import { vi, type Mock } from 'vitest'
import type { WebSocket } from 'ws'
import type { ClientCommand, RoomNode, ServerEvent } from 'shared'
import { createCombatStateBinding } from '../world/combatStateBinding.js'
import { createCombatTickBinding } from '../world/combatTickBinding.js'
import { createCreatureRemovedBinding } from '../world/creatureRemovedBinding.js'
import { createGameTime } from '../world/gameTime.js'
import { createHealthPulseBinding } from '../world/healthPulseBinding.js'
import { createPlayTimeBinding } from '../world/playTimeBinding.js'
import { registerWorldSlots } from '../world/registerWorldSlots.js'
import { createRoomChangedBinding } from '../world/roomChangedBinding.js'
import { createUpDmgExpiryBinding } from '../world/upDmgExpiryBinding.js'
import { createCreatureWanderedBinding } from '../world/wanderNoticeBinding.js'
import { WorldClock } from '../world/worldClock.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import { FakeClock } from '../util/clock.testutil.js'
import type { LiveWorldWiringBundle } from './liveWorldWiringBundle.js'
import {
  enterAs,
  makeMultiAccountApp,
  shutdownApp,
  type LiveAccount,
} from './multiAccountLiveWorld.testutil.js'
import { waitFor } from './wsTestClient.testutil.js'

/**
 * 싸움 상태 통합 하네스 — 테스트가 준 방과 계정을 실제 plugin에 싣고 소켓 여럿으로 관통한다. 저장소만 가짜이고, 월드
 * 틱은 부팅처럼 이은 슬롯을 테스트가 손으로 돌린다.
 */

/** 게임에 들어온 소켓 하나와 그 소켓이 받은 모든 프레임. */
export interface CombatStateClient {
  readonly ws: WebSocket
  readonly events: readonly ServerEvent[]
}

interface CombatStateWorldOptions {
  readonly rooms: readonly RoomNode[]
  readonly accounts: readonly LiveAccount[]
}

/** 부팅(`index.ts`)의 차례로 이은 월드 틱. 시계만 가짜이고, 묶음에 실을 조각을 함께 돌려준다. */
function createManualWorldTick(
  worldGraph: LiveWorldWiringBundle['worldGraph'],
  logger: LiveWorldWiringBundle['logger'],
) {
  const upDmgExpiry = createUpDmgExpiryBinding()
  const combatTick = createCombatTickBinding()
  const creatureRemoved = createCreatureRemovedBinding()
  const creatureWandered = createCreatureWanderedBinding()
  const roomChanged = createRoomChangedBinding()
  const healthPulse = createHealthPulseBinding()
  const playTime = createPlayTimeBinding()
  const combatState = createCombatStateBinding()
  const gameTime = createGameTime()

  const interval = new FakeClock()
  let clock = new WorldClock({ clock: interval, logger })
  const now = () => clock.currentTick()
  const runtime = createWorldRuntime(worldGraph, {
    now,
    templates: new Map(),
    events: [],
    onCombatTick: combatTick.onCombatTick,
    onCreatureRemoved: creatureRemoved.onCreatureRemoved,
    onCreatureWandered: creatureWandered.onCreatureWandered,
    onRoomChanged: roomChanged.onRoomChanged,
  })
  const start = () => {
    registerWorldSlots(clock, {
      gameTime: gameTime.slot,
      upDmgExpiry: upDmgExpiry.slot,
      runtime: runtime.slots,
      healthPulse: healthPulse.slot,
      playTime: playTime.slot,
      combatState: combatState.slot,
    })
    clock.start()
  }
  start()

  const overrides: Partial<LiveWorldWiringBundle> = {
    worldGraph,
    logger,
    now,
    spawnTemplates: runtime.templates,
    alloc: runtime.alloc,
    onRoomEntered: runtime.onRoomEntered,
    onRoomLeft: runtime.onRoomLeft,
    bindUpDmgExpiry: (handler) => upDmgExpiry.bind(handler),
    bindCombatTick: (handler) => combatTick.bind(handler),
    bindCreatureRemoved: (handler) => creatureRemoved.bind(handler),
    bindCreatureWandered: (handler) => creatureWandered.bind(handler),
    bindRoomChanged: (handler) => roomChanged.bind(handler),
    bindHealthPulse: (handler) => healthPulse.bind(handler),
    bindPlayTime: (handler) => playTime.bind(handler),
    bindCombatState: (handler) => combatState.bind(handler),
  }
  return {
    overrides,
    tick: () => interval.tick(1),
    skipTo: (tick: number) => {
      clock.stop()
      clock = new WorldClock({ clock: interval, logger, initialTick: tick })
      start()
    },
  }
}

export async function createCombatStateWorld({ rooms, accounts }: CombatStateWorldOptions) {
  const worldGraph = new Map(rooms.map((room) => [room.roomId, room]))
  const logError: Mock = vi.fn()
  const logger = { warn: vi.fn(), error: logError }
  const { overrides, tick, skipTo } = createManualWorldTick(worldGraph, logger)
  const { app } = makeMultiAccountApp(accounts, overrides)
  await app.ready()
  const sockets: WebSocket[] = []

  return {
    /** 라이브 월드와 월드 시계의 error 로그. */
    logError,
    /** 1초 월드 틱을 한 번 돌린다. */
    tick,
    /** 슬롯을 돌리지 않고 월드의 절대 틱만 옮긴다. */
    skipTo,
    /** 새 소켓으로 게임에 들어온다. 유예 중이면 이어진다. `lastFrame`까지 받고 돌려준다. */
    async enter(account: LiveAccount, lastFrame?: ServerEvent['type']): Promise<CombatStateClient> {
      const client = await enterAs(app, account, lastFrame)
      sockets.push(client.ws)
      return client
    },
    /** 소켓을 끊고 서버가 재접속 유예에 들 때까지 기다린다. */
    async drop(account: LiveAccount, client: CombatStateClient): Promise<void> {
      client.ws.terminate()
      await waitFor(() => app.wsSessionRegistry.get(account.character._id)?.link === 'link-dead')
    },
    close: () => shutdownApp(app, sockets),
  }
}

/** echo의 응답을 받을 때까지 기다린다. 그 앞에 처리한 명령의 프레임은 모두 와 있다. */
export async function settle({ ws, events }: CombatStateClient): Promise<void> {
  const echoes = () => events.filter((e) => e.type === 'debug:echo:result').length
  const before = echoes()
  ws.send(JSON.stringify({ type: 'debug:echo', text: '표지' }))
  await waitFor(() => echoes() > before)
}

/** `act`부터 그 뒤의 echo까지 받은 프레임. echo의 처리 끝에서 하는 싸움 상태 검사의 결과는 들지 않는다. */
export async function during(
  client: CombatStateClient,
  act: () => void,
): Promise<readonly ServerEvent[]> {
  const from = client.events.length
  act()
  await settle(client)
  const received = client.events.slice(from)
  return received.slice(
    0,
    received.findIndex((e) => e.type === 'debug:echo:result'),
  )
}

/** 명령 하나를 보내고 그 처리로 받은 프레임을 모두 돌려준다. */
export function run(
  client: CombatStateClient,
  command: ClientCommand,
): Promise<readonly ServerEvent[]> {
  return during(client, () => client.ws.send(JSON.stringify(command)))
}

/** 받은 `combat:state` 전부, 받은 차례대로. */
export const combatStatesOf = ({ events }: CombatStateClient) =>
  events.filter((e) => e.type === 'combat:state')
