import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { disconnect } from './test/optionsTable.testutil'
import { stubViewport } from './test/viewport.testutil'
import {
  chooseAll,
  CHOSEN,
  createHarness,
  hello,
  listOf,
  nameInput,
  openCreate,
  radio,
  SELECT_PROMPT,
  startButton,
  statValues,
} from './test/characterCreate.testutil'
import { emit } from './test/appHarness.testutil'

// 캐릭터를 한 화면에서 골라 만드는 화면(character-create-screen 스펙 §3.4).

const NAME_REASONS = [
  ['empty', '이름을 정해 주세요.'],
  ['too_long', '이름이 너무 깁니다. 40자까지 쓸 수 있습니다.'],
  ['forbidden_char', '이름에 쓸 수 없는 글자가 있습니다.'],
  ['space', '이름 안에는 띄어쓰기를 넣을 수 없습니다.'],
  ['stacked_marks', '글자 위아래에 붙는 부호가 너무 많습니다.'],
  ['taken', '이미 있는 이름입니다. 영문 대소문자만 다른 이름도 쓸 수 없습니다.'],
] as const
const [, , , , , [, TAKEN_TEXT]] = NAME_REASONS

const button = (name: string) => screen.getByRole('button', { name })
const group = (name: string) => screen.getByRole('group', { name })
const labelsIn = (name: string) =>
  within(group(name))
    .getAllByRole('radio')
    .map((it) => document.getElementById(it.getAttribute('aria-labelledby')!)?.textContent)
const summary = () => screen.getByRole('complementary', { name: '고른 내용' })
const isOff = (name: string) => button(name).getAttribute('aria-disabled') === 'true'
const createHeading = () => screen.queryByRole('heading', { name: '새 캐릭터' })
const rejected = (reason: string) => ({ type: 'session:nameRejected', reason })

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('캐릭터 만들기: 고르는 칸', () => {
  it('처음에는 고른 것이 없고 능력치만 정해져 있으며, 덜 고른 칸을 모두 적는다', () => {
    createHarness()
    openCreate()

    expect(nameInput()).toHaveValue('')
    expect(nameInput()).not.toHaveAttribute('aria-invalid')
    expect(screen.getAllByRole('radio').filter((it) => (it as HTMLInputElement).checked)).toEqual(
      [],
    )
    expect(statValues()).toEqual(['12', '10', '12', '10', '10'])
    expect(
      within(summary()).getByText('이름, 성별, 직업, 종족, 무기, 성향을 정해 주세요.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '이 캐릭터로 시작' })).not.toBeInTheDocument()
  })

  it('직업 여덟과 종족 여덟이 있고 개구리족은 없다', () => {
    createHarness()
    openCreate()

    expect(labelsIn('직업')).toEqual([
      ...['자객', '권법가', '불제자', '검사', '도술사', '무사', '포졸', '도둑'],
    ])
    expect(labelsIn('종족')).toEqual([
      ...['난장이족', '용신족', '요괴족', '토신족', '인간족', '도깨비족', '거인족', '땅귀신족'],
    ])
    expect(screen.queryByText('개구리족')).not.toBeInTheDocument()
    expect(labelsIn('성별')).toEqual(['남자', '여자'])
    expect(labelsIn('무기')).toEqual(['도', '검', '봉', '창', '궁'])
    expect(labelsIn('성향')).toEqual(['선함', '악함'])
  })

  it('성향마다 다른 사람과 싸우는 일을 알린다', () => {
    createHarness()
    openCreate()

    expect(radio('선함')).toHaveAccessibleDescription(
      '다른 사람을 공격할 수 없고 공격받지도 않습니다. 물건을 도둑맞지도 않습니다.',
    )
    expect(radio('악함')).toHaveAccessibleDescription(
      '공격하고 훔칠 수 있습니다. 다른 악한 사람에게 공격받을 수 있습니다.',
    )
  })

  it('남은 칸만 적고, 다 고르면 시작 버튼으로 바뀐다', async () => {
    const user = userEvent.setup()
    createHarness()
    openCreate()

    for (const name of ['여자', '인간족', '검', '선함']) await user.click(radio(name))
    expect(within(summary()).getByText('이름, 직업을 정해 주세요.')).toBeInTheDocument()

    await user.click(radio('검사'))
    // 이름만 남아도 이름 칸에 오류로 겹쳐 보이지 않는다.
    expect(screen.getAllByText('이름을 정해 주세요.')).toEqual([
      within(summary()).getByText('이름을 정해 주세요.'),
    ])
    expect(nameInput()).not.toHaveAttribute('aria-invalid')

    await user.type(nameInput(), '한별')
    expect(startButton()).toBeInTheDocument()
    expect(within(summary()).queryByText(/정해 주세요/)).not.toBeInTheDocument()
  })

  it('고른 내용에 이름, 고른 것, 그 직업의 칭호와 시작 레벨이 있다', async () => {
    const user = userEvent.setup()
    createHarness()
    openCreate()
    expect(within(summary()).queryByRole('list')).not.toBeInTheDocument()

    await chooseAll(user)

    for (const text of ['한별', ...CHOSEN]) {
      expect(within(summary()).getByText(text)).toBeInTheDocument()
    }
    const steps = within(within(summary()).getByRole('list', { name: '검사의 칭호' }))
    expect(steps.getAllByRole('listitem').map((it) => it.textContent)).toEqual([
      ...['백정 Lv.1', '칼잡이 Lv.13', '무인 Lv.25', '용병 Lv.37'],
      ...['검객 Lv.49', '검성 Lv.61', '검황 Lv.73', '무림파천 Lv.85'],
    ])
  })

  it('앞 화면의 버튼을 더블클릭한 둘째 click으로는 골라지지 않는다', () => {
    createHarness()
    openCreate()

    fireEvent.click(button('힘 내리기'), { detail: 2 })
    expect(statValues()).toEqual(['12', '10', '12', '10', '10'])

    fireEvent.click(radio('악함').closest('label')!, { detail: 2 })
    expect(radio('악함')).not.toBeChecked()

    fireEvent.click(radio('악함').closest('label')!, { detail: 1 })
    expect(radio('악함')).toBeChecked()
  })
})

describe('캐릭터 만들기: 능력치', () => {
  it('남은 점수가 없거나 18이면 올릴 수 없고, 3이면 내릴 수 없다', async () => {
    const user = userEvent.setup()
    createHarness()
    openCreate()
    const points = () => screen.getByText(/^남은 점수/)
    expect(points()).toHaveTextContent('남은 점수 0')
    expect(points()).toHaveAttribute('role', 'status')
    for (const stat of ['힘', '민첩', '맷집', '지식', '신앙심']) {
      expect(isOff(`${stat} 올리기`)).toBe(true)
      expect(isOff(`${stat} 내리기`)).toBe(false)
    }
    await user.click(button('힘 올리기'))
    expect(button('힘 내리기')).toHaveAccessibleDescription('12')

    // 3에서 꺼져도 초점은 남고, 더 눌러도 바뀌지 않는다.
    for (let count = 0; count < 9; count += 1) await user.click(button('신앙심 내리기'))
    expect(button('신앙심 내리기')).toHaveAccessibleDescription('3')
    expect(isOff('신앙심 내리기')).toBe(true)
    expect(button('신앙심 내리기')).toHaveFocus()
    expect(points()).toHaveTextContent('남은 점수 7')

    for (let count = 0; count < 9; count += 1) await user.click(button('힘 올리기'))
    expect(button('힘 올리기')).toHaveAccessibleDescription('18')
    expect(isOff('힘 올리기')).toBe(true)
    expect(isOff('민첩 올리기')).toBe(false)
    expect(button('힘 올리기')).toHaveFocus()
    expect(points()).toHaveTextContent('남은 점수 1')
  })

  it('종족을 바꾸면 보정을 더한 값이 바뀌고, 보내는 값에는 보정이 없다', async () => {
    const user = userEvent.setup()
    const { sent } = createHarness()
    openCreate()
    const adjusted = () =>
      screen.getAllByText(/^보정 후/).map((it) => it.textContent?.replace('보정 후 ', ''))
    expect(adjusted()).toEqual(['12', '10', '12', '10', '10'])

    await chooseAll(user)
    expect(adjusted()).toEqual(['12', '10', '13', '10', '10'])
    await user.click(radio('거인족'))
    expect(adjusted()).toEqual(['14', '10', '12', '9', '9'])

    await user.click(startButton())
    expect(sent('session:createCharacter')).toEqual([
      expect.objectContaining({ race: 7, stats: [12, 10, 12, 10, 10] }),
    ])
  })
})

describe('캐릭터 만들기: 보내기', () => {
  it('고른 것을 한 번만 보내고, 답이 올 때까지 다시 눌리지 않는다', async () => {
    const user = userEvent.setup()
    const { sent } = createHarness()
    openCreate()
    await chooseAll(user, ' 한별 ')

    await user.dblClick(startButton())
    await user.click(startButton())

    expect(sent('session:createCharacter')).toEqual([
      {
        type: 'session:createCharacter',
        name: '한별',
        gender: 2,
        class: 4,
        race: 5,
        stats: [12, 10, 12, 10, 10],
        weapon: 2,
        alignment: 1,
      },
    ])
    expect(startButton()).toHaveAttribute('aria-disabled', 'true')
  })

  it.each(['rule_rejected', 'internal', 'bad_payload'])(
    '상한이 아닌 %s를 받으면 만들기 화면에 남아 다시 누를 수 있다',
    async (code) => {
      const user = userEvent.setup()
      const { socket, sent } = createHarness()
      openCreate()
      await chooseAll(user)
      await user.click(startButton())

      emit(socket(), { type: 'error', code, message: '안 됩니다.' })

      expect(createHeading()).toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent('안 됩니다.')
      await user.click(startButton())
      expect(sent('session:createCharacter')).toHaveLength(2)
    },
  )

  it('기다리다 끊기면 누를 수 없지만 고르는 칸은 쓰고, 다시 연결되면 누를 수 있다', async () => {
    const user = userEvent.setup()
    const { socket, sent } = createHarness()
    openCreate()
    await chooseAll(user)
    await user.click(startButton())

    disconnect(socket())
    expect(startButton()).toHaveAttribute('aria-disabled', 'true')
    expect(startButton()).toHaveFocus()
    await user.click(startButton())
    expect(sent('session:createCharacter')).toHaveLength(1)
    await user.click(radio('도둑'))
    expect(radio('도둑')).toBeChecked()

    await user.click(button('재연결'))
    hello(socket())
    // 아직 협상 중이라 보낼 수 없다.
    expect(startButton()).toHaveAttribute('aria-disabled', 'true')
    emit(socket(), listOf(1))
    emit(socket(), SELECT_PROMPT)

    await user.click(startButton())
    expect(sent('session:createCharacter')).toEqual([expect.objectContaining({ class: 8 })])
  })

  it('이름 칸과 고르는 칸의 Enter로는 보내지 않는다', async () => {
    const user = userEvent.setup()
    const { sent } = createHarness()
    openCreate()
    await chooseAll(user)

    await user.type(nameInput(), '{Enter}')
    fireEvent.keyDown(nameInput(), { key: 'Enter', isComposing: true })
    fireEvent.keyDown(nameInput(), { key: 'Enter', keyCode: 229 })
    await user.type(radio('검사'), '{Enter}', { skipClick: true })

    expect(sent('session:createCharacter')).toEqual([])
    expect(fireEvent.keyDown(startButton(), { key: 'Enter', repeat: true })).toBe(false)
  })
})

describe('캐릭터 만들기: 이름', () => {
  it.each(NAME_REASONS)(
    '%s로 거부되면 이름 칸에 까닭이 붙고 초점이 가며 다른 칸은 그대로다',
    async (reason, text) => {
      const user = userEvent.setup()
      const { socket } = createHarness()
      openCreate()
      await chooseAll(user)
      await user.click(button('지식 내리기'))
      await user.click(startButton())

      emit(socket(), rejected(reason))

      expect(nameInput()).toBeInvalid()
      expect(nameInput()).toHaveAccessibleDescription(text)
      expect(nameInput()).toHaveFocus()
      expect(nameInput()).toHaveValue('한별')
      for (const name of CHOSEN) expect(radio(name)).toBeChecked()
      expect(statValues()).toEqual(['12', '10', '12', '9', '10'])
      expect(startButton()).not.toHaveAttribute('aria-disabled')
    },
  )

  it('같은 까닭으로 다시 거부돼도 초점이 이름 칸으로 간다', async () => {
    const user = userEvent.setup()
    const { socket, sent } = createHarness()
    openCreate()
    await chooseAll(user)
    for (const count of [1, 2]) {
      await user.click(startButton())
      expect(sent('session:createCharacter')).toHaveLength(count)
      expect(nameInput()).not.toHaveFocus()
      expect(nameInput()).not.toHaveAttribute('aria-invalid')

      emit(socket(), rejected('taken'))
      expect(nameInput()).toHaveFocus()
    }
  })

  it('거부된 이름을 고치면 까닭이 지워지고, 되돌려 써도 돌아오지 않는다', async () => {
    const user = userEvent.setup()
    const { socket } = createHarness()
    openCreate()
    await chooseAll(user)
    await user.click(startButton())
    emit(socket(), rejected('taken'))

    await user.click(radio('도둑'))
    expect(nameInput()).toHaveAccessibleDescription(TAKEN_TEXT)

    await user.type(nameInput(), '이')
    expect(nameInput()).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByText(TAKEN_TEXT)).not.toBeInTheDocument()
    await user.type(nameInput(), '{Backspace}')
    expect(nameInput()).toHaveValue('한별')
    expect(screen.queryByText(TAKEN_TEXT)).not.toBeInTheDocument()
  })

  it('답을 기다리는 사이 이름을 고쳤으면 늦게 온 까닭을 붙이지 않는다', async () => {
    const user = userEvent.setup()
    const { socket } = createHarness()
    openCreate()
    await chooseAll(user)
    await user.click(startButton())
    await user.type(nameInput(), '이')
    await user.click(radio('도둑'))

    emit(socket(), rejected('taken'))

    expect(nameInput()).not.toHaveAttribute('aria-invalid')
    expect(radio('도둑')).toHaveFocus()
    expect(startButton()).not.toHaveAttribute('aria-disabled')
  })

  it('보내기 전에도 같은 규칙으로 보고, 틀린 이름이면 보내지 않고 이름 칸으로 간다', async () => {
    const user = userEvent.setup()
    const { sent } = createHarness()
    openCreate()
    await chooseAll(user, '한 별')
    expect(nameInput()).toBeInvalid()
    expect(nameInput()).toHaveAccessibleDescription('이름 안에는 띄어쓰기를 넣을 수 없습니다.')

    await user.click(startButton())

    expect(sent('session:createCharacter')).toEqual([])
    expect(nameInput()).toHaveFocus()
  })
})
