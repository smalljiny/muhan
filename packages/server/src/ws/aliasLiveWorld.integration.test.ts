import { describe, it, expect, vi } from 'vitest'
import type { WebSocket } from 'ws'
import {
  PROTOCOL_VERSION,
  characterSchema,
  serverEventSchema,
  type AliasEntry,
  type ServerEvent,
} from 'shared'
import { loadWorldGraph } from '../world/worldGraph.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { InMemorySessionAuthAdapter } from '../auth/inMemorySessionAuthAdapter.js'
import type { LiveWorldWiringBundle } from './liveWorldWiring.js'
import {
  collectEvents,
  liveAccount,
  shutdownApp,
  useLiveWorldTestEnv,
  type LiveAccount,
  type MultiAccountApp,
} from './multiAccountLiveWorld.testutil.js'
import { buildSeededApp, injectAuthedWS, waitFor } from './wsTestClient.testutil.js'
import {
  UP_DMG_ACCOUNT_ID,
  UP_DMG_CHARACTER_ID,
  buildUpDmgHarness,
  seedUpDmgCharacter,
  type UpDmgLiveWorldHarness,
} from './upDmgLiveWorld.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 줄임말 라이브 월드 통합(command-aliases Story 4 T4.4, 스펙 §3.6·§3.7, OQ1·D14·D20).
 *
 * - 실소켓: `buildApp({ liveWorldDeps })` → injectWS → plugin 프레임 큐 → 세션 FSM → 라우터 `deps.options` 블록 →
 *   줄임말 핸들러를 지난다. 다계정 하네스(`multiAccountLiveWorld.testutil.ts`)의 계정·수집·환경 유틸을 쓰고,
 *   `markDirty` 스냅샷을 관찰하려고 같은 조립을 이 파일에서 묶음을 드러낸 채 만든다.
 *   OQ1 — `session:entered`·`session:resumed` 프레임을 받는 리스너 안에서 곧바로 `alias:list{sync}`를 보낸다
 *   (`character:stats`를 기다리지 않는다). 응답은 프레임 큐 순서상 진입 뷰의 `character:stats` 뒤에 온다.
 * - 영속: 잠력격발 하네스(`buildUpDmgHarness`)의 실 `createLiveWorldWiring`을 plugin과 같은
 *   `buildGameCommandDeps`로 라우터에 잇고 `dispatch`한다. 재접속은 세션 종료 → `flush()` → `enter`다.
 *
 * 고정 대기 없음: 소켓 쪽은 도착 이벤트를 조건으로 `waitFor`(폴링)하고, 영속 쪽은 동기 dispatch다.
 */

const SEED_ALIASES: AliasEntry[] = [{ name: 'ㄱ', body: '북' }]
const DEFINED: AliasEntry = { name: 'ㅂ', body: '$1 버려' }

/**
 * 다계정 하네스와 같은 조립 — 묶음의 `markDirty`를 함께 돌려준다. `findById`는 실제 저장소처럼 읽을 때
 * 문서를 `characterSchema`로 검증한다.
 */
function makeAliasApp(accounts: readonly LiveAccount[]) {
  const byId = new Map(accounts.map((a) => [a.character._id, a.character]))
  const markDirty = vi.fn<LiveWorldWiringBundle['markDirty']>()
  const bundle: LiveWorldWiringBundle = {
    worldGraph: loadWorldGraph(),
    liveRegistry: createLiveCharacterRegistry(),
    characterRepo: {
      findById: (id) =>
        Promise.resolve(byId.get(id) ?? null).then((doc) => doc && characterSchema.parse(doc)),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: new Map(),
    alloc: createInstanceIdAllocator(),
    markDirty,
    markDirtyRelocating: vi.fn(),
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now: () => 0,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    logger: { warn: vi.fn(), error: vi.fn() },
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
  const app: MultiAccountApp = buildSeededApp({ liveWorldDeps: bundle, sessionAuth })
  return { app, markDirty }
}

/**
 * 계정 쿠키로 접속해 캐릭터를 고르고, `session:entered`·`session:resumed`를 받는 리스너 안에서 곧바로
 * `alias:list{purpose:'sync'}`를 보낸다. 그 응답 `alias:table`이 도착할 때까지 기다린다.
 */
async function enterAndSync(
  app: MultiAccountApp,
  a: LiveAccount,
): Promise<{ ws: WebSocket; events: ServerEvent[] }> {
  const ws = await injectAuthedWS(app, { cookie: a.cookie })
  const events = collectEvents(ws)
  ws.on('message', (data: unknown) => {
    const event = serverEventSchema.parse(JSON.parse(String(data)))
    if (event.type === 'system:hello') {
      ws.send(JSON.stringify({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION }))
    } else if (event.type === 'session:characterList') {
      ws.send(JSON.stringify({ type: 'session:selectCharacter', characterId: a.character._id }))
    } else if (event.type === 'session:entered' || event.type === 'session:resumed') {
      ws.send(JSON.stringify({ type: 'alias:list', purpose: 'sync', id: 'sync-1' }))
    }
  })
  await waitFor(() => events.some((e) => e.type === 'alias:table'))
  return { ws, events }
}

/** 지금까지 받은 이벤트 수를 넘는 새 `alias:table`을 기다려 돌려준다. */
async function nextTable(events: ServerEvent[], from: number): Promise<ServerEvent> {
  await waitFor(() => events.slice(from).some((e) => e.type === 'alias:table'))
  const table = events.slice(from).find((e) => e.type === 'alias:table')
  if (table === undefined) throw new Error('alias:table 없음')
  return table
}

describe('줄임말 실소켓 — 진입 동기화와 정의(OQ1)', () => {
  useLiveWorldTestEnv()

  it('session:entered 직후 보낸 sync가 character:stats 뒤에 표를 돌려주고, 정의가 표와 스냅샷에 실린다', async () => {
    const acc = liveAccount('alias-a', '가람', { aliases: SEED_ALIASES })
    const { app, markDirty } = makeAliasApp([acc])
    await app.ready()

    const { ws, events } = await enterAndSync(app, acc)

    const types = events.map((e) => e.type)
    const statsAt = types.indexOf('character:stats')
    const tableAt = types.indexOf('alias:table')
    expect(types.indexOf('session:entered')).toBeGreaterThanOrEqual(0)
    expect(statsAt).toBeGreaterThan(types.indexOf('session:entered'))
    expect(tableAt).toBeGreaterThan(statsAt)
    expect(events[tableAt]).toEqual({ type: 'alias:table', reason: 'sync', entries: SEED_ALIASES })
    // 명령 상태 전이 뒤에 처리됐다 — 상태 거부 오류가 없다.
    expect(events.filter((e) => e.type === 'error')).toEqual([])

    markDirty.mockClear()
    const from = events.length
    ws.send(JSON.stringify({ type: 'alias:define', ...DEFINED, id: 'd1' }))
    const table = await nextTable(events, from)

    const expected = [...SEED_ALIASES, DEFINED]
    expect(table).toEqual({ type: 'alias:table', reason: 'set', entries: expected })
    expect(markDirty).toHaveBeenCalledTimes(1)
    expect(markDirty).toHaveBeenCalledWith(
      'characters',
      acc.character._id,
      expect.objectContaining({ _id: acc.character._id, aliases: expected }),
    )

    await shutdownApp(app, [ws])
  })

  it('유예 안 재연결은 session:resumed 직후 sync로 두 항목 표를 돌려준다', async () => {
    const acc = liveAccount('alias-b', '나래', { aliases: SEED_ALIASES })
    const { app } = makeAliasApp([acc])
    await app.ready()
    const first = await enterAndSync(app, acc)
    const from = first.events.length
    first.ws.send(JSON.stringify({ type: 'alias:define', ...DEFINED, id: 'd2' }))
    await nextTable(first.events, from)

    first.ws.terminate()
    await waitFor(() => app.wsSessionRegistry.get(acc.character._id)?.link === 'link-dead')
    const second = await enterAndSync(app, acc)

    const types = second.events.map((e) => e.type)
    expect(types).toContain('session:resumed')
    expect(types.indexOf('alias:table')).toBeGreaterThan(types.indexOf('session:resumed'))
    expect(second.events.find((e) => e.type === 'alias:table')).toEqual({
      type: 'alias:table',
      reason: 'sync',
      entries: [...SEED_ALIASES, DEFINED],
    })

    await shutdownApp(app, [second.ws])
  })

  it('본문에 금지 문자가 든 줄임말이 저장된 캐릭터가 접속해 표를 받고 그 항목을 지운다', async () => {
    const stored: AliasEntry[] = [{ name: 'ㅁ', body: '공\u0007\u202E\u200B격' }, ...SEED_ALIASES]
    // 픽스처도 스키마를 거치므로 저장된 값은 그 뒤에 얹는다 — 검증은 접속할 때의 findById가 한다.
    const base = liveAccount('alias-c', '다솜')
    const acc: LiveAccount = { ...base, character: { ...base.character, aliases: stored } }
    const { app, markDirty } = makeAliasApp([acc])
    await app.ready()

    const { ws, events } = await enterAndSync(app, acc)
    expect(events.find((e) => e.type === 'alias:table')).toEqual({
      type: 'alias:table',
      reason: 'sync',
      entries: stored,
    })

    markDirty.mockClear()
    const from = events.length
    ws.send(JSON.stringify({ type: 'alias:delete', name: 'ㅁ', id: 'x1' }))
    expect(await nextTable(events, from)).toEqual({
      type: 'alias:table',
      reason: 'deleted',
      entries: SEED_ALIASES,
    })
    expect(markDirty).toHaveBeenCalledWith(
      'characters',
      acc.character._id,
      expect.objectContaining({ aliases: SEED_ALIASES }),
    )

    await shutdownApp(app, [ws])
  })
})

describe('줄임말 영속 — write-behind 확정 뒤 재접속(D14)', () => {
  const ID = UP_DMG_CHARACTER_ID

  function registryFor(h: UpDmgLiveWorldHarness) {
    const registry = createCommandRegistry(
      createNoopChannelAdapter({ info: vi.fn() }),
      buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
    )
    return (command: unknown): ServerEvent[] => {
      const result = dispatch(
        registry,
        command,
        { accountId: UP_DMG_ACCOUNT_ID, characterId: ID },
        createPermissivePermissionAdapter(),
      )
      expect(result.outcome, JSON.stringify(result.events)).toBe('handled')
      for (const event of result.events) serverEventSchema.parse(event)
      return [...result.events]
    }
  }

  /** 세션을 끝내고 마지막 마킹 스냅샷을 저장 문서로 확정한 뒤 다시 진입한다. */
  async function reenter(h: UpDmgLiveWorldHarness, tick: number): Promise<void> {
    h.wiring.lifecyclePort.onSessionEnd({
      accountId: UP_DMG_ACCOUNT_ID,
      characterId: ID,
      reason: 'graceExpired',
    })
    expect(h.bundle.liveRegistry.get(ID)).toBeUndefined()
    h.flush()
    h.clearEntryEvents()
    await h.enter({ hydrateTick: tick })
  }

  it('정의한 표가 재접속 뒤 sync로 돌아오고, 모두 지우면 재접속 뒤 라이브 문서 aliases가 []다', async () => {
    const h = buildUpDmgHarness(seedUpDmgCharacter())
    await h.enter({ hydrateTick: 100 })
    const run = registryFor(h)
    expect(h.live().aliases).toBeUndefined()

    run({ type: 'alias:define', name: 'ㄱ', body: '북', id: 'p1' })
    run({ type: 'alias:define', ...DEFINED, id: 'p2' })
    const table = [{ name: 'ㄱ', body: '북' }, DEFINED]
    expect(h.markedCharacters().at(-1)?.aliases).toEqual(table)

    await reenter(h, 200)
    expect(run({ type: 'alias:list', purpose: 'sync', id: 'p3' })).toEqual([
      { type: 'alias:table', reason: 'sync', entries: table },
    ])

    run({ type: 'alias:delete', name: 'ㄱ', id: 'p4' })
    expect(run({ type: 'alias:delete', name: 'ㅂ', id: 'p5' })).toEqual([
      { type: 'alias:table', reason: 'deleted', entries: [] },
    ])

    await reenter(h, 300)
    expect(h.live().aliases).toEqual([])
    expect(run({ type: 'alias:list', purpose: 'show', id: 'p6' })).toEqual([
      { type: 'alias:table', reason: 'list', entries: [] },
    ])
  })
})
