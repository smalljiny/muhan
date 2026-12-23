import { beforeEach, describe, expect, it } from 'vitest'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { CLI_NOW, rejected, setupFamilyCli } from './familyCli.testutil.js'

/** 해체한 번호의 재사용 대기(family-membership-hardening 스펙 §3.5). */

const WAIT_MS = 5 * 60_000
const CREATE = ['create', '1', '무영문', '나래', '3']
const PREVIEWED = {
  code: 1,
  out: [
    '1. 무영문 — 두목 나래, 보조금 3만 냥',
    '해체된 패거리를 덮어씁니다',
    '미리 보기 — --yes를 붙이면 만듭니다',
  ],
  err: [],
}
const CREATED = {
  code: 0,
  out: ['1. 무영문 — 두목 나래, 보조금 3만 냥', '만들었습니다'],
  err: [],
}

const tooSoon = (seconds: number) =>
  rejected(
    `1번은 해체한 지 5분이 지나야 다시 쓸 수 있습니다. ${String(seconds)}초 뒤에 다시 하세요`,
  )

describe('runFamilyCli 해체한 번호의 재사용 (integration)', () => {
  const cli = setupFamilyCli('muhan_family_cli_reuse_test')

  /** 첫 해체(`CLI_NOW`)에서 `ms`가 지난 시각에 명령을 돌린다. */
  const runAfter = (ms: number, ...argv: readonly string[]) =>
    cli.run(argv, cli.repo, new Date(CLI_NOW.getTime() + ms))

  beforeEach(async () => {
    await cli.characters.insert(makeCharacter({ _id: 'c-narae', name: '나래' }))
    await cli.repo.putFamily(makeFamily())
    await cli.repo.upsertBossMembership('c-garam', 1, CLI_NOW)
    expect((await runAfter(0, 'dissolve', '1', '--yes')).code).toBe(0)
  })

  it.each([
    { name: '해체 직후', ms: 0, seconds: 300 },
    { name: '4분 59초 뒤', ms: WAIT_MS - 1_000, seconds: 1 },
    { name: '4분 59.5초 뒤', ms: WAIT_MS - 500, seconds: 1 },
    { name: '4분 58.999초 뒤', ms: WAIT_MS - 1_001, seconds: 2 },
  ])('$name에는 미리 보기와 --yes 모두 거부하고 DB를 그대로 둔다', async ({ ms, seconds }) => {
    const dissolved = await cli.repo.getFamily(1)
    // 해체와 겹쳐 늦게 들어온 신청 — 거부한 명령은 이 행도 지우지 않는다.
    await cli.repo.insertApplicant('c-late', 1, CLI_NOW)
    const rows = await cli.repo.listMembershipsOf(1)

    expect(await runAfter(ms, ...CREATE)).toEqual(tooSoon(seconds))
    expect(await runAfter(ms, ...CREATE, '--yes')).toEqual(tooSoon(seconds))
    expect(await cli.repo.listFamilies()).toEqual([dissolved])
    expect(await cli.repo.listMembershipsOf(1)).toEqual(rows)
    expect(await cli.repo.findMembership('c-narae')).toBeNull()
  })

  it('정확히 5분 뒤에는 미리 보기와 창설이 된다', async () => {
    expect(await runAfter(WAIT_MS, ...CREATE)).toEqual(PREVIEWED)
    expect(await runAfter(WAIT_MS, ...CREATE, '--yes')).toEqual(CREATED)
    expect((await cli.repo.findMembership('c-narae'))?.familyId).toBe(1)
  })

  it('이미 해체한 번호를 다시 해체하면 새로 기다린다', async () => {
    expect((await runAfter(WAIT_MS - 1_000, 'dissolve', '1', '--yes')).code).toBe(0)

    expect(await runAfter(WAIT_MS, ...CREATE, '--yes')).toEqual(tooSoon(299))
    expect(await runAfter(2 * WAIT_MS - 1_000, ...CREATE, '--yes')).toEqual(CREATED)
  })

  it('해체한 적 없는 번호는 기다리지 않는다', async () => {
    expect((await runAfter(0, 'create', '2', '무영문', '나래', '3', '--yes')).code).toBe(0)
  })

  it('쓰는 중인 번호를 대기보다, 대기를 이름 겹침보다 먼저 알린다', async () => {
    await cli.repo.putFamily(makeFamily({ id: 2, name: '무영문', updatedAt: CLI_NOW }))

    expect(await runAfter(0, 'create', '2', '새이름', '나래', '3')).toEqual(
      rejected('2번은 쓰는 중인 번호입니다: 무영문'),
    )
    expect(await runAfter(0, ...CREATE)).toEqual(tooSoon(300))
    expect(await runAfter(WAIT_MS, ...CREATE)).toEqual(
      rejected('2번 패거리가 이미 쓰는 이름입니다: 무영문'),
    )
  })
})
