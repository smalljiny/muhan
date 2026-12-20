import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { BANK_SLOT_LIMIT } from '../../bank/bankVault.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { OHIDDN, OINVIS, OSCENE } from '../../world/hexFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { BANK_MESSAGES } from '../bankGates.js'
import {
  ACCOUNT_ID,
  CHAR_ID,
  NEW_ACCOUNT_ID,
  deposit,
  list,
  ruleError,
  settle,
  setupBank,
  store,
} from './bankCommand.testutil.js'

/**
 * item:bank 보관물 목록·보관(bank-command-wiring 스펙 §3.5 보관 부분, D10·D11·D17) — 동기 거부는 반환값,
 * 통과하면 레인에서 보관 집합을 읽은 뒤 적용 단계 결과를 `sendToCharacter`로 보낸다.
 * fake 계좌·objects 저장소 위에 실제 `loadBankVault`·`DirtyTracker` 마킹을 쓴다.
 */

const sword = makeObjectInstance({ _id: 'o-sword', name: '장검', keys: ['장검'] })
const shield = makeObjectInstance({ _id: 'o-shield', name: '방패', keys: ['방패'] })

function fillers(n: number): ObjectInstance[] {
  return Array.from({ length: n }, (_, i) => makeObjectInstance({ _id: `v-${String(i)}` }))
}

describe('보관물(인자 없음)', () => {
  it('은행 방이 아니면 동기 거부이고 계좌를 만들지 않는다', async () => {
    const h = setupBank({ bankRoom: false })

    expect(h.run(list())).toEqual(ruleError(BANK_MESSAGES.notBank))
    await settle()
    expect(h.submit).not.toHaveBeenCalled()
    expect(h.ensureForOwner).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('계좌가 없으면 새로 만들고 bank:list{hasAccount:false, items:[]}', async () => {
    const h = setupBank({ bankGold: null })

    expect(h.run(list())).toBeUndefined()
    await settle()

    expect(h.ensureForOwner).toHaveBeenCalledExactlyOnceWith(CHAR_ID, NEW_ACCOUNT_ID)
    expect(h.sent()).toEqual([{ type: 'bank:list', hasAccount: false, items: [] }])
  })

  it('계좌가 있으면 가시성(OHIDDN·OSCENE, PDINVI 없으면 OINVIS)으로 거른 이름 목록', async () => {
    const h = setupBank({
      vault: [
        sword,
        makeObjectInstance({ _id: 'o-hid', name: '숨은검', flags: flagsHex(OHIDDN) }),
        makeObjectInstance({ _id: 'o-scn', name: '배경', flags: flagsHex(OSCENE) }),
        makeObjectInstance({ _id: 'o-inv', name: '유령검', flags: flagsHex(OINVIS) }),
        shield,
      ],
    })

    h.run(list())
    await settle()

    expect(h.findObjectsByOwner).toHaveBeenCalledExactlyOnceWith({ type: 'bank', id: ACCOUNT_ID })
    // 보관함 순서(_id 바이트 오름차순) — o-shield < o-sword.
    expect(h.sent()).toEqual([{ type: 'bank:list', hasAccount: true, items: ['방패', '장검'] }])
  })

  it('은신을 풀지 않고 방에 알리지 않는다(D17)', async () => {
    const h = setupBank({ character: { hidden: { until: 10_000 } }, vault: [sword] })

    h.run(list())
    await settle()

    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.live().hidden).toEqual({ until: 10_000 })
  })
})

describe('보관물 X', () => {
  it('미착용 소지품에 없으면 동기 거부 "당신은 그런것을 갖고 있지 않습니다."', async () => {
    const h = setupBank({ inventory: [sword] })

    expect(h.run(store('방패'))).toEqual(ruleError(BANK_MESSAGES.notCarried))
    await settle()
    expect(h.submit).not.toHaveBeenCalled()
    expect(h.ensureForOwner).not.toHaveBeenCalled()
  })

  it('은행 방이 아니면 지목보다 방 문구가 먼저다', () => {
    const h = setupBank({ bankRoom: false, inventory: [] })

    expect(h.run(store('장검'))).toEqual(ruleError(BANK_MESSAGES.notBank))
  })

  it('보관하면 인벤에서 빠지고 owner=은행 스냅샷이 대기하며 결과·관찰을 보낸다', async () => {
    const h = setupBank({ inventory: [sword, shield] })

    expect(h.run(store('장검'))).toBeUndefined()
    await settle()

    expect(h.inventoryIds()).toEqual([shield._id])
    expect(h.pendingObject(sword._id)).toMatchObject({
      _id: sword._id,
      owner: { type: 'bank', id: ACCOUNT_ID },
    })
    expect(h.tracker.peek('characters', CHAR_ID)).toBeUndefined()
    expect(h.sent()).toEqual([
      { type: 'inventory:removed', ids: [sword._id] },
      { type: 'bank:result', action: 'store', items: ['장검'] },
    ])
    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
  })

  it('보관 집합이 가득이면(200) 적용 단계에서 slot 문구로 거부한다', async () => {
    const h = setupBank({ inventory: [sword], vault: fillers(BANK_SLOT_LIMIT) })

    h.run(store('장검'))
    await settle()

    expect(h.sent()).toEqual([ruleError(BANK_MESSAGES.vaultFull)])
    expect(h.inventoryIds()).toEqual([sword._id])
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('보류 중인 보관 스냅샷도 slot으로 센다(저장소 + pending 겹치기)', async () => {
    const h = setupBank({ inventory: [sword, shield], vault: fillers(BANK_SLOT_LIMIT - 1) })

    h.run(store('장검', undefined, 's1'))
    h.run(store('방패', undefined, 's2'))
    await settle()

    expect(h.sent()).toEqual([
      { type: 'inventory:removed', ids: [sword._id] },
      { type: 'bank:result', action: 'store', items: ['장검'] },
      ruleError(BANK_MESSAGES.vaultFull, 's2'),
    ])
  })

  it('비동기 단계 중 세션이 끝나면 아무것도 바꾸거나 보내지 않는다', async () => {
    const h = setupBank({ inventory: [sword] })
    let resolve: (value: ObjectInstance[]) => void = () => undefined
    h.findObjectsByOwner.mockImplementationOnce(
      () => new Promise<ObjectInstance[]>((r) => (resolve = r)),
    )

    h.run(store('장검'))
    await settle()
    h.registry.remove(CHAR_ID)
    resolve([])
    await settle()

    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('레인에서 기다린 보관은 차례가 왔을 때 다시 판정한다', async () => {
    const h = setupBank({ inventory: [sword], bankGold: 0 })
    const release = h.pause()

    h.run(deposit(10, 'd1'))
    expect(h.run(store('방패', undefined, 's1'))).toBeUndefined()
    release()
    await settle()

    expect(h.sent().at(-1)).toEqual(ruleError(BANK_MESSAGES.notCarried, 's1'))
  })

  it('보관 집합 읽기가 던지면 error 로그와 error{internal}로 답한다', async () => {
    const h = setupBank({ inventory: [sword] })
    h.findObjectsByOwner.mockRejectedValueOnce(new Error('db down'))

    h.run(store('장검'))
    await settle()

    expect(h.sent()).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.inventoryIds()).toEqual([sword._id])
  })
})

describe('보관물 모두·모든X', () => {
  it('미착용 소지품을 모두 보관한다', async () => {
    const worn = makeObjectInstance({ _id: 'o-worn', name: '갑옷', equipped: true, slot: 0 })
    const h = setupBank({ inventory: [sword, shield, worn] })

    expect(h.run(store({ all: true }))).toBeUndefined()
    await settle()

    expect(h.inventoryIds()).toEqual([worn._id])
    expect(h.sent()).toEqual([
      { type: 'inventory:removed', ids: [sword._id] },
      { type: 'inventory:removed', ids: [shield._id] },
      { type: 'bank:result', action: 'store', items: ['장검', '방패'] },
    ])
  })

  it('모든X는 이름으로 거른다', async () => {
    const h = setupBank({ inventory: [sword, shield] })

    h.run(store({ all: true, target: '방' }))
    await settle()

    expect(h.inventoryIds()).toEqual([sword._id])
  })

  it('넣을 것이 없으면 적용 단계에서 "당신은 보관시킬 물건을 아무것도 갖고 있지 않습니다."', async () => {
    const h = setupBank({ inventory: [] })

    expect(h.run(store({ all: true }))).toBeUndefined()
    await settle()

    expect(h.sent()).toEqual([ruleError(BANK_MESSAGES.storeAllNothing)])
  })

  it('은행 방이 아니면 동기 거부다', () => {
    const h = setupBank({ bankRoom: false })

    expect(h.run(store({ all: true }))).toEqual(ruleError(BANK_MESSAGES.notBank))
  })
})
