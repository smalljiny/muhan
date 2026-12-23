// 초대 명단 이벤트의 로그 문구를 만드는 순수 함수(private-house-invite 스펙 §3.4). describeEvent는 위임만 한다.
// 원문은 command12.c:363-424이고 문구는 shared `HOUSE_TEXT`가 단일 출처다. 추가·삭제 문구에는 이름이 없다.
import { HOUSE_TEXT, type ServerEvent } from 'shared/protocol'

/** 초대 명단 이벤트면 표시 문구를, 아니면 undefined를 돌려준다. */
export function describeHouseEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'house:inviteList':
      return [HOUSE_TEXT.listHeader, ...event.names].join('\n')
    case 'house:inviteChanged':
      return HOUSE_TEXT[event.change]
    default:
      return undefined
  }
}
