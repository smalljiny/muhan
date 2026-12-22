import { describe, expect, it } from 'vitest'
import { STAT_UPGRADE_TEXT } from 'shared/protocol'

import { describeSocialEvent } from './describeSocialEvent'

/** 향상 전 서버 공지 문구(stat-upgrade-purchase 스펙 §3.7, `command11.c:1101`). 앞 줄바꿈은 버린다. */

describe('chat:notice statUpgrade 문구', () => {
  const text = describeSocialEvent({
    type: 'chat:notice',
    notice: { kind: 'statUpgrade', name: '철수' },
  })

  it('원문 그대로 그린다', () => {
    expect(text).toBe('### 철수님의 능력치가 향상이 되었습니다!')
  })

  it('공유 문구 표의 공지 템플릿에 이름을 넣은 값과 같다', () => {
    expect(text).toBe(STAT_UPGRADE_TEXT.notice.replace('{name}', '철수'))
  })
})
