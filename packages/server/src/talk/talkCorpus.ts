/**
 * 몬스터 키워드 대화 자원 로더와 몬스터 매칭(monster-keyword-talk §3.4).
 *
 * `data/talk/talk.json`(변환기가 만든 UTF-8 자원)을 경계 스키마로 검증해 읽는다. 서버 조립 때 한 번
 * 읽고, 실패는 throw로 넘겨 잘못된 자원을 기동 때 드러낸다(D6).
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { talkCorpusSchema, type CreatureInstance, type TalkEntry } from 'shared'

const HERE = dirname(fileURLToPath(import.meta.url))
/** 모듈 위치 기준 저장소 루트의 대화 자원. src·tsx·dist 실행 모두 같은 깊이라 같은 경로다. */
const DEFAULT_TALK_PATH = resolve(HERE, '../../../../data/talk/talk.json')

/** 원본 대화 파일 이름 → 파일 안 순서의 항목 목록. */
export type TalkEntriesByFile = ReadonlyMap<string, readonly TalkEntry[]>

type TalkSubject = Pick<CreatureInstance, 'name' | 'level'>

/** 대화 자원을 읽어 검증한다. 파일 없음·JSON 오류·스키마 위반은 throw한다. */
export function loadTalkCorpus(path: string = DEFAULT_TALK_PATH): TalkEntriesByFile {
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
  return new Map(Object.entries(talkCorpusSchema.parse(raw).files))
}

/** 몬스터의 대화 파일 이름 — 원본 `load_crt_tlk`의 `sprintf("%s-%d")`(이름의 공백은 `_`). */
export function talkFileKey(creature: TalkSubject): string {
  return `${creature.name.replaceAll(' ', '_')}-${creature.level}`
}

/** 몬스터의 대화 항목 목록. 자원에 없으면 undefined(원본 `fopen` 실패와 같다). */
export function findTalkEntries(
  corpus: TalkEntriesByFile,
  creature: TalkSubject,
): readonly TalkEntry[] | undefined {
  return corpus.get(talkFileKey(creature))
}
