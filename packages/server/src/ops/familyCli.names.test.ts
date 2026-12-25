import { containsForbiddenNameChars } from 'shared'
import { describe, expect, it, vi } from 'vitest'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import type { Family, FamilyMembership, FamilyRepository } from '../repo/familyRepository.js'
import type { CharacterRepository } from '../repo/characterRepository.js'
import { runFamilyCli } from './familyCli.js'

/**
 * `ops:family`가 이름을 찍는 자리(ops-output-hygiene 스펙 §3.1). 줄바꿈이 든 패거리 이름과 저장 경합은 실
 * 저장소로 만들 수 없어 가짜 저장소를 쓴다. 숨은 문자는 이스케이프로만 적는다.
 */

interface Name {
  readonly raw: string
  readonly shown: string
}
const FAMILY: Name = { raw: '낭\u2800\n인', shown: '낭\\u2800\\u000a인' }
const OLD_BOSS: Name = { raw: '가\u{1D159}\u001B람', shown: '가\\ud834\\udd59\\u001b람' }
const NEW_BOSS: Name = { raw: 'Na\uFFFC\nrae', shown: 'Na\\ufffc\\u000arae' }
/** 새 두목과 첫 글자의 대소문자만 다른 인자. */
const TYPED: Name = { raw: 'na\uFFFC\nrae', shown: 'na\\ufffc\\u000arae' }
const MISSING: Name = { raw: '라\u200B\n온\\', shown: '라\\u200b\\u000a온\\\\' }
/** 인자 검증을 지나는 새 패거리 이름 — 금지하지 않는 서식 문자와 역슬래시. */
const NEW_FAMILY: Name = { raw: '무\u0600\\영', shown: '무\\u0600\\\\영' }

const NOW = new Date(Date.UTC(2026, 11, 23))
const TARGET = 'family_cli (test)'
const BOSS_ID = 'c-boss'
const STORED = makeFamily({ name: FAMILY.raw, bossName: OLD_BOSS.raw })
const DISSOLVED: Family = { ...STORED, dissolved: true }

interface State {
  readonly families?: readonly Family[]
  /** 새 두목이 이미 가진 소속·신청 행. */
  readonly membership?: Pick<FamilyMembership, 'familyId' | 'status'>
  /** 확인한 뒤 새 두목이 다른 패거리에 들어갔다. */
  readonly raced?: boolean
}

async function run(argv: readonly string[], state: State = {}) {
  const { families = [STORED], membership, raced = false } = state
  const repo = {
    init: vi.fn<FamilyRepository['init']>().mockResolvedValue(),
    listFamilies: vi.fn<FamilyRepository['listFamilies']>().mockResolvedValue(families),
    getFamily: vi.fn<FamilyRepository['getFamily']>((id) =>
      Promise.resolve(families.find((family) => family.id === id) ?? null),
    ),
    findFamilyByName: vi.fn<FamilyRepository['findFamilyByName']>((name) =>
      Promise.resolve(families.find((family) => family.name === name) ?? null),
    ),
    findMembership: vi
      .fn<FamilyRepository['findMembership']>()
      .mockResolvedValue(
        membership === undefined ? null : { characterId: BOSS_ID, since: NOW, ...membership },
      ),
    listMembershipsOf: vi.fn<FamilyRepository['listMembershipsOf']>().mockResolvedValue([]),
    countMemberships: vi
      .fn<FamilyRepository['countMemberships']>()
      .mockResolvedValue({ members: 0, applicants: 0 }),
    putFamily: vi.fn<FamilyRepository['putFamily']>().mockResolvedValue(),
    setBoss: vi.fn<FamilyRepository['setBoss']>().mockResolvedValue(true),
    setSubsidy: vi.fn<FamilyRepository['setSubsidy']>().mockResolvedValue(true),
    dissolveFamily: vi.fn<FamilyRepository['dissolveFamily']>().mockResolvedValue(0),
    upsertBossMembership: vi
      .fn<FamilyRepository['upsertBossMembership']>()
      .mockResolvedValue(!raced),
  }
  const findActiveByName = vi.fn<CharacterRepository['findActiveByName']>((name) =>
    Promise.resolve(
      name === NEW_BOSS.raw || name === TYPED.raw ? { _id: BOSS_ID, name: NEW_BOSS.raw } : null,
    ),
  )
  const out: string[] = []
  const err: string[] = []
  const code = await runFamilyCli(argv, {
    parseEnv: () => ({ ok: true, env: { MONGODB_URI: '', MONGODB_DB_NAME: '' } }),
    connect: () =>
      Promise.resolve({
        repo,
        characters: { findActiveByName },
        target: TARGET,
        close: () => Promise.resolve(),
      }),
    now: () => NOW,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  })
  const printed = { code, out, err: err.filter((line) => line !== `대상 DB: ${TARGET}`) }
  return { printed, repo, findActiveByName }
}

const TITLE = `1. ${FAMILY.shown}`
const LINE = `${TITLE} — 두목 ${OLD_BOSS.shown}, 보조금 10만 냥`
const NEW_LINE = `2. ${NEW_FAMILY.shown} — 두목 ${NEW_BOSS.shown}, 보조금 3만 냥`
const BOSS_CHANGE = `${TITLE}: 두목 ${OLD_BOSS.shown} → ${NEW_BOSS.shown}`
const SUBSIDY_CHANGE = `${TITLE}: 보조금 10만 냥 → 25만 냥`
const preview = (action: string) => `미리 보기 — --yes를 붙이면 ${action}`

const CREATE = ['create', '2', NEW_FAMILY.raw, NEW_BOSS.raw, '3']
const BOSS = ['boss', '1', NEW_BOSS.raw]

describe('ops:family가 찍는 이름', () => {
  it.each<{ name: string; argv: string[]; code: number; out: string[]; state?: State }>([
    { name: 'list', argv: ['list'], code: 0, out: [`${LINE}, 인원 0명, 신청 0명`] },
    {
      name: 'list의 해체한 패거리',
      argv: ['list'],
      state: { families: [DISSOLVED] },
      code: 0,
      out: [`${TITLE} (해체) — 두목 ${OLD_BOSS.shown}, 보조금 10만 냥, 인원 0명, 신청 0명`],
    },
    {
      name: 'list의 접속 문자열처럼 생긴 저장된 이름',
      argv: ['list'],
      state: { families: [{ ...STORED, name: 'mongodb://a' }] },
      code: 0,
      out: [`1. mongodb://a — 두목 ${OLD_BOSS.shown}, 보조금 10만 냥, 인원 0명, 신청 0명`],
    },
    {
      name: 'show',
      argv: ['show', '1'],
      code: 0,
      out: [
        `${LINE}, 인원 0명, 신청 0명`,
        '만든 시각 2026-12-22T00:00:00.000Z, 고친 시각 2026-12-22T00:00:00.000Z',
      ],
    },
    { name: 'create 미리 보기', argv: CREATE, code: 1, out: [NEW_LINE, preview('만듭니다')] },
    {
      name: 'create 결과',
      argv: [...CREATE, '--yes'],
      code: 0,
      out: [NEW_LINE, '만들었습니다'],
    },
    { name: 'boss 미리 보기', argv: BOSS, code: 1, out: [BOSS_CHANGE, preview('바꿉니다')] },
    { name: 'boss 결과', argv: [...BOSS, '--yes'], code: 0, out: [BOSS_CHANGE, '바꿨습니다'] },
    {
      name: 'subsidy 미리 보기',
      argv: ['subsidy', '1', '25'],
      code: 1,
      out: [SUBSIDY_CHANGE, preview('바꿉니다')],
    },
    {
      name: 'subsidy 결과',
      argv: ['subsidy', '1', '25', '--yes'],
      code: 0,
      out: [SUBSIDY_CHANGE, '바꿨습니다'],
    },
    {
      name: 'dissolve 미리 보기',
      argv: ['dissolve', '1'],
      code: 1,
      out: [
        `${LINE}, 인원 0명, 신청 0명`,
        '지워질 소속·신청 0건',
        '접속 중인 소속원은 1분 안에 풀린다',
        preview('해체합니다'),
      ],
    },
    {
      name: 'dissolve 결과',
      argv: ['dissolve', '1', '--yes'],
      code: 0,
      out: [`${TITLE} 해체 — 지운 소속·신청 0건`],
    },
  ])('$name의 숨은 문자를 드러낸다', async ({ argv, state, code, out }) => {
    const { printed } = await run(argv, state)

    expect(printed).toEqual({ code, out, err: [] })
    expect(printed.out.some(containsForbiddenNameChars)).toBe(false)
  })

  it.each<{ name: string; argvs: string[][]; line: string; state?: State }>([
    {
      name: '해체한 패거리',
      argvs: [BOSS, ['subsidy', '1', '25']],
      state: { families: [DISSOLVED] },
      line: `1번 패거리는 해체된 상태입니다: ${FAMILY.shown}`,
    },
    {
      name: '없는 두목',
      argvs: [
        ['create', '2', NEW_FAMILY.raw, MISSING.raw, '3'],
        ['boss', '1', MISSING.raw],
      ],
      line: `두목으로 지정할 캐릭터가 없습니다: ${MISSING.shown}`,
    },
    {
      name: '대소문자만 다른 두목',
      argvs: [
        ['create', '2', NEW_FAMILY.raw, TYPED.raw, '3'],
        ['boss', '1', TYPED.raw],
      ],
      line: `두목으로 지정할 캐릭터가 없습니다: ${TYPED.shown} (대소문자만 다른 이름: ${NEW_BOSS.shown})`,
    },
    {
      name: '다른 패거리의 소속',
      argvs: [CREATE, BOSS],
      state: { membership: { familyId: 3, status: 'member' } },
      line: `두목이 3번 패거리에 소속 중입니다(${NEW_BOSS.shown}). 그쪽을 먼저 정리하세요`,
    },
    {
      name: '다른 패거리의 신청',
      argvs: [CREATE, BOSS],
      state: { membership: { familyId: 3, status: 'applicant' } },
      line: `두목이 3번 패거리에 신청 중입니다(${NEW_BOSS.shown}). 그쪽을 먼저 정리하세요`,
    },
    {
      name: '쓰는 중인 번호',
      argvs: [['create', '1', NEW_FAMILY.raw, NEW_BOSS.raw, '3']],
      line: `1번은 쓰는 중인 번호입니다: ${FAMILY.shown}`,
    },
    {
      name: '이미 쓰는 이름',
      argvs: [CREATE],
      state: { families: [{ ...STORED, id: 4, name: NEW_FAMILY.raw }] },
      line: `4번 패거리가 이미 쓰는 이름입니다: ${NEW_FAMILY.shown}`,
    },
  ])('거부 문구($name)의 숨은 문자를 드러낸다', async ({ argvs, state, line }) => {
    for (const argv of argvs) {
      const { printed } = await run(argv, state)

      expect(printed).toEqual({ code: 1, out: [], err: [line] })
      expect(containsForbiddenNameChars(line)).toBe(false)
    }
  })

  it.each([
    { name: 'create', id: 2, argv: [...CREATE, '--yes'] },
    { name: 'boss', id: 1, argv: [...BOSS, '--yes'] },
  ])('$name의 소속 경합 거부는 괄호 안에만 이름을 드러낸다', async ({ id, argv }) => {
    const { printed } = await run(argv, { raced: true })

    expect(printed).toEqual({
      code: 1,
      out: [],
      err: [
        `두목이 그 사이 다른 패거리에 들어가 소속을 넣지 못했습니다(${NEW_BOSS.shown}). 정리한 뒤 같은 두목 이름으로 boss ${String(id)} <두목> --yes를 실행하세요`,
      ],
    })
    const [, command] = printed.err.join('\n').split('정리한 뒤')
    expect(command).toContain(`boss ${String(id)} `)
    expect(command).not.toContain(NEW_BOSS.raw)
    expect(command).not.toContain(NEW_BOSS.shown)
  })

  it('create는 원래 이름으로 찾고 저장한다', async () => {
    const { printed, repo, findActiveByName } = await run([...CREATE, '--yes'])

    expect(printed.code).toBe(0)
    expect(repo.findFamilyByName.mock.calls).toEqual([[NEW_FAMILY.raw]])
    expect(findActiveByName.mock.calls).toEqual([[NEW_BOSS.raw]])
    expect(repo.putFamily.mock.calls).toEqual([
      [
        makeFamily({
          id: 2,
          name: NEW_FAMILY.raw,
          bossName: NEW_BOSS.raw,
          subsidyUnits: 3,
          createdAt: NOW,
          updatedAt: NOW,
        }),
      ],
    ])
  })

  it('boss는 원래 이름으로 찾고 저장한다', async () => {
    const { printed, repo, findActiveByName } = await run([...BOSS, '--yes'])

    expect(printed.code).toBe(0)
    expect(findActiveByName.mock.calls).toEqual([[NEW_BOSS.raw]])
    expect(repo.setBoss.mock.calls).toEqual([[1, NEW_BOSS.raw, NOW]])
  })
})
