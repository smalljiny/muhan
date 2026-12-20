import { describe, it, expect } from 'vitest'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { OEVENT, ONEWEV } from '../../items/flags.js'
import { MONEY } from '../../items/taxonomy.js'
import {
  F_ISSET,
  F_SET,
  OCONTN,
  OHIDDN,
  OINVIS,
  OPERM2,
  OPERMT,
  OTEMPP,
  PDINVI,
} from '../../world/hexFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { BANK_MESSAGES } from '../bankGates.js'
import { applyRetrieve, applyRetrieveAll } from './bankVaultTrade.js'
import {
  CHAR_ID,
  OBJECTS,
  OBSERVER_ID,
  SEER_ID,
  held,
  ruleError,
  scene,
  setupTrade,
  vaultOf,
  type TradeSetupOptions,
} from './bankVaultTrade.testutil.js'

/**
 * 은행 받아 적용 단계(bank-command-wiring 스펙 §3.5 받아, D16) — 비동기 보관 집합 읽기 뒤 라이브를 다시 해석해
 * 인벤 삽입 + `markObjectDirty`(owner 교체)·툼스톤으로 소유를 옮긴다. 보관물 목록·보관 적용은
 * `bankVaultTrade.test.ts`, 하네스는 `bankVaultTrade.testutil.ts`.
 *
 * 파일명은 완료 기준 명령(`vitest run … src/ws/handlers/bankCommand`)의 접두어 필터에 걸리도록 `bankCommand`로 시작한다.
 */

const sword = makeObjectInstance({ _id: 'o-sword', name: '장검', keys: ['장검'] })
const shield = makeObjectInstance({ _id: 'o-shield', name: '방패', keys: ['방패'] })
const worn = makeObjectInstance({ _id: 'o-worn', name: '갑옷', equipped: true, slot: 0 })

function setup(options: Partial<TradeSetupOptions> = {}) {
  return setupTrade({ inventory: [sword, shield, worn], ...options })
}

const vSword = held('o-sword', { name: '장검', keys: ['장검'] })
const vCharm = held('o-charm', { name: '부적', keys: ['부적'], flags: flagsHex(OEVENT) })
const toCharacter = { type: 'character', id: CHAR_ID } as const

function coin(id: string, value: number): ReturnType<typeof held> {
  return held(id, { name: `${String(value)}냥`, keys: ['냥'], type: MONEY, value, weight: 1 })
}

describe('applyRetrieve — 받아 X 적용', () => {
  it('정렬 위치에 넣어 register 1회, owner를 캐릭터로 바꾼 문서를 1회 마킹하고 캐릭터는 마킹하지 않는다', () => {
    const h = setup({ inventory: [shield] })

    applyRetrieve(h.deps, scene, vaultOf([vSword]), { target: '장검' })

    expect(h.register).toHaveBeenCalledTimes(1)
    // _id 바이트 순 — o-shield < o-sword.
    expect(h.inventoryIds()).toEqual([shield._id, vSword._id])
    expect(h.markObjectDirty).toHaveBeenCalledExactlyOnceWith({ ...vSword, owner: toCharacter })
    expect(h.live()?.inventory[1]).toEqual({ ...vSword, owner: toCharacter })
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.markObjectDeleted).not.toHaveBeenCalled()
  })

  it('본인에게 inventory:added → bank:result, 그 뒤 관찰자에게 bank:observed를 보낸다', () => {
    const h = setup({ inventory: [shield] })

    applyRetrieve(h.deps, scene, vaultOf([vSword]), { target: '장검' })

    expect(h.log.map(({ id, event: e }) => [id, e.type])).toEqual([
      [CHAR_ID, 'inventory:added'],
      [CHAR_ID, 'bank:result'],
      [OBSERVER_ID, 'bank:observed'],
      [SEER_ID, 'bank:observed'],
    ])
    expect(h.self()).toEqual([
      expect.objectContaining({ type: 'inventory:added', index: 1 }),
      { type: 'bank:result', action: 'retrieve', items: ['장검'] },
    ])
    expect(h.observed()[0]?.event).toEqual({
      type: 'bank:observed',
      action: 'retrieve',
      actor: { characterId: CHAR_ID, name: '테스토스' },
      items: ['장검'],
    })
  })

  it('서수로 같은 이름의 둘째를 꺼낸다', () => {
    const second = held('o-sword2', { name: '장검', keys: ['장검'] })
    const h = setup({ inventory: [] })

    applyRetrieve(h.deps, scene, vaultOf([vSword, second]), { target: '장검', ordinal: 2 })

    expect(h.inventoryIds()).toEqual([second._id])
  })

  it('OPERMT는 OPERM2로 승격하고 OTEMPP는 그대로 둔다(takeSingleTransition, get_perm_obj)', () => {
    const perm = held('o-perm', { name: '영구검', flags: flagsHex(OPERMT, OTEMPP) })
    const h = setup({ inventory: [] })

    applyRetrieve(h.deps, scene, vaultOf([perm]), { target: '영구검' })

    const flags = h.live()?.inventory[0]?.flags ?? ''
    expect(F_ISSET(flags, OPERMT)).toBe(false)
    expect(F_ISSET(flags, OPERM2)).toBe(true)
    expect(F_ISSET(flags, OTEMPP)).toBe(true)
    expect(h.markObjectDirty.mock.calls[0]?.[0].flags).toBe(flags)
  })

  it('OEVENT·비ONEWEV면 인벤에 넣지 않고 툼스톤을 마킹하며 vanished를 싣는다 — 관찰 통지는 보낸다(bank.c:251-262)', () => {
    const h = setup({ inventory: [shield] })

    applyRetrieve(h.deps, scene, vaultOf([vCharm]), { target: '부적' })

    expect(h.register).not.toHaveBeenCalled()
    expect(h.inventoryIds()).toEqual([shield._id])
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.markObjectDeleted).toHaveBeenCalledExactlyOnceWith(vCharm._id)
    expect(h.tracker.peek(OBJECTS, vCharm._id)?.snapshot).toEqual({
      _id: vCharm._id,
      deleted: true,
    })
    expect(h.self()).toEqual([
      { type: 'bank:result', action: 'retrieve', items: ['부적'], vanished: ['부적'] },
    ])
    expect(h.observed().map(({ event: e }) => e)).toEqual([
      expect.objectContaining({ type: 'bank:observed', action: 'retrieve', items: ['부적'] }),
      expect.objectContaining({ type: 'bank:observed', action: 'retrieve', items: ['부적'] }),
    ])
  })

  it('OEVENT라도 ONEWEV면 받는다', () => {
    const bound = held('o-bound', { name: '귀속', flags: flagsHex(OEVENT, ONEWEV) })
    const h = setup({ inventory: [] })

    applyRetrieve(h.deps, scene, vaultOf([bound]), { target: '귀속' })

    expect(h.inventoryIds()).toEqual([bound._id])
    expect(h.markObjectDeleted).not.toHaveBeenCalled()
  })

  it('MONEY 물건은 금화로 바꾸지 않고 물건으로 소지품에 넣는다(bank.c:254 add_obj_crt)', () => {
    const h = setup({ inventory: [] })

    applyRetrieve(h.deps, scene, vaultOf([coin('o-coin', 30)]), { target: '냥' })

    expect(h.inventoryIds()).toEqual(['o-coin'])
    expect(h.live()?.character.gold).toBe(1000)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('보관함에 없으면 "그 안에 그런것은 없어요."이고 아무것도 바꾸지 않는다', () => {
    const h = setup({ inventory: [] })

    applyRetrieve(h.deps, scene, vaultOf([vSword]), { target: '방패' })

    expect(h.self()).toEqual([ruleError(BANK_MESSAGES.retrieveNotFound)])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.observed()).toEqual([])
  })

  it('개수가 150을 넘으면 "당신은 더이상 가질 수 없습니다."', () => {
    const fullBag = makeObjectInstance({ _id: 'o-bag', flags: flagsHex(OCONTN), shotscur: 150 })
    const h = setup({ inventory: [fullBag] })

    applyRetrieve(h.deps, scene, vaultOf([vSword]), { target: '장검' })

    expect(h.self()).toEqual([ruleError(BANK_MESSAGES.retrieveCantCarry)])
    expect(h.register).not.toHaveBeenCalled()
  })

  it('세션이 끝났으면 아무것도 바꾸거나 보내지 않는다', () => {
    const h = setup()
    h.registry.remove(CHAR_ID)

    applyRetrieve(h.deps, scene, vaultOf([vSword]), { target: '장검' })

    expect(h.log).toEqual([])
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('저장 스키마를 통과하지 못하는 문서면 상태를 바꾸지 않고 error{internal}을 보낸다', () => {
    const broken = held('o-broken', { name: '깨진검', value: -1 })
    const h = setup({ inventory: [] })

    applyRetrieve(h.deps, scene, vaultOf([broken]), { target: '깨진검' })

    expect(h.self()).toMatchObject([{ type: 'error', code: 'internal', correlationId: 's1' }])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('applyRetrieveAll — 받아 모두·모든X 적용', () => {
  it('한 번의 register, 물건 마킹 → 캐릭터 마킹 → 금화 툼스톤 순서(더하는 쪽 먼저)이고 character:stats·goldNow를 싣는다', () => {
    const h = setup({ inventory: [shield] })

    applyRetrieveAll(h.deps, scene, vaultOf([coin('o-a', 30), vSword, coin('o-c', 20)]))

    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.inventoryIds()).toEqual([shield._id, vSword._id])
    expect(h.live()?.character.gold).toBe(1050)
    expect(h.marks).toEqual(['object:o-sword', 'character', 'deleted:o-a', 'deleted:o-c'])
    expect(h.markObjectDirty).toHaveBeenCalledExactlyOnceWith({ ...vSword, owner: toCharacter })
    expect(h.markCharacterDirty.mock.calls[0]?.[1].gold).toBe(1050)
    expect(h.self()).toEqual([
      expect.objectContaining({ type: 'inventory:added', index: 1 }),
      expect.objectContaining({ type: 'character:stats', gold: 1050 }),
      { type: 'bank:result', action: 'retrieve', items: ['장검'], goldNow: [1030, 1050] },
    ])
    expect(h.observed().map(({ event: e }) => e)).toEqual([
      expect.objectContaining({ type: 'bank:observed', action: 'retrieve', items: ['장검'] }),
      expect.objectContaining({ type: 'bank:observed', action: 'retrieve', items: ['장검'] }),
    ])
  })

  it('금화가 없으면 캐릭터를 마킹하지 않고 character:stats·goldNow도 없다', () => {
    const h = setup({ inventory: [] })

    applyRetrieveAll(h.deps, scene, vaultOf([vSword]))

    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.self()).toEqual([
      expect.objectContaining({ type: 'inventory:added', index: 0 }),
      { type: 'bank:result', action: 'retrieve', items: ['장검'] },
    ])
  })

  it('heavy가 섞이면 failed:true다', () => {
    const rock = held('o-rock', { name: '바위', weight: 1_000_000 })
    const h = setup({ inventory: [] })

    applyRetrieveAll(h.deps, scene, vaultOf([rock, vSword]))

    expect(h.inventoryIds()).toEqual([vSword._id])
    expect(h.self().at(-1)).toEqual({
      type: 'bank:result',
      action: 'retrieve',
      items: ['장검'],
      failed: true,
    })
  })

  it('금화만 받으면 이름 없이 goldNow만 싣고 관찰 통지가 없다 — 원본과 달리 금화 물건을 지우고 캐릭터를 마킹한다', () => {
    const h = setup({ inventory: [] })

    applyRetrieveAll(h.deps, scene, vaultOf([coin('o-a', 30)]))

    expect(h.marks).toEqual(['character', 'deleted:o-a'])
    expect(h.self()).toEqual([
      expect.objectContaining({ type: 'character:stats', gold: 1030 }),
      { type: 'bank:result', action: 'retrieve', items: [], goldNow: [1030] },
    ])
    expect(h.observed()).toEqual([])
  })

  it('모든X는 이름으로 거른다', () => {
    const h = setup({ inventory: [] })

    applyRetrieveAll(h.deps, scene, vaultOf([vSword, held('o-x', { name: '방패' })]), '방패')

    expect(h.inventoryIds()).toEqual(['o-x'])
  })

  it('OTEMPP를 풀고 OPERMT를 승격해 넣는다(takeAllTransition)', () => {
    const temp = held('o-temp', { name: '임시', flags: flagsHex(OTEMPP, OPERM2, OPERMT) })
    const h = setup({ inventory: [] })

    applyRetrieveAll(h.deps, scene, vaultOf([temp]))

    const flags = h.live()?.inventory[0]?.flags ?? ''
    expect(F_ISSET(flags, OTEMPP)).toBe(false)
    expect(F_ISSET(flags, OPERMT)).toBe(false)
    expect(F_ISSET(flags, OPERM2)).toBe(true)
  })

  it('대상이 없으면 "보관품이 아무것도 없습니다."이고 무변화다', () => {
    const h = setup({ inventory: [] })

    applyRetrieveAll(h.deps, scene, vaultOf([held('o-h', { flags: flagsHex(OHIDDN) })]))

    expect(h.self()).toEqual([ruleError(BANK_MESSAGES.retrieveAllNothing)])
    expect(h.register).not.toHaveBeenCalled()
  })

  it('전부 heavy면 heavy 문구로 거부한다', () => {
    const h = setup({ inventory: [] })

    applyRetrieveAll(h.deps, scene, vaultOf([held('o-rock', { name: '바위', weight: 1_000_000 })]))

    expect(h.self()).toEqual([ruleError(BANK_MESSAGES.retrieveAllHeavy)])
    expect(h.register).not.toHaveBeenCalled()
  })

  it('이벤트 물건만 있어 전부 건너뛰면 아무것도 바꾸거나 보내지 않는다(bank.c:578)', () => {
    const h = setup({ inventory: [] })

    applyRetrieveAll(h.deps, scene, vaultOf([vCharm]))

    expect(h.log).toEqual([])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.marks).toEqual([])
  })

  it('PDINVI면 투명 물건도 받는다', () => {
    const ghost = held('o-ghost', { name: '유령검', flags: flagsHex(OINVIS) })
    const plain = setup({ inventory: [] })
    applyRetrieveAll(plain.deps, scene, vaultOf([ghost, vSword]))
    expect(plain.inventoryIds()).toEqual([vSword._id])

    const seer = setup({ inventory: [], flags: { [CHAR_ID]: F_SET('', PDINVI) } })
    applyRetrieveAll(seer.deps, scene, vaultOf([ghost, vSword]))
    expect(seer.inventoryIds()).toEqual([ghost._id, vSword._id])
  })

  it('세션이 끝났으면 아무것도 바꾸거나 보내지 않는다', () => {
    const h = setup()
    h.registry.remove(CHAR_ID)

    applyRetrieveAll(h.deps, scene, vaultOf([vSword]))

    expect(h.log).toEqual([])
  })

  it('한 건이라도 저장 스키마를 통과하지 못하면 아무것도 바꾸지 않고 error{internal}을 보낸다', () => {
    const h = setup({ inventory: [] })

    applyRetrieveAll(h.deps, scene, vaultOf([vSword, held('o-x', { value: -1 }), coin('o-a', 5)]))

    expect(h.self()).toMatchObject([{ type: 'error', code: 'internal', correlationId: 's1' }])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.marks).toEqual([])
    expect(h.live()?.character.gold).toBe(1000)
  })
})
