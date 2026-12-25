import type { CharacterSummary } from 'shared'
import type {
  AccountIdentity,
  CreateCharacterInput,
  SessionAuthPort,
} from './sessionAuthPort.js'
import {
  CharacterLimitError,
  CharacterNameTakenError,
  MAX_CHARACTERS_PER_ACCOUNT,
  OwnershipError,
} from './sessionAuthPort.js'
import { foldAscii } from '../util/foldAscii.js'

/**
 * SessionAuthPort의 인메모리 실 구현.
 *
 * mock이 아니라 실제 인메모리 저장이다 — 쿠키→accountId 매핑과 accountId→캐릭터 요약 목록을
 * 자체 Map으로 소유한다(생성자 주입 관례: 전역 싱글턴을 조회하지 않는다). E5에서 이 어댑터가
 * 실 firebase 세션 검증 + Mongo 영구화 어댑터로 교체된다(포트 뒤 seam).
 *
 * 불변성: listCharacters·createCharacter는 내부 배열·객체 참조를 노출하지 않고 얕은 복사본을
 * 반환한다(CharacterSummary는 원시 필드만 가지므로 얕은 복사로 충분). 호출자가 반환값을
 * 변형해도 저장소가 오염되지 않는다.
 */
export class InMemorySessionAuthAdapter implements SessionAuthPort {
  /** 세션 쿠키 문자열 → accountId. 유효 쿠키의 단일 출처. */
  private readonly cookieToAccount: Map<string, string>

  /** accountId → 캐릭터 요약 배열(내부 저장본). */
  private readonly charactersByAccount: Map<string, CharacterSummary[]>

  /** characterId 생성용 단조 증가 카운터. */
  private nextCharacterSeq = 1

  /**
   * 선택적 초기 상태를 받아 저장소를 구성한다. 인자를 생략하면 빈 어댑터가 된다.
   * 시드는 createSeededAuthAdapter가 이 생성자로 주입한다(포트 인터페이스에 register 메서드를 두지 않음).
   */
  constructor(seed?: {
    cookieToAccount?: Record<string, string>
    characters?: Record<string, CharacterSummary[]>
  }) {
    this.cookieToAccount = new Map(Object.entries(seed?.cookieToAccount ?? {}))
    this.charactersByAccount = new Map(
      Object.entries(seed?.characters ?? {}).map(([accountId, list]) => [
        accountId,
        list.map((c) => ({ ...c })),
      ]),
    )
  }

  // 인메모리 stub이라 실제 I/O가 없어 즉시 resolve하는 Promise를 돌려준다(non-async + Promise.resolve —
  // async 키워드는 await가 없어 require-await에 걸린다). 포트 계약(Promise 반환)은 그대로 충족하며,
  // E5 실 어댑터는 이 자리에서 네트워크·DB await로 몸체를 채운다.
  validateSessionCookie(cookie: string): Promise<AccountIdentity | null> {
    const accountId = this.cookieToAccount.get(cookie)
    if (accountId === undefined) {
      return Promise.resolve(null)
    }
    return Promise.resolve({ accountId })
  }

  listCharacters(accountId: string): Promise<CharacterSummary[]> {
    const list = this.charactersByAccount.get(accountId)
    if (list === undefined) {
      return Promise.resolve([])
    }
    return Promise.resolve(list.map((c) => ({ ...c })))
  }

  isCharacterNameTaken(name: string): Promise<boolean> {
    return Promise.resolve(this.hasName(name))
  }

  private hasName(name: string): boolean {
    const wanted = foldAscii(name)
    return [...this.charactersByAccount.values()].some((list) =>
      list.some((c) => foldAscii(c.name) === wanted),
    )
  }

  createCharacter(accountId: string, dto: CreateCharacterInput): Promise<CharacterSummary> {
    // 판정과 저장이 동기라 차례를 지킬 필요가 없다.
    const existing = this.charactersByAccount.get(accountId) ?? []
    if (existing.length >= MAX_CHARACTERS_PER_ACCOUNT) {
      return Promise.reject(new CharacterLimitError(accountId))
    }
    if (this.hasName(dto.name)) return Promise.reject(new CharacterNameTakenError(dto.name))
    // 인메모리 어댑터는 CharacterSummary만 저장하고 스탯·gender·weapon·alignment를 영속하지 않는다
    // (요약엔 이 필드가 없다). 전체 DTO를 받되 요약에 필요한 name·class·race만 변환한다 — 종족 보정 수학은
    // Character 문서를 조립하는 firebase 어댑터가 담당한다.
    const summary: CharacterSummary = {
      characterId: `char-${this.nextCharacterSeq++}`,
      name: dto.name,
      class: dto.class,
      race: dto.race,
      level: 1,
    }
    // summary는 이 함수에서만 만든 미별칭 로컬이라 저장본으로 그대로 넘긴다. 저장본과 반환본이
    // 다른 참조이기만 하면 저장소 오염이 막히므로 복사는 반환 경로에만 둔다.
    this.charactersByAccount.set(accountId, [...existing, summary])
    return Promise.resolve({ ...summary })
  }

  assertOwnership(accountId: string, characterId: string): Promise<void> {
    const list = this.charactersByAccount.get(accountId) ?? []
    const owns = list.some((c) => c.characterId === characterId)
    if (!owns) {
      return Promise.reject(new OwnershipError(accountId, characterId))
    }
    return Promise.resolve()
  }

  deleteCharacter(accountId: string, characterId: string): Promise<void> {
    // 내부 이중 assert(TOCTOU 방어) — 삭제 직전 소유권을 재확인한다. 소유가 아니거나 존재하지
    // 않으면 OwnershipError로 reject하고 저장소를 건드리지 않는다.
    const list = this.charactersByAccount.get(accountId) ?? []
    const owns = list.some((c) => c.characterId === characterId)
    if (!owns) {
      return Promise.reject(new OwnershipError(accountId, characterId))
    }
    // 인메모리 어댑터는 무덤 상태를 저장할 필드가 없어(요약만 보관) 목록에서 물리 제거로 소프트
    // 삭제의 관찰 가능한 결과(이후 목록에서 사라짐)를 재현한다. 새 배열로 교체해 불변성을 지킨다.
    this.charactersByAccount.set(
      accountId,
      list.filter((c) => c.characterId !== characterId),
    )
    return Promise.resolve()
  }
}
