// Firebase SDK를 첫 화면과 다른 파일로 나누는 자리. googleSdk는 여기서만, 동적으로 불러온다.
import type { GoogleLoginConfig, GoogleSdk } from './googleSdk'

/** 불러오지 못했거나 설정이 틀렸으면 거부한다. */
export async function loadGoogleSdk(config: GoogleLoginConfig): Promise<GoogleSdk> {
  const { connectGoogle } = await import('./googleSdk')
  return connectGoogle(config)
}
