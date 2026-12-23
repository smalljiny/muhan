/** 운영 CLI(`ops:*`) 공용 출력 — env·DB 실패 종료 코드와 접속 문자열을 가린 오류 줄. */
export const EXIT_FAILURE = 2

/**
 * 오류 메시지에 섞여 들어올 수 있는 접속 문자열(비밀번호 포함). 스킴의 대소문자를 가리지 않고, `//` 뒤가
 * 따옴표여도 글자가 이어지면 가린다. 스킴만 따옴표로 묶은 드라이버 안내 문구(`"mongodb://"`)는 `//` 뒤에
 * 닫는 따옴표만 있고 공백이나 문장 끝이 오므로 가리지 않는다.
 */
const CONNECTION_STRING_PATTERN = /mongodb(?:\+srv)?:\/\/(?!["'](?:\s|$))\S+/gi

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** DB 오류를 stderr 한 줄로 만든다. 접속 문자열은 가린다. */
export function dbErrorLine(error: unknown): string {
  const message = errorMessage(error)
    .replace(CONNECTION_STRING_PATTERN, '<접속 문자열>')
    .replace(/\s+/g, ' ')
  return `DB 오류: ${message}`
}
