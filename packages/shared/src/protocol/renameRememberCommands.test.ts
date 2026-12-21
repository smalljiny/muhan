import { describe, it, expect } from 'vitest'
import {
  ITEM_RENAME_MAX_BYTES,
  RENAME_REMEMBER_TEXT,
  itemRenameCommandSchema,
  itemRememberCommandSchema,
} from './renameRememberCommands.js'
import { clientCommandSchema } from './commands.js'

/**
 * 명명·기억 명령 와이어와 원문 문구 표(item-rename-stone-memory 스펙 §3.2·§3.7, D5~D7·D12). 원문은
 * legacy/muhan/src/command8.c(EUC-KR)이고 앞뒤 줄바꿈을 버리며 한 이벤트의 두 줄은 공백 하나로 잇는다.
 */

const parsesRename = (value: unknown) => itemRenameCommandSchema.safeParse(value).success
const parsesRemember = (value: unknown) => itemRememberCommandSchema.safeParse(value).success

const RENAME = { type: 'item:rename', target: '검', name: '새이름' } as const
const REMEMBER = { type: 'item:remember', target: '초인' } as const

describe('itemRenameCommandSchema — 명명', () => {
  it('대상·이름만, 또는 서수·id까지 받는다', () => {
    expect(parsesRename(RENAME)).toBe(true)
    expect(parsesRename({ ...RENAME, ordinal: 2, id: 'r1' })).toBe(true)
  })

  it('빈 이름을 받는다(D6 — 서버가 대상·명명 가능 판정 뒤 응답 없이 끝낸다)', () => {
    expect(parsesRename({ ...RENAME, name: '' })).toBe(true)
  })

  it('이름 상한은 원본 바이트 폭 79다(D7)', () => {
    expect(ITEM_RENAME_MAX_BYTES).toBe(79)
  })

  it.each([
    ['ASCII 79자', 'a'.repeat(79), true],
    ['ASCII 80자', 'a'.repeat(80), false],
    ['한글 39자 + ASCII 1자(79바이트)', '가'.repeat(39) + 'a', true],
    ['한글 40자(80바이트)', '가'.repeat(40), false],
    ['거대 입력', 'a'.repeat(100_000), false],
  ])('폭 경계 — %s', (_label, name, ok) => {
    expect(parsesRename({ ...RENAME, name })).toBe(ok)
  })

  it.each([
    ['ZWJ', '새\u200d이름'],
    ['ZWNJ', '새\u200c이름'],
    ['LRM(U+200E)', '새\u200e이름'],
    ['줄바꿈', '새\n이름'],
  ])('이름 금지 문자 %s가 있으면 거부한다(D5)', (_label, name) => {
    expect(parsesRename({ ...RENAME, name })).toBe(false)
  })

  it.each([
    ['괄호', '검(빛)'],
    ['색 코드', '{빨붉은검}'],
    ['앞뒤·안쪽 공백', ' 새  이름 '],
  ])('%s는 막지 않는다(D5)', (_label, name) => {
    expect(parsesRename({ ...RENAME, name })).toBe(true)
  })

  it('이름 누락·빈 대상·범위 밖 서수·알 수 없는 키를 거부한다', () => {
    expect(parsesRename({ type: 'item:rename', target: '검' })).toBe(false)
    expect(parsesRename({ ...RENAME, target: '' })).toBe(false)
    expect(parsesRename({ ...RENAME, ordinal: 0 })).toBe(false)
    expect(parsesRename({ ...RENAME, ordinal: 100 })).toBe(false)
    expect(parsesRename({ ...RENAME, extra: 1 })).toBe(false)
  })

  it('clientCommandSchema가 정상 프레임을 받는다', () => {
    expect(clientCommandSchema.safeParse({ ...RENAME, ordinal: 2, id: 'r1' }).success).toBe(true)
  })
})

describe('itemRememberCommandSchema — 기억', () => {
  it('대상만, 또는 서수·id까지 받는다', () => {
    expect(parsesRemember(REMEMBER)).toBe(true)
    expect(parsesRemember({ ...REMEMBER, ordinal: 3, id: 'm1' })).toBe(true)
  })

  it('이름 키·빈 대상·범위 밖 서수를 거부한다(strict)', () => {
    expect(parsesRemember({ ...REMEMBER, name: '광장' })).toBe(false)
    expect(parsesRemember({ ...REMEMBER, target: '' })).toBe(false)
    expect(parsesRemember({ ...REMEMBER, ordinal: 0 })).toBe(false)
    expect(parsesRemember({ ...REMEMBER, ordinal: 100 })).toBe(false)
  })

  it('clientCommandSchema가 정상 프레임을 받는다', () => {
    expect(clientCommandSchema.safeParse({ ...REMEMBER, ordinal: 3, id: 'm1' }).success).toBe(true)
  })
})

describe('RENAME_REMEMBER_TEXT — 원문 문구 표', () => {
  it.each([
    // command8.c:1036-1040 — 두 print를 같은 줄로 잇는다
    [
      'command8.c:1036-1040 명명 사용법',
      'renameUsage',
      '어떤 물건을 무슨 이름으로 바꾸고 싶으세요? <물건> [#] <이름> 명명',
    ],
    // command8.c:1114-1118 — 사용법의 <이름>은 원문 그대로(D12)
    [
      'command8.c:1114-1118 기억 사용법',
      'rememberUsage',
      '무엇에 이곳의 위치를 기억시키실껀가요? <물건> [#] <이름> 기억',
    ],
    // command8.c:1060·:1123 — 명명·기억 같은 문구
    ['command8.c:1060 없는 물건', 'noSuchObject', '그런 물건은 없어요.'],
    // command8.c:1074
    ['command8.c:1074 명명 불가', 'notRenamable', '명명 할수 있는 물건이 아닙니다.'],
    // command8.c:1128
    ['command8.c:1128 광장', 'plazaBarred', '광장에선 기억을 시킬 수 없습니다.'],
    // command8.c:1133
    [
      'command8.c:1133 이미 기억',
      'alreadyRemembered',
      '그것은 이미 어떤 장소를 기억하고 있습니다.',
    ],
    // command8.c:1096-1098 — "\n이름 " + "명명 되었습니다.\n"
    ['command8.c:1096-1098 명명 본인', 'renamed', '이름 명명 되었습니다.'],
    // command8.c:1139-1140 — 두 줄을 공백 하나로 잇는다
    [
      'command8.c:1139-1140 기억 본인',
      'remembered',
      '당신은 초인의 돌에 이곳의 장소를 기억시킵니다. 초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다.',
    ],
    // command8.c:1100 — "%M이 자신의 …"의 %M 뒤 고정 부분
    ['command8.c:1100 명명 관찰', 'renameObservedTail', '이 자신의 물건에 이름을 명명합니다.'],
    // command8.c:1137 — 첫 줄 %M 뒤 고정 부분
    [
      'command8.c:1137 기억 관찰 첫 줄',
      'rememberObservedTail',
      '이 초인의 돌에 이곳의 장소를 기억시킵니다.',
    ],
    // command8.c:1138 — 둘째 줄은 %M 뒤에 조사·공백 없이 붙는다(D12)
    [
      'command8.c:1138 기억 관찰 둘째 줄',
      'rememberObservedGlowTail',
      '초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다.',
    ],
  ] as const)('%s', (_line, key, text) => {
    expect(RENAME_REMEMBER_TEXT[key]).toBe(text)
  })

  it('키 개수가 고정이다', () => {
    expect(Object.keys(RENAME_REMEMBER_TEXT).length).toBe(11)
  })
})
