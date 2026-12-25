import { describe, it, expect, afterEach, vi } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HELP_LINES_MAX, HELP_LINE_LENGTH_MAX } from 'shared/protocol'
import { loadHelpCorpus, defaultHelpCorpus } from './helpCorpus.js'

// 경계 스키마를 통과하는 최소 자원. 각 테스트가 한 곳만 깨뜨린다.
function validCorpus(): Record<string, unknown> {
  return {
    generatedFrom: 'help',
    encoding: 'utf-8',
    welcome: ['환영'],
    index: ['목차'],
    spells: ['주술'],
    policy: ['정책'],
    commands: { '4': ['말'] },
    spellDocs: { '0': ['회복'] },
  }
}

const dirs: string[] = []

function writeTemp(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-help-'))
  dirs.push(dir)
  const file = join(dir, 'help.json')
  writeFileSync(file, content)
  return file
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('loadHelpCorpus', () => {
  it('커밋된 자원이 경계 스키마를 통과하고 문서 수가 맞다', () => {
    const corpus = loadHelpCorpus()
    expect(corpus.welcome.length).toBe(121)
    expect(Object.keys(corpus.commands).length).toBe(145)
    expect(Object.keys(corpus.spellDocs).length).toBe(53)
  })

  it('유효한 임시 파일을 읽는다', () => {
    const corpus = loadHelpCorpus(writeTemp(JSON.stringify(validCorpus())))
    expect(corpus.commands['4']).toEqual(['말'])
  })

  it('파일이 없으면 throw한다', () => {
    const dir = mkdtempSync(join(tmpdir(), 'muhan-help-'))
    dirs.push(dir)
    expect(() => loadHelpCorpus(join(dir, 'missing.json'))).toThrow()
  })

  it('JSON 문법 오류면 throw한다', () => {
    expect(() => loadHelpCorpus(writeTemp('{ "welcome": ['))).toThrow()
  })

  it('추가 최상위 키가 있으면 throw한다', () => {
    const file = writeTemp(JSON.stringify({ ...validCorpus(), extra: [] }))
    expect(() => loadHelpCorpus(file)).toThrow()
  })

  it.each(['abc', '-1', '1.5', ''])('문서 키 %j가 10진 숫자 문자열이 아니면 throw한다', (key) => {
    const bad = { ...validCorpus(), commands: { [key]: ['x'] } }
    expect(() => loadHelpCorpus(writeTemp(JSON.stringify(bad)))).toThrow()
    const badSpell = { ...validCorpus(), spellDocs: { [key]: ['x'] } }
    expect(() => loadHelpCorpus(writeTemp(JSON.stringify(badSpell)))).toThrow()
  })

  it('줄 수가 HELP_LINES_MAX와 같으면 통과하고 넘으면 throw한다', () => {
    const at = { ...validCorpus(), welcome: Array.from({ length: HELP_LINES_MAX }, () => 'x') }
    expect(() => loadHelpCorpus(writeTemp(JSON.stringify(at)))).not.toThrow()
    const over = {
      ...validCorpus(),
      welcome: Array.from({ length: HELP_LINES_MAX + 1 }, () => 'x'),
    }
    expect(() => loadHelpCorpus(writeTemp(JSON.stringify(over)))).toThrow()
  })

  it('명령 문서 줄 수가 HELP_LINES_MAX를 넘으면 throw한다', () => {
    const over = {
      ...validCorpus(),
      commands: { '4': Array.from({ length: HELP_LINES_MAX + 1 }, () => 'x') },
    }
    expect(() => loadHelpCorpus(writeTemp(JSON.stringify(over)))).toThrow()
  })

  it('줄 길이가 HELP_LINE_LENGTH_MAX와 같으면 통과하고 넘으면 throw한다', () => {
    const at = { ...validCorpus(), index: ['x'.repeat(HELP_LINE_LENGTH_MAX)] }
    expect(() => loadHelpCorpus(writeTemp(JSON.stringify(at)))).not.toThrow()
    const over = { ...validCorpus(), index: ['x'.repeat(HELP_LINE_LENGTH_MAX + 1)] }
    expect(() => loadHelpCorpus(writeTemp(JSON.stringify(over)))).toThrow()
    const overSpell = {
      ...validCorpus(),
      spellDocs: { '0': ['x'.repeat(HELP_LINE_LENGTH_MAX + 1)] },
    }
    expect(() => loadHelpCorpus(writeTemp(JSON.stringify(overSpell)))).toThrow()
  })

  it('필수 키가 빠지면 throw한다', () => {
    const { policy: _policy, ...rest } = validCorpus()
    expect(() => loadHelpCorpus(writeTemp(JSON.stringify(rest)))).toThrow()
  })
})

describe('defaultHelpCorpus', () => {
  it('두 번 불러도 같은 객체를 돌려준다', () => {
    const first = defaultHelpCorpus()
    expect(defaultHelpCorpus()).toBe(first)
    expect(first.welcome.length).toBe(121)
  })

  describe('첫 읽기 실패', () => {
    afterEach(() => {
      vi.doUnmock('node:fs')
      vi.resetModules()
    })

    it('실패는 보관하지 않고 다음 호출이 다시 읽어 성공한 결과만 보관한다', async () => {
      const readError = new Error('첫 읽기 실패')
      const actual = await vi.importActual<typeof import('node:fs')>('node:fs')
      const readFileSync = vi.fn(actual.readFileSync).mockImplementationOnce(() => {
        throw readError
      })
      // 내장 ESM 모듈은 spyOn으로 바꿀 수 없어 모듈을 바꿔 끼우고, 보관 값이 없는 새 모듈을 불러온다.
      vi.doMock('node:fs', () => ({ ...actual, readFileSync }))
      vi.resetModules()
      const fresh = await import('./helpCorpus.js')

      let thrown: unknown
      try {
        fresh.defaultHelpCorpus()
      } catch (error) {
        thrown = error
      }
      expect(thrown).toBe(readError)

      const second = fresh.defaultHelpCorpus()
      expect(second.welcome.length).toBe(121)
      expect(fresh.defaultHelpCorpus()).toBe(second)
      expect(readFileSync).toHaveBeenCalledTimes(2)
    })
  })
})
