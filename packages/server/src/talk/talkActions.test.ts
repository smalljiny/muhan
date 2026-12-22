import { describe, it, expect } from 'vitest'
import { maxWeight, type CarrierState, type SocialActionVerb } from 'shared'
import { CARETAKER, DM, INVINCIBLE, SUB_DM } from '../combat/constants.js'
import { carryState } from '../items/carryState.js'
import { OENCHA, ORENCH } from '../items/flags.js'
import { makeObjectTemplate } from '../items/objectFixtures.testutil.js'
import { instantiateObjectTemplate, type ObjectTemplate } from '../items/objectTemplate.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { MDINVI, MNOCIR, OWTLES, PDMINV, PINVIS } from '../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { createScriptedMrand } from '../world/scriptedMrand.testutil.js'
import { judgeGive, planSocial, type GiveOutcome, type SocialPlan } from './talkActions.js'

/**
 * 대화 행동 계획 표 테스트 — 원본 `talk_action`(command8.c:883-1015)의 행동(A2)·주기(G3~G7)와 몬스터가
 * 행위자인 `action`(action.c:43-)의 갈래를 행마다 고정한다(monster-keyword-talk §1.1.2·§1.1.4·§3.11).
 */

const KISS = '뽀뽀'
const TARGETED: SocialPlan = { kind: 'targeted', verb: KISS }
/** 대상을 못 찾으면 부사 자리에 행동 이름이 들어간다. */
const UNSEEN: SocialPlan = { kind: 'untargeted', verb: KISS, modifier: KISS }
const UNTARGETED: SocialPlan = { kind: 'untargeted', verb: KISS, modifier: undefined }

interface SocialRow {
  readonly name: string
  readonly verb?: SocialActionVerb
  readonly creature?: readonly number[]
  readonly player?: readonly number[]
  readonly playerClass?: number
  readonly targetPlayer?: boolean
  readonly expected: SocialPlan
}

const SOCIAL_ROWS: readonly SocialRow[] = [
  { name: '보이는 플레이어 → 대상 있음 // action.c:81-103', expected: TARGETED },
  {
    name: 'PINVIS + MDINVI 없음 → 못 봄, 부사 = 행동 이름 // action.c:85-101, creature.c:44-46',
    player: [PINVIS],
    expected: UNSEEN,
  },
  {
    name: 'PINVIS + MDINVI → 봄 // action.c:85-103, creature.c:44-46',
    creature: [MDINVI],
    player: [PINVIS],
    expected: TARGETED,
  },
  ...[CARETAKER, SUB_DM, DM].map((playerClass) => ({
    name: `class ${playerClass} + PDMINV → MDINVI여도 못 봄 // action.c:85-101, creature.c:40-43`,
    creature: [MDINVI],
    player: [PDMINV],
    playerClass,
    expected: UNSEEN,
  })),
  {
    name: 'class 10 + PINVIS·PDMINV → MDINVI여도 못 봄 // action.c:85-101, creature.c:40-46',
    creature: [MDINVI],
    player: [PINVIS, PDMINV],
    playerClass: CARETAKER,
    expected: UNSEEN,
  },
  {
    name: '`생각`은 보여도 대상을 찾지 않음 → 부사 = 행동 이름 // action.c:92·254-256',
    verb: '생각',
    expected: { kind: 'untargeted', verb: '생각', modifier: '생각' },
  },
  {
    name: '`부끄러`는 대상을 찾아도 대상 없는 문구 → 기본 부사 // action.c:93-103·257-259',
    verb: '부끄러',
    expected: { kind: 'untargeted', verb: '부끄러', modifier: undefined },
  },
  {
    name: 'class 9 + PDMINV → 봄(운영진 미만) // action.c:85-103, creature.c:40-43',
    player: [PDMINV],
    playerClass: INVINCIBLE,
    expected: TARGETED,
  },
  {
    name: 'class 10 + PDMINV 없음 → 봄 // action.c:85-103, creature.c:40-43',
    playerClass: CARETAKER,
    expected: TARGETED,
  },
  {
    name: '대상 없음 → 기본 부사 // action.c:81',
    targetPlayer: false,
    expected: UNTARGETED,
  },
  {
    name: '대상 없음이면 안 보이는 플레이어여도 기본 부사 // action.c:81',
    player: [PINVIS],
    targetPlayer: false,
    expected: UNTARGETED,
  },
  {
    name: 'MNOCIR(= PSILNC 비트) + 대상 있음 → 행동 없음 // action.c:60-63',
    creature: [MNOCIR],
    expected: { kind: 'none' },
  },
  {
    name: 'MNOCIR + 대상 없음 → 행동 없음 // action.c:60-63',
    creature: [MNOCIR],
    targetPlayer: false,
    expected: { kind: 'none' },
  },
]

describe('planSocial — 원본 줄 번호 대조', () => {
  it.each(SOCIAL_ROWS)(
    'A2 $name',
    ({
      verb = KISS,
      creature = [],
      player = [],
      playerClass = 1,
      targetPlayer = true,
      expected,
    }) => {
      const plan = planSocial({
        creatureFlags: flagsHex(...creature),
        verb,
        targetPlayer,
        playerFlags: flagsHex(...player),
        playerClass,
      })
      expect(plan).toStrictEqual(expected)
    },
  )
})

const EMPTY_CARRIER = carryState({ character: makeCharacter(), inventory: [] }, NO_FLAGS)
const MAX_WEIGHT = maxWeight(EMPTY_CARRIER.context)
const ITEM_WEIGHT = 10

function carrier(overrides: Partial<CarrierState> = {}): CarrierState {
  return { ...EMPTY_CARRIER, ...overrides }
}

const KEY = makeObjectTemplate({ objnum: 867, name: '열쇠', weight: ITEM_WEIGHT, pdice: 1 })
const RANDOM_KEY: ObjectTemplate = { ...KEY, flags: flagsHex(ORENCH) }
const QUEST_KEY: ObjectTemplate = { ...KEY, questnum: 6 }

interface GiveRow {
  readonly name: string
  readonly template: ObjectTemplate | undefined
  readonly carrier?: Partial<CarrierState>
  /** `mrand(1,100)` 굴림 값. 없으면 굴림이 없어야 한다. */
  readonly rolls?: readonly number[]
  /** 이미 완료한 임무 번호. */
  readonly done?: readonly number[]
  readonly expected: GiveOutcome['kind']
}

const AT_WEIGHT = MAX_WEIGHT - ITEM_WEIGHT

const GIVE_ROWS: readonly GiveRow[] = [
  {
    name: 'G3 템플릿 없음 // command8.c:977-978·1007-1008',
    template: undefined,
    carrier: { invCount: 151 },
    expected: 'no-template',
  },
  {
    name: 'G5 개수 150 통과 // command8.c:982-986',
    template: KEY,
    carrier: { invCount: 150 },
    expected: 'give',
  },
  {
    name: 'G5 개수 151 거부 // command8.c:982-986',
    template: KEY,
    carrier: { invCount: 151 },
    expected: 'full',
  },
  {
    name: 'G5 무게 합 = 상한 통과 // command8.c:982-986',
    template: KEY,
    carrier: { weightCarried: AT_WEIGHT },
    expected: 'give',
  },
  {
    name: 'G5 무게 합 = 상한 + 1 거부 // command8.c:982-986',
    template: KEY,
    carrier: { weightCarried: AT_WEIGHT + 1 },
    expected: 'full',
  },
  {
    name: 'G5 OWTLES여도 받는 아이템 자신의 무게는 센다 // command8.c:982-986',
    template: { ...KEY, flags: flagsHex(OWTLES) },
    carrier: { weightCarried: AT_WEIGHT + 1 },
    expected: 'full',
  },
  {
    name: 'G4가 G5보다 먼저 — 거부돼도 굴린다 // command8.c:979-986',
    template: RANDOM_KEY,
    carrier: { invCount: 151 },
    rolls: [50],
    expected: 'full',
  },
  {
    name: 'G5가 G6보다 먼저 — 완료한 임무 아이템도 한도 거부 // command8.c:982-992',
    template: QUEST_KEY,
    carrier: { invCount: 151 },
    done: [6],
    expected: 'full',
  },
  {
    name: 'G6 완료한 임무 아이템(questnum 6) 거부 // command8.c:988-992',
    template: QUEST_KEY,
    done: [6],
    expected: 'quest-item',
  },
  {
    name: 'G6 완료하지 않은 임무 아이템 통과 // command8.c:993-1003',
    template: QUEST_KEY,
    done: [5, 7],
    expected: 'give',
  },
  {
    name: 'G6 경계 questnum 1 완료면 거부 // command8.c:988-992',
    template: { ...KEY, questnum: 1 },
    done: [1],
    expected: 'quest-item',
  },
]

describe('judgeGive — 원본 줄 번호 대조', () => {
  const isQuestDone = (): boolean => false

  it.each(GIVE_ROWS)('$name', ({ template, carrier: state, rolls = [], done = [], expected }) => {
    const mrand = createScriptedMrand(rolls)
    const outcome = judgeGive({
      template,
      carrier: carrier(state),
      rng: mrand.rng,
      isQuestDone: (questnum) => done.includes(questnum),
    })
    expect(outcome.kind).toBe(expected)
    expect(mrand.remaining()).toBe(0)
  })

  it('G7 정상 — ORENCH가 없으면 굴리지 않고 템플릿 값 그대로 준다 // command8.c:1002', () => {
    const { rng } = createScriptedMrand([])
    const outcome = judgeGive({ template: KEY, carrier: carrier(), rng, isQuestDone })
    expect(outcome).toEqual({ kind: 'give', item: instantiateObjectTemplate(KEY, 'talk:867') })
  })

  it('G4 ORENCH — 한 번 굴려 인챈트한 아이템을 준다 // command8.c:979-980', () => {
    const mrand = createScriptedMrand([99])
    const { rng } = mrand
    const outcome = judgeGive({ template: RANDOM_KEY, carrier: carrier(), rng, isQuestDone })
    expect(outcome).toEqual({
      kind: 'give',
      item: {
        ...instantiateObjectTemplate(RANDOM_KEY, 'talk:867'),
        flags: flagsHex(ORENCH, OENCHA),
        adjustment: 3,
        pdice: 4,
      },
    })
    expect(mrand.consumed()).toEqual([[1, 100, 99]])
  })
})
