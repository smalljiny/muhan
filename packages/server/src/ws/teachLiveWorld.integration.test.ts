import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, isKnown, type Character, type ServerEvent } from 'shared'
import {
  ARENA,
  START_TICK,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { MAGE } from '../combat/constants.js'
import { knownSpells, nameOf } from './castFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 주문 전수 라이브 통합 테스트(teach-command 스펙 Goal 6·Story 4).
 *
 * 프로덕션 조립(`createLiveWorldWiring`)의 deps를 plugin과 같은 `buildGameCommandDeps`로 라우터 레지스트리에
 * 연결하고 `dispatch`로 `progress:teach`를 보낸다. 핸들러 deps를 손으로 조립하지 않는다.
 * 같은 방(ARENA)에 라이브 세션 셋을 둔다 — 시전자 A(MAGE, 전수할 주문 보유), 대상 B(그 주문 미보유),
 * 관찰자 C. 전수에는 굴림이 없으므로 굴림 seam(`dice.js`)을 바꾸지 않는다.
 *
 * 전수 주문은 spllv 2인 `성현진`(SBLESS)이다 — MAGE가 전수할 권한이 있는 등급이다(magic1.c:212-235).
 * 관측 seam: 대상·관찰자 송신은 wiring transport(`h.send`), 영속은 묶음 `markDirty`(write-behind)다.
 */

const A = 'char-a'
const B = 'char-b'
const C = 'char-c'
const A_NAME = '스승'
const B_NAME = '제자'
const C_NAME = '구경꾼'

/** MAGE가 전수할 수 있는 spllv 2 주문. */
const TEACH_SPELL_NO = SPELL_NO.SBLESS
/** A가 모르는 주문 — 시전자 지식 게이트(magic1.c:192)에서 거부된다. */
const UNKNOWN_SPELL_NO = SPELL_NO.SVIGOR

const harness = useTrackedHarness()

/** 전수 시전자 시드 — MAGE, 전수할 주문만 습득한다. */
function teacher(overrides: Partial<Character> = {}): Character {
  return player(A, A_NAME, ARENA, {
    class: MAGE,
    spells: knownSpells(TEACH_SPELL_NO),
    ...overrides,
  })
}

/** 세 세션이 모두 같은 방에 진입한 하네스. 진입 통지는 지운다. */
async function enterAll(seedA: Character): Promise<LiveWorldHarness> {
  const h = harness({
    seeds: [seedA, player(B, B_NAME, ARENA), player(C, C_NAME, ARENA)],
  })
  await h.enter(A)
  await h.enter(B)
  await h.enter(C)
  h.clearSent()
  h.markDirty.mockClear()
  return h
}

/** plugin과 같은 조립(`buildGameCommandDeps`)으로 만든 레지스트리에 A의 전수 명령을 디스패치한다. */
function teachAs(h: LiveWorldHarness, spell: string): readonly ServerEvent[] {
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  const result = dispatch(
    registry,
    { type: 'progress:teach', target: B_NAME, spell, id: 't1' },
    { accountId: `acct-${A}`, characterId: A },
    createPermissivePermissionAdapter(),
  )
  expect(result.outcome).toBe('handled')
  return result.events
}

/** 한 캐릭터가 받은 이벤트 중 그 type만 고른다. */
function sentOfType(
  h: LiveWorldHarness,
  characterId: string,
  type: ServerEvent['type'],
): ServerEvent[] {
  return h.eventsFor(characterId).filter((e) => e.type === type)
}

describe('주문 전수 — 프로덕션 조립 경로(라이브 세션 셋)', () => {
  it('성공: B의 라이브 spells에 비트가 켜지고 B 문서가 마킹되며, B·C·A가 각자의 통지를 받는다', async () => {
    const h = await enterAll(teacher())
    const spellName = nameOf(TEACH_SPELL_NO)
    expect(isKnown(h.live(B).spells, TEACH_SPELL_NO)).toBe(false)

    const events = teachAs(h, spellName)

    expect(events).toEqual([
      { type: 'progress:taught', targetName: B_NAME, spellNo: TEACH_SPELL_NO, spellName },
    ])
    // 대상 spell store가 라이브 엔트리에서 실제로 바뀐다.
    expect(isKnown(h.live(B).spells, TEACH_SPELL_NO)).toBe(true)
    // write-behind 마킹 seam에 B 문서가 기록된다(새 비트 포함).
    const saved = h.lastSaved(B)
    expect(saved).toBeDefined()
    expect(isKnown(saved?.spells ?? [], TEACH_SPELL_NO)).toBe(true)

    expect(only(h.eventsFor(B), 'progress:learned')).toEqual({
      type: 'progress:learned',
      teacherName: A_NAME,
      spellNo: TEACH_SPELL_NO,
      spellName,
      spells: h.live(B).spells,
    })
    // 배운 사람만 새 주문 목록을 받는다.
    expect(h.eventsFor(B).map((e) => e.type)).toEqual(['progress:learned', 'character:spells'])
    expect(only(h.eventsFor(B), 'character:spells').spells.map(({ name }) => name)).toEqual([
      spellName,
    ])
    expect(sentOfType(h, A, 'character:spells')).toEqual([])
    expect(sentOfType(h, C, 'character:spells')).toEqual([])
    expect(only(h.eventsFor(C), 'progress:teachObserved')).toEqual({
      type: 'progress:teachObserved',
      teacherName: A_NAME,
      targetName: B_NAME,
      spellName,
    })
    // 관찰자 통지는 C에게만 간다 — 시전자·대상은 제외된다.
    expect(sentOfType(h, A, 'progress:teachObserved')).toEqual([])
    expect(sentOfType(h, B, 'progress:teachObserved')).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('거부: A가 모르는 주문을 지목하면 error{rule_rejected} 1개이고 B의 spells와 B·C 수신이 그대로다', async () => {
    const h = await enterAll(teacher())
    const spellsBefore = [...h.live(B).spells]

    const events = teachAs(h, nameOf(UNKNOWN_SPELL_NO))

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '당신은 아직 그런 주문을 터득하지 못했습니다',
        correlationId: 't1',
      },
    ])
    expect(h.live(B).spells).toEqual(spellsBefore)
    expect(h.eventsFor(B)).toEqual([])
    expect(h.eventsFor(C)).toEqual([])
    expect(h.markDirty).not.toHaveBeenCalledWith('characters', B, expect.anything())
  })

  it('은신 해제: 숨은 A가 전수에 성공하면 A의 hidden이 풀리고 B는 주문을 배운다', async () => {
    const h = await enterAll(teacher({ hidden: { until: START_TICK + 300 } }))
    expect(h.live(A).hidden).toEqual({ until: START_TICK + 300 })

    const events = teachAs(h, nameOf(TEACH_SPELL_NO))

    expect(events.map((e) => e.type)).toEqual(['progress:taught'])
    expect(h.live(A).hidden).toBeNull()
    expect(isKnown(h.live(B).spells, TEACH_SPELL_NO)).toBe(true)
    expect(only(h.eventsFor(C), 'progress:teachObserved').teacherName).toBe(A_NAME)
  })
})
