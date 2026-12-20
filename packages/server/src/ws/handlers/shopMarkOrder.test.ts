import { describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import { seqRng } from '../../combat/dice.testutil.js'
import { ARMOR, BODY, MISC } from '../../items/taxonomy.js'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { createMarkObjectDeleted } from '../../save/markObjectDeleted.js'
import { createMarkObjectDirty } from '../../save/markObjectDirty.js'
import { createMarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { RPAWNS, RREPAI, RSHOPP } from '../../world/roomFlags.js'
import { normalizeHandlerEvents } from '../router.js'
import type { ShopItemDeps } from '../shopDeps.js'
import { actor, type ItemUseHarness } from './itemUse.testutil.js'
import { createMerchantHandler, type MerchantCommand } from './merchantCommand.js'
import { NEW_OBJECT_ID as MERCHANT_OBJECT_ID, setupMerchant } from './merchantCommand.testutil.js'
import { createShopHandler, type ShopCommand } from './shopCommand.js'
import { NEW_OBJECT_ID, ownedItem, setupShop, stockItem, SWORD_ID } from './shopCommand.testutil.js'

/**
 * 상점 금화 차감의 write 시도 순서(save-policy D8 "더하는 쪽 먼저, 빠지는 쪽 나중") — 실제 `DirtyTracker`로 본다
 * (`ws/itemCommandMarkOrder.test.ts` 선례).
 *
 * 일반 markDirty는 이미 대기 중인 키의 자리를 유지한다. 이동·health-pulse·은신 해제가 캐릭터 키를 먼저 남긴 채
 * 사·수리가 금화를 빼면, 금화가 빠진 캐릭터 write가 산(고친) 물건 write보다 먼저 나가 그 사이 중단 시 돈만 빠진다.
 * 사·수리의 금화 차감은 꼬리 이동 seam으로 마킹해 물건 write 뒤로 보낸다.
 *
 * 마지막 describe는 명령 하나 단위 보장의 **경계**를 고정한다 — 같은 flush의 팔아(X) → 사(Y)는 앞 명령의 툼스톤이
 * 맨 앞에 남는다(스펙 잔여 위험).
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

/** 실제 tracker로 마킹하는 seam — wiring(`liveWorldWiring`·`assembleItemCommandDeps`)과 같은 구성이다. */
function trackerSeams(
  h: ItemUseHarness,
  now: () => number,
): { tracker: DirtyTracker; seams: Omit<ShopItemDeps, 'newObjectId'> } {
  const tracker = new DirtyTracker()
  const markDirty = (c: string, i: string, s: unknown): void => tracker.markDirty(c, i, s)
  const markDirtyRelocating = (c: string, i: string, s: unknown): void =>
    tracker.markDirtyRelocating(c, i, s)
  const markCharacterDirty = createMarkCharacterDirty(markDirty, now)
  // 은신 해제 헬퍼가 harness의 mock을 쥐고 있으므로 같은 tracker로 마킹하게 바꾼다.
  h.markCharacterDirty.mockImplementation(markCharacterDirty)
  return {
    tracker,
    seams: {
      markCharacterDirty,
      markCharacterDirtyRelocating: createMarkCharacterDirty(markDirtyRelocating, now),
      markObjectDirty: createMarkObjectDirty(markDirty),
      markObjectDeleted: createMarkObjectDeleted(markDirtyRelocating),
    },
  }
}

function expectNoError(events: readonly ServerEvent[]): void {
  expect(events.map((event) => event.type)).not.toContain('error')
}

/** 상점 harness를 tracker seam으로 다시 조립한다. */
function trackedShop(options: Parameters<typeof setupShop>[0]) {
  const h = setupShop(options)
  const { tracker, seams } = trackerSeams(h, h.shopDeps.now)
  const handler = createShopHandler({ ...h.shopDeps, ...seams })
  const run = (command: Partial<ShopCommand>): void => {
    const result = handler({ type: 'item:shop', action: 'list', id: 's1', ...command }, actor)
    expectNoError(normalizeHandlerEvents(result ?? []))
  }
  return { h, tracker, seams, run }
}

/** 몬스터 상점 harness를 tracker seam으로 다시 조립한다. */
function trackedMerchant(options: Parameters<typeof setupMerchant>[0]) {
  const h = setupMerchant(options)
  const { tracker, seams } = trackerSeams(h, h.merchantDeps.now)
  const handler = createMerchantHandler({ ...h.merchantDeps, ...seams })
  const run = (command: Partial<MerchantCommand>): void => {
    const result = handler({ type: 'item:merchant', action: 'list', id: 'm1', ...command }, actor)
    expectNoError(normalizeHandlerEvents(result ?? []))
  }
  return { h, tracker, seams, run }
}

interface Written {
  readonly order: string[]
  /** checkout된 characters snapshot의 금화. */
  readonly gold: number | undefined
}

/** checkout 순서의 `종류:id` — objects 툼스톤은 delete, 그 밖은 upsert(characters는 컬렉션 이름). */
function checkout(tracker: DirtyTracker): Written {
  let gold: number | undefined
  const order = tracker.checkout().map((entry) => {
    const snapshot = entry.snapshot
    if (entry.collection !== 'objects') {
      if (
        typeof snapshot === 'object' &&
        snapshot !== null &&
        'gold' in snapshot &&
        typeof snapshot.gold === 'number'
      ) {
        gold = snapshot.gold
      }
      return `${entry.collection}:${entry.id}`
    }
    const deleted =
      typeof snapshot === 'object' &&
      snapshot !== null &&
      'deleted' in snapshot &&
      snapshot.deleted === true
    return `${deleted ? 'delete' : 'upsert'}:${entry.id}`
  })
  return { order, gold }
}

const CHARACTER_KEY = `characters:${actor.characterId}`

describe('상점 마킹 순서 — 캐릭터 키가 먼저 대기 중이어도 물건 → 캐릭터', () => {
  it('(a) 사: 미리 마킹된 캐릭터 키가 새 문서 뒤로 가고 snapshot 금화는 차감 뒤 값이다', () => {
    const { h, tracker, seams, run } = trackedShop({
      roomBits: [RSHOPP],
      character: { gold: 150 },
      stock: [stockItem('i-1', '장검', { value: 100 })],
    })
    seams.markCharacterDirty(actor.characterId, h.live().character)

    run({ action: 'buy', target: '장검' })

    expect(checkout(tracker)).toEqual({
      order: [`upsert:${NEW_OBJECT_ID}`, CHARACTER_KEY],
      gold: 50,
    })
  })

  it('(b) 숨은 캐릭터 사: 같은 명령의 은신 해제가 캐릭터를 먼저 마킹해도 새 문서 → 캐릭터다', () => {
    const { h, tracker, run } = trackedShop({
      roomBits: [RSHOPP],
      hidden: true,
      character: { gold: 150 },
      stock: [stockItem('i-1', '장검', { value: 100 })],
    })

    run({ action: 'buy', target: '장검' })

    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(h.markCharacterDirty).toHaveBeenCalled()
    expect(checkout(tracker)).toEqual({
      order: [`upsert:${NEW_OBJECT_ID}`, CHARACTER_KEY],
      gold: 50,
    })
  })

  it('(c) 몬스터 상점 구입: 미리 마킹된 캐릭터 키가 새 문서 뒤로 간다', () => {
    const { h, tracker, seams, run } = trackedMerchant({ character: { gold: 500 } })
    seams.markCharacterDirty(actor.characterId, h.live().character)

    run({ action: 'buy', merchant: '문주', target: '단검' })

    // 단검 값 5 → 가격 max(10, 5) = 10.
    expect(checkout(tracker)).toEqual({
      order: [`upsert:${MERCHANT_OBJECT_ID}`, CHARACTER_KEY],
      gold: 490,
    })
  })

  it('(d) 수리 성공: 미리 마킹된 캐릭터 키가 수리한 물건 뒤로 간다', () => {
    const { h, tracker, seams, run } = trackedShop({
      roomBits: [RREPAI],
      character: { gold: 150 },
      inventory: [ownedItem({ type: ARMOR, wearflag: BODY, armor: 10, shotsmax: 50, shotscur: 2 })],
      rng: seqRng([50, 7]),
    })
    seams.markCharacterDirty(actor.characterId, h.live().character)

    run({ action: 'repair', target: '장검' })

    // 값 400 → 수리비 100.
    expect(checkout(tracker)).toEqual({
      order: [`upsert:${SWORD_ID}`, CHARACTER_KEY],
      gold: 50,
    })
  })

  it('(d′) 숨은 캐릭터 수리 성공: 같은 명령의 은신 해제가 캐릭터를 먼저 마킹해도 수리한 물건 → 캐릭터다', () => {
    const { h, tracker, run } = trackedShop({
      roomBits: [RREPAI],
      hidden: true,
      character: { gold: 150 },
      inventory: [ownedItem({ type: ARMOR, wearflag: BODY, armor: 10, shotsmax: 50, shotscur: 2 })],
      rng: seqRng([50, 7]),
    })

    run({ action: 'repair', target: '장검' })

    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(h.markCharacterDirty).toHaveBeenCalled()
    expect(checkout(tracker)).toEqual({
      order: [`upsert:${SWORD_ID}`, CHARACTER_KEY],
      gold: 50,
    })
  })
})

describe('상점 마킹 순서 — 같은 flush의 팔아(X) → 사(Y)(보장 경계)', () => {
  it('앞 명령(팔아)의 툼스톤이 맨 앞이고, 사의 새 문서 → 캐릭터 순서다', () => {
    const { tracker, run } = trackedShop({
      roomBits: [RSHOPP, RPAWNS],
      character: { gold: 10 },
      inventory: [ownedItem({ type: MISC, value: 400 })],
      stock: [stockItem('i-1', '방패', { value: 100 })],
      rng: seqRng([1]),
    })

    run({ action: 'sell', target: '장검' })
    run({ action: 'buy', target: '방패' })

    // 보장은 명령 하나 단위다 — 팔아의 툼스톤(X)은 꼬리 이동으로 이미 꼬리에 있었고, 뒤 명령의 새 문서(Y)와
    // 캐릭터가 그 뒤에 붙는다. X 툼스톤 → Y 사이 중단은 스펙 잔여 위험으로 남기고 여기서 고치지 않는다.
    expect(checkout(tracker).order).toEqual([
      `delete:${SWORD_ID}`,
      `upsert:${NEW_OBJECT_ID}`,
      CHARACTER_KEY,
    ])
  })
})
