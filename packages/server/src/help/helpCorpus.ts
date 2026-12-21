/**
 * 도움말 자원 로더 (D13).
 *
 * `data/help/help.json`(변환기가 만든 UTF-8 자원)을 엄격한 zod 경계 스키마로 검증해 읽는다.
 * 기동 경로에서 읽지 않고, 첫 요청 때 `defaultHelpCorpus()`가 한 번 읽어 성공한 결과만 보관한다.
 * 실패는 보관하지 않고 throw를 호출자에게 넘긴다(호출자가 internal 오류와 로그를 맡는다).
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { HELP_LINES_MAX, HELP_LINE_LENGTH_MAX } from 'shared/protocol'

const HERE = dirname(fileURLToPath(import.meta.url))
/** 모듈 위치 기준 저장소 루트의 도움말 자원. src·tsx·dist 실행 모두 같은 깊이라 같은 경로다. */
export const DEFAULT_HELP_PATH = resolve(HERE, '../../../../data/help/help.json')

const helpLines = z.array(z.string().max(HELP_LINE_LENGTH_MAX)).max(HELP_LINES_MAX)
const docKey = z.string().regex(/^[0-9]+$/)

const helpCorpusSchema = z
  .object({
    generatedFrom: z.string(),
    encoding: z.string(),
    welcome: helpLines,
    index: helpLines,
    spells: helpLines,
    policy: helpLines,
    commands: z.record(docKey, helpLines),
    spellDocs: z.record(docKey, helpLines),
  })
  .strict()

export type HelpCorpus = z.infer<typeof helpCorpusSchema>

/** 도움말 자원을 읽어 검증한다. 파일 없음·JSON 오류·스키마 위반은 throw한다. */
export function loadHelpCorpus(path: string = DEFAULT_HELP_PATH): HelpCorpus {
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
  return helpCorpusSchema.parse(raw)
}

let cached: HelpCorpus | undefined

/** 첫 호출 때 기본 자원을 읽고, 성공한 결과만 보관해 이후 같은 객체를 돌려준다. */
export function defaultHelpCorpus(): HelpCorpus {
  if (cached === undefined) cached = loadHelpCorpus()
  return cached
}
