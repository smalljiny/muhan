// 입력란 경유 이동 해석(command-line-core-verbs G1·D3). 마지막 단어가 동사(SOV)이고, move handler로 풀리는
// 입력은 passthrough가 아니라 입력한 동사 문자열 그대로 원본 정규화(command2.c:338-345)를 거친
// world:move 명령이 된다. 인자는 버리고 로컬 거부는 없다 — 출구·전투 판정은 서버가 한다.
// 표 행마다 원본 명령표 위치(global.c)와, 바뀌는 행은 정규화 위치(command2.c)를 적는다.
import type { ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { normalizeMove } from './interpretMovementCommand.js'
import { ORACLE_VERB_TABLE } from './oracleVerbTable.js'
import { resolveVerb } from './resolveVerb.js'

function moveOf(direction: string): { kind: 'command'; command: ClientCommand } {
  return { kind: 'command', command: { type: 'world:move', direction } }
}

// [입력 동사, 기대 direction] — ORACLE_VERB_TABLE move 45항목의 고유 입력 43개.
const MOVE_ROWS: ReadonlyArray<readonly [string, string]> = [
  ['나가는길', '나가는길'], // global.c:204
  ['광장', '광장'], // global.c:205
  ['향로', '향로'], // global.c:206
  ['수련장', '수련장'], // global.c:207
  ['현감에게', '현감에게'], // global.c:208
  ['면회허가', '면회허가'], // global.c:209
  ['반하도인', '반하도인'], // global.c:210
  ['월광반', '월광반'], // global.c:211
  ['반야바라밀', '반야바라밀'], // global.c:212
  ['8', '북'], // global.c:213 // command2.c:341
  ['북', '북'], // global.c:214
  ['ㅂ', '북'], // global.c:215 // command2.c:341
  ['\uE9AA＂', '북'], // global.c:216 // command2.c:341 원본 바이트 c9 aa a3 a2
  ['2', '남'], // global.c:217 // command2.c:338
  ['남', '남'], // global.c:218
  ['ㄴ', '남'], // global.c:219 // command2.c:338
  ['\uE9A5＂', '남'], // global.c:220 // command2.c:338 원본 바이트 c9 a5 a3 a2
  ['6', '동'], // global.c:221 // command2.c:340
  ['동', '동'], // global.c:222
  ['ㄷ', '동'], // global.c:223 // command2.c:340
  ['\uE9A6＂', '동'], // global.c:224 // command2.c:340 원본 바이트 c9 a6 a3 a2
  ['4', '서'], // global.c:225 // command2.c:339
  ['서', '서'], // global.c:226
  ['ㅅ', '서'], // global.c:227 // command2.c:339
  ['\uE9AC＂', '서'], // global.c:228 // command2.c:339 원본 바이트 c9 ac a3 a2
  ['북동', '북동'], // global.c:229 (232에 중복)
  ['ㅂㄷ', 'ㅂㄷ'], // global.c:230
  ['북서', '북서'], // global.c:231
  ['남서', '남서'], // global.c:233 (237에 중복)
  ['ㅂㅅ', 'ㅂㅅ'], // global.c:234
  ['남동', '남동'], // global.c:235
  ['ㄴㄷ', 'ㄴㄷ'], // global.c:236
  ['ㄴㅅ', 'ㄴㅅ'], // global.c:238
  ['9', '위'], // global.c:239 // command2.c:343
  ['위', '위'], // global.c:240
  ['ㅇ', '위'], // global.c:241 // command2.c:343
  ['\uE9AE＂', '위'], // global.c:242 // command2.c:343 원본 바이트 c9 ae a3 a2
  ['3', '밑'], // global.c:243 // command2.c:342
  ['밑', '밑'], // global.c:244
  ['ㅁ', '밑'], // global.c:245 // command2.c:342
  ['\uE9A9＂', '밑'], // global.c:246 // command2.c:342 원본 바이트 c9 a9 a3 a2
  ['밖', '밖'], // global.c:247
  ['나가', '밖'], // global.c:248 // command2.c:344
]

describe('interpretCommandLine (world:move)', () => {
  it('표 키 집합이 ORACLE_VERB_TABLE의 move 항목(45개, 고유 43개)과 같다', () => {
    const moveEntries = ORACLE_VERB_TABLE.filter((e) => e.handler === 'move')
    expect(moveEntries).toHaveLength(45)
    const tableKeys = new Set(moveEntries.map((e) => e.verb))
    expect(new Set(MOVE_ROWS.map(([verb]) => verb))).toStrictEqual(tableKeys)
    expect(MOVE_ROWS).toHaveLength(43)
  })

  it.each(MOVE_ROWS)('%j → world:move %j', (verb, direction) => {
    expect(interpretCommandLine(verb)).toStrictEqual(moveOf(direction))
  })

  // command2.c:328-337의 대각 정규화는 원본에서 주석 처리돼 있다 — 대각 줄임은 입력 그대로 간다.
  it.each([
    ['ㅂㄷ'], // global.c:230 // command2.c:335
    ['ㅂㅅ'], // global.c:234 // command2.c:331
    ['ㄴㄷ'], // global.c:236 // command2.c:333
    ['ㄴㅅ'], // global.c:238 // command2.c:329
  ])('대각 줄임 %j는 정규화하지 않고 입력 그대로 보낸다', (verb) => {
    expect(interpretCommandLine(verb)).toStrictEqual(moveOf(verb))
    expect(normalizeMove(verb)).toBe(verb)
  })

  describe('normalizeMove', () => {
    // 숫자는 첫 글자 판정(str[0]==) — command2.c:338·341.
    it("normalizeMove('24')는 첫 글자 2로 남이다", () => {
      expect(normalizeMove('24')).toBe('남') // command2.c:338
    })

    it("normalizeMove('8x')는 첫 글자 8로 북이다", () => {
      expect(normalizeMove('8x')).toBe('북') // command2.c:341
    })

    // 자모·PUA·나가는 정확 일치(strcmp) — command2.c:338-344.
    it("normalizeMove('ㅂㄷ')는 정확 일치가 아니라 그대로다", () => {
      expect(normalizeMove('ㅂㄷ')).toBe('ㅂㄷ') // command2.c:345
    })

    it("normalizeMove('나가는길')은 나가와 정확 일치가 아니라 그대로다", () => {
      expect(normalizeMove('나가는길')).toBe('나가는길') // command2.c:344
    })

    it('PUA 항목 뒤에 글자가 붙으면 정확 일치가 아니라 그대로다', () => {
      expect(normalizeMove('\uE9AA＂x')).toBe('\uE9AA＂x') // command2.c:341
    })
  })

  // command2.c:302 — 원본은 고른 표 항목이 아니라 입력 문자열(str[0])로 출구를 찾는다.
  it.each([['수'], ['반'], ['광'], ['나']])(
    '접두 입력 %j는 move로 풀리고 입력 그대로를 direction으로 보낸다',
    (verb) => {
      expect(resolveVerb(verb)).toBe('move')
      expect(interpretCommandLine(verb)).toStrictEqual(moveOf(verb))
    },
  )

  it.each([
    ['빨리 북', '북'],
    ['철수 2 북', '북'],
    ['a b c d ㄴ', '남'],
  ])('인자는 버린다: %j → world:move %j', (line, direction) => {
    const verb = line.slice(line.lastIndexOf(' ') + 1)
    expect(interpretCommandLine(line)).toStrictEqual(interpretCommandLine(verb))
    expect(interpretCommandLine(line)).toStrictEqual(moveOf(direction))
  })

  it.each([['향로'], ['반야바라밀']])(
    '출구가 없을 법한 %j도 로컬 거부 없이 world:move로 보낸다(판정은 서버)',
    (verb) => {
      expect(interpretCommandLine(verb)).toStrictEqual(moveOf(verb))
    },
  )
})
