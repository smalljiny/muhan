import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  emptySpellStore,
  neededExpForDisplay,
  resolveHpMax,
  resolveMpMax,
  setKnown,
  type ServerEvent,
} from 'shared'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { HEALTH_MESSAGES } from '../../info/statusSheet.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { BODY } from '../../items/taxonomy.js'
import { F_SET, OCONTN, OWTLES } from '../../world/hexFlags.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { NOW, actor, ruleError, setupInfo, type InfoHarness } from './infoCommand.testutil.js'

/**
 * info:query 건강(health, command4.c:30-108)·정보(info, command4.c:234-384) — status-health-info-commands
 * 스펙 §3.3 건강·정보 단계.
 *
 * 단계: 라이브·방 해석 → P-flag 합성 → 실명(PBLIND) 거부 → 값 모으기(유효 hp·mp 최대치, 방어력, 상태 표지 —
 * 최면은 전투상태 `charmedUntil`, 경험치 게이지) → 결과 1건. 상태를 바꾸지 않는다. 하네스 캐릭터는
 * `무한도사`(class 4, level 7, 민첩 18 → bonus 2 → 기본 방어도 90)다. 정보는 실명 검사 없이 같은 공통 값에
 * 능력치·무게·개수·숙련·주문·효과를 더한다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

type HealthResult = Extract<ServerEvent, { type: 'info:result'; action: 'health' }>
type InfoSheetResult = Extract<ServerEvent, { type: 'info:result'; action: 'info' }>

const NO_MARKERS = {
  hidden: false,
  poisoned: false,
  charmed: false,
  silenced: false,
  diseased: false,
}

/** 건강 결과 1건을 꺼낸다. */
function health(h: InfoHarness): HealthResult {
  const events = h.run({ action: 'health' })
  expect(events).toHaveLength(1)
  const [event] = events
  if (event?.type !== 'info:result' || event.action !== 'health')
    throw new Error('건강 결과가 아니다')
  return event
}

/** 정보 결과 1건을 꺼낸다. */
function info(h: InfoHarness): InfoSheetResult {
  const events = h.run({ action: 'info' })
  expect(events).toHaveLength(1)
  const [event] = events
  if (event?.type !== 'info:result' || event.action !== 'info')
    throw new Error('정보 결과가 아니다')
  return event
}

/** 행위자 전투상태를 `charmedUntil`과 함께 등록한다. */
function registerCharmed(h: InfoHarness, charmedUntil: number): void {
  const live = h.liveRegistry.get(actor.characterId)
  if (live === undefined) throw new Error('행위자 라이브 엔트리가 없다')
  h.combatRegistry.register({ ...assemblePlayerCombatState(live, ''), charmedUntil })
}

describe('건강 health — 거부', () => {
  it('실명이면 실명 원문 거부 1건만 돌려준다(다른 이벤트 없음)', () => {
    const h = setupInfo({ character: { statusEffects: { blind: { until: NOW + 10 } } } })

    expect(h.run({ action: 'health' })).toEqual([ruleError(HEALTH_MESSAGES.blind)])
  })

  it('라이브 상태를 해석하지 못하면 error{internal}이다', () => {
    const h = setupInfo({ roomless: true })

    const [event] = h.run({ action: 'health' })
    expect(event).toMatchObject({ type: 'error', code: 'internal', correlationId: 'q1' })
  })
})

describe('건강 health — 결과', () => {
  it('기본 캐릭터 값을 그대로 싣고 묘사는 빈 문자열이다', () => {
    const h = setupInfo({ character: { level: 7, class: 4, experience: 500, gold: 321 } })

    expect(health(h)).toEqual({
      type: 'info:result',
      action: 'health',
      name: '무한도사',
      level: 7,
      class: 4,
      markers: NO_MARKERS,
      hpCurrent: 42,
      hpMax: resolveHpMax({ class: 4, level: 7 }),
      mpCurrent: 5,
      mpMax: resolveMpMax({ class: 4, level: 7 }),
      defense: 10,
      expLabel: 'goal',
      expValue: neededExpForDisplay(7) - 500,
      gold: 321,
      description: '',
    })
  })

  it('상태를 바꾸지 않는다(마킹·송신 없음)', () => {
    const h = setupInfo()

    health(h)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('잠력격발 중이면 hpMax·mpMax가 각각 +100이다', () => {
    const base = health(setupInfo())
    const upDmg = health(
      setupInfo({ character: { upDmg: { until: NOW + 50, readyAt: NOW + 500 } } }),
    )

    expect(upDmg.hpMax).toBe(base.hpMax + 100)
    expect(upDmg.mpMax).toBe(base.mpMax + 100)
  })

  it('방어력은 100 - computeAc — 착용 방어구 armor와 PPROTE(-10)가 든다', () => {
    const armor = makeObjectInstance({ _id: 'obj-armor', equipped: true, slot: BODY, armor: 5 })
    const unworn = makeObjectInstance({ _id: 'obj-unworn', armor: 30 })
    const protect = { buffs: { [String(SPELL_NO.SPROTE)]: { until: NOW + 100 } } }

    expect(health(setupInfo({ inventory: [armor, unworn] })).defense).toBe(15)
    expect(health(setupInfo({ inventory: [armor, unworn], character: protect })).defense).toBe(25)
  })

  it('초인(class 10)은 1억 초과분을 향상치로 싣는다', () => {
    const h = setupInfo({ character: { class: 10, level: 200, experience: 100_000_500 } })

    expect(health(h)).toMatchObject({ class: 10, expLabel: 'advance', expValue: 500 })
  })
})

describe('건강 health — 상태 표지', () => {
  it.each([
    ['hidden', { hidden: { until: NOW + 100 } }],
    ['poisoned', { statusEffects: { poison: { until: NOW + 100, interval: 5 } } }],
    ['silenced', { statusEffects: { silence: { until: NOW + 100 } } }],
    ['diseased', { statusEffects: { disease: { until: NOW + 100, interval: 5 } } }],
  ] as const)('%s 표지는 캐릭터 상태 필드에서 켜진다', (marker, character) => {
    const h = setupInfo({ character })

    expect(health(h).markers).toEqual({ ...NO_MARKERS, [marker]: true })
  })

  it('전투상태가 없으면 최면 표지가 꺼져 있다', () => {
    expect(health(setupInfo()).markers).toEqual(NO_MARKERS)
  })

  it.each([
    ['0', 0, false],
    ['과거', NOW - 1, false],
    ['현재', NOW, true],
    ['미래', NOW + 10, true],
  ])('전투상태 charmedUntil %s(%i) → 최면 %s', (_label, charmedUntil, charmed) => {
    const h = setupInfo()
    registerCharmed(h, charmedUntil)

    expect(health(h).markers).toEqual({ ...NO_MARKERS, charmed })
  })

  it('다섯 표지가 함께 켜질 수 있다', () => {
    const h = setupInfo({
      character: {
        hidden: { until: NOW + 100 },
        statusEffects: {
          poison: { until: NOW + 100, interval: 5 },
          silence: { until: NOW + 100 },
          disease: { until: NOW + 100, interval: 5 },
        },
      },
    })
    registerCharmed(h, NOW + 10)

    expect(health(h).markers).toEqual({
      hidden: true,
      poisoned: true,
      charmed: true,
      silenced: true,
      diseased: true,
    })
  })
})

describe('정보 info — 결과', () => {
  it('실명이어도 정보 결과를 돌려준다(실명 검사 없음)', () => {
    const h = setupInfo({ character: { statusEffects: { blind: { until: NOW + 10 } } } })

    expect(info(h)).toMatchObject({ type: 'info:result', action: 'info', name: '무한도사' })
  })

  it('기본 캐릭터 값과 공통 값(유효 최대치·방어력)을 싣고 무기 숙련 다섯 칸은 0이다', () => {
    const h = setupInfo({
      character: { level: 7, class: 4, race: 2, experience: 500, gold: 321, alignment: 0 },
    })

    expect(info(h)).toEqual({
      type: 'info:result',
      action: 'info',
      name: '무한도사',
      level: 7,
      class: 4,
      race: 2,
      chaos: false,
      alignmentBand: 'neutral',
      stats: [16, 18, 12, 10, 14],
      hpCurrent: 42,
      hpMax: resolveHpMax({ class: 4, level: 7 }),
      mpCurrent: 5,
      mpMax: resolveMpMax({ class: 4, level: 7 }),
      experience: 500,
      expRemaining: neededExpForDisplay(7) - 500,
      gold: 321,
      defense: 10,
      weight: 0,
      itemCount: 0,
      weaponProficiency: [0, 0, 0, 0, 0],
      realmProficiency: [0, 0, 0, 0],
      spells: [],
      effects: [],
      questProgress: 0,
      playedSeconds: 0,
    })
  })

  it('자기 강화 기술(기공집결) 중이면 유효 능력치 — 힘 +3을 싣는다', () => {
    const power = { selfBuffs: { power: { until: NOW + 60, readyAt: NOW + 600 } } }

    expect(info(setupInfo({ character: power })).stats).toEqual([19, 18, 12, 10, 14])
  })

  it('itemCount는 착용 수 + 미착용 수 + 미착용 보따리 내용물 수이고 OWTLES 미착용 무게는 빠진다', () => {
    const owner = { type: 'character', id: actor.characterId } as const
    const worn = makeObjectInstance({
      _id: 'obj-worn',
      owner,
      equipped: true,
      slot: BODY,
      weight: 7,
    })
    const inner = [1, 2].map((n) => makeObjectInstance({ _id: `obj-in-${n}`, weight: 3 }))
    const bag = makeObjectInstance({
      _id: 'obj-bag',
      owner,
      weight: 5,
      flags: F_SET(NO_FLAGS, OCONTN),
      shotscur: 2,
      contains: inner,
    })
    const feather = makeObjectInstance({
      _id: 'obj-feather',
      owner,
      weight: 50,
      flags: F_SET(NO_FLAGS, OWTLES),
    })

    // 착용 1 + 미착용 2(보따리·깃털) + 보따리 내용물 2.
    expect(info(setupInfo({ inventory: [worn, bag, feather] }))).toMatchObject({
      itemCount: 5,
      weight: 7 + 5 + 3 + 3,
    })
  })

  it('realmProficiency는 realm 누적 경험치의 mprofic(땅·바람·불·물)이다', () => {
    const h = setupInfo({ character: { class: 4, realm: [1024, 40_000, 0, 80_000] } })

    expect(info(h).realmProficiency).toEqual([10, 20, 0, 30])
  })

  it('spells는 아는 주문 이름을 정렬하고 effects는 원본 순서(성현진·발광·수호진)다', () => {
    const spells = setKnown(setKnown(emptySpellStore(), SPELL_NO.SVIGOR), SPELL_NO.SHURTS)
    const buffs = {
      [String(SPELL_NO.SPROTE)]: { until: NOW + 100 },
      [String(SPELL_NO.SLIGHT)]: { until: NOW + 100 },
      [String(SPELL_NO.SBLESS)]: { until: NOW + 100 },
    }

    expect(info(setupInfo({ character: { spells, buffs } }))).toMatchObject({
      spells: ['삭풍', '회복'],
      effects: ['bless', 'light', 'protect'],
    })
  })

  it('초인도 expRemaining은 목표치 식이고 목표를 넘으면 0이다', () => {
    const caretaker = { class: 10, level: 200, experience: 100_000_500 }
    const over = { level: 7, experience: neededExpForDisplay(7) + 1 }

    expect(info(setupInfo({ character: caretaker })).expRemaining).toBe(
      neededExpForDisplay(200) - 100_000_500,
    )
    expect(info(setupInfo({ character: over })).expRemaining).toBe(0)
  })

  it.each([
    [-101, false, 'evil'],
    [100, true, 'neutral'],
    [101, false, 'good'],
  ] as const)('성향 %i·혼돈 %s → alignmentBand %s', (alignment, chaos, band) => {
    const h = setupInfo({ character: { alignment, chaos } })

    expect(info(h)).toMatchObject({ chaos, alignmentBand: band })
  })
})
