import { describe, expect, it, vi } from 'vitest'
import { createFakeFamilyStore } from '../family/fakeFamilyStore.testutil.js'
import { noConnection } from './chatSessionState.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { assembleFamilyDeps } from './familyDeps.js'
import { settle } from './handlers/mail.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { createWorldNoticeCooldown } from './worldNoticeCooldown.js'

/** 패거리 명령 의존 묶음 — 받은 인스턴스를 참조 그대로 싣고 사람·패거리 레인을 만든다. */

function makeWiring() {
  const { bundle } = makeBundle(new Map([[7, makeRoom(7)]]), makeCharacter('char-1', 7), {
    familyStore: createFakeFamilyStore().store,
  })
  return { wiring: createLiveWorldWiring(bundle), bundle }
}

const CAST_KEYS = [
  'liveRegistry',
  'sendToCharacter',
  'now',
  'resolveActorFlags',
  'markCharacterDirty',
  'logger',
] as const

describe('assembleFamilyDeps', () => {
  it('정해진 필드만 받은 참조 그대로 싣는다', () => {
    const { wiring, bundle } = makeWiring()
    const noticeCooldown = createWorldNoticeCooldown()

    const deps = assembleFamilyDeps(wiring, noConnection, noticeCooldown)

    for (const key of CAST_KEYS) expect(deps?.[key], key).toBe(wiring.castDeps[key])
    expect(deps?.markCharacterDirtyRelocating).toBe(wiring.itemDeps.markCharacterDirtyRelocating)
    expect(deps?.store).toBe(bundle.familyStore)
    expect(deps?.resolveConnection).toBe(noConnection)
    expect(deps?.noticeCooldown).toBe(noticeCooldown)
    expect(Object.keys(deps ?? {}).sort()).toEqual(
      [
        ...CAST_KEYS,
        'markCharacterDirtyRelocating',
        'resolveConnection',
        'store',
        'personLane',
        'lane',
        'nowDate',
        'noticeCooldown',
      ].sort(),
    )
  })

  it('패거리 저장소가 없으면 undefined다', () => {
    const { wiring } = makeWiring()

    expect(
      assembleFamilyDeps(
        { ...wiring, familyStore: undefined },
        noConnection,
        createWorldNoticeCooldown(),
      ),
    ).toBeUndefined()
  })

  it('레인 작업이 실패하면 로그 1건을 남기고 다음 작업을 돌린다', async () => {
    const { wiring, bundle } = makeWiring()
    const lane = assembleFamilyDeps(wiring, noConnection, createWorldNoticeCooldown())?.lane
    const err = new Error('boom')
    const next = vi.fn()

    lane?.submit('3', () => Promise.reject(err))
    lane?.submit('3', next)
    await settle()

    expect(next).toHaveBeenCalledTimes(1)
    expect(bundle.logger.error).toHaveBeenCalledTimes(1)
    expect(bundle.logger.error).toHaveBeenCalledWith({ err, familyId: '3' }, expect.any(String))
  })

  it('사람 레인의 작업이 실패하면 캐릭터 id로 로그 1건을 남긴다', async () => {
    const { wiring, bundle } = makeWiring()
    const err = new Error('boom')

    assembleFamilyDeps(wiring, noConnection, createWorldNoticeCooldown())?.personLane.submit(
      'char-1',
      () => Promise.reject(err),
    )
    await settle()

    expect(bundle.logger.error).toHaveBeenCalledTimes(1)
    expect(bundle.logger.error).toHaveBeenCalledWith(
      { err, characterId: 'char-1' },
      expect.any(String),
    )
  })
})
