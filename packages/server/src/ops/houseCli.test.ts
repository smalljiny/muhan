import { MongoClient } from 'mongodb'
import { beforeEach, describe, expect, it } from 'vitest'
import { HouseRepository } from '../repo/houseRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { CLI_NOW, setupHouseCli } from './houseCli.testutil.js'

const SINCE = new Date(Date.UTC(2026, 11, 20))
const LATER = new Date(Date.UTC(2026, 11, 21))

const PREVIEW_ASSIGN = '미리 보기 — --yes를 붙이면 번호를 줍니다'
const PREVIEW_RELEASE = '미리 보기 — --yes를 붙이면 번호를 거둡니다'
const REFLECTED = '서버가 떠 있으면 60초 안에 반영된다'
const ROOMS_OF_5 = ['방 2개', '  3401. 침실', '  3402. 작은 아파트의 거실']

const rejected = (line: string) => ({ code: 1, out: [], err: [line] })

describe('runHouseCli (integration)', () => {
  const cli = setupHouseCli('muhan_house_cli_test')

  beforeEach(async () => {
    const seeds = [
      makeCharacter({ _id: 'c-garam', name: '가람' }),
      makeCharacter({ _id: 'c-narae', name: '나래' }),
      makeCharacter({ _id: 'c-ronin', name: 'Ronin' }),
      makeCharacter({ _id: 'c-dead', name: '다솜', status: 'deleted' }),
    ]
    await Promise.all(seeds.map((seed) => cli.characters.insert(seed)))
  })

  describe('list', () => {
    it('거주자가 없으면 없음을 찍고 0이다', async () => {
      expect(await cli.run(['list'])).toEqual({ code: 0, out: ['거주자 없음'], err: [] })
    })

    it('번호 순서로 적고 삭제된 캐릭터는 (삭제됨)과 id로 적는다', async () => {
      await cli.repo.assignResident('c-garam', 7, SINCE)
      await cli.repo.assignResident('c-dead', 5, LATER)
      await cli.repo.assignResident('c-narae', 5, SINCE)
      await cli.repo.assignResident('c-gone', 100, SINCE)

      expect(await cli.run(['list'])).toEqual({
        code: 0,
        out: [
          '5. 나래 — 받은 때 2026-12-20T00:00:00.000Z',
          '5. (삭제됨) c-dead — 받은 때 2026-12-21T00:00:00.000Z',
          '7. 가람 — 받은 때 2026-12-20T00:00:00.000Z',
          '100. (삭제됨) c-gone — 받은 때 2026-12-20T00:00:00.000Z',
        ],
        err: [],
      })
    })
  })

  describe('show', () => {
    it('그 번호의 방 전부와 거주자, 명단을 적는다', async () => {
      await cli.repo.assignResident('c-garam', 5, SINCE)
      await cli.repo.assignResident('c-dead', 5, LATER)
      await cli.repo.assignResident('c-narae', 7, SINCE)
      await cli.repo.saveInvites(5, ['손님', 'Bob'], SINCE)
      await cli.repo.saveInvites(7, ['남'], SINCE)

      expect(await cli.run(['show', '5'])).toEqual({
        code: 0,
        out: [
          '5번 집',
          ...ROOMS_OF_5,
          '거주자 2명',
          '  가람 — 받은 때 2026-12-20T00:00:00.000Z',
          '  (삭제됨) c-dead — 받은 때 2026-12-21T00:00:00.000Z',
          '초대 명단 2명',
          '  손님',
          '  Bob',
        ],
        err: [],
      })
    })

    it('거주자와 명단이 없으면 없다고 적는다', async () => {
      expect(await cli.run(['show', '7'])).toEqual({
        code: 0,
        out: ['7번 집', '방 1개', '  3387. 다락방', '거주자 없음', '초대 명단 없음'],
        err: [],
      })
    })
  })

  describe('assign', () => {
    it('--yes가 없으면 방, 지금 거주자, 남은 명단을 보이고 쓰지 않고 1이다', async () => {
      await cli.repo.assignResident('c-narae', 5, SINCE)
      await cli.repo.assignResident('c-dead', 5, LATER)
      await cli.repo.saveInvites(5, ['손님'], SINCE)
      const before = await cli.repo.listResidents()

      expect(await cli.run(['assign', '5', '가람'])).toEqual({
        code: 1,
        out: [
          '가람: 번호 없음 → 5번',
          ...ROOMS_OF_5,
          '지금 거주자 2명',
          '  나래 — 받은 때 2026-12-20T00:00:00.000Z',
          '  (삭제됨) c-dead — 받은 때 2026-12-21T00:00:00.000Z',
          '남은 명단 1명',
          '  손님',
          PREVIEW_ASSIGN,
        ],
        err: [],
      })
      expect(await cli.repo.listResidents()).toEqual(before)
    })

    it('다른 번호를 가진 사람이면 미리 보기에 바뀌는 번호가 나온다', async () => {
      await cli.repo.assignResident('c-garam', 7, SINCE)

      expect(await cli.run(['assign', '5', '가람'])).toEqual({
        code: 1,
        out: [
          '가람: 7번 → 5번',
          ...ROOMS_OF_5,
          '지금 거주자 없음',
          '남은 명단 없음',
          PREVIEW_ASSIGN,
        ],
        err: [],
      })
      expect(await cli.repo.listResidents()).toEqual([
        { characterId: 'c-garam', houseId: 7, since: SINCE },
      ])
    })

    it('--yes가 있으면 번호를 바꾸고 명단은 그대로 두며 반영 시점을 적는다', async () => {
      await cli.repo.assignResident('c-garam', 7, SINCE)
      await cli.repo.assignResident('c-narae', 5, SINCE)
      await cli.repo.saveInvites(5, ['손님'], SINCE)
      const invites = await cli.repo.listInvites()

      expect(await cli.run(['assign', '5', '가람', '--yes'])).toEqual({
        code: 0,
        out: ['가람: 7번 → 5번', '번호를 주었습니다', REFLECTED],
        err: [],
      })
      expect(await cli.repo.listResidents()).toEqual([
        { characterId: 'c-narae', houseId: 5, since: SINCE },
        { characterId: 'c-garam', houseId: 5, since: CLI_NOW },
      ])
      expect(await cli.repo.listInvites()).toEqual(invites)
    })

    it.each([[[]], [['--yes']]])(
      '이미 같은 번호면 다시 쓰지 않고 1이다(%j)',
      async (flags: string[]) => {
        await cli.repo.assignResident('c-garam', 5, SINCE)

        expect(await cli.run(['assign', '5', '가람', ...flags])).toEqual(
          rejected('이미 5번을 가진 캐릭터입니다: 가람'),
        )
        expect(await cli.repo.listResidents()).toEqual([
          { characterId: 'c-garam', houseId: 5, since: SINCE },
        ])
      },
    )
  })

  describe('release', () => {
    beforeEach(async () => {
      await cli.repo.assignResident('c-garam', 5, SINCE)
      await cli.repo.assignResident('c-narae', 5, SINCE)
    })

    it('--yes가 없으면 거둘 번호와 남은 명단을 보이고 쓰지 않고 1이다', async () => {
      await cli.repo.saveInvites(5, ['가람', '손님'], SINCE)
      await cli.repo.saveInvites(7, ['다른손님'], SINCE)

      expect(await cli.run(['release', '가람'])).toEqual({
        code: 1,
        out: ['가람: 5번 → 번호 없음', '남은 명단 2명', '  가람', '  손님', PREVIEW_RELEASE],
        err: [],
      })
      expect(await cli.repo.listResidents()).toHaveLength(2)
    })

    it('명단이 비었으면 남은 명단이 없다고 보인다', async () => {
      expect((await cli.run(['release', '가람'])).out).toEqual([
        '가람: 5번 → 번호 없음',
        '남은 명단 없음',
        PREVIEW_RELEASE,
      ])
    })

    it('--yes가 있으면 그 사람의 번호만 거두고 명단은 남기며 반영 시점을 적는다', async () => {
      await cli.repo.saveInvites(5, ['손님'], SINCE)

      expect(await cli.run(['release', '가람', '--yes'])).toEqual({
        code: 0,
        out: ['가람: 5번 → 번호 없음', '번호를 거두었습니다', REFLECTED],
        err: [],
      })
      expect(await cli.repo.listResidents()).toEqual([
        { characterId: 'c-narae', houseId: 5, since: SINCE },
      ])
      expect(await cli.repo.listInvites()).toHaveLength(1)
    })

    it.each([[[]], [['--yes']]])('번호가 없는 캐릭터면 거부한다(%j)', async (flags: string[]) => {
      expect(await cli.run(['release', 'Ronin', ...flags])).toEqual(
        rejected('번호가 없는 캐릭터입니다: Ronin'),
      )
      expect(await cli.repo.listResidents()).toHaveLength(2)
    })
  })

  describe.each([{ command: ['assign', '5'] }, { command: ['release'] }])(
    '$command의 이름',
    ({ command }) => {
      it.each([
        { name: '없는 이름', typed: '라온', line: '캐릭터가 없습니다: 라온' },
        { name: '빈 이름', typed: '', line: '캐릭터가 없습니다: ' },
        { name: '삭제된 캐릭터', typed: '다솜', line: '캐릭터가 없습니다: 다솜' },
        {
          name: '대소문자만 다른 이름',
          typed: 'ronin',
          line: '캐릭터가 없습니다: ronin (대소문자만 다른 이름: Ronin)',
        },
      ])('$name이면 거부하고 쓰지 않는다', async ({ typed, line }) => {
        await cli.repo.assignResident('c-ronin', 7, SINCE)
        await cli.repo.assignResident('c-dead', 7, SINCE)
        const before = await cli.repo.listResidents()

        expect(await cli.run([...command, typed, '--yes'])).toEqual(rejected(line))
        expect(await cli.repo.listResidents()).toEqual(before)
      })
    },
  )

  it('닿지 않는 DB면 DB 오류 한 줄과 2다', async () => {
    const client = new MongoClient('mongodb://127.0.0.1:1', { serverSelectionTimeoutMS: 50 })
    const { code, out, err } = await cli.run(['list'], new HouseRepository(client.db('none')))
    await client.close()

    expect({ code, out }).toEqual({ code: 2, out: [] })
    expect(err).toEqual([expect.stringMatching(/^DB 오류: /)])
  })
})
