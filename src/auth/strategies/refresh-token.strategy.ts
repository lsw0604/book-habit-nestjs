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

  // 선언된 필드만 남기는 이유는 AccessTokenStrategy.validate와 같다(재서명 시 exp 충돌).
  //
  // 서명만으로는 탈퇴한 계정의 토큰을 거를 수 없어 주인이 있는지 조회한다. refresh는 드물게
  // 불리니 비용이 작다. access token은 요청마다 조회하지 않는다(수명 15분).
  async validate(payload: JwtPayload): Promise<JwtPayload> {
    if (!(await this.userService.exists(payload.sub))) {
      throw new WithdrawnUserException();
    }
    return { sub: payload.sub };
  }
}
