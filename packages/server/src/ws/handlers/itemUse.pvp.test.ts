import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, serverEventSchema, type Character, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { SPELL_PVP_RULES } from '../../combat/pvp.js'
import { OGOODO } from '../../items/flags.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { F_SET } from '../../world/hexFlags.js'
import { RNOKIL, RSUVIV } from '../../world/moveGates.js'
import { NO_FLAGS, makeRoom, roomFlags } from '../../world/roomFixtures.testutil.js'
import { nameOf } from '../castFixtures.testutil.js'
import { NOW, receivedBy } from './attack.testutil.js'
import { createUseHandler } from './itemUse.js'
import { createReadHandler } from './itemUseRead.js'
import { createZapHandler } from './itemUseZap.js'
import {
  actor,
  eventsOf,
  liveOf,
  makeScroll,
  makeWand,
  readCommand,
  setupItemUse,
  useCommand,
  zapCommand,
  type ItemUseHarness,
  type ItemUseSetupOptions,
} from './itemUse.testutil.js'

// 하네스가 `composeCharacterFlags` 호출 계수를 초기화하므로 같은 부분 mock(실 구현 위임)을 둔다.
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

/**
 * 두루마리·막대·사용 공격 주문의 사람 대상(pvp-spell-debuff-opening 스펙 §3.2·§3.6, D7·D11)과 디버프의 안전지대
 * 거부(debuff-safe-zone-gate).
 *
 * 시전자·피해자·관찰자가 같은 방에 있고 피해자 전투상태도 등록한다. 시전자는 주문을 모르는 FIGHTER다(아이템
 * 경로는 습득·직업·마나 게이트가 없다). 기본 rng는 최소 굴림 — 명령 단계 spell_fail 통과, 상처 피해 최소.
 */

const CASTER = actor.characterId
const VICTIM = 'char-2'
const OBSERVER = 'char-3'
const VICTIM_NAME = '피해자'
const VICTIM_EXP = 5000
const REVIVE_ROOM_ID = 1008
const HIDDEN_UNTIL = 10_000
const ZAP_WAIT = 3
const SPELL_NAME = nameOf(SPELL_NO.SHURTS)

const victimDoc = (over: Partial<Character> = {}): Character =>
  makeCharacter({
    _id: VICTIM,
    name: VICTIM_NAME,
    accountId: 'acc-2',
    chaos: true,
    experience: VICTIM_EXP,
    ...over,
  })
const observerDoc = (): Character =>
  makeCharacter({ _id: OBSERVER, name: '구경꾼', accountId: 'acc-3' })

interface PvpItemSetup {
  readonly caster?: Partial<Character>
  readonly victim?: Partial<Character>
  readonly options?: ItemUseSetupOptions
}

/** 세 사람을 같은 방에 등록한다. 두루마리·막대를 함께 지닌다. */
function pvpItemSetup(setup: PvpItemSetup = {}): ItemUseHarness {
  const ref: { harness?: ItemUseHarness } = {}
  const harness = setupItemUse({
    character: { chaos: true, hidden: { until: HIDDEN_UNTIL }, ...setup.caster },
    inventory: [makeScroll(), makeWand()],
    others: [victimDoc(setup.victim), observerDoc()],
    othersInCombat: true,
    reviveRoom: makeRoom({ roomId: REVIVE_ROOM_ID, name: '부활의 방' }),
    resolveActorFlags: (id) => {
      const live = ref.harness?.liveRegistry.get(id)
      return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
    },
    ...setup.options,
  })
  ref.harness = harness
  return harness
}

/** 하네스 itemDeps의 `firePvpDeath`를 실 구현 위임 spy로 감싼 핸들러들 — 하네스 핸들러는 deps 복사본으로 만든다. */
function handlersWithDeathSpy(h: ItemUseHarness) {
  const firePvpDeath = vi.fn(h.itemDeps.firePvpDeath)
  const deps = { ...h.itemDeps, firePvpDeath }
  return {
    firePvpDeath,
    read: createReadHandler(deps),
    zap: createZapHandler(deps),
    use: createUseHandler(deps, { wield: h.wield, wear: h.wear, hold: h.hold }),
  }
}

const readAtVictim = () => readCommand({ objectId: 'scr-1', castTarget: VICTIM_NAME })
const zapAtVictim = () => zapCommand({ objectId: 'wand-1', castTarget: VICTIM_NAME })

function expectWire(events: readonly ServerEvent[]): void {
  for (const event of events) {
    expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
  }
}

const victimHp = (h: ItemUseHarness) => h.liveRegistry.get(VICTIM)?.character.hpCurrent
const chargeOf = (h: ItemUseHarness) =>
  liveOf(h).inventory.find((doc) => doc._id === 'wand-1')?.shotscur
const hasScroll = (h: ItemUseHarness) => liveOf(h).inventory.some((doc) => doc._id === 'scr-1')

describe('읽어·zap 사람 대상 게이트 거부 — 부수효과 전(D7)', () => {
  type Run = (h: ItemUseHarness) => { events: readonly ServerEvent[]; correlationId: string }
  type CastFields = { readonly castTarget: string } | { readonly characterId: string }
  const readAt = (target: CastFields): Run => {
    const command = readCommand({ objectId: 'scr-1', ...target })
    return (h) => ({ events: eventsOf(h.read(command, actor)), correlationId: 'r1' })
  }
  const zapAt = (target: CastFields): Run => {
    const command = zapCommand({ objectId: 'wand-1', ...target })
    return (h) => ({ events: eventsOf(h.zap(command, actor)), correlationId: 'z1' })
  }
  const viaRead = readAt({ castTarget: VICTIM_NAME })
  const viaZap = zapAt({ castTarget: VICTIM_NAME })
  /** 등록된 시전자 전투상태. */
  const REGISTERED_CASTER = {
    hpCurrent: 42,
    mpCurrent: 5,
    nextAttackAt: 0,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
  }

  /** 거부 응답과 아이템·대기·은신·피해자 불변, 성향 튕김 없음을 함께 단언한다. */
  function expectRejected(h: ItemUseHarness, runner: Run, message: string): void {
    const casterStateBefore = h.combatRegistry.get(CASTER)
    const nextCastAtBefore = casterStateBefore?.nextCastAt
    const victimStateBefore = h.combatRegistry.get(VICTIM)
    const hpBefore = victimHp(h)
    const inventoryBefore = liveOf(h).inventory

    const { events, correlationId } = runner(h)

    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId }])
    expect(liveOf(h).inventory).toEqual(inventoryBefore)
    expect(h.readCooldowns.remaining(CASTER, NOW)).toBe(0)
    expect(h.combatRegistry.get(CASTER)).toBe(casterStateBefore)
    expect(h.combatRegistry.get(CASTER)?.nextCastAt).toBe(nextCastAtBefore)
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.rngSpy).not.toHaveBeenCalled()
    expect(h.room.items).toEqual([])
    expect(h.marks).toEqual([])
    expect(h.combatRegistry.get(VICTIM)).toBe(victimStateBefore)
    expect(victimHp(h)).toBe(hpBefore)
    expect(receivedBy(h.sendToCharacter, VICTIM)).toEqual([])
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([])
  }

  for (const [label, runner] of [
    ['읽어', viaRead],
    ['zap', viaZap],
  ] as const) {
    it(`${label}: RNOKIL 방이면 "${SPELL_PVP_RULES.messages.noKill}"`, () => {
      const h = pvpItemSetup({ options: { roomFlags: roomFlags(RNOKIL) } })
      expectRejected(h, runner, SPELL_PVP_RULES.messages.noKill)
    })

    it(`${label}: 피해자가 선하면 "미안하지만 그사람은 선합니다."`, () => {
      const h = pvpItemSetup({ victim: { chaos: false } })
      expectRejected(h, runner, '미안하지만 그사람은 선합니다.')
    })

    it(`${label}: 매혹 거부 — 영어 원문(D15), 피해자 매혹 목록 불변`, () => {
      const h = pvpItemSetup({
        options: {
          carry: { ...REGISTERED_CASTER, charmedUntil: NOW + 10 },
        },
      })
      const victimState = h.combatRegistry.get(VICTIM)
      if (victimState === undefined) throw new Error('피해자 전투상태 없음')
      h.combatRegistry.register({ ...victimState, charmedPlayers: [CASTER] })

      expectRejected(h, runner, "You just can't bring yourself to do that.")
      expect(h.combatRegistry.get(VICTIM)?.charmedPlayers).toEqual([CASTER])
    })

    it(`${label}: 성향 튕김 대상 아이템이어도 게이트가 먼저라 튕기지 않는다`, () => {
      const goodOnly = { flags: F_SET(NO_FLAGS, OGOODO) }
      const h = pvpItemSetup({
        caster: { alignment: -200 },
        victim: { chaos: false },
        options: { inventory: [makeScroll(goodOnly), makeWand(goodOnly)] },
      })
      expectRejected(h, runner, '미안하지만 그사람은 선합니다.')
    })
  }

  describe('디버프 — 안전지대(RNOKIL)', () => {
    const NO_KILL_MESSAGE = '이 방에선 전투가 금지되있습니다.'
    const DEBUFFS = [
      ['혼동', SPELL_NO.SBEFUD],
      ['실명', SPELL_NO.SBLIND],
      ['공포', SPELL_NO.SFEARS],
      ['봉합구', SPELL_NO.SSILNC],
      ['이혼대법', SPELL_NO.SCHARM],
      ['백치술', SPELL_NO.SDREXP],
    ] as const

    /** 디버프 두루마리·막대를 지닌 등록된 시전자 — 성향 튕김에 걸리는 물건이라 튕김보다 앞선 거부임도 본다. */
    function expectNoKill(spellNo: number, runner: Run, ...extraRoomBits: number[]): void {
      const debuffItem = { magicpower: spellNo + 1, flags: F_SET(NO_FLAGS, OGOODO) }
      const h = pvpItemSetup({
        caster: { alignment: -200 },
        options: {
          roomFlags: roomFlags(RNOKIL, ...extraRoomBits),
          inventory: [makeScroll(debuffItem), makeWand(debuffItem)],
          carry: REGISTERED_CASTER,
        },
      })
      const victimBefore = h.liveRegistry.get(VICTIM)?.character
      const victimState = structuredClone(h.combatRegistry.get(VICTIM))

      expectRejected(h, runner, NO_KILL_MESSAGE)

      expect(chargeOf(h)).toBe(2)
      expect(hasScroll(h)).toBe(true)
      expect(h.liveRegistry.get(VICTIM)?.character).toBe(victimBefore)
      // 전투상태는 제자리에서 바뀌므로 참조(`expectRejected`)에 더해 값도 본다.
      expect(h.combatRegistry.get(VICTIM)).toEqual(victimState)
    }

    for (const [how, target] of [
      ['이름', { castTarget: VICTIM_NAME }],
      ['id', { characterId: VICTIM }],
    ] as const) {
      // 시전자는 FIGHTER다 — 실명·봉합구의 직업 거부와 백치술 두루마리 거부보다 안전지대 문구가 먼저다.
      it.each(DEBUFFS)(`읽어 %s 두루마리: ${how} 지목을 거부한다`, (_, spellNo) => {
        expectNoKill(spellNo, readAt(target))
      })

      it.each(DEBUFFS)(`zap %s 막대: ${how} 지목을 거부한다`, (_, spellNo) => {
        expectNoKill(spellNo, zapAt(target))
      })
    }

    it('이혼대법: 대련장을 겸한 방이어도 안전지대 문구가 먼저다', () => {
      expectNoKill(SPELL_NO.SCHARM, viaRead, RSUVIV)
      expectNoKill(SPELL_NO.SCHARM, viaZap, RSUVIV)
    })
  })

  it('피해자 전투상태가 없으면 error{internal}이고 두루마리를 소비하지 않는다', () => {
    const h = pvpItemSetup()
    h.combatRegistry.remove(VICTIM)

    const events = eventsOf(h.read(readAtVictim(), actor))

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(hasScroll(h)).toBe(true)
    expect(h.readCooldowns.remaining(CASTER, NOW)).toBe(0)
  })
})

describe('읽어·zap 사람 대상 생존 — 소비 이벤트와 피해자·관찰자 통지', () => {
  it('읽어: [magic:cast{hit, scroll}, character:stats, item:consumed, inventory:removed]', () => {
    const h = pvpItemSetup()
    const hpBefore = victimHp(h) ?? 0

    const events = eventsOf(h.read(readAtVictim(), actor))

    expect(events.map((e) => e.type)).toEqual([
      'magic:cast',
      'character:stats',
      'item:consumed',
      'inventory:removed',
    ])
    expect(events[0]).toMatchObject({
      outcome: 'hit',
      spellName: SPELL_NAME,
      targetName: VICTIM_NAME,
      killed: false,
      delivery: 'scroll',
    })
    const damage =
      events[0]?.type === 'magic:cast' && events[0].outcome === 'hit' ? events[0].damage : -1
    expect(damage).toBeGreaterThan(0)
    expect(victimHp(h)).toBe(hpBefore - damage)
    expect(hasScroll(h)).toBe(false)
    expectWire(events)
    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).toEqual([
      'magic:pvpReceived',
      'character:stats',
    ])
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([
      expect.objectContaining({ type: 'magic:pvpObserved', died: false }),
    ])
  })

  it('zap: 충전 델타가 붙고 대기 3초가 기록된다', () => {
    const h = pvpItemSetup()

    const events = eventsOf(h.zap(zapAtVictim(), actor))

    expect(events.map((e) => e.type)).toEqual([
      'magic:cast',
      'character:stats',
      'inventory:updated',
    ])
    expect(events[0]).toMatchObject({ outcome: 'hit', killed: false, delivery: 'wand' })
    expect(chargeOf(h)).toBe(1)
    expect(h.combatRegistry.get(CASTER)?.nextCastAt).toBe(NOW + ZAP_WAIT)
    expect(receivedBy(h.sendToCharacter, VICTIM)[0]).toMatchObject({
      type: 'magic:pvpReceived',
      died: false,
    })
    expect(receivedBy(h.sendToCharacter, OBSERVER).map((e) => e.type)).toEqual([
      'magic:pvpObserved',
    ])
  })
})

describe('읽어·zap·사용 사람 대상 처치 — 결과·소비 push 뒤 사망 통지(D11)', () => {
  const killSetup = () => pvpItemSetup({ victim: { hpCurrent: 1 } })

  it('읽어: 반환 undefined, 시전자 push 순서 magic:cast → stats → item:consumed → inventory:removed → 사망 통지', () => {
    const h = killSetup()
    const { read, firePvpDeath } = handlersWithDeathSpy(h)

    const result = read(readAtVictim(), actor)

    expect(result).toBeUndefined()
    const toCaster = receivedBy(h.sendToCharacter, CASTER)
    expect(toCaster.map((e) => e.type)).toEqual([
      'magic:cast',
      'character:stats',
      'item:consumed',
      'inventory:removed',
      'chat:notice',
      'world:presence',
      'world:room',
    ])
    expect(toCaster[0]).toMatchObject({
      outcome: 'hit',
      targetName: VICTIM_NAME,
      killed: true,
      delivery: 'scroll',
    })
    expectWire(toCaster)
    expect(firePvpDeath).toHaveBeenCalledTimes(1)
    expect(firePvpDeath).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: VICTIM }),
      h.room,
      NOW,
      CASTER,
    )
    const revived = h.liveRegistry.get(VICTIM)?.character
    expect(revived?.experience).toBe(VICTIM_EXP)
    expect(revived?.currentRoom).toBe(REVIVE_ROOM_ID)
    expect(hasScroll(h)).toBe(false)
  })

  it('zap: 반환 undefined, 시전자 push 순서 magic:cast → stats → inventory:updated → 사망 통지', () => {
    const h = killSetup()
    const { zap, firePvpDeath } = handlersWithDeathSpy(h)

    const result = zap(zapAtVictim(), actor)

    expect(result).toBeUndefined()
    const toCaster = receivedBy(h.sendToCharacter, CASTER)
    expect(toCaster.map((e) => e.type)).toEqual([
      'magic:cast',
      'character:stats',
      'inventory:updated',
      'chat:notice',
      'world:presence',
      'world:room',
    ])
    expect(toCaster[0]).toMatchObject({ outcome: 'hit', killed: true, delivery: 'wand' })
    expect(firePvpDeath).toHaveBeenCalledTimes(1)
    expect(chargeOf(h)).toBe(1)
    expect(receivedBy(h.sendToCharacter, VICTIM)[0]).toMatchObject({
      type: 'magic:pvpReceived',
      died: true,
    })
  })

  it('사용(두루마리 위임) 처치: 반환 undefined, error{internal} 송신 0건', () => {
    const h = killSetup()
    const { use, firePvpDeath } = handlersWithDeathSpy(h)

    const result = use(useCommand({ objectId: 'scr-1', castTarget: VICTIM_NAME }), actor)

    expect(result).toBeUndefined()
    const toCaster = receivedBy(h.sendToCharacter, CASTER)
    expect(toCaster.some((e) => e.type === 'error')).toBe(false)
    expect(toCaster[0]).toMatchObject({ type: 'magic:cast', killed: true, delivery: 'scroll' })
    expect(firePvpDeath).toHaveBeenCalledTimes(1)
  })

  it('사용(막대 위임) 처치: 반환 undefined, error{internal} 송신 0건', () => {
    const h = killSetup()
    const { use, firePvpDeath } = handlersWithDeathSpy(h)

    const result = use(useCommand({ objectId: 'wand-1', castTarget: VICTIM_NAME }), actor)

    expect(result).toBeUndefined()
    const toCaster = receivedBy(h.sendToCharacter, CASTER)
    expect(toCaster.some((e) => e.type === 'error')).toBe(false)
    expect(toCaster[0]).toMatchObject({ type: 'magic:cast', killed: true, delivery: 'wand' })
    expect(firePvpDeath).toHaveBeenCalledTimes(1)
  })

  it('처치 뒤 시전자 되쓰기가 실패하면(succeeded=false) 소비 없이 error{internal}만 push하고 사망 처리는 실행된다(#248 D18)', () => {
    const h = killSetup()
    const { read, firePvpDeath } = handlersWithDeathSpy(h)
    const removed: { entry?: ReturnType<typeof liveOf> } = {}
    // 피해자 통지 시점(시전자 되쓰기 앞)에 시전자 엔트리를 지워 되쓰기 재조회를 빈손으로 만든다
    // (offensiveAtPlayer.ts 처치 갈래의 `character === undefined`).
    h.sendToCharacter.mockImplementation((id, event) => {
      if (id === VICTIM && event.type === 'magic:pvpReceived') {
        removed.entry = h.liveRegistry.get(CASTER)
        h.liveRegistry.remove(CASTER)
      }
    })

    const result = read(readAtVictim(), actor)

    expect(result).toBeUndefined()
    // 시전자 응답은 error{internal} 하나뿐이고(소비 이벤트 없음), 뒤는 사망 통지(같은 방 퇴장·방 뷰)다.
    const toCaster = receivedBy(h.sendToCharacter, CASTER)
    expect(toCaster.map((e) => e.type)).toEqual(['error', 'world:presence', 'world:room'])
    expect(toCaster[0]).toMatchObject({ code: 'internal', correlationId: 'r1' })
    // 소비 없음 — 두루마리 파괴·충전 감소 마킹이 없고, 지워진 엔트리의 소지품이 그대로다.
    expect(h.markObjectDeleted).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    const inventory = removed.entry?.inventory ?? []
    expect(inventory.some((doc) => doc._id === 'scr-1')).toBe(true)
    expect(inventory.find((doc) => doc._id === 'wand-1')?.shotscur).toBe(2)
    expect(firePvpDeath).toHaveBeenCalledTimes(1)
    expect(h.liveRegistry.get(VICTIM)?.character.currentRoom).toBe(REVIVE_ROOM_ID)
  })

  it('시전자 송신이 던져도 피해자 사망 처리는 실행된다', () => {
    const h = killSetup()
    h.sendToCharacter.mockImplementation((id) => {
      if (id === CASTER) throw new Error('시전자 소켓 끊김')
    })

    expect(() => h.read(readAtVictim(), actor)).not.toThrow()

    expect(h.liveRegistry.get(VICTIM)?.character.currentRoom).toBe(REVIVE_ROOM_ID)
  })
})

describe('읽어·zap 사람 대상 명령 단계 spell_fail', () => {
  it('읽어: magic:cast{failed} 뒤 두루마리를 파괴하고 피해자는 불변·무통지', () => {
    const h = pvpItemSetup({ options: { rng: maxRollRng } })
    const hpBefore = victimHp(h)

    const events = eventsOf(h.read(readAtVictim(), actor))

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'item:consumed', 'inventory:removed'])
    expect(events[0]).toEqual({
      type: 'magic:cast',
      outcome: 'failed',
      spellName: SPELL_NAME,
      delivery: 'scroll',
    })
    expect(hasScroll(h)).toBe(false)
    expect(victimHp(h)).toBe(hpBefore)
    expect(receivedBy(h.sendToCharacter, VICTIM)).toEqual([])
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([])
  })

  it('zap: magic:cast{failed} 뒤 충전 1을 쓰고 피해자는 불변', () => {
    const h = pvpItemSetup({ options: { rng: maxRollRng } })
    const hpBefore = victimHp(h)

    const events = eventsOf(h.zap(zapAtVictim(), actor))

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'inventory:updated'])
    expect(events[0]).toMatchObject({ outcome: 'failed', delivery: 'wand' })
    expect(chargeOf(h)).toBe(1)
    expect(victimHp(h)).toBe(hpBefore)
    expect(receivedBy(h.sendToCharacter, VICTIM)).toEqual([])
  })
})

describe('읽어·zap 사람 대상 디버프(스펙 §3.3) — 적용·소비·통지', () => {
  it('zap 혼동 막대: 피해자 대기 덮어쓰기, 충전 1 소비, 피해자·관찰자 통지', () => {
    // 최소 굴림 — 명령 단계 spell_fail 통과 → 혼동 spell_fail 통과 → dice(2,5) 1·1 = 2 → max(5, 2) = 5.
    const h = pvpItemSetup({
      options: { inventory: [makeWand({ magicpower: SPELL_NO.SBEFUD + 1 })] },
    })

    const events = eventsOf(h.zap(zapAtVictim(), actor))

    expect(events.map((e) => e.type)).toEqual([
      'magic:cast',
      'character:stats',
      'inventory:updated',
    ])
    expect(events[0]).toMatchObject({
      outcome: 'debuffed',
      effect: 'befuddle',
      targetName: VICTIM_NAME,
      resisted: false,
      delivery: 'wand',
    })
    expect(chargeOf(h)).toBe(1)
    expect(h.combatRegistry.get(VICTIM)?.nextAttackAt).toBe(NOW + 5)
    expect(h.combatRegistry.get(VICTIM)?.nextCastAt).toBe(NOW + 5)
    expect(receivedBy(h.sendToCharacter, VICTIM)).toEqual([
      expect.objectContaining({ type: 'magic:debuffReceived', effect: 'befuddle' }),
    ])
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([
      expect.objectContaining({ type: 'magic:debuffObserved', targetName: VICTIM_NAME }),
    ])
    expectWire(events)
  })

  it('읽어 공포 두루마리: 피해자 문서에 공포, 두루마리 소비, 피해자 stats·관찰자 통지', () => {
    const h = pvpItemSetup({
      options: { inventory: [makeScroll({ magicpower: SPELL_NO.SFEARS + 1 })] },
    })

    const events = eventsOf(h.read(readAtVictim(), actor))

    expect(events.map((e) => e.type)).toEqual([
      'magic:cast',
      'character:stats',
      'item:consumed',
      'inventory:removed',
    ])
    expect(events[0]).toMatchObject({ outcome: 'debuffed', effect: 'fear', delivery: 'scroll' })
    expect(hasScroll(h)).toBe(false)
    expect(h.liveRegistry.get(VICTIM)?.character.statusEffects?.fear?.until).toBeGreaterThan(NOW)
    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).toEqual([
      'magic:debuffReceived',
      'character:stats',
    ])
    expect(receivedBy(h.sendToCharacter, OBSERVER).map((e) => e.type)).toEqual([
      'magic:debuffObserved',
    ])
    expectWire(events)
  })
})
