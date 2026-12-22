import { describe, it, expect } from 'vitest'
import { loadWorldFile, talkObservedEventSchema, talkRepliedEventSchema } from 'shared'
import { ORENCH } from '../items/flags.js'
import type { RawObjectTemplate } from '../items/objectTemplate.js'
import { defaultCreatureRng, fromTemplate, type CreatureSource } from '../world/creatureFactory.js'
import { F_ISSET, MTALKS, MTLKAG } from '../world/hexFlags.js'
import { loadSpawnTemplates } from '../world/spawn.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { loadTalkCorpus, talkFileKey } from './talkCorpus.js'

/**
 * 대화 실데이터 전수(monster-keyword-talk §1.1.5) — 커밋된 `data/talk/talk.json`을 월드 몬스터·아이템과
 * 대조해 매칭 수와 기본 대화 문구를 고정한다.
 */

type RawMonster = Pick<CreatureSource, 'name' | 'level' | 'flags' | 'talk'>
type RawTemplate = RawMonster & { id: number }
type RawRoom = { id: number; monsters?: RawMonster[] }
type RawObject = Pick<RawObjectTemplate, 'id' | 'questnum' | 'flags'>

const corpus = loadTalkCorpus()
const templates = loadWorldFile<RawTemplate[]>('creatures.json')
const rooms = loadWorldFile<RawRoom[]>('rooms.json')
const objects = new Map(loadWorldFile<RawObject[]>('objects.json').map((o) => [o.id, o]))

const monsters: RawMonster[] = [...templates, ...rooms.flatMap((room) => room.monsters ?? [])]
const monsterKeys = new Set(monsters.map(talkFileKey))
const talkerKeys = new Set(monsters.filter((m) => F_ISSET(m.flags, MTALKS)).map(talkFileKey))

const files = [...corpus.keys()]
const matched = files.filter((file) => monsterKeys.has(file))
const reachable = files.filter((file) => talkerKeys.has(file))
const allEntries = [...corpus.values()].flat()

describe('대화 파일 ↔ 몬스터 매칭', () => {
  it('몬스터 이름-레벨과 맞는 파일은 57개다', () => {
    expect(matched.length).toBe(57)
  })

  it('MTALKS 몬스터가 있는 도달 가능 파일은 56개다', () => {
    expect(reachable.length).toBe(56)
  })

  it('맞지 않는 파일은 네 개로 고정이다', () => {
    const unmatched = files.filter((file) => !monsterKeys.has(file))
    expect(new Set(unmatched)).toEqual(new Set(['1', '마도승-80', '화무결-80', '파수병-68']))
  })

  it('맞지만 MTALKS가 없는 파일은 아파트_수위_아저씨-127뿐이다', () => {
    expect(matched.filter((file) => !talkerKeys.has(file))).toEqual(['아파트_수위_아저씨-127'])
  })

  it('MTLKAG 몬스터는 64마리이고 MTALKS와 겹치는 넷은 모두 대화 파일이 없다', () => {
    const hostile = monsters.filter((m) => F_ISSET(m.flags, MTLKAG))
    const both = new Set(hostile.filter((m) => F_ISSET(m.flags, MTALKS)).map(talkFileKey))
    expect(hostile).toHaveLength(64)
    expect(both).toEqual(new Set(['죄수-127', '야차귀-56', '수도승-52', '수도승-53']))
    expect([...both].filter((key) => corpus.has(key))).toEqual([])
  })
})

describe('대화 항목', () => {
  const reachableEntries = reachable.flatMap((file) => corpus.get(file) ?? [])

  it('도달 가능 항목은 356개다', () => {
    expect(reachableEntries.length).toBe(356)
  })

  it.each([
    ['none', 258],
    ['attack', 7],
    ['social', 23],
    ['cast', 54],
    ['give', 14],
  ])('도달 가능 항목 중 %s은 %i개다', (kind, count) => {
    const hits = reachableEntries.filter((entry) => (entry.action?.kind ?? 'none') === kind)
    expect(hits).toHaveLength(count)
  })

  it('사회 행동 항목은 전체에서도 23개이고 모두 적재 스키마를 통과했다', () => {
    expect(allEntries.filter((entry) => entry.action?.kind === 'social')).toHaveLength(23)
  })
})

describe('와이어 스키마', () => {
  // 이름이 빈 레벨 0 자리는 지목할 수 없다.
  const named = monsters.filter((m) => m.name !== '')
  const lines = named.flatMap((m) => [
    { name: m.name, keyword: null, text: m.talk ?? '' },
    ...(corpus.get(talkFileKey(m)) ?? []).map((e) => ({
      name: m.name,
      keyword: e.key,
      text: e.response,
    })),
  ])

  it('이름이 있는 모든 몬스터의 기본 문구와 응답이 본인·관찰자 이벤트로 나갈 수 있다', () => {
    const failed = lines.filter(({ name, keyword, text }) => {
      const body = { creatureName: name, reply: { kind: 'said', text } }
      const actor = { characterId: 'c-1', name: '철수' }
      const replied = { type: 'talk:replied', ...body }
      const observed = { type: 'talk:observed', actor, keyword, ...body }
      return !(
        talkRepliedEventSchema.safeParse(replied).success &&
        talkObservedEventSchema.safeParse(observed).success
      )
    })
    expect(lines.length).toBeGreaterThan(1600)
    expect(failed).toEqual([])
  })
})

describe('주기 아이템', () => {
  const giveIds = new Set(
    allEntries.flatMap((entry) => (entry.action?.kind === 'give' ? [entry.action.objectId] : [])),
  )

  it('모든 objectId가 objects.json에 있다', () => {
    expect(giveIds.size).toBe(13)
    expect([...giveIds].filter((id) => !objects.has(id))).toEqual([])
  })

  it('임무 아이템은 정확히 337·346이다', () => {
    const quest = [...giveIds].filter((id) => (objects.get(id)?.questnum ?? 0) > 0)
    expect(quest.sort((a, b) => a - b)).toEqual([337, 346])
  })

  it('ORENCH 아이템은 없다', () => {
    expect([...giveIds].filter((id) => F_ISSET(objects.get(id)?.flags ?? '', ORENCH))).toEqual([])
  })
})

describe('인스턴스 기본 대화 문구', () => {
  it('방 내장 몬스터 전수가 rooms.json 값과 같다', () => {
    const graph = loadWorldGraph()
    const expected = rooms.flatMap((room) =>
      (room.monsters ?? []).map((m, i) => [`${room.id}:c${i}`, m.talk ?? '']),
    )
    const actual = rooms.flatMap((room) =>
      (graph.get(room.id)?.creatures ?? []).map((c) => [c.instanceId, c.talk]),
    )
    expect(expected).toHaveLength(667)
    expect(expected.some(([, talk]) => talk !== '')).toBe(true)
    expect(actual).toEqual(expected)
  })

  it('템플릿 스폰 몬스터 전수가 creatures.json 값과 같다', () => {
    const index = loadSpawnTemplates()
    const actual = templates.map((t) => [
      t.id,
      fromTemplate(t.id, 1, 0, defaultCreatureRng, index)?.talk,
    ])
    expect(actual).toHaveLength(674)
    expect(templates.some((t) => (t.talk ?? '') !== '')).toBe(true)
    expect(actual).toEqual(templates.map((t) => [t.id, t.talk ?? '']))
  })
})
