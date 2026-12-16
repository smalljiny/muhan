import { describe, it, expect } from 'vitest'
import { SPELL_NO, type RoomNode } from 'shared'
import { CLERIC, FIGHTER, INVINCIBLE, MAGE } from '../combat/constants.js'
import { ITEM_DELIVERIES } from '../magic/castContext.js'
import type { Caster } from '../magic/caster.js'
import { SUPPORT_SPELLS, type SupportSpell } from '../magic/supportSpells.js'
import { makeCaster, makeRoom } from '../magic/offensiveSpell.testutil.js'
import {
  createRoomPlayerByIdResolver,
  createRoomPlayerResolver,
  type ResolveCharacterName,
} from '../world/roomTargetResolvers.js'
import { resolveSupportTarget, type SupportTargetDeps } from './castGates.js'
import { checkSupportItemPreGates } from './supportItemPreGates.js'

/**
 * 지원 주문 아이템 사전 게이트(D11·D13 확장)와 아이템 경로 대상 규칙.
 *
 * 사전 게이트는 명령 핸들러가 부수효과(대기 기록·은신 해제·튕김·명령 단계 spell_fail) 전에 부르는 순수 판정이다.
 * 서명에 rng가 없어 굴림을 쓸 수 없고, 마나를 읽기만 한다(차감 없음).
 *
 * 타인 대상 물약 거부("자신에게만", magic2.c:104·236·547, magic5.c:311, magic7.c:589, magic8.c:136,
 * magic3.c:612)는 물약 명령에 대상 필드가 없어 도달하지 않는다 — 그래서 사전 게이트에 넣지 않는다.
 */

function spellOf(spellNo: number): SupportSpell {
  const spell = SUPPORT_SPELLS.get(spellNo)
  if (spell === undefined) throw new Error(`SUPPORT_SPELLS에 ${spellNo}가 없다`)
  return spell
}

/** 전회복 통과 시전자 — 불제자·습득·마나 12. */
function clericCaster(over: Partial<Caster> = {}): Caster {
  return makeCaster({ class: CLERIC, mpCurrent: 12, knows: () => true, ...over })
}

describe('checkSupportItemPreGates — 전회복 SRVIGO (magic8.c:26-41)', () => {
  const spell = spellOf(SPELL_NO.SRVIGO)

  it('물약은 "주문이 실패했습니다."로 거부한다(:26-29) — 다른 조건을 모두 통과해도', () => {
    expect(checkSupportItemPreGates(spell, 'potion', clericCaster())).toEqual({
      ok: false,
      message: '주문이 실패했습니다.',
    })
  })

  it('물약 거부가 첫 단계다 — 미습득·비불제자·마나 0이어도 물약 문구다', () => {
    const caster = makeCaster({ class: MAGE, mpCurrent: 0, knows: () => false })
    expect(checkSupportItemPreGates(spell, 'potion', caster)).toEqual({
      ok: false,
      message: '주문이 실패했습니다.',
    })
  })

  describe.each(['scroll', 'wand'] as const)('%s', (delivery) => {
    it('미습득이면 messages.knowledge로 거부한다(:30) — 직업·마나보다 먼저', () => {
      const caster = makeCaster({ class: MAGE, mpCurrent: 0, knows: () => false })
      expect(checkSupportItemPreGates(spell, delivery, caster)).toEqual({
        ok: false,
        message: spell.messages.knowledge,
      })
    })

    it('비불제자면 messages.class로 거부한다(:34) — 원본 return(PROMPT) 소비 버그 대신 거부', () => {
      const caster = clericCaster({ class: FIGHTER, mpCurrent: 0 })
      expect(checkSupportItemPreGates(spell, delivery, caster)).toEqual({
        ok: false,
        message: spell.messages.class,
      })
    })

    it('마나 12 미만이면 messages.mana로 거부한다(:38)', () => {
      expect(checkSupportItemPreGates(spell, delivery, clericCaster({ mpCurrent: 11 }))).toEqual({
        ok: false,
        message: spell.messages.mana,
      })
    })

    it('불제자·습득·마나 12면 통과하고 마나를 차감하지 않는다', () => {
      const caster = clericCaster()
      expect(checkSupportItemPreGates(spell, delivery, caster)).toEqual({ ok: true })
      expect(caster.mpCurrent).toBe(12)
    })

    it('INVINCIBLE↑는 불제자가 아니어도 직업 단계를 통과한다', () => {
      expect(
        checkSupportItemPreGates(spell, delivery, clericCaster({ class: INVINCIBLE })),
      ).toEqual({ ok: true })
    })
  })
})

describe('checkSupportItemPreGates — 나머지 7종은 아이템 경로에서 항상 통과한다', () => {
  // 직업·습득·마나 게이트가 모두 `how == CAST` 조건부다(magic2.c:35-48·188-201·476-490, magic3.c:560,
  // magic5.c:264-278, magic7.c:544-558, magic8.c:92-106).
  const others = [...SUPPORT_SPELLS.values()].filter((s) => s.spellNo !== SPELL_NO.SRVIGO)
  const cases = others.flatMap((spell) =>
    ITEM_DELIVERIES.map((delivery) => [spell.spellNo, delivery] as const),
  )

  it.each(cases)('spellNo %i · %s — 미습득·MAGE·마나 0이어도 통과', (spellNo, delivery) => {
    const caster = makeCaster({ class: MAGE, mpCurrent: 0, knows: () => false })
    expect(checkSupportItemPreGates(spellOf(spellNo), delivery, caster)).toEqual({ ok: true })
  })
})

// ── 도력반 아이템 경로 대상 규칙(magic3.c:560·570·620) ─────────────────────────

const ME = 'char-me'
const OTHER = 'char-other'
const NAMES: ReadonlyMap<string, string> = new Map([
  [ME, '나그네'],
  [OTHER, '길동'],
])

function roomWith(occupants: readonly string[]): RoomNode {
  const room = makeRoom()
  for (const id of occupants) room.occupants.add(id)
  return room
}

function makeDeps(): SupportTargetDeps {
  const resolveCharacterName: ResolveCharacterName = (id) => NAMES.get(id)
  return {
    resolveRoomPlayer: createRoomPlayerResolver(resolveCharacterName, () => ''),
    resolveRoomPlayerById: createRoomPlayerByIdResolver(resolveCharacterName, () => ''),
    resolveCharacterName,
    isLive: () => true,
    hasPositiveHp: () => true,
  }
}

describe('resolveSupportTarget — 도력반 아이템 경로', () => {
  const spell = spellOf(SPELL_NO.SRESTO)
  const noTarget = { kind: 'rejected', message: '그런 사람은 존재하지 않습니다.' }

  it.each(ITEM_DELIVERIES)(
    '%s 무지목은 클래스와 무관하게 자기 시전이다(:570은 CAST+INVINCIBLE만 거부)',
    (delivery) => {
      for (const cls of [MAGE, INVINCIBLE]) {
        expect(
          resolveSupportTarget(
            makeDeps(),
            roomWith([ME]),
            ME,
            '',
            cls,
            spell,
            { kind: 'none' },
            delivery,
          ),
        ).toEqual({ kind: 'self' })
      }
    },
  )

  it.each(['scroll', 'wand'] as const)(
    '%s 이름 지목은 다른 플레이어만 허용한다(:620)',
    (delivery) => {
      const room = roomWith([ME, OTHER])
      const named = (query: string) =>
        resolveSupportTarget(
          makeDeps(),
          room,
          ME,
          '',
          MAGE,
          spell,
          { kind: 'name', query },
          delivery,
        )
      expect(named('길동')).toEqual({ kind: 'player', characterId: OTHER, name: '길동' })
      expect(named('나그네')).toEqual(noTarget)
      expect(named('없는사람')).toEqual(noTarget)
    },
  )

  it('CAST 무지목 INVINCIBLE 거부는 그대로다(delivery 미지정 = cast)', () => {
    expect(
      resolveSupportTarget(makeDeps(), roomWith([ME]), ME, '', INVINCIBLE, spell, { kind: 'none' }),
    ).toEqual({ kind: 'rejected', message: '자신에게 외울수 없습니다.' })
  })
})
