import { expect, vi } from 'vitest'
import { SPELL_NO, type Character, type ClientCommand, type ServerEvent } from 'shared'
import { SUB_DM } from '../combat/constants.js'
import { createFakeFamilyStore, makeFamily } from '../family/fakeFamilyStore.testutil.js'
import type { FamilyStore } from '../family/familyStore.js'
import type { FamilyWar, WarStatus } from '../family/familyWar.js'
import { knownSpells } from './castFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import {
  ARENA,
  REVIVE,
  START_TICK,
  player,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'

/**
 * 패거리 전쟁의 효과 테스트 공용(family-war 스펙 §3.3) — 세 패거리의 선한 사람들을 boot 순서 하네스에 들이고,
 * 프로덕션 조립의 레지스트리로 명령을 보낸다. 굴림을 고정하는 `vi.mock`은 테스트 파일마다 둔다.
 */

const OWN = makeFamily({ id: 1, name: '낭인', bossName: '가람' })
const ENEMY = makeFamily({ id: 2, name: '사악', bossName: '나래' })
const THIRD = makeFamily({ id: 3, name: '회용', bossName: '다솜' })

/** `boss`, `foeBoss`는 전쟁 중인 두 패거리의 두목이고, `quiet`은 다른 방에서 잡담듣기를 껐다. */
export const PEOPLE = {
  boss: { name: '가람', family: { id: 1 } },
  mate: { name: '마루', family: { id: 1 } },
  foeBoss: { name: '나래', family: { id: 2 } },
  foe: { name: '노을', family: { id: 2 } },
  third: { name: '다솜', family: { id: 3 } },
  quiet: { name: '고요', noBroadcast: true, currentRoom: REVIVE },
} as const satisfies Record<string, Partial<Character> & { readonly name: string }>
export type PersonId = keyof typeof PEOPLE
export const EVERYONE = Object.keys(PEOPLE) as PersonId[]

export const AT_WAR: WarStatus = { kind: 'war', accepter: ENEMY, challenger: OWN }
export const DECLARED: WarStatus = { kind: 'declared', challenger: OWN, target: ENEMY }
export const PEACE: WarStatus = { kind: 'none' }

export interface WarWorldOptions extends Partial<Omit<HarnessOptions, 'seeds' | 'familyStore'>> {
  readonly status?: WarStatus
  /** 사람마다 덮어쓸 문서 필드. */
  readonly docs?: Partial<Record<PersonId, Partial<Character>>>
  /** 접속 뒤 소속을 아직 확인하지 못한 사람. */
  readonly unverified?: PersonId
}

export interface WarWorld extends LiveWorldHarness {
  readonly store: FamilyStore
  readonly war: FamilyWar
  /** 굴림을 싣고 명령을 보낸다. 굴림을 남기거나 모자라면 실패한다. */
  run(actor: PersonId, command: ClientCommand, rolls?: readonly number[]): readonly ServerEvent[]
  /** 모두가 받은 이벤트에서 전 서버 공지만 보낸 순서로 모은다. */
  notices(): readonly { readonly to: string; readonly notice: Notice }[]
}

export type Notice = Extract<ServerEvent, { type: 'chat:notice' }>['notice']

/** 공격 주문을 쓰는 사람의 문서 필드 — 이 직업은 주문 실패를 굴리지 않는다. */
export const CASTER = {
  class: SUB_DM,
  mpCurrent: 60,
  spells: knownSpells(SPELL_NO.SHURTS),
} satisfies Partial<Character>

const doc = (id: PersonId, over: Partial<Character> = {}): Character =>
  player(id, PEOPLE[id].name, ARENA, {
    lastSeenTick: START_TICK,
    ...PEOPLE[id],
    ...over,
  })

/** 모두를 들이고 상태를 정한 뒤 송신 기록을 비운다. */
export async function enterWarWorld(
  harness: (options: HarnessOptions) => LiveWorldHarness,
  { status = AT_WAR, docs = {}, unverified, ...options }: WarWorldOptions = {},
): Promise<WarWorld> {
  const { store } = createFakeFamilyStore({ families: [OWN, ENEMY, THIRD] })
  await store.listFamilies()
  const h = harness({
    ...options,
    familyStore: store,
    seeds: EVERYONE.map((id) => doc(id, docs[id])),
  })
  for (const id of EVERYONE) await h.enter(id)
  // 조립이 끝난 뒤에 바꾼다 — 판정이 조립 때의 값을 쓰면 여기서 드러난다.
  store.war.change(status)
  if (unverified !== undefined) store.tracker.markUnverified(unverified)
  h.clearSent()

  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  return {
    ...h,
    store,
    war: store.war,
    run(actor, command, rolls = []) {
      combatRngScript.load(rolls)
      const result = dispatch(
        registry,
        command,
        { accountId: `acct-${actor}`, characterId: actor },
        createPermissivePermissionAdapter(),
      )
      expect(result.outcome).toBe('handled')
      expect(combatRngScript.remaining()).toBe(0)
      return result.events
    },
    notices: () =>
      h
        .allSent()
        .flatMap(([to, event]) =>
          event.type === 'chat:notice' ? [{ to, notice: event.notice }] : [],
        ),
  }
}

export const attack = (target: PersonId): ClientCommand => ({
  type: 'combat:attack',
  target: PEOPLE[target].name,
})
