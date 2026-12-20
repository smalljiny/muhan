// 오라클 who(command5.c:367)·whois(command5.c:503)의 입력란 인자 해석(info-who-list 스펙 §3.3·§3.4·계획 P5).
// - 누구: 인자가 정확히 하나이고 그 단어가 `l`일 때만 상세 목록(long)을 요청한다(c5:390). 토크나이저가 ASCII를
//   이미 소문자로 바꾸므로(원본 command1.c:461) `L 누구`도 상세다. 서수는 판정에 쓰지 않는다.
// - 사용자검색: 첫 인자(str[1])의 단어를 서수 해석 없이 보낸다(c5:512). 인자가 없으면 빈 target으로 보내
//   서버가 원문 문구를 돌려주게 한다.
//
// 와이어 상한(WHOIS_TARGET_MAX)을 넘는 이름은 보내지 않고 "현재 이용중이 아닙니다."(c5:517-518)로 로컬 거부한다.
// 원본과의 차이: 로컬 거부는 서버의 실명(PBLIND)·가시성 판정을 건너뛴다. 원본은 이름 없음·실명·숨김을 모두
// 같은 문구로 거부하므로 보이는 결과는 같다(정보 명령 P6과 같은 종류).

import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 사용자검색 거부의 원문(command5.c:517-518). */
export const WHO_LOCAL_REJECT = {
  whoisNotFound: '현재 이용중이 아닙니다.',
} as const

/** whois target 상한 — shared의 CHARACTER_NAME_MAX와 같은 값(계획 P5, 테스트가 스키마와 교차 단언한다). */
export const WHOIS_TARGET_MAX = 40

const LONG_FLAG = 'l'

/** 누구·사용자검색 동사의 인자를 info:query 명령 또는 원문 거부 문구로 푼다. */
export function interpretWhoCommand(
  handler: 'who' | 'whois',
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  if (handler === 'who') {
    const long = parsed.args.length === 1 && parsed.args[0]?.word === LONG_FLAG
    return command({ type: 'info:query', action: 'who', long })
  }
  const target = parsed.args[0]?.word ?? ''
  if (target.length > WHOIS_TARGET_MAX) return reject(WHO_LOCAL_REJECT.whoisNotFound)
  return command({ type: 'info:query', action: 'whois', target })
}
