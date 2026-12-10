import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type Character } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { grantBuff } from '../magic/spellDuration.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, PINVIS } from '../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { applyBuffEffect, type ApplyBuffEffectDeps } from './applyBuffEffect.js'

/**
 * applyBuffEffect — 버프 실행 코어가 만든 새 Character에서 `buffs`만 대상 라이브 문서로 옮기고 전투상태를
 * 다시 조립한다(#229 스펙 §3.7, D8). 레지스트리는 실물을 쓴다(등록 여부·교체가 계약이다). 마킹·로거·송신만 가짜다.
 */

const TARGET = 'tgt-1'
const CASTER = 'cst-1'
const NOW = 100
const DOC_HP = 7
const DOC_EXP = 1234

function targetDoc(overrides: Partial<Character> = {}): Character {
  return makeCharacter({ _id: TARGET, hpCurrent: DOC_HP, experience: DOC_EXP, ...overrides })
}

interface Setup {
  readonly deps: ApplyBuffEffectDeps
  readonly liveRegistry: ReturnType<typeof createLiveCharacterRegistry>
  readonly combatRegistry: ReturnType<typeof createCombatRegistry>
  readonly markCharacterDirty: ReturnType<typeof vi.fn>
  readonly sendToCharacter: ReturnType<typeof vi.fn>
  readonly logger: { readonly error: ReturnType<typeof vi.fn> }
}

function setup(opts: { readonly registered: boolean; readonly withCombat: boolean }): Setup {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const character = targetDoc()
  const live = { character, inventory: [] }
  if (opts.registered) liveRegistry.register(live)
  if (opts.withCombat) {
    combatRegistry.register(assemblePlayerCombatState(live, composeCharacterFlags(character, NOW)))
  }
  const markCharacterDirty = vi.fn()
  const sendToCharacter = vi.fn()
  const logger = { error: vi.fn() }
  // 송신 spy는 deps 타입 밖이다 — 이 함수가 송신 seam을 받지도 쓰지도 않음을 관찰한다(D8).
  const deps: ApplyBuffEffectDeps & { readonly sendToCharacter: typeof sendToCharacter } = {
    liveRegistry,
    combatRegistry,
    markCharacterDirty,
    logger,
    sendToCharacter,
  }
  return { deps, liveRegistry, combatRegistry, markCharacterDirty, sendToCharacter, logger }
}

/** 실행 코어 산출물 흉내 — 해석 시점 스냅샷에 버프를 기록하되 다른 필드는 라이브와 다르게 둔다. */
function nextWith(spellNo: number, until = NOW + 600): Character {
  return grantBuff(targetDoc({ hpCurrent: 1, experience: 1 }), spellNo, until)
}

function docOf(s: Setup): Character {
  const live = s.liveRegistry.get(TARGET)
  if (live === undefined) throw new Error('대상 라이브 엔트리 없음')
  return live.character
}

describe('applyBuffEffect', () => {
  it('buffs만 옮겨 쓴다 — 입력 Character의 hp·경험치가 달라도 라이브 값을 지킨다', () => {
    const s = setup({ registered: true, withCombat: false })
    const next = nextWith(SPELL_NO.SPROTE)

    expect(applyBuffEffect(s.deps, TARGET, next, NOW, CASTER)).toBe(true)

    const doc = docOf(s)
    expect(doc.buffs).toEqual(next.buffs)
    expect(doc.hpCurrent).toBe(DOC_HP)
    expect(doc.experience).toBe(DOC_EXP)
  })

  it('수호진이면 등록 전투상태의 AC가 다시 조립된다(D8)', () => {
    const s = setup({ registered: true, withCombat: true })
    const before = s.combatRegistry.get(TARGET)

    applyBuffEffect(s.deps, TARGET, nextWith(SPELL_NO.SPROTE), NOW, CASTER)

    const after = s.combatRegistry.get(TARGET)
    expect(after).not.toBe(before)
    expect(after?.armor).not.toBe(before?.armor)
  })

  it('은둔법이면 등록 전투상태 flags에 PINVIS가 선다', () => {
    const s = setup({ registered: true, withCombat: true })
    expect(F_ISSET(s.combatRegistry.get(TARGET)?.flags ?? '', PINVIS)).toBe(false)

    applyBuffEffect(s.deps, TARGET, nextWith(SPELL_NO.SINVIS), NOW, CASTER)

    expect(F_ISSET(s.combatRegistry.get(TARGET)?.flags ?? '', PINVIS)).toBe(true)
  })

  it('등록 전투상태가 없으면 새로 등록하지 않는다', () => {
    const s = setup({ registered: true, withCombat: false })

    applyBuffEffect(s.deps, TARGET, nextWith(SPELL_NO.SPROTE), NOW, CASTER)

    expect(s.combatRegistry.get(TARGET)).toBeUndefined()
  })

  it('대상 ≠ 시전자면 새 문서로 markCharacterDirty 1회', () => {
    const s = setup({ registered: true, withCombat: false })

    applyBuffEffect(s.deps, TARGET, nextWith(SPELL_NO.SPROTE), NOW, CASTER)

    expect(s.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(s.markCharacterDirty).toHaveBeenCalledWith(TARGET, docOf(s))
  })

  it('대상이 전투 중이면 등록 전투상태의 hp·mp를 얹은 문서를 등록·마킹한다(세션 중 hp·mp의 진실은 전투상태)', () => {
    const s = setup({ registered: true, withCombat: true })
    const state = s.combatRegistry.get(TARGET)
    if (state === undefined) throw new Error('전투상태 없음')
    state.hpCurrent = DOC_HP + 3
    state.mpCurrent = 1

    applyBuffEffect(s.deps, TARGET, nextWith(SPELL_NO.SPROTE), NOW, CASTER)

    const doc = docOf(s)
    expect(doc.hpCurrent).toBe(DOC_HP + 3)
    expect(doc.mpCurrent).toBe(1)
    expect(doc.buffs).toHaveProperty(String(SPELL_NO.SPROTE))
    expect(s.markCharacterDirty).toHaveBeenCalledWith(TARGET, doc)
    expect(s.combatRegistry.get(TARGET)?.hpCurrent).toBe(DOC_HP + 3)
  })

  it('대상 = 시전자면 마킹하지 않는다(시전자 반영 단계가 1회 맡는다)', () => {
    const s = setup({ registered: true, withCombat: false })

    expect(applyBuffEffect(s.deps, TARGET, nextWith(SPELL_NO.SPROTE), NOW, TARGET)).toBe(true)

    expect(s.markCharacterDirty).not.toHaveBeenCalled()
    expect(docOf(s).buffs).toHaveProperty(String(SPELL_NO.SPROTE))
  })

  it('character:stats를 보내지 않는다(스탯 스냅샷 필드가 바뀌지 않는다)', () => {
    const s = setup({ registered: true, withCombat: true })

    applyBuffEffect(s.deps, TARGET, nextWith(SPELL_NO.SPROTE), NOW, CASTER)

    expect(s.sendToCharacter).not.toHaveBeenCalled()
  })

  it('입력 엔트리·Character를 바꾸지 않는다(불변 갱신)', () => {
    const s = setup({ registered: true, withCombat: false })
    const original = s.liveRegistry.get(TARGET)
    const next = nextWith(SPELL_NO.SPROTE)
    const nextSnapshot = structuredClone(next)

    applyBuffEffect(s.deps, TARGET, next, NOW, CASTER)

    expect(original?.character.buffs ?? {}).toEqual({})
    expect(next).toEqual(nextSnapshot)
  })

  it('라이브 미등록 대상이면 쓰지 않고 로그 1건을 남기고 false다(던지지 않는다)', () => {
    const s = setup({ registered: false, withCombat: false })

    expect(applyBuffEffect(s.deps, TARGET, nextWith(SPELL_NO.SPROTE), NOW, CASTER)).toBe(false)

    expect(s.liveRegistry.get(TARGET)).toBeUndefined()
    expect(s.markCharacterDirty).not.toHaveBeenCalled()
    expect(s.logger.error).toHaveBeenCalledTimes(1)
  })
})
