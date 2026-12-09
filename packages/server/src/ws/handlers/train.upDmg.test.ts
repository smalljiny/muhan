import { describe, it, expect } from 'vitest'
import { resolveHpMax, resolveMpMax } from 'shared'
import { F_ISSET, PUPDMG } from '../../world/hexFlags.js'
import { trainingFlagsForClass } from '../../progression/train.testutil.js'
import { createTrainHandler } from './train.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { dispatch, createCommandRegistry } from '../router.js'
import {
  NOW,
  SUCCESS_LEVEL,
  actor,
  makeChar,
  makeDeps,
  makeRoom,
  makeSuccessChar,
  roomFlags,
  run,
} from './trainHandler.testutil.js'

/**
 * progress:train 핸들러의 #249 확장 — 실명 거부, 활성 잠력격발 해제, 결과 문서로 전투상태 재조립(hp·mp 동기)과
 * 확정 순서·재조립 실패 경계(D13, 스펙 §3.6). 공용 픽스처는 `trainHandler.testutil.ts`.
 */

describe('createTrainHandler — 실명·잠력격발 해제·전투상태 동기화 (#249 D13)', () => {
  /** 활성 잠력격발 — NOW에 활성, readyAt은 해제 뒤에도 유지돼야 한다. */
  const ACTIVE = { until: NOW + 60, readyAt: NOW + 1080 }
  const BLIND = { blind: { until: NOW + 10 } }

  it('실명 + 활성 잠력격발 → 오라클 문구 error 1개, 문서·전투상태·저장 대기열 불변', () => {
    const character = makeSuccessChar({ upDmg: ACTIVE, statusEffects: BLIND, hpCurrent: 3 })
    const h = makeDeps({
      live: { character },
      room: makeRoom(1, trainingFlagsForClass(1)),
      combat: { hpCurrent: 7, mpCurrent: 4 },
    })
    const combatBefore = h.realCombat.get('char-1')

    const events = run(h.deps, { type: 'progress:train', id: 'b1' })

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '당신은 눈이 멀어 수련할 수 없습니다!',
        correlationId: 'b1',
      },
    ])
    expect(h.registry.get('char-1')?.character).toBe(character)
    expect(h.realCombat.get('char-1')).toBe(combatBefore)
    expect(h.calls).toEqual([])
  })

  it('PBLIND는 명령 시각으로 합성한다 — 만료된 blind(until < NOW)는 거부하지 않는다', () => {
    const h = makeDeps({
      live: { character: makeSuccessChar({ statusEffects: { blind: { until: NOW - 1 } } }) },
      room: makeRoom(1, trainingFlagsForClass(1)),
    })

    const events = run(h.deps, { type: 'progress:train' })

    expect(events[0]).toMatchObject({ type: 'progress:trained' })
  })

  it('해제 동반 거부 → [character:stats, error{rule_rejected}], 재조립 → register → 마킹 순 확정', () => {
    const character = makeChar({ class: 1, level: 5, upDmg: ACTIVE, hpCurrent: 3, mpCurrent: 2 })
    const h = makeDeps({
      live: { character },
      room: makeRoom(1, roomFlags()),
      combat: { hpCurrent: 9, mpCurrent: 8 },
    })
    expect(F_ISSET(h.realCombat.get('char-1')?.flags ?? '', PUPDMG)).toBe(true)

    const events = run(h.deps, { type: 'progress:train', id: 'r1' })

    const after = h.registry.get('char-1')?.character
    if (after === undefined) throw new Error('라이브 엔트리 없음')
    expect(after.upDmg).toEqual({ until: null, readyAt: ACTIVE.readyAt })
    expect(after.hpCurrent).toBe(resolveHpMax(character))
    expect(after.mpCurrent).toBe(resolveMpMax(character))
    expect(events).toEqual([
      characterStatsEvent(after, NOW),
      {
        type: 'error',
        code: 'rule_rejected',
        message: '이곳에서는 연마할 수 없습니다',
        correlationId: 'r1',
      },
    ])
    expect(h.calls).toEqual(['combat.register', 'live.register', 'mark'])
    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({
        upDmg: after.upDmg,
        hpCurrent: after.hpCurrent,
        mpCurrent: after.mpCurrent,
      }),
    )
    const state = h.realCombat.get('char-1')
    expect(state?.hpCurrent).toBe(after.hpCurrent)
    expect(state?.mpCurrent).toBe(after.mpCurrent)
    expect(F_ISSET(state?.flags ?? '', PUPDMG)).toBe(false)
  })

  it('활성 해제 + 성공 → 재조립 → register → 마킹 → 송신, 전투상태 hp·mp·PUPDMG가 결과 문서와 일치', () => {
    const h = makeDeps({
      live: { character: makeSuccessChar({ upDmg: ACTIVE, hpCurrent: 3, mpCurrent: 2 }) },
      room: makeRoom(1, trainingFlagsForClass(1)),
      combat: { hpCurrent: 9, mpCurrent: 8 },
    })
    expect(F_ISSET(h.realCombat.get('char-1')?.flags ?? '', PUPDMG)).toBe(true)

    const events = run(h.deps, { type: 'progress:train' })

    const after = h.registry.get('char-1')?.character
    if (after === undefined) throw new Error('라이브 엔트리 없음')
    expect(after.level).toBe(SUCCESS_LEVEL + 1)
    expect(after.upDmg).toEqual({ until: null, readyAt: ACTIVE.readyAt })
    expect(events[0]).toMatchObject({ type: 'progress:trained', hpCurrent: after.hpCurrent })
    expect(events[1]).toEqual(characterStatsEvent(after, NOW))
    expect(h.calls).toEqual(['combat.register', 'live.register', 'mark'])
    const state = h.realCombat.get('char-1')
    expect(state?.hpCurrent).toBe(after.hpCurrent)
    expect(state?.mpCurrent).toBe(after.mpCurrent)
    expect(F_ISSET(state?.flags ?? '', PUPDMG)).toBe(false)
  })

  it('train() 입력은 등록 전투상태 hp·mp를 얹은 문서다 (세션 중 hp·mp의 진실)', () => {
    // 문서 hp 1·mp 1, 전투상태 hp 7·mp 6 — 성공 후 resync 클램프(L3 최대치 이하)는 7·6을 그대로 둔다.
    const h = makeDeps({
      live: { character: makeSuccessChar({ hpCurrent: 1, mpCurrent: 1 }) },
      room: makeRoom(1, trainingFlagsForClass(1)),
      combat: { hpCurrent: 7, mpCurrent: 6 },
    })

    run(h.deps, { type: 'progress:train' })

    const after = h.registry.get('char-1')?.character
    expect(after?.hpCurrent).toBe(7)
    expect(after?.mpCurrent).toBe(6)
    expect(h.realCombat.get('char-1')?.hpCurrent).toBe(7)
    expect(h.realCombat.get('char-1')?.mpCurrent).toBe(6)
  })

  it('전투상태가 없으면 재조립을 건너뛰고 register → 마킹 순으로 확정한다', () => {
    const h = makeDeps({
      live: { character: makeSuccessChar() },
      room: makeRoom(1, trainingFlagsForClass(1)),
    })

    run(h.deps, { type: 'progress:train' })

    expect(h.calls).toEqual(['live.register', 'mark'])
    expect(h.combatRegistry.register).not.toHaveBeenCalled()
  })

  it('released 없는 거부 → 전투상태가 있어도 문서·전투상태 불변, 마킹 0회', () => {
    const character = makeChar({ class: 1, level: 2, experience: 0, gold: 1_000_000_000 })
    const h = makeDeps({
      live: { character },
      room: makeRoom(1, trainingFlagsForClass(1)),
      combat: { hpCurrent: 7, mpCurrent: 6 },
    })
    const combatBefore = h.realCombat.get('char-1')

    const events = run(h.deps, { type: 'progress:train' })

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(h.registry.get('char-1')?.character).toBe(character)
    expect(h.realCombat.get('char-1')).toBe(combatBefore)
    expect(h.calls).toEqual([])
  })

  it.each([
    ['성공 연마', makeSuccessChar({ upDmg: ACTIVE }), trainingFlagsForClass(1)],
    ['활성 해제 동반 거부', makeChar({ class: 1, upDmg: ACTIVE }), roomFlags()],
  ])(
    '%s에서 재조립이 던지면 register·마킹·송신 0회, 라이브 문서·등록 전투상태 불변',
    (_name, character, flags) => {
      const h = makeDeps({
        live: { character },
        room: makeRoom(1, flags),
        combat: { hpCurrent: 7, mpCurrent: 6 },
        failCombatRegister: true,
      })
      const combatBefore = h.realCombat.get('char-1')

      expect(() => createTrainHandler(h.deps)({ type: 'progress:train' }, actor)).toThrow(
        '재조립 실패 주입',
      )

      expect(h.liveRegister).not.toHaveBeenCalled()
      expect(h.markDirty).not.toHaveBeenCalled()
      expect(h.registry.get('char-1')?.character).toBe(character)
      expect(h.realCombat.get('char-1')).toBe(combatBefore)
      expect(combatBefore?.hpCurrent).toBe(7)
    },
  )

  it('재조립 실패는 라우터가 error{internal} 1개로 격리한다 (character:stats·결과 이벤트 없음)', () => {
    const h = makeDeps({
      live: { character: makeChar({ class: 1, upDmg: ACTIVE }) },
      room: makeRoom(1, roomFlags()),
      combat: { hpCurrent: 7, mpCurrent: 6 },
      failCombatRegister: true,
    })
    const registry = createCommandRegistry({ deliver: () => {} }, { train: h.deps })

    const result = dispatch(registry, { type: 'progress:train', id: 'x1' }, actor, {
      check: () => true,
    })

    expect(result.events).toHaveLength(1)
    expect(result.events[0]).toMatchObject({
      type: 'error',
      code: 'internal',
      correlationId: 'x1',
    })
    expect(h.markDirty).not.toHaveBeenCalled()
  })
})
