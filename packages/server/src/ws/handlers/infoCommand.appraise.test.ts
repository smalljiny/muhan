import { describe, it, expect, vi, type Mock } from 'vitest'
import { appraiseResultSchema, type ObjectInstance } from 'shared'
import { FIGHTER, INVINCIBLE, THIEF } from '../../combat/constants.js'
import { OENCHA, OGOODO } from '../../items/flags.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { ARMOR } from '../../items/taxonomy.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { OINVIS } from '../../world/hexFlags.js'
import type { InfoSetupOptions } from './infoCommand.testutil.js'
import { NOW, ruleError, setupInfo } from './infoCommand.testutil.js'

/**
 * info:query 감정(appraise) — 원본 `info_obj`(command3.c:958-1045). 게이트 순서(스펙 §3.3):
 * 라이브·방 해석 → 직업(도둑 또는 INVINCIBLE 이상, 인자 검사보다 먼저) → 인자 없음 → 미착용 소지품 해석.
 * 성공은 본인에게 `info:result{action:'appraise'}` 1건이고 상태를 바꾸지 않는다(은신 해제·통지·마킹 없음).
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

function sword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'sword-1',
    name: '장검',
    keys: ['장검', '검'],
    type: 1,
    sdice: 8,
    ndice: 2,
    pdice: 1,
    adjustment: 2,
    shotscur: 40,
    shotsmax: 50,
    ...overrides,
  })
}

const THIEF_CHARACTER = { class: THIEF }

/** 송신 seam을 스파이로 감싸 감정 하네스를 만든다. */
function setupAppraise(options: InfoSetupOptions = {}) {
  let sendSpy: Mock | undefined
  const h = setupInfo({
    ...options,
    sendToRoom: (real) => (sendSpy = vi.fn(real)),
  })
  const register = vi.spyOn(h.infoDeps.liveRegistry, 'register')
  return { h, register, sendSpy: () => sendSpy }
}

describe('감정 appraise — 거부', () => {
  it('도둑이 아니면 빈 target이어도 "도둑만 물건을 감정할수 있습니다."(직업 검사가 인자 검사보다 먼저)', () => {
    const { h } = setupAppraise({ character: { class: FIGHTER }, inventory: [sword()] })

    expect(h.run({ action: 'appraise', target: '' })).toEqual([
      ruleError('도둑만 물건을 감정할수 있습니다.'),
    ])
  })

  it('도둑이 아니면 가진 물건을 지목해도 같은 문구로 거부한다', () => {
    const { h } = setupAppraise({ character: { class: FIGHTER }, inventory: [sword()] })

    expect(h.run({ action: 'appraise', target: '장검' })).toEqual([
      ruleError('도둑만 물건을 감정할수 있습니다.'),
    ])
  })

  it('도둑의 빈 target은 "무엇을 감정하실려구요?"다', () => {
    const { h } = setupAppraise({ character: THIEF_CHARACTER, inventory: [sword()] })

    expect(h.run({ action: 'appraise', target: '' })).toEqual([ruleError('무엇을 감정하실려구요?')])
  })

  it('소지품에 없으면 "당신은 그런것을 갖고 있지 않습니다."다', () => {
    const { h } = setupAppraise({ character: THIEF_CHARACTER, inventory: [] })

    expect(h.run({ action: 'appraise', target: '장검' })).toEqual([
      ruleError('당신은 그런것을 갖고 있지 않습니다.'),
    ])
  })

  it('이름이 맞는 물건이 착용품뿐이면 갖고 있지 않다고 거부한다(미착용 소지품만 찾는다)', () => {
    const { h } = setupAppraise({
      character: THIEF_CHARACTER,
      inventory: [sword({ equipped: true, slot: 16 })],
    })

    expect(h.run({ action: 'appraise', target: '장검' })).toEqual([
      ruleError('당신은 그런것을 갖고 있지 않습니다.'),
    ])
  })

  it('미착용 OINVIS 물건은 은둔감지 없는 도둑에게 갖고 있지 않은 것이다', () => {
    const { h } = setupAppraise({
      character: THIEF_CHARACTER,
      inventory: [sword({ flags: flagsHex(OINVIS) })],
    })

    expect(h.run({ action: 'appraise', target: '장검' })).toEqual([
      ruleError('당신은 그런것을 갖고 있지 않습니다.'),
    ])
  })
})

describe('감정 appraise — 결과', () => {
  it('도둑이 무기를 감정하면 info:result 1건이 appraiseResultSchema를 통과한다', () => {
    const { h } = setupAppraise({
      character: THIEF_CHARACTER,
      inventory: [sword({ flags: flagsHex(OGOODO, OENCHA) })],
    })

    const events = h.run({ action: 'appraise', target: '장검' })

    expect(events).toEqual([
      {
        type: 'info:result',
        action: 'appraise',
        item: '장검',
        shotscur: 40,
        category: 'weapon',
        weaponClass: 'thrust',
        dice: { sdice: 8, ndice: 2, pdice: 1, adjustment: 2 },
        armor: null,
        traits: ['goodOnly', 'enchanted'],
      },
    ])
    expect(appraiseResultSchema.safeParse(events[0]).success).toBe(true)
  })

  it('서수 2로 두 번째 같은 이름 방어구를 감정한다', () => {
    const armor = (id: string, value: number): ObjectInstance =>
      makeObjectInstance({ _id: id, name: '갑옷', keys: ['갑옷'], type: ARMOR, armor: value })
    const { h } = setupAppraise({
      character: { class: INVINCIBLE },
      inventory: [armor('armor-1', 3), armor('armor-2', 5)],
    })

    expect(h.run({ action: 'appraise', target: '갑옷', ordinal: 2 })).toEqual([
      expect.objectContaining({ category: 'armor', armor: 5, weaponClass: null, dice: null }),
    ])
  })

  it('상태를 바꾸지 않는다 — register·마킹·방 송신 0회, 은신이 그대로다', () => {
    const hidden = { until: NOW + 100 }
    const { h, register, sendSpy } = setupAppraise({
      character: { class: THIEF, hidden },
      inventory: [sword()],
    })

    h.run({ action: 'appraise', target: '장검' })

    expect(register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.markObjectDeleted).not.toHaveBeenCalled()
    expect(sendSpy()).toBeDefined()
    expect(sendSpy()).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.infoDeps.liveRegistry.get('char-1')?.character.hidden).toEqual(hidden)
  })
})
