import type { WebSocket } from 'ws'
import type { RoomNode, ServerEvent } from 'shared'
import {
  enterAs,
  makeMultiAccountApp,
  shutdownApp,
  type LiveAccount,
} from './multiAccountLiveWorld.testutil.js'
import { waitFor } from './wsTestClient.testutil.js'

/**
 * 싸움 상태 통합 하네스 — 테스트가 준 방과 계정을 실제 plugin에 싣고 소켓 여럿으로 관통한다. 저장소만 가짜이고, 월드
 * 시계는 테스트가 `now`로 정한다.
 */

/** 게임에 들어온 소켓 하나와 그 소켓이 받은 모든 프레임. */
export interface CombatStateClient {
  readonly ws: WebSocket
  readonly events: readonly ServerEvent[]
}

interface CombatStateWorldOptions {
  readonly rooms: readonly RoomNode[]
  readonly accounts: readonly LiveAccount[]
  /** 월드의 절대 틱. 읽을 때마다 부른다. */
  readonly now: () => number
}

export async function createCombatStateWorld({ rooms, accounts, now }: CombatStateWorldOptions) {
  const worldGraph = new Map(rooms.map((room) => [room.roomId, room]))
  const { app } = makeMultiAccountApp(accounts, { worldGraph, now })
  await app.ready()
  const sockets: WebSocket[] = []

  return {
    /** 새 소켓으로 게임에 들어온다. 유예 중이면 이어진다. */
    async enter(account: LiveAccount): Promise<CombatStateClient> {
      const client = await enterAs(app, account)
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

/** 받은 `combat:state` 전부, 받은 차례대로. */
export const combatStatesOf = ({ events }: CombatStateClient) =>
  events.filter((e) => e.type === 'combat:state')
