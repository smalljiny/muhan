import { describe, it, expect } from 'vitest'
import { RENAME_REMEMBER_TEXT as TEXT, type ClientCommand, type ObjectInstance } from 'shared'
import { OCNAME, ONAMED } from '../../items/renameRemember.js'
import { F_ISSET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, roomFlags } from '../../world/roomFixtures.testutil.js'
import { toInventoryItemView } from '../inventoryView.js'
import { normalizeHandlerEvents } from '../router.js'
import { createRenameRememberHandler } from './renameRemember.js'
import {
  ACTOR,
  ACTOR_ID,
  NOW,
  OBSERVER_ID,
  SEER_ID,
  receivedBy,
  type ItemHandlerSetupOptions,
} from './itemHandler.testutil.js'
import {
  ACTOR_NAME,
  blankStone,
  CROSSROAD,
  nameableSword,
  PLAIN_ID,
  plainSword,
  PLAZA,
  REMEMBER,
  rememberedStone,
  RENAME,
  setupRenameRemember,
  STONE_ID,
  SWORD2_ID,
  SWORD_ID,
  type RenameRememberHarness,
} from './renameRemember.testutil.js'

/**
 * item:rename·item:remember 핸들러 — 스펙 §3.3·§3.4 단계 0~7. 판정 순서와 새김 형식 자체는
 * `items/renameRemember.test.ts`가 고정하고, 여기서는 대상 해석·응답·부작용·관찰자 통지를 본다.
 */

const ACTOR_REF = { characterId: ACTOR_ID, name: ACTOR_NAME }
const HIDDEN = { hidden: { until: NOW + 1000 } }
/** 순간이동 금지 방 플래그(RNOTEL) — 기억은 방 플래그를 보지 않는다(D9). */
const RNOTEL = 12

function run(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupRenameRemember(options)
  return { ...h, events: h.fire(command) }
}

function rejected(message: string, correlationId: string | undefined) {
  return [
    {
      type: 'error',
      code: 'rule_rejected',
      message,
      ...(correlationId === undefined ? {} : { correlationId }),
    },
  ]
}

/** 거부·무응답 경로의 부작용 0 — register·마킹·방 전송 모두 없고 소지품이 참조까지 그대로다. */
function expectNoSideEffects(h: RenameRememberHarness, before: readonly ObjectInstance[]): void {
  expect(h.register).not.toHaveBeenCalled()
  expect(h.markObjectDirty).not.toHaveBeenCalled()
  expect(h.sendToRoom).not.toHaveBeenCalled()
  h.inventory().forEach((doc, i) => expect(doc).toBe(before[i]))
}

describe('item:rename — 대상 해석(command8.c:1055-1063)', () => {
  const sword = nameableSword()
  it.each([
    // command8.c:1059-1063 — find_obj 실패: 없는 이름
    ['없는 이름 (command8.c:1059)', { ...RENAME, target: '방패' }, [sword]],
    // command8.c:1055 — find_obj는 미착용 소지품(first_obj)만 훑는다
    ['착용 중인 물건 (command8.c:1055)', RENAME, [nameableSword({ equipped: true, slot: 0 })]],
    // command8.c:1055 — 서수 cmnd->val[1]이 맞는 수를 넘는다
    ['서수 초과 (command8.c:1055)', { ...RENAME, ordinal: 2 }, [sword]],
    // command8.c:1059 — 대상 판정이 빈 이름 판정(:1086)보다 먼저
    ['없는 물건 + 빈 이름 (command8.c:1059)', { ...RENAME, target: '방패', name: '' }, [sword]],
  ] as const)('%s → "그런 물건은 없어요."', (_label, command, inventory) => {
    const h = run(command, { inventory })

    expect(h.events).toEqual(rejected(TEXT.noSuchObject, 'r1'))
    expectNoSideEffects(h, inventory)
  })
})

describe('item:rename — 판정(command8.c:1073-1089)', () => {
  it.each([
    // command8.c:1073-1077 — OCNAME 없음
    ['OCNAME 없음 (command8.c:1073)', RENAME],
    // command8.c:1073 — OCNAME 판정이 빈 이름 판정(:1086)보다 먼저
    ['OCNAME 없음 + 빈 이름 (command8.c:1073)', { ...RENAME, name: '' }],
  ] as const)('%s → "명명 할수 있는 물건이 아닙니다."', (_label, command) => {
    const inventory = [plainSword()]
    const h = run(command, { inventory })

    expect(h.events).toEqual(rejected(TEXT.notRenamable, 'r1'))
    expectNoSideEffects(h, inventory)
  })

  it('빈 이름 (command8.c:1086)이면 응답 없이 끝나고 부작용이 없다', () => {
    // command8.c:1086-1089 — 대상·OCNAME 판정 뒤 무응답
    const inventory = [nameableSword()]
    const h = run({ ...RENAME, name: '' }, { inventory })

    expect(h.events).toBeUndefined()
    expectNoSideEffects(h, inventory)
  })

  it('id가 없으면 correlationId 없이 거부한다', () => {
    const h = run({ type: 'item:rename', target: '방패', name: '용검' })

    expect(h.events).toEqual(rejected(TEXT.noSuchObject, undefined))
  })
})

describe('item:rename — 성공(command8.c:1093-1100)', () => {
  it('본인에게 [inventory:updated{items:[view]}, item:renamed] 순서로 돌려준다 (command8.c:1096)', () => {
    // command8.c:1096-1098 — "이름 명명 되었습니다."
    const h = run(RENAME)

    const updated = h.inventory()[0]
    expect(updated).toBeDefined()
    if (updated === undefined) return
    expect(h.events).toEqual([
      { type: 'inventory:updated', items: [toInventoryItemView(updated)] },
      { type: 'item:renamed' },
    ])
  })

  it('이름을 바꾸고 OCNAME을 끄고 ONAMED를 켠 문서로 제자리 교체하고 그 문서를 1회 마킹한다', () => {
    const h = run(RENAME)

    const [updated, stone] = h.inventory()
    expect(updated).toMatchObject({ _id: SWORD_ID, name: '용검' })
    expect(F_ISSET(updated?.flags ?? '', OCNAME)).toBe(false)
    expect(F_ISSET(updated?.flags ?? '', ONAMED)).toBe(true)
    expect(stone?._id).toBe(STONE_ID)
    expect(h.markObjectDirty.mock.calls).toEqual([[updated]])
    expect(h.register).toHaveBeenCalledTimes(1)
  })

  it('같은 이름 물건 여럿 중 서수로 고르고 위치·다른 물건 참조는 그대로다', () => {
    const first = nameableSword()
    const second = nameableSword({ _id: SWORD2_ID, adjustment: 1 })
    const h = run({ ...RENAME, ordinal: 2 }, { inventory: [first, second] })

    const [a, b] = h.inventory()
    expect(a).toBe(first)
    expect(b).toMatchObject({ _id: SWORD2_ID, name: '용검' })
  })

  it('관찰자 1건 item:renameObserved{actor} — 본인 제외 (command8.c:1100)', () => {
    // command8.c:1100 — broadcast_rom(fd, …) 본인 제외
    const h = run(RENAME)

    const observed = { type: 'item:renameObserved', actor: ACTOR_REF }
    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([observed])
    expect(receivedBy(h.sendToRoom, SEER_ID)).toEqual([observed])
    expect(receivedBy(h.sendToRoom, ACTOR_ID)).toEqual([])
    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
  })

  it('register → markObjectDirty → 관찰자 송신 → 본인 반환 순서다', () => {
    const h = run(RENAME)

    expect(h.calls).toEqual([
      `register:${ACTOR_ID}`,
      `objectDirty:${SWORD_ID}`,
      'sendToRoom',
      'return',
    ])
  })

  it('이름 안쪽·끝 공백을 다듬지 않는다', () => {
    const h = run({ ...RENAME, name: ' 용 검 ' })

    expect(h.inventory()[0]?.name).toBe(' 용 검 ')
  })

  it.each([
    ['셋은 그대로', 3],
    ['넷째부터 지운다', 4],
    ['여럿이어도 셋만 남긴다', 38],
  ])('이어진 결합 문자 — %s', (_label, marks) => {
    const h = run({ ...RENAME, name: `용${'\u0301'.repeat(marks)}검` })

    const name = `용${'\u0301'.repeat(3)}검`
    expect(h.inventory()[0]?.name).toBe(name)
    expect(h.markObjectDirty.mock.calls[0]?.[0].name).toBe(name)
  })
})

describe('item:rename — 관찰자 규칙(D14)', () => {
  it('투명한 행위자를 못 보는 관찰자는 건너뛰고 투명체 감지 관찰자는 받는다', () => {
    const h = run(RENAME, {
      actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
    })

    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([])
    expect(receivedBy(h.sendToRoom, SEER_ID)).toEqual([
      { type: 'item:renameObserved', actor: ACTOR_REF },
    ])
  })

  it('관찰자 자신이 투명(DM 투명 포함)해도 보이는 행위자의 통지는 받는다', () => {
    const h = run(RENAME, { actorFlags: { [OBSERVER_ID]: flagsHex(PINVIS) } })

    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([
      { type: 'item:renameObserved', actor: ACTOR_REF },
    ])
  })

  it('행위자 이름이 해석되지 않으면 관찰 통지를 생략하고 본인 응답은 그대로다', () => {
    const h = setupRenameRemember()
    const handler = createRenameRememberHandler({
      ...h.deps,
      resolveCharacterName: () => undefined,
    })

    const events = normalizeHandlerEvents(handler(RENAME, ACTOR))

    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(events.map((e) => e.type)).toEqual(['inventory:updated', 'item:renamed'])
  })

  it('관찰자 전송이 던져도 로그를 남기고 본인 응답은 돌아온다', () => {
    const h = setupRenameRemember()
    h.sendToRoom.mockImplementation(() => {
      throw new Error('boom')
    })

    expect(h.fire(RENAME)?.map((e) => e.type)).toEqual(['inventory:updated', 'item:renamed'])
    expect(h.deps.logger.error).toHaveBeenCalled()
    expect(h.markObjectDirty).toHaveBeenCalledTimes(1)
  })

  it('은신 중 행위자는 은신을 유지하고 world:room 없이 관찰자에게 알린다', () => {
    const h = run(RENAME, { character: HIDDEN })

    expect(h.registry.get(ACTOR_ID)?.character.hidden).toEqual(HIDDEN.hidden)
    expect(h.events?.map((e) => e.type)).toEqual(['inventory:updated', 'item:renamed'])
    expect(receivedBy(h.sendToRoom, OBSERVER_ID).map((e) => e.type)).toEqual([
      'item:renameObserved',
    ])
  })
})

describe('item:rename·item:remember — 저장 검증·조립 오류', () => {
  it.each([
    ['명명', RENAME, nameableSword({ type: 99 }), '이름을 바꾼 물건을 저장할 수 없습니다'],
    ['기억', REMEMBER, blankStone({ type: 99 }), '장소를 기억시킨 물건을 저장할 수 없습니다'],
  ] as const)(
    '%s: 저장 스키마 밖 문서면 로그 1회 + error{internal}, 상태 불변',
    (_l, command, doc, message) => {
      const inventory = [doc]
      const h = run(command, { inventory })

      expect(h.events).toEqual([
        { type: 'error', code: 'internal', message, correlationId: command.id },
      ])
      expect(h.deps.logger.error).toHaveBeenCalledTimes(1)
      expectNoSideEffects(h, inventory)
    },
  )

  it.each([
    ['명명', RENAME],
    ['기억', REMEMBER],
  ] as const)('%s: 행위자가 라이브에 없으면 error{internal}이다', (_l, command) => {
    const h = run(command, { registered: false })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: command.id }])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('방을 찾지 못하면 error{internal}이다', () => {
    const h = setupRenameRemember()
    const handler = createRenameRememberHandler({ ...h.deps, resolveRoom: () => undefined })

    expect(normalizeHandlerEvents(handler(REMEMBER, ACTOR))).toMatchObject([
      { type: 'error', code: 'internal', correlationId: 'm1' },
    ])
  })

  it('다른 명령이면 undefined를 돌려준다', () => {
    const h = setupRenameRemember()

    expect(h.handler({ type: 'item:drop', target: '검' }, ACTOR)).toBeUndefined()
  })
})

describe('item:remember — 판정(command8.c:1120-1135)', () => {
  it.each([
    // command8.c:1120-1125 — find_obj 실패
    ['없는 이름 (command8.c:1120)', { ...REMEMBER, target: '방패' }, {}, TEXT.noSuchObject],
    // command8.c:1127-1130 — 광장 판정이 빈 돌 판정보다 먼저
    ['광장의 빈 돌 (command8.c:1127)', REMEMBER, { room: PLAZA }, TEXT.plazaBarred],
    // command8.c:1127 — 기억된 돌도 광장 문구가 먼저
    [
      '광장의 기억된 돌 (command8.c:1127)',
      REMEMBER,
      { room: PLAZA, inventory: [rememberedStone()] },
      TEXT.plazaBarred,
    ],
    // command8.c:1132-1135 — value ≠ 1001
    [
      '기억된 돌 (command8.c:1132)',
      REMEMBER,
      { room: CROSSROAD, inventory: [rememberedStone()] },
      TEXT.alreadyRemembered,
    ],
    // command8.c:1132 — 종류를 보지 않고 값만 본다
    [
      '일반 물건 (command8.c:1132)',
      { ...REMEMBER, target: '검' },
      { inventory: [plainSword()] },
      TEXT.alreadyRemembered,
    ],
  ] as const)('%s → 원문 거부, 부작용 없음', (_label, command, options, message) => {
    const before = 'inventory' in options ? options.inventory : [nameableSword(), blankStone()]
    const h = run(command, { ...options, inventory: before })

    expect(h.events).toEqual(rejected(message, 'm1'))
    expectNoSideEffects(h, before)
  })
})

describe('item:remember — 성공(command8.c:1137-1144)', () => {
  it('value·description·keys[1]만 바꾼 문서로 제자리 교체하고 1회 마킹한다 (command8.c:1137)', () => {
    // command8.c:1137-1144 — 관찰 두 줄·본인 두 줄 뒤 새김
    const stone = blankStone()
    const sword = nameableSword()
    const h = run(REMEMBER, { room: CROSSROAD, inventory: [sword, stone] })

    const [a, updated] = h.inventory()
    expect(a).toBe(sword)
    expect(updated).toEqual({
      ...stone,
      value: 3630,
      description: '갈림길의 광경이 어른거립니다.',
      keys: ['초인', '갈림길'],
    })
    expect(h.markObjectDirty.mock.calls).toEqual([[updated]])
    expect(h.calls).toEqual([
      `register:${ACTOR_ID}`,
      `objectDirty:${STONE_ID}`,
      'sendToRoom',
      'return',
    ])
  })

  it('본인 [inventory:updated, item:remembered], 관찰자 item:rememberObserved{actor}', () => {
    const h = run(REMEMBER, { room: CROSSROAD })

    const updated = h.inventory()[1]
    expect(updated).toBeDefined()
    if (updated === undefined) return
    expect(h.events).toEqual([
      { type: 'inventory:updated', items: [toInventoryItemView(updated)] },
      { type: 'item:remembered' },
    ])
    const observed = { type: 'item:rememberObserved', actor: ACTOR_REF }
    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([observed])
    expect(receivedBy(h.sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('순간이동 금지(RNOTEL) 방에서도 기억시킨다(D9)', () => {
    const h = run(REMEMBER, { room: { roomId: 4000, name: '봉인된 방', flags: roomFlags(RNOTEL) } })

    expect(h.events?.map((e) => e.type)).toEqual(['inventory:updated', 'item:remembered'])
    expect(h.inventory()[1]).toMatchObject({ value: 4000, keys: ['초인', '봉인된 방'] })
  })

  it('value 1001인 일반 물건도 종류를 보지 않고 기억시킨다(D9)', () => {
    const plain = plainSword({ value: 1001, keys: ['검'] })
    const h = run({ ...REMEMBER, target: '검' }, { room: CROSSROAD, inventory: [plain] })

    expect(h.inventory()[0]).toMatchObject({ _id: PLAIN_ID, value: 3630, keys: ['검', '갈림길'] })
  })

  it('투명한 행위자를 못 보는 관찰자는 건너뛴다', () => {
    const h = run(REMEMBER, {
      room: CROSSROAD,
      actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
    })

    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([])
    expect(receivedBy(h.sendToRoom, SEER_ID).map((e) => e.type)).toEqual(['item:rememberObserved'])
  })
})
