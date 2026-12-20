import { describe, it, expect } from 'vitest'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { OEVENT } from '../../items/flags.js'
import { MONEY } from '../../items/taxonomy.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { BANK_MESSAGES } from '../bankGates.js'
import {
  ACCOUNT_ID,
  CHAR_ID,
  NEW_ACCOUNT_ID,
  retrieve,
  ruleError,
  settle,
  setupBank,
  store,
} from './bankCommand.testutil.js'

/**
 * item:bank 받아(bank-command-wiring 스펙 §3.5 받아 부분, D16·D17) — 동기 거부는 반환값, 통과하면 레인에서 보관
 * 집합을 읽은 뒤 적용 단계 결과를 `sendToCharacter`로 보낸다. fake 계좌·objects 저장소 위에 실제
 * `loadBankVault`(보류 겹치기)·`DirtyTracker` 마킹을 쓴다.
 */

const sword = makeObjectInstance({ _id: 'o-sword', name: '장검', keys: ['장검'] })
const shield = makeObjectInstance({ _id: 'o-shield', name: '방패', keys: ['방패'] })
const charm = makeObjectInstance({ _id: 'o-charm', name: '부적', flags: flagsHex(OEVENT) })
const coin = makeObjectInstance({ _id: 'o-coin', name: '30냥', type: MONEY, value: 30 })

describe('받아 X', () => {
  it('은행 방이 아니면 동기 거부이고 계좌를 읽지 않는다', async () => {
    const h = setupBank({ bankRoom: false, vault: [sword] })

    expect(h.run(retrieve('장검'))).toEqual(ruleError(BANK_MESSAGES.notBank))
    await settle()
    expect(h.submit).not.toHaveBeenCalled()
    expect(h.ensureForOwner).not.toHaveBeenCalled()
  })

  it('인자가 없으면 동기 거부 "은행으로부터 무엇을 받으시려고요?"', async () => {
    const h = setupBank({ vault: [sword] })

    expect(h.run(retrieve(undefined))).toEqual(ruleError(BANK_MESSAGES.retrieveWhat))
    await settle()
    expect(h.submit).not.toHaveBeenCalled()
    expect(h.ensureForOwner).not.toHaveBeenCalled()
  })

  it('받으면 인벤에 들어가고 owner=캐릭터 스냅샷이 대기하며 결과·관찰을 보낸다(캐릭터 마킹 없음)', async () => {
    const h = setupBank({ inventory: [shield], vault: [sword] })

    expect(h.run(retrieve('장검'))).toBeUndefined()
    await settle()

    expect(h.inventoryIds()).toEqual([shield._id, sword._id])
    expect(h.pendingObject(sword._id)).toMatchObject({
      _id: sword._id,
      owner: { type: 'character', id: CHAR_ID },
    })
    expect(h.tracker.peek('characters', CHAR_ID)).toBeUndefined()
    expect(h.sent()).toEqual([
      expect.objectContaining({ type: 'inventory:added', index: 1 }),
      { type: 'bank:result', action: 'retrieve', items: ['장검'] },
    ])
    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
  })

  it('보관함에 없으면 적용 단계에서 "그 안에 그런것은 없어요."', async () => {
    const h = setupBank({ vault: [sword] })

    h.run(retrieve('방패'))
    await settle()

    expect(h.sent()).toEqual([ruleError(BANK_MESSAGES.retrieveNotFound)])
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('계좌가 없으면 만들고(ensureForOwner) 빈 보관함이라 지목 실패다', async () => {
    const h = setupBank({ bankGold: null })

    h.run(retrieve('장검'))
    await settle()

    expect(h.ensureForOwner).toHaveBeenCalledExactlyOnceWith(CHAR_ID, NEW_ACCOUNT_ID)
    expect(h.sent()).toEqual([ruleError(BANK_MESSAGES.retrieveNotFound)])
  })

  it('flush 전 연이은 받아는 보류 스냅샷을 겹쳐 읽어 같은 물건을 두 번 받지 않는다', async () => {
    const h = setupBank({ vault: [sword] })

    h.run(retrieve('장검', undefined, 'r1'))
    h.run(retrieve('장검', undefined, 'r2'))
    await settle()

    expect(h.inventoryIds()).toEqual([sword._id])
    expect(h.sent().at(-1)).toEqual(ruleError(BANK_MESSAGES.retrieveNotFound, 'r2'))
  })

  it('보관 직후 받아는 보류 중인 보관 스냅샷에서 꺼낸다', async () => {
    const h = setupBank({ inventory: [sword] })

    h.run(store('장검', undefined, 's1'))
    h.run(retrieve('장검', undefined, 'r1'))
    await settle()

    expect(h.inventoryIds()).toEqual([sword._id])
    expect(h.pendingObject(sword._id)).toMatchObject({
      owner: { type: 'character', id: CHAR_ID },
    })
    expect(h.sent().at(-1)).toEqual({ type: 'bank:result', action: 'retrieve', items: ['장검'] })
  })

  it('이벤트 물건은 받은 직후 사라진다 — 툼스톤이 대기하고 vanished를 싣는다', async () => {
    const h = setupBank({ vault: [charm] })

    h.run(retrieve('부적'))
    await settle()

    expect(h.inventoryIds()).toEqual([])
    expect(h.pendingObject(charm._id)).toEqual({ _id: charm._id, deleted: true })
    expect(h.sent()).toEqual([
      { type: 'bank:result', action: 'retrieve', items: ['부적'], vanished: ['부적'] },
    ])
  })

  it('은신을 풀지 않는다(D17)', async () => {
    const h = setupBank({ character: { hidden: { until: 10_000 } }, vault: [sword] })

    h.run(retrieve('장검'))
    await settle()

    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.live().hidden).toEqual({ until: 10_000 })
  })
})

describe('받아 모두·모든X', () => {
  it('물건은 인벤으로, 금화 물건은 소지금으로 — 툼스톤과 캐릭터 금화 스냅샷이 대기한다', async () => {
    const h = setupBank({ vault: [sword, coin] })

    expect(h.run(retrieve({ all: true }))).toBeUndefined()
    await settle()

    expect(h.inventoryIds()).toEqual([sword._id])
    expect(h.live().gold).toBe(1030)
    expect(h.pendingObject(coin._id)).toEqual({ _id: coin._id, deleted: true })
    expect(h.tracker.peek('characters', CHAR_ID)?.snapshot).toMatchObject({ gold: 1030 })
    expect(h.sent()).toEqual([
      expect.objectContaining({ type: 'inventory:added', index: 0 }),
      expect.objectContaining({ type: 'character:stats', gold: 1030 }),
      { type: 'bank:result', action: 'retrieve', items: ['장검'], goldNow: [1030] },
    ])
  })

  it('모든X는 이름으로 거른다', async () => {
    const h = setupBank({ vault: [sword, shield] })

    h.run(retrieve({ all: true, target: '방' }))
    await settle()

    expect(h.inventoryIds()).toEqual([shield._id])
  })

  it('보관함이 비었으면 "보관품이 아무것도 없습니다."', async () => {
    const h = setupBank({ vault: [] })

    h.run(retrieve({ all: true }))
    await settle()

    expect(h.findObjectsByOwner).toHaveBeenCalledExactlyOnceWith({ type: 'bank', id: ACCOUNT_ID })
    expect(h.sent()).toEqual([ruleError(BANK_MESSAGES.retrieveAllNothing)])
  })

  it('은행 방이 아니면 동기 거부다', () => {
    const h = setupBank({ bankRoom: false })

    expect(h.run(retrieve({ all: true }))).toEqual(ruleError(BANK_MESSAGES.notBank))
  })
})
