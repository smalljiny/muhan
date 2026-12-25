import { cleanGivenNameText, type Character } from 'shared'

/**
 * 칭호·묘사 순수 규칙 — 원본 `set_title`·`clear_title`(alias.c:322-370)과
 * `description`(command12.c:463-498)의 저장 부분(title-description-commands 스펙 §3.4·§3.5).
 *
 * 입력 문서를 바꾸지 않고 새 `Character`를 돌려준다. 지우기는 키 삭제가 아니라 `''` 대입이다.
 * 길이·금지 문자 검사는 와이어 스키마가 맡는다.
 */

export type ClearTitleResult = { ok: true; character: Character } | { ok: false; reason: 'not-set' }

/** 칭호를 앞·안쪽·끝 공백까지 받은 그대로 저장한다 — alias.c:339-342. */
export function setTitle(char: Character, title: string): Character {
  return { ...char, title }
}

/** 칭호를 지운다. 칭호가 없으면(키 부재·`''`) 거부한다 — alias.c:359-366. */
export function clearTitle(char: Character): ClearTitleResult {
  if ((char.title ?? '') === '') return { ok: false, reason: 'not-set' }
  return { ok: true, character: { ...char, title: '' } }
}

/**
 * 묘사를 저장한다 — 빈 몸통은 지우고(command12.c:480-485), 아니면 원본처럼 몸통 뒤에 공백 하나를
 * 붙인다(command12.c:492-495). 사용자가 더 친 끝 공백도 자르지 않는다.
 */
export function setDescription(char: Character, body: string): Character {
  return { ...char, description: body === '' ? '' : `${body} ` }
}

/**
 * 이벤트에 실을 칭호. 저장 스키마는 금지 문자를 막지 않으므로 여기서 한 번 더 지우고, 이어진
 * 결합 문자를 셋까지만 남긴다. 칭호가 없거나 지운 뒤 공백만 남으면 `undefined`다.
 */
export function emittedTitle(char: Character): string | undefined {
  const title = cleanGivenNameText(char.title ?? '')
  return title.trim() === '' ? undefined : title
}

/** 이벤트에 실을 묘사. 금지 문자와 넘친 결합 문자만 지우고 공백은 그대로 둔다. 없으면 `''`다. */
export function emittedDescription(char: Character): string {
  return cleanGivenNameText(char.description ?? '')
}

/** 결과 이벤트에 펼쳐 넣을 칭호 필드. 칭호가 없으면 키 자체를 만들지 않는다. */
export function titleField(char: Character): { title?: string } {
  const title = emittedTitle(char)
  return title === undefined ? {} : { title }
}
