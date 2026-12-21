import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { characterPatchSchema } from '../repo/characterSchemas.js'
import { createMarkCharacterDirty, type RawMarkDirty } from './markCharacterDirty.js'
import { makeCharacter } from './characterFixtures.testutil.js'

/**
 * markCharacterDirty — 줄임말 `aliases` 복사(command-aliases 스펙 §3.7).
 * 값이 있으면 배열과 각 엔트리를 새 참조로 복사해 mark 이후 라이브 변이가 스냅샷에 새지 않게 한다.
 */
/** 원시 markDirty seam을 spy로 두고 헬퍼를 감싼 하네스. */
function harness() {
  const markDirty = vi.fn<RawMarkDirty>()
  const markCharacterDirty = createMarkCharacterDirty(markDirty)
  const snapshot = (): Character => markDirty.mock.calls[0]?.[2] as Character
  return { markCharacterDirty, snapshot }
}

describe('createMarkCharacterDirty — aliases', () => {
  it('키가 없으면 스냅샷에도 키를 만들지 않는다', () => {
    const h = harness()

    h.markCharacterDirty('char-1', makeCharacter())

    expect('aliases' in h.snapshot()).toBe(false)
  })

  it('[]는 []로 싣되 새 참조다', () => {
    const h = harness()
    const character = makeCharacter({ aliases: [] })

    h.markCharacterDirty('char-1', character)

    expect(h.snapshot().aliases).toEqual([])
    expect(h.snapshot().aliases).not.toBe(character.aliases)
  })

  it('엔트리 2개 — 배열과 각 엔트리가 모두 새 참조이고 값은 같다', () => {
    const h = harness()
    const character = makeCharacter({
      aliases: [
        { name: 'ㄱ', body: '고블린 공' },
        { name: 'ㅂ', body: '사과 배 먹' },
      ],
    })
    const aliases = character.aliases ?? []

    h.markCharacterDirty('char-1', character)
    const snap = h.snapshot().aliases

    expect(snap).toEqual(aliases)
    expect(snap).not.toBe(aliases)
    expect(snap?.[0]).not.toBe(aliases[0])
    expect(snap?.[1]).not.toBe(aliases[1])
  })

  it('마킹 뒤 원본 배열 push·엔트리 body 변경이 스냅샷에 새지 않는다', () => {
    const h = harness()
    const character = makeCharacter({ aliases: [{ name: 'ㄱ', body: '고블린 공' }] })
    const aliases = character.aliases ?? []

    h.markCharacterDirty('char-1', character)
    const snap = h.snapshot()
    aliases.push({ name: 'ㄴ', body: '북' })
    aliases[0]!.body = '바뀐 본문'

    expect(snap.aliases).toEqual([{ name: 'ㄱ', body: '고블린 공' }])
  })

  it('aliases를 실은 스냅샷이 characterPatchSchema를 통과한다', () => {
    const h = harness()

    h.markCharacterDirty('char-1', makeCharacter({ aliases: [{ name: 'ㄱ', body: '고블린 공' }] }))

    expect(characterPatchSchema.safeParse(h.snapshot()).success).toBe(true)
  })
})
