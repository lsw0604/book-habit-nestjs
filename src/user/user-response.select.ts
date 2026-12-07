import { Prisma } from '@prisma/client';
import { UserResponseDto } from './dto/user-response.dto';

/**
 * 응답으로 내보내는 User 필드. `UserResponseDto`와 1:1이다.
 *
 * `omit: { password: true }`처럼 "빼는" 방식은 컬럼이 새로 생기면 그대로 응답에 실린다
 * (`providerId`가 실제로 그렇게 새어 나갔다). 그래서 User 응답은 항상 "고르는" 방식만 쓴다.
 * DTO에 필드를 추가하고 여기를 빠뜨리면 `satisfies`가 컴파일 에러를 낸다.
 */
export const UserResponseSelect = {
  id: true,
  email: true,
  name: true,
  birthday: true,
  gender: true,
  provider: true,
  profile: true,
} as const satisfies Prisma.UserSelect & Record<keyof UserResponseDto, true>;

export type UserResponse = Prisma.UserGetPayload<{
  select: typeof UserResponseSelect;
}>;

/**
 * password·providerId까지 담긴 조회 결과(로그인 검증, 소셜 신원 조회)를 응답 모양으로 줄인다.
 * 반환 타입이 `UserResponse`라서 필드를 빠뜨리거나 더 넣으면 컴파일 에러가 난다.
 */
export function toUserResponse(user: UserResponse): UserResponse {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    birthday: user.birthday,
    gender: user.gender,
    provider: user.provider,
    profile: user.profile,
  };
}
