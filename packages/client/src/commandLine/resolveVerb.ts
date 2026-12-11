import { ORACLE_VERB_TABLE } from './oracleVerbTable.js'

// 원본 process_cmd(command1.c:589-635)의 동사 해석을 옮긴다.
// 표를 순서대로 돌며 정확 일치가 나오면 그 항목을 바로 고르고, 없으면 입력이
// 접두인 첫 항목을 고른다(str_compare 는 일치 깊이가 늘 입력 길이와 같아
// 앞선 접두 일치가 유지된다). 빈 입력은 원본에서도 어느 항목과도 맞지 않는다.
// 비교는 코드 포인트(글자) 단위 접두다 — 원본의 2바이트 한글 단위 비교와 같다.
export function resolveVerb(verb: string): string | null {
  if (verb === '') return null
  let firstPrefix: string | null = null
  for (const entry of ORACLE_VERB_TABLE) {
    if (entry.verb === verb) return entry.handler
    if (firstPrefix === null && entry.verb.startsWith(verb)) {
      firstPrefix = entry.handler
    }
  }
  return firstPrefix
}
