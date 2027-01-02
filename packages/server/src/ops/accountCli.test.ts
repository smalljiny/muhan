import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from 'shared'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { AccountRepository } from '../repo/accountRepository.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { runAccountCli } from './accountCli.js'

const TARGET = 'account_cli (test)'
const PREVIEW = '미리 보기 — --yes를 붙이면 바꿉니다'
const REFLECTED = '서버가 떠 있으면 다음 관리 명령부터 적용된다'

const rejected = (line: string) => ({ code: 1, out: [], err: [line] })

describe('runAccountCli (integration)', () => {
  let harness: MongoTestDb
  let accounts: AccountRepository
  let characters: CharacterRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_account_cli_test')
    const { db } = harness
    accounts = new AccountRepository(db)
    characters = new CharacterRepository(
      db,
      new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() }),
    )
    await characters.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  /** 캐릭터 하나와 그 계정을 넣는다. 계정 id와 이메일은 모두 `uid-`, `@`를 담아 출력에서 찾을 수 있다. */
  async function seed(name: string, account: Partial<Account> = {}): Promise<void> {
    const _id = `uid-${name}`
    await harness.db.collection<Account>('accounts').insertOne({
      _id,
      email: 'hidden@example.com',
      role: 'player',
      status: 'active',
      createdAt: new Date(0),
      ...account,
    })
    // 대소문자만 다른 이름은 insert로 함께 만들 수 없어 옛 문서처럼 바로 넣는다.
    await harness.db
      .collection<{ _id: string }>('characters')
      .insertOne(makeCharacter({ _id: `c-${name}`, name, accountId: _id }))
  }

  const stored = () => harness.db.collection<Account>('accounts').find().sort({ _id: 1 }).toArray()

  /** 명령을 한 번 돌린다. 어느 명령이든 계정 id와 이메일을 찍지 않았는지 함께 본다. */
  async function run(...argv: readonly string[]) {
    const out: string[] = []
    const err: string[] = []
    const code = await runAccountCli(argv, {
      parseEnv: () => ({ ok: true, env: { MONGODB_URI: '', MONGODB_DB_NAME: '' } }),
      connect: () =>
        Promise.resolve({ accounts, characters, target: TARGET, close: () => Promise.resolve() }),
      out: (line) => out.push(line),
      err: (line) => err.push(line),
    })
    expect([...out, ...err].join('\n')).not.toMatch(/uid-|@/)
    return { code, out, err: err.filter((line) => line !== `대상 DB: ${TARGET}`) }
  }

  beforeEach(async () => {
    await harness.db.collection('accounts').deleteMany({})
    await harness.db.collection('characters').deleteMany({})
    await seed('가람')
    await seed('나래', { role: 'builder', status: 'banned' })
  })

  describe('show', () => {
    it.each([
      { name: '가람', line: '가람: 역할 player, 상태 정상' },
      { name: '나래', line: '나래: 역할 builder, 상태 제한됨' },
    ])('역할과 상태를 보인다($line)', async ({ name, line }) => {
      expect(await run('show', name)).toEqual({ code: 0, out: [line], err: [] })
    })
  })

  describe('role', () => {
    it('--yes가 없으면 앞뒤 역할을 보이고 쓰지 않고 1이다', async () => {
      const before = await stored()

      expect(await run('role', '가람', 'dm')).toEqual({
        code: 1,
        out: ['가람: 역할 player → dm', PREVIEW],
        err: [],
      })
      expect(await stored()).toEqual(before)
    })

    it.each(['dm', 'admin'] as const)(
      '--yes가 있으면 그 계정의 역할만 %s로 바꾸고 0이다',
      async (role) => {
        const before = await stored()

        expect(await run('role', '가람', role, '--yes')).toEqual({
          code: 0,
          out: [`가람: 역할 player → ${role}`, '바꿨습니다', REFLECTED],
          err: [],
        })
        expect(await stored()).toEqual(
          before.map((account) => (account._id === 'uid-가람' ? { ...account, role } : account)),
        )
      },
    )

    it('막힌 계정의 builder도 player로 되돌리고 상태는 그대로 둔다', async () => {
      expect((await run('role', '나래', 'player', '--yes')).code).toBe(0)
      expect(await accounts.findById('uid-나래')).toMatchObject({
        role: 'player',
        status: 'banned',
      })
    })

    it.each([[[]], [['--yes']]])('이미 그 역할이면 거부한다(%j)', async (flags: string[]) => {
      expect(await run('role', '가람', 'player', ...flags)).toEqual(
        rejected('이미 player 역할입니다: 가람'),
      )
    })
  })

  it('지운 캐릭터의 이름으로도 계정을 보고 바꾼다', async () => {
    await characters.softDelete('c-가람')

    expect(await run('show', '가람')).toMatchObject({ code: 0, err: [] })
    expect(await run('role', '가람', 'dm', '--yes')).toMatchObject({ code: 0, err: [] })
    expect(await accounts.findById('uid-가람')).toMatchObject({ role: 'dm' })
  })

  describe.each([
    { command: 'show', rest: [] },
    { command: 'role', rest: ['dm', '--yes'] },
  ])('$command이 캐릭터를 찾지 못할 때', ({ command, rest }) => {
    it.each(['없는이', ''])('없는 캐릭터(%j)는 거부한다', async (name) => {
      expect(await run(command, name, ...rest)).toEqual(rejected(`캐릭터가 없습니다: ${name}`))
    })

    it('대소문자만 다른 이름은 그 이름을 알리고 쓰지 않는다', async () => {
      await seed('Kim')
      const before = await stored()

      expect(await run(command, 'kim', ...rest)).toEqual(
        rejected('캐릭터가 없습니다: kim (대소문자만 다른 이름: Kim)'),
      )
      expect(await stored()).toEqual(before)
    })

    it('대소문자만 다른 두 캐릭터가 있으면 다른 쪽 계정을 고르지 않는다', async () => {
      await seed('Kim')
      await seed('kim')
      const before = await stored()

      expect((await run(command, 'kim', ...rest)).code).toBe(1)
      expect(await stored()).toEqual(before)
    })

    it('계정 문서가 없으면 거부한다', async () => {
      await harness.db.collection('accounts').deleteMany({})

      expect(await run(command, '가람', ...rest)).toEqual(
        rejected('캐릭터의 계정이 없습니다: 가람'),
      )
    })

    it('계정 문서가 깨졌으면 값을 찍지 않고 2다', async () => {
      await harness.db
        .collection<{ _id: string }>('accounts')
        .updateOne({ _id: 'uid-가람' }, { $set: { email: 'uid-깨진@', 'uid-키': 1 } })

      expect(await run(command, '가람', ...rest)).toEqual({
        code: 2,
        out: [],
        err: ['DB 오류: 계정을 읽지 못했습니다(ZodError)'],
      })
    })
  })
})
