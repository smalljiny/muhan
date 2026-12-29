import { describe, it, expect, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleItemCommandDeps } from './itemCommandDeps.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { makeRoomViewSources } from '../world/roomFixtures.testutil.js'

/**
 * 아이템 명령 공용 의존 묶음(D13) — 줍기·버리기·넣기·꺼내기 핸들러가 같은 deps를 공유한다.
 *
 * wiring은 묶음을 1회 조립해 `getDeps`와 `itemDeps`에 **같은 참조**를 싣고, 묶음의 seam은 다른 world:room
 * 생산자·학습 경로와 같은 인스턴스여야 한다(#3). 툼스톤 마킹은 학습 경로와 같은 꼬리 이동 seam으로 간다.
 */

function makeHarness() {
  const markDirtyRelocating = vi.fn()
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7), { markDirtyRelocating })
  return { ...h, markDirtyRelocating, wiring: createLiveWorldWiring(h.bundle) }
}

describe('createLiveWorldWiring — itemDeps 묶음', () => {
  it('getDeps와 itemDeps는 같은 묶음 참조다', () => {
    const { wiring } = makeHarness()

    expect(wiring.getDeps).toBe(wiring.itemDeps)
  })

  it('묶음 seam은 다른 생산자와 같은 인스턴스를 재사용한다(#3)', () => {
    const { wiring, liveRegistry, bundle } = makeHarness()

    expect(wiring.itemDeps.liveRegistry).toBe(liveRegistry)
    expect(wiring.itemDeps.resolveRoom).toBe(wiring.resolveRoom)
    expect(wiring.itemDeps.resolveActorFlags).toBe(wiring.attackDeps.resolveActorFlags)
    expect(wiring.itemDeps.sendToRoom).toBe(wiring.attackDeps.sendToRoom)
    expect(wiring.itemDeps.releaseStealth).toBe(wiring.releaseStealth)
    expect(wiring.itemDeps.resolveCharacterName).toBe(wiring.attackDeps.resolveCharacterName)
    expect(wiring.itemDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    expect(wiring.itemDeps.markObjectDeleted).toBe(wiring.studyDeps.markObjectDeleted)
    expect(wiring.itemDeps.now).toBe(bundle.now)
    expect(wiring.itemDeps.logger).toBe(bundle.logger)
  })

  it('markObjectDeleted는 꼬리 이동 seam으로 objects 툼스톤을 마킹한다', () => {
    const { wiring, markDirty, markDirtyRelocating } = makeHarness()

    wiring.itemDeps.markObjectDeleted('obj-dropped')

    expect(markDirtyRelocating).toHaveBeenCalledTimes(1)
    expect(markDirtyRelocating).toHaveBeenCalledWith('objects', 'obj-dropped', {
      _id: 'obj-dropped',
      deleted: true,
    })
    expect(markDirty).not.toHaveBeenCalled()
  })

  it('markObjectDirtyRelocating은 묶음의 꼬리 이동 seam으로 objects 문서를 마킹한다', () => {
    const { wiring, markDirty, markDirtyRelocating } = makeHarness()
    const doc = makeObjectInstance({ _id: 'obj-bag' })

    wiring.itemDeps.markObjectDirtyRelocating(doc)

    expect(markDirtyRelocating).toHaveBeenCalledWith('objects', 'obj-bag', doc)
    expect(markDirty).not.toHaveBeenCalled()
  })

  it('markCharacterDirtyRelocating은 wiring.markCharacterDirty와 다른 꼬리 이동 seam으로 characters 키를 마킹한다', () => {
    const { wiring, bundle, markDirty, markDirtyRelocating } = makeHarness()
    const character = makeCharacter('char-1', 7)

    expect(wiring.itemDeps.markCharacterDirtyRelocating).not.toBe(wiring.markCharacterDirty)

    wiring.itemDeps.markCharacterDirtyRelocating('char-1', character)

    expect(markDirtyRelocating).toHaveBeenCalledTimes(1)
    expect(markDirtyRelocating).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ _id: 'char-1' }),
    )
    // 운영 wiring도 묶음의 now를 그대로 넘겨 lastSeenTick을 덮는다.
    expect(markDirtyRelocating.mock.calls[0]?.[2]).toHaveProperty('lastSeenTick', bundle.now())
    expect(markDirty).not.toHaveBeenCalled()
  })

  it('newObjectId는 24자 16진 문자열을 호출마다 새로 만든다', () => {
    const { wiring } = makeHarness()

    const first = wiring.itemDeps.newObjectId()
    const second = wiring.itemDeps.newObjectId()

    expect(first).toMatch(/^[0-9a-f]{24}$/)
    expect(second).toMatch(/^[0-9a-f]{24}$/)
    expect(second).not.toBe(first)
  })
})

describe('assembleItemCommandDeps', () => {
  function inputs() {
    const bundle = {
      liveRegistry: { get: vi.fn(), register: vi.fn() },
      now: () => 1,
      markDirty: vi.fn(),
      markDirtyRelocating: vi.fn(),
      logger: { error: vi.fn() },
    }
    const parts = {
      resolveRoom: vi.fn(),
      markCharacterDirty: vi.fn(),
      markObjectDeleted: vi.fn(),
      ...makeRoomViewSources({
        resolveCharacterName: vi.fn(),
        resolveActorFlags: vi.fn(() => ''),
      }),
      sendToRoom: vi.fn(),
      releaseStealth: vi.fn(),
      combatRegistry: { get: vi.fn(), register: vi.fn() },
    }
    return { bundle, parts }
  }

  it('받은 인스턴스를 그대로 싣는다(재생성 없음)', () => {
    const { bundle, parts } = inputs()

    const deps = assembleItemCommandDeps(bundle, parts)

    expect(deps.liveRegistry).toBe(bundle.liveRegistry)
    expect(deps.now).toBe(bundle.now)
    expect(deps.logger).toBe(bundle.logger)
    expect(deps.resolveRoom).toBe(parts.resolveRoom)
    expect(deps.markCharacterDirty).toBe(parts.markCharacterDirty)
    expect(deps.markObjectDeleted).toBe(parts.markObjectDeleted)
    expect(deps.resolveCharacterName).toBe(parts.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(parts.resolveActorFlags)
    expect(deps.resolveSightTraits).toBe(parts.resolveSightTraits)
    expect(deps.currentHour).toBe(parts.currentHour)
    expect(deps.sendToRoom).toBe(parts.sendToRoom)
    expect(deps.releaseStealth).toBe(parts.releaseStealth)
    expect(deps.combatRegistry).toBe(parts.combatRegistry)
  })

  it('원시 markDirty를 핸들러 deps에 싣지 않는다(의존 키 전수 고정)', () => {
    const { bundle, parts } = inputs()

    expect(Object.keys(assembleItemCommandDeps(bundle, parts)).sort()).toEqual([
      'combatRegistry',
      'currentHour',
      'liveRegistry',
      'logger',
      'markCharacterDirty',
      'markCharacterDirtyRelocating',
      'markObjectDeleted',
      'markObjectDirty',
      'markObjectDirtyRelocating',
      'newObjectId',
      'now',
      'releaseStealth',
      'resolveActorFlags',
      'resolveCharacterName',
      'resolveKnownRoom',
      'resolveRoom',
      'resolveSightTraits',
      'sendToRoom',
    ])
  })

  it('markObjectDirty는 일반 markDirty seam으로 검증된 새 스냅샷을 마킹한다', () => {
    const { bundle, parts } = inputs()
    const doc = makeObjectInstance({ _id: 'obj-picked' })

    assembleItemCommandDeps(bundle, parts).markObjectDirty(doc)

    expect(bundle.markDirty).toHaveBeenCalledTimes(1)
    expect(bundle.markDirty).toHaveBeenCalledWith('objects', 'obj-picked', doc)
    expect(bundle.markDirty.mock.calls[0]?.[2]).not.toBe(doc)
  })

  it('markObjectDirtyRelocating은 꼬리 이동 seam으로 검증된 새 스냅샷을 마킹한다', () => {
    const { bundle, parts } = inputs()
    const doc = makeObjectInstance({ _id: 'obj-bag' })

    assembleItemCommandDeps(bundle, parts).markObjectDirtyRelocating(doc)

    expect(bundle.markDirtyRelocating).toHaveBeenCalledTimes(1)
    expect(bundle.markDirtyRelocating).toHaveBeenCalledWith('objects', 'obj-bag', doc)
    expect(bundle.markDirtyRelocating.mock.calls[0]?.[2]).not.toBe(doc)
    expect(bundle.markDirty).not.toHaveBeenCalled()
  })

  it('markCharacterDirtyRelocating은 꼬리 이동 seam으로 status 없는 전체 문서 스냅샷을 마킹한다', () => {
    const { bundle, parts } = inputs()
    const now = vi.fn(() => 42)
    const character = makeCharacter('char-1', 7, { status: 'active', lastSeenTick: 3 })

    assembleItemCommandDeps({ ...bundle, now }, parts).markCharacterDirtyRelocating(
      'char-1',
      character,
    )

    expect(bundle.markDirtyRelocating).toHaveBeenCalledTimes(1)
    expect(bundle.markDirtyRelocating).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ _id: 'char-1' }),
    )
    const snapshot: unknown = bundle.markDirtyRelocating.mock.calls[0]?.[2]
    expect(snapshot).not.toBe(character)
    expect(snapshot).not.toHaveProperty('status')
    expect(snapshot).toHaveProperty('lastSeenTick', 42)
    expect(character.lastSeenTick).toBe(3)
    expect(bundle.markDirty).not.toHaveBeenCalled()
    expect(parts.markCharacterDirty).not.toHaveBeenCalled()
  })
})
