import { HOUSE_INVITES_MAX, houseInviteChangedEventSchema } from 'shared'
import { foldAscii } from '../util/foldAscii.js'
import { NO_HOUSE_ID } from './houseDirectory.js'

/**
 * `초대`의 판정(private-house-invite 스펙 §3.4). 원본: command12.c:337-428.
 *
 * 원본의 한글 검사 대신 이벤트가 이름에 쓰는 규칙을 그대로 써서, 넣은 이름은 언제나 보낼 수 있다(D3).
 */
const inviteNameSchema = houseInviteChangedEventSchema.shape.name

/** 캐릭터를 만들 때 이름의 앞뒤 공백을 떼므로, 공백이 남은 글은 누구의 이름도 될 수 없다. */
const isPossibleName = (target: string): boolean =>
  target.trim() === target && inviteNameSchema.safeParse(target).success

export interface InviteFacts {
  /** 명령한 사람의 집 번호. 없으면 0. */
  readonly houseId: number
  /** 지금 방이 사유지(RONMAR)인가. 남의 집이어도 된다. */
  readonly inPrivateRoom: boolean
  /** 비었으면 명단 보기다. */
  readonly target: string
  /** 자기 번호의 명단. */
  readonly invites: readonly string[]
}

export type InviteDecision =
  | {
      readonly kind: 'refuse'
      readonly reason: 'noHouse' | 'notHome' | 'listEmpty' | 'badName' | 'full'
    }
  | { readonly kind: 'list'; readonly names: readonly string[] }
  | {
      readonly kind: 'change'
      readonly change: 'first' | 'added' | 'removed'
      /** 명단에 든 글자. 뺄 때는 저장돼 있던 글자다. */
      readonly name: string
      /** 바뀐 뒤의 명단. */
      readonly names: readonly string[]
    }

const refuse = (reason: Extract<InviteDecision, { kind: 'refuse' }>['reason']): InviteDecision => ({
  kind: 'refuse',
  reason,
})

/** 스펙 표의 아홉 행을 위에서부터 본다. */
export function judgeInvite({
  houseId,
  inPrivateRoom,
  target,
  invites,
}: InviteFacts): InviteDecision {
  if (houseId === NO_HOUSE_ID) return refuse('noHouse')
  if (!inPrivateRoom) return refuse('notHome')
  if (target === '') {
    return invites.length === 0 ? refuse('listEmpty') : { kind: 'list', names: invites }
  }
  if (!isPossibleName(target)) return refuse('badName')

  const wanted = foldAscii(target)
  const invited = invites.find((name) => foldAscii(name) === wanted)
  if (invited !== undefined) {
    const names = invites.filter((name) => name !== invited)
    return { kind: 'change', change: 'removed', name: invited, names }
  }
  if (invites.length >= HOUSE_INVITES_MAX) return refuse('full')
  return {
    kind: 'change',
    change: invites.length === 0 ? 'first' : 'added',
    name: target,
    names: [...invites, target],
  }
}
