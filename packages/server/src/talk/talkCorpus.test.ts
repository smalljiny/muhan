import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findTalkEntries, loadTalkCorpus, talkFileKey } from './talkCorpus.js'

/** 대화 자원 로더와 몬스터 매칭(monster-keyword-talk §3.4, D6·D9). */

const HELLO = { key: '안녕', response: '반갑네.', action: null }
const FIGHT = { key: '덤벼', response: '좋다!', action: { kind: 'attack' } }

const dirs: string[] = []

function tempPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-talk-'))
  dirs.push(dir)
  return join(dir, 'talk.json')
}

function writeTemp(content: string): string {
  const path = tempPath()
  writeFileSync(path, content)
  return path
}

function corpusJson(files: Record<string, unknown>, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ generatedFrom: 'talk', encoding: 'EUC-KR→UTF-8', files, ...extra })
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('loadTalkCorpus', () => {
  it('파일 이름 → 항목 목록 Map으로 읽고 항목 순서를 지킨다', () => {
    const corpus = loadTalkCorpus(writeTemp(corpusJson({ '포졸-57': [HELLO, FIGHT], '1': [] })))
    expect(corpus.size).toBe(2)
    expect(corpus.get('포졸-57')).toEqual([HELLO, FIGHT])
    expect(corpus.get('1')).toEqual([])
  })

  it('파일이 없으면 throw한다', () => {
    expect(() => loadTalkCorpus(tempPath())).toThrow()
  })

  it('JSON 문법 오류면 throw한다', () => {
    expect(() => loadTalkCorpus(writeTemp('{ "files": {'))).toThrow()
  })

  it('스키마 위반이면 throw한다', () => {
    const badVerb = { ...HELLO, action: { kind: 'social', verb: '없는행동', targetPlayer: false } }
    expect(() => loadTalkCorpus(writeTemp(corpusJson({ '포졸-57': [badVerb] })))).toThrow()
    expect(() => loadTalkCorpus(writeTemp(corpusJson({}, { extra: 1 })))).toThrow()
  })
})

describe('talkFileKey', () => {
  it.each([
    ['포졸', 57, '포졸-57'],
    ['아파트 수위 아저씨', 127, '아파트_수위_아저씨-127'],
    ['떠돌이  검객', 0, '떠돌이__검객-0'],
  ])('%j 레벨 %i → %s', (name, level, expected) => {
    expect(talkFileKey({ name, level })).toBe(expected)
  })
})

describe('findTalkEntries', () => {
  const corpus = loadTalkCorpus(writeTemp(corpusJson({ '해적_선장-99': [HELLO] })))

  it('이름과 레벨이 모두 맞으면 항목 목록을 돌려준다', () => {
    expect(findTalkEntries(corpus, { name: '해적 선장', level: 99 })).toEqual([HELLO])
  })

  it('레벨이나 이름이 다르면 undefined다', () => {
    expect(findTalkEntries(corpus, { name: '해적 선장', level: 98 })).toBeUndefined()
    expect(findTalkEntries(corpus, { name: '해적', level: 99 })).toBeUndefined()
  })
})
