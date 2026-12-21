import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadWorldGraph } from './worldGraph.js'
import { hasFlag } from './door.js'
import { RPTRAK } from './roomFlags.js'

/**
 * RoomNode.track 로더 매핑 — 원본 `room.track`(mstruct.h:150 `char track[80]`)을
 * rooms.json `track`(parseRoom.js 오프셋 104)에서 채운다. 키가 없으면 빈 문자열.
 */

// raw 방 1개짜리 fixture worldRoot를 만들어 콜백에 넘기고 끝나면 지운다.
function withFixtureWorld(rooms: unknown, run: (worldRoot: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-track-'))
  writeFileSync(join(dir, 'rooms.json'), JSON.stringify(rooms))
  try {
    run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const rawRoom = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 1,
  name: '빈 방',
  flags: [0, 0, 0, 0, 0, 0, 0, 0],
  exits: [],
  items: [],
  short_desc: '',
  long_desc: '',
  ...overrides,
})

describe('loadWorldGraph — RoomNode.track', () => {
  it('기준 데이터 50번 방의 흔적은 "서"다', () => {
    expect(loadWorldGraph().get(50)?.track).toBe('서')
  })

  it('RPTRAK 방 8034는 비트가 서 있고 흔적이 빈 값이다', () => {
    const room = loadWorldGraph().get(8034)
    expect(room).toBeDefined()
    if (!room) return
    expect(hasFlag(room.flags, RPTRAK)).toBe(true)
    expect(room.track).toBe('')
  })

  it('track 키가 없는 raw 방은 빈 문자열로 채운다', () => {
    withFixtureWorld([rawRoom()], (root) => {
      expect(loadWorldGraph(root).get(1)?.track).toBe('')
    })
  })

  it('raw track 값을 그대로 싣는다', () => {
    withFixtureWorld([rawRoom({ track: '금으로 된 문' })], (root) => {
      expect(loadWorldGraph(root).get(1)?.track).toBe('금으로 된 문')
    })
  })
})
