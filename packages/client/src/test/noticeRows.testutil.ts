// 로그의 `알림` 줄을 읽는다. 게임 중의 거절은 배너가 아니라 이 줄로만 보인다.
import { within } from '@testing-library/react'

import { gameLog } from './optionsTable.testutil'

/** 지금 탭에 보이는 `알림` 줄의 글 전부. 오래된 것부터다. */
export const noticeTexts = () =>
  within(gameLog())
    .queryAllByRole('listitem')
    .filter((row) => row.firstElementChild?.textContent === '알림')
    .map((row) => row.querySelector('code')?.textContent)
