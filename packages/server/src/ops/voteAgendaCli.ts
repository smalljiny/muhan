import { VOTE_CHOICES } from 'shared'
import type { VoteAgenda, VoteBallot, VoteRepository } from '../repo/voteRepository.js'
import { parseAgendaText } from '../vote/agendaText.js'

/**
 * 안건 운영 CLI `ops:vote`의 본체(vote-booth-ballot 스펙 §3.4, D12).
 *
 * 원본에는 안건 등록·집계 명령이 없어 운영자가 `ISSUE`와 `vote/` 파일을 손으로 다뤘다. 이 모듈이 그
 * 일을 대신한다. 분기는 모두 여기에 두고 출력·파일 읽기를 주입받는다 — 진입점(`voteAgendaMain.ts`)은
 * 연결만 한다. 서버는 안건을 캐시하지 않으므로 서버가 떠 있는 동안 돌려도 된다.
 */
interface VoteAgendaCliDeps {
  readonly repo: Pick<
    VoteRepository,
    | 'readAgenda'
    | 'replaceAgenda'
    | 'setAgendaOpen'
    | 'removeAgenda'
    | 'listBallots'
    | 'countBallots'
  >
  readonly readFile: (path: string) => Promise<string>
  readonly out: (line: string) => void
  readonly err: (line: string) => void
}

/** 종료 코드 — 0 성공, 1 사용법·상태(미리 보기 포함), 2 env·DB. */
const EXIT_OK = 0
const EXIT_REJECTED = 1
export const EXIT_FAILURE = 2

const CONFIRM_FLAG = '--yes'
const NO_AGENDA = '안건 없음'

const USAGE = [
  '사용법: ops:vote <하위 명령> [인자]',
  '  set <파일> [--yes]  안건 파일(UTF-8)을 등록·교체한다. 이전 투표를 지운다',
  '  show                현재 안건을 본다',
  '  close               투표를 마감한다. 투표는 남는다',
  '  open                마감한 투표를 다시 연다',
  '  tally               문항별 선택 수를 센다',
  '  remove [--yes]      안건과 모든 투표를 지운다',
  'set과 remove는 --yes가 없으면 미리 보기만 한다.',
  '파일의 상대 경로는 실행 디렉터리 기준이다(pnpm --filter server면 packages/server).',
] as const

/**
 * 오류 메시지에 섞여 들어올 수 있는 접속 문자열(비밀번호 포함). 스킴만 따옴표로 묶은 드라이버 안내
 * 문구(`"mongodb://"`)는 가리지 않는다.
 */
const CONNECTION_STRING_PATTERN = /mongodb(?:\+srv)?:\/\/[^\s"']\S*/g

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** DB 오류를 stderr 한 줄로 만든다. 접속 문자열은 가린다. */
export function dbErrorLine(error: unknown): string {
  const message = errorMessage(error)
    .replace(CONNECTION_STRING_PATTERN, '<접속 문자열>')
    .replace(/\s+/g, ' ')
  return `DB 오류: ${message}`
}

function agendaTitle({ revision, open }: VoteAgenda): string {
  return `안건 revision ${String(revision)} (${open ? '진행 중' : '마감'})`
}

function questionLine(question: string, index: number): string {
  return `${String(index + 1)}. ${question}`
}

function printLines(print: (line: string) => void, lines: readonly string[]): void {
  for (const line of lines) print(line)
}

function rejectUsage({ err }: VoteAgendaCliDeps): number {
  printLines(err, USAGE)
  return EXIT_REJECTED
}

async function readAgendaFile(path: string, { readFile, err }: VoteAgendaCliDeps) {
  let text: string
  try {
    text = await readFile(path)
  } catch (error) {
    err(`파일을 읽을 수 없습니다: ${errorMessage(error)}`)
    return null
  }
  const parsed = parseAgendaText(text)
  if (parsed.ok) return parsed
  err(`안건 파일 오류: ${parsed.error}`)
  return null
}

async function setAgenda(path: string, yes: boolean, deps: VoteAgendaCliDeps): Promise<number> {
  const { repo, out } = deps
  const parsed = await readAgendaFile(path, deps)
  if (parsed === null) return EXIT_REJECTED

  const { questions } = parsed
  const warnings = parsed.warnings.map((warning) => `경고: ${warning}`)
  if (!yes) {
    printLines(out, [
      ...questions.map(questionLine),
      ...warnings,
      `지워질 투표 ${String(await repo.countBallots())}건`,
      `미리 보기 — ${CONFIRM_FLAG}를 붙이면 등록합니다`,
    ])
    return EXIT_REJECTED
  }

  const { revision, removedBallots } = await repo.replaceAgenda(questions)
  printLines(out, [
    `안건 revision ${String(revision)} 등록 — 문항 ${String(questions.length)}개, 지운 투표 ${String(removedBallots)}건`,
    ...warnings,
  ])
  return EXIT_OK
}

async function showAgenda({ repo, out }: VoteAgendaCliDeps): Promise<number> {
  const agenda = await repo.readAgenda()
  printLines(
    out,
    agenda === null ? [NO_AGENDA] : [agendaTitle(agenda), ...agenda.questions.map(questionLine)],
  )
  return EXIT_OK
}

async function setOpen(open: boolean, { repo, out }: VoteAgendaCliDeps): Promise<number> {
  const agenda = (await repo.setAgendaOpen(open)) ? await repo.readAgenda() : null
  if (agenda === null) {
    out(NO_AGENDA)
    return EXIT_REJECTED
  }
  out(`안건 revision ${String(agenda.revision)}: ${open ? '진행' : '마감'}`)
  return EXIT_OK
}

/** 한 문항의 A~G 선택 수 줄. */
function countLine(ballots: readonly VoteBallot[], index: number): string {
  const counts = Array.from(VOTE_CHOICES, (choice) => {
    const count = ballots.filter((ballot) => ballot.choices[index] === choice).length
    return `${choice} ${String(count)}`
  })
  return `   ${counts.join('  ')}`
}

async function tallyBallots({ repo, out }: VoteAgendaCliDeps): Promise<number> {
  const agenda = await repo.readAgenda()
  if (agenda === null) {
    out(NO_AGENDA)
    return EXIT_REJECTED
  }
  const { questions } = agenda
  const ballots = await repo.listBallots(agenda.revision)
  // 길이가 문항 수와 다르면 선택과 문항이 대응하지 않는다. 정상 경로로는 생기지 않는다.
  const valid = ballots.filter(({ choices }) => choices.length === questions.length)
  const invalidCount = ballots.length - valid.length
  printLines(out, [
    `${agendaTitle(agenda)} — 투표 ${String(valid.length)}명`,
    ...questions.flatMap((question, index) => [
      questionLine(question, index),
      countLine(valid, index),
    ]),
    ...(invalidCount > 0 ? [`형식이 맞지 않는 투표 ${String(invalidCount)}건`] : []),
  ])
  return EXIT_OK
}

async function removeAgenda(yes: boolean, { repo, out }: VoteAgendaCliDeps): Promise<number> {
  if (!yes) {
    const agenda = await repo.readAgenda()
    printLines(out, [
      agenda === null ? NO_AGENDA : agendaTitle(agenda),
      `지워질 투표 ${String(await repo.countBallots())}건`,
      `미리 보기 — ${CONFIRM_FLAG}를 붙이면 삭제합니다`,
    ])
    return EXIT_REJECTED
  }
  const { removedBallots } = await repo.removeAgenda()
  out(`안건 삭제 — 지운 투표 ${String(removedBallots)}건`)
  return EXIT_OK
}

async function dispatch(argv: readonly string[], deps: VoteAgendaCliDeps): Promise<number> {
  const [command, ...args] = argv
  const yes = args.includes(CONFIRM_FLAG)
  const operands = args.filter((arg) => arg !== CONFIRM_FLAG)
  const [path] = operands

  if (command === 'set' && path !== undefined && operands.length === 1 && !path.startsWith('--')) {
    return setAgenda(path, yes, deps)
  }
  if (command === 'remove' && operands.length === 0) return removeAgenda(yes, deps)
  // 나머지 명령은 인자를 받지 않는다. 남는 인자는 오타일 수 있어 실행하지 않는다.
  if (args.length > 0) return rejectUsage(deps)

  switch (command) {
    case 'show':
      return showAgenda(deps)
    case 'close':
      return setOpen(false, deps)
    case 'open':
      return setOpen(true, deps)
    case 'tally':
      return tallyBallots(deps)
    default:
      return rejectUsage(deps)
  }
}

/** 하위 명령 하나를 실행하고 종료 코드를 돌려준다. 던지지 않는다 — 저장소 오류는 stderr 한 줄과 2다. */
export async function runVoteAgendaCli(
  argv: readonly string[],
  deps: VoteAgendaCliDeps,
): Promise<number> {
  try {
    return await dispatch(argv, deps)
  } catch (error) {
    deps.err(dbErrorLine(error))
    return EXIT_FAILURE
  }
}
