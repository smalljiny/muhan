import { describe, expect, it } from 'vitest'
import { judgeRecall, RECALL_MESSAGES, RECALL_ROOM_ID } from './recall.js'

/**
 * 귀환 그룹 단계(follow-group-commands 스펙 §3.8, D16) — 원본 `return_square`(command1.c)의 전투 → 광장 → 그룹 →
 * 도력 박탈 순서를 고정한다. 레벨 21은 박탈 대상이라, 그룹 단계가 박탈보다 먼저인지도 함께 본다.
 */

const GROUPED = { fighting: false, roomId: 1002, level: 21, classId: 4, inGroup: true } as const

describe('judgeRecall — 그룹 단계', () => {
  it.each([
    [
      '전투 + 광장 + 그룹 // command1.c:777',
      { fighting: true, roomId: RECALL_ROOM_ID },
      'fighting',
    ],
    ['전투 + 그룹 // command1.c:777', { fighting: true }, 'fighting'],
    ['광장 + 그룹 // command1.c:782', { roomId: RECALL_ROOM_ID }, 'atPlaza'],
    ['그룹 // command1.c:793', {}, 'inGroup'],
  ] as const)('%s', (_name, input, reason) => {
    expect(judgeRecall({ ...GROUPED, ...input })).toEqual({
      ok: false,
      reason,
      message: RECALL_MESSAGES[reason],
    })
  })

  it.each([undefined, false])('inGroup이 %s이면 그룹 단계를 지나 박탈을 판정한다', (inGroup) => {
    expect(judgeRecall({ ...GROUPED, inGroup })).toEqual({ ok: true, drainMp: true })
  })
})
