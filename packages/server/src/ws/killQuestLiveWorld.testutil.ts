import { expect, vi } from 'vitest'
import type { Character, ClientCommand, ObjectInstance, ServerEvent } from 'shared'
import { QUEST_EXP } from '../quest/questExp.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import {
  ARENA,
  START_TICK,
  monster,
  player,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 처치 임무 알림 라이브 통합 테스트의 공용 장면(test-only, monster-kill-quests 스펙 §3.4·§3.7).
 *
 * 셋이 한 방에 있다. A는 죽이는 사람, B는 먼저 피해를 준 사람, C는 싸우지 않는 구경꾼이다. 받을 사람은 적
 * 목록에서 가장 뒤에 있는 기여자라 `enemies` 순서가 A와 B 중 누가 받을지를 정한다. 몬스터는 남은 체력이
 * 1이라 어떤 피해로도 죽는다.
 */

export const A = 'char-a'
export const B = 'char-b'
export const C = 'char-c'
/** 지룡 라작의 임무 번호. */
export const QUEST = 13
export const REWARD = QUEST_EXP[QUEST - 1] ?? 0
/** 이름이 서로 겹치지 않는 두 몬스터 — 두 번째는 되풀이 처치에 쓴다. */
export const FIRST = { instanceId: `${ARENA}:c0`, name: '라작' } as const
export const SECOND = { instanceId: `${ARENA}:c1`, name: '타타르' } as const

export interface SceneOptions {
  readonly questnum?: number
  readonly enemies: readonly string[]
  readonly actor?: Partial<Character>
  readonly inventory?: readonly ObjectInstance[]
}

/** 세 사람이 들어온 장면. B는 두 몬스터 모두에게 피해 1을 이미 줬다. */
export async function enterScene(
  harness: (options: HarnessOptions) => LiveWorldHarness,
  options: SceneOptions,
): Promise<LiveWorldHarness> {
  const { questnum = QUEST, enemies, actor = {}, inventory = [] } = options
  const h = harness({
    arenaCreatures: [FIRST, SECOND].map(({ instanceId, name }) =>
      monster(instanceId, name, {
        questnum,
        hpmax: 2,
        hpcur: 1,
        enemies: [...enemies],
      }),
    ),
    seeds: [
      player(A, '갑돌', ARENA, { lastSeenTick: START_TICK, ...actor }),
      player(B, '을순', ARENA, { lastSeenTick: START_TICK }),
      player(C, '병태', ARENA, { lastSeenTick: START_TICK }),
    ],
    inventories: { [A]: inventory },
  })
  for (const id of [A, B, C]) await h.enter(id)
  for (const { instanceId } of [FIRST, SECOND]) {
    h.wiring.attackDeps.ledgers.for(instanceId).set(B, 1)
  }
  h.clearSent()
  return h
}

/** A를 지금부터 숨긴다 — 기습은 숨어 있어야 명중한다. */
export function hideA(h: LiveWorldHarness): void {
  const live = h.liveRegistry.get(A)
  if (live === undefined) throw new Error('A 라이브 엔트리 없음')
  h.liveRegistry.register({
    ...live,
    character: { ...live.character, hidden: { until: h.now() + 30 } },
  })
}

/** plugin과 같은 명령 묶음으로 A의 명령을 보내고 응답을 돌려준다. */
export function sendAsA(h: LiveWorldHarness, command: ClientCommand): readonly ServerEvent[] {
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  const result = dispatch(
    registry,
    command,
    { accountId: `acct-${A}`, characterId: A },
    createPermissivePermissionAdapter(),
  )
  expect(result.outcome, JSON.stringify(result)).toBe('handled')
  return result.events
}

/** 이동 알림을 뺀, 한 사람이 전송으로 받은 이벤트의 종류. */
export function sentTypes(h: LiveWorldHarness, characterId: string): string[] {
  return typesOf(h.eventsFor(characterId)).filter((type) => type !== 'world:presence')
}

export const typesOf = (events: readonly ServerEvent[]): string[] => events.map((e) => e.type)

/** 임무 이벤트만 고른다. */
export const questEvents = (events: readonly ServerEvent[]): ServerEvent[] =>
  events.filter((e) => e.type === 'quest:completed' || e.type === 'quest:alreadyCompleted')

/** 전송으로 나간 모든 임무 이벤트의 `[받은 사람, 이벤트]`. */
export const sentQuests = (h: LiveWorldHarness): Array<readonly [string, ServerEvent]> =>
  h.allSent().filter(([, event]) => questEvents([event]).length > 0)

export const COMPLETED: ServerEvent = {
  type: 'quest:completed',
  source: 'kill',
  experience: REWARD,
}
export const ALREADY: ServerEvent = { type: 'quest:alreadyCompleted' }

/** 마지막으로 저장된 문서의 경험치. */
export function savedExperience(h: LiveWorldHarness, characterId: string): number {
  const saved = h.lastSaved(characterId)
  if (saved === undefined) throw new Error(`저장된 문서 없음: ${characterId}`)
  return saved.experience
}
