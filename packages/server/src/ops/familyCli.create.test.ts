import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { FamilyRepository } from '../repo/familyRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { CLI_NOW, rejected, setupFamilyCli } from './familyCli.testutil.js'

const SINCE = new Date(Date.UTC(2026, 11, 20))
const NAME_RULE = '이름은 공백·금지 문자가 없는 14바이트 이하여야 하고 *해체*는 쓸 수 없습니다'

describe('runFamilyCli 창설·두목 지정 (integration)', () => {
  const cli = setupFamilyCli('muhan_family_cli_create_test')

  const characterDocs = () => cli.db.collection('characters').find().sort({ _id: 1 }).toArray()
  let charactersBefore: Awaited<ReturnType<typeof characterDocs>>

  beforeEach(async () => {
    const seeds = [
      makeCharacter({ _id: 'c-garam', name: '가람' }),
      makeCharacter({ _id: 'c-narae', name: '나래' }),
      makeCharacter({ _id: 'c-ronin', name: 'Ronin' }),
      makeCharacter({ _id: 'c-dead', name: '다솜', status: 'deleted' }),
    ]
    await Promise.all(seeds.map((seed) => cli.characters.insert(seed)))
    charactersBefore = await characterDocs()
  })

  // D3 — 어떤 명령도 캐릭터 문서를 바꾸지 않는다.
  afterEach(async () => {
    expect(await characterDocs()).toEqual(charactersBefore)
  })

  describe('create', () => {
    it('--yes가 없으면 만들 내용만 보이고 쓰지 않는다', async () => {
      expect(await cli.run(['create', '1', '낭인', '가람', '10'])).toEqual({
        code: 1,
        out: ['1. 낭인 — 두목 가람, 보조금 10만 냥', '미리 보기 — --yes를 붙이면 만듭니다'],
        err: [],
      })
      expect(await cli.repo.listFamilies()).toEqual([])
      expect(await cli.repo.findMembership('c-garam')).toBeNull()
    })

    it.each([
      { id: 1, units: 0 },
      { id: 15, units: 10_000 },
    ])('--yes면 경계값($id번, $units)으로 문서와 두목 행을 넣는다', async ({ id, units }) => {
      const argv = ['create', String(id), '낭인', '가람', String(units), '--yes']

      expect(await cli.run(argv)).toEqual({
        code: 0,
        out: [`${String(id)}. 낭인 — 두목 가람, 보조금 ${String(units)}만 냥`, '만들었습니다'],
        err: [],
      })
      expect(await cli.repo.listFamilies()).toEqual([
        makeFamily({ id, subsidyUnits: units, createdAt: CLI_NOW, updatedAt: CLI_NOW }),
      ])
      expect(await cli.repo.listMembershipsOf(id)).toEqual([
        { characterId: 'c-garam', familyId: id, status: 'member', since: CLI_NOW },
      ])
    })

    it.each<{ name: string; args: string[]; line: string }>([
      { name: '번호 0', args: ['0', '낭인', '가람', '1'], line: '번호는 1~15 정수여야 합니다' },
      { name: '번호 16', args: ['16', '낭인', '가람', '1'], line: '번호는 1~15 정수여야 합니다' },
      { name: '번호 1a', args: ['1a', '낭인', '가람', '1'], line: '번호는 1~15 정수여야 합니다' },
      { name: '15바이트 이름', args: ['1', 'a'.repeat(15), '가람', '1'], line: NAME_RULE },
      { name: '빈 이름', args: ['1', '', '가람', '1'], line: NAME_RULE },
      { name: '해체 표시 이름', args: ['1', '*해체*', '가람', '1'], line: NAME_RULE },
      {
        name: '보조금 10001',
        args: ['1', '낭인', '가람', '10001'],
        line: '보조금은 0~10000 정수여야 합니다',
      },
      {
        name: '음수 보조금',
        args: ['1', '낭인', '가람', '-1'],
        line: '보조금은 0~10000 정수여야 합니다',
      },
      {
        name: '없는 두목',
        args: ['1', '낭인', '라온', '1'],
        line: '두목으로 지정할 캐릭터가 없습니다: 라온',
      },
      {
        name: '빈 두목 이름',
        args: ['1', '낭인', '', '1'],
        line: '두목으로 지정할 캐릭터가 없습니다: ',
      },
      {
        name: '삭제된 두목',
        args: ['1', '낭인', '다솜', '1'],
        line: '두목으로 지정할 캐릭터가 없습니다: 다솜',
      },
      {
        name: '대소문자만 다른 두목',
        args: ['1', '낭인', 'ronin', '1'],
        line: '두목으로 지정할 캐릭터가 없습니다: ronin (대소문자만 다른 이름: Ronin)',
      },
    ])('$name이면 --yes가 있어도 거부하고 쓰지 않는다', async ({ args, line }) => {
      expect(await cli.run(['create', ...args, '--yes'])).toEqual(rejected(line))
      expect(await cli.repo.listFamilies()).toEqual([])
    })

    it('쓰는 중인 번호면 거부하고 원래 문서를 둔다', async () => {
      await cli.repo.putFamily(makeFamily())

      expect(await cli.run(['create', '1', '무영문', '나래', '1', '--yes'])).toEqual(
        rejected('1번은 쓰는 중인 번호입니다: 낭인'),
      )
      expect(await cli.repo.listFamilies()).toEqual([makeFamily()])
    })

    it('다른 번호가 같은 이름을 쓰면 해체된 패거리여도 거부한다', async () => {
      const taken = makeFamily({ id: 2, dissolved: true })
      await cli.repo.putFamily(taken)

      expect(await cli.run(['create', '1', '낭인', '가람', '1', '--yes'])).toEqual(
        rejected('2번 패거리가 이미 쓰는 이름입니다: 낭인'),
      )
      expect(await cli.repo.listFamilies()).toEqual([taken])
    })

    it('해체된 번호는 덮어쓴다고 알리고, 덮어쓸 때 남은 행을 지운다', async () => {
      const old = makeFamily({ dissolved: true })
      await cli.repo.putFamily(old)
      await cli.repo.insertApplicant('c-garam', 1, SINCE)
      await cli.repo.insertApplicant('c-narae', 1, SINCE)
      const argv = ['create', '1', '낭인', '가람', '3']

      expect(await cli.run(argv)).toEqual({
        code: 1,
        out: [
          '1. 낭인 — 두목 가람, 보조금 3만 냥',
          '해체된 패거리를 덮어씁니다',
          '접속 중인 옛 소속원은 다음 접속이나 패거리 명령 때까지 새 패거리 소속으로 보인다',
          '미리 보기 — --yes를 붙이면 만듭니다',
        ],
        err: [],
      })
      expect(await cli.repo.getFamily(1)).toEqual(old)

      expect((await cli.run([...argv, '--yes'])).code).toBe(0)
      expect(await cli.repo.getFamily(1)).toEqual(
        makeFamily({ subsidyUnits: 3, createdAt: CLI_NOW, updatedAt: CLI_NOW }),
      )
      expect(await cli.repo.listMembershipsOf(1)).toEqual([
        { characterId: 'c-garam', familyId: 1, status: 'member', since: CLI_NOW },
      ])
    })

    it('확인한 뒤 두목이 다른 패거리에 들어갔으면 성공으로 끝내지 않는다', async () => {
      const raced = new FamilyRepository(cli.db)
      vi.spyOn(raced, 'findMembership').mockResolvedValue(null)
      await cli.repo.insertApplicant('c-garam', 2, SINCE)

      const result = await cli.run(['create', '1', '낭인', '가람', '1', '--yes'], raced)

      expect(result.code).toBe(1)
      expect(result.err).toEqual([
        '두목이 그 사이 다른 패거리에 들어가 소속을 넣지 못했습니다(가람). 정리한 뒤 boss 1 가람 --yes를 실행하세요',
      ])
      expect((await cli.repo.findMembership('c-garam'))?.familyId).toBe(2)
    })
  })

  it.each([
    { status: 'member' as const, label: '소속' },
    { status: 'applicant' as const, label: '신청' },
  ])(
    '두목이 다른 패거리에 $label 중이면 create와 boss 모두 거부한다',
    async ({ status, label }) => {
      await cli.repo.putFamily(makeFamily({ bossName: '나래' }))
      if (status === 'member') await cli.repo.upsertBossMembership('c-garam', 2, SINCE)
      else await cli.repo.insertApplicant('c-garam', 2, SINCE)
      const refusal = rejected(
        `두목이 2번 패거리에 ${label} 중입니다(가람). 그쪽을 먼저 정리하세요`,
      )

      expect(await cli.run(['create', '3', '무영문', '가람', '1', '--yes'])).toEqual(refusal)
      expect(await cli.run(['boss', '1', '가람', '--yes'])).toEqual(refusal)
      expect(await cli.repo.listFamilies()).toEqual([makeFamily({ bossName: '나래' })])
    },
  )

  describe('boss', () => {
    it('--yes가 없으면 바뀔 두목만 보이고 쓰지 않는다', async () => {
      await cli.repo.putFamily(makeFamily())

      expect(await cli.run(['boss', '1', '나래'])).toEqual({
        code: 1,
        out: ['1. 낭인: 두목 가람 → 나래', '미리 보기 — --yes를 붙이면 바꿉니다'],
        err: [],
      })
      expect(await cli.repo.getFamily(1)).toEqual(makeFamily())
      expect(await cli.repo.findMembership('c-narae')).toBeNull()
    })

    it('신청자를 두목으로 올리고 옛 두목은 패거리원으로 남긴다', async () => {
      await cli.repo.putFamily(makeFamily())
      await cli.repo.upsertBossMembership('c-garam', 1, SINCE)
      await cli.repo.insertApplicant('c-narae', 1, SINCE)

      expect(await cli.run(['boss', '1', '나래', '--yes'])).toEqual({
        code: 0,
        out: ['1. 낭인: 두목 가람 → 나래', '바꿨습니다'],
        err: [],
      })
      expect(await cli.repo.getFamily(1)).toEqual(
        makeFamily({ bossName: '나래', updatedAt: CLI_NOW }),
      )
      expect(await cli.repo.listMembershipsOf(1)).toEqual([
        { characterId: 'c-garam', familyId: 1, status: 'member', since: SINCE },
        { characterId: 'c-narae', familyId: 1, status: 'member', since: SINCE },
      ])
    })

    it('해체한 패거리면 거부한다', async () => {
      await cli.repo.putFamily(makeFamily({ dissolved: true }))

      expect(await cli.run(['boss', '1', '나래', '--yes'])).toEqual(
        rejected('1번 패거리는 해체된 상태입니다: 낭인'),
      )
      expect(await cli.repo.findMembership('c-narae')).toBeNull()
    })

    it('확인한 뒤 새 두목이 다른 패거리에 들어갔으면 두목을 바꾸지 않는다', async () => {
      const raced = new FamilyRepository(cli.db)
      vi.spyOn(raced, 'findMembership').mockResolvedValue(null)
      await cli.repo.putFamily(makeFamily())
      await cli.repo.insertApplicant('c-narae', 2, SINCE)

      expect((await cli.run(['boss', '1', '나래', '--yes'], raced)).code).toBe(1)
      expect(await cli.repo.getFamily(1)).toEqual(makeFamily())
    })

    it('두목을 바꾸는 사이 새 두목의 소속 행이 지워졌으면 다시 넣는다', async () => {
      const raced = new FamilyRepository(cli.db)
      await cli.repo.putFamily(makeFamily())
      await cli.repo.upsertBossMembership('c-narae', 1, SINCE)
      vi.spyOn(raced, 'setBoss').mockImplementationOnce(async (...args) => {
        await cli.repo.removeMember('c-narae', 1)
        return cli.repo.setBoss(...args)
      })

      expect((await cli.run(['boss', '1', '나래', '--yes'], raced)).code).toBe(0)
      expect((await cli.repo.getFamily(1))?.bossName).toBe('나래')
      expect((await cli.repo.findMembership('c-narae'))?.status).toBe('member')
    })
  })
})
