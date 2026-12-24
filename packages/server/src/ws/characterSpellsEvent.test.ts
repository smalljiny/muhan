import { describe, expect, it } from 'vitest'
import { SPELL_CATALOG, SPELL_NO, emptySpellStore, serverEventSchema, setKnown } from 'shared'
import { spellFamilyOf } from '../magic/spellFamily.js'
import { characterSpellsEvent } from './characterSpellsEvent.js'

/**
 * 배운 주문 목록 이벤트(known-spells-event 스펙 §3.2) — 시전 판정의 표에서 묶음·도력·대상을 읽는지 본다.
 */
function learned(...spellNos: readonly number[]): number[] {
  return spellNos.reduce<number[]>((store, spellNo) => setKnown(store, spellNo), emptySpellStore())
}

const ALL_LEARNED = learned(...SPELL_CATALOG.map(({ spellNo }) => spellNo))

/** 시전 판정의 표에 적힌 도력 — 공격 주문의 행만 필드 이름이 다르다. */
function tableManaCost(spellNo: number): number {
  const family = spellFamilyOf(spellNo)
  if (family === undefined) throw new Error(`표에 없는 주문: ${spellNo}`)
  return family.kind === 'offensive' ? family.row.mp : family.row.manaCost
}

function spellNoOf(name: string): number {
  const entry = SPELL_CATALOG.find(({ koreanName }) => koreanName === name)
  if (entry === undefined) throw new Error(`목록에 없는 주문: ${name}`)
  return entry.spellNo
}

describe('characterSpellsEvent', () => {
  it('배운 주문이 없으면 빈 목록이다', () => {
    expect(characterSpellsEvent(emptySpellStore())).toEqual({
      type: 'character:spells',
      spells: [],
    })
    expect(characterSpellsEvent([])).toEqual({ type: 'character:spells', spells: [] })
  })

  it('모두 배우면 효과가 없는 여섯을 뺀 50개다', () => {
    const names = characterSpellsEvent(ALL_LEARNED).spells.map(({ name }) => name)

    const missing = SPELL_CATALOG.map(({ koreanName }) => koreanName).filter(
      (name) => !names.includes(name),
    )
    expect(names).toHaveLength(50)
    expect(missing).toEqual(['빙의', '귀환', '소환', '추적', '천리안', '전송'])
  })

  it('효과가 없는 주문만 배웠으면 빈 목록이다', () => {
    const spells = learned(SPELL_NO.SENCHA, SPELL_NO.SRECAL, SPELL_NO.STRANO)

    expect(characterSpellsEvent(spells).spells).toEqual([])
  })

  it('배운 주문만 배운 차례와 무관하게 주문 번호 순서로 싣는다', () => {
    const spells = learned(SPELL_NO.SCHARM, SPELL_NO.SBLESS, SPELL_NO.SVIGOR)

    expect(characterSpellsEvent(spells).spells.map(({ name }) => name)).toEqual([
      '회복',
      '성현진',
      '이혼대법',
    ])
  })

  it('모두 배운 목록의 주문 번호가 오름차순이다', () => {
    const spellNos = characterSpellsEvent(ALL_LEARNED).spells.map(({ name }) => spellNoOf(name))

    expect(spellNos).toEqual([...spellNos].sort((a, b) => a - b))
  })

  it.each([
    ['공격', SPELL_NO.SHURTS, '삭풍', 'attack', ['creature', 'player']],
    ['디버프', SPELL_NO.SBEFUD, '혼동', 'attack', ['creature', 'player']],
    ['지원, 대상 하나', SPELL_NO.SVIGOR, '회복', 'heal', ['self', 'player']],
    ['지원, 대상 하나인 축지법', SPELL_NO.STELEP, '축지법', 'aid', ['self', 'player']],
    ['지원, 방 전체', SPELL_NO.SRVIGO, '전회복', 'heal', ['self']],
    ['지원, 도력반', SPELL_NO.SRESTO, '도력반', 'heal', ['player']],
    ['버프, 자신이나 사람', SPELL_NO.SBLESS, '성현진', 'aid', ['self', 'player']],
    ['버프, 자신만', SPELL_NO.SLIGHT, '발광', 'aid', ['self']],
  ])('%s 주문의 묶음과 대상', (_label, spellNo, name, group, targets) => {
    expect(characterSpellsEvent(learned(spellNo)).spells).toEqual([
      { name, group, manaCost: tableManaCost(spellNo), targets },
    ])
  })

  it('모든 주문의 도력이 시전 판정의 표와 같다', () => {
    const { spells } = characterSpellsEvent(ALL_LEARNED)

    expect(spells).not.toHaveLength(0)
    expect(spells.map(({ name, manaCost }) => [name, manaCost])).toEqual(
      spells.map(({ name }) => [name, tableManaCost(spellNoOf(name))]),
    )
  })

  it('모두 배운 목록이 와이어 스키마를 그대로 통과한다', () => {
    const event = characterSpellsEvent(ALL_LEARNED)

    expect(serverEventSchema.parse(event)).toEqual(event)
  })
})
