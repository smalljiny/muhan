import { expect, vi, type Mock } from 'vitest'
import { serverEventSchema, type Character, type ClientCommand, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import {
  createFakeFamilyStore,
  type FakeFamilyStoreOptions,
} from '../../family/fakeFamilyStore.testutil.js'
import type { FamilyStore } from '../../family/familyStore.js'
import type { FamilyMembership, FamilyMembershipStatus } from '../../repo/familyRepository.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { assembleFamilyDeps, type FamilyHandlerDeps } from '../familyDeps.js'
import { registerFamilyHandlers } from '../familyRegistration.js'
import type { HandlerRegistry } from '../commandHandler.js'
import { createWorldNoticeCooldown } from '../worldNoticeCooldown.js'
import { connectionOf, NOW, SELF, type Person, type Sent } from './follow.testutil.js'
import { settle } from './mail.testutil.js'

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
  /** 메모리 저장소 대신 쓸 저장소 — 실 Mongo 통합이 넘긴다. 주면 `memberships` 같은 가짜 상태는 쓰이지 않는다. */
  readonly store?: FamilyStore
}

export interface FamilyMark {
  readonly kind: 'dirty' | 'relocating'
  readonly id: string
}

export function setupFamily(options: FamilySetupOptions = {}) {
  const { self, others = [], linkDead = [], store, ...storeOptions } = options
  const liveRegistry = createLiveCharacterRegistry()
  const people = [
    ...(self === null ? [] : [{ name: SELF_NAME, ...self, _id: SELF }]),
    ...others,
  ].map((person) => makeCharacter(person))
  for (const character of people) liveRegistry.register({ character, inventory: [] })
  const fake = createFakeFamilyStore({ characters: people, ...storeOptions })
  const familyStore = store ?? fake.store

  const sent: Sent[] = []
  const marks: FamilyMark[] = []
  let clock = NOW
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
        now: () => clock,
        resolveActorFlags: (id) => {
          const live = liveRegistry.get(id)
          return live === undefined ? '' : composeCharacterFlags(live.character, clock)
        },
        markCharacterDirty: mark('dirty'),
        logger: { error: logError },
      },
      itemDeps: { markCharacterDirtyRelocating: mark('relocating') },
      familyStore,
    },
    (id) => (liveRegistry.has(id) && !linkDead.includes(id) ? connectionOf(id) : undefined),
    createWorldNoticeCooldown(),
  )
  if (assembled === undefined) throw new Error('저장소를 줬는데 묶음이 없다')
  const deps: FamilyHandlerDeps = { ...assembled, nowDate: () => NOW_DATE }
  const registry: HandlerRegistry = new Map()
  registerFamilyHandlers(registry, deps)

  return {
    ...fake,
    store: familyStore,
    deps,
    liveRegistry,
    sent,
    marks,
    logError,
    /** 월드 시계를 옮긴다. */
    advance: (seconds: number): void => void (clock += seconds),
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

/** 본인이 명령을 차례로 넣고 모두 끝까지 돌린다. */
export async function playFamily(
  options: FamilySetupOptions,
  ...commands: readonly ClientCommand[]
) {
  const h = setupFamily(options)
  for (const command of commands) expect(h.run(command)).toEqual([])
  await settle()
  return h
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

/** 저장소 쓰기 하나가 반영된 뒤, 흐름이 이어지기 전에 `work`를 끼운다. */
export function afterWrite(
  store: ReturnType<typeof setupFamily>['store'],
  method: 'promoteApplicant' | 'demoteMember' | 'removeMember',
  work: () => void | Promise<void>,
): void {
  const original: (id: string, familyId: number, at: Date) => Promise<boolean> = store[method]
  vi.spyOn(store, method).mockImplementationOnce(async (id: string, familyId: number, at: Date) => {
    const written = await original(id, familyId, at)
    await work()
    return written
  })
}

/** 첫 송신만 던지게 한다. 그 뒤 송신은 원래대로 간다. */
export function failFirstSend({ deps }: ReturnType<typeof setupFamily>): void {
  vi.spyOn(deps, 'sendToCharacter').mockImplementationOnce(() => {
    throw new Error('send boom')
  })
}
