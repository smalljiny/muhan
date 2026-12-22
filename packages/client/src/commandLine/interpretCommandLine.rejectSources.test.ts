// 입력란 거부 문구 가드(monster-talk-cast 스펙 D15) — 해석기가 `reject()`에 넘기는 문구 출처가 모두
// interpretCommandLine.property.test.ts의 허용 집합에 들었는지 원문 대조로 확인한다. 새 해석기의 거부 문구 표가
// 허용 집합에서 빠지면 임의 입력이 드물게 뽑는 property 실패를 기다리지 않고 여기서 늘 드러난다.
// 한계: 한 인자에 표 이름과 문자열이 섞이면(`조건 ? 표.항목 : '문구'`) 문자열은 보지 못한다.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// jsdom 환경의 URL은 fs가 받지 않아 경로 문자열로 다룬다.
const SOURCE_DIR = import.meta.dirname
const PROPERTY_TEST = 'interpretCommandLine.property.test.ts'
const SOURCE_NAME = /\b[A-Z][A-Z0-9_]*(?:_LOCAL_REJECT|_TEXT)\b/g
/** 거부 전용 표 — `reject()` 인자가 아니라 동사 명세에만 적혀도 거부 문구다. */
const LOCAL_REJECT_TABLE = /\b[A-Z][A-Z0-9_]*_LOCAL_REJECT\b/g
/** 표 없이 내보낸 문구 상수(`APPRAISE_NOT_CARRIED`). */
const EXPORTED_MESSAGE = /(?<=^export const )[A-Z][A-Z0-9_]*(?= =\s*')/gm
/** 공유 문구 표는 거부 아닌 문구도 담으므로 쓰는 항목까지 본다(`ALIAS_TEXT.notFound`). */
const SHARED_TEXT_MEMBER = /\b[A-Z][A-Z0-9_]*_TEXT\.\w+/g
const COMMENT = /\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm

/** 인자에 문구 표 이름이 없는 `reject()` 호출. 여기 없는 간접 호출이 생기면 실패해 출처를 확인하게 한다. */
const INDIRECT_ARGS: Readonly<Record<string, readonly string[]>> = {
  'interpretBankCommand.ts': ['messages.tooMuch', 'messages.usage'],
  'interpretChatCommand.ts': ['emptyMessage'],
  'interpretDoorCommand.ts': ['spec.exitNotFound', 'spec.keyNotFound'],
  'interpretEquipCommand.ts': ['spec.notFound(name)', 'spec.nothing'],
  'interpretInfoCommand.ts': ['spec.notFound'],
  'interpretItemCommand.ts': ['spec.containerMissing', 'spec.itemMissing'],
  'interpretItemUseCommand.ts': ['spec.notFound'],
  'interpretMeleeSkillCommand.ts': ['texts.missingTarget', 'texts.targetNotFound'],
  'interpretTurnCooldownSkillCommand.ts': ['TARGET_NOT_FOUND'],
}
/** `TARGET_NOT_FOUND`는 export하지 않아 property 테스트가 문구를 그대로 적는다. */
const PRIVATE_MESSAGE = "TARGET_NOT_FOUND = '그런 괴물은 존재하지 않습니다.'"

/** 주석을 뺀 원문 — 주석 속 이름이나 `reject()`를 코드로 세지 않는다. */
function readSource(file: string): string {
  return readFileSync(join(SOURCE_DIR, file), 'utf8').replace(COMMENT, '')
}

/** 원문의 `reject(…)` 호출 인자들 — 괄호 짝을 세어 여러 줄·중첩 호출도 통째로 뽑는다. */
function rejectArgsOf(source: string): string[] {
  return [...source.matchAll(/\breject\(/g)].map((match) => {
    const start = match.index + match[0].length
    let depth = 1
    let end = start
    while (depth > 0 && end < source.length) {
      if (source[end] === '(') depth++
      if (source[end] === ')') depth--
      end++
    }
    return source
      .slice(start, end - 1)
      .trim()
      .replace(/,$/, '')
  })
}

function namesIn(texts: readonly string[], pattern: RegExp): string[] {
  return texts.flatMap((text) => text.match(pattern) ?? [])
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort()
}

const interpreterFiles = readdirSync(SOURCE_DIR).filter(
  (file) => /^interpret.*\.ts$/.test(file) && !file.includes('.test'),
)
const sources = interpreterFiles.map(readSource)
const argsByFile = new Map(
  interpreterFiles.map((file) => [file, rejectArgsOf(readSource(file))] as const),
)
const allArgs = [...argsByFile.values()].flat()
const constants = [...namesIn(sources, LOCAL_REJECT_TABLE), ...namesIn(sources, EXPORTED_MESSAGE)]

const IMPORT_STATEMENT = /^import\s[^']*'[^']*'$/gm
const propertySource = readSource(PROPERTY_TEST)
const importedNames = new Set(
  namesIn(propertySource.match(IMPORT_STATEMENT) ?? [], /\b[A-Z][A-Z0-9_]*\b/g),
)
const propertyBody = propertySource.replace(IMPORT_STATEMENT, '')

describe('입력란 거부 문구 출처 가드', () => {
  it('해석기 원문에서 거부 호출을 찾고, 거부 결과는 reject()로만 만든다', () => {
    expect(allArgs.length).toBeGreaterThan(50)
    const literalRejects = interpreterFiles.filter((file) =>
      /kind:\s*'reject'/.test(readSource(file)),
    )
    expect(literalRejects).toEqual([])
  })

  it('간접 거부 대응표가 실제 원문과 정확히 맞는다', () => {
    const indirectArgs = [...argsByFile]
      .map(([file, args]) => [file, args.filter((arg) => arg.search(SOURCE_NAME) < 0)] as const)
      .filter(([, args]) => args.length > 0)
      .map(([file, args]) => [file, sortedUnique(args)])
    expect(Object.fromEntries(indirectArgs)).toEqual(INDIRECT_ARGS)
  })

  it('property 테스트가 모든 거부 문구 출처를 import한다', () => {
    const required = sortedUnique([...namesIn(allArgs, SOURCE_NAME), ...constants])
    expect(required.filter((name) => !importedNames.has(name))).toEqual([])
  })

  it('property 테스트가 표·공유 문구 항목·비공개 문구를 허용 집합에서 쓴다', () => {
    const required = sortedUnique([...constants, ...namesIn(allArgs, SHARED_TEXT_MEMBER)])
    const unused = required.filter((name) => !new RegExp(`\\b${name}\\b`).test(propertyBody))
    expect(unused).toEqual([])
    const [, message = ''] = PRIVATE_MESSAGE.split(' = ')
    expect(readSource('interpretTurnCooldownSkillCommand.ts')).toContain(PRIVATE_MESSAGE)
    expect(propertyBody).toContain(message)
  })
})
