import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { REFRESH_TOKEN_COOKIE } from '../auth.constants';
import { JwtPayload } from '../types';
import { UserService } from '../../user/user.service';
import { WithdrawnUserException } from '../../common';

@Injectable()
export class RefreshTokenStrategy extends PassportStrategy(
  Strategy,
  'jwt-refresh',
) {
  constructor(
    configService: ConfigService,
    private readonly userService: UserService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (req: Request): string | null =>
          (req?.cookies?.[REFRESH_TOKEN_COOKIE] as string | undefined) ?? null,
      ]),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
    });
  }

  // jwt.verify()가 돌려주는 실제 객체엔 iat/exp 같은 표준 클레임이 JwtPayload
  // 타입에 없는 채로 같이 붙어있다. 그대로 통과시키면 이 payload를 그대로
  // 재서명하는 AuthService.issueAccessToken에서 "payload에 exp가 이미 있다"는
  // jsonwebtoken 에러로 터진다 - 그래서 여기서 선언된 필드만 남기고 걸러낸다.
  //
  // refresh token은 서명만 맞으면 통과하므로, 탈퇴한 계정의 토큰으로도 access token이
  // 다시 발급됐다. refresh는 드물게 불리니 여기서 한 번 조회해 주인이 없으면 거부한다.
  // access token은 요청마다 조회하지 않는다 - 수명이 짧아(15분) 그 비용을 들일 이유가 없다.
  async validate(payload: JwtPayload): Promise<JwtPayload> {
    if (!(await this.userService.exists(payload.sub))) {
      throw new WithdrawnUserException();
    }
    return { sub: payload.sub };
  }
}
