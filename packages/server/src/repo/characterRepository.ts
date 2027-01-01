import type { Collection, Db, Filter } from 'mongodb'
import { z } from 'zod'
import { characterSchema, type Character, type ObjectInstance } from 'shared'
import { foldAscii } from '../util/foldAscii.js'
import { DocumentNotFoundError, DuplicateCharacterNameError, type IRepository } from './types.js'
import { characterPatchSchema } from './characterSchemas.js'
import { READ_TIMEOUT_MS, SINGLE_BATCH_SIZE, readLimit } from './readLimit.js'

// 검증 스키마의 기준은 의존 0 모듈 `characterSchemas.ts`다(계층 역전 회피 — 그 파일 주석 참조).
// 저장소를 통해 쓰던 기존 import 경로를 깨지 않도록 여기서 재-export한다.
export { characterPatchSchema } from './characterSchemas.js'
import type { ObjectRepository } from './objectRepository.js'
import {
  backfillCharacterV2,
  backfillCharacterV3,
  backfillCharacterV4,
  backfillCharacterV5,
  backfillCharacterV6,
  backfillCharacterV7,
  backfillCharacterV8,
} from './characterBackfill.js'

const COLLECTION_NAME = 'characters'

/** MongoDB 중복 키 오류 코드(unique 인덱스 위반). */
const DUPLICATE_KEY_CODE = 11000

/** 조회가 `name_ci` 인덱스를 타려면 인덱스와 콜레이션이 같아야 한다. */
const NAME_CI_COLLATION = { locale: 'en', strength: 2 } as const

/**
 * 저장 문서 — `nameKey`는 접은 이름이며 유일성 판정에만 쓴다. 이 필드가 생기기 전에 만든 문서에는 없고,
 * 채워 넣지도 않는다(이미 겹친 이름 중 누가 키를 가질지 정할 수 없다).
 */
type StoredCharacter = Character & { nameKey?: string }

/** 이름 때문에 난 중복 키 오류인지 — `_id` 중복은 이름 문제가 아니므로 제외한다. */
function isDuplicateNameError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { code, keyPattern } = error as { code?: unknown; keyPattern?: unknown }
  if (code !== DUPLICATE_KEY_CODE || typeof keyPattern !== 'object' || keyPattern === null) {
    return false
  }
  return 'name' in keyPattern || 'nameKey' in keyPattern
}

const compareCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** 사용자정보 조회 프로필의 경계 스키마 — 아래 조회의 프로젝션과 같은 키를 고른다. */
const FINGER_PROFILE_KEYS = {
  _id: true,
  name: true,
  class: true,
  race: true,
  lastSeenAtMs: true,
  lastSeenTick: true,
} as const
const fingerProfileSchema = characterSchema.pick(FINGER_PROFILE_KEYS)

/** 캐릭터에서 계정을 찾는 조회의 경계 스키마 — 아래 조회의 프로젝션과 같은 키를 고른다. */
const ACCOUNT_REF_KEYS = { _id: true, name: true, accountId: true } as const
const accountRefSchema = characterSchema.pick(ACCOUNT_REF_KEYS)

/** 패거리 명부 한 줄의 경계 스키마 — 아래 조회의 프로젝션과 같은 키를 고른다. */
const ROSTER_ENTRY_KEYS = { _id: true, name: true, class: true } as const
const rosterEntrySchema = characterSchema.pick(ROSTER_ENTRY_KEYS)

/**
 * 캐릭터 영속 저장소.
 *
 * Character의 `_id`(문자열)를 Mongo `_id`로 그대로 매핑한다. 인벤토리는 캐릭터 문서에
 * 권한 배열로 저장하지 않고, ObjectRepository.findByOwner({type:'character'})로 역참조해
 * 파생한다(hydrateInventory) — 단일 소유권의 출처는 object.owner다.
 *
 * 경계 검증: 저장(insert) 직전과 조회(findById) 직후 characterSchema.parse로 검증한다.
 *
 * 인덱스 수명주기는 이 저장소가 담당한다 — init()이 name unique 인덱스를 보장한다
 * (원본 FS 초성 샤딩을 대체하는 이름 유일성 제약).
 */
export class CharacterRepository implements IRepository<Character> {
  // 생성자 주입: Db와 ObjectRepository(인벤토리 hydration용)를 외부에서 주입받는다.
  constructor(
    private readonly db: Db,
    private readonly objects: ObjectRepository,
    /** 조회에만 건다. 운영자가 돌리는 전체 훑기 `listNameOverlaps`와 쓰기에는 걸지 않는다. */
    private readonly readTimeoutMs: number = READ_TIMEOUT_MS,
  ) {}

  private get collection(): Collection<StoredCharacter> {
    return this.db.collection<StoredCharacter>(COLLECTION_NAME)
  }

  /**
   * name unique 인덱스와 accountId 인덱스를 보장한다. createIndex는 멱등이라 반복 호출해도 안전하다.
   * accountId 인덱스는 계정별 캐릭터 조회(findByAccount)를 위한 것이며 유일 제약이 아니다
   * (한 계정이 여러 캐릭터를 소유한다).
   *
   * nameKey 인덱스는 부분 인덱스라 키 없는 기존 문서끼리 이름이 겹쳐 있어도 생성이 실패하지 않는다.
   * name_ci는 그 기존 문서를 찾는 조회용이라 유일 제약이 아니다.
   */
  async init(): Promise<void> {
    await this.collection.createIndex({ name: 1 }, { unique: true })
    await this.collection.createIndex({ accountId: 1 })
    await this.collection.createIndex(
      { nameKey: 1 },
      { unique: true, partialFilterExpression: { nameKey: { $exists: true } } },
    )
    await this.collection.createIndex(
      { name: 1 },
      { name: 'name_ci', collation: NAME_CI_COLLATION },
    )
  }

  /**
   * 조회 경로 공통 경계 게이트 — raw 문서를 backfill 합성 체인(V8∘V7∘V6∘V5∘V4∘V3∘V2)으로 올린 뒤 strict parse한다.
   *
   * 이 게이트가 담당하는 불변식은 하나다: **backfill은 parse에 선행한다**. strict parse가
   * hpCurrent/mpCurrent/level/experience/spells/realm/alignment/dailyUses 없는 구버전 문서를 거부하므로, 신규 조회
   * 쿼리가 backfill을 누락한 채 구버전 문서를 파싱해 런타임 거부되는 사고를 두 load 경로가 공유하는
   * 이 단일 구조로 차단한다.
   *
   * 스텝별 책임(어느 버전이 무엇을 시딩하는지)은 `characterBackfill.ts` 모듈 헤더가 기준이다 —
   * 여기서 다시 옮겨 적으면 버전이 오를 때마다 두 설명이 어긋난다.
   *
   * 저장 전용 nameKey는 strict 스키마에 없으므로 체인에 넣기 전에 뺀다.
   */
  private parseCharacterDoc(stored: Record<string, unknown>): Character {
    const { nameKey: _nameKey, ...doc } = stored
    return characterSchema.parse(
      backfillCharacterV8(
        backfillCharacterV7(
          backfillCharacterV6(
            backfillCharacterV5(backfillCharacterV4(backfillCharacterV3(backfillCharacterV2(doc)))),
          ),
        ),
      ),
    )
  }

  async findById(id: string): Promise<Character | null> {
    const doc = await this.collection.findOne(
      { _id: id } as Filter<Character>,
      readLimit(this.readTimeoutMs),
    )
    if (doc === null) return null
    return this.parseCharacterDoc(doc)
  }

  /**
   * 계정별 캐릭터 조회 — accountId FK로 소유 계정의 캐릭터 목록을 파생한다.
   * status='deleted'(무덤) 캐릭터는 제외한다 — 삭제된 캐릭터로 재로그인을 차단하는 불변식.
   * 조회 직후 parseCharacterDoc으로 경계 검증한다(findById와 동일 정책).
   */
  async findByAccount(accountId: string): Promise<Character[]> {
    const docs = await this.collection
      .find({ accountId, status: { $ne: 'deleted' } } as Filter<Character>, {
        batchSize: SINGLE_BATCH_SIZE,
        ...readLimit(this.readTimeoutMs),
      })
      .toArray()
    return docs.map((doc) => this.parseCharacterDoc(doc))
  }

  /** 계정의 살아 있는 캐릭터 수. findByAccount가 돌려주는 것과 같은 조건으로 세며, 문서는 받아 오지 않는다. */
  async countByAccount(accountId: string): Promise<number> {
    return this.collection.countDocuments(
      { accountId, status: { $ne: 'deleted' } },
      readLimit(this.readTimeoutMs),
    )
  }

  /**
   * 우편·메모 받는 사람 찾기 — 삭제되지 않은 캐릭터를 이름 정확 일치로 찾아 `{ _id, name }`만 돌려준다.
   * 원본은 이름을 소문자화한 뒤 첫 글자를 `up(str[1][0])`으로 올리고 그 이름 파일이 있는지 봤다
   * (`post.c:49-56`). 포트 생성은 대소문자를 고치지 않으므로(OQ1) 후보 [첫 ASCII 대문자화, 원문,
   * ASCII 소문자화]를 앞 순위로 고른다. 첫 글자 밖 대문자가 든 이름(`KIM`)은 소문자 입력으로 못
   * 찾는다(알려진 차이). 후보는 서버가 만든 문자열이고 기존 name unique 인덱스를 쓴다.
   */
  async findActiveByName(name: string): Promise<{ _id: string; name: string } | null> {
    const hit = await this.findByNameCandidates(name, { _id: true, name: true })
    return hit === null ? null : { _id: hit._id, name: hit.name }
  }

  /** 사용자정보 조회 프로필 — 이름 규칙은 findActiveByName과 같다. 저장에 없는 선택 키는 만들지 않는다. */
  async findFingerProfileByName(name: string): Promise<z.infer<typeof fingerProfileSchema> | null> {
    const hit = await this.findByNameCandidates(name, FINGER_PROFILE_KEYS)
    return hit === null ? null : fingerProfileSchema.parse(hit)
  }

  /**
   * 캐릭터가 속한 계정을 찾는 조회 — 이름 규칙은 findActiveByName과 같다. 살아 있는 캐릭터가 없으면 지운 캐릭터에서
   * 찾는다. 캐릭터를 지워 계정 제한을 피하지 못하게 하려는 것이라 관리 명령과 운영 도구만 쓴다.
   */
  async findAccountRefByName(name: string): Promise<z.infer<typeof accountRefSchema> | null> {
    const hit =
      (await this.findByNameCandidates(name, ACCOUNT_REF_KEYS)) ??
      (await this.findByNameCandidates(name, ACCOUNT_REF_KEYS, 'deleted'))
    return hit === null ? null : accountRefSchema.parse(hit)
  }

  /**
   * 패거리 명부용 일괄 조회 — 삭제되지 않은 캐릭터만 싣고 없는 id는 빠진다. 돌려주는 순서는 약속하지 않는다.
   * 세 필드는 첫 스키마부터 있어 backfill을 거치지 않는다.
   */
  async findActiveRosterEntries(
    ids: readonly string[],
  ): Promise<z.infer<typeof rosterEntrySchema>[]> {
    if (ids.length === 0) return []
    const docs = await this.collection
      .find({ _id: { $in: ids }, status: { $ne: 'deleted' } } as Filter<Character>, {
        projection: ROSTER_ENTRY_KEYS,
        batchSize: SINGLE_BATCH_SIZE,
        ...readLimit(this.readTimeoutMs),
      })
      .toArray()
    return docs.map((doc) => rosterEntrySchema.parse(doc))
  }

  /**
   * 이름 후보 중 앞 순위로 맞는 문서(후보 규칙은 findActiveByName 주석 참조). `status`를 주지 않으면 삭제되지 않은
   * 문서만 본다. 후보가 많아야 셋이고 name이 유일해 묶음 크기를 정하지 않아도 한 번의 응답으로 끝난다.
   */
  private async findByNameCandidates(
    name: string,
    projection: Readonly<Record<string, true>>,
    status: 'deleted' | { readonly $ne: 'deleted' } = { $ne: 'deleted' },
  ) {
    const raw = z.string().min(1).parse(name)
    const lower = raw.replace(/[A-Z]/g, (ch) => ch.toLowerCase())
    const upFirst = lower.replace(/^[a-z]/, (ch) => ch.toUpperCase())
    const candidates = [...new Set([upFirst, raw, lower])]
    const docs = await this.collection
      .find({ name: { $in: candidates }, status } as Filter<Character>, {
        projection,
        ...readLimit(this.readTimeoutMs),
      })
      .toArray()
    for (const candidate of candidates) {
      const hit = docs.find((doc) => doc.name === candidate)
      if (hit !== undefined) return hit
    }
    return null
  }

  /**
   * 접은 이름이 같은 캐릭터가 있는지(삭제된 캐릭터 포함). 미리 알리는 용도이고 최종 판정은 insert가 한다.
   * 조회 둘이 제한 하나를 함께 쓴다.
   */
  async isNameTaken(name: string): Promise<boolean> {
    const limit = readLimit(this.readTimeoutMs)
    const keyed = await this.collection.findOne(
      { nameKey: foldAscii(name) },
      { projection: { _id: 1 }, ...limit },
    )
    return keyed !== null || (await this.hasLegacyName(name, limit))
  }

  /**
   * nameKey 없는 기존 문서 중 접은 이름이 같은 것이 있는지. 콜레이션은 전각 문자처럼 ASCII 밖의 차이도
   * 접으므로 후보를 foldAscii로 다시 비교한다.
   */
  private async hasLegacyName(name: string, limit: ReturnType<typeof readLimit>): Promise<boolean> {
    const wanted = foldAscii(name)
    const candidates = await this.collection
      .find(
        { name, nameKey: { $exists: false } },
        { projection: { name: 1 }, collation: NAME_CI_COLLATION, ...limit },
      )
      .toArray()
    return candidates.some((candidate) => foldAscii(candidate.name) === wanted)
  }

  /** 접은 이름이 같은 캐릭터 묶음(삭제 포함). 접은 이름, 이름, `_id` 순의 코드 유닛 오름차순이다. */
  async listNameOverlaps() {
    const docs = await this.collection
      .find()
      .project<Pick<Character, '_id' | 'name'> & { status?: string }>({ name: 1, status: 1 })
      .toArray()
    const groups = new Map<string, typeof docs>()
    for (const doc of docs) {
      const folded = foldAscii(doc.name)
      groups.set(folded, [...(groups.get(folded) ?? []), doc])
    }
    return [...groups]
      .filter(([, characters]) => characters.length > 1)
      .sort(([a], [b]) => compareCodeUnits(a, b))
      .map(([folded, characters]) => ({
        folded,
        characters: characters.sort(
          (a, b) => compareCodeUnits(a.name, b.name) || compareCodeUnits(a._id, b._id),
        ),
      }))
  }

  /**
   * 접은 이름이 같은 캐릭터가 있으면 DuplicateCharacterNameError를 던진다. 조회와 삽입 사이의 경합은
   * nameKey 인덱스가 막는다 — 키 없는 문서는 새로 생기지 않으므로 조회 결과가 그 사이에 바뀌지 않는다.
   */
  async insert(doc: Character): Promise<void> {
    const validated = characterSchema.parse(doc)
    if (await this.hasLegacyName(validated.name, readLimit(this.readTimeoutMs))) {
      throw new DuplicateCharacterNameError(validated.name)
    }
    try {
      await this.collection.insertOne({ ...validated, nameKey: foldAscii(validated.name) })
    } catch (error) {
      if (isDuplicateNameError(error)) throw new DuplicateCharacterNameError(validated.name)
      throw error
    }
  }

  /**
   * 없을 때만 삽입 — 부팅 시 멱등 시딩 용도다. 같은 `_id` 문서가 이미 있으면 기존 문서는 바꾸지 않는다.
   * 새로 삽입했으면 true, 기존 문서가 있어 건너뛰었으면 false를 반환한다.
   * 다른 `_id`가 같은 name이나 nameKey를 가지면 E11000을 잡지 않고 전파해 호출자(부팅)를 실패시킨다.
   */
  async insertIfAbsent(doc: Character): Promise<boolean> {
    const validated = characterSchema.parse(doc)
    const { _id, ...rest } = validated
    const result = await this.collection.updateOne(
      { _id },
      { $setOnInsert: { ...rest, nameKey: foldAscii(rest.name) } },
      { upsert: true },
    )
    return result.upsertedCount === 1
  }

  async updateById(id: string, patch: Partial<Omit<Character, '_id'>>): Promise<void> {
    const validated = characterPatchSchema.parse(patch)
    // matchedCount로 판정 — 멱등 갱신(matched=1, modified=0)은 성공, 0건 매칭은 fail-loud.
    const result = await this.collection.updateOne({ _id: id }, { $set: validated })
    if (result.matchedCount === 0) throw new DocumentNotFoundError(COLLECTION_NAME, id)
  }

  async deleteById(id: string): Promise<void> {
    const result = await this.collection.deleteOne({ _id: id })
    if (result.deletedCount === 0) throw new DocumentNotFoundError(COLLECTION_NAME, id)
  }

  /**
   * 소프트 삭제(자살/suicide) — 문서를 물리적으로 지우지 않고 무덤 상태로 표시한다.
   *
   * status='deleted' + deletedAt 세팅만 하고 문서는 보존한다. findByAccount가 status!=='deleted'로
   * 필터하므로 삭제 캐릭터로의 재로그인이 막히고(원작 SUICD 플래그 대체), findById는 여전히 문서를
   * 돌려줘 감사·복원 여지를 남긴다(하드 삭제와의 차이). 원작 command5.c suicide의 `system("mv")`
   * 무덤 이동 셸은 재현하지 않는다(주입 표면 제거). updateById를 재사용하므로 0건 매칭 시
   * DocumentNotFoundError로 fail-loud한다(존재하지 않는 캐릭터 삭제는 조용히 삼키지 않는다).
   */
  async softDelete(id: string): Promise<void> {
    await this.updateById(id, { status: 'deleted', deletedAt: new Date() })
  }

  /**
   * 캐릭터 인벤토리 뷰 — object.owner={type:'character', id}를 역참조해 소유 아이템을 파생한다.
   * 캐릭터 문서에 권한 배열을 두지 않는 단일 소유권 모델의 조회 경로다.
   */
  async hydrateInventory(characterId: string): Promise<ObjectInstance[]> {
    return this.objects.findByOwner({ type: 'character', id: characterId })
  }
}
