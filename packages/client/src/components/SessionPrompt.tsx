// 세션 진입 다단 대화의 제네릭 prompt 렌더 컴포넌트. WsClient를 참조하지 않고 prop 주입만으로 동작한다.
// options가 있으면 라벨 버튼을, 없으면 텍스트 입력을 렌더한다. 버튼은 option.value를 가공 없이 그대로
// 콜백에 전달한다(create-entry 등 매직값 하드코딩 없음).
import { useId, useState, type FormEvent } from 'react'
import type { PromptKind, PromptOption } from 'shared/protocol'

import styles from './EntryScreen.module.css'
import { isRepeatedClick, preventHeldEnter } from './pressOnce'

interface StepGuidance {
  /** 버튼으로 고를 때의 안내. 글로만 답하는 단계에는 없다. */
  readonly choose?: string
  /** 글로 답할 때의 안내. 답의 형식까지 적는다. */
  readonly type: string
}

// 원본 create_ply의 PvP 동의 안내(command1.c:302-306) 그대로. 원문 철자 유지
const ALIGNMENT_CONSENT =
  '선한 구성원은 다른사람을 공격하지 못하고 공격 받을수도 없으며 그 구성원에게서 물건을 훔칠수도 없습니다. 그러나 악한 구성원은 공격할수도 있고 물건을 훔칠수도 있으며 다른 악한 구성원들에게 공격을 받을 수도 있습니다. 성향을 고르십시요'

// createField 단계별 화면 안내 문구. promptId → 안내 텍스트 매핑의 단일 출처.
const STEP_GUIDANCE: Record<string, StepGuidance> = {
  'create:name': { type: '캐릭터 이름을 입력하세요.' },
  'create:gender': { choose: '성별을 고르세요.', type: '성별을 입력하세요(1=남자, 2=여자).' },
  'create:class': { choose: '직업을 고르세요.', type: '직업 번호를 입력하세요(1~8).' },
  'create:stats': {
    type: '힘 민첩 맷집 지식 신앙심 순서로 능력치 다섯 개를 띄어 쓰세요. 합은 54를 넘을 수 없고, 하나는 3 이상 18 이하입니다. 예: 12 10 12 10 10',
  },
  'create:weapon': {
    choose: '익숙한 무기를 고르세요.',
    type: '익숙한 무기의 번호를 입력하세요(1=도, 2=검, 3=봉, 4=창, 5=궁).',
  },
  'create:alignment': {
    choose: `${ALIGNMENT_CONSENT}.`,
    type: `${ALIGNMENT_CONSENT}(1=선함, 2=악함).`,
  },
  'create:race': { choose: '종족을 고르세요.', type: '종족 번호를 입력하세요(1~8).' },
  'create:confirm': {
    choose: '고른 내용으로 캐릭터를 만듭니다.',
    type: '생성을 확인하려면 yes를 입력하세요.',
  },
}

const FALLBACK_GUIDANCE = '값을 입력하세요.'

export interface SessionPromptProps {
  prompt: {
    promptId: string
    kind: PromptKind
    options?: readonly PromptOption[]
  }
  onSelectOption: (value: string) => void
  onSubmitText: (value: string) => void
}

export function SessionPrompt({ prompt, onSelectOption, onSubmitText }: SessionPromptProps) {
  const [text, setText] = useState('')
  const guidanceId = useId()

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (text === '') return
    onSubmitText(text)
    setText('')
  }

  const step = STEP_GUIDANCE[prompt.promptId]

  if (prompt.options && prompt.options.length > 0) {
    // 다음 단계의 버튼이 같은 자리에 오므로, 이어서 누른 click이 다음 단계까지 답하지 않게 한다.
    const buttons = prompt.options.map((option) => (
      <button
        key={option.value}
        type="button"
        onKeyDown={preventHeldEnter}
        onClick={(event) => {
          if (!isRepeatedClick(event)) onSelectOption(option.value)
        }}
      >
        {option.label}
      </button>
    ))
    if (step?.choose === undefined) {
      return (
        <div aria-label="선택지" className={styles.options}>
          {buttons}
        </div>
      )
    }
    return (
      <div role="group" aria-labelledby={guidanceId} className={styles.prompt}>
        <p id={guidanceId} className={styles.guidance}>
          {step.choose}
        </p>
        {buttons}
      </div>
    )
  }

  const guidance = step?.type ?? FALLBACK_GUIDANCE

  return (
    <form className={styles.prompt} onSubmit={handleSubmit}>
      <p className={styles.guidance}>{guidance}</p>
      <input
        className={styles.answer}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit">확인</button>
    </form>
  )
}
