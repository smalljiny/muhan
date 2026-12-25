// 계정·환경 명령(끝·저장·설정·해제·암호·목매달기, account-environment-commands D6·D11·D16·OQ3·OQ4)의 입력란 해석.
// 마지막 단어가 동사라 `도망수치 30 설정`이 원본 "설정 도망수치 30"(동사 설정, 인자 도망수치·서수 30)이다.
// 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { ACCOUNT_LOCAL_REJECT, interpretAccountCommand } from './interpretAccountCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const CLEAR_HELP = '[해제 도움말]이라고 치시면 모든 설정사항들을 볼 수 있습니다.'
const CLEAR_UNKNOWN = '잘못 지정되었습니다.'
const ENTER_INTEGER = '정수를 입력하세요.'
const PASSWD_GUIDE = '암호가 변경되지 않았습니다. 암호는 로그인 계정에서 바꾸십시요.'
const SUICIDE_GUIDE = '삭제되지 않았습니다. 캐릭터 삭제는 캐릭터 선택 화면에서 하십시요.'

describe('interpretAccountCommand', () => {
  it.each<[string, ClientCommand]>([
    // 끝·저장 — 인자를 받지 않는다.
    ['끝', { type: 'session:quit' }],
    ['아무거나 끝', { type: 'session:quit' }],
    ['저장', { type: 'character:save' }],
    ['아무거나 저장', { type: 'character:save' }],
    // 설정 무인자·미지정 키 — option 없이 보내 서버가 설정 목록을 돌려준다(D6).
    ['설정', { type: 'character:setOption' }],
    ['색 설정', { type: 'character:setOption' }],
    // 이야기듣기거부는 해제 키다 — 설정에서는 미지정 키라 목록 요청이다.
    ['이야기듣기거부 설정', { type: 'character:setOption' }],
    // 도망수치 — 서수 1(숫자 없음 포함)은 value 생략, 그 밖은 int32 범위 값을 싣는다(OQ4).
    ['도망수치 설정', { type: 'character:setOption', option: 'wimpy' }],
    ['도망수치 1 설정', { type: 'character:setOption', option: 'wimpy' }],
    ['도망수치 30 설정', { type: 'character:setOption', option: 'wimpy', value: 30 }],
    ['도망수치 0 설정', { type: 'character:setOption', option: 'wimpy', value: 0 }],
    ['도망수치 - 설정', { type: 'character:setOption', option: 'wimpy', value: 0 }],
    ['도망수치 -5 설정', { type: 'character:setOption', option: 'wimpy', value: -5 }],
    [
      '도망수치 2147483647 설정',
      { type: 'character:setOption', option: 'wimpy', value: 2147483647 },
    ],
    [
      '도망수치 -2147483648 설정',
      { type: 'character:setOption', option: 'wimpy', value: -2147483648 },
    ],
    // 패거리귀환·수동공격 — 서수를 무시하고 value를 싣지 않는다.
    ['패거리귀환 설정', { type: 'character:setOption', option: 'familyRecall' }],
    ['패거리귀환 3 설정', { type: 'character:setOption', option: 'familyRecall' }],
    ['수동공격 설정', { type: 'character:setOption', option: 'manualAttack' }],
    // 수신 거부 — 원본 setkeys(c5:901-903)의 이야기듣기·잡담듣기·환호듣기는 토글 키다(D12).
    ['이야기듣기 설정', { type: 'character:setOption', option: 'tells' }],
    ['잡담듣기 설정', { type: 'character:setOption', option: 'broadcast' }],
    ['환호듣기 설정', { type: 'character:setOption', option: 'cheer' }],
    // 해제 — 원본 clear()의 키만 와이어로 보낸다. 수신 거부 해제 키는 `…거부`다(c5:993·1045).
    ['도망수치 해제', { type: 'character:clearOption', option: 'wimpy' }],
    ['패거리귀환 해제', { type: 'character:clearOption', option: 'familyRecall' }],
    ['수동공격 해제', { type: 'character:clearOption', option: 'manualAttack' }],
    ['잡담듣기거부 해제', { type: 'character:clearOption', option: 'broadcast' }],
    ['이야기듣기거부 해제', { type: 'character:clearOption', option: 'tells' }],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it.each<[string, string]>([
    // 도망수치 값이 int32 밖이거나 안전 정수 밖(토크나이저 ±Infinity)이면 `정수를 입력하세요.`로 거부한다(OQ4).
    ['도망수치 2147483648 설정', ENTER_INTEGER],
    ['도망수치 -2147483649 설정', ENTER_INTEGER],
    ['도망수치 99999999999999999999 설정', ENTER_INTEGER],
    ['도망수치 -99999999999999999999 설정', ENTER_INTEGER],
    // 해제 무인자·미지정 키는 상태를 보지 않는 원본 고정 문구다(D6).
    ['해제', CLEAR_HELP],
    ['색 해제', CLEAR_UNKNOWN],
    // 환호 해제 갈래는 원본에 없고(c5:1062 else), 설정 키 이름으로는 해제하지 않는다.
    ['환호듣기거부 해제', CLEAR_UNKNOWN],
    ['잡담듣기 해제', CLEAR_UNKNOWN],
    // 암호·목매달기는 송신하지 않고 계정·캐릭터 선택 화면으로 안내한다(D11·OQ3).
    ['암호', PASSWD_GUIDE],
    ['새암호 암호', PASSWD_GUIDE],
    ['목매달기', SUICIDE_GUIDE],
    ['찐짜로 목매달기', SUICIDE_GUIDE],
  ])('%j는 원문으로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })

  it('로컬 거부 상수가 OQ3·OQ4·D6 문구와 글자 그대로 같다', () => {
    expect(ACCOUNT_LOCAL_REJECT).toStrictEqual({
      clearHelp: CLEAR_HELP,
      clearUnknown: CLEAR_UNKNOWN,
      enterInteger: ENTER_INTEGER,
      passwdGuide: PASSWD_GUIDE,
      suicideGuide: SUICIDE_GUIDE,
    })
  })

  it('handler를 직접 받아 토큰화 결과를 해석한다', () => {
    expect(interpretAccountCommand('quit', tokenizeCommandLine('끝'))).toStrictEqual({
      kind: 'command',
      command: { type: 'session:quit' },
    })
    expect(interpretAccountCommand('set', tokenizeCommandLine('도망수치 30 설정'))).toStrictEqual({
      kind: 'command',
      command: { type: 'character:setOption', option: 'wimpy', value: 30 },
    })
    expect(interpretAccountCommand('clear', tokenizeCommandLine('해제'))).toStrictEqual({
      kind: 'reject',
      message: CLEAR_HELP,
    })
  })
})
