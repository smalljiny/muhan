// 자주 쓰는 명령의 후보 시험(favorite-command-buttons 스펙 §3.1)
import type { AliasEntry } from 'shared/protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { favoriteCandidates } from './favoriteCommands.js'
import { interpretCommandLine } from './interpretCommandLine.js'

// 진짜 해석을 그대로 쓰고 부른 횟수만 본다.
vi.mock('./interpretCommandLine.js', { spy: true })

const alias = (name: string, body: string): AliasEntry => ({ name, body })

const candidates = (
  history: readonly string[],
  aliases: readonly AliasEntry[] = [],
  favorites: readonly string[] = [],
): readonly string[] => favoriteCandidates({ history, aliases, favorites })

/** 서로 다른 후보가 되는 줄 `물1 마셔`부터 `물n 마셔`까지. */
const drinks = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, i) => `물${i + 1} 마셔`)

afterEach(() => {
  vi.clearAllMocks()
})

describe('favoriteCandidates', () => {
  describe('줄임말이 아닌 줄', () => {
    it.each(['모두 주워', '회복수 마셔', '도움말'])('`%s`은 나온다', (text) => {
      expect(candidates([text])).toEqual([text])
    })

    // 빠지는 글만 두면 늘 빈 배열을 주는 구현도 통과하므로, 나오는 글 사이에 둔다.
    it.each([
      ['로컬에서 거부하는 줄', '비밀 암호'],
      ['로컬에서 거부하는 줄', '암호'],
      ['모르는 명령', '암호 비밀'],
      ['마지막 말이 동사로 풀리는 암호', '암호 북'],
      ['암호를 적은 줄임말의 정의', '약 비밀 암호 줄임말'],
      ['줄여 쓴 `암호`와 동사로 풀리는 암호', '암 북'],
      ['자모로 풀어 쓴 `암호`', `${'비밀 암호'.normalize('NFD')} 잡담`],
      ['모르는 명령', '뷁뷁뷁'],
      ['방 말하기', '안녕 말'],
      ['방 말하기', '안녕.'],
      ['빈 글', ''],
      ['공백뿐인 글', '   '],
    ])('%s `%s`은 빠진다', (_reason, text) => {
      expect(candidates(['도움말', text, '모두 주워'])).toEqual(['모두 주워', '도움말'])
    })

    // 지금처럼 나오지 않아야 권한이 없는 사람에게 명령이 있다는 것이 드러나지 않는다.
    it.each(['안녕 *방송', '*누구', '철수 *제한', '안녕 *b', '*누', '*u', '철수 *제', '*loc'])(
      '관리 명령 `%s`은 빠진다',
      (text) => {
        expect(candidates(['도움말', text, '모두 주워'])).toEqual(['모두 주워', '도움말'])
      },
    )

    it('이미 넣은 글은 빠진다', () => {
      expect(candidates(['도움말', '모두 주워'], [], ['모두 주워'])).toEqual(['도움말'])
    })
  })

  describe('줄임말이 펼치는 줄', () => {
    it.each([
      ['조각 하나', alias('물', '$* 마셔'), '회복수 물'],
      ['조각 여럿', alias('준비', '모두 주워;$1 마셔;도움말'), '회복수 준비'],
    ])('%s: 모두 명령이면 나온다', (_reason, entry, text) => {
      expect(candidates([text], [entry])).toEqual([text])
      expect(candidates([text])).toEqual([])
    })

    it.each([
      ['본문이 `$* 암호`인 것', alias('약', '$* 암호')],
      ['본문이 `암호 $*`인 것', alias('약', '암호 $*')],
      ['마지막 조각만 암호인 것', alias('약', '봐;$* 암호')],
      ['첫 조각만 암호인 것', alias('약', '$* 암호;봐')],
      ['모르는 명령이 섞인 것', alias('약', '봐;뷁뷁뷁;도움말')],
      ['펼친 조각이 없는 것', alias('약', '$9')],
      ['방송으로 펼치는 것', alias('약', '$* *방송')],
      ['접속자 목록이 섞인 것', alias('약', '봐;*누;도움말')],
      ['계정 제한이 섞인 것', alias('약', '봐;$1 *제한')],
    ])('%s은 빠진다', (_reason, entry) => {
      expect(candidates(['도움말', '비밀 약', '모두 주워'], [entry])).toEqual([
        '모두 주워',
        '도움말',
      ])
    })

    // 끝이 느낌표나 마침표인 조각은 말하기라 명령으로 풀린다.
    it.each([
      ['본문이 `암호 $*`', alias('약', '암호 $*'), '비밀! 약'],
      ['본문이 `$* 암호.`', alias('약', '$* 암호.'), '비밀 약'],
      ['본문이 `암 $*`', alias('약', '암 $*'), '비밀! 약'],
    ])('%s이면 암호가 말하기로 풀려도 빠진다', (_reason, entry, text) => {
      expect(candidates(['도움말', text, '모두 주워'], [entry])).toEqual(['모두 주워', '도움말'])
    })

    it('방에 말하는 줄임말은 나온다', () => {
      expect(candidates(['안녕 인사'], [alias('인사', '$* 말')])).toEqual(['안녕 인사'])
    })

    it.each([
      ['이름이 `암호`인 것', alias('암호', '모두 주워'), '비밀 암호'],
      ['인자를 버리는 것', alias('줍기', '모두 주워'), '비밀 암호 줍기'],
    ])('%s으로 펼쳐 조각에 암호가 없어도 친 글에 있으면 빠진다', (_reason, entry, text) => {
      expect(candidates(['도움말', text, '소지품'], [entry])).toEqual(['소지품', '도움말'])
    })

    it('이름이 `암`으로 시작하는 다른 말은 막지 않는다', () => {
      expect(candidates(['암살자 봐'])).toEqual(['암살자 봐'])
    })

    it('그대로는 명령인 글도 줄임말이 암호로 펼치면 빠진다', () => {
      expect(candidates(['비밀 마셔'])).toEqual(['비밀 마셔'])
      expect(candidates(['비밀 마셔'], [alias('마셔', '$* 암호')])).toEqual([])
    })
  })

  describe('앞뒤 공백', () => {
    it('앞뒤 공백을 뗀 글을 주고, 공백만 다른 글은 하나로 친다', () => {
      expect(candidates(['모두 주워', '  모두 주워 ', '도움말 '])).toEqual(['도움말', '모두 주워'])
    })

    it('이미 넣은 글과도 뗀 글로 견준다', () => {
      expect(
        candidates(['도움말', ' 모두 주워', '회복수 마셔'], [], ['모두 주워', ' 회복수 마셔 ']),
      ).toEqual(['도움말'])
    })

    it('뗀 글로 해석한다', () => {
      // 끝에 공백이 있는 글을 그대로 해석하면 방 말하기가 되고, 줄임말의 이름과도 맞지 않는다.
      expect(candidates(['회복수 물 '], [alias('물', '$* 마셔')])).toEqual(['회복수 물'])
    })
  })

  describe('80자', () => {
    it('80자는 나오고 81자는 빠진다', () => {
      const longest = `${'가'.repeat(77)} 마셔`

      expect(candidates([longest, `가${longest}`])).toEqual([longest])
    })

    it('코드 포인트로 센다', () => {
      const longest = `${'😀'.repeat(78)} 물`

      expect(candidates([longest, `😀${longest}`], [alias('물', '도움말')])).toEqual([longest])
    })

    it('앞뒤 공백은 세지 않는다', () => {
      const longest = `${'가'.repeat(77)} 마셔`

      expect(candidates([`  ${longest}  `])).toEqual([longest])
    })
  })

  describe('차례와 개수', () => {
    it('최근 것이 먼저이고, 겹친 글은 최근 자리에 한 번 나온다', () => {
      expect(candidates(['도움말', '모두 주워', '회복수 마셔', '도움말'])).toEqual([
        '도움말',
        '회복수 마셔',
        '모두 주워',
      ])
    })

    it('10개는 모두 나오고, 11개면 가장 오래된 것이 빠진다', () => {
      expect(candidates(drinks(10))).toEqual([...drinks(10)].reverse())
      expect(candidates(drinks(11))).toEqual([...drinks(11)].reverse().slice(0, 10))
    })

    it('빠지는 글은 10개에 세지 않는다', () => {
      const history = [...drinks(11), '비밀 암호', '안녕.', '뷁뷁뷁', '물11 마셔', '도움말']

      expect(candidates(history, [], ['도움말'])).toEqual([...drinks(11)].reverse().slice(0, 10))
    })

    it('10개를 채우면 더 해석하지 않는다', () => {
      candidates(['도움말', ...drinks(10)])

      expect(interpretCommandLine).toHaveBeenCalledWith('물1 마셔')
      expect(interpretCommandLine).not.toHaveBeenCalledWith('도움말')
    })
  })

  it('이전 명령이 없으면 비어 있다', () => {
    expect(candidates([])).toEqual([])
  })

  it('입력을 바꾸지 않는다', () => {
    const history = Object.freeze(['도움말', ' 모두 주워 '])
    const aliases = Object.freeze([alias('물', '$* 마셔')])
    const favorites = Object.freeze([' 도움말 '])

    expect(favoriteCandidates({ history, aliases, favorites })).toEqual(['모두 주워'])
    expect(history).toEqual(['도움말', ' 모두 주워 '])
    expect(favorites).toEqual([' 도움말 '])
  })
})
