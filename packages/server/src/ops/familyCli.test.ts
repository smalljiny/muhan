import { describe, it, expect, vi } from 'vitest'
import { MongoClient } from 'mongodb'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { FamilyRepository } from '../repo/familyRepository.js'
import { CLI_NOW, rejected, setupFamilyCli } from './familyCli.testutil.js'

const SINCE = new Date(Date.UTC(2026, 11, 20))
const LATER = new Date(Date.UTC(2026, 11, 21))

const USAGE = [
  '사용법: ops:family <하위 명령> [인자]',
  '  list                                          패거리 표를 본다(번호·이름·두목·보조금·해체·인원·신청)',
  '  show <번호>                                   한 패거리와 명부·신청자를 본다',
  '  create <번호> <이름> <두목> <보조금> [--yes]   패거리를 만든다. 보조금은 만 냥 단위(원본 표와 같다)',
  '  boss <번호> <두목> [--yes]                     두목을 바꾼다. 옛 두목은 패거리원으로 남는다',
  '  subsidy <번호> <보조금> [--yes]                가입보조금을 바꾼다',
  '  dissolve <번호> [--yes]                        해체한다. 소속·신청 행을 모두 지운다',
  '--yes가 없으면 미리 보기만 한다(종료 코드 1).',
]

describe('runFamilyCli 조회·보조금·해체 (integration)', () => {
  const cli = setupFamilyCli('muhan_family_cli_test')

  /** 1번 낭인에 패거리원 하나와 신청자 하나를 넣는다. */
  async function seedFamily(): Promise<void> {
    await cli.repo.putFamily(makeFamily())
    await cli.repo.insertApplicant('c-new', 1, LATER)
    await cli.repo.upsertBossMembership('c-boss', 1, SINCE)
  }

  describe('사용법', () => {
    it.each<{ name: string; argv: string[] }>([
      { name: '하위 명령 없음', argv: [] },
      { name: '모르는 하위 명령', argv: ['nope'] },
      { name: '객체 기본 속성 이름', argv: ['constructor'] },
      { name: 'list의 남는 인자', argv: ['list', '1'] },
      { name: '--yes를 받지 않는 명령', argv: ['show', '1', '--yes'] },
      { name: 'show 번호 없음', argv: ['show'] },
      { name: 'create 인자 부족', argv: ['create', '1', '낭인', '가람', '--yes'] },
      { name: 'dissolve의 남는 인자', argv: ['dissolve', '1', '2', '--yes'] },
      { name: '모르는 옵션', argv: ['subsidy', '1', '--force', '--yes'] },
    ])('$name이면 사용법만 stderr에 찍고 쓰지 않고 1이다', async ({ argv }) => {
      await seedFamily()

      expect(await cli.run(argv)).toEqual({ code: 1, out: [], err: USAGE })
      expect(await cli.repo.listFamilies()).toEqual([makeFamily()])
    })
  })

  describe('list', () => {
    it('패거리가 없으면 없음을 찍고 0이다', async () => {
      expect(await cli.run(['list'])).toEqual({ code: 0, out: ['패거리 없음'], err: [] })
    })

    it('해체한 패거리까지 번호 순서로 인원과 신청을 나눠 센다', async () => {
      await cli.repo.putFamily(
        makeFamily({ id: 3, name: '무영문', bossName: '나래', subsidyUnits: 0, dissolved: true }),
      )
      await seedFamily()
      await cli.repo.upsertBossMembership('c-old', 1, LATER)

      expect(await cli.run(['list'])).toEqual({
        code: 0,
        out: [
          '1. 낭인 — 두목 가람, 보조금 10만 냥, 인원 2명, 신청 1명',
          '3. 무영문 (해체) — 두목 나래, 보조금 0만 냥, 인원 0명, 신청 0명',
        ],
        err: [],
      })
    })
  })

  describe('show', () => {
    it('문서와 명부를 가입 시각 순서로 보인다', async () => {
      await seedFamily()

      expect(await cli.run(['show', '1'])).toEqual({
        code: 0,
        out: [
          '1. 낭인 — 두목 가람, 보조금 10만 냥, 인원 1명, 신청 1명',
          '만든 시각 2026-12-22T00:00:00.000Z, 고친 시각 2026-12-22T00:00:00.000Z',
          '  c-boss  패거리원  2026-12-20T00:00:00.000Z',
          '  c-new  신청자  2026-12-21T00:00:00.000Z',
        ],
        err: [],
      })
    })
  })

  it.each([
    ['show', '2'],
    ['boss', '2', '가람', '--yes'],
    ['subsidy', '2', '5', '--yes'],
    ['dissolve', '2', '--yes'],
  ])('%s는 없는 번호면 1이고 문서를 만들지 않는다', async (...argv) => {
    expect(await cli.run(argv)).toEqual(rejected('2번 패거리가 없습니다'))
    expect(await cli.repo.listFamilies()).toEqual([])
  })

  describe('subsidy', () => {
    it('--yes가 없으면 바뀔 값만 보이고 쓰지 않는다', async () => {
      await seedFamily()

      expect(await cli.run(['subsidy', '1', '25'])).toEqual({
        code: 1,
        out: ['1. 낭인: 보조금 10만 냥 → 25만 냥', '미리 보기 — --yes를 붙이면 바꿉니다'],
        err: [],
      })
      expect(await cli.repo.getFamily(1)).toEqual(makeFamily())
    })

    it('--yes가 있으면 보조금만 바꾼다', async () => {
      await seedFamily()

      expect(await cli.run(['subsidy', '1', '10000', '--yes'])).toEqual({
        code: 0,
        out: ['1. 낭인: 보조금 10만 냥 → 10000만 냥', '바꿨습니다'],
        err: [],
      })
      expect(await cli.repo.getFamily(1)).toEqual(
        makeFamily({ subsidyUnits: 10_000, updatedAt: CLI_NOW }),
      )
    })

    it('해체한 패거리면 거부한다', async () => {
      await cli.repo.putFamily(makeFamily({ dissolved: true }))

      expect(await cli.run(['subsidy', '1', '5', '--yes'])).toEqual(
        rejected('1번 패거리는 해체된 상태입니다: 낭인'),
      )
    })
  })

  describe('dissolve', () => {
    it('--yes가 없으면 지울 행 수와 반영 시점을 보이고 쓰지 않는다', async () => {
      await seedFamily()

      expect(await cli.run(['dissolve', '1'])).toEqual({
        code: 1,
        out: [
          '1. 낭인 — 두목 가람, 보조금 10만 냥, 인원 1명, 신청 1명',
          '지워질 소속·신청 2건',
          '접속 중인 소속원은 다음 접속이나 패거리 명령 때 풀린다',
          '미리 보기 — --yes를 붙이면 해체합니다',
        ],
        err: [],
      })
      expect(await cli.repo.getFamily(1)).toEqual(makeFamily())
      expect(await cli.repo.listMembershipsOf(1)).toHaveLength(2)
    })

    it('--yes가 있으면 해체 표시를 남기고 그 번호의 행만 모두 지운다', async () => {
      await seedFamily()
      await cli.repo.insertApplicant('c-other', 2, SINCE)

      expect(await cli.run(['dissolve', '--yes', '1'])).toEqual({
        code: 0,
        out: ['1. 낭인 해체 — 지운 소속·신청 2건'],
        err: [],
      })
      expect(await cli.repo.getFamily(1)).toEqual(
        makeFamily({ dissolved: true, updatedAt: CLI_NOW }),
      )
      expect(await cli.repo.listMembershipsOf(1)).toEqual([])
      expect(await cli.repo.listMembershipsOf(2)).toHaveLength(1)
    })

    it('이미 해체한 번호에 남은 행도 다시 돌려 지운다', async () => {
      await cli.repo.putFamily(makeFamily({ dissolved: true }))
      await cli.repo.insertApplicant('c-late', 1, SINCE)

      expect((await cli.run(['dissolve', '1', '--yes'])).code).toBe(0)
      expect(await cli.repo.listMembershipsOf(1)).toEqual([])
    })
  })

  describe('DB 오류', () => {
    it('DB에 닿지 못하면 stderr 한 줄과 2다', async () => {
      const client = new MongoClient('mongodb://ops:s3cret@127.0.0.1:1/x', {
        serverSelectionTimeoutMS: 100,
      })
      const result = await cli.run(['list'], new FamilyRepository(client.db()))
      await client.close()

      expect(result).toMatchObject({ code: 2, out: [] })
      expect(result.err).toEqual([expect.stringMatching(/^DB 오류: .*ECONNREFUSED/)])
    })

    it('오류 메시지에 든 접속 문자열을 가린다', async () => {
      const repo = new FamilyRepository(cli.db)
      vi.spyOn(repo, 'listFamilies').mockRejectedValue(
        new Error('연결 실패 mongodb://ops:s3cret@db.example/x 재시도'),
      )

      expect(await cli.run(['list'], repo)).toEqual({
        code: 2,
        out: [],
        err: ['DB 오류: 연결 실패 <접속 문자열> 재시도'],
      })
    })
  })
})
