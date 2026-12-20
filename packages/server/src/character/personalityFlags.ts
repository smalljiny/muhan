import { type Character } from 'shared'
import { F_SET, PHIDDN, PDMINV, PWIMPY, PCHAOS, PFAMIL } from '../world/hexFlags.js'

/**
 * character/personalityFlags — 성격 플래그 5종의 **비트 변환과 갱신 seam**.
 * 영속 명명 필드(characterSchema의 hidden·dmInvisible·chaos·wimpy·family)가 기준이고 hex 비트는
 * 항상 파생값이다(flags.ts의 "raw flags 영속 필드를 두지 않는다" 규약). 표현·비트·갱신을 이 파일 한
 * 곳에 모으고, 합성과 파티션 표는 flags.ts가 맡는다.
 *
 * ## 성격 플래그 5종
 *
 * | 필드 | 비트 | 켜짐 조건 |
 * |---|---|---|
 * | `hidden` | PHIDDN(1) | `hidden != null && hidden.until >= now` |
 * | `dmInvisible` | PDMINV(10) | `dmInvisible === true` |
 * | `wimpy` | PWIMPY(14) | `wimpy != null` |
 * | `chaos` | PCHAOS(28) | `chaos === true` |
 * | `family` | PFAMIL(55) | `family != null` |
 *
 * 패거리 귀환(`familyRecall`, PFRTUN 58)은 갱신 seam(`setFamilyRecall`)만 여기 두고 hex 비트로는 내보내지
 * 않는다 — 읽는 곳이 귀환 목적지(`world/recall.ts`) 하나뿐이라 합성 대상이 아니다(스펙 §3.7).
 *
 * 은신만 절대 틱 타이머다(오라클 300초 자동 해제, D4). 만료된 `hidden`은 지우지 않고 비트만 내지
 * 않는다(buffs 선례). 필드가 없거나 null/false면 꺼짐이다.
 *
 * ## 은신 만료 틱의 재시작·오프라인 기준 (#250)
 * `hidden.until`은 buffs·statusEffects와 같은 절대 틱(`worldClock`, 1틱=1초)이다. 운영 부트는 틱을
 * epoch 초에서 시작하므로 재시작 뒤에도 저장된 `until`과 같은 기준을 쓴다. 오라클 `init_ply`
 * (player.c:121-126)처럼 로그인 hydrate가 오프라인 경과(`now - lastSeenTick`)만큼 `until`을 밀어
 * 남은 은신을 이어 준다(`character/timerShift.ts`, `world/liveCharacterEntry.ts`).
 *
 * 남은 차이: 크래시하면 마지막 스냅샷 이후 접속 시간까지 오프라인으로 보정돼 은신이 그만큼 길어지고,
 * 시스템 시계가 뒤로 가면(delta <= 0) 오라클과 달리 보정을 건너뛴다(D5).
 *
 * 보정하지 않는 예외:
 *  - 배포 전 옛 카운터 기준으로 저장된 `until`은 epoch 기준으로 옮기지 않는다 — 보정 없이 만료된다(D8).
 *  - `lastSeenTick`이 없는 문서(스탬프 이전 — G5)와 레지스트리에 남은 재접속(D10)은 보정하지 않는다.
 *
 * ## 끄기 = null/false 대입 (D3)
 * 갱신 함수는 필드를 삭제하지 않고 `null`(객체 필드) 또는 `false`(boolean 필드)를 대입한다.
 * flush는 `$set`만 쓰고 `$unset` 경로가 없어, 키를 지우면 영속 문서에 이전 값이 남는다.
 *
 * ## 오라클 해석은 호출자 몫 (스펙 §3.4)
 * 갱신 함수는 이미 해석된 값을 저장만 한다. 예컨대 wimpy "인자 1 → 10, 최소 2" 같은 변환이나 은신
 * 만료 시각(시도 시각 + 300초) 계산은 해당 명령(`set`·숨어)이 한다. 스키마 범위 밖 값은 호출자 버그로
 * 보고 `RangeError`를 던진다(D14) — flush 단계의 스키마 거부는 로그만 남아 원인 추적이 어렵다.
 *
 * ## 권한·자격 검사는 호출자 책임
 * 갱신 함수는 누가 호출하는지 검사하지 않는다. DM 투명·PvP 동의처럼 권한·자격이 걸린 플래그는 오라클
 * 경로에 해당하는 명령만 호출하고, 그 명령이 검사를 끝낸 뒤 호출한다(각 함수 JSDoc 참조).
 *
 * ## 의존 방향 — 연결 계층만 소비한다 (순환 의존 없음)
 * 이 모듈은 `shared`(Character 타입)와 `world/hexFlags`(비트 상수·F_SET)만 import한다. `combat/`·
 * `magic/` 프로덕션 소스는 `character/personalityFlags.js`를 import하지 않는다(flags.ts와 같은 규약).
 *
 * 확인(import 문만 매칭): `grep -rn "from '.*character/personalityFlags" packages/server/src/combat
 * packages/server/src/magic --include='*.ts'` → 프로덕션 소스 0건. 테스트 파일은 이 제약 밖이라
 * 매칭될 수 있다 — 테스트는 런타임 모듈 그래프에 들어가지 않아 순환을 만들지 않는다.
 */

const ZERO16 = '0000000000000000'

/**
 * 은신이 지금 활성인지 판정한다(`hidden != null && hidden.until >= now`). 비트 변환과 해제 경로(#247)가
 * 같은 기준을 쓰도록 한 곳에 둔다 — `until === now`는 활성, `until < now`는 만료다.
 */
export function isHiddenActive(c: Character, now: number): boolean {
  return c.hidden != null && c.hidden.until >= now
}

/**
 * projectPersonalityFlags — 성격 플래그 5종을 16자 P-flag hex로 변환한다(입력 불변, 순수 함수).
 *
 * @param character 읽기 대상 캐릭터.
 * @param now 현재 절대 틱. 은신의 `until >= now` 활성 판정 기준.
 */
export function projectPersonalityFlags(character: Character, now: number): string {
  let hex = ZERO16
  if (isHiddenActive(character, now)) hex = F_SET(hex, PHIDDN)
  if (character.dmInvisible === true) hex = F_SET(hex, PDMINV)
  if (character.wimpy != null) hex = F_SET(hex, PWIMPY)
  if (character.chaos === true) hex = F_SET(hex, PCHAOS)
  if (character.family != null) hex = F_SET(hex, PFAMIL)
  return hex
}

/** 정수이고 min 이상이 아니면 RangeError를 던진다(스키마 범위와 같은 경계). */
function assertIntAtLeast(name: string, value: number, min: number): void {
  if (!(Number.isInteger(value) && value >= min)) {
    throw new RangeError(`${name}은(는) ${min} 이상 정수여야 한다: ${value}`)
  }
}

/** 은신 만료 절대 틱을 대입한다. `null`이면 끈다. `until`은 0 이상 정수. */
export function setHidden(c: Character, until: number | null): Character {
  if (until === null) return { ...c, hidden: null }
  assertIntAtLeast('until', until, 0)
  return { ...c, hidden: { until } }
}

/**
 * DM 투명(PDMINV)을 켜거나 끈다.
 *
 * 권한 검사는 호출자 책임이다. DM 명령(오라클 dm1.c:652·dm2.c:681)에서만 호출하고, 그 호출처가 DM
 * 등급을 먼저 검사해야 한다 — 이 함수는 등급을 보지 않으므로 일반 명령에서 호출하면 누구나 투명해진다.
 */
export function setDmInvisible(c: Character, on: boolean): Character {
  return { ...c, dmInvisible: on }
}

/**
 * 선악 PvP 동의(PCHAOS)를 켜거나 끈다.
 *
 * 자격 검사는 호출자 책임이다. PvP 동의 게이트(#248)의 입력이므로 오라클 경로에서만 켠다 — 다른 경로에서
 * 켜면 본인 동의 없이 PvP 대상이 된다. 원본 경로:
 *   - 물약(magic1.c:548)
 *   - 생성 인터뷰(create_ply, command1.c:302-316) — 클라이언트가 원본 동의 안내를 보여 준다. 신규 문서
 *     생성이라 기존 Character가 없어 어댑터는 이 함수 대신 문서 리터럴에 `chaos`를 싣는다.
 */
export function setChaos(c: Character, on: boolean): Character {
  return { ...c, chaos: on }
}

/**
 * 자동 도망 임계값을 대입한다. `null`이면 끈다. `threshold`는 2 이상 정수.
 *
 * 호출처는 설정·해제 핸들러(`ws/handlers/options.ts`, #198)다 — `설정 도망수치 [N]`은 해석된 임계값을,
 * `해제 도망수치`는 `null`을 넘긴다. 오라클 인자 해석(1·생략 → 10, short 잘림, 최소 2)은
 * `character/wimpyThreshold.ts` `resolveWimpyThreshold`가 하고 이 함수는 결과를 저장만 한다.
 */
export function setWimpy(c: Character, threshold: number | null): Character {
  if (threshold === null) return { ...c, wimpy: null }
  assertIntAtLeast('threshold', threshold, 2)
  return { ...c, wimpy: { threshold } }
}

/**
 * 패거리 번호를 대입한다. `null`이면 끈다. `id`는 1 이상 정수.
 *
 * 자격 검사는 호출자 책임이다. PvP 동의 게이트(#248)의 입력이므로 오라클 경로(패거리 가입
 * command11.c:636)에서만 켠다 — 다른 경로에서 켜면 본인 동의 없이 PvP 대상이 된다.
 */
export function setFamily(c: Character, id: number | null): Character {
  if (id === null) return { ...c, family: null }
  assertIntAtLeast('id', id, 1)
  return { ...c, family: { id } }
}

/**
 * 패거리 귀환(PFRTUN)을 켜거나 끈다. 끄기는 키를 지우지 않고 `false`를 대입한다(D3·D7).
 *
 * 호출처는 설정·해제 핸들러(`ws/handlers/options.ts`)다. 켜기 자격(`family != null`, 원본 c5:943-949)은
 * 호출자 책임이다 — 이 함수는 패거리 여부를 보지 않는다. 패거리 탈퇴·해체 때 이 값을 끄지 않는다(원본
 * player.c:72-76은 PFAMIL만 끄고 PFRTUN을 남긴다). 귀환 목적지(`world/recall.ts` `recallDestination`)만 읽는다.
 */
export function setFamilyRecall(c: Character, on: boolean): Character {
  return { ...c, familyRecall: on }
}

/**
 * 수신 거부 필드(이야기 PIGNOR 35·잡담 PNOBRD 3·환호 PNOBR2 50)를 켜거나 끈다. 끄기는 키를 지우지 않고
 * `false`를 대입한다(D3, chat-channels-and-tell D11 — 키 부재 = 꺼짐 = 듣는다).
 *
 * 호출처는 설정·해제 핸들러(`ws/handlers/options.ts`)다 — `설정`은 현재 값을 뒤집어(토글, D12) 넘기고
 * `해제`는 `false`를 넘긴다. 읽는 곳은 전역 채널·이야기 핸들러의 수신 필터뿐이라 `composeCharacterFlags`
 * hex 합성에 넣지 않는다(스펙 §3.8, `familyRecall` 선례).
 */
export function setChannelRefusal(
  c: Character,
  field: 'noTells' | 'noBroadcast' | 'noCheer',
  on: boolean,
): Character {
  return { ...c, [field]: on }
}
