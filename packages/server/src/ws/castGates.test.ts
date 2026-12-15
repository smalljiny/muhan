import { describe, it, expect } from 'vitest'
import { SPELL_NO, spellByName, type RoomNode } from 'shared'
import { F_SET, PBLIND, PSILNC } from '../world/hexFlags.js'
import { setFlag } from '../world/door.js'
import { RNOMAG } from '../world/roomFlags.js'
import type { Caster } from '../magic/caster.js'
import { SUPPORT_SPELLS } from '../magic/supportSpells.js'
import { makeCaster, makeRoom, ospOrThrow } from '../magic/offensiveSpell.testutil.js'
import {
  checkCastGates,
  checkCasterGates,
  castWaitMessage,
  checkSpellGates,
  pleaseWaitMessage,
  type CastGateInput,
} from './castGates.js'
import { nameOf } from './castFixtures.testutil.js'

/**
 * 시전 사전 게이트 ①~⑧ — 스펙 §3.3, 오라클 `magic1.c:23-115`(cast)·`:835-843`(offensive_spell).
 *
 * 다층 guard 원칙(`.harness/rules/testing.md`): 각 거부 케이스는 `passingInput()`에서 **검증 대상 게이트
 * 하나만** 깨뜨린 입력을 쓴다. 기준 입력은 ①~⑧을 모두 통과하므로, 거부가 나면 그 원인은 깨뜨린 게이트다.
 */

/** 기준 공격 주문 — 삭풍(SHURTS, tier2 바람). 카탈로그 이름은 테스트가 직접 적지 않고 조회한다. */
const SPELL = SPELL_NO.SHURTS
const SPELL_NAME = nameOf(SPELL)
const OSP = ospOrThrow(SPELL)

/** ①~⑧을 모두 통과하는 기준 입력 — 플래그 없음·방 플래그 없음·대기 만료·MAGE·마나 충분·습득. */
function passingInput(over: Partial<CastGateInput> = {}): CastGateInput {
  return {
    flags: '',
    spellQuery: SPELL_NAME,
    room: makeRoom(),
    now: 100,
    nextCastAt: 0,
    caster: makeCaster({ mpCurrent: OSP.mp }),
    ...over,
  }
}

/** RNOMAG가 켜진 방 — makeRoom이 매번 새 배열을 주므로 다른 테스트와 공유되지 않는다. */
function noMagicRoom(): RoomNode {
  const room = makeRoom()
  setFlag(room.flags, RNOMAG)
  return room
}

/**
 * 거부를 단언하고 시전자 MP가 그대로임을 함께 단언한다(거부 시 부작용 없음). `passedWait`는 ⑤ 대기를 통과한
 * 뒤의 `checkSpellGates` 거부(⑥)만 true다 — 합성 함수 `checkCastGates`는 그 값을 그대로 옮긴다(#247).
 */
function expectRejected(input: CastGateInput, message: string, passedWait = false): void {
  const before = input.caster.mpCurrent
  expect(checkCastGates(input)).toEqual({ ok: false, message, passedWait })
  expect(input.caster.mpCurrent).toBe(before)
}

describe('checkCastGates — 통과', () => {
  it('①~⑧을 모두 통과하면 spellNo와 osp를 돌려주고 MP를 소비하지 않는다', () => {
    const input = passingInput()
    expect(checkCastGates(input)).toEqual({ ok: true, kind: 'offensive', spellNo: SPELL, osp: OSP })
    expect(input.caster.mpCurrent).toBe(OSP.mp)
  })

  it('유일 접두 질의도 같은 주문으로 해석한다', () => {
    // 카탈로그 전제 고정 — 접두 1글자가 기준 주문 하나에만 걸린다(깨지면 기준 주문을 바꾼다).
    const prefix = SPELL_NAME.slice(0, 1)
    expect(spellByName(prefix)).toEqual({ kind: 'found', spellNo: SPELL })
    expect(checkCastGates(passingInput({ spellQuery: prefix }))).toEqual({
      ok: true,
      kind: 'offensive',
      spellNo: SPELL,
      osp: OSP,
    })
  })
})

describe('checkCastGates — ① 실명', () => {
  it('PBLIND면 "아무것도 보이지 않습니다!"로 거부한다', () => {
    expectRejected(passingInput({ flags: F_SET('', PBLIND) }), '아무것도 보이지 않습니다!')
  })

  it('PBLIND는 PSILNC보다 먼저 본다(① → ②)', () => {
    const flags = F_SET(F_SET('', PBLIND), PSILNC)
    expectRejected(passingInput({ flags }), '아무것도 보이지 않습니다!')
  })
})

describe('checkCastGates — ② 침묵', () => {
  it('PSILNC면 "한마디도 할수 없습니다!"로 거부한다', () => {
    expectRejected(passingInput({ flags: F_SET('', PSILNC) }), '한마디도 할수 없습니다!')
  })

  it('PSILNC는 주문명 해석보다 먼저 본다(② → ③)', () => {
    expectRejected(
      passingInput({ flags: F_SET('', PSILNC), spellQuery: '없는주문이름' }),
      '한마디도 할수 없습니다!',
    )
  })
})

describe('checkCastGates — ③ 주문명', () => {
  it('일치하는 주문이 없으면 "그런 주문은 존재하지 않습니다."로 거부한다', () => {
    expectRejected(passingInput({ spellQuery: '없는주문이름' }), '그런 주문은 존재하지 않습니다.')
  })

  it('접두가 여러 주문에 걸리면 "펼치실 주문의 이름이 이상하군요."로 거부한다', () => {
    // 카탈로그 전제 고정 — '은둔'은 은둔법·은둔감지술 둘의 접두다(완전 일치 없음).
    expect(spellByName('은둔')).toEqual({ kind: 'ambiguous' })
    expectRejected(passingInput({ spellQuery: '은둔' }), '펼치실 주문의 이름이 이상하군요.')
  })

  it('주문명 해석은 RNOMAG보다 먼저 본다(③ → ④)', () => {
    expectRejected(
      passingInput({ spellQuery: '없는주문이름', room: noMagicRoom() }),
      '그런 주문은 존재하지 않습니다.',
    )
  })
})

describe('checkCastGates — ④ RNOMAG', () => {
  it('방에 RNOMAG가 켜져 있으면 "주술을 출수 하는데 실패 하셨습니다."로 거부한다', () => {
    expectRejected(passingInput({ room: noMagicRoom() }), '주술을 출수 하는데 실패 하셨습니다.')
  })

  it('RNOMAG는 대기시간보다 먼저 본다(④ → ⑤)', () => {
    expectRejected(
      passingInput({ room: noMagicRoom(), now: 100, nextCastAt: 103 }),
      '주술을 출수 하는데 실패 하셨습니다.',
    )
  })
})

describe('checkCastGates — ⑤ 대기시간', () => {
  it('남은 시간이 1초면 "1초만 기다리세요."로 거부한다', () => {
    expectRejected(passingInput({ now: 100, nextCastAt: 101 }), '1초만 기다리세요.')
  })

  it('남은 시간이 n초(n≠1)면 "{n}초동안 기다리세요."로 거부한다', () => {
    expectRejected(passingInput({ now: 100, nextCastAt: 103 }), '3초동안 기다리세요.')
  })

  it('남은 시간이 소수면 올림한 초로 안내한다', () => {
    expectRejected(passingInput({ now: 100, nextCastAt: 100.2 }), '1초만 기다리세요.')
    expectRejected(passingInput({ now: 100, nextCastAt: 102.5 }), '3초동안 기다리세요.')
  })

  it('now === nextCastAt이면 통과한다(오라클 t < i 만 거부)', () => {
    expect(checkCastGates(passingInput({ now: 100, nextCastAt: 100 }))).toEqual({
      ok: true,
      kind: 'offensive',
      spellNo: SPELL,
      osp: OSP,
    })
  })

  it('대기시간은 비-공격 주문 판정보다 먼저 본다(⑤ → ⑥)', () => {
    expectRejected(
      passingInput({ spellQuery: nameOf(SPELL_NO.STELEP), now: 100, nextCastAt: 102 }),
      '2초동안 기다리세요.',
    )
  })
})

describe('checkCastGates — ⑥ 공격도 지원도 아닌 주문', () => {
  it('공격·지원 표 어디에도 없으면(이동 축지법) "아직 쓸 수 없는 주문입니다."로 거부한다', () => {
    expectRejected(
      passingInput({ spellQuery: nameOf(SPELL_NO.STELEP) }),
      '아직 쓸 수 없는 주문입니다.',
      true,
    )
  })

  it('⑥ 거부는 class 0·마나·습득보다 먼저 본다(⑥ → ⑦·⑧)', () => {
    const caster = makeCaster({ class: 0, mpCurrent: 0, knows: () => false })
    expectRejected(
      passingInput({ spellQuery: nameOf(SPELL_NO.STELEP), caster }),
      '아직 쓸 수 없는 주문입니다.',
      true,
    )
  })

  it('지원 주문(회복)은 ⑥을 support로 통과하고 표 행을 싣는다', () => {
    const { caster: _caster, ...spellInput } = passingInput({
      spellQuery: nameOf(SPELL_NO.SVIGOR),
    })
    expect(checkSpellGates(spellInput)).toEqual({
      ok: true,
      kind: 'support',
      spellNo: SPELL_NO.SVIGOR,
      spell: SUPPORT_SPELLS.get(SPELL_NO.SVIGOR),
    })
  })

  it('지원 주문의 ⑧은 주문별 게이트로 판정한다(MAGE의 회복은 클래스 문구로 거부)', () => {
    expectRejected(
      passingInput({ spellQuery: nameOf(SPELL_NO.SVIGOR) }),
      '불제자와 무사만 쓸 수 있는 마법입니다.',
    )
  })

  it('지원 주문은 ⑦ class 0을 거치지 않는다(D17 — class 0의 해독 통과)', () => {
    const caster = makeCaster({ class: 0, mpCurrent: 100 })
    expect(checkCastGates(passingInput({ spellQuery: nameOf(SPELL_NO.SCUREP), caster }))).toEqual({
      ok: true,
      kind: 'support',
      spellNo: SPELL_NO.SCUREP,
      spell: SUPPORT_SPELLS.get(SPELL_NO.SCUREP),
    })
    expect(caster.mpCurrent).toBe(100)
  })
})

describe('checkCastGates — ⑦ class 0', () => {
  it('class 0이면 "당신은 공격주문을 쓸 수 없는 직업을 갖고 있습니다."로 거부한다', () => {
    expectRejected(
      passingInput({ caster: makeCaster({ class: 0, mpCurrent: OSP.mp }) }),
      '당신은 공격주문을 쓸 수 없는 직업을 갖고 있습니다.',
    )
  })

  it('class 0은 마나·습득보다 먼저 본다(⑦ → ⑧)', () => {
    expectRejected(
      passingInput({ caster: makeCaster({ class: 0, mpCurrent: 0, knows: () => false }) }),
      '당신은 공격주문을 쓸 수 없는 직업을 갖고 있습니다.',
    )
  })
})

describe('checkCastGates — ⑧ 마나·습득', () => {
  it('MP가 osp.mp 미만이면 "당신의 도력이 부족합니다."로 거부한다', () => {
    expectRejected(
      passingInput({ caster: makeCaster({ mpCurrent: OSP.mp - 1 }) }),
      '당신의 도력이 부족합니다.',
    )
  })

  it('MP가 osp.mp와 같으면 통과한다(< 만 거부)', () => {
    const caster: Caster = makeCaster({ mpCurrent: OSP.mp })
    expect(checkCastGates(passingInput({ caster })).ok).toBe(true)
  })

  it('주문을 모르면 "당신은 아직 그런 주문을 터득하지 못했습니다."로 거부한다', () => {
    expectRejected(
      passingInput({ caster: makeCaster({ mpCurrent: OSP.mp, knows: () => false }) }),
      '당신은 아직 그런 주문을 터득하지 못했습니다.',
    )
  })

  it('마나 부족은 미습득보다 먼저 본다(evaluateGate 순서)', () => {
    expectRejected(
      passingInput({ caster: makeCaster({ mpCurrent: OSP.mp - 1, knows: () => false }) }),
      '당신의 도력이 부족합니다.',
    )
  })

  it('습득 여부는 해석된 spellNo로 묻는다', () => {
    const asked: number[] = []
    const caster = makeCaster({
      mpCurrent: OSP.mp,
      knows: (spellNo) => {
        asked.push(spellNo)
        return true
      },
    })
    checkCastGates(passingInput({ caster }))
    expect(asked).toEqual([SPELL])
  })
})

describe('단계 분리 — checkSpellGates(①~⑥)·checkCasterGates(⑦·⑧)', () => {
  it('checkSpellGates는 시전자 없이 ①~⑥만 판정하고 통과면 spellNo·osp를 돌려준다', () => {
    const { caster: _caster, ...spellInput } = passingInput()
    expect(checkSpellGates(spellInput)).toEqual({
      ok: true,
      kind: 'offensive',
      spellNo: SPELL,
      osp: OSP,
    })
  })

  it('checkSpellGates는 ①~⑥ 거부 문구를 checkCastGates와 같게 낸다', () => {
    const { caster: _caster, ...spellInput } = passingInput({ now: 100, nextCastAt: 102 })
    expect(checkSpellGates(spellInput)).toEqual({
      ok: false,
      message: '2초동안 기다리세요.',
      passedWait: false,
    })
  })

  it('checkCasterGates는 ⑦ → ⑧ 순으로 시전자만 판정한다', () => {
    expect(checkCasterGates(makeCaster({ class: 0, mpCurrent: 0 }), SPELL, OSP)).toEqual({
      ok: false,
      message: '당신은 공격주문을 쓸 수 없는 직업을 갖고 있습니다.',
      passedWait: false,
    })
    expect(checkCasterGates(makeCaster({ mpCurrent: OSP.mp - 1 }), SPELL, OSP)).toEqual({
      ok: false,
      message: '당신의 도력이 부족합니다.',
      passedWait: false,
    })
    expect(checkCasterGates(makeCaster({ mpCurrent: OSP.mp }), SPELL, OSP)).toEqual({
      ok: true,
      kind: 'offensive',
      spellNo: SPELL,
      osp: OSP,
    })
  })
})

describe('pleaseWaitMessage — misc.c:734-742', () => {
  it('1이면 "1초만 기다리세요."', () => {
    expect(pleaseWaitMessage(1)).toBe('1초만 기다리세요.')
  })

  it('1이 아니면 "{n}초동안 기다리세요."', () => {
    expect(pleaseWaitMessage(2)).toBe('2초동안 기다리세요.')
    expect(pleaseWaitMessage(5)).toBe('5초동안 기다리세요.')
  })
})

describe('castWaitMessage — 시전 대기 판정(magic1.c:77-84·748-754)', () => {
  it('now가 nextCastAt 이상이면 대기가 없다(경계 같으면 통과)', () => {
    expect(castWaitMessage(100, 100)).toBeUndefined()
    expect(castWaitMessage(101, 100)).toBeUndefined()
  })

  it('now < nextCastAt이면 남은 초를 올림해 안내한다', () => {
    expect(castWaitMessage(100, 103)).toBe('3초동안 기다리세요.')
    expect(castWaitMessage(100, 100.5)).toBe('1초만 기다리세요.')
  })
})

/**
 * 은신 해제 경계(#247, 스펙 §3.3) — 오라클 cast()는 ⑤ 대기 통과 직후 `F_CLR(PHIDDN)`(magic1.c:86)을 한다.
 * 호출부(`handlers/cast.ts`)는 `checkSpellGates`의 `ok || passedWait`로 해제 여부를 정하므로, ①~⑤ 거부는 false,
 * ⑤ 뒤의 ⑥ 거부만 true여야 한다. ⑦·⑧(공격)·지원 ⑧ 거부는 해제 판단에 쓰이지 않아 false다.
 */
describe('checkSpellGates — 거부 단계별 passedWait', () => {
  const spellOnly = (over: Partial<CastGateInput> = {}) => {
    const { caster: _caster, ...rest } = passingInput(over)
    return rest
  }

  it.each([
    ['① 실명', (): ReturnType<typeof spellOnly> => spellOnly({ flags: F_SET('', PBLIND) })],
    ['② 침묵', (): ReturnType<typeof spellOnly> => spellOnly({ flags: F_SET('', PSILNC) })],
    ['③ 주문명 없음', (): ReturnType<typeof spellOnly> => spellOnly({ spellQuery: '없는주문' })],
    ['④ RNOMAG', (): ReturnType<typeof spellOnly> => spellOnly({ room: noMagicRoom() })],
    ['⑤ 대기', (): ReturnType<typeof spellOnly> => spellOnly({ now: 100, nextCastAt: 101 })],
  ])('%s 거부는 passedWait false다', (_label, input) => {
    expect(checkSpellGates(input())).toMatchObject({ ok: false, passedWait: false })
  })

  it('⑥ 미지원 주문 거부는 passedWait true다(⑤ 통과 뒤)', () => {
    expect(checkSpellGates(spellOnly({ spellQuery: nameOf(SPELL_NO.STELEP) }))).toEqual({
      ok: false,
      message: '아직 쓸 수 없는 주문입니다.',
      passedWait: true,
    })
  })

  it('⑦ class 0·⑧ 마나 거부(checkCasterGates)는 passedWait false다', () => {
    expect(checkCasterGates(makeCaster({ class: 0 }), SPELL, OSP)).toMatchObject({
      passedWait: false,
    })
    expect(checkCasterGates(makeCaster({ mpCurrent: 0 }), SPELL, OSP)).toMatchObject({
      passedWait: false,
    })
  })

  it('지원 ⑧ 거부(checkCastGates 합성)는 passedWait false다', () => {
    expect(checkCastGates(passingInput({ spellQuery: nameOf(SPELL_NO.SVIGOR) }))).toMatchObject({
      ok: false,
      passedWait: false,
    })
  })
})
