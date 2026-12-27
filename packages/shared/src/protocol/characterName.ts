import { cleanGivenNameText, containsForbiddenNameChars } from './chatText.js'
import { CHARACTER_NAME_MAX } from './payloads.js'
import type { NameRejectReason } from './systemEvents.js'

/**
 * 새 캐릭터 이름 판정 — 서버와 화면이 함께 쓴다. 앞뒤 공백을 지운 이름이나, 먼저 걸린 까닭 하나를 돌려준다.
 *
 * 앞뒤 공백을 제거한 뒤 비어 있지 않아야 하고(공백만 있는 이름 거부), 상한을 둔다. 상한 40은 원작 creature name
 * 필드(80바이트 EUC-KR, 한글 2바이트 ≈ 40자)를 기준으로 한 방어적 캡이다 — 무한 길이 이름이 영속 계층까지
 * 미절단으로 도달하는 것을 막는다. 영속 name과 같은 CHARACTER_NAME_MAX를 쓰고, Zod의 max처럼 코드 포인트로 센다.
 *
 * 이름 금지 문자(제어문자·줄·문단 구분자·보이지 않거나 거의 보이지 않는 문자·짝 없는 서로게이트)가 든 이름은 거부한다 —
 * 이름은 chat:said.speakerName으로 다른 플레이어 화면에 실리므로 화자 위조·보이지 않는 이름을 막는다.
 * 정규화로 고치지 않고 거부하는 이유는 사용자가 고른 이름을 몰래 바꾸지 않기 위해서다. 검사는 trim 앞에 둔다 —
 * trim이 `\uFEFF`·`\n`·`\u2028` 같은 앞뒤 금지 문자를 지운 뒤 통과시키면 같은 입력이 화자 이름 계약과 다른 판정을
 * 내기 때문이다.
 *
 * 앞뒤를 지운 뒤에도 남은 공백(`\s`)은 거부한다 — 화면에서 이름 뒤의 표기를 밀어내고, 명령 줄이 인자를 공백으로
 * 나누며, 원작도 받지 않는다. 이미 있는 이름에는 공백이 남아 있을 수 있어 화자 이름 계약의 금지 집합은 넓히지 않는다.
 *
 * 결합 문자는 셋까지만 이어질 수 있고 넷부터 거부한다 — 수십 개를 쌓은 이름은 다른 사람 화면의 이웃 줄을 덮는다.
 * 새 이름에만 적용하고 이미 있는 이름은 그대로 둔다(stacked-marks-limit 스펙 §3.2).
 */
export function checkCharacterName(
  raw: string,
): { ok: true; name: string } | { ok: false; reason: NameProblem } {
  if (containsForbiddenNameChars(raw)) return { ok: false, reason: 'forbidden_char' }
  // 판정에만 쓴다 — 정리한 값으로 이름을 바꾸지 않는다.
  if (cleanGivenNameText(raw) !== raw) return { ok: false, reason: 'stacked_marks' }
  const name = raw.trim()
  if (/\s/.test(name)) return { ok: false, reason: 'space' }
  if (name.length === 0) return { ok: false, reason: 'empty' }
  if ([...name].length > CHARACTER_NAME_MAX) return { ok: false, reason: 'too_long' }
  return { ok: true, name }
}

/** 이름만 보고 아는 까닭. 이미 있는 이름인지는 저장소가 판정한다. */
type NameProblem = Exclude<NameRejectReason, 'taken'>
