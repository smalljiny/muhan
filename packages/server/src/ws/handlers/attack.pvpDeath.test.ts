import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  SPELL_NO,
  resolveEffectiveHpMax,
  serverEventSchema,
  type Character,
  type ObjectInstance,
} from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { floorInstanceIdOf } from '../../items/toFloorItem.js'
import { ARMOR, SHARP, WIELD_SLOT } from '../../items/taxonomy.js'
import {
  DOUBLE_STRIKER,
  NOW,
  WEAPON_DROP_NOTICES,
  attackCommand,
  dropsThenHits,
  receivedBy,
  receivedByOthers,
  run,
  setup,
  type AttackHarness,
  type SetupOptions,
} from './attack.testutil.js'
import { skipWorldNotices } from '../worldNotice.testutil.js'

// 하네스가 `composeCharacterFlags` 호출 계수를 초기화하므로 attack.test.ts와 같은 부분 mock(실 구현 위임)을 둔다.
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

/**
 * 근접 공격의 사람 대상 사망 갈래(pvp-gate-opening 스펙 §3.5-4, D10·D11·D18).
 *
 * 핸들러는 공격자 이벤트를 먼저 push하고 `notifyPlayerDeath`(PvP 사망 seam 클로저)를 부른 뒤 아무것도 반환하지
 * 않는다. 사망 seam·부활 방·presence 방송기·방 송신기는 실 구현이다(하네스 `reviveRoom`).
 * 이름·flags는 정적 리졸버로 준다 — `liveRegistry.get` 계수가 핸들러·seam의 조회만 센다.
 */

const ATTACKER = 'char-1'
const VICTIM = 'char-2'
const OBSERVER = 'char-3'
const NAMES: ReadonlyMap<string, string> = new Map([
  [ATTACKER, '공격자'],
  [VICTIM, '홍길동'],
  [OBSERVER, '구경꾼'],
])
const names = (id: string): string | undefined => NAMES.get(id)
const REVIVE_ROOM_ID = 1008
const VICTIM_EXP = 5000
const SINVIS_KEY = String(SPELL_NO.SINVIS)

const sword: ObjectInstance = makeObjectInstance({
  _id: 'obj-sword',
  name: '장검',
  owner: { type: 'character', id: VICTIM },
  type: SHARP,
  equipped: true,
  slot: WIELD_SLOT,
  ndice: 1,
  sdice: 6,
  shotsmax: 10,
  shotscur: 10,
})
const plate: ObjectInstance = makeObjectInstance({
  _id: 'obj-plate',
  name: '갑옷',
  owner: { type: 'character', id: VICTIM },
  type: ARMOR,
  equipped: true,
  slot: 0,
  armor: 1,
})

function attacker(over: Partial<Character> = {}): Character {
  return makeCharacter({ _id: ATTACKER, name: '공격자', chaos: true, ...over })
}

/** HP 1 피해자 — 한 대로 죽는다. */
const victim = (): Character =>
  makeCharacter({
    _id: VICTIM,
    name: '홍길동',
    accountId: 'acc-2',
    chaos: true,
    hpCurrent: 1,
    experience: VICTIM_EXP,
  })
const observer = (): Character =>
  makeCharacter({ _id: OBSERVER, name: '구경꾼', accountId: 'acc-3' })

function deathSetup(options: SetupOptions = {}): AttackHarness {
  return setup({
    character: attacker(),
    others: [victim(), observer()],
    othersInCombat: true,
    otherInventories: { [VICTIM]: [sword, plate] },
    resolveCharacterName: names,
    reviveRoom: makeRoom({ roomId: REVIVE_ROOM_ID, name: '부활의 방' }),
    ...options,
  })
}

/** 한 캐릭터의 `n`번째 `liveRegistry.get`만 미등록으로 돌려준다(나머지는 실제 레지스트리 값). */
function failNthGet(h: AttackHarness, characterId: string, n: number): void {
  let reads = 0
  h.liveGet.mockImplementation((id) => {
    if (id === characterId && ++reads === n) return undefined
    return h.liveRegistry.list().find((entry) => entry.character._id === id)
  })
}

describe('사람 대상 사망 — 반환과 소켓별 순서(D10·D11)', () => {
  it('핸들러는 빈 배열을 반환하고 모든 이벤트를 push한다', () => {
    const h = deathSetup()

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
    for (const [, event] of h.sendToCharacter.mock.calls) {
      expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
    }
  })

  it('공격자는 pvpAttacked{died} → stats → 피해자 퇴장 presence → world:room 순서로 받는다', () => {
    const h = deathSetup()

    run(h.handler, attackCommand('홍길동'))
    skipWorldNotices(h.sendToCharacter)

    const toAttacker = receivedBy(h.sendToCharacter, ATTACKER)
    expect(toAttacker.map((e) => e.type)).toEqual([
      'combat:pvpAttacked',
      'character:stats',
      'world:presence',
      'world:room',
    ])
    expect(toAttacker[0]).toMatchObject({
      type: 'combat:pvpAttacked',
      target: { characterId: VICTIM, name: '홍길동' },
      died: true,
    })
    expect(toAttacker[2]).toMatchObject({ change: { change: 'exited' } })
  })

  it('공격자는 빈 막대를 받는다 — 되살아난 뒤의 체력이 아니다', () => {
    const h = deathSetup()

    run(h.handler, attackCommand('홍길동'))

    const revived = h.liveRegistry.get(VICTIM)?.character
    if (revived === undefined) throw new Error('피해자 엔트리 없음')
    expect(revived.hpCurrent).toBe(resolveEffectiveHpMax(revived, NOW))
    expect(receivedBy(h.sendToCharacter, ATTACKER)[0]).toMatchObject({
      died: true,
      targetHealth: { cells: 0, tier: 'red' },
    })
    const others = receivedByOthers(h.sendToCharacter, ATTACKER)
    expect(others.length).toBeGreaterThan(0)
    expect(JSON.stringify(others)).not.toContain('targetHealth')
  })

  it('투명을 풀었으면 공격자 push 선두에 world:unveiled가 온다', () => {
    const h = deathSetup({
      character: attacker({ buffs: { [SINVIS_KEY]: { until: NOW + 30 } } }),
      invisibilityRelease: true,
    })

    run(h.handler, attackCommand('홍길동'))
    skipWorldNotices(h.sendToCharacter)

    expect(receivedBy(h.sendToCharacter, ATTACKER).map((e) => e.type)).toEqual([
      'world:unveiled',
      'combat:pvpAttacked',
      'character:stats',
      'world:presence',
      'world:room',
    ])
  })

  it('피해자는 pvpReceived{died} → 부활 알림 → inventory:snapshot{death} → stats 순서로 받는다', () => {
    const h = deathSetup()

    run(h.handler, attackCommand('홍길동'))
    skipWorldNotices(h.sendToCharacter)

    const toVictim = receivedBy(h.sendToCharacter, VICTIM)
    expect(toVictim.map((e) => e.type)).toEqual([
      'combat:pvpReceived',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    expect(toVictim[0]).toMatchObject({
      type: 'combat:pvpReceived',
      attacker: { characterId: ATTACKER, name: '공격자' },
      died: true,
    })
    expect(toVictim[1]).toMatchObject({ type: 'world:room', roomId: REVIVE_ROOM_ID })
    expect(toVictim[2]).toMatchObject({ type: 'inventory:snapshot', reason: 'death' })
  })

  it('관찰자는 pvpObserved{died} → presence → world:room 순서로 받는다', () => {
    const h = deathSetup()

    run(h.handler, attackCommand('홍길동'))
    skipWorldNotices(h.sendToCharacter)

    const toObserver = receivedBy(h.sendToCharacter, OBSERVER)
    expect(toObserver.map((e) => e.type)).toEqual([
      'combat:pvpObserved',
      'world:presence',
      'world:room',
    ])
    expect(toObserver[0]).toMatchObject({ died: true })
  })
})

describe('사람 대상 사망 — 무기 떨굼 알림', () => {
  /** 먼저 떨어뜨리고 뒤의 맨손 타격으로 죽인다. */
  const dropThenKillSetup = (): AttackHarness =>
    deathSetup({ ...dropsThenHits(), character: attacker(DOUBLE_STRIKER) })

  it('공격자는 떨굼 알림을 스탯과 피해자의 사망 알림보다 먼저 받는다', () => {
    const h = dropThenKillSetup()

    const events = run(h.handler, attackCommand('홍길동'))

    // 반환이 비어 있으므로 push 기록이 공격자가 받는 전부이고 그 순서다.
    expect(events).toEqual([])
    const toAttacker = receivedBy(h.sendToCharacter, ATTACKER)
    expect(toAttacker.map((e) => e.type)).toEqual([
      'combat:pvpAttacked',
      'inventory:updated',
      'combat:weaponDropped',
      'character:stats',
      'chat:notice',
      'world:presence',
      'world:room',
    ])
    expect(toAttacker[0]).toMatchObject({ died: true, fumble: true })
    expect(toAttacker.slice(1, 3)).toEqual(WEAPON_DROP_NOTICES)
  })

  it('피해자와 관찰자는 떨굼 알림을 받지 않는다', () => {
    const h = dropThenKillSetup()

    run(h.handler, attackCommand('홍길동'))
    skipWorldNotices(h.sendToCharacter)

    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).toEqual([
      'combat:pvpReceived',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    expect(receivedBy(h.sendToCharacter, OBSERVER).map((e) => e.type)).toEqual([
      'combat:pvpObserved',
      'world:presence',
      'world:room',
    ])
  })

  it('공격자 재조회가 실패하면 떨굼 알림 없이 오류만 먼저 받는다', () => {
    const h = dropThenKillSetup()
    failNthGet(h, ATTACKER, 2)

    run(h.handler, attackCommand('홍길동'))
    skipWorldNotices(h.sendToCharacter)

    expect(receivedBy(h.sendToCharacter, ATTACKER).map((e) => e.type)).toEqual([
      'error',
      'world:presence',
      'world:room',
    ])
  })
})

describe('사람 대상 사망 — PvP 사망 규칙(D9)', () => {
  it('피해자는 경험치를 잃지 않고 부활 방으로 가며 착용품이 사망한 방 바닥으로 간다', () => {
    const h = deathSetup()
    const firePvpDeath = vi.spyOn(h.deps, 'firePvpDeath')

    run(h.handler, attackCommand('홍길동'))

    expect(firePvpDeath).toHaveBeenCalledTimes(1)
    expect(firePvpDeath).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: VICTIM }),
      h.room,
      NOW,
      ATTACKER,
    )
    const revived = h.liveRegistry.get(VICTIM)?.character
    expect(revived?.experience).toBe(VICTIM_EXP)
    expect(revived?.currentRoom).toBe(REVIVE_ROOM_ID)
    expect(h.room.occupants.has(VICTIM)).toBe(false)
    expect(h.room.items.map((item) => item.instanceId)).toEqual(
      expect.arrayContaining([floorInstanceIdOf(sword._id), floorInstanceIdOf(plate._id)]),
    )
  })

  it('피해 뒤에도 공격자 쿨다운은 now + 기본 + 3이다', () => {
    const h = deathSetup()

    run(h.handler, attackCommand('홍길동'))

    expect(h.combatRegistry.get(ATTACKER)?.nextAttackAt).toBe(NOW + 1 + 3)
  })
})

describe('사람 대상 사망 — 공격자 쪽 실패와 무관한 피해자 처리(D18)', () => {
  it('공격자 재조회가 실패하면 로그 1건과 error{internal}을 push하고 피해자 사망 처리는 실행된다', () => {
    const h = deathSetup()
    const firePvpDeath = vi.spyOn(h.deps, 'firePvpDeath')
    // 공격자 조회: (3) 사전 조회 1회 → (12) 재조회 2회째.
    failNthGet(h, ATTACKER, 2)

    const events = run(h.handler, attackCommand('홍길동'))
    skipWorldNotices(h.sendToCharacter)

    expect(events).toEqual([])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    const toAttacker = receivedBy(h.sendToCharacter, ATTACKER)
    expect(toAttacker[0]).toMatchObject({ type: 'error', code: 'internal' })
    expect(toAttacker.map((e) => e.type)).not.toContain('combat:pvpAttacked')
    expect(firePvpDeath).toHaveBeenCalledTimes(1)
    expect(h.liveRegistry.get(VICTIM)?.character.currentRoom).toBe(REVIVE_ROOM_ID)
    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).toEqual([
      'combat:pvpReceived',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
  })

  it('공격자 송신이 던져도 피해자 사망 처리는 실행된다', () => {
    const h = deathSetup()
    h.sendToCharacter.mockImplementation((id) => {
      if (id === ATTACKER) throw new Error('공격자 소켓 끊김')
    })

    expect(() => run(h.handler, attackCommand('홍길동'))).not.toThrow()
    skipWorldNotices(h.sendToCharacter)

    expect(h.logger.error).toHaveBeenCalled()
    expect(h.liveRegistry.get(VICTIM)?.character.currentRoom).toBe(REVIVE_ROOM_ID)
    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).toEqual([
      'combat:pvpReceived',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    expect(receivedBy(h.sendToCharacter, OBSERVER).map((e) => e.type)).toEqual([
      'combat:pvpObserved',
      'world:presence',
      'world:room',
    ])
  })
})
