import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import { VoteRepository } from '../repo/voteRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { runVoteAgendaCli } from './voteAgendaCli.js'

const NOW = new Date(Date.UTC(2026, 11, 22, 0, 0, 0))

const TARGET = 'muhan_vote_cli_test (test)'

/** 안건 파일이 받는 숨은 문자(U+202E, U+009B)가 든 문항과, 그대로 찍는 탭·역슬래시만 든 문항. */
const HIDDEN_QUESTION = '열까요?\ta) 연\u202e다\tb) 미\u009b룬다'
const PLAIN_QUESTION = 'C:\\issue\ta) \\u202e\tb) \\\\'

const FILES: Readonly<Record<string, string>> = {
  'issue.txt': '2\n새 사냥터를 열까요? a) 연다 b) 미룬다\n둘째 문항\n',
  'warn.txt': '1 무사\n하나\n둘\n',
  'bad.txt': '문항 수 없음\n하나\n',
  'hidden.txt': `1\n${HIDDEN_QUESTION}\n`,
  'plain.txt': `1\n${PLAIN_QUESTION}\n`,
}

describe('runVoteAgendaCli (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: VoteRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_vote_cli_test')
    db = harness.db
    repo = new VoteRepository(db, () => NOW)
    await repo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all(
      ['voteAgendas', 'voteBallots'].map((name) => db.collection(name).deleteMany({})),
    )
  })

  /**
   * 명령을 한 번 돌리고 종료 코드와 두 출력의 줄을 모은다. 연결할 때마다 찍는 대상 DB 줄은 뺀다 —
   * 그 줄과 실행 순서는 voteAgendaCli.order.test.ts가 본다.
   */
  async function run(argv: readonly string[], target: VoteRepository = repo) {
    const out: string[] = []
    const err: string[] = []
    const code = await runVoteAgendaCli(argv, {
      parseEnv: () => ({ ok: true, env: { MONGODB_URI: '', MONGODB_DB_NAME: '' } }),
      connect: () =>
        Promise.resolve({ repo: target, target: TARGET, close: () => Promise.resolve() }),
      readFile: (path) => {
        const text = FILES[path]
        return text === undefined
          ? Promise.reject(new Error(`ENOENT: no such file, open '${path}'`))
          : Promise.resolve(text)
      },
      out: (line) => out.push(line),
      err: (line) => err.push(line),
    })
    return { code, out, err: err.filter((line) => line !== `대상 DB: ${TARGET}`) }
  }

  describe('set', () => {
    it('--yes가 있으면 등록하고 문항 수와 지운 투표 수를 찍는다', async () => {
      expect(await run(['set', 'issue.txt', '--yes'])).toEqual({
        code: 0,
        out: ['안건 revision 1 등록 — 문항 2개, 지운 투표 0건'],
        err: [],
      })
      await repo.writeBallot('char-a', 1, 'AB')

      const second = await run(['set', '--yes', 'issue.txt'])

      expect(second.out).toEqual(['안건 revision 2 등록 — 문항 2개, 지운 투표 1건'])
      expect(await repo.readAgenda()).toEqual({
        revision: 2,
        open: true,
        questions: ['새 사냥터를 열까요? a) 연다 b) 미룬다', '둘째 문항'],
      })
    })

    it('해석 경고를 등록 줄 뒤에 찍는다', async () => {
      expect(await run(['set', 'warn.txt', '--yes'])).toEqual({
        code: 0,
        out: [
          '안건 revision 1 등록 — 문항 1개, 지운 투표 0건',
          '경고: 직업 제한은 원본에서도 쓰이지 않아 무시합니다',
          '경고: 뒤의 1줄은 쓰지 않습니다',
        ],
        err: [],
      })
    })

    it('--yes가 없으면 문항과 지워질 투표 수만 보이고 아무것도 쓰지 않는다', async () => {
      await repo.replaceAgenda(['옛 문항'])
      await repo.writeBallot('char-a', 1, 'A')

      expect(await run(['set', 'warn.txt'])).toEqual({
        code: 1,
        out: [
          '1. 하나',
          '경고: 직업 제한은 원본에서도 쓰이지 않아 무시합니다',
          '경고: 뒤의 1줄은 쓰지 않습니다',
          '지워질 투표 1건',
          '미리 보기 — --yes를 붙이면 등록합니다',
        ],
        err: [],
      })
      expect(await repo.readAgenda()).toEqual({ revision: 1, open: true, questions: ['옛 문항'] })
      expect(await repo.countBallots()).toBe(1)
    })

    it('해석 오류는 --yes가 있어도 stderr에 찍고 쓰지 않는다', async () => {
      expect(await run(['set', 'bad.txt', '--yes'])).toEqual({
        code: 1,
        out: [],
        err: ['안건 파일 오류: 첫 줄에 문항 수가 없습니다'],
      })
      expect(await repo.readAgenda()).toBeNull()
    })

    it('파일을 읽지 못하면 DB 오류(2)가 아니라 1로 끝난다', async () => {
      expect(await run(['set', 'none.txt', '--yes'])).toEqual({
        code: 1,
        out: [],
        err: ["파일을 읽을 수 없습니다: ENOENT: no such file, open 'none.txt'"],
      })
    })
  })

  describe('show', () => {
    it('안건이 없으면 안건 없음을 찍고 0이다', async () => {
      expect(await run(['show'])).toEqual({ code: 0, out: ['안건 없음'], err: [] })
    })

    it('revision·진행 여부·문항을 찍는다', async () => {
      await repo.replaceAgenda(['하나', '둘'])
      expect(await run(['show'])).toEqual({
        code: 0,
        out: ['안건 revision 1 (진행 중)', '1. 하나', '2. 둘'],
        err: [],
      })

      await repo.setAgendaOpen(false)
      expect((await run(['show'])).out[0]).toBe('안건 revision 1 (마감)')
    })
  })

  describe('close / open', () => {
    it('마감과 재개는 진행 여부만 바꾸고 투표를 남긴다(D11)', async () => {
      await repo.replaceAgenda(['하나'])
      await repo.writeBallot('char-a', 1, 'A')

      expect(await run(['close'])).toEqual({ code: 0, out: ['안건 revision 1: 마감'], err: [] })
      expect((await repo.readAgenda())?.open).toBe(false)
      expect(await run(['open'])).toEqual({ code: 0, out: ['안건 revision 1: 진행'], err: [] })
      expect((await repo.readAgenda())?.open).toBe(true)
      expect(await repo.countBallots()).toBe(1)
    })

    it.each(['close', 'open'])('%s는 안건이 없으면 1이다', async (command) => {
      expect(await run([command])).toEqual({ code: 1, out: ['안건 없음'], err: [] })
    })
  })

  describe('tally', () => {
    it('안건이 없으면 1이다', async () => {
      expect(await run(['tally'])).toEqual({ code: 1, out: ['안건 없음'], err: [] })
    })

    it('투표가 없으면 0명과 모두 0인 열을 찍는다', async () => {
      await repo.replaceAgenda(['하나'])

      expect((await run(['tally'])).out).toEqual([
        '안건 revision 1 (진행 중) — 투표 0명',
        '1. 하나',
        '   A 0  B 0  C 0  D 0  E 0  F 0  G 0',
      ])
    })

    it('현재 revision 투표를 문항별 A~G로 센다(스펙 §3.4 예시)', async () => {
      const questions = ['새 사냥터를 열까요? a) 연다 b) 미룬다', '둘째 문항']
      for (let i = 0; i < 3; i += 1) await repo.replaceAgenda(questions)
      for (let i = 0; i < 12; i += 1) {
        await repo.writeBallot(`char-${String(i)}`, 3, i < 7 ? 'AG' : 'BC')
      }
      await repo.writeBallot('char-old', 2, 'DD')

      expect(await run(['tally'])).toEqual({
        code: 0,
        out: [
          '안건 revision 3 (진행 중) — 투표 12명',
          '1. 새 사냥터를 열까요? a) 연다 b) 미룬다',
          '   A 7  B 5  C 0  D 0  E 0  F 0  G 0',
          '2. 둘째 문항',
          '   A 0  B 0  C 5  D 0  E 0  F 0  G 7',
        ],
        err: [],
      })
    })

    it('선택 길이가 문항 수와 다른 투표는 세지 않고 건수만 알린다', async () => {
      await repo.replaceAgenda(['하나', '둘'])
      await repo.writeBallot('char-ok', 1, 'AB')
      await repo.writeBallot('char-short', 1, 'A')
      await repo.writeBallot('char-long', 1, 'ABC')
      await repo.setAgendaOpen(false)

      expect(await run(['tally'])).toEqual({
        code: 0,
        out: [
          '안건 revision 1 (마감) — 투표 1명',
          '1. 하나',
          '   A 1  B 0  C 0  D 0  E 0  F 0  G 0',
          '2. 둘',
          '   A 0  B 1  C 0  D 0  E 0  F 0  G 0',
          '형식이 맞지 않는 투표 2건',
        ],
        err: [],
      })
    })
  })

  describe('문항의 숨은 문자', () => {
    const PRINTING_COMMANDS = [
      { name: '미리 보기', argv: (file: string) => ['set', file], line: 0 },
      { name: 'show', argv: () => ['show'], line: 1 },
      { name: 'tally', argv: () => ['tally'], line: 1 },
    ]

    it.each(PRINTING_COMMANDS)(
      '$name는 숨은 문자를 코드 표기로 찍고 탭은 그대로 둔다',
      async ({ argv, line }) => {
        await repo.replaceAgenda([HIDDEN_QUESTION])

        const { out } = await run(argv('hidden.txt'))

        expect(out[line]).toBe('1. 열까요?\ta) 연\\u202e다\tb) 미\\u009b룬다')
      },
    )

    it.each(PRINTING_COMMANDS)(
      '$name는 탭과 역슬래시만 든 문항을 그대로 찍는다',
      async ({ argv, line }) => {
        await repo.replaceAgenda([PLAIN_QUESTION])

        const { out } = await run(argv('plain.txt'))

        expect(out[line]).toBe('1. C:\\issue\ta) \\u202e\tb) \\\\')
      },
    )

    it.each([
      { file: 'hidden.txt', question: HIDDEN_QUESTION },
      { file: 'plain.txt', question: PLAIN_QUESTION },
    ])('set --yes는 $file의 문항을 원문 그대로 저장한다', async ({ file, question }) => {
      expect((await run(['set', file, '--yes'])).code).toBe(0)

      expect((await repo.readAgenda())?.questions).toEqual([question])
    })
  })

  describe('remove', () => {
    it('--yes가 있으면 안건과 모든 투표를 지운다', async () => {
      await repo.replaceAgenda(['하나'])
      await repo.writeBallot('char-a', 1, 'A')

      expect(await run(['remove', '--yes'])).toEqual({
        code: 0,
        out: ['안건 삭제 — 지운 투표 1건'],
        err: [],
      })
      expect(await repo.readAgenda()).toBeNull()
      expect(await repo.countBallots()).toBe(0)
    })

    it('--yes가 없으면 지워질 것만 보이고 아무것도 지우지 않는다', async () => {
      await repo.replaceAgenda(['하나'])
      await repo.writeBallot('char-a', 1, 'A')

      expect(await run(['remove'])).toEqual({
        code: 1,
        out: [
          '안건 revision 1 (진행 중)',
          '지워질 투표 1건',
          '미리 보기 — --yes를 붙이면 삭제합니다',
        ],
        err: [],
      })
      expect(await repo.readAgenda()).not.toBeNull()
      expect(await repo.countBallots()).toBe(1)
    })

    it('안건이 없을 때의 미리 보기는 안건 없음을 보인다', async () => {
      expect((await run(['remove'])).out[0]).toBe('안건 없음')
    })
  })

  describe('사용법', () => {
    it.each<{ name: string; argv: string[] }>([
      { name: '하위 명령 없음', argv: [] },
      { name: '모르는 하위 명령', argv: ['nope'] },
      { name: '객체 기본 속성 이름', argv: ['constructor'] },
      { name: 'set 파일 없음', argv: ['set', '--yes'] },
      { name: 'set 파일 둘', argv: ['set', 'issue.txt', 'warn.txt', '--yes'] },
      { name: '모르는 옵션', argv: ['set', 'issue.txt', '--force'] },
      { name: 'remove의 남는 인자', argv: ['remove', 'issue.txt', '--yes'] },
      { name: '--yes를 받지 않는 명령', argv: ['close', '--yes'] },
    ])('$name이면 stderr에 여러 줄을 찍고 쓰지 않고 1이다', async ({ argv }) => {
      await repo.replaceAgenda(['하나'])

      const result = await run(argv)

      expect(result.code).toBe(1)
      expect(result.out).toEqual([])
      expect(result.err[0]).toBe('사용법: ops:vote <하위 명령> [인자]')
      expect(result.err.length).toBeGreaterThan(1)
      expect(await repo.readAgenda()).toEqual({ revision: 1, open: true, questions: ['하나'] })
    })
  })

  describe('DB 오류', () => {
    /** 안건 읽기가 거부되는 저장소. */
    function failingRepo(reason: unknown): VoteRepository {
      const broken = new VoteRepository(db)
      vi.spyOn(broken, 'readAgenda').mockRejectedValue(reason)
      return broken
    }

    it.each([
      { name: '한 줄 메시지', reason: new Error('연결 끊김'), line: 'DB 오류: 연결 끊김' },
      { name: '여러 줄 메시지', reason: new Error('첫\n  둘'), line: 'DB 오류: 첫 둘' },
      { name: 'Error가 아닌 값', reason: '끊김', line: 'DB 오류: 끊김' },
    ])('$name를 stderr 한 줄로 찍고 2다', async ({ reason, line }) => {
      expect(await run(['show'], failingRepo(reason))).toEqual({ code: 2, out: [], err: [line] })
    })

    it('메시지에 든 접속 문자열을 가린다', async () => {
      const reason = new Error('연결 실패 mongodb+srv://ops:s3cret@db.example/x 재시도')

      expect((await run(['tally'], failingRepo(reason))).err).toEqual([
        'DB 오류: 연결 실패 <접속 문자열> 재시도',
      ])
    })

    it('스킴만 적힌 드라이버 안내 문구는 그대로 보인다', async () => {
      const reason = new Error('expected to start with "mongodb://" or "mongodb+srv://"')

      expect((await run(['show'], failingRepo(reason))).err).toEqual([
        'DB 오류: expected to start with "mongodb://" or "mongodb+srv://"',
      ])
    })

    it.each([
      { command: 'close', before: true, line: '안건 revision 1: 마감' },
      { command: 'open', before: false, line: '안건 revision 1: 진행' },
    ])('안건을 읽지 못해도 $command는 값을 바꾸고 0이다', async ({ command, before, line }) => {
      await repo.replaceAgenda(['하나'])
      await repo.setAgendaOpen(before)

      const result = await run([command], failingRepo(new Error('연결 끊김')))

      expect(result).toEqual({ code: 0, out: [line], err: [] })
      expect((await repo.readAgenda())?.open).toBe(!before)
    })

    it.each<{ method: 'replaceAgenda' | 'removeAgenda'; argv: string[] }>([
      { method: 'replaceAgenda', argv: ['set', 'issue.txt', '--yes'] },
      { method: 'removeAgenda', argv: ['remove', '--yes'] },
    ])('쓰기($method)가 거부되면 성공 줄 없이 2다', async ({ method, argv }) => {
      const broken = new VoteRepository(db)
      vi.spyOn(broken, method).mockRejectedValue(new Error('연결 끊김'))

      expect(await run(argv, broken)).toEqual({ code: 2, out: [], err: ['DB 오류: 연결 끊김'] })
    })
  })
})
