import { ORACLE_VERB_TABLE, type OracleVerbEntry } from './oracleVerbTable.js'

// 원본 process_cmd(command1.c:589-635)의 동사 해석을 옮긴다.
// 표를 순서대로 돌며 정확 일치가 나오면 그 항목을 바로 고르고, 없으면 입력이
// 접두인 첫 항목을 고른다(str_compare 는 일치 깊이가 늘 입력 길이와 같아
// 앞선 접두 일치가 유지된다). 빈 입력은 원본에서도 어느 항목과도 맞지 않는다.
// 비교는 코드 포인트(글자) 단위 접두다 — 한글만·ASCII만으로 된 항목에서는 원본의 2바이트 단위 비교와
// 같다. ASCII 뒤에 한글이 오는 항목(`*순간이동` 등)은 원본에서 접두 일치하지 않지만 여기서는 일치한다
// (get·drop 동작에는 영향 없음, #206이 그 동사를 붙일 때 다시 본다). 관리 명령 `*방송`·`*누구`·`*제한`을 `*제`처럼
// 줄여 치는 것은 일부러 받는다(#533).
export function resolveVerb(verb: string): string | null {
  return resolveVerbEntry(verb)?.handler ?? null
}

// resolveVerb와 같은 규칙으로 고른 항목 전체(정규 동사 포함)를 돌려준다.
// 감정표현처럼 고른 항목의 정규 동사가 필요한 해석이 쓴다(원본 action이 같은 해석으로 항목을 다시 고른다).
export function resolveVerbEntry(verb: string): OracleVerbEntry | null {
  if (verb === '') return null
  let firstPrefix: OracleVerbEntry | null = null
  for (const entry of ORACLE_VERB_TABLE) {
    if (entry.verb === verb) return entry
    if (firstPrefix === null && entry.verb.startsWith(verb)) {
      firstPrefix = entry
    }
  }
  return firstPrefix
}
