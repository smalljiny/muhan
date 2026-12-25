import { describe, expect, it, vi } from 'vitest'
import type { Family } from '../repo/familyRepository.js'
import { createFakeFamilyStore, makeFamily } from './fakeFamilyStore.testutil.js'
import { createFamilyDirectory } from './familyDirectory.js'
import { createFamilyTracker } from './familyTracker.js'
import { createFamilyWar, type WarStatus } from './familyWar.js'

/** 전쟁 상태(family-war 스펙 §3.1) — 읽을 때마다 표 캐시로 두 패거리가 그대로인지 본다. */

const CREATED = new Date(Date.UTC(2026, 0, 1))
const FIRST = makeFamily({ id: 3, name: '낭인', createdAt: CREATED })
const SECOND = makeFamily({ id: 5, name: '사악', createdAt: CREATED })
const NONE: WarStatus = { kind: 'none' }
const DECLARED: WarStatus = { kind: 'declared', challenger: FIRST, target: SECOND }
const AT_WAR: WarStatus = { kind: 'war', accepter: SECOND, challenger: FIRST }

function setup(status: WarStatus) {
  const directory = createFamilyDirectory(vi.fn())
  directory.replace([FIRST, SECOND])
  const war = createFamilyWar(directory, createFamilyTracker())
  war.change(status)
  return { directory, war }
}

describe('createFamilyWar', () => {
  it('처음에는 전쟁이 없다', () => {
    const war = createFamilyWar(createFamilyDirectory(vi.fn()), createFamilyTracker())

    expect(war.current()).toEqual(NONE)
    expect(war.atWar()).toBe(0)
  })

  it.each([
    ['없음', NONE, 0],
    ['선포', DECLARED, 0],
    ['전쟁은 받아들인 번호 * 16 + 건 번호', AT_WAR, 5 * 16 + 3],
  ])('%s — 바꾼 상태와 PvP 판정 값을 준다', (_label, status, encoded) => {
    const { war } = setup(status)

    expect(war.current()).toEqual(status)
    expect(war.atWar()).toBe(encoded)
  })

  it('두 패거리는 지금 표의 문서로 준다', () => {
    const { directory, war } = setup(AT_WAR)
    const renewed = { ...FIRST, bossName: '나래', createdAt: new Date(CREATED) }
    directory.upsert(renewed)

    expect(war.current()).toEqual({ ...AT_WAR, challenger: renewed })
  })

  describe.each([
    ['선포', DECLARED],
    ['전쟁', AT_WAR],
  ])('%s 중에', (_label, status) => {
    const broken: readonly (readonly [string, readonly Family[]])[] = [
      ['건 패거리가 해체된다', [{ ...FIRST, dissolved: true }, SECOND]],
      ['받은 패거리가 해체된다', [FIRST, { ...SECOND, dissolved: true }]],
      ['건 패거리가 같은 번호로 다시 만들어진다', [{ ...FIRST, createdAt: new Date(1) }, SECOND]],
      ['받은 패거리가 같은 번호로 다시 만들어진다', [FIRST, { ...SECOND, createdAt: new Date(1) }]],
      ['건 패거리의 문서가 없어진다', [SECOND]],
      ['받은 패거리의 문서가 없어진다', [FIRST]],
    ]

    it.each(broken)('%s — 없음이 되고 표가 돌아와도 되살아나지 않는다', (_row, table) => {
      const { directory, war } = setup(status)
      directory.replace(table)

      expect(war.current()).toEqual(NONE)
      directory.replace([FIRST, SECOND])
      expect(war.current()).toEqual(NONE)
    })

    it.each(broken)('%s — PvP 판정 값을 먼저 읽어도 없음이다', (_row, table) => {
      const { directory, war } = setup(status)
      directory.replace(table)

      expect(war.atWar()).toBe(0)
      directory.replace([FIRST, SECOND])
      expect(war.current()).toEqual(NONE)
    })
  })
})

it('저장소 묶음은 자기 표 캐시를 보는 전쟁 상태를 하나 갖는다', async () => {
  const { store, families } = createFakeFamilyStore({ families: [FIRST, SECOND] })
  await store.listFamilies()
  store.war.change(DECLARED)
  expect(store.war.current()).toEqual(DECLARED)

  families.set(5, { ...SECOND, dissolved: true })
  await store.getFamily(5)

  expect(store.war.current()).toEqual(NONE)
})
