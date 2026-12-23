import { VOTE_CHOICES } from 'shared'
import type { VoteAgenda, VoteBallot, VoteRepository } from '../repo/voteRepository.js'
import { parseAgendaText } from '../vote/agendaText.js'
import { CONFIRM_FLAG, EXIT_OK, EXIT_REJECTED, printLines } from './opsCommand.js'
import { readOpsEnv, runConnected, type OpsCliDeps, type OpsConnection } from './opsConnection.js'
import { escapeHiddenChars, EXIT_FAILURE, maskedMessage } from './opsOutput.js'

/**
 * 안건 운영 CLI `ops:vote`의 본체(vote-booth-ballot 스펙 §3.4, D12).
 *
 * 원본에는 안건 등록·집계 명령이 없어 운영자가 `ISSUE`와 `vote/` 파일을 손으로 다뤘다. 이 모듈이 그
 * 일을 대신한다. 분기와 실행 순서는 모두 여기에 두고 env 판정·연결·출력·파일 읽기를 주입받는다. 진입점
 * (`voteAgendaMain.ts`)은 주입만 한다. 서버는 안건을 캐시하지 않으므로 서버가 떠 있는 동안 돌려도 된다.
 */
type VoteAgendaRepo = Pick<
  VoteRepository,
  | 'init'
  | 'readAgenda'
  | 'replaceAgenda'
  | 'setAgendaOpen'
  | 'removeAgenda'
  | 'listBallots'
  | 'countBallots'
>

interface VoteAgendaConnection extends OpsConnection {
  readonly repo: VoteAgendaRepo
}

interface VoteAgendaCliDeps extends OpsCliDeps<VoteAgendaConnection> {
  readonly readFile: (path: string) => Promise<string>
}

/** 연결한 뒤 하위 명령이 쓰는 것. */
interface CommandContext {
  readonly repo: VoteAgendaRepo
  readonly out: (line: string) => void
}

type Command =
  | { readonly kind: 'set'; readonly path: string; readonly yes: boolean }
  | { readonly kind: 'show' }
  | { readonly kind: 'setOpen'; readonly open: boolean }
  | { readonly kind: 'tally' }
  | { readonly kind: 'remove'; readonly yes: boolean }

type ParsedAgenda = Extract<ReturnType<typeof parseAgendaText>, { ok: true }>

/** 연결 전에 할 일을 마친 명령. `set`은 파일 경로 대신 해석한 안건을 갖는다. */
type ReadyCommand =
  | Exclude<Command, { kind: 'set' }>
  | { readonly kind: 'set'; readonly agenda: ParsedAgenda; readonly yes: boolean }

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

function agendaTitle({ revision, open }: VoteAgenda): string {
  return `안건 revision ${String(revision)} (${open ? '진행 중' : '마감'})`
}

/**
 * 문항 한 줄. 숨은 문자는 `\uXXXX`로 드러낸다. 탭은 안건 파일이 받고 선택지를 맞추는 데 쓰므로 나눠서
 * 그대로 두고, 역슬래시는 문항을 원래 모양으로 읽게 늘리지 않는다. 찍을 때만 쓰고 저장하지 않는다.
 */
function questionLine(question: string, index: number): string {
  const visible = question.split('\t').map(escapeHiddenChars).join('\t')
  return `${String(index + 1)}. ${visible}`
}

/** 인자를 해석한다. 사용법에 맞지 않으면 null이다. */
function parseCommand(argv: readonly string[]): Command | null {
  const [command, ...args] = argv
  const yes = args.includes(CONFIRM_FLAG)
  const operands = args.filter((arg) => arg !== CONFIRM_FLAG)
  const [path] = operands

  if (command === 'set' && path !== undefined && operands.length === 1 && !path.startsWith('--')) {
    return { kind: 'set', path, yes }
  }
  if (command === 'remove' && operands.length === 0) return { kind: 'remove', yes }
  // 나머지 명령은 인자를 받지 않는다. 남는 인자는 오타일 수 있어 실행하지 않는다.
  if (args.length > 0) return null

  switch (command) {
    case 'show':
      return { kind: 'show' }
    case 'close':
      return { kind: 'setOpen', open: false }
    case 'open':
      return { kind: 'setOpen', open: true }
    case 'tally':
      return { kind: 'tally' }
    default:
      return null
  }
}

async function readAgendaFile(
  path: string,
  { readFile, err }: VoteAgendaCliDeps,
): Promise<ParsedAgenda | null> {
  let text: string
  try {
    text = await readFile(path)
  } catch (error) {
    err(`파일을 읽을 수 없습니다: ${maskedMessage(error)}`)
    return null
  }
  const parsed = parseAgendaText(text)
  if (parsed.ok) return parsed
  err(`안건 파일 오류: ${parsed.error}`)
  return null
}

/** 연결 없이 할 수 있는 일을 마친다. 안건 파일이 틀리면 이유를 찍고 null이다. */
async function prepare(command: Command, deps: VoteAgendaCliDeps): Promise<ReadyCommand | null> {
  if (command.kind !== 'set') return command
  const agenda = await readAgendaFile(command.path, deps)
  return agenda === null ? null : { kind: 'set', agenda, yes: command.yes }
}

async function setAgenda(
  parsed: ParsedAgenda,
  yes: boolean,
  { repo, out }: CommandContext,
): Promise<number> {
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

  // 인덱스는 등록할 때만 보장한다. 읽기와 미리 보기는 DDL을 실행하지 않는다.
  await repo.init()
  const { revision, removedBallots } = await repo.replaceAgenda(questions)
  printLines(out, [
    `안건 revision ${String(revision)} 등록 — 문항 ${String(questions.length)}개, 지운 투표 ${String(removedBallots)}건`,
    ...warnings,
  ])
  return EXIT_OK
}

async function showAgenda({ repo, out }: CommandContext): Promise<number> {
  const agenda = await repo.readAgenda()
  printLines(
    out,
    agenda === null ? [NO_AGENDA] : [agendaTitle(agenda), ...agenda.questions.map(questionLine)],
  )
  return EXIT_OK
}

async function setOpen(open: boolean, { repo, out }: CommandContext): Promise<number> {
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

async function tallyBallots({ repo, out }: CommandContext): Promise<number> {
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

async function removeAgenda(yes: boolean, { repo, out }: CommandContext): Promise<number> {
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

function execute(command: ReadyCommand, context: CommandContext): Promise<number> {
  switch (command.kind) {
    case 'set':
      return setAgenda(command.agenda, command.yes, context)
    case 'show':
      return showAgenda(context)
    case 'setOpen':
      return setOpen(command.open, context)
    case 'tally':
      return tallyBallots(context)
    case 'remove':
      return removeAgenda(command.yes, context)
  }
}

/**
 * 하위 명령 하나를 실행하고 종료 코드를 돌려준다. 던지지 않는다 — DB 오류는 stderr 한 줄과 2다.
 *
 * 인자 → env → 안건 파일 → 연결 순서다. 앞에서 틀리면 뒤로 가지 않는다.
 */
export async function runVoteAgendaCli(
  argv: readonly string[],
  deps: VoteAgendaCliDeps,
): Promise<number> {
  const command = parseCommand(argv)
  if (command === null) {
    printLines(deps.err, USAGE)
    return EXIT_REJECTED
  }
  const env = readOpsEnv(deps)
  if (env === null) return EXIT_FAILURE

  const ready = await prepare(command, deps)
  if (ready === null) return EXIT_REJECTED
  return runConnected(env, deps, ({ repo }) => execute(ready, { repo, out: deps.out }))
}
