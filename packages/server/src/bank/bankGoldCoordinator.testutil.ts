import { vi } from 'vitest'
import type { Db } from 'mongodb'
import type { BankAccount, Character } from 'shared'
import type { MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { BankRepository } from '../repo/bankRepository.js'
import { WorldRepository } from '../repo/worldRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { NOOP_LOGGER } from '../save/logger.js'
import { SaveEngine } from '../save/saveEngine.js'
import type { FakeClock } from '../util/clock.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import {
  createMarkCharacterDirty,
  createRebaseCharacterSnapshotGold,
  type RawMarkDirty,
} from '../world/markCharacterDirty.js'
import { BankTransactionService } from './bankTransactionService.js'
import { BankGoldCoordinator } from './bankGoldCoordinator.js'

/**
 * BankGoldCoordinator 실제 MongoDB 하네스 공용 헬퍼 — test-only.
 *
 * 통합 테스트(`bankGoldCoordinator.integration.test.ts`)와 property 테스트
 * (`bankGoldCoordinator.property.test.ts`)가 저장소 초기화·조정기 조립·DB 원시 조회를 공유한다.
 * property seed 해석(`resolvePropertySeed`)은 vault property 테스트(`bankVault.property.test.ts`)도 쓴다.
 */

export const CHAR_ID = 'char-1'
export const BANK_ID = 'bank-1'

/**
 * 은행 property 테스트가 fast-check에 넘길 seed를 정한다(docs/specs/property-testing.md "CI 비-vacuity 카운터").
 *
 * 로컬 재현용 `FC_SEED`가 정수 문자열(`/^-?\d+$/`, 안전 정수)이면 그 값을 쓰고,
 * 정수 문자열이 아니면(미설정·빈 문자열 포함) 32비트 부호 있는 정수 범위의 무작위 seed를 만든다.
 */
export function resolvePropertySeed(
  raw: string | undefined = process.env.FC_SEED,
  random: () => number = Math.random,
): number {
  if (raw !== undefined && /^-?\d+$/.test(raw)) {
    const parsed = Number(raw)
    if (Number.isSafeInteger(parsed)) return parsed
  }
  return Math.floor(random() * 2 ** 32) - 2 ** 31
}

/** 즉시 resolve하는 backoff sleep(비결정적 타이밍 제거). */
export const immediate = (): Promise<void> => Promise.resolve()

/** 백그라운드 워커가 진행하도록 남은 microtask/macrotask를 비운다. */
export const barrier = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

export function makeBank(overrides: Partial<BankAccount> = {}): BankAccount {
  return {
    _id: BANK_ID,
    owner: CHAR_ID,
    gold: 1000,
    schemaVersion: 1,
    ...overrides,
  }
}

/** 하네스가 쓰는 실제 저장소와 트랜잭션 서비스 묶음. */
export interface BankCoordinatorRepos {
  readonly charRepo: CharacterRepository
  readonly bankRepo: BankRepository
  readonly worldRepo: WorldRepository
  readonly objectRepo: ObjectRepository
  readonly service: BankTransactionService
}

/** 실제 저장소를 만들고 인덱스를 초기화한다(파일당 1회, `beforeAll`에서 부른다). */
export async function initBankCoordinatorRepos(
  harness: MongoTestDb,
): Promise<BankCoordinatorRepos> {
  const { db, client } = harness
  const objectRepo = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
  const charRepo = new CharacterRepository(db, objectRepo)
  const bankRepo = new BankRepository(db, objectRepo)
  const worldRepo = new WorldRepository(db)
  await objectRepo.init()
  await charRepo.init()
  await bankRepo.init()
  return {
    charRepo,
    bankRepo,
    worldRepo,
    objectRepo,
    service: new BankTransactionService(client, db),
  }
}

/** 케이스(또는 property run)마다 하네스가 쓰는 컬렉션을 비운다. */
export async function clearBankCoordinatorCollections(db: Db): Promise<void> {
  await Promise.all([
    db.collection('characters').deleteMany({}),
    db.collection('bankAccounts').deleteMany({}),
    db.collection('objects').deleteMany({}),
  ])
}

/** 캐릭터(gold = charGold)·은행(gold = bankGold) 문서를 DB에 넣고 넣은 캐릭터 문서를 돌려준다. */
export async function seedBankCoordinatorDocs(
  db: Db,
  opts: { readonly charGold: number; readonly bankGold: number },
): Promise<Character> {
  const stored = makeCharacter({ _id: CHAR_ID, gold: opts.charGold })
  await Promise.all([
    db.collection<Character>('characters').insertOne(stored),
    db.collection<BankAccount>('bankAccounts').insertOne(makeBank({ gold: opts.bankGold })),
  ])
  return stored
}

/**
 * FakeClock(tick으로 flush 발사)과 즉시 sleep으로 결정적인 SaveEngine을 만들어 시작한다. 캐릭터 저장소는
 * 케이스별 래퍼(write 계수·gate)로 바꿀 수 있다.
 */
export function startBankCoordinatorEngine(
  repos: BankCoordinatorRepos,
  clock: FakeClock,
  charRepo: CharacterRepository = repos.charRepo,
): SaveEngine {
  const engine = new SaveEngine(
    charRepo,
    repos.bankRepo,
    repos.worldRepo,
    repos.objectRepo,
    NOOP_LOGGER,
    {
      clock,
      queueOptions: { sleep: immediate },
    },
  )
  engine.start()
  return engine
}

/** 실제 엔진 markDirty에 위임하는 원시 마킹 함수(조정기·세션 모사 마킹이 함께 쓴다). */
export function rawMarkDirty(engine: SaveEngine): RawMarkDirty {
  return (collection, id, snapshot) => {
    engine.markDirty(collection, id, snapshot)
  }
}

/** 조정기가 쓰는 트랜잭션 서비스 메서드(입출금 + 커밋 결과 판정용 잔고 조회). */
export type CoordinatorTransactions = Pick<
  BankTransactionService,
  'deposit' | 'withdraw' | 'readBankGold'
>

/**
 * 실제 엔진의 markDirty·openFence·peekPending에 연결한 조정기를 조립한다. 재조회 대기(`wait`)는 기본이
 * 즉시 끝난다(비결정적 타이밍 제거).
 */
export function makeBankGoldCoordinator(opts: {
  readonly engine: SaveEngine
  readonly registry: LiveCharacterRegistry
  readonly transactions: CoordinatorTransactions
  readonly wait?: (ms: number) => Promise<void>
}): BankGoldCoordinator {
  const { engine, registry, transactions, wait = immediate } = opts
  const raw = rawMarkDirty(engine)
  return new BankGoldCoordinator({
    liveRegistry: registry,
    fence: { openFence: (keys) => engine.openFence(keys) },
    peekPendingCharacter: (id) => engine.peekPending('characters', id),
    markCharacterDirty: createMarkCharacterDirty(raw),
    rebaseCharacterSnapshotGold: createRebaseCharacterSnapshotGold(raw, NOOP_LOGGER),
    transactions,
    logger: NOOP_LOGGER,
    wait,
  })
}

/** 실제 DB의 (캐릭터, 은행) 문서를 원시 조회한다. */
export async function readBankCoordinatorDb(
  db: Db,
): Promise<{ char: Character; bank: BankAccount }> {
  const [char, bank] = await Promise.all([
    db.collection<Character>('characters').findOne({ _id: CHAR_ID }),
    db.collection<BankAccount>('bankAccounts').findOne({ _id: BANK_ID }),
  ])
  if (char === null || bank === null) throw new Error('시드 문서가 없습니다')
  return { char, bank }
}
