import type { KakaoUserInfoResponse } from './kakao-oauth.types';

export class KakaoOAuthUserDto {
  providerId: string;
  email: string | null;
  name: string;
  profile: string;

  // 카카오 이메일 스코프는 비즈니스 인증이 필요해 실제 이메일을 못 받는다. 그래서 신원은
  // 회원번호(providerId)로만 잡고 email은 null로 둔다(이메일에 신원을 합성하지 않는다).
  static from(raw: KakaoUserInfoResponse): KakaoOAuthUserDto {
    const { id, kakao_account } = raw;

    return {
      providerId: String(id),
      email: null,
      name: `kakao_${id}`,
      profile: kakao_account?.profile?.thumbnail_image_url ?? '',
    };
  }
}
