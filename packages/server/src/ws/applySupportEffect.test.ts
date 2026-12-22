import { describe, it, expect, vi } from 'vitest'
import { resolveHpMax, resolveMpMax, type Character, type SupportEffect } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { grantBlind, grantDisease, grantPoison, INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, PBLIND, PDISEA, PPOISN } from '../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { applySupportEffect } from './applySupportEffect.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { makeSpellWorld } from './handlers/spellWorld.testutil.js'

/**
 * applySupportEffect — 지원 주문 효과를 대상 플레이어의 전투상태·라이브 문서에 반영한다(스펙 §3.4 4단계,
 * D14·D15, 계획 P5). 레지스트리는 실물을 쓴다(등록 여부·교체가 계약이다). 송신·마킹·로거만 가짜다.
 */

const TARGET = 'tgt-1'
const CASTER = 'cst-1'
const NOW = 100

/** 대상 문서 HP·MP — 상한보다 충분히 낮게 둔다. */
const DOC_HP = 5
const DOC_MP = 2
/** 전투상태 HP·MP — 문서와 달라야 기준값(D14)을 가를 수 있다. */
const STATE_HP = 9
const STATE_MP = 4

function targetDoc(overrides: Partial<Character> = {}): Character {
  return makeCharacter({ _id: TARGET, hpCurrent: DOC_HP, mpCurrent: DOC_MP, ...overrides })
}

const HP_MAX = resolveHpMax(targetDoc())
const MP_MAX = resolveMpMax(targetDoc())

interface Setup {
  readonly deps: Parameters<typeof applySupportEffect>[0]
  readonly liveRegistry: ReturnType<typeof createLiveCharacterRegistry>
  readonly combatRegistry: ReturnType<typeof createCombatRegistry>
  readonly markCharacterDirty: ReturnType<typeof vi.fn>
  readonly sendToCharacter: ReturnType<typeof vi.fn>
  readonly logger: { readonly error: ReturnType<typeof vi.fn> }
  /** 등록한 전투상태(없으면 undefined) — in-place 갱신 단언용 원래 참조. */
  readonly state: PlayerCombatState | undefined
}

function setup(opts: {
  readonly character?: Character
  readonly withCombat: boolean
  readonly sendThrows?: boolean
}): Setup {
  const character = opts.character ?? targetDoc()
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const live = { character, inventory: [] }
  liveRegistry.register(live)
  let state: PlayerCombatState | undefined
  if (opts.withCombat) {
    state = {
      ...assemblePlayerCombatState(live, composeCharacterFlags(character, NOW)),
      hpCurrent: STATE_HP,
      mpCurrent: STATE_MP,
    }
    combatRegistry.register(state)
  }
  const markCharacterDirty = vi.fn()
  const sendToCharacter = vi.fn(() => {
    if (opts.sendThrows === true) throw new Error('송신 실패')
  })
  const logger = { error: vi.fn() }
  return {
    deps: {
      liveRegistry,
      combatRegistry,
      markCharacterDirty,
      sendToCharacter,
      logger,
      spellWorld: makeSpellWorld(),
    },
    liveRegistry,
    combatRegistry,
    markCharacterDirty,
    sendToCharacter,
    logger,
    state,
  }
}

function docOf(s: Setup): Character {
  const live = s.liveRegistry.get(TARGET)
  if (live === undefined) throw new Error('대상 라이브 엔트리 없음')
  return live.character
}

describe.each([
  { label: '전투상태 있음', withCombat: true, baseHp: STATE_HP, baseMp: STATE_MP },
  { label: '전투상태 없음', withCombat: false, baseHp: DOC_HP, baseMp: DOC_MP },
])('applySupportEffect — $label', ({ withCombat, baseHp, baseMp }) => {
  /** 반영 뒤 문서와 (있으면) 원래·새 등록 전투상태가 모두 기대 HP·MP인지 단언한다. */
  function expectVitals(s: Setup, hp: number, mp: number): void {
    expect(docOf(s)).toMatchObject({ hpCurrent: hp, mpCurrent: mp })
    if (withCombat) {
      expect(s.state).toMatchObject({ hpCurrent: hp, mpCurrent: mp })
      expect(s.combatRegistry.get(TARGET)).toMatchObject({ hpCurrent: hp, mpCurrent: mp })
    } else {
      expect(s.combatRegistry.get(TARGET)).toBeUndefined()
    }
  }

  it('heal은 기준 HP에 amount를 더하고 MP는 그대로 둔다', () => {
    const s = setup({ withCombat })
    expect(applySupportEffect(s.deps, TARGET, { kind: 'heal', amount: 3 }, NOW, CASTER)).toBe(true)
    expectVitals(s, baseHp + 3, baseMp)
  })

  it('heal은 resolveHpMax 상한을 넘지 않는다', () => {
    const s = setup({ withCombat })
    applySupportEffect(s.deps, TARGET, { kind: 'heal', amount: HP_MAX * 10 }, NOW, CASTER)
    expectVitals(s, HP_MAX, baseMp)
  })

  it('fullHeal은 HP를 상한으로 채우고 MP는 그대로 둔다', () => {
    const s = setup({ withCombat })
    applySupportEffect(s.deps, TARGET, { kind: 'fullHeal' }, NOW, CASTER)
    expectVitals(s, HP_MAX, baseMp)
  })

  it('restore(manaRestored)는 HP를 가산하고 MP를 resolveMpMax로 채운다', () => {
    const s = setup({ withCombat })
    const effect: SupportEffect = { kind: 'restore', amount: 4, manaRestored: true }
    applySupportEffect(s.deps, TARGET, effect, NOW, CASTER)
    expectVitals(s, baseHp + 4, MP_MAX)
  })

  it('restore(manaRestored:false)는 HP만 가산(상한 적용)하고 MP는 그대로 둔다', () => {
    const s = setup({ withCombat })
    const effect: SupportEffect = { kind: 'restore', amount: HP_MAX * 10, manaRestored: false }
    applySupportEffect(s.deps, TARGET, effect, NOW, CASTER)
    expectVitals(s, HP_MAX, baseMp)
  })

  it.each([
    {
      status: 'poison',
      flag: PPOISN,
      grant: (c: Character) => grantPoison(c, INDEFINITE_UNTIL, 0),
    },
    {
      status: 'disease',
      flag: PDISEA,
      grant: (c: Character) => grantDisease(c, INDEFINITE_UNTIL, 0),
    },
    { status: 'blind', flag: PBLIND, grant: (c: Character) => grantBlind(c, INDEFINITE_UNTIL) },
  ] as const)(
    'cure $status는 문서 상태를 해제하고 HP·MP는 기준값을 유지한다',
    ({ status, flag, grant }) => {
      const s = setup({ withCombat, character: grant(targetDoc()) })
      if (withCombat) expect(F_ISSET(s.combatRegistry.get(TARGET)?.flags ?? '', flag)).toBe(true)

      applySupportEffect(s.deps, TARGET, { kind: 'cure', status }, NOW, CASTER)

      expect(docOf(s).statusEffects?.[status]).toBeUndefined()
      expectVitals(s, baseHp, baseMp)
      if (withCombat) {
        // D15 — refreshCombatState가 등록 상태를 교체하고 플래그를 다시 합성한다.
        const refreshed = s.combatRegistry.get(TARGET)
        expect(refreshed).not.toBe(s.state)
        expect(F_ISSET(refreshed?.flags ?? '', flag)).toBe(false)
      }
    },
  )

  it('대상이 시전자가 아니면 반영된 문서로 markCharacterDirty 1회·character:stats 1회를 보낸다', () => {
    const s = setup({ withCombat })
    applySupportEffect(s.deps, TARGET, { kind: 'heal', amount: 1 }, NOW, CASTER)

    const doc = docOf(s)
    expect(s.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(s.markCharacterDirty).toHaveBeenCalledWith(TARGET, doc)
    expect(s.sendToCharacter).toHaveBeenCalledTimes(1)
    expect(s.sendToCharacter).toHaveBeenCalledWith(TARGET, characterStatsEvent(doc, NOW))
  })

  it('대상이 시전자 본인이면 마킹·stats 송신을 하지 않는다(반영은 한다)', () => {
    const s = setup({ withCombat })
    expect(applySupportEffect(s.deps, TARGET, { kind: 'heal', amount: 1 }, NOW, TARGET)).toBe(true)

    expectVitals(s, baseHp + 1, baseMp)
    expect(s.markCharacterDirty).not.toHaveBeenCalled()
    expect(s.sendToCharacter).not.toHaveBeenCalled()
  })

  it('sendToCharacter가 던져도 던지지 않고 반영·마킹을 마친 뒤 오류를 1회 기록한다', () => {
    const s = setup({ withCombat, sendThrows: true })

    let applied: boolean | undefined
    expect(() => {
      applied = applySupportEffect(s.deps, TARGET, { kind: 'heal', amount: 2 }, NOW, CASTER)
    }).not.toThrow()
    // stats 송신 실패는 반영 여부와 무관하다.
    expect(applied).toBe(true)

    expectVitals(s, baseHp + 2, baseMp)
    expect(s.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(s.sendToCharacter).toHaveBeenCalledTimes(1)
    expect(s.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('applySupportEffect — 개안술(D15)', () => {
  it('실명 대상의 등록 전투상태 flags에서 PBLIND가 꺼진다', () => {
    const s = setup({ withCombat: true, character: grantBlind(targetDoc(), INDEFINITE_UNTIL) })

    applySupportEffect(s.deps, TARGET, { kind: 'cure', status: 'blind' }, NOW, CASTER)

    const state = s.combatRegistry.get(TARGET)
    expect(state).toBeDefined()
    expect(F_ISSET(state?.flags ?? '', PBLIND)).toBe(false)
  })
})

describe('applySupportEffect — 라이브 미등록 대상', () => {
  it('아무것도 쓰지 않고 던지지 않으며 로그만 남긴다', () => {
    const s = setup({ withCombat: false })
    s.liveRegistry.remove(TARGET)
    const register = vi.spyOn(s.liveRegistry, 'register')

    let applied: boolean | undefined
    expect(() => {
      applied = applySupportEffect(s.deps, TARGET, { kind: 'heal', amount: 1 }, NOW, CASTER)
    }).not.toThrow()

    expect(applied).toBe(false)
    expect(register).not.toHaveBeenCalled()
    expect(s.combatRegistry.get(TARGET)).toBeUndefined()
    expect(s.markCharacterDirty).not.toHaveBeenCalled()
    expect(s.sendToCharacter).not.toHaveBeenCalled()
    expect(s.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('applySupportEffect — 잠력격발 유효 최대치(#249)', () => {
  /** `now === until` 경계까지 활성인 잠력격발 대상. */
  const activeDoc = (): Character => targetDoc({ upDmg: { until: NOW, readyAt: NOW + 1080 } })

  it('활성 대상의 heal 상한은 기본 최대치 +100이다', () => {
    const s = setup({ character: activeDoc(), withCombat: true })
    applySupportEffect(s.deps, TARGET, { kind: 'heal', amount: HP_MAX * 10 }, NOW, CASTER)
    expect(docOf(s)).toMatchObject({ hpCurrent: HP_MAX + 100, mpCurrent: STATE_MP })
    expect(s.state).toMatchObject({ hpCurrent: HP_MAX + 100 })
  })

  it('활성 대상의 fullHeal·restore(manaRestored)는 유효 최대치까지 채운다', () => {
    const full = setup({ character: activeDoc(), withCombat: false })
    applySupportEffect(full.deps, TARGET, { kind: 'fullHeal' }, NOW, CASTER)
    expect(docOf(full).hpCurrent).toBe(HP_MAX + 100)

    const restore = setup({ character: activeDoc(), withCombat: false })
    const effect: SupportEffect = { kind: 'restore', amount: 0, manaRestored: true }
    applySupportEffect(restore.deps, TARGET, effect, NOW, CASTER)
    expect(docOf(restore).mpCurrent).toBe(MP_MAX + 100)
  })

  it('만료(now = until + 1)된 대상의 heal 상한은 기본 최대치다', () => {
    const expired = targetDoc({ upDmg: { until: NOW - 1, readyAt: NOW + 1080 } })
    const s = setup({ character: expired, withCombat: false })
    applySupportEffect(s.deps, TARGET, { kind: 'heal', amount: HP_MAX * 10 }, NOW, CASTER)
    expect(docOf(s).hpCurrent).toBe(HP_MAX)
  })
})
