import { afterEach, beforeEach, vi } from 'vitest'
import type { WebSocket } from 'ws'
import { PROTOCOL_VERSION, serverEventSchema, type Character, type ServerEvent } from 'shared'
import { loadWorldGraph } from '../world/worldGraph.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { InMemorySessionAuthAdapter } from '../auth/inMemorySessionAuthAdapter.js'
import { resetConfigForTests } from '../config/env.js'
import type { LiveWorldWiringBundle } from './liveWorldWiring.js'
import {
  buildSeededApp,
  createMessageReader,
  DEFAULT_TEST_ORIGIN,
  injectAuthedWS,
  waitFor,
} from './wsTestClient.testutil.js'

/*
 * 다계정 라이브 월드 통합 하네스 — 실제 방 그래프(`loadWorldGraph()`)를 `buildApp({ liveWorldDeps })`(plugin 조립)에
 * 싣고, 계정마다 캐릭터 하나를 둔 소켓 여럿으로 관통한다(`pluginLiveWorld.test.ts` 하네스). `enterCommandState`는
 * 시드 캐릭터만 고르므로, 계정별 캐릭터를 고르는 진입 왕복은 `enterAs`가 맡는다. 시계는 기본이 고정 `now = 0`이다.
 * 외침(`yellLiveWorld`)·잡담(`globalChatLiveWorld`) 통합 테스트가 공유한다.
 */

/** 계정 하나 — 쿠키·계정 id·그 계정의 유일한 캐릭터. */
export interface LiveAccount {
  readonly cookie: string
  readonly accountId: string
  readonly character: Character
}

/** 캐릭터 id에서 쿠키·계정 id를 파생한 계정을 만든다. 캐릭터 필드는 `overrides`로 명시한다. */
export function liveAccount(
  characterId: string,
  name: string,
  overrides: Partial<Character> = {},
): LiveAccount {
  const accountId = `acct-${characterId}`
  return {
    cookie: `cookie-${characterId}`,
    accountId,
    character: makeCharacter({ _id: characterId, name, accountId, ...overrides }),
  }
}

/** 계정들의 캐릭터를 저장소·인증 어댑터에 시드한 앱을 만든다. 묶음의 일부는 `overrides`로 바꾼다. */
export function makeMultiAccountApp(
  accounts: readonly LiveAccount[],
  overrides: Partial<LiveWorldWiringBundle> = {},
) {
  const byId = new Map(accounts.map((a) => [a.character._id, a.character]))
  const bundle: LiveWorldWiringBundle = {
    worldGraph: overrides.worldGraph ?? loadWorldGraph(),
    liveRegistry: createLiveCharacterRegistry(),
    characterRepo: {
      findById: (id) => Promise.resolve(byId.get(id) ?? null),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: new Map(),
    alloc: createInstanceIdAllocator(),
    markDirty: vi.fn(),
    markDirtyRelocating: vi.fn(),
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now: () => 0,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    logger: { warn: vi.fn(), error: vi.fn() },
    ...overrides,
  }
  const sessionAuth = new InMemorySessionAuthAdapter({
    cookieToAccount: Object.fromEntries(accounts.map((a) => [a.cookie, a.accountId])),
    characters: Object.fromEntries(
      accounts.map((a) => [
        a.accountId,
        [
          {
            characterId: a.character._id,
            name: a.character.name,
            class: a.character.class,
            race: a.character.race,
            level: a.character.level,
          },
        ],
      ]),
    ),
  })
  return { app: buildSeededApp({ liveWorldDeps: bundle, sessionAuth }), graph: bundle.worldGraph }
}

export type MultiAccountApp = ReturnType<typeof makeMultiAccountApp>['app']

/** 소켓이 받은 모든 프레임을 모은다(진입 왕복 리더와 별개의 영구 리스너). */
export function collectEvents(ws: WebSocket): ServerEvent[] {
  const events: ServerEvent[] = []
  ws.on('message', (data: unknown) => {
    events.push(serverEventSchema.parse(JSON.parse(String(data))))
  })
  return events
}

/** 계정 쿠키로 소켓을 열고 그 계정의 캐릭터를 골라 command 상태까지 진입한다. `lastFrame`은 진입 뷰의 마지막 프레임이다. */
export async function enterAs(
  app: MultiAccountApp,
  a: LiveAccount,
  lastFrame: ServerEvent['type'] = 'combat:state',
): Promise<{ ws: WebSocket; events: ServerEvent[] }> {
  const ws = await injectAuthedWS(app, { cookie: a.cookie })
  const events = collectEvents(ws)
  const reader = createMessageReader(ws)
  await reader.next() // system:hello
  ws.send(JSON.stringify({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION }))
  await reader.next() // session:characterList
  ws.send(JSON.stringify({ type: 'session:selectCharacter', characterId: a.character._id }))
  await waitFor(() => events.some((e) => e.type === lastFrame))
  return { ws, events }
}

/** 소켓을 끊고 종료 수렴 뒤 앱을 닫는다. */
export async function shutdownApp(app: MultiAccountApp, sockets: readonly WebSocket[]) {
  for (const ws of sockets) ws.terminate()
  app.wsShutdown.markShuttingDown()
  app.wsShutdown.converge()
  await app.close()
}

/** 라이브 월드 앱이 읽는 환경 변수를 각 테스트 앞에 세우고 뒤에 되돌린다. describe 안에서 부른다. */
export function useLiveWorldTestEnv(): void {
  let savedEnv: NodeJS.ProcessEnv
  beforeEach(() => {
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '60000'
    resetConfigForTests()
  })
  afterEach(() => {
    process.env = savedEnv
    resetConfigForTests()
  })
}
