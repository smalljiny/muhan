import { describe, it, expect, vi } from 'vitest'
import { resolveEffectiveHpMax, resolveHpMax, serverEventSchema, SPELL_NO } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { judgeLookItem } from '../../info/lookItem.js'
import { computeMonsterWound } from '../../info/lookCreature.js'
import { LOOK_MESSAGES } from '../../info/lookMessages.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { ARMOR, SHARP } from '../../items/taxonomy.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { XCLOSD } from '../../world/door.js'
import {
  F_SET,
  MMALES,
  OCONTN,
  OGOODO,
  OINVIS,
  OSCENE,
  PBLIND,
  PDINVI,
  PINVIS,
} from '../../world/hexFlags.js'
import { RDARKR, RONFML, RONMAR, RSHOPP } from '../../world/roomFlags.js'
import {
  exitFlags,
  flagsHex,
  makeCreature,
  makeExit,
  makeItem,
  makeRoom,
  roomFlags,
} from '../../world/roomFixtures.testutil.js'
import { projectRoomView } from '../../world/roomView.js'
import { callsOfType } from './attack.testutil.js'
import { actor, NOW, ruleError, setupInfo, type InfoHarness } from './infoCommand.testutil.js'

/**
 * info:query 봐(look) — 원본 `look`(command2.c:34-273). 판정 순서(첫 일치에서 멈춘다, 스펙 §1.1):
 * ① 인자 없음 → 현재 방 ② 실명 ③ 출구 엿보기 ④ 소지품(미착용 → 착용) → 방 바닥 ⑤ `나` → 방 몬스터 ⑥ 방 사람
 * ⑦ 거부. 생물 결과 뒤에는 같은 방 다른 점유자에게 `info:observed`를 보낸다(스펙 Goal 6).
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const BLINDED = { statusEffects: { blind: { until: NOW + 10 } } }
const DETECT_INVISIBLE = { buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } } }
const KNOW_AURA = { buffs: { [String(SPELL_NO.SKNOWA)]: { until: NOW + 100 } } }

const OTHER = makeCharacter({ _id: 'char-2', name: '홍길동', gender: 2, alignment: 2, level: 9 })
const THIRD = makeCharacter({ _id: 'char-3', name: '임꺽정', gender: 1 })

/** 관찰자 기준 방 뷰 — 핸들러와 같은 deps 인스턴스로 만든 기대값. */
function viewOf(h: InfoHarness, roomId: number) {
  const room = h.infoDeps.resolveRoomById(roomId)
  if (room === undefined) throw new Error(`방 ${roomId} 없음`)
  return projectRoomView(room, h.infoDeps, actor.characterId)
}

function observedCalls(h: InfoHarness) {
  return callsOfType(h.sendToCharacter, 'info:observed')
}

function wornItem(id: string, name: string, slot: number) {
  return makeObjectInstance({ _id: id, name, equipped: true, slot })
}

describe('봐 — ① 인자 없음', () => {
  it('현재 방 뷰를 kind room으로 싣는다', () => {
    const h = setupInfo({ others: [OTHER], creatures: [makeCreature('crt-1', '오크')] })

    const events = h.run({ action: 'look', target: '' })

    expect(events).toEqual([
      { type: 'info:result', action: 'look', kind: 'room', view: viewOf(h, 1) },
    ])
    expect(viewOf(h, 1).roomId).toBe(1)
  })

  it('실명이어도 인자가 없으면 방 결과다(실명 검사보다 먼저)', () => {
    const h = setupInfo({ character: BLINDED })

    expect(h.run({ action: 'look', target: '' })).toEqual([
      { type: 'info:result', action: 'look', kind: 'room', view: viewOf(h, 1) },
    ])
  })

  it('실명 관찰자의 방 뷰는 내용이 빈 blind 가려진 뷰다(투영기의 시야 게이트)', () => {
    const h = setupInfo({
      others: [OTHER],
      creatures: [makeCreature('crt-1', '오크')],
      resolveActorFlags: (id) => (id === actor.characterId ? flagsHex(PBLIND) : ''),
    })

    const [event] = h.run({ action: 'look', target: '' })

    expect(event).toEqual({
      type: 'info:result',
      action: 'look',
      kind: 'room',
      view: {
        roomId: 1,
        name: '',
        longDesc: '',
        exits: [],
        exitPlaces: [],
        occupants: [],
        items: [],
        creatures: [],
        trainingClass: null,
        services: [],
        obscured: 'blind',
      },
    })
  })
})

describe('봐 — ② 실명', () => {
  it('실명이면 출구 이름이 맞아도 실명 문구로 거부한다(실명이 출구보다 먼저)', () => {
    const h = setupInfo({
      character: BLINDED,
      exits: [makeExit('북', exitFlags(), 2)],
      rooms: [makeRoom({ roomId: 2, name: '큰 방' })],
    })

    expect(h.run({ action: 'look', target: '북' })).toEqual([ruleError(LOOK_MESSAGES.blind)])
  })

  it('P-flag를 명령당 1회만 합성한다', () => {
    const h = setupInfo({ creatures: [makeCreature('crt-1', '오크')] })

    h.run({ action: 'look', target: '오크' })

    expect(composeCharacterFlags).toHaveBeenCalledTimes(1)
  })
})

describe('봐 — ③ 출구 엿보기', () => {
  const target = makeRoom({ roomId: 2, name: '큰 방', occupants: new Set() })

  it('출구 대상 방의 뷰를 싣는다(접두 일치)', () => {
    const h = setupInfo({ exits: [makeExit('북동', exitFlags(), 2)], rooms: [target] })

    expect(h.run({ action: 'look', target: '북' })).toEqual([
      { type: 'info:result', action: 'look', kind: 'room', view: viewOf(h, 2) },
    ])
    expect(viewOf(h, 2).name).toBe('큰 방')
  })

  it('출구 너머의 상점을 엿보면 시설에 상점을 싣는다', () => {
    const shop = makeRoom({ roomId: 2, flags: roomFlags(RSHOPP) })
    const h = setupInfo({ exits: [makeExit('북', exitFlags(), 2)], rooms: [shop] })

    expect(h.run({ action: 'look', target: '북' })).toMatchObject([
      { kind: 'room', view: { roomId: 2, services: ['shop'] } },
    ])
  })

  it('출구 너머의 게시판 방을 엿보면 시설에 게시판을 싣는다', () => {
    const board = makeItem('2:0', '게시판', flagsHex(OSCENE), [], { keys: ['게시판'], type: 100 })
    const boardRoom = makeRoom({ roomId: 2, items: [board] })
    const h = setupInfo({ exits: [makeExit('북', exitFlags(), 2)], rooms: [boardRoom] })

    expect(h.run({ action: 'look', target: '북' })).toMatchObject([
      { kind: 'room', view: { roomId: 2, services: ['board'] } },
    ])
  })

  it('출구 너머의 상점이 어두우면 상점이라고 알리지 않는다', () => {
    const shop = makeRoom({ roomId: 2, flags: roomFlags(RSHOPP, RDARKR) })
    const h = setupInfo({ exits: [makeExit('북', exitFlags(), 2)], rooms: [shop] })

    expect(h.run({ action: 'look', target: '북' })).toMatchObject([
      { kind: 'room', view: { roomId: 2, obscured: 'dark', services: [] } },
    ])
  })

  it('서수로 두 번째 출구를 고른다', () => {
    const h = setupInfo({
      exits: [makeExit('북', exitFlags(), 2), makeExit('북동', exitFlags(), 3)],
      rooms: [target, makeRoom({ roomId: 3, name: '셋째 방' })],
    })

    expect(h.run({ action: 'look', target: '북', ordinal: 2 })).toEqual([
      { type: 'info:result', action: 'look', kind: 'room', view: viewOf(h, 3) },
    ])
  })

  it('닫힌 출구는 닫혀 있다고 거부한다', () => {
    const h = setupInfo({ exits: [makeExit('북', exitFlags(XCLOSD), 2)], rooms: [target] })

    expect(h.run({ action: 'look', target: '북' })).toEqual([ruleError(LOOK_MESSAGES.exitClosed)])
  })

  it('대상 방이 없으면 지도가 없다고 거부한다', () => {
    const h = setupInfo({ exits: [makeExit('북', exitFlags(), 99)] })

    expect(h.run({ action: 'look', target: '북' })).toEqual([ruleError(LOOK_MESSAGES.noMap)])
  })

  it('대상 방이 현재 방과 같으면 지도가 없다고 거부한다', () => {
    const h = setupInfo({ exits: [makeExit('북', exitFlags(), 1)] })

    expect(h.run({ action: 'look', target: '북' })).toEqual([ruleError(LOOK_MESSAGES.noMap)])
  })

  it.each([
    ['RONMAR', RONMAR],
    ['RONFML', RONFML],
  ])('대상 방이 %s이면 볼 수 없다고 거부한다', (_label, bit) => {
    const h = setupInfo({
      exits: [makeExit('북', exitFlags(), 2)],
      rooms: [makeRoom({ roomId: 2, flags: roomFlags(bit) })],
    })

    expect(h.run({ action: 'look', target: '북' })).toEqual([
      ruleError(LOOK_MESSAGES.roomUnseeable),
    ])
  })

  it('출구 이름과 소지품 이름이 겹치면 출구가 먼저다', () => {
    const h = setupInfo({
      exits: [makeExit('북', exitFlags(), 2)],
      rooms: [target],
      inventory: [makeObjectInstance({ _id: 'obj-1', name: '북' })],
    })

    expect(h.run({ action: 'look', target: '북' })).toEqual([
      { type: 'info:result', action: 'look', kind: 'room', view: viewOf(h, 2) },
    ])
  })
})

describe('봐 — ④ 아이템', () => {
  it('미착용 소지품의 판정 결과와 이름을 싣는다', () => {
    const sword = makeObjectInstance({
      _id: 'obj-1',
      name: '장검',
      description: '날이 선 장검이다.',
      type: SHARP,
      shotsmax: 50,
      shotscur: 3,
      flags: flagsHex(OGOODO),
    })
    const h = setupInfo({ character: KNOW_AURA, inventory: [sword] })

    expect(h.run({ action: 'look', target: '장검' })).toEqual([
      {
        type: 'info:result',
        action: 'look',
        kind: 'item',
        name: '장검',
        description: '날이 선 장검이다.',
        goodGlow: true,
        evilGlow: false,
        contents: null,
        weaponClass: 'sharp',
        condition: 'worn',
      },
    ])
  })

  it('컨테이너면 내용물 이름을 싣는다', () => {
    const bag = makeObjectInstance({
      _id: 'obj-1',
      name: '자루',
      flags: flagsHex(OCONTN),
      contains: [{ ...makeItem('x', '사과'), contains: [] }],
    })
    const h = setupInfo({ inventory: [bag] })

    const [event] = h.run({ action: 'look', target: '자루' })

    expect(event).toMatchObject({ kind: 'item', name: '자루', contents: ['사과'] })
  })

  it('미착용 소지품이 같은 이름 착용품보다 먼저다', () => {
    const h = setupInfo({
      inventory: [
        wornItem('obj-w', '갑옷', 1),
        makeObjectInstance({ _id: 'obj-u', name: '갑옷', description: '미착용' }),
      ],
    })

    expect(h.run({ action: 'look', target: '갑옷' })[0]).toMatchObject({
      kind: 'item',
      description: '미착용',
    })
  })

  it('미착용 소지품에 없으면 착용품을 본다', () => {
    const armor = makeObjectInstance({
      _id: 'obj-w',
      name: '갑옷',
      type: ARMOR,
      shotsmax: 10,
      shotscur: 0,
      equipped: true,
      slot: 1,
    })
    const h = setupInfo({ inventory: [armor] })

    expect(h.run({ action: 'look', target: '갑옷' })[0]).toMatchObject({
      kind: 'item',
      name: '갑옷',
      condition: 'broken',
    })
  })

  it('소지품이 같은 이름 방 바닥 아이템보다 먼저다', () => {
    const h = setupInfo({
      inventory: [makeObjectInstance({ _id: 'obj-1', name: '사과', description: '내 사과' })],
      items: [makeItem('itm-1', '사과', undefined, [], { description: '바닥 사과' })],
    })

    expect(h.run({ action: 'look', target: '사과' })[0]).toMatchObject({
      description: '내 사과',
    })
  })

  it('소지품에 없으면 방 바닥 아이템을 본다', () => {
    const floor = makeItem('itm-1', '돌', undefined, [], { description: '평범한 돌' })
    const h = setupInfo({ items: [floor] })

    expect(h.run({ action: 'look', target: '돌' })).toEqual([
      {
        type: 'info:result',
        action: 'look',
        kind: 'item',
        name: '돌',
        ...judgeLookItem(floor, ''),
      },
    ])
  })

  it('서수로 두 번째 소지품을 고른다', () => {
    const h = setupInfo({
      inventory: [
        makeObjectInstance({ _id: 'obj-1', name: '사과', description: '첫째' }),
        makeObjectInstance({ _id: 'obj-2', name: '사과', description: '둘째' }),
      ],
    })

    expect(h.run({ action: 'look', target: '사과', ordinal: 2 })[0]).toMatchObject({
      description: '둘째',
    })
  })

  it('OINVIS 소지품은 은둔감지가 없으면 보이지 않는다', () => {
    const ghost = makeObjectInstance({ _id: 'obj-1', name: '유령검', flags: flagsHex(OINVIS) })
    const h = setupInfo({ inventory: [ghost] })

    expect(h.run({ action: 'look', target: '유령검' })).toEqual([ruleError(LOOK_MESSAGES.notFound)])
  })

  it('OINVIS 소지품은 은둔감지가 있으면 보인다', () => {
    const ghost = makeObjectInstance({ _id: 'obj-1', name: '유령검', flags: flagsHex(OINVIS) })
    const h = setupInfo({ character: DETECT_INVISIBLE, inventory: [ghost] })

    expect(h.run({ action: 'look', target: '유령검' })[0]).toMatchObject({
      kind: 'item',
      name: '유령검',
    })
  })
})

describe('봐 — ⑤ 나·방 몬스터', () => {
  it('몬스터 결과를 싣는다', () => {
    const orc = makeCreature('crt-1', '오크', {
      level: 12,
      hpcur: 50,
      hpmax: 100,
      alignment: -30,
      flags: flagsHex(MMALES),
      description: '험상궂은 오크다.',
    })
    const h = setupInfo({ character: { ...KNOW_AURA, level: 7 }, creatures: [orc] })

    expect(h.run({ action: 'look', target: '오크' })).toEqual([
      {
        type: 'info:result',
        action: 'look',
        kind: 'creature',
        subject: 'monster',
        name: '오크',
        mirror: false,
        male: true,
        description: '험상궂은 오크다.',
        glow: 'red',
        wound: 'many',
        angry: false,
        fighting: null,
        consider: -2,
        equipment: [],
      },
    ])
  })

  it('묘사가 없는 몬스터는 빈 묘사를 싣는다', () => {
    const h = setupInfo({ creatures: [makeCreature('crt-1', '오크')] })

    expect(h.run({ action: 'look', target: '오크' })[0]).toMatchObject({
      description: '',
      male: false,
      glow: null,
      wound: null,
    })
  })

  it('관찰자 이름이 몬스터 이름으로 시작하면 거울이다', () => {
    const h = setupInfo({ creatures: [makeCreature('crt-1', '무한')] })

    expect(h.run({ action: 'look', target: '무한' })[0]).toMatchObject({ mirror: true })
  })

  it('몬스터가 관찰자와 교전 중이면 angry·fighting you', () => {
    const orc = makeCreature('crt-1', '오크', { enemies: [actor.characterId] })
    const h = setupInfo({ creatures: [orc] })

    expect(h.run({ action: 'look', target: '오크' })[0]).toMatchObject({
      angry: true,
      fighting: { you: true },
    })
  })

  it('첫 적이 다른 사람이면 그 이름을 싣고, 관찰자가 뒤에 있으면 angry다', () => {
    const orc = makeCreature('crt-1', '오크', { enemies: ['char-2', actor.characterId] })
    const h = setupInfo({ others: [OTHER], creatures: [orc] })

    expect(h.run({ action: 'look', target: '오크' })[0]).toMatchObject({
      angry: true,
      fighting: { name: '홍길동' },
    })
  })

  it('첫 적의 이름이 해석되지 않으면 fighting null이다', () => {
    const orc = makeCreature('crt-1', '오크', { enemies: ['gone-1'] })
    const h = setupInfo({ creatures: [orc] })

    expect(h.run({ action: 'look', target: '오크' })[0]).toMatchObject({
      angry: false,
      fighting: null,
    })
  })

  it('서수로 두 번째 몬스터를 고른다', () => {
    const h = setupInfo({
      creatures: [
        makeCreature('crt-1', '오크', { description: '첫째' }),
        makeCreature('crt-2', '오크', { description: '둘째' }),
      ],
    })

    expect(h.run({ action: 'look', target: '오크', ordinal: 2 })[0]).toMatchObject({
      description: '둘째',
    })
  })

  it('나는 자신의 결과다 — 장비는 슬롯 순서', () => {
    const h = setupInfo({
      character: { ...KNOW_AURA, gender: 1, alignment: 1 },
      inventory: [
        wornItem('obj-5', '장화', 5),
        makeObjectInstance({ _id: 'obj-x', name: '사과' }),
        wornItem('obj-0', '투구', 0),
      ],
    })
    const character = h.liveRegistry.get(actor.characterId)?.character
    if (character === undefined) throw new Error('라이브 없음')

    expect(h.run({ action: 'look', target: '나' })).toEqual([
      {
        type: 'info:result',
        action: 'look',
        kind: 'creature',
        subject: 'self',
        name: '무한도사',
        mirror: true,
        male: true,
        description: '',
        glow: 'blue',
        wound: computeMonsterWound(character.hpCurrent, resolveEffectiveHpMax(character, NOW)),
        angry: false,
        fighting: null,
        consider: 0,
        equipment: [
          { slot: 0, name: '투구' },
          { slot: 5, name: '장화' },
        ],
      },
    ])
  })

  it('나가 같은 이름 몬스터보다 먼저다', () => {
    const h = setupInfo({ creatures: [makeCreature('crt-1', '나')] })

    expect(h.run({ action: 'look', target: '나' })[0]).toMatchObject({ subject: 'self' })
  })

  it('자신의 부상은 잠력격발 유효 최대 체력으로 판정한다', () => {
    const base = makeCharacter({ level: 7, class: 4 })
    const hpCurrent = resolveHpMax(base)
    const h = setupInfo({ character: { hpCurrent, upDmg: { until: NOW + 50, readyAt: 0 } } })
    const effective = resolveEffectiveHpMax(
      { ...base, upDmg: { until: NOW + 50, readyAt: 0 } },
      NOW,
    )

    const [event] = h.run({ action: 'look', target: '나' })

    expect(computeMonsterWound(hpCurrent, resolveHpMax(base))).toBeNull()
    expect(event).toMatchObject({ wound: computeMonsterWound(hpCurrent, effective) })
    expect(event).not.toMatchObject({ wound: null })
  })
})

describe('봐 — ⑥ 방 사람', () => {
  it('사람 결과를 싣는다 — 장비는 대상의 착용품 슬롯 순서', () => {
    const h = setupInfo({ character: KNOW_AURA, others: [OTHER] })
    h.liveRegistry.register({
      character: { ...OTHER, hpCurrent: 1 },
      inventory: [wornItem('o-3', '반지', 3), wornItem('o-1', '갑옷', 1)],
    })

    expect(h.run({ action: 'look', target: '홍길동' })).toEqual([
      {
        type: 'info:result',
        action: 'look',
        kind: 'creature',
        subject: 'player',
        name: '홍길동',
        mirror: false,
        male: false,
        description: '',
        glow: 'blue',
        wound: 'light',
        angry: false,
        fighting: null,
        consider: null,
        equipment: [
          { slot: 1, name: '갑옷' },
          { slot: 3, name: '반지' },
        ],
      },
    ])
  })

  it('몬스터가 같은 이름 사람보다 먼저다', () => {
    const h = setupInfo({
      others: [makeCharacter({ _id: 'char-2', name: '오크' })],
      creatures: [makeCreature('crt-1', '오크')],
    })

    expect(h.run({ action: 'look', target: '오크' })[0]).toMatchObject({ subject: 'monster' })
  })
})

describe('봐 — ⑦ 거부', () => {
  it('아무것도 맞지 않으면 보이지 않는다고 거부한다', () => {
    const h = setupInfo({ others: [OTHER], creatures: [makeCreature('crt-1', '오크')] })

    expect(h.run({ action: 'look', target: '용' })).toEqual([ruleError(LOOK_MESSAGES.notFound)])
  })
})

describe('봐 — 관찰 통지 info:observed', () => {
  it('몬스터를 보면 본인을 뺀 같은 방 점유자에게 대상 이름을 보낸다', () => {
    const h = setupInfo({ others: [OTHER, THIRD], creatures: [makeCreature('crt-1', '오크')] })

    h.run({ action: 'look', target: '오크' })

    const calls = observedCalls(h)
    expect(calls.map(([id]) => id).sort()).toEqual(['char-2', 'char-3'])
    for (const [, event] of calls) {
      expect(event).toEqual({
        type: 'info:observed',
        actor: '무한도사',
        mirror: false,
        target: '오크',
      })
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    }
  })

  it('사람을 보면 대상 이름을 보낸다', () => {
    const h = setupInfo({ others: [OTHER, THIRD] })

    h.run({ action: 'look', target: '홍길동' })

    expect(observedCalls(h)[0]?.[1]).toEqual({
      type: 'info:observed',
      actor: '무한도사',
      mirror: false,
      target: '홍길동',
    })
  })

  it('투명한 대상 사람은 은둔감지 없는 수신자에게 이름을 가린다(target null, 원본 "누군가")', () => {
    const invisible = F_SET('', PINVIS)
    const detects = F_SET('', PDINVI)
    const FOURTH = makeCharacter({ _id: 'char-4', name: '장길산' })
    const h = setupInfo({
      character: DETECT_INVISIBLE,
      others: [OTHER, THIRD, FOURTH],
      resolveActorFlags: (id) => (id === 'char-2' ? invisible : id === 'char-4' ? detects : ''),
    })

    h.run({ action: 'look', target: '홍길동' })

    const byRecipient = new Map(observedCalls(h).map(([id, event]) => [id, event]))
    const named = { type: 'info:observed', actor: '무한도사', mirror: false, target: '홍길동' }
    // 대상 본인은 자기 자신이 보이고(isInvisibleTo 본인 예외), 은둔감지가 있는 수신자도 이름을 본다.
    expect(byRecipient.get('char-2')).toEqual(named)
    expect(byRecipient.get('char-4')).toEqual(named)
    expect(byRecipient.get('char-3')).toEqual({ ...named, target: null })
    for (const event of byRecipient.values()) {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    }
  })

  it('몬스터 대상 이름은 가리지 않는다(원본 crt_str 몬스터 갈래)', () => {
    const h = setupInfo({
      others: [OTHER],
      creatures: [makeCreature('crt-1', '오크')],
      resolveActorFlags: (id) => (id === 'crt-1' ? F_SET('', PINVIS) : ''),
    })

    h.run({ action: 'look', target: '오크' })

    expect(observedCalls(h)[0]?.[1]).toMatchObject({ mirror: false, target: '오크' })
  })

  it('투명한 행위자가 투명한 대상을 보면 행위자를 못 보는 수신자에게는 보내지 않는다', () => {
    const invisible = F_SET('', PINVIS)
    const h = setupInfo({
      character: DETECT_INVISIBLE,
      others: [OTHER, THIRD],
      resolveActorFlags: (id) => (id === actor.characterId || id === 'char-2' ? invisible : ''),
    })

    h.run({ action: 'look', target: '홍길동' })

    // 대상 본인(char-2)도 char-3도 투명한 행위자를 감지하지 못해 받지 않는다.
    expect(observedCalls(h)).toEqual([])
  })

  it.each([
    ['나', [] as ReturnType<typeof makeCreature>[]],
    ['무한', [makeCreature('crt-1', '무한')]],
  ])('거울(%s)이면 mirror true·target null이다', (target, creatures) => {
    const h = setupInfo({ others: [OTHER], creatures })

    h.run({ action: 'look', target })

    expect(observedCalls(h)).toEqual([
      ['char-2', { type: 'info:observed', actor: '무한도사', mirror: true, target: null }],
    ])
  })

  it('투명한 행위자는 은둔감지 없는 관찰자에게 보내지 않는다', () => {
    const invisible = F_SET('', PINVIS)
    const detects = F_SET('', PDINVI)
    const h = setupInfo({
      others: [OTHER, THIRD],
      creatures: [makeCreature('crt-1', '오크')],
      resolveActorFlags: (id) =>
        id === actor.characterId ? invisible : id === 'char-3' ? detects : '',
    })

    h.run({ action: 'look', target: '오크' })

    expect(observedCalls(h).map(([id]) => id)).toEqual(['char-3'])
  })

  it.each([
    ['방', ''],
    ['아이템', '사과'],
    ['거부', '용'],
  ])('%s 결과에는 보내지 않는다', (_label, target) => {
    const h = setupInfo({
      others: [OTHER],
      inventory: [makeObjectInstance({ _id: 'obj-1', name: '사과' })],
    })

    h.run({ action: 'look', target })

    expect(observedCalls(h)).toEqual([])
  })

  it('전송이 던져도 본인 결과를 돌려주고 로그를 남긴다', () => {
    const h = setupInfo({
      others: [OTHER],
      creatures: [makeCreature('crt-1', '오크')],
      sendToRoom: () => () => {
        throw new Error('boom')
      },
    })

    expect(h.run({ action: 'look', target: '오크' })[0]).toMatchObject({ subject: 'monster' })
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})
