import { UnauthorizedException } from '@nestjs/common';

/**
 * 토큰은 유효한데 그 주인(User)이 없을 때(탈퇴 후 남은 토큰). 토큰이 stateless라 서명만으로는
 * 걸러지지 않는다. 404가 아니라 401로 답해야 클라이언트의 공통 401 처리가 로그아웃시킨다.
 */
export class WithdrawnUserException extends UnauthorizedException {
  constructor() {
    super('탈퇴했거나 존재하지 않는 계정입니다.');
  }
}
