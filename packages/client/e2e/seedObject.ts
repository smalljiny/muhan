import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { ObjectInstance } from 'shared'

import { runCompose } from './stackReset'

// e2e 출발 상태에 시드 캐릭터 소지품을 하나 심는다 — compose mongo의 objects 컬렉션에 v2 소유 문서를 직접 넣는다.
//
// 시드 캐릭터(dev-char-1)는 아이템 없이 만들어지고, 바닥 물약은 시작 방에서 멀거나(13칸 이상) 숨김·잠긴 문 뒤라
// 걸어서 줍는 경로가 결정적이지 않다. 진입(liveCharacterEntry)이 저장소에서 소지품을 1회 읽으므로, 스택 재생성
// (stackReset.ts) 뒤·캐릭터 선택 전에 문서를 넣으면 진입 스냅샷에 실린다.
//
// 문서 속성은 월드 데이터 objects.json 템플릿을 그대로 읽고 소유 필드만 덮는다 — 데이터가 바뀌어도 사본이 갈라지지
// 않는다. shared 런타임은 dist 빌드가 필요해(CI e2e job은 shared를 빌드하지 않는다) 타입만 가져오고, 템플릿 모양은
// 아래 가드가 확인한다. 값 제약(flags hex 등)이 어긋나면 진입 시 저장소 읽기 검증이 실패해 스펙이 ready에서 멈춘다.
//
// 삽입 스크립트의 문서는 저장소 데이터와 고정 상수를 JSON으로 직렬화한 것이라 외부 입력 보간이 없다.

/** 저장소 루트 월드 오브젝트 템플릿 — 이 파일(packages/client/e2e) 기준 세 단계 위. */
const OBJECTS_FILE = fileURLToPath(new URL('../../../data/world/objects.json', import.meta.url))
/** docker-compose.yml server 환경의 MONGODB_DB_NAME. */
const DB_NAME = 'muhan_db_dev'
const SEED_TIMEOUT_MS = 30_000

type OwnershipField =
  '_id' | 'owner' | 'slot' | 'equipped' | 'objnum' | 'schemaVersion' | 'contains'
type TemplateRecord = Omit<ObjectInstance, OwnershipField> & { id: number }

const NUMBER_FIELDS = [
  'id',
  'type',
  'value',
  'weight',
  'adjustment',
  'shotsmax',
  'shotscur',
  'ndice',
  'sdice',
  'pdice',
  'armor',
  'wearflag',
  'magicpower',
  'magicrealm',
  'special',
  'questnum',
] as const
const STRING_FIELDS = ['name', 'description', 'flags', 'use_output'] as const

function isTemplateRecord(value: unknown): value is TemplateRecord {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    NUMBER_FIELDS.every((key) => typeof record[key] === 'number') &&
    STRING_FIELDS.every((key) => typeof record[key] === 'string') &&
    Array.isArray(record.keys) &&
    record.keys.every((key) => typeof key === 'string')
  )
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value)
}

function loadTemplate(objnum: number): TemplateRecord {
  const raw: unknown = JSON.parse(readFileSync(OBJECTS_FILE, 'utf8'))
  const entries: readonly unknown[] = isUnknownArray(raw) ? raw : []
  const found = entries.filter(isTemplateRecord).find((entry) => entry.id === objnum)
  if (found === undefined) throw new Error(`objects.json에 템플릿 ${objnum}번이 없다`)
  return found
}

/** 템플릿 objnum 속성 그대로에 소유 필드(미착용 소지품)만 덮은 v2 문서. */
export function ownedFromTemplate(
  objnum: number,
  objectId: string,
  characterId: string,
): ObjectInstance {
  const { id: _templateId, ...properties } = loadTemplate(objnum)
  return {
    ...properties,
    _id: objectId,
    owner: { type: 'character', id: characterId },
    slot: null,
    equipped: false,
    objnum,
    schemaVersion: 2,
    contains: [],
  }
}

/** 시드 캐릭터 소유 소지품 문서를 objects 컬렉션에 넣는다. */
export function seedCarriedObject(doc: ObjectInstance): void {
  const script = `db.objects.insertOne(${JSON.stringify(doc)})`
  runCompose(
    ['exec', '-T', 'mongo', 'mongosh', DB_NAME, '--quiet', '--eval', script],
    SEED_TIMEOUT_MS,
  )
}
