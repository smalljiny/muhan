import type { ServerEvent, ServerEventPayload } from 'shared/protocol'
import { describe, expect, expectTypeOf, it } from 'vitest'

import { BOLT, HEAL, spellsEvent } from '../test/spellFixtures.testutil'
import { nextKnownSpells, type KnownSpells } from './knownSpellsState'

// 본인이 배운 주문의 상태 전이(web-client-spell-drawer 스펙 §3.1).

const KNOWN: KnownSpells = [HEAL]

describe('KnownSpells', () => {
  it('배운 주문 이벤트의 목록이다', () => {
    expectTypeOf<KnownSpells>().toEqualTypeOf<
      Readonly<ServerEventPayload<'character:spells'>['spells']>
    >()
  })
})

describe('nextKnownSpells', () => {
  it('목록을 받으면 받은 차례 그대로 안다', () => {
    expect(nextKnownSpells(null, spellsEvent(BOLT, HEAL))).toEqual([BOLT, HEAL])
  })

  it('새 목록은 앞의 목록에 더하지 않고 통째로 바꾼다', () => {
    expect(nextKnownSpells(KNOWN, spellsEvent(BOLT))).toEqual([BOLT])
  })

  it('빈 목록은 모르는 것(null)이 아니라 배운 주문이 없는 것이다', () => {
    expect(nextKnownSpells(null, spellsEvent())).toEqual([])
    expect(nextKnownSpells(KNOWN, spellsEvent())).toEqual([])
  })

  it('캐릭터로 들어가면 같은 캐릭터여도 모른다', () => {
    const entered: ServerEvent = { type: 'session:entered', characterId: 'c1' }
    expect(nextKnownSpells(KNOWN, entered, 'c1')).toBeNull()
  })

  it('같은 캐릭터로 재개하면 그대로다', () => {
    const resumed: ServerEvent = { type: 'session:resumed', characterId: 'c1' }
    expect(nextKnownSpells(KNOWN, resumed, 'c1')).toBe(KNOWN)
  })

  it('다른 캐릭터로 재개하거나 직전 캐릭터를 모르면 모른다', () => {
    const resumed: ServerEvent = { type: 'session:resumed', characterId: 'c1' }
    expect(nextKnownSpells(KNOWN, resumed, 'c2')).toBeNull()
    expect(nextKnownSpells(KNOWN, resumed)).toBeNull()
  })

  it('다른 이벤트로는 바꾸지 않는다', () => {
    const echo: ServerEvent = { type: 'debug:echo:result', text: '퐁' }
    expect(nextKnownSpells(KNOWN, echo, 'c1')).toBe(KNOWN)
    expect(nextKnownSpells(null, echo, 'c1')).toBeNull()
  })
})
