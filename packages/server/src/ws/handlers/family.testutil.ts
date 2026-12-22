import { expect, vi, type Mock } from 'vitest'
import { serverEventSchema, type Character, type ClientCommand, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import {
  createFakeFamilyStore,
  type FakeFamilyStoreOptions,
} from '../../family/fakeFamilyStore.testutil.js'
import type { FamilyMembership, FamilyMembershipStatus } from '../../repo/familyRepository.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { assembleFamilyDeps, type FamilyHandlerDeps } from '../familyDeps.js'
import { registerFamilyHandlers } from '../familyRegistration.js'
import type { HandlerRegistry } from '../router.js'
import { connectionOf, NOW, SELF, type Person, type Sent } from './follow.testutil.js'

/**
 * 패거리 핸들러 테스트 공용 하네스(test-only) — 메모리 저장소와 실 라이브 레지스트리·실 직렬 레인을 쓴다.
 * 묶음과 등록은 프로덕션 `assembleFamilyDeps`·`registerFamilyHandlers`다. 송신은 `sent`에, 저장 마킹은
 * `marks`에 순서대로 남는다.
 */

export const SELF_NAME = '무한도사'
/** 저장소 쓰기에 실리는 벽시계 시각. */
export const NOW_DATE = new Date(Date.UTC(2026, 11, 23))
/** 실명(PBLIND) 상태인 캐릭터 조각. */
export const BLINDED = { statusEffects: { blind: { until: NOW + 100 } } }

/** 소속 행. `day`가 작을수록 먼저 들어왔다. */
export function membershipOf(
  characterId: string,
  status: FamilyMembershipStatus = 'member',
  familyId = 1,
  day = 1,
): FamilyMembership {
  return { characterId, familyId, status, since: new Date(Date.UTC(2026, 0, day)) }
}

export interface FamilySetupOptions extends FakeFamilyStoreOptions {
  /** 행위자 덮어쓰기. `null`이면 라이브에 등록하지 않는다. */
  readonly self?: Omit<Partial<Person>, '_id'> | null
  readonly others?: readonly Person[]
  /** 라이브에 있지만 연결이 끊긴 사람. */
  readonly linkDead?: readonly string[]
}

export interface FamilyMark {
  readonly kind: 'dirty' | 'relocating'
  readonly id: string
}

export function setupFamily(options: FamilySetupOptions = {}) {
  const { self, others = [], linkDead = [], ...storeOptions } = options
  const liveRegistry = createLiveCharacterRegistry()
  const people = [
    ...(self === null ? [] : [{ name: SELF_NAME, ...self, _id: SELF }]),
    ...others,
  ].map((person) => makeCharacter(person))
  for (const character of people) liveRegistry.register({ character, inventory: [] })
  const fake = createFakeFamilyStore({ characters: people, ...storeOptions })

  const sent: Sent[] = []
  const marks: FamilyMark[] = []
  const logError: Mock<FamilyHandlerDeps['logger']['error']> = vi.fn()
  const mark = (kind: FamilyMark['kind']) => (id: string) => void marks.push({ kind, id })
  const assembled = assembleFamilyDeps(
    {
      castDeps: {
        liveRegistry,
        sendToCharacter: (to, event) => {
          expect(serverEventSchema.safeParse(event).success).toBe(true)
          sent.push({ to, event })
        },
        now: () => NOW,
        resolveActorFlags: (id) => {
          const live = liveRegistry.get(id)
          return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
        },
        markCharacterDirty: mark('dirty'),
        logger: { error: logError },
      },
      itemDeps: { markCharacterDirtyRelocating: mark('relocating') },
      familyStore: fake.store,
    },
    (id) => (liveRegistry.has(id) && !linkDead.includes(id) ? connectionOf(id) : undefined),
  )
  if (assembled === undefined) throw new Error('저장소를 줬는데 묶음이 없다')
  const deps: FamilyHandlerDeps = { ...assembled, nowDate: () => NOW_DATE }
  const registry: HandlerRegistry = new Map()
  registerFamilyHandlers(registry, deps)

  return {
    ...fake,
    deps,
    liveRegistry,
    sent,
    marks,
    logError,
    /** 등록된 핸들러를 부르고 동기 반환을 돌려준다. 비동기 결과는 `settle()` 뒤 `sent`에 있다. */
    run: (command: ClientCommand, characterId = SELF) =>
      registry.get(command.type)?.(command, { accountId: `acct-${characterId}`, characterId }),
    /** 라이브 캐릭터의 일부 필드를 바꾼다 — 다른 흐름이 끼어든 상황을 만든다. */
    patchLive: (id: string, patch: Partial<Character>): void => {
      const live = liveRegistry.get(id)
      if (live === undefined) throw new Error(`라이브에 없다: ${id}`)
      liveRegistry.register({ ...live, character: { ...live.character, ...patch } })
    },
    goldOf: (id = SELF) => liveRegistry.get(id)?.character.gold,
    /** 라이브 캐릭터의 패거리 거울. */
    mirrorOf: (id = SELF) => liveRegistry.get(id)?.character.family ?? null,
    eventsTo: (id = SELF): ServerEvent[] => sent.filter(({ to }) => to === id).map((s) => s.event),
  }
}

/** 저장소 메서드 하나가 `release` 전까지 풀리지 않게 한다. 값은 부른 시점의 것이다. */
export function holdOnce(
  store: ReturnType<typeof setupFamily>['store'],
  method: 'findMembership' | 'getFamily',
): () => void {
  const original = store[method] as (key: never) => Promise<unknown>
  let release = (): void => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  vi.spyOn(store, method).mockImplementationOnce((async (key: never) => {
    const value = await original(key)
    await gate
    return value
  }) as never)
  return release
}
