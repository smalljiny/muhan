import { afterEach, describe, expect, it, vi } from 'vitest'

import { GOOGLE } from '../test/sessionServer.testutil'
import { loadGoogleSdk } from './loadGoogleSdk'

const connectGoogle = vi.hoisted(() => vi.fn())
vi.mock('./googleSdk', () => ({ connectGoogle }))

afterEach(() => {
  vi.resetAllMocks()
})

describe('loadGoogleSdk', () => {
  it('서버가 준 설정으로 SDK를 만든다', async () => {
    const sdk = { signIn: vi.fn(), signOut: vi.fn() }
    connectGoogle.mockReturnValue(sdk)

    expect(await loadGoogleSdk(GOOGLE)).toBe(sdk)
    expect(connectGoogle.mock.calls).toEqual([[GOOGLE]])
  })

  it('SDK를 만들지 못하면 거부한다', async () => {
    const error = new Error('설정이 틀렸다')
    connectGoogle.mockImplementation(() => {
      throw error
    })

    await expect(loadGoogleSdk(GOOGLE)).rejects.toBe(error)
  })
})
