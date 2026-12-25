import { describe, it, expect } from 'vitest'
import { F_ISSET, F_SET } from '../world/hexFlags.js'
import {
  OCNAME,
  ONAMED,
  PLAZA_ROOM_ID,
  STONE_BLANK_VALUE,
  judgeRemember,
  judgeRename,
  rememberRoom,
  renameObject,
} from './renameRemember.js'

/**
 * 명명(`chg_name`, command8.c:1021-1103)·기억(`moon_set`, command8.c:1105-1147) 순수 규칙의 원본 대조 표.
 * 각 행의 `// command8.c:<줄>` 주석은 그 행이 고정하는 원본 판정 줄이다.
 */

const EMPTY_FLAGS = '0000000000000000'

/** 주어진 비트를 켠 16자 hex flags. */
function flagsWith(...bits: number[]): string {
  return bits.reduce((hex, bit) => F_SET(hex, bit), EMPTY_FLAGS)
}

/** 판정·새김에 필요한 필드만 가진 물건 견본. */
interface Sample {
  readonly name: string
  readonly flags: string
  readonly value: number
  readonly description: string
  readonly keys: string[]
}

function sample(overrides: Partial<Sample> = {}): Sample {
  return {
    name: '칵테일',
    flags: flagsWith(OCNAME),
    value: 0,
    description: '맛있는 칵테일이다.',
    keys: ['칵테일', '술'],
    ...overrides,
  }
}

/** 바이트 길이가 정확히 n인 방 이름(ASCII 채움). */
function nameOfBytes(n: number): string {
  return 'a'.repeat(n)
}

describe('상수', () => {
  it('OCNAME은 43, ONAMED는 47이다(mtype.h:519·523)', () => {
    expect(OCNAME).toBe(43)
    expect(ONAMED).toBe(47)
  })

  it('빈 돌 값과 광장 번호는 1001이다', () => {
    expect(STONE_BLANK_VALUE).toBe(1001)
    expect(PLAZA_ROOM_ID).toBe(1001)
  })
})

describe('judgeRename — 원본 판정 순서', () => {
  it.each([
    // command8.c:1073
    ['command8.c:1073 OCNAME 없음 → not-nameable', EMPTY_FLAGS, '새이름', 'not-nameable'],
    // command8.c:1073
    ['command8.c:1073 OCNAME 없고 빈 이름이어도 not-nameable', EMPTY_FLAGS, '', 'not-nameable'],
    // command8.c:1086
    ['command8.c:1086 OCNAME 있고 빈 이름 → silent', flagsWith(OCNAME), '', 'silent'],
    // command8.c:1093
    ['command8.c:1093 OCNAME 있고 이름 있음 → rename', flagsWith(OCNAME), '새이름', 'rename'],
  ] as const)('%s', (_label, flags, name, expected) => {
    expect(judgeRename(sample({ flags }), name)).toBe(expected)
  })
})

describe('renameObject', () => {
  // command8.c:1093
  it('command8.c:1093 이름을 그대로 바꾼다', () => {
    expect(renameObject(sample(), '용사의 술').name).toBe('용사의 술')
  })

  // command8.c:1095
  it('command8.c:1095·1099 OCNAME을 끄고 ONAMED를 켠다', () => {
    const flags = renameObject(sample(), '새이름').flags
    expect(F_ISSET(flags, OCNAME)).toBe(false)
    expect(F_ISSET(flags, ONAMED)).toBe(true)
  })

  // command8.c:1095
  it('command8.c:1095 다른 비트(0·22·44·48·50)는 그대로 둔다', () => {
    const others = [0, 22, 44, 48, 50]
    const flags = renameObject(sample({ flags: flagsWith(OCNAME, ...others) }), '새이름').flags
    expect(flags).toBe(flagsWith(ONAMED, ...others))
  })

  it('원래 ONAMED가 켜져 있어도 ONAMED는 켜진 채다', () => {
    const flags = renameObject(sample({ flags: flagsWith(OCNAME, ONAMED) }), '새이름').flags
    expect(flags).toBe(flagsWith(ONAMED))
  })

  it('이름 안쪽·끝 공백을 다듬지 않는다', () => {
    expect(renameObject(sample(), '용사의  술 ').name).toBe('용사의  술 ')
  })

  it('입력 객체를 바꾸지 않고 다른 필드는 그대로 둔다', () => {
    const original = sample()
    const snapshot = structuredClone(original)
    const renamed = renameObject(original, '새이름')
    expect(original).toEqual(snapshot)
    expect(renamed).not.toBe(original)
    expect({ ...renamed, name: original.name, flags: original.flags }).toEqual(snapshot)
  })
})

describe('judgeRemember — 원본 판정 순서', () => {
  it.each([
    // command8.c:1127
    [
      'command8.c:1127 광장 + 빈 돌 → plaza(광장 판정이 먼저)',
      PLAZA_ROOM_ID,
      STONE_BLANK_VALUE,
      'plaza',
    ],
    // command8.c:1127
    ['command8.c:1127 광장 + 기억된 돌 → plaza', PLAZA_ROOM_ID, 3630, 'plaza'],
    // command8.c:1132
    ['command8.c:1132 기억된 돌(3630) → already', 3630, 3630, 'already'],
    // command8.c:1132
    ['command8.c:1132 일반 물건(value 0) → already', 3630, 0, 'already'],
    // command8.c:1142
    ['command8.c:1142 광장 밖 + 빈 돌 → remember', 3630, STONE_BLANK_VALUE, 'remember'],
  ] as const)('%s', (_label, roomId, value, expected) => {
    expect(judgeRemember(sample({ value }), roomId)).toBe(expected)
  })

  it('종류·플래그·이름을 보지 않는다 — value 1001인 일반 물건도 remember', () => {
    const plain = sample({ name: '나무 막대', flags: EMPTY_FLAGS, value: STONE_BLANK_VALUE })
    expect(judgeRemember(plain, 3630)).toBe('remember')
  })
})

describe('rememberRoom', () => {
  const blankStone = sample({
    name: '초인의 돌',
    flags: EMPTY_FLAGS,
    value: STONE_BLANK_VALUE,
    description: '돌에 광장의 모습이 어른거립니다.',
    keys: ['초인', '돌'],
  })

  // command8.c:1142
  it('command8.c:1142-1144 방 3630 갈림길을 새긴다', () => {
    const stone = rememberRoom(blankStone, { roomId: 3630, name: '갈림길' })
    expect(stone.value).toBe(3630)
    expect(stone.description).toBe('갈림길의 광경이 어른거립니다.')
    expect(stone.keys).toEqual(['초인', '갈림길'])
    expect(stone.name).toBe('초인의 돌')
  })

  it.each([19, 20, 57])('방 이름 %i바이트를 자르지 않는다', (bytes) => {
    const roomName = nameOfBytes(bytes)
    const stone = rememberRoom(blankStone, { roomId: 3630, name: roomName })
    expect(stone.keys[1]).toBe(roomName)
    expect(stone.description).toBe(`${roomName}의 광경이 어른거립니다.`)
  })

  it('한글 19자 이름(UTF-8 57바이트, EUC-KR 38바이트)도 그대로 둔다', () => {
    const roomName = '가'.repeat(19)
    expect(new TextEncoder().encode(roomName).length).toBe(57)
    expect(rememberRoom(blankStone, { roomId: 2, name: roomName }).keys[1]).toBe(roomName)
  })

  it.each([
    ['keys 0개', [], ['', '갈림길']],
    ['keys 1개', ['초인'], ['초인', '갈림길']],
    ['keys 2개', ['초인', '돌'], ['초인', '갈림길']],
    ['keys 3개 — keys[2] 이후 불변', ['초인', '돌', '보석'], ['초인', '갈림길', '보석']],
  ] as const)('%s', (_label, keys, expected) => {
    const stone = rememberRoom(sample({ ...blankStone, keys: [...keys] }), {
      roomId: 3630,
      name: '갈림길',
    })
    expect(stone.keys).toEqual(expected)
  })

  it('입력 객체를 바꾸지 않는다', () => {
    const snapshot = structuredClone(blankStone)
    const stone = rememberRoom(blankStone, { roomId: 3630, name: '갈림길' })
    expect(blankStone).toEqual(snapshot)
    expect(stone).not.toBe(blankStone)
    expect(stone.keys).not.toBe(blankStone.keys)
  })
})
