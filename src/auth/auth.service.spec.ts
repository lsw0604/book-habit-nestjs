import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Provider } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { UserResponseSelect } from '../user/user-response.select';
import { UserService } from '../user/user.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { KakaoOAuthService } from './providers';

jest.mock('bcrypt');

const CONFIG_VALUES: Record<string, string> = {
  JWT_ACCESS_SECRET: 'access-secret',
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_SECRET: 'refresh-secret',
  JWT_REFRESH_EXPIRES_IN: '7d',
  KAKAO_CALLBACK_URL: 'https://example.com/auth/kakao/callback',
};

describe('AuthService', () => {
  let service: AuthService;
  let userService: {
    create: jest.Mock;
    findByEmail: jest.Mock;
    findBySocialIdentity: jest.Mock;
    createOAuthUser: jest.Mock;
    findOne: jest.Mock;
  };
  let jwtService: { sign: jest.Mock };
  let kakaoOAuthService: { exchangeCodeForUserInfo: jest.Mock };
  const bcryptCompare = bcrypt.compare as unknown as jest.Mock;

  beforeEach(async () => {
    userService = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      findBySocialIdentity: jest.fn(),
      createOAuthUser: jest.fn(),
      findOne: jest.fn(),
    };
    jwtService = {
      sign: jest.fn(
        (_payload: unknown, options: { secret: string }) =>
          `signed:${options.secret}`,
      ),
    };
    kakaoOAuthService = { exchangeCodeForUserInfo: jest.fn() };
    bcryptCompare.mockReset();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UserService, useValue: userService },
        { provide: JwtService, useValue: jwtService },
        {
          provide: ConfigService,
          useValue: { getOrThrow: (key: string) => CONFIG_VALUES[key] },
        },
        { provide: KakaoOAuthService, useValue: kakaoOAuthService },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  describe('signUp', () => {
    it('회원가입 후 access/refresh 토큰과 유저를 함께 반환한다', async () => {
      const user = { id: 1, email: 'a@a.com', name: '홍길동' };
      userService.create.mockResolvedValue(user);

      const result = await service.signUp({
        email: 'a@a.com',
        password: 'password1234',
        name: '홍길동',
      });

      expect(result.user).toBe(user);
      expect(result.token).toEqual({
        accessToken: 'signed:access-secret',
        refreshToken: 'signed:refresh-secret',
      });
    });
  });

  describe('me', () => {
    it('유저가 있으면 그대로 돌려준다', async () => {
      userService.findOne.mockResolvedValue({ id: 1 });

      await expect(service.me(1)).resolves.toEqual({ id: 1 });
    });

    // 탈퇴 후 남은 access token으로 부르면 404가 아니라 "세션 끝남"(401)이어야
    // 클라이언트의 공통 401 처리가 로그인 화면으로 보낸다.
    it('유저가 없으면(탈퇴) NotFound 대신 UnauthorizedException을 던진다', async () => {
      userService.findOne.mockRejectedValue(new NotFoundException());

      await expect(service.me(1)).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('login', () => {
    it('존재하지 않는 이메일이면 UnauthorizedException을 던진다', async () => {
      userService.findByEmail.mockResolvedValue(null);

      await expect(service.login('a@a.com', 'password')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('소셜 가입이라 password가 없으면 UnauthorizedException을 던진다', async () => {
      userService.findByEmail.mockResolvedValue({
        id: 1,
        email: 'a@a.com',
        password: null,
      });

      await expect(service.login('a@a.com', 'password')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('비밀번호가 일치하지 않으면 UnauthorizedException을 던진다', async () => {
      userService.findByEmail.mockResolvedValue({
        id: 1,
        email: 'a@a.com',
        password: 'hashed',
      });
      bcryptCompare.mockResolvedValue(false);

      await expect(service.login('a@a.com', 'wrong')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('로그인에 성공하면 토큰과 UserResponseDto 필드만 담은 유저를 반환한다', async () => {
      userService.findByEmail.mockResolvedValue({
        id: 1,
        email: 'a@a.com',
        name: '홍길동',
        birthday: null,
        gender: null,
        provider: Provider.LOCAL,
        profile: null,
        password: 'hashed',
        providerId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      bcryptCompare.mockResolvedValue(true);

      const result = await service.login('a@a.com', 'password1234');

      // password뿐 아니라 문서에 없는 providerId·createdAt·updatedAt도 나가지 않는다.
      expect(Object.keys(result.user).sort()).toEqual(
        Object.keys(UserResponseSelect).sort(),
      );
      expect(result.user).toEqual({
        id: 1,
        email: 'a@a.com',
        name: '홍길동',
        birthday: null,
        gender: null,
        provider: Provider.LOCAL,
        profile: null,
      });
      expect(result.token).toEqual({
        accessToken: 'signed:access-secret',
        refreshToken: 'signed:refresh-secret',
      });
    });
  });

  describe('kakaoCallback', () => {
    const socialUserInfo = {
      providerId: '12345',
      email: null,
      name: 'kakao_12345',
      profile: '',
    };

    beforeEach(() => {
      kakaoOAuthService.exchangeCodeForUserInfo.mockResolvedValue(
        socialUserInfo,
      );
    });

    it('처음 로그인하는 유저면 (provider, providerId)로 찾지 못해 계정을 새로 만든다', async () => {
      userService.findBySocialIdentity.mockResolvedValue(null);
      userService.createOAuthUser.mockResolvedValue({
        id: 2,
        email: null,
        name: socialUserInfo.name,
        password: null,
      });

      const result = await service.kakaoCallback('auth-code');

      expect(kakaoOAuthService.exchangeCodeForUserInfo).toHaveBeenCalledWith(
        'auth-code',
        CONFIG_VALUES.KAKAO_CALLBACK_URL,
      );
      expect(userService.findBySocialIdentity).toHaveBeenCalledWith(
        Provider.KAKAO,
        '12345',
      );
      expect(userService.createOAuthUser).toHaveBeenCalledWith({
        ...socialUserInfo,
        provider: Provider.KAKAO,
      });
      expect(result.user).not.toHaveProperty('password');
    });

    it('이미 가입된 유저면 이메일을 조회하지 않고 새로 만들지 않는다', async () => {
      userService.findBySocialIdentity.mockResolvedValue({
        id: 3,
        email: 'changed@example.com',
        name: socialUserInfo.name,
        provider: Provider.KAKAO,
        providerId: '12345',
        password: null,
      });

      const result = await service.kakaoCallback('auth-code');

      // 이메일을 바꿨어도 같은 계정이어야 한다(신원은 이메일이 아니다).
      expect(result.user.id).toBe(3);
      expect(result.user).not.toHaveProperty('providerId');
      expect(userService.findByEmail).not.toHaveBeenCalled();
      expect(userService.createOAuthUser).not.toHaveBeenCalled();
    });
  });

  describe('issueAccessToken', () => {
    it('JWT_ACCESS_SECRET으로 access token만 새로 서명한다', () => {
      const token = service.issueAccessToken({ sub: 1 });

      expect(token).toBe('signed:access-secret');
      expect(jwtService.sign).toHaveBeenCalledTimes(1);
      expect(jwtService.sign).toHaveBeenCalledWith(
        { sub: 1 },
        expect.objectContaining({ secret: CONFIG_VALUES.JWT_ACCESS_SECRET }),
      );
    });
  });
});
