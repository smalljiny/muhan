import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import type { TalkEntriesByFile } from '../talk/talkCorpus.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleTalkDeps } from './talkDeps.js'

/**
 * 대화 명령 의존 묶음 — 시전 deps·아이템 명령 묶음·템플릿 인덱스·말뭉치를 참조 그대로 싣는다
 * (`assembleTradeDeps` 선례).
 */

/** 커밋된 자원의 대화 파일 수(스펙 §1.1.5). */
const TALK_FILE_COUNT = 61

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  return createLiveWorldWiring(makeBundle(world, makeCharacter('char-1', 7)).bundle)
}

describe('assembleTalkDeps', () => {
  it('받은 인스턴스를 참조 그대로 싣는다', () => {
    const { castDeps, itemDeps } = makeWiring()
    const templates: ObjectTemplateIndex = new Map()
    const corpus: TalkEntriesByFile = new Map()

    const deps = assembleTalkDeps(castDeps, itemDeps, templates, corpus)

    expect(deps.liveRegistry).toBe(castDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(castDeps.resolveRoom)
    expect(deps.now).toBe(castDeps.now)
    expect(deps.sendToRoom).toBe(castDeps.sendToRoom)
    expect(deps.resolveCharacterName).toBe(castDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(castDeps.resolveActorFlags)
    expect(deps.releaseStealth).toBe(castDeps.releaseStealth)
    expect(deps.rng).toBe(castDeps.rng)
    expect(deps.logger).toBe(castDeps.logger)
    expect(deps.combatRegistry).toBe(castDeps.combatRegistry)
    expect(deps.markCharacterDirty).toBe(castDeps.markCharacterDirty)
    expect(deps.sendToCharacter).toBe(castDeps.sendToCharacter)
    expect(deps.fireCreatureDeath).toBe(castDeps.fireCreatureDeath)
    expect(deps.firePlayerDeath).toBe(castDeps.firePlayerDeath)
    expect(deps.presence).toBe(castDeps.presence)
    expect(deps.pvp).toBe(castDeps.pvp)
    expect(deps.resolveSightTraits).toBe(castDeps.resolveSightTraits)
    expect(deps.currentHour).toBe(castDeps.currentHour)
    expect(deps.spellWorld).toBe(castDeps.spellWorld)
    expect(deps.markObjectDirty).toBe(itemDeps.markObjectDirty)
    expect(deps.markCharacterDirtyRelocating).toBe(itemDeps.markCharacterDirtyRelocating)
    expect(deps.newObjectId).toBe(itemDeps.newObjectId)
    expect(deps.objectTemplates).toBe(templates)
    expect(deps.corpus).toBe(corpus)
  })

  it('정해진 필드만 싣는다(아이템 툼스톤 없음)', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleTalkDeps(castDeps, itemDeps, new Map(), new Map())

    expect(Object.keys(deps).sort()).toEqual(
      [
        'liveRegistry',
        'resolveRoom',
        'now',
        'sendToRoom',
        'resolveCharacterName',
        'resolveActorFlags',
        'releaseStealth',
        'rng',
        'logger',
        'combatRegistry',
        'markCharacterDirty',
        'sendToCharacter',
        'fireCreatureDeath',
        'firePlayerDeath',
        'presence',
        'pvp',
        'resolveSightTraits',
        'resolveKnownRoom',
        'currentHour',
        'spellWorld',
        'markObjectDirty',
        'markCharacterDirtyRelocating',
        'newObjectId',
        'objectTemplates',
        'corpus',
      ].sort(),
    )
  })

  it('말뭉치를 생략하면 커밋된 자원을 읽는다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleTalkDeps(castDeps, itemDeps, new Map())

    expect(deps.corpus.size).toBe(TALK_FILE_COUNT)
  })
})
