import type { CharacterSummary } from 'shared'

/**
 * 세션 인증 포트 — server 도메인이 담당하는 계정·캐릭터 세션 어휘의 단일 계약.
 *
 * 이 인터페이스는 firebase-admin API(예: verifySessionCookie·getUser)를 표현하지 않는다.
 * 게임 세션 도메인 언어(쿠키 검증→계정 신원, 캐릭터 목록·생성, 소유권 확인)로만 표현하며,
 * 실 백엔드(firebase-admin·Mongo)는 포트 뒤 어댑터 교체로 붙는다(DIP seam). E5에서
 * 실 firebase 세션 쿠키 검증 어댑터와 accountId↔character의 Mongo 영구화가 이 포트를
 * 구현한다 — 여기(E3)에는 실 firebase·Mongo 구현을 두지 않고 인메모리 어댑터로만 만족한다.
 *
 * async 시그니처: 모든 메서드가 `Promise`를 반환한다. E5의 실 어댑터는 네트워크·DB I/O로
 * async가 필수이므로, 인메모리 stub 단계에서 미리 포트를 async로 확정해 호출부(어댑터·FSM·플러그인)를
 * await로 정렬했다 — 실 어댑터 교체 시 시그니처 변경 없이 구현만 바꾸면 된다. 인메모리 구현은 즉시
 * resolve하는 Promise를 돌려주지만, 셸은 소켓 프레임을 per-connection 큐로 직렬화해 await 도중 *프레임 대
 * 프레임* 재진입(다음 프레임이 공유 상태를 동시 변이)이 없도록 보장한다. 프레임 큐와 별개 리스너인 소켓
 * 'close'는 이 큐로 못 막으므로, FSM이 포트 await 재개 후 ctx.closed 가드로 죽은 연결의 월드 등록을 건너뛴다.
 */

/**
 * 한 계정이 가질 수 있는 살아 있는 캐릭터 수. 지운 캐릭터는 세지 않는다.
 * 값을 바꾸면 `ws/fsm/sessionFsm.ts`의 `characterLimitError` 문구도 함께 고친다.
 */
export const MAX_CHARACTERS_PER_ACCOUNT = 5

/**
 * 검증된 세션 쿠키가 식별하는 계정 신원. 필요한 최소 필드(accountId)만 담는다.
 * E5에서 실 firebase 클레임(이메일·표시명 등)이 필요해지면 이 타입을 확장한다.
 */
export interface AccountIdentity {
  accountId: string
}

/**
 * 캐릭터 생성 입력 DTO — create_ply 인터뷰(Story 6)가 수집한 전체 필드.
 *
 * `stats`는 포인트바이 raw 배분 [힘,민첩,맷집,지식,신앙심]이며 종족 보정 *전* 값이다 — 어댑터가
 * `applyRaceModifiers(stats, race)`로 저장 스탯을 만든다(종족 수학은 server E5 코드 담당). gender(1=남/2=여)·
 * weapon(1~5)은 생성 선택을 담는 최소 스칼라다. alignment는 선악 선택 코드(1=선/2=악) — PCHAOS 동의
 * 선택이고 성향 스칼라가 아니다(command1.c:302-316). level 등 파생 값은 어댑터가 채운다.
 */
export type CreateCharacterInput = {
  name: string
  gender: number
  class: number
  race: number
  stats: [number, number, number, number, number]
  weapon: number
  alignment: number
}

/**
 * 세션 인증 포트 계약. 구현체는 자체 저장소를 생성자로 소유한다(서비스 로케이터·전역 싱글턴 금지).
 */
export interface SessionAuthPort {
  /** 검증할 세션 쿠키의 이름. 없으면 개발용 이름이다. */
  readonly cookieName?: string

  /**
   * 세션 쿠키를 검증해 계정 신원을 반환한다. 쿠키가 유효하지 않거나 계정이 정지됐으면 null.
   * 검증 백엔드나 저장소의 장애는 null이 아니라 reject다.
   */
  validateSessionCookie(cookie: string): Promise<AccountIdentity | null>

  /** account가 보유한 캐릭터 요약 목록을 반환한다. 없으면 빈 배열. */
  listCharacters(accountId: string): Promise<CharacterSummary[]>

  /**
   * ASCII 대소문자를 접어 같은 이름의 캐릭터가 이미 있는지. 미리 알리는 용도이고 최종 판정은
   * createCharacter가 한다 — 확인한 뒤에도 다른 연결이 그 이름을 먼저 만들 수 있다.
   */
  isCharacterNameTaken(name: string): Promise<boolean>

  /**
   * account에 최소 필드 dto로 캐릭터를 생성하고 그 요약을 반환한다.
   * 입력 검증(이름 비어있지 않음·클래스/종족 정수)은 호출자 계약이다 — 어댑터는 유효 DTO를
   * 가정한다. Story 5의 create 상태 핸들러가 Zod로 검증한 뒤 호출한다. 클래스/종족 코드의
   * 범위·유효성 제약은 코드 테이블이 확정되는 E5로 보류한다(E3엔 테이블이 없어 강제하지 않는다).
   * 계정의 살아 있는 캐릭터가 MAX_CHARACTERS_PER_ACCOUNT 이상이면 CharacterLimitError로 reject한다.
   * 이름보다 먼저 판정하고, 같은 계정이 동시에 여러 번 불러도 상한을 넘지 않는다.
   * 이미 있는 이름이면 CharacterNameTakenError로 reject한다.
   */
  createCharacter(accountId: string, dto: CreateCharacterInput): Promise<CharacterSummary>

  /** characterId가 accountId 소유가 아니면 reject한다(OwnershipError). 소유하면 resolve. */
  assertOwnership(accountId: string, characterId: string): Promise<void>

  /**
   * characterId를 소프트 삭제한다(자살/suicide 서브플로우의 최종 부수효과). 구현은 삭제 *전에*
   * 내부적으로 소유권을 재확인하고(TOCTOU 방어 — 대상 선택과 확정 사이 형제 세션이 같은 캐릭터를
   * 지목할 수 있는 창을 닫는다), 소유가 아니거나 존재하지 않으면 OwnershipError로 reject한다.
   * FSM 조기 assert(대상 선택 시점)와 이 내부 assert를 둘 다 유지하는 것이 옳은 이중 방어다.
   * 소프트 삭제라 문서는 보존되고 재로그인만 차단된다(원작 SUICD 플래그·무덤 이동 셸의 재설계).
   */
  deleteCharacter(accountId: string, characterId: string): Promise<void>
}

/**
 * 소유권 검증 실패 시 던지는 에러 — `assertOwnership`이 characterId가 요청 account의 소유가
 * 아니거나 존재하지 않을 때 던진다(존재 여부 비노출을 위해 두 경우를 한 에러로 합친다).
 *
 * 어댑터 구현이 아니라 포트 계약에 산다 — 이 에러는 `SessionAuthPort`의 assertOwnership 계약이며
 * Story 3의 소켓 경계가 이를 catch해 프로토콜 error로 매핑한다. E5에서 어댑터가 교체돼도 계약
 * 에러는 그대로 유지된다(repo/types.ts가 DocumentNotFoundError를 계약 모듈에 두는 선례와 동일).
 */
export class OwnershipError extends Error {
  constructor(accountId: string, characterId: string) {
    super(`캐릭터 소유권이 없습니다: account=${accountId} character=${characterId}`)
    this.name = 'OwnershipError'
  }
}

/** 쓸 수 없는 이름으로 생성하려 할 때 createCharacter가 던지는 계약 에러. */
export class CharacterNameTakenError extends Error {
  constructor(name: string) {
    super(`이미 있는 캐릭터 이름입니다: ${name}`)
    this.name = 'CharacterNameTakenError'
  }
}

/** 계정에 캐릭터 자리가 없을 때 createCharacter가 던지는 계약 에러. */
export class CharacterLimitError extends Error {
  constructor(accountId: string) {
    super(`캐릭터 수가 상한에 이르렀습니다: account=${accountId} max=${MAX_CHARACTERS_PER_ACCOUNT}`)
    this.name = 'CharacterLimitError'
  }
}
