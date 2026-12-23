import { describe, it, expect } from 'vitest'
import { loadWorldFile } from 'shared'
import { createInstanceIdAllocator, loadSpawnTemplates, respawnPermCreatures } from './spawn.js'
import { loadWorldGraph } from './worldGraph.js'

/**
 * 임무 몬스터 실데이터 가드(monster-kill-quests 스펙 §1.1·§3.7) — 저장소의 `data/world`를 읽어
 * 번호를 가진 템플릿 목록과, 살아 있는 몬스터가 그 번호를 가지는지를 고정한다.
 */

type RawTemplate = { id: number; name: string; questnum: number }

const QUEST_TEMPLATES = [
  { id: 97, name: '타타르의 몸', questnum: 9 },
  { id: 254, name: '지룡 라작', questnum: 13 },
  { id: 300, name: '계석치무', questnum: 1 },
  { id: 301, name: '마홍', questnum: 2 },
  { id: 326, name: '미친개귀신', questnum: 1 },
  { id: 350, name: '바보', questnum: 7 },
]

const RAJAK_ROOM = 8102
const RAJAK_TEMPLATE = 254

describe('임무 몬스터 — 실데이터', () => {
  it('0이 아닌 임무 번호를 가진 템플릿은 스펙 표의 여섯뿐이다', () => {
    const found = loadWorldFile<RawTemplate[]>('creatures.json')
      .filter(({ questnum }) => questnum !== 0)
      .map(({ id, name, questnum }) => ({ id, name, questnum }))

    expect(found).toEqual(QUEST_TEMPLATES)
  })

  it.each([1001, 1901])('방 %i에 박힌 계석치무는 1번을 가진다', (roomId) => {
    const creatures = loadWorldGraph().get(roomId)?.creatures ?? []
    const found = creatures.filter(({ name }) => name === '계석치무')

    expect(found.map(({ templateId, questnum }) => ({ templateId, questnum }))).toEqual([
      { templateId: null, questnum: 1 },
    ])
  })

  it('방 8102의 스폰으로 태어난 라작은 13번을 가진다', () => {
    const room = loadWorldGraph().get(RAJAK_ROOM)
    if (room === undefined) throw new Error('방 8102가 없다')
    const slot = room.permMon.find(({ misc }) => misc === RAJAK_TEMPLATE)
    if (slot === undefined) throw new Error('방 8102에 라작 스폰 칸이 없다')

    const spawned = respawnPermCreatures(room, slot.ltime + slot.interval, {
      templates: loadSpawnTemplates(),
      alloc: createInstanceIdAllocator([room]),
    })

    expect(spawned.map(({ templateId, questnum }) => ({ templateId, questnum }))).toEqual([
      { templateId: RAJAK_TEMPLATE, questnum: 13 },
    ])
  })
})
