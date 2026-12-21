// 오라클 forge(command7.c:669-861)·newforge(:871-1103)의 입력란 해석(smithy-forge-commands 스펙 §3.4).
// 원본 두 함수는 cmnd 인자를 읽지 않으므로 인자를 모두 버리고 로컬 거부 없이 forge:open{variant}만 보낸다.
// 이어지는 줄 대화는 서버의 forge:composing을 받아 composer forge 갈래가 맡는다.

import type { ForgeVariant } from 'shared/protocol'
import { command, type CommandLineInterpretation } from './types.js'

/** 제련·무기만들기 동사를 `forge:open{variant}`로 푼다. */
export function interpretForgeCommand(variant: ForgeVariant): CommandLineInterpretation {
  return command({ type: 'forge:open', variant })
}
