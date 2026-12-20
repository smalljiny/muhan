import type { ClientSession, Collection, Db, MongoClient } from 'mongodb'
import { MAX_BANK_GOLD, type BankAccount, type Character } from 'shared'
import { DocumentNotFoundError } from '../repo/types.js'

/**
 * 은행 거래 서비스 — 캐릭터↔은행 gold 이동을 2-문서 원자적 트랜잭션으로 수행한다.
 *
 * 돈 무결성이 임무이므로 입금·출금은 반드시 all-or-nothing으로 커밋한다. 두 컬렉션
 * (characters·bankAccounts)에 걸친 갱신을 `session.withTransaction`으로 감싸, 부분 커밋
 * (한쪽만 반영)이 절대 발생하지 않게 한다. Convenient API인 withTransaction은 transient
 * transaction 에러·commit 재시도를 내장하므로 그대로 사용한다. 트랜잭션 콜백 내 단계는
 * 같은 세션에서 순차 실행한다 — 드라이버가 동일 세션의 병렬 작업(Promise.all)을 금지한다.
 *
 * 은행 쪽 잔액·상한 가드는 findOneAndUpdate의 조건부 필터로 구현한다(read-modify-write race
 * 없이 원자적 CAS). 은행 계좌는 이 경로가 유일한 writer라 DB 값이 기준이다. 필터에 매칭되는
 * 문서가 0건이면 결과가 null이며, 콜백에서 에러를 throw해 withTransaction이 트랜잭션을 abort하게
 * 한다(swallow 금지 → 부분 커밋 없음).
 *
 * 캐릭터 쪽은 DB CAS를 하지 않는다(스펙 D5·D10). 캐릭터 gold의 기준 상태는 라이브 메모리이고
 * DB는 write-behind로 최대 한 주기 늦으므로, 잔액 판정은 호출자(조정기)가 라이브에서 끝내고
 * 이 서비스는 호출자가 넘긴 공급 함수 `resolveCharacterGold()`의 값 — 트랜잭션 뒤 캐릭터 gold
 * 최종값 — 을 `updateOne({_id}, {$set:{gold}})`로 쓴다. 쓰는 필드는 `gold`뿐이며 나머지 필드는
 * 호출자의 재마킹이 영속한다. 공급 함수는 콜백 실행마다 호출하므로 withTransaction이 콜백을
 * 재시도하면 값을 다시 읽는다. 공급 함수의 throw는 그대로 abort로 전파된다.
 *
 * 이 서비스는 repo 계층(IRepository)의 Zod 경계 검증을 우회해 컬렉션에 직접 쓴다 — repo.updateById는
 * session·조건부 필터를 지원하지 않기 때문이다. 대신 같은 불변식을 인라인으로 강제한다: 은행 쪽은
 * `$gte:amt`가 비음수(음수 잔액 불가), `$lte:3억−amt`가 상한을 대신하고, 캐릭터 쪽은 공급 값이
 * 비음수 정수가 아니면 쓰기 전에 throw해 abort한다. 스키마 위반 write는 도달 불가능하다.
 *
 * 은행 쪽 필터는 owner(캐릭터 id)도 조건으로 건다(스펙 D8) — 다른 캐릭터 소유 계좌 id가
 * 넘어와도 매칭0이 되어 금화가 움직이지 않는다.
 *
 * 에러 구분의 한계(가드-CAS 본질): 은행 쪽 가드된 필터의 매칭0은 원인을 구분하지 못한다. 호출 경로가
 * 계좌를 먼저 보장하므로(D6) 매칭0은 값 위반(상한 초과·잔고 부족) 또는 owner 불일치다 — 입금은
 * BankCapExceededError로, 출금은 InsufficientFundsError로 표면화된다. 어느 경우든 돈은 이동하지 않고
 * 트랜잭션이 abort되므로 무결성 문제가 아닌 진단 정확도 한계다. 캐릭터 쪽은 가드 필터가 없으므로
 * 매칭0이 곧 문서 없음이며 입금·출금 모두 DocumentNotFoundError로 구분된다(캐릭터 잔액 부족은
 * 호출자가 라이브에서 판정한다).
 *
 * 반환값: 입출금은 커밋 뒤 은행 잔고 `{ bankGold }`를 돌려준다. 값은 콜백 마지막 실행의
 * `returnDocument:'after'` 문서 gold다(withTransaction이 콜백을 재시도하면 마지막 값). 커밋 결과
 * 판정용으로 majority read concern 잔고 조회 `readBankGold`를 둔다(D9).
 *
 * 불변식 6(은행 gold 상한 3억, 오라클 bank.c:314 유래): 입금은 value+amt ≤ 3억일 때만
 * 성공한다. MAX_BANK_GOLD 조건부 필터가 이를 원자적으로 강제한다.
 *
 * Open Q 3(character.gold 상한 보류): character 스키마는 min0-only(상한 없음)다. 출금
 * 크레딧은 character.gold에 상한을 부과하지 않는다 — 상한 정책이 확정되면 이 seam에
 * 대칭 가드를 추가한다.
 *
 * 쓰기 경로 조정 계약(이슈 #43 — 해소): 이 서비스는 gold를 Mongo 트랜잭션으로 직접 쓰고, 같은
 * characters 문서는 SaveEngine의 write-behind 경로(markDirty→주기 flush)로도 쓰인다. 두 경로를 조정
 * 없이 섞으면 커밋 뒤 도착한 stale 스냅샷 flush가 gold를 되돌린다.
 *
 * **직접 호출 금지: 은행 명령은 `BankGoldCoordinator`(bank/bankGoldCoordinator.ts)를 거쳐서만 이
 * 서비스를 호출한다.** 조정기가 다음을 한 흐름으로 묶는다.
 * - 키 fence(`SaveEngine.openFence`): 트랜잭션 동안 `characters:<id>`·`bankAccounts:<bid>`의
 *   write-behind write가 DB에 닿지 않는다 — 대기 마킹은 checkout에서 건너뛰어 보류하고, 이미 큐 경로에
 *   있는 옛 엔트리는 seq floor로 `superseded` 처리한다.
 * - 캐릭터 금화는 라이브가 판정하고(입금 예약 차감), 이 서비스는 공급 함수 값으로 `$set {gold}`만 한다.
 * - 커밋·abort 반영 재마킹과 fence 해제를 같은 동기 블록에서 한다 — 해제 뒤 첫 write가 최신 스냅샷이다.
 * - 재진입 hydrate는 fence 해제(`whenUnfenced`)를 기다린 뒤 저장소를 읽는다.
 *
 * `bankAccounts`는 이 트랜잭션이 유일한 writer다(write-behind 마킹 금지).
 */

// 불변식 6(은행 gold 상한 3억)의 단일 출처는 shared의 MAX_BANK_GOLD다 — 스키마 `.max()`와
// 아래 CAS 가드가 같은 상수를 공유해 상한이 분열하지 않는다. 로컬 재정의를 두지 않는다.

const CHARACTERS_COLLECTION = 'characters'
const BANK_ACCOUNTS_COLLECTION = 'bankAccounts'

/** 잔액·잔고 부족(조건부 필터가 매칭0)으로 거래가 불가능할 때 던진다. */
export class InsufficientFundsError extends Error {
  constructor(collection: string, id: string, amount: number) {
    super(`잔액이 부족하거나 대상이 없습니다: ${collection}/${id} (요청 ${amount})`)
    this.name = 'InsufficientFundsError'
  }
}

/** 입금이 은행 gold 상한(3억, 불변식 6)을 초과할 때 던진다. */
export class BankCapExceededError extends Error {
  constructor(id: string, amount: number) {
    super(`은행 잔고 상한(${MAX_BANK_GOLD})을 초과합니다: bankAccounts/${id} (입금 ${amount})`)
    this.name = 'BankCapExceededError'
  }
}

/**
 * amount가 양의 정수인지 검증한다. 아니면 트랜잭션 시작 전 throw.
 * 은행 금화 조정기(BankGoldCoordinator)가 재사용한다.
 */
export function assertPositiveIntAmount(amount: number): void {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error(`거래 금액은 양의 정수여야 합니다: ${amount}`)
  }
}

/**
 * id가 비어 있지 않은 문자열인지 검증한다. TypeScript 타입은 런타임에 소거되므로, characterId·
 * bankAccountId가 객체로 유입되면 findOneAndUpdate 필터의 `_id` 자리에서 Mongo 연산자 주입
 * (`{$ne:...}`, `{$gt:''}` 등)으로 임의 문서를 대상 삼아 gold를 이동시킬 수 있다. 이 서비스는
 * repo 계층의 Zod 경계를 우회하므로, money 이동 진입점에서 id 형태를 직접 강제한다(security.md).
 * 은행 금화 조정기(BankGoldCoordinator)가 재사용한다.
 */
export function assertDocumentId(value: string, label: string): void {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${label}는 비어 있지 않은 문자열이어야 합니다`)
  }
}

/** 공급 함수가 돌려준 캐릭터 gold 최종값이 비음수 정수인지 검증한다. 아니면 throw해 abort한다. */
function assertSuppliedGold(gold: number, characterId: string): void {
  if (!Number.isInteger(gold) || gold < 0) {
    throw new Error(
      `공급된 캐릭터 gold는 비음수 정수여야 합니다: ${CHARACTERS_COLLECTION}/${characterId} (${gold})`,
    )
  }
}

/**
 * withTransaction이 정상 반환했으면 콜백이 적어도 한 번 끝까지 돌아 은행 잔고가 채워졌다.
 * 비어 있으면 드라이버 계약 위반이므로 숨기지 않고 throw한다.
 */
function committedBankGold(bankGold: number | undefined, bankAccountId: string): number {
  if (bankGold === undefined) {
    throw new Error(`트랜잭션이 은행 잔고 없이 끝났습니다: ${BANK_ACCOUNTS_COLLECTION}/${bankAccountId}`)
  }
  return bankGold
}

export class BankTransactionService {
  // 생성자 주입: MongoClient(startSession용)와 Db. 전역 싱글턴을 조회하지 않는다.
  constructor(
    private readonly client: MongoClient,
    private readonly db: Db,
  ) {}

  private get characters(): Collection<Character> {
    return this.db.collection<Character>(CHARACTERS_COLLECTION)
  }

  private get bankAccounts(): Collection<BankAccount> {
    return this.db.collection<BankAccount>(BANK_ACCOUNTS_COLLECTION)
  }

  /**
   * 트랜잭션 안에서 캐릭터 gold를 공급 값으로 `$set`한다. 공급 함수는 호출마다(콜백 재시도 포함)
   * 다시 부른다. 값이 비음수 정수가 아니거나 문서가 없으면(matchedCount 0) throw → abort.
   */
  private async setCharacterGold(
    characterId: string,
    resolveCharacterGold: () => number,
    session: ClientSession,
  ): Promise<void> {
    const gold = resolveCharacterGold()
    assertSuppliedGold(gold, characterId)
    const result = await this.characters.updateOne(
      { _id: characterId },
      { $set: { gold } },
      { session },
    )
    if (result.matchedCount === 0) {
      throw new DocumentNotFoundError(CHARACTERS_COLLECTION, characterId)
    }
  }

  /**
   * 입금(캐릭터→은행). bankAccount.gold +amt와 character.gold = 공급 값을 한 트랜잭션에서 커밋한다.
   *
   * step1: bankAccount.gold ≤ 3억−amt 조건에서 가산(상한 초과이거나 문서가 없으면 매칭0 → BankCapExceededError).
   * step2: character.gold를 `resolveCharacterGold()`(트랜잭션 뒤 최종값, 예약 차감 반영)로 `$set`.
   *        공급 값 위반·공급 함수 throw·문서 없음(DocumentNotFoundError)이면 abort.
   * 어느 단계든 실패하면 콜백 throw → withTransaction abort(부분 커밋 없음).
   */
  async deposit(
    characterId: string,
    bankAccountId: string,
    amount: number,
    resolveCharacterGold: () => number,
  ): Promise<{ readonly bankGold: number }> {
    assertPositiveIntAmount(amount)
    assertDocumentId(characterId, 'characterId')
    assertDocumentId(bankAccountId, 'bankAccountId')

    // 콜백 마지막 실행의 은행 잔고 — 재시도 시 덮어쓴다.
    let bankGold: number | undefined
    const session = this.client.startSession()
    try {
      await session.withTransaction(async () => {
        const credited = await this.bankAccounts.findOneAndUpdate(
          { _id: bankAccountId, owner: characterId, gold: { $lte: MAX_BANK_GOLD - amount } },
          { $inc: { gold: amount } },
          { session, returnDocument: 'after' },
        )
        if (credited === null) {
          throw new BankCapExceededError(bankAccountId, amount)
        }
        bankGold = credited.gold

        await this.setCharacterGold(characterId, resolveCharacterGold, session)
      })
    } finally {
      await session.endSession()
    }
    return { bankGold: committedBankGold(bankGold, bankAccountId) }
  }

  /**
   * 출금(은행→캐릭터). bankAccount.gold −amt와 character.gold = 공급 값을 한 트랜잭션에서 커밋한다.
   *
   * step1: bankAccount.gold ≥ amt 조건에서 차감(부족하거나 문서가 없으면 매칭0 → InsufficientFundsError).
   * step2: character.gold를 `resolveCharacterGold()`(트랜잭션 뒤 최종값 = 기준 문서 gold + amt)로
   *        `$set`(상한 미부과, Open Q 3). 공급 값 위반·공급 함수 throw·문서 없음
   *        (DocumentNotFoundError, repo 계층 관례와 일관)이면 abort.
   */
  async withdraw(
    characterId: string,
    bankAccountId: string,
    amount: number,
    resolveCharacterGold: () => number,
  ): Promise<{ readonly bankGold: number }> {
    assertPositiveIntAmount(amount)
    assertDocumentId(characterId, 'characterId')
    assertDocumentId(bankAccountId, 'bankAccountId')

    // 콜백 마지막 실행의 은행 잔고 — 재시도 시 덮어쓴다.
    let bankGold: number | undefined
    const session = this.client.startSession()
    try {
      await session.withTransaction(async () => {
        const debited = await this.bankAccounts.findOneAndUpdate(
          { _id: bankAccountId, owner: characterId, gold: { $gte: amount } },
          { $inc: { gold: -amount } },
          { session, returnDocument: 'after' },
        )
        if (debited === null) {
          throw new InsufficientFundsError(BANK_ACCOUNTS_COLLECTION, bankAccountId, amount)
        }
        bankGold = debited.gold

        // character.gold 상한 미부과(Open Q 3) — 공급 값의 비음수 정수와 문서 존재만 확인한다.
        await this.setCharacterGold(characterId, resolveCharacterGold, session)
      })
    } finally {
      await session.endSession()
    }
    return { bankGold: committedBankGold(bankGold, bankAccountId) }
  }

  /**
   * 은행 잔고를 majority read concern으로 읽는다(커밋 결과 불확실 판정용, D9). 계좌가 없으면
   * DocumentNotFoundError. id 형태는 필터 주입을 막으려 먼저 검증한다.
   */
  async readBankGold(bankAccountId: string): Promise<number> {
    assertDocumentId(bankAccountId, 'bankAccountId')
    const account = await this.bankAccounts.findOne(
      { _id: bankAccountId },
      { readConcern: { level: 'majority' } },
    )
    if (account === null) {
      throw new DocumentNotFoundError(BANK_ACCOUNTS_COLLECTION, bankAccountId)
    }
    return account.gold
  }
}
