import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { EventLog } from './EventLog'

// 원본은 칭호와 묘사를 공백까지 그대로 찍는다(info-title-upgrade-followups 스펙 §3.3).
const cases: readonly (readonly [string, ServerEvent, string])[] = [
  [
    '칭호 설정 행은 칭호 앞과 안쪽의 연속 공백을 보존한다',
    {
      type: 'character:title',
      change: 'set',
      name: '철수',
      class: 4,
      level: 5,
      title: '  천하   제일',
    },
    '당신은 이제부터   천하   제일 철수입니다.', // alias.c:344
  ],
  [
    '묘사 설정 행은 묘사 안쪽의 연속 공백을 보존한다',
    { type: 'character:described', description: '활짝   웃으며 ' },
    '당신은 이제부터 활짝   웃으며 서 있습니다.', // command12.c:496
  ],
]

it.each(cases)('%s', (_label, event, expected) => {
  render(<EventLog events={[{ seq: 0, event }]} />)

  const code = screen.getByRole('listitem').querySelector('code')
  expect(code?.style.whiteSpace).toBe('pre-wrap')
  expect(code?.textContent).toBe(expected)
})
