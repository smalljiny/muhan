import { describe, it, expect } from 'vitest'
import { SPELL_CATALOG, type SpellEntry } from 'shared'
import { HELP_COMMAND_NO } from 'shared/protocol'
import { loadHelpCorpus } from './helpCorpus.js'
import { HELP_MESSAGES, matchHelpSpell, resolveHelpDoc } from './helpLookup.js'

// 원본 대조는 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command4.c`(help, :118-203)와 misc.c:347(view_file 거부)이다.
const corpus = loadHelpCorpus()

function docOf(lines: readonly string[]) {
  return { ok: true, lines }
}
const noFile = { ok: false, message: '화일을 읽을 수 없습니다.' }
const noTopic = { ok: false, message: '그 명령어에 대한 도움말은 없습니다.' }

describe('HELP_MESSAGES', () => {
  it('원본 거부 문구 두 개를 그대로 둔다', () => {
    expect(HELP_MESSAGES.noFile).toBe('화일을 읽을 수 없습니다.') // misc.c:347
    expect(HELP_MESSAGES.noTopic).toBe('그 명령어에 대한 도움말은 없습니다.') // command4.c:190
  })
})

describe('resolveHelpDoc — 고정 주제(순서 1-3)', () => {
  it.each([
    ['', null, 'index'], // command4.c:129
    ['', 'say', 'index'], // command4.c:129 — 순서 1은 handler를 읽지 않는다
    ['주술', null, 'spells'], // command4.c:134
    ['주술', 'say', 'spells'], // command4.c:134
    ['주술', '__proto__', 'spells'], // command4.c:134
    ['정책', null, 'policy'], // command4.c:140
    ['정책', 'say', 'policy'], // command4.c:140
    ['정책', '__proto__', 'policy'], // command4.c:140
  ] as const)('topic %j handler %j → %s', (topic, handler, key) => {
    expect(resolveHelpDoc(corpus, topic, handler)).toEqual(docOf(corpus[key]))
  })
})

describe('resolveHelpDoc — 명령 문서(순서 4)', () => {
  it.each([
    ['말', 'say', '4'], // command4.c:147
    ['수련', 'train', '46'], // command4.c:147 — 완전 일치 우선
    ['수', 'move', '1'], // command4.c:152 — 첫 접두
    ['?', 'help', '14'], // command4.c:147
    ['*도움말', 'dm_help', '143'], // command4.c:147 — DM 명령 목록 문서
    ['추적', 'track', '21'], // command4.c:162 — 명령이 주술(spell.20)보다 먼저다
  ] as const)('topic %j handler %s → commands[%s]', (topic, handler, cmdno) => {
    expect(HELP_COMMAND_NO[handler]).toBe(Number(cmdno))
    expect(resolveHelpDoc(corpus, topic, handler)).toEqual(docOf(corpus.commands[cmdno]!))
  })

  // 문서 없는 cmdno: view_file이 파일을 열지 못해 거부한다. 각 cmdno가 독립 행이다.
  it.each([
    ['ready', 13], // misc.c:347
    ['openexit', 31], // misc.c:347
    ['passwd', 78], // misc.c:347
    ['del_board', 93], // misc.c:347
    ['dm_broadecho', 129], // misc.c:347
    ['dm_save_all_ply', 147], // misc.c:347
    ['invite', 152], // misc.c:347
    ['moon_set', 153], // misc.c:347
    ['enemy_status', 154], // misc.c:347
    ['special', -2], // misc.c:347
  ] as const)('handler %s (cmdno %i) → 화일을 읽을 수 없습니다', (handler, cmdno) => {
    expect(HELP_COMMAND_NO[handler]).toBe(cmdno)
    expect(Object.hasOwn(corpus.commands, String(cmdno))).toBe(false)
    expect(resolveHelpDoc(corpus, handler, handler)).toEqual(noFile)
  })

  // 번호 표에 없는 handler·프로토타입 키는 Object.hasOwn 가드로 같은 거부가 된다.
  it.each(['nope', '__proto__', 'constructor', 'toString', 'hasOwnProperty'])(
    'handler %j → 화일을 읽을 수 없습니다', // misc.c:347
    (handler) => {
      expect(resolveHelpDoc(corpus, '말', handler)).toEqual(noFile)
    },
  )
})

describe('resolveHelpDoc — 주술 문서(순서 5)와 없음(순서 6)', () => {
  it('완전 일치 회복 → spellDocs[0]', () => {
    expect(resolveHelpDoc(corpus, '회복', null)).toEqual(docOf(corpus.spellDocs['0']!)) // command4.c:174
  })

  it('접두가 여럿인 화 → SPELL_CATALOG 순서의 첫 주술(화궁, spellDocs[6])', () => {
    const prefixed = SPELL_CATALOG.filter((s) => s.koreanName.startsWith('화'))
    expect(prefixed.length).toBeGreaterThan(1)
    expect(prefixed[0]!.koreanName).toBe('화궁')
    expect(resolveHelpDoc(corpus, '화', null)).toEqual(docOf(corpus.spellDocs['6']!)) // command4.c:179
  })

  it.each([
    ['백치술', 47], // command4.c:200 — misc.c:347
    ['봉합구', 54], // command4.c:200 — misc.c:347
  ] as const)('문서 없는 주술 %s(%i) → 화일을 읽을 수 없습니다', (topic, spellNo) => {
    expect(Object.hasOwn(corpus.spellDocs, String(spellNo))).toBe(false)
    expect(resolveHelpDoc(corpus, topic, null)).toEqual(noFile)
  })

  it.each(['없는주제', '__proto__', 'constructor', 'zzz'])(
    '명령도 주술도 아닌 %j → 그 명령어에 대한 도움말은 없습니다',
    (topic) => {
      expect(resolveHelpDoc(corpus, topic, null)).toEqual(noTopic) // command4.c:189
    },
  )
})

describe('matchHelpSpell', () => {
  it('완전 일치 회복 → 회복', () => {
    expect(matchHelpSpell('회복')?.spellNo).toBe(0) // command4.c:174
  })

  it('첫 접두를 고른다 — 원기 → 원기회복', () => {
    expect(matchHelpSpell('원기')?.koreanName).toBe('원기회복') // command4.c:179
  })

  it('완전 일치가 앞선 접두를 이긴다', () => {
    const catalog: readonly SpellEntry[] = [
      { spellNo: 1, koreanName: '가나다', family: 'utility', spllv: 1, offensive: false },
      { spellNo: 2, koreanName: '가나', family: 'utility', spllv: 1, offensive: false },
    ]
    expect(matchHelpSpell('가나', catalog)?.spellNo).toBe(2) // command4.c:174
  })

  it('모호해도 거부하지 않고 첫 접두를 고른다(H9 주석 처리)', () => {
    const catalog: readonly SpellEntry[] = [
      { spellNo: 7, koreanName: '가나다', family: 'utility', spllv: 1, offensive: false },
      { spellNo: 8, koreanName: '가나라', family: 'utility', spllv: 1, offensive: false },
    ]
    expect(matchHelpSpell('가나', catalog)?.spellNo).toBe(7) // command4.c:193
    expect(matchHelpSpell('화')?.koreanName).toBe('화궁') // command4.c:179
  })

  it('맞는 주술이 없으면 null', () => {
    expect(matchHelpSpell('없는주제')).toBeNull() // command4.c:189
  })

  it('빈 주제는 어느 주술과도 맞지 않는다', () => {
    expect(matchHelpSpell('')).toBeNull()
  })
})
