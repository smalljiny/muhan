import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeEvent } from './describeEvent'

// 사람·몬스터 이름 뒤 조사를 받침으로 고르는지 본다(natural-name-particles 스펙 §3.3). 모듈별 문구 표 테스트에 없는
// 쪽 받침의 이름을 모듈마다 더한다. 물건 이름은 describeEvent.itemParticles.test.ts, 감정표현과 대화의 사회 행동은
// 각 모듈의 테스트에 있다.

type Case = readonly [string, ServerEvent, string]

const NARAE = { characterId: 'c1', name: '나래' }
const GARAM = { characterId: 'c2', name: '가람' }

const INFO_CASES: readonly Case[] = [
  [
    '비교',
    { type: 'info:result', action: 'compare', item: '투구', kind: 'armor', minLevel: null },
    '투구는 누구나 입을 수 있습니다.',
  ],
  [
    '무기 살피기',
    {
      type: 'info:result',
      action: 'look',
      kind: 'item',
      name: '도끼',
      description: '묵직하다.',
      goodGlow: false,
      evilGlow: false,
      contents: null,
      weaponClass: 'sharp',
      condition: null,
    },
    "묵직하다.\n도끼는 매우 날카로운 '도'입니다.",
  ],
  [
    '몬스터 살피기 — 싸우는 상대에 받침이 있다',
    {
      type: 'info:result',
      action: 'look',
      kind: 'creature',
      subject: 'monster',
      name: '고블린',
      mirror: false,
      male: true,
      description: '작다.',
      glow: null,
      wound: null,
      angry: false,
      fighting: { name: '가람' },
      consider: null,
      equipment: [],
    },
    '당신은 고블린을 봅니다.\n작다.\n그는 가람과 싸우고 있습니다.',
  ],
]

const PEOPLE_CASES: readonly Case[] = [
  [
    '문 관찰',
    { type: 'world:doorObserved', actor: GARAM, action: 'open', exit: '북' },
    '가람이 북쪽 출구를 열었습니다.',
  ],
  [
    '귓속말',
    { type: 'chat:told', speakerName: '가람', text: '안녕' },
    '가람이 당신에게 "안녕"라고 이야기합니다.',
  ],
  [
    '훔치기 들킴',
    { type: 'world:stealNoticed', actor: NARAE, itemName: '단검' },
    '나래님이 당신에게서 단검을 훔치려고 합니다.',
  ],
  [
    '숨기 관찰',
    { type: 'world:hideObserved', actor: NARAE, succeeded: true },
    '나래가 그림자 사이로 숨었습니다.',
  ],
  [
    '추락 관찰',
    { type: 'world:fellObserved', actor: NARAE, died: false },
    '나래가 구덩이에 떨어졌습니다.',
  ],
  [
    '잠력격발 관찰',
    { type: 'combat:upDmgObserved', actor: NARAE, succeeded: false },
    '나래가 잠력격발을 시도합니다.',
  ],
  [
    '투명 해제 관찰',
    { type: 'world:unveiled', actor: GARAM, cause: 'offensive' },
    '가람이 모습이 나타납니다.',
  ],
  [
    '자기 강화 관찰',
    { type: 'skill:selfBuffObserved', actor: GARAM, skill: 'pray', succeeded: true },
    '가람이 신에게 기원합니다.',
  ],
  [
    '선공',
    {
      type: 'combat:aggro',
      creature: { instanceId: 'm1', name: '들쥐' },
      target: { characterId: 'c2', name: '가람' },
    },
    '들쥐가 가람을 공격합니다.',
  ],
  [
    '경험치 흡수 관찰',
    {
      type: 'combat:drainObserved',
      creature: { instanceId: 'm1', name: '고블린' },
      target: { characterId: 'c1', name: '나래' },
    },
    '고블린이 나래의 경험치를 갉아먹습니다!',
  ],
]

const SKILL_CASES: readonly Case[] = [
  [
    '직업 전투 기술 처치',
    {
      type: 'skill:meleeObserved',
      skill: 'bash',
      actor: GARAM,
      target: { kind: 'creature', instanceId: 'm1', name: '들쥐' },
      actorMale: true,
      succeeded: true,
      died: true,
    },
    '가람이 들쥐에게 맹공을 가합니다. 가람이 들쥐를 죽였습니다.',
  ],
  [
    '혈도봉쇄 실패 관찰',
    {
      type: 'skill:turnCooldownObserved',
      skill: 'magic_stop',
      actor: GARAM,
      target: { instanceId: 'm1', name: '들쥐' },
      outcome: 'resisted',
      damage: 0,
      died: false,
    },
    '가람이 적의 혈도를 재빨리 봉쇄했습니다. 그러나 들쥐가 살짝 피했습니다.',
  ],
  [
    '독살포 처치',
    {
      type: 'skill:turnCooldownResult',
      skill: 'poison_mon',
      target: { instanceId: 'm1', name: '들쥐' },
      outcome: 'damaged',
      damage: 3,
      died: true,
    },
    '당신은 적에게 독을 뿌렸습니다. 들쥐의 몸이 중독되었습니다. 들쥐를 중독을  시켜서 3의  피해를 입혔습니다. 당신은 들쥐를 죽였습니다.',
  ],
]

const MAGIC_CASES: readonly Case[] = [
  [
    '처치',
    {
      type: 'magic:cast',
      outcome: 'hit',
      spellName: '화염',
      targetName: '들쥐',
      damage: 3,
      killed: true,
      targetHealth: { cells: 8, tier: 'yellow' },
    },
    '당신은 화염 주문을 들쥐에게 걸었습니다. 주문이 3만큼의 피해를 주었습니다. 당신은 들쥐를 죽였습니다.',
  ],
  [
    'PvP 처치 관찰',
    { type: 'magic:pvpObserved', actor: NARAE, target: GARAM, spellName: '화염', died: true },
    '나래가 화염 주문을 가람에게 외웁니다. 나래가 가람을 죽여버렸습니다.',
  ],
  [
    '버프 대상 통지',
    { type: 'magic:buffReceived', actor: GARAM, spellName: '선악감지', effect: 'knowAlignment' },
    '가람이 당신에게 선악감지 주문을 외웁니다. 당신은 선악을 감지할 수 있는 식별력이 높아졌습니다.',
  ],
  [
    '버프 관찰',
    {
      type: 'magic:buffObserved',
      actor: GARAM,
      spellName: '선악감지',
      effect: 'knowAlignment',
      target: { kind: 'self' },
    },
    '가람이 선악감지 주문을 외웁니다.',
  ],
  [
    '디버프 관찰',
    {
      type: 'magic:debuffObserved',
      actor: NARAE,
      spellName: '이혼대법',
      effect: 'charm',
      targetName: '고블린',
      resisted: true,
    },
    '나래가 이혼대법을 고블린에게 걸려고 합니다.',
  ],
  [
    '축지법 저항, 시전자',
    {
      type: 'magic:cast',
      outcome: 'restored',
      spellName: '축지법',
      target: { kind: 'player', name: '가람' },
      effect: { kind: 'teleport', resisted: true },
    },
    '가람을 공간이동 시키기엔 당신의 주문이 너무 약합니다.',
  ],
  [
    '축지법 저항, 대상',
    {
      type: 'magic:received',
      actor: GARAM,
      spellName: '축지법',
      effect: { kind: 'teleport', resisted: true },
    },
    '가람이 공간이동술을 사용하여 당신을 이동 시키려 합니다.',
  ],
  [
    '전수 관찰',
    { type: 'progress:teachObserved', teacherName: '가람', targetName: '나래', spellName: '회복' },
    '가람이 나래에게 회복 주술의 시범을 보이며 주문 전수를 시킵니다. 오옷~~~ 이 주문을 외우자 주위에 이상한 기운이 모이는 것이 그 사람에게 상당한 도움이 될 것 같습니다.',
  ],
  [
    '대화한 몬스터의 주문',
    {
      type: 'talk:observed',
      actor: GARAM,
      creatureName: '나래',
      keyword: null,
      reply: { kind: 'shrug' },
      action: { kind: 'cast', spellName: '화염', result: { kind: 'offensive', died: true } },
    },
    '가람님이 나래와 이야기를 합니다. 나래가 어깨를 으쓱 거립니다. 나래가 화염 주문을 가람님에게 외웁니다. 나래가 가람님을 죽여버렸습니다.',
  ],
]

describe('사람·몬스터 이름 뒤 조사', () => {
  it.each(INFO_CASES)('살피기: %s', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it.each(PEOPLE_CASES)('사람과 몬스터: %s', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it.each(SKILL_CASES)('전투 기술: %s', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it.each(MAGIC_CASES)('주문: %s', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })
})
