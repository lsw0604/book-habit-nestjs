import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ReadingGoalMetric } from '@prisma/client';
import { ReadingGoalService } from './reading-goal.service';
import { ReadingGoalResponseSelect } from './reading-goal.constants';
import { PrismaService } from '../prisma/prisma.service';
import {
  callData,
  callWhere,
  createPrismaError,
  firstCallArg,
} from '../common/testing/test-helpers';

describe('ReadingGoalService', () => {
  let service: ReadingGoalService;
  let prismaService: {
    readingGoal: {
      create: jest.Mock;
      findMany: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
  };

  beforeEach(async () => {
    prismaService = {
      readingGoal: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReadingGoalService,
        { provide: PrismaService, useValue: prismaService },
      ],
    }).compile();

    service = module.get(ReadingGoalService);
  });

  describe('create', () => {
    // 연간 목표를 NULL로 저장하면 MySQL 유니크가 NULL끼리 같은 값으로 보지 않아 중복이 들어갔다.
    it('month를 생략하면(연간) DB에는 0으로 저장하고 응답은 month: null이다', async () => {
      prismaService.readingGoal.create.mockResolvedValue({ id: 1, month: 0 });

      const result = await service.create(1, {
        year: 2026,
        metric: ReadingGoalMetric.BOOK_COUNT,
        targetValue: 20,
      });

      expect(callData(prismaService.readingGoal.create)).toEqual({
        year: 2026,
        month: 0,
        metric: ReadingGoalMetric.BOOK_COUNT,
        targetValue: 20,
        userId: 1,
      });
      expect(result.month).toBeNull();
    });

    it('월간 목표는 month를 그대로 저장하고 돌려준다', async () => {
      prismaService.readingGoal.create.mockResolvedValue({ id: 2, month: 3 });

      const result = await service.create(1, {
        year: 2026,
        month: 3,
        metric: ReadingGoalMetric.BOOK_COUNT,
        targetValue: 2,
      });

      expect(
        callData<{ month: number }>(prismaService.readingGoal.create).month,
      ).toBe(3);
      expect(result.month).toBe(3);
    });

    it('같은 [userId, year, month, metric] 조합이 이미 있으면(P2002) ConflictException을 던진다', async () => {
      prismaService.readingGoal.create.mockRejectedValue(
        createPrismaError('P2002', { target: ['userId'] }),
      );

      await expect(
        service.create(1, {
          year: 2026,
          metric: ReadingGoalMetric.BOOK_COUNT,
          targetValue: 20,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('탈퇴한 계정의 토큰이면(userId FK 위반, P2003) 500 대신 401을 던진다', async () => {
      prismaService.readingGoal.create.mockRejectedValue(
        createPrismaError('P2003', { constraint: ['userId'] }),
      );

      await expect(
        service.create(1, {
          year: 2026,
          metric: ReadingGoalMetric.BOOK_COUNT,
          targetValue: 20,
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('findAll', () => {
    it('year/month가 없으면 userId만으로 조회한다', async () => {
      prismaService.readingGoal.findMany.mockResolvedValue([]);

      await service.findAll(1);

      expect(callWhere(prismaService.readingGoal.findMany)).toEqual({
        userId: 1,
      });
    });

    it('year/month가 있으면 함께 필터링한다', async () => {
      prismaService.readingGoal.findMany.mockResolvedValue([]);

      await service.findAll(1, 2026, 3);

      expect(callWhere(prismaService.readingGoal.findMany)).toEqual({
        userId: 1,
        year: 2026,
        month: 3,
      });
    });
  });

  describe('findOne', () => {
    it('본인 소유가 아니거나 없으면 NotFoundException을 던진다', async () => {
      prismaService.readingGoal.findFirst.mockResolvedValue(null);

      await expect(service.findOne(1, 999)).rejects.toThrow(NotFoundException);
    });

    it('조회 응답에서 연간 목표(month 0)는 month: null로 바뀐다', async () => {
      prismaService.readingGoal.findMany.mockResolvedValue([
        { id: 1, month: 0 },
        { id: 2, month: 5 },
      ]);

      const result = await service.findAll(1, 2026);

      expect(result.map((goal) => goal.month)).toEqual([null, 5]);
    });

    it('응답 필드를 ReadingGoalResponseSelect로 골라 userId를 싣지 않는다', async () => {
      prismaService.readingGoal.findFirst.mockResolvedValue({ id: 1 });
      prismaService.readingGoal.findMany.mockResolvedValue([]);

      await service.findOne(1, 1);
      await service.findAll(1);

      for (const fn of [
        prismaService.readingGoal.findFirst,
        prismaService.readingGoal.findMany,
      ]) {
        const { select } = firstCallArg(fn) as { select: object };
        expect(select).toBe(ReadingGoalResponseSelect);
      }
      expect(ReadingGoalResponseSelect).not.toHaveProperty('userId');
    });
  });

  describe('update', () => {
    it('대상이 없으면 NotFoundException을 던지고 update를 호출하지 않는다', async () => {
      prismaService.readingGoal.findFirst.mockResolvedValue(null);

      await expect(service.update(1, 999, { targetValue: 30 })).rejects.toThrow(
        NotFoundException,
      );
      expect(prismaService.readingGoal.update).not.toHaveBeenCalled();
    });

    it('본인 소유면 targetValue만 수정한다', async () => {
      prismaService.readingGoal.findFirst.mockResolvedValue({ id: 1 });
      prismaService.readingGoal.update.mockResolvedValue({
        id: 1,
        targetValue: 30,
      });

      await service.update(1, 1, { targetValue: 30 });

      expect(prismaService.readingGoal.update).toHaveBeenCalledWith({
        where: { id: 1, userId: 1 },
        data: { targetValue: 30 },
        select: ReadingGoalResponseSelect,
      });
    });
  });

  describe('remove', () => {
    it('본인 소유가 아니면(P2025) NotFoundException을 던진다', async () => {
      prismaService.readingGoal.delete.mockRejectedValue(
        createPrismaError('P2025'),
      );

      await expect(service.remove(1, 999)).rejects.toThrow(NotFoundException);
    });

    it('본인 소유면 삭제한다', async () => {
      prismaService.readingGoal.delete.mockResolvedValue({ id: 1 });

      await service.remove(1, 1);

      expect(prismaService.readingGoal.delete).toHaveBeenCalledWith({
        where: { id: 1, userId: 1 },
      });
    });
  });
});
