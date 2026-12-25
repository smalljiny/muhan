import { describe, expect, it, vi } from 'vitest'
import { serverEventSchema } from 'shared'
import { createFakeFamilyStore, makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import type { WarStatus } from '../../family/familyWar.js'
import { makeBundle, makeCharacter, makeRoom } from '../combatWiring.testutil.js'
import { buildGameCommandDeps } from '../commandRegistryDeps.js'
import { createLiveWorldWiring } from '../liveWorldWiring.js'
import { createInfoHandler } from './infoCommand.js'
import { actor, setupInfo } from './infoCommand.testutil.js'
import { eventsOf } from './itemUse.testutil.js'

/** 누구 결과의 전쟁 중인 두 패거리(family-war 스펙 §3.4, 원본 command5.c:489-491). */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const CHALLENGER = makeFamily({ id: 1, name: '낭인' })
const ACCEPTER = makeFamily({ id: 2, name: '사\u200B악' })
const AT_WAR: WarStatus = { kind: 'war', accepter: ACCEPTER, challenger: CHALLENGER }

async function storeWith(status: WarStatus) {
  const fake = createFakeFamilyStore({ families: [CHALLENGER, ACCEPTER] })
  await fake.store.listFamilies()
  fake.store.war.change(status)
  return fake.store
}

function who(familyWar?: Awaited<ReturnType<typeof storeWith>>['war'], long = false) {
  const run = createInfoHandler({ ...setupInfo().infoDeps, familyWar })
  const [event] = eventsOf(run({ type: 'info:query', action: 'who', long }, actor) ?? [])
  expect(serverEventSchema.safeParse(event).success).toBe(true)
  expect(event).toMatchObject({ type: 'info:result', action: 'who' })
  return event
}

describe('누구 who — 전쟁', () => {
  it.each([false, true])('전쟁 중이면 받아들인 패거리를 first로 싣는다 (long=%s)', async (long) => {
    const { war } = await storeWith(AT_WAR)

    expect(who(war, long)).toMatchObject({ war: { first: '사악', second: '낭인' } })
  })

  it.each([
    ['전쟁이 없으면', { kind: 'none' }],
    ['선포만 있으면', { kind: 'declared', challenger: CHALLENGER, target: ACCEPTER }],
  ] satisfies [string, WarStatus][])('%s war 키가 없다', async (_label, status) => {
    const { war } = await storeWith(status)

    expect(who(war)).not.toHaveProperty('war')
  })

  it('한쪽이 해체됐으면 war 키가 없다', async () => {
    const { war, directory } = await storeWith(AT_WAR)
    directory.upsert({ ...ACCEPTER, dissolved: true })

    expect(who(war)).not.toHaveProperty('war')
  })

  it('패거리 저장소가 없는 조립에서는 war 키가 없다', () => {
    expect(who()).not.toHaveProperty('war')
  })
})

describe('라이브 월드 묶음 → 정보 명령 deps', () => {
  const infoDepsOf = (familyStore?: Awaited<ReturnType<typeof storeWith>>) => {
    const { bundle } = makeBundle(new Map([[7, makeRoom(7)]]), makeCharacter('char-1', 7), {
      familyStore,
    })
    return buildGameCommandDeps(createLiveWorldWiring(bundle), undefined)?.info
  }

  it('명령이 바꾸는 저장소의 전쟁 상태를 참조 그대로 싣는다', async () => {
    const store = await storeWith(AT_WAR)

    expect(infoDepsOf(store)?.familyWar).toBe(store.war)
  })

  it('저장소가 없으면 싣지 않는다', () => {
    expect(infoDepsOf()).not.toHaveProperty('familyWar')
  })
})
