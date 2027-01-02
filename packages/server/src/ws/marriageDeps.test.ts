import { describe, expect, it, vi } from 'vitest'
import type { RoomNode } from 'shared'
import type { MailStore } from '../mail/mailStore.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleMarriageDeps } from './marriageDeps.js'
import { createWorldNoticeCooldown } from './worldNoticeCooldown.js'

/** 결혼 명령 의존 묶음 — 받은 인스턴스를 참조 그대로 싣고, 우편 저장소가 없으면 만들지 않는다(D11). */

const CAST_KEYS = [
  'liveRegistry',
  'resolveRoom',
  'sendToCharacter',
  'markCharacterDirty',
  'now',
  'logger',
] as const

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  return createLiveWorldWiring(makeBundle(world, makeCharacter('char-1', 7)).bundle)
}

const names: Pick<MailStore, 'findActiveByName'> = {
  findActiveByName: vi.fn(() => Promise.resolve(null)),
}

describe('assembleMarriageDeps', () => {
  it('우편 저장소가 없으면 undefined다', () => {
    const { castDeps, combatRegistry } = makeWiring()

    expect(
      assembleMarriageDeps(castDeps, combatRegistry, undefined, createWorldNoticeCooldown()),
    ).toBeUndefined()
  })

  it('시전 deps·전투 레지스트리·이름 조회·대기시간 표를 받은 참조 그대로 싣는다', () => {
    const { castDeps, combatRegistry } = makeWiring()
    const noticeCooldown = createWorldNoticeCooldown()

    const deps = assembleMarriageDeps(castDeps, combatRegistry, names, noticeCooldown)

    for (const key of CAST_KEYS) expect(deps?.[key], key).toBe(castDeps[key])
    expect(deps?.combatRegistry).toBe(combatRegistry)
    expect(deps?.characterNames).toBe(names)
    expect(deps?.noticeCooldown).toBe(noticeCooldown)
  })

  it('빈 원장을 묶음마다 하나 만든다', () => {
    const { castDeps, combatRegistry } = makeWiring()
    const first = assembleMarriageDeps(castDeps, combatRegistry, names, createWorldNoticeCooldown())
    const second = assembleMarriageDeps(
      castDeps,
      combatRegistry,
      names,
      createWorldNoticeCooldown(),
    )

    first?.ledger.propose('a', 'b')

    expect(first?.ledger.proposalOf('a')).toBe('b')
    expect(second?.ledger.proposalOf('a')).toBeUndefined()
  })

  it('이름 조회 레인을 하나 만들고 작업 오류는 캐릭터 id만 남긴다', () => {
    const { castDeps, combatRegistry } = makeWiring()
    const error = vi.fn()
    const deps = assembleMarriageDeps(
      { ...castDeps, logger: { error } },
      combatRegistry,
      names,
      createWorldNoticeCooldown(),
    )
    const err = new Error('lane boom')

    deps?.lookupLane.submit('a', () => {
      throw err
    })

    expect(deps?.lookupLane.isIdle('a')).toBe(true)
    expect(error.mock.calls).toEqual([[{ err, characterId: 'a' }, expect.any(String)]])
  })

  it('공지는 잡담 듣기 거부자에게도 가고 제외한 사람에게는 가지 않는다', () => {
    const { castDeps, combatRegistry } = makeWiring()
    for (const id of ['a', 'b']) {
      const character = makeCharacter(id, 7, { noBroadcast: true })
      castDeps.liveRegistry.register({ character, inventory: [] })
    }
    const sendToCharacter = vi.fn()
    const deps = assembleMarriageDeps(
      { ...castDeps, sendToCharacter },
      combatRegistry,
      names,
      createWorldNoticeCooldown(),
    )
    const notice = {
      type: 'chat:notice',
      notice: { kind: 'married', first: '견우', second: '직녀' },
    } as const

    deps?.announce(notice, 'a')

    expect(sendToCharacter.mock.calls).toEqual([['b', notice]])
  })
})
