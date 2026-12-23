// 입력줄의 상태까지 든 CommandInput. 앱에서는 InputArea가 든다.
import { useState } from 'react'

import { typedLine } from '../commandLine/commandHistory'
import { CommandInput, type CommandInputProps } from '../components/CommandInput'

export function StatefulCommandInput(props: Omit<CommandInputProps, 'line' | 'onLineChange'>) {
  const [line, setLine] = useState(() => typedLine(''))
  return <CommandInput {...props} line={line} onLineChange={setLine} />
}
