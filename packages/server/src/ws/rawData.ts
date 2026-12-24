/** 게임 소켓이 받는 프레임. ws의 RawData와 같은 모양이며 제품 코드가 개발 의존성 ws를 가져오지 않게 여기에 둔다. */
export type RawData = Buffer | ArrayBuffer | Buffer[]
