import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Provider } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { UserService } from './user.service';
import { UserResponseSelect } from './user-response.select';
import { PrismaService } from '../prisma/prisma.service';
import {
  callData,
  createPrismaError,
  callWhere,
  firstCallArg,
} from '../common/testing/test-helpers';

jest.mock('bcrypt');

describe('UserService', () => {
  let service: UserService;
  let prismaService: {
    user: {
      create: jest.Mock;
      findMany: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
  };
  const bcryptHash = bcrypt.hash as unknown as jest.Mock;

  beforeEach(async () => {
    prismaService = {
      user: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };
    bcryptHash.mockReset();
    bcryptHash.mockResolvedValue('hashed-password');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: PrismaService, useValue: prismaService },
      ],
    }).compile();

    service = module.get(UserService);
  });

  describe('create', () => {
    it('비밀번호를 해시해서 생성한다', async () => {
      prismaService.user.create.mockResolvedValue({
        id: 1,
        email: 'a@a.com',
        name: '홍길동',
      });

      await service.create({
        email: 'a@a.com',
        password: 'password1234',
        name: '홍길동',
      });

      expect(bcryptHash).toHaveBeenCalledWith('password1234', 10);
      const data = callData<{ password: string }>(prismaService.user.create);
      expect(data.password).toBe('hashed-password');
      const arg = firstCallArg(prismaService.user.create) as {
        select: unknown;
        omit?: unknown;
      };
      expect(arg.select).toBe(UserResponseSelect);
      expect(arg.omit).toBeUndefined();
    });

    it('이미 가입된 이메일이면(P2002) ConflictException을 던진다', async () => {
      prismaService.user.create.mockRejectedValue(
        createPrismaError('P2002', { target: ['email'] }),
      );

      await expect(
        service.create({
          email: 'a@a.com',
          password: 'password1234',
          name: '홍길동',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('createOAuthUser', () => {
    it('비밀번호 해시 없이 생성한다', async () => {
      prismaService.user.create.mockResolvedValue({ id: 1 });

      await service.createOAuthUser({
        providerId: '12345',
        email: null,
        name: '카카오유저',
        provider: Provider.KAKAO,
      });

      expect(bcryptHash).not.toHaveBeenCalled();
      expect(callData(prismaService.user.create)).toEqual({
        providerId: '12345',
        email: null,
        name: '카카오유저',
        provider: Provider.KAKAO,
      });
    });

    it('이미 가입된 이메일이면(P2002) ConflictException을 던진다', async () => {
      prismaService.user.create.mockRejectedValue(
        createPrismaError('P2002', { target: ['email'] }),
      );

      await expect(
        service.createOAuthUser({
          providerId: '999',
          email: 'a@a.com',
          name: '홍길동',
          provider: Provider.KAKAO,
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('createOAuthUser 동시 가입', () => {
    it('같은 (provider, providerId)가 먼저 만들어졌으면(P2002) 실패 대신 그 유저를 돌려준다', async () => {
      const existing = { id: 7, provider: Provider.KAKAO, providerId: '12345' };
      prismaService.user.create.mockRejectedValue(
        createPrismaError('P2002', {
          target: 'User_provider_providerId_key',
        }),
      );
      prismaService.user.findUnique.mockResolvedValue(existing);

      const result = await service.createOAuthUser({
        providerId: '12345',
        email: null,
        name: 'kakao_12345',
        provider: Provider.KAKAO,
      });

      expect(result).toBe(existing);
    });
  });

  describe('findBySocialIdentity', () => {
    it('(provider, providerId) 복합 유니크로 조회한다', async () => {
      prismaService.user.findUnique.mockResolvedValue(null);

      await service.findBySocialIdentity(Provider.KAKAO, '12345');

      expect(callWhere(prismaService.user.findUnique)).toEqual({
        provider_providerId: { provider: Provider.KAKAO, providerId: '12345' },
      });
    });
  });

  describe('exists', () => {
    it('id로 조회해 있으면 true, 없으면 false를 돌려준다', async () => {
      prismaService.user.findUnique.mockResolvedValueOnce({ id: 1 });
      prismaService.user.findUnique.mockResolvedValueOnce(null);

      await expect(service.exists(1)).resolves.toBe(true);
      await expect(service.exists(2)).resolves.toBe(false);
      expect(callWhere(prismaService.user.findUnique)).toEqual({ id: 1 });
    });
  });

  describe('findOne', () => {
    it('존재하지 않으면 NotFoundException을 던진다', async () => {
      prismaService.user.findUnique.mockResolvedValue(null);

      await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    });

    // omit({ password })였을 때 providerId·createdAt이 문서 없이 응답에 실렸다.
    it('응답 필드를 UserResponseSelect로 골라서 조회한다', async () => {
      prismaService.user.findUnique.mockResolvedValue({ id: 1 });

      await service.findOne(1);

      expect(prismaService.user.findUnique).toHaveBeenCalledWith({
        where: { id: 1 },
        select: UserResponseSelect,
      });
    });
  });

  describe('update', () => {
    it('대상이 없으면 NotFoundException을 던진다', async () => {
      prismaService.user.findUnique.mockResolvedValue(null);

      await expect(service.update(999, { name: '수정' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('소셜 계정은 비밀번호 설정을 BadRequestException으로 거부한다', async () => {
      prismaService.user.findUnique.mockResolvedValue({
        id: 1,
        provider: Provider.KAKAO,
      });

      await expect(
        service.update(1, { password: 'newpassword1234' }),
      ).rejects.toThrow(BadRequestException);
      expect(prismaService.user.update).not.toHaveBeenCalled();
    });

    it('소셜 계정도 연락처 이메일은 바꿀 수 있다(신원은 providerId라 영향 없음)', async () => {
      prismaService.user.findUnique.mockResolvedValue({
        id: 1,
        provider: Provider.KAKAO,
      });
      prismaService.user.update.mockResolvedValue({ id: 1 });

      await service.update(1, { email: 'contact@example.com' });

      expect(callData(prismaService.user.update)).toEqual({
        email: 'contact@example.com',
      });
    });

    it('소셜 계정도 이름 같은 다른 필드는 수정할 수 있다', async () => {
      prismaService.user.findUnique.mockResolvedValue({
        id: 1,
        provider: Provider.KAKAO,
      });
      prismaService.user.update.mockResolvedValue({ id: 1 });

      await service.update(1, { name: '새 이름' });

      expect(callData(prismaService.user.update)).toEqual({ name: '새 이름' });
    });

    it('password가 있으면 새로 해시해서 수정한다', async () => {
      prismaService.user.findUnique.mockResolvedValue({
        id: 1,
        provider: Provider.LOCAL,
      });
      prismaService.user.update.mockResolvedValue({
        id: 1,
        provider: Provider.LOCAL,
      });

      await service.update(1, { password: 'newpassword1234' });

      expect(bcryptHash).toHaveBeenCalledWith('newpassword1234', 10);
      const data = callData<{ password: string }>(prismaService.user.update);
      expect(data.password).toBe('hashed-password');
    });

    it('password가 없으면 해시 없이 dto를 그대로 사용한다', async () => {
      prismaService.user.findUnique.mockResolvedValue({
        id: 1,
        provider: Provider.LOCAL,
      });
      prismaService.user.update.mockResolvedValue({
        id: 1,
        provider: Provider.LOCAL,
      });

      await service.update(1, { name: '수정된 이름' });

      expect(bcryptHash).not.toHaveBeenCalled();
      expect(callData(prismaService.user.update)).toEqual({
        name: '수정된 이름',
      });
    });

    it('이메일을 다른 유저가 이미 쓰고 있으면(P2002) ConflictException을 던진다', async () => {
      prismaService.user.findUnique.mockResolvedValue({
        id: 1,
        provider: Provider.LOCAL,
      });
      prismaService.user.update.mockRejectedValue(
        createPrismaError('P2002', { target: ['email'] }),
      );

      await expect(service.update(1, { email: 'taken@a.com' })).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('remove', () => {
    it('대상이 없으면 NotFoundException을 던지고 delete를 호출하지 않는다', async () => {
      prismaService.user.findUnique.mockResolvedValue(null);

      await expect(service.remove(999)).rejects.toThrow(NotFoundException);
      expect(prismaService.user.delete).not.toHaveBeenCalled();
    });

    it('존재하면 삭제한다', async () => {
      prismaService.user.findUnique.mockResolvedValue({ id: 1 });
      prismaService.user.delete.mockResolvedValue({ id: 1 });

      await service.remove(1);

      expect(prismaService.user.delete).toHaveBeenCalledWith({
        where: { id: 1 },
        select: UserResponseSelect,
      });
    });
  });
});
