import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Provider } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { UserService } from '../user/user.service';
import { WithdrawnUserException } from '../common';
import { CreateUserDto } from '../user/dto/create-user.dto';
import { toUserResponse } from '../user/user-response.select';
import { JwtPayload } from './types';
import { KakaoOAuthService, SocialOAuthUserInfo } from './providers';

export type AuthTokens = {
  accessToken: string;
  refreshToken: string;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly kakaoOAuthService: KakaoOAuthService,
  ) {}

  async signUp(createUserDto: CreateUserDto) {
    const user = await this.userService.create(createUserDto);

    return {
      token: this.issueTokens({ sub: user.id }),
      user,
    };
  }

  // 세션(access token)은 살아 있는데 계정이 없으면 "그런 유저 없음"(404)이 아니라
  // "세션이 끝났다"(401)로 답한다. 그래야 클라이언트의 공통 401 처리가 로그인으로 보낸다.
  async me(userId: number) {
    try {
      return await this.userService.findOne(userId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new WithdrawnUserException();
      }
      throw error;
    }
  }

  async login(email: string, password: string) {
    const user = await this.userService.findByEmail(email);

    if (!user || !user.password) {
      throw new UnauthorizedException(
        '이메일 또는 비밀번호가 일치하지 않습니다.',
      );
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      throw new UnauthorizedException(
        '이메일 또는 비밀번호가 일치하지 않습니다.',
      );
    }

    return {
      token: this.issueTokens({ sub: user.id }),
      user: toUserResponse(user),
    };
  }

  // 컨트롤러가 KakaoOAuthService를 직접 주입하지 않도록 위임만 한다 - 컨트롤러가
  // 아는 provider는 계속 AuthService 하나뿐이어야 구글/네이버가 늘어도 라우트가
  // provider 구현에 묶이지 않는다.
  buildKakaoAuthorizeUrl(state: string): string {
    return this.kakaoOAuthService.buildAuthorizeUrl(state);
  }

  async kakaoCallback(code: string) {
    const redirectUri =
      this.configService.getOrThrow<string>('KAKAO_CALLBACK_URL');

    const userInfo = await this.kakaoOAuthService.exchangeCodeForUserInfo(
      code,
      redirectUri,
    );

    return this.loginWithSocialProvider(Provider.KAKAO, userInfo);
  }

  // 소셜 로그인 provider(카카오, 그리고 앞으로 추가될 구글/네이버 등) 공통 처리.
  // 각 provider의 XxxOAuthService가 SocialOAuthProvider를 구현해 userInfo만
  // 넘겨주면, 로그인/가입 및 계정 연결 검증은 여기서 provider 무관하게 처리한다.
  //
  // 계정의 신원은 (provider, providerId)다. 이메일은 연락처일 뿐이라 신원 조회에 쓰지 않는다.
  // provider가 실제 이메일을 준 경우 같은 이메일의 다른 계정(예: 로컬 가입)과 자동으로
  // 병합하지 않는다 - 가입 시 이메일 유니크 위반이 409(ConflictException)로 올라간다.
  // 새 provider를 추가해도 이 규칙이 그대로 적용된다.
  private async loginWithSocialProvider(
    provider: Provider,
    userInfo: SocialOAuthUserInfo,
  ) {
    const user =
      (await this.userService.findBySocialIdentity(
        provider,
        userInfo.providerId,
      )) ?? (await this.userService.createOAuthUser({ ...userInfo, provider }));

    return {
      token: this.issueTokens({ sub: user.id }),
      user: toUserResponse(user),
    };
  }

  // refresh token 자체는 재발급하지 않음 (stateless라 폐기/회전 추적이 불가능하므로
  // access token만 갱신하고, refresh token은 자신의 만료 시점까지 그대로 유지함).
  // refresh token 검증은 RefreshTokenGuard(RefreshTokenStrategy)가 컨트롤러
  // 진입 전에 이미 마쳤으므로, 여기서는 그 payload로 access token만 새로 서명한다.
  issueAccessToken(payload: JwtPayload): string {
    return this.jwtService.sign(payload, {
      secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
      expiresIn: this.expiresIn('JWT_ACCESS_EXPIRES_IN'),
    });
  }

  private issueTokens(payload: JwtPayload): AuthTokens {
    return {
      accessToken: this.issueAccessToken(payload),
      refreshToken: this.jwtService.sign(payload, {
        secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.expiresIn('JWT_REFRESH_EXPIRES_IN'),
      }),
    };
  }

  // @nestjs/jwt의 expiresIn은 ms 패키지의 리터럴 유니온(StringValue)을 요구하지만
  // ConfigService는 일반 string만 반환함. 실제 형식 검증('15m', '7d' 등)은
  // env-validation.schema.ts의 Joi pattern이 부팅 시점에 이미 담당하므로 여기서는
  // 그대로 캐스팅함.
  private expiresIn(key: string) {
    return this.configService.getOrThrow<string>(key) as never;
  }
}
