import { describe, expect, it, vi } from 'vitest'
import { FAMILY_TEXT, type Character, type ServerEvent } from 'shared'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import type { FamilyMembership } from '../repo/familyRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { withFamilyEntry } from './familyEntryWiring.js'
import { holdOnce, membershipOf, SELF_NAME, setupFamily } from './handlers/family.testutil.js'
import { NOW, SELF } from './handlers/follow.testutil.js'
import { ruleError, settle } from './handlers/mail.testutil.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'

/**
 * 접속 직후의 패거리말(family-membership-hardening 스펙 §3.3) — 새 배치의 소속 정리가 성공하기 전에는 하지도
 * 듣지도 못한다. 진짜 접속 정리와 진짜 명령 핸들러가 한 저장소를 쓴다.
 */

const MIRRORED = { family: { id: 1 } }
/** 처음부터 접속해 있어 확인이 끝난 패거리원. */
const VETERAN = 'a'
const VETERAN_NAME = '검객'

const said = (id: string, name: string): ServerEvent => ({
  type: 'family:said',
  speakerCharacterId: id,
  speakerName: name,
  text: '안녕',
})
const SELF_SAID = said(SELF, SELF_NAME)
const VETERAN_SAID = said(VETERAN, VETERAN_NAME)
const BUSY = ruleError(FAMILY_TEXT.busy)
const NOT_MEMBER = ruleError(FAMILY_TEXT.sayNotMember)

const newcomer = (overrides: Partial<Character> = {}): LiveCharacter => ({
  character: makeCharacter({ _id: SELF, name: SELF_NAME, ...MIRRORED, ...overrides }),
  inventory: [],
})

/** 패거리원 `VETERAN`만 접속한 월드. 본인은 `place`로 들어온다. */
function setup(memberships: readonly FamilyMembership[] = [membershipOf(SELF)]) {
  const h = setupFamily({
    self: null,
    others: [{ _id: VETERAN, name: VETERAN_NAME, ...MIRRORED }],
    families: [makeFamily()],
    memberships: [membershipOf(VETERAN), ...memberships],
  })
  const { liveRegistry } = h
  const { sendToCharacter, markCharacterDirty, logger } = h.deps
  const innerPlace = vi.fn((entry: LiveCharacter): LiveCharacter => {
    const existing = liveRegistry.get(entry.character._id)
    if (existing !== undefined) return existing
    liveRegistry.register(entry)
    return entry
  })
  const wrapped = withFamilyEntry({
    liveWorldBinding: { entry: { place: innerPlace } },
    castDeps: { liveRegistry, sendToCharacter, markCharacterDirty, logger },
    familyStore: h.store,
  } as unknown as LiveWorldWiring)

  return {
    ...h,
    innerPlace,
    place: (overrides?: Partial<Character>) =>
      wrapped.liveWorldBinding.entry.place(newcomer(overrides)),
    leave: () => liveRegistry.remove(SELF),
    say: (text = '안녕') => h.run({ type: 'family:say', id: 'm1', text }),
    /** 이미 확인된 패거리원이 말했을 때 본인에게 들리는가. */
    hears: (): boolean => {
      const before = h.eventsTo(SELF).length
      expect(h.run({ type: 'family:say', text: '안녕' }, VETERAN)).toEqual([VETERAN_SAID])
      const heard = h.eventsTo(SELF).slice(before)
      if (heard.length > 0) expect(heard).toEqual([VETERAN_SAID])
      return heard.length > 0
    },
    failNextRead: () =>
      vi.spyOn(h.store, 'findMembership').mockRejectedValueOnce(new Error('db down')),
  }
}

/** 말하지도 듣지도 못한다. */
function expectBlocked(h: ReturnType<typeof setup>): void {
  const before = h.eventsTo(VETERAN).length
  expect(h.say()).toEqual(BUSY)
  expect(h.eventsTo(VETERAN)).toHaveLength(before)
  expect(h.hears()).toBe(false)
}

/** 말하고 듣는다. */
function expectOpen(h: ReturnType<typeof setup>): void {
  expect(h.say()).toEqual([SELF_SAID])
  expect(h.eventsTo(VETERAN).at(-1)).toEqual(SELF_SAID)
  expect(h.hears()).toBe(true)
}

describe('새 배치의 패거리말', () => {
  it('정리가 끝나기 전에는 막고 끝나면 푼다', async () => {
    const h = setup()
    const release = holdOnce(h.store, 'findMembership')
    h.place()

    expectBlocked(h)
    await settle()
    expectBlocked(h)

    release()
    await settle()
    expectOpen(h)
  })

  it('확인 전에는 침묵·빈 말보다 먼저 거부하고 저장소를 읽지 않는다', () => {
    const h = setup()
    h.place({ statusEffects: { silence: { until: NOW + 100 } } })
    const reads = h.calls.length

    expect(h.say('')).toEqual(BUSY)
    expect(h.calls).toHaveLength(reads)
  })

  it('접속하지 않은 동안 추방된 사람은 옛 패거리의 말을 한 번도 주고받지 못한다', async () => {
    const h = setup([])
    h.place()
    expectBlocked(h)
    await settle()

    expect(h.mirrorOf()).toBeNull()
    expect(h.say()).toEqual(NOT_MEMBER)
    expect(h.hears()).toBe(false)
    expect(h.eventsTo(VETERAN)).toEqual([])
  })

  it('거울이 꺼진 사람은 확인 전에도 무소속으로 거부한다 // command11.c:743', () => {
    const h = setup([])
    h.place({ family: undefined })

    expect(h.say()).toEqual(NOT_MEMBER)
    expect(h.hears()).toBe(false)
  })

  it('내부 배치가 등록한 뒤에 던지면 막은 채로 둔다', async () => {
    const h = setup([])
    h.innerPlace.mockImplementationOnce((entry) => {
      h.liveRegistry.register(entry)
      throw new Error('place boom')
    })

    expect(() => h.place()).toThrow('place boom')
    await settle()
    expectBlocked(h)
  })
})

describe('정리 실패', () => {
  it('계속 막고 본인의 다음 패거리 명령이 성공하면 푼다', async () => {
    const h = setup()
    h.failNextRead()
    h.place()
    await settle()
    expect(h.logError).toHaveBeenCalledTimes(1)
    expectBlocked(h)

    // 실패한 명령은 풀지 않는다.
    h.failNextRead()
    h.run({ type: 'family:members' })
    await settle()
    expectBlocked(h)

    h.run({ type: 'family:members' })
    await settle()
    expect(h.eventsTo(SELF).at(-1)).toMatchObject({ type: 'family:listing' })
    expectOpen(h)
  })
})

describe('재연결', () => {
  it('확인된 사람을 다시 막지 않고 소속을 읽지 않는다', async () => {
    const h = setup()
    h.place()
    await settle()
    const reads = h.calls.length
    h.place()

    expectOpen(h)
    expect(h.calls).toHaveLength(reads)
  })

  it('아직 확인되지 않은 사람을 풀지도 않는다', async () => {
    const h = setup()
    const release = holdOnce(h.store, 'findMembership')
    h.place()
    h.place()
    await settle()
    expectBlocked(h)

    release()
    await settle()
    expectOpen(h)
  })
})

describe('나갔다 다시 들어온 사람', () => {
  // 첫 사례는 접속 정리의 배치 세대가, 둘째 사례는 미확인 표시의 토큰이 지킨다.
  it('옛 배치의 늦은 접속 정리는 새 배치를 풀지 않는다', async () => {
    const h = setup()
    const releaseOld = holdOnce(h.store, 'findMembership')
    h.place()
    await settle()
    h.leave()
    const releaseNew = holdOnce(h.store, 'findMembership')
    h.place()
    await settle()

    releaseOld()
    await settle()
    expectBlocked(h)

    releaseNew()
    await settle()
    expectOpen(h)
  })

  it('옛 배치에서 넣은 명령의 늦은 정리도 새 배치를 풀지 않는다', async () => {
    const h = setup()
    h.failNextRead()
    h.place()
    await settle()
    const releaseCommand = holdOnce(h.store, 'findMembership')
    h.run({ type: 'family:members' })
    await settle()
    h.leave()
    const releaseNew = holdOnce(h.store, 'findMembership')
    h.place()
    await settle()

    releaseCommand()
    await settle()
    // 명령은 끝까지 갔지만 새 배치의 표시는 남는다.
    expect(h.eventsTo(SELF).at(-1)).toMatchObject({ type: 'family:listing' })
    expectBlocked(h)

    releaseNew()
    await settle()
    expectOpen(h)
  })

  it('읽는 동안 나가 적용하지 못한 정리는 표시를 지우지 않는다', async () => {
    const h = setup()
    h.place()
    h.leave()
    await settle()

    expect(h.store.tracker.unverifiedIds()).toEqual([SELF])
  })
})
