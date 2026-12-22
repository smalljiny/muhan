import { describe, expect, it, vi } from 'vitest'
import { serverEventSchema } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import { createFamilyDirectory } from '../../family/familyDirectory.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createInfoHandler } from './infoCommand.js'
import { actor, setupInfo } from './infoCommand.testutil.js'
import { eventsOf } from './itemUse.testutil.js'

/** 누구 목록의 패거리 이름(family-guild-membership 스펙 §3.5 끝 절, 원본 command5.c:470-478). */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

describe('누구 who — 패거리 이름', () => {
  it.each([
    ['표에 있는 번호는 이름을 싣는다', { id: 1 }, { familyId: 1, familyName: '낭인' }],
    ['해체한 패거리도 이름을 싣는다', { id: 2 }, { familyId: 2, familyName: '회용' }],
    ['표에 없는 번호는 null이다', { id: 3 }, { familyId: 3, familyName: null }],
    ['소속이 없으면 둘 다 null이다', null, { familyId: null, familyName: null }],
  ])('%s', (_label, family, expected) => {
    const familyDirectory = createFamilyDirectory(() => Promise.resolve([]))
    familyDirectory.replace([makeFamily(), makeFamily({ id: 2, name: '회용', dissolved: true })])
    const { infoDeps } = setupInfo({
      others: [makeCharacter({ _id: 'char-2', name: 'Alice', family })],
    })
    const run = createInfoHandler({ ...infoDeps, familyDirectory })

    const [event] = eventsOf(run({ type: 'info:query', action: 'who', long: false }, actor) ?? [])

    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(event).toMatchObject({ players: [{ name: '무한도사' }, { name: 'Alice', ...expected }] })
  })
})
