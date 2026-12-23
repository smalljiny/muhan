import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import type { Character } from 'shared'
import { CharacterRepository } from '../repo/characterRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { runNameCheckCli } from './nameCheckCli.js'

type RawCharacterDoc = { _id: string } & Record<string, unknown>

const ACCOUNT_ID = 'secret-account'
const TARGET = 'muhan_name_check_test (test)'

const named = (name: string, overrides: Partial<Character> = {}): Character =>
  makeCharacter({ _id: `c-${name}`, name, accountId: ACCOUNT_ID, ...overrides })

describe('runNameCheckCli (integration)', () => {
  let harness: MongoTestDb
  /** 저장소 init()을 거친 DB. */
  let indexed: Db
  /** 이 변경을 배포하기 전처럼 인덱스가 없는 DB. 완전히 같은 이름도 둘 넣을 수 있다. */
  let bare: Db

  const openRepo = (db: Db): CharacterRepository =>
    new CharacterRepository(db, new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() }))
  const raw = (db: Db) => db.collection<RawCharacterDoc>('characters')

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_name_check_test')
    indexed = harness.db
    bare = harness.client.db('muhan_name_check_bare_test')
    await openRepo(indexed).init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await raw(indexed).deleteMany({})
    await bare.dropDatabase()
  })

  /**
   * 명령을 한 번 돌리고 종료 코드와 두 출력의 줄을 모은다. 연결할 때마다 찍는 대상 DB 줄은 뺀다 —
   * 그 줄은 opsConnection.test.ts가, 실행 순서는 nameCheckCli.order.test.ts가 본다.
   */
  async function run(
    argv: readonly string[],
    characters: Pick<CharacterRepository, 'listNameOverlaps'> = openRepo(indexed),
  ) {
    const out: string[] = []
    const err: string[] = []
    const code = await runNameCheckCli(argv, {
      parseEnv: () => ({ ok: true, env: { MONGODB_URI: '', MONGODB_DB_NAME: '' } }),
      connect: () =>
        Promise.resolve({ characters, target: TARGET, close: () => Promise.resolve() }),
      out: (line) => out.push(line),
      err: (line) => err.push(line),
    })
    return { code, out, err: err.filter((line) => line !== `대상 DB: ${TARGET}`) }
  }

  describe('check', () => {
    it('캐릭터가 없으면 겹침이 없다고 찍고 0이다', async () => {
      expect(await run(['check'])).toEqual({
        code: 0,
        out: ['겹치는 이름이 없습니다.'],
        err: [],
      })
    })

    it('ASCII 밖의 차이는 겹침으로 보지 않는다', async () => {
      await raw(indexed).insertMany([named('Kim'), named('Ｋim'), named('É'), named('é')])

      expect((await run(['check'])).out).toEqual(['겹치는 이름이 없습니다.'])
    })

    it('묶음은 접은 이름 순서, 묶음 안은 이름의 코드 유닛 순서로 찍는다', async () => {
      const { status: _status, ...withoutStatus } = named('KIM')
      await raw(indexed).insertMany([
        named('kim'),
        withoutStatus,
        named('Kim', { status: 'deleted', deletedAt: new Date() }),
        named('혼자'),
        // 접기 전에는 `AB` < `A_`이고 접은 뒤에는 `a_` < `ab`다.
        named('AB'),
        named('ab'),
        named('a_'),
        named('A_'),
      ])

      expect(await run(['check'])).toEqual({
        code: 0,
        out: [
          '"a_"',
          '  "A_"  c-A_',
          '  "a_"  c-a_',
          '"ab"',
          '  "AB"  c-AB',
          '  "ab"  c-ab',
          '"kim"',
          '  "KIM"  c-KIM',
          '  "Kim"  c-Kim  (삭제)',
          '  "kim"  c-kim',
          '겹치는 이름 3묶음, 캐릭터 7명',
        ],
        err: [],
      })
    })

    it('이름까지 같으면 _id 순서로 찍는다', async () => {
      await raw(bare).insertMany([
        named('Kim', { _id: 'c-2' }),
        named('Kim', { _id: 'c-1' }),
        named('Kim', { _id: 'c-0' }),
      ])

      expect((await run(['check'], openRepo(bare))).out).toEqual([
        '"kim"',
        '  "Kim"  c-0',
        '  "Kim"  c-1',
        '  "Kim"  c-2',
        '겹치는 이름 1묶음, 캐릭터 3명',
      ])
    })

    it('계정 id를 DB에서 읽지도 찍지도 않는다', async () => {
      await raw(indexed).insertMany([named('Kim'), named('kim')])

      expect(await openRepo(indexed).listNameOverlaps()).toEqual([
        {
          folded: 'kim',
          characters: [
            { _id: 'c-Kim', name: 'Kim', status: 'active' },
            { _id: 'c-kim', name: 'kim', status: 'active' },
          ],
        },
      ])
      expect((await run(['check'])).out.join('\n')).not.toContain(ACCOUNT_ID)
    })

    it.each([
      { name: '줄바꿈', char: '\n', shown: '\\n' },
      { name: 'ESC', char: '\u001B', shown: '\\u001b' },
      { name: 'DEL', char: '\u007F', shown: '\\u007f' },
      { name: 'NEL', char: '\u0085', shown: '\\u0085' },
      { name: '줄 구분자', char: '\u2028', shown: '\\u2028' },
      { name: '문단 구분자', char: '\u2029', shown: '\\u2029' },
      { name: '양방향 서식', char: '\u202E', shown: '\\u202e' },
      { name: 'BMP 밖 서식', char: '\u{E0001}', shown: '\\udb40\\udc01' },
      { name: '아랍 숫자 기호', char: '\u0600', shown: '\\u0600' },
      { name: 'ZWJ', char: '\u200D', shown: '\\u200d' },
      { name: '글자 그대로의 이스케이프', char: '\\u2800', shown: '\\\\u2800' },
      { name: '점자 빈칸', char: '\u2800', shown: '\\u2800' },
      { name: '물체 자리', char: '\uFFFC', shown: '\\ufffc' },
      { name: '변이 선택자', char: '\uFE0F', shown: '\\ufe0f' },
      { name: '음표 빈 머리', char: '\u{1D159}', shown: '\\ud834\\udd59' },
      { name: '이집트 문자 배치 기호', char: '\u{13440}', shown: '\\ud80d\\udc40' },
      { name: '거란 소자 채움 문자', char: '\u{16FE4}', shown: '\\ud81b\\udfe4' },
    ])('이름에 든 $name은 이스케이프해 한 줄로 찍는다', async ({ char, shown }) => {
      await raw(indexed).insertMany([
        named(`A${char}b`, { _id: 'c-1' }),
        named(`a${char}b`, { _id: 'c-2' }),
      ])

      expect((await run(['check'])).out).toEqual([
        `"a${shown}b"`,
        `  "A${shown}b"  c-1`,
        `  "a${shown}b"  c-2`,
        '겹치는 이름 1묶음, 캐릭터 2명',
      ])
    })

    it.each([
      { name: '인덱스가 있는', open: () => indexed },
      { name: '인덱스가 없는', open: () => bare },
    ])('$name 컬렉션의 문서와 인덱스를 바꾸지 않는다', async ({ open }) => {
      const db = open()
      await raw(db).insertMany([named('kim'), named('Kim'), named('Lee')])
      const snapshot = async () => ({
        docs: await raw(db).find().sort({ _id: 1 }).toArray(),
        indexes: await raw(db).indexes(),
      })
      const before = await snapshot()

      expect((await run(['check'], openRepo(db))).code).toBe(0)

      expect(await snapshot()).toEqual(before)
    })

    it('컬렉션이 없으면 만들지 않는다', async () => {
      expect((await run(['check'], openRepo(bare))).code).toBe(0)

      expect(await bare.listCollections().toArray()).toEqual([])
    })
  })

  it.each<{ name: string; argv: string[] }>([
    { name: '하위 명령 없음', argv: [] },
    { name: '모르는 하위 명령', argv: ['fix'] },
    { name: '남는 인자', argv: ['check', 'Kim'] },
    { name: '모르는 옵션', argv: ['check', '--yes'] },
  ])('$name이면 사용법을 stderr에 찍고 조회 없이 1이다', async ({ argv }) => {
    const listNameOverlaps = vi.fn<CharacterRepository['listNameOverlaps']>()

    const result = await run(argv, { listNameOverlaps })

    expect(result.code).toBe(1)
    expect(result.out).toEqual([])
    expect(result.err[0]).toBe('사용법: ops:names check')
    expect(listNameOverlaps).not.toHaveBeenCalled()
  })

  it('DB 오류는 접속 문자열을 가려 stderr 한 줄로 찍고 2다', async () => {
    const reason = new Error('연결 실패 mongodb://ops:s3cret@db.example/x\n재시도')

    expect(await run(['check'], { listNameOverlaps: () => Promise.reject(reason) })).toEqual({
      code: 2,
      out: [],
      err: ['DB 오류: 연결 실패 <접속 문자열> 재시도'],
    })
  })
})
