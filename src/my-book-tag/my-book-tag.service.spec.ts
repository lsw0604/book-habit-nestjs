import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { MyBookTagService } from './my-book-tag.service';
import { PrismaService } from '../prisma/prisma.service';
import { TagService } from '../tag/tag.service';
import { MyBookService } from '../my-book/my-book.service';
import { callWhere, createPrismaError } from '../common/testing/test-helpers';

describe('MyBookTagService', () => {
  let service: MyBookTagService;
  let prismaService: {
    myBookTag: {
      create: jest.Mock;
      findMany: jest.Mock;
      findFirst: jest.Mock;
      delete: jest.Mock;
    };
  };
  let tagService: { findOrCreate: jest.Mock };
  let myBookService: { assertOwnership: jest.Mock };

  beforeEach(async () => {
    prismaService = {
      myBookTag: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        delete: jest.fn(),
      },
    };
    tagService = { findOrCreate: jest.fn() };
    myBookService = { assertOwnership: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MyBookTagService,
        { provide: PrismaService, useValue: prismaService },
        { provide: TagService, useValue: tagService },
        { provide: MyBookService, useValue: myBookService },
      ],
    }).compile();

    service = module.get(MyBookTagService);
  });

  describe('create', () => {
    it('소유권을 확인하고 태그를 findOrCreate한 뒤 연결한다', async () => {
      myBookService.assertOwnership.mockResolvedValue({
        book: { totalPage: 300 },
      });
      tagService.findOrCreate.mockResolvedValue({ id: 10, value: '자기계발' });
      prismaService.myBookTag.create.mockResolvedValue({
        id: 1,
        myBookId: 1,
        tag: { id: 10, value: '자기계발' },
      });

      await service.create(1, { myBookId: 1, tagValue: '자기계발' });

      expect(myBookService.assertOwnership).toHaveBeenCalledWith(1, 1);
      expect(tagService.findOrCreate).toHaveBeenCalledWith('자기계발');
      const [[createArgs]] = prismaService.myBookTag.create.mock.calls as [
        [{ data: { myBookId: number; tagId: number } }],
      ];
      expect(createArgs.data).toEqual({ myBookId: 1, tagId: 10 });
    });

    it('이미 등록된 태그면(P2002) ConflictException을 던진다', async () => {
      myBookService.assertOwnership.mockResolvedValue({
        book: { totalPage: 300 },
      });
      tagService.findOrCreate.mockResolvedValue({ id: 10, value: '자기계발' });
      prismaService.myBookTag.create.mockRejectedValue(
        createPrismaError('P2002', { target: ['tagId'] }),
      );

      await expect(
        service.create(1, { myBookId: 1, tagValue: '자기계발' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('findAll', () => {
    it('소유권을 확인한 뒤 목록을 조회한다', async () => {
      myBookService.assertOwnership.mockResolvedValue({
        book: { totalPage: 300 },
      });
      prismaService.myBookTag.findMany.mockResolvedValue([]);

      await service.findAll(1, 1);

      expect(myBookService.assertOwnership).toHaveBeenCalledWith(1, 1);
    });
  });

  describe('remove', () => {
    // mock Prisma는 where를 평가하지 않으므로, 소유권 조건이 빠져도 아래 404 테스트는
    // 통과한다. 조건 자체를 단언해야 남의 태그를 지울 수 있게 되는 회귀를 잡는다.
    it('선행 조회는 id와 MyBook 소유자(userId)를 함께 걸어 조회한다', async () => {
      prismaService.myBookTag.findFirst.mockResolvedValue({ id: 3 });

      await service.remove(7, 3);

      expect(callWhere(prismaService.myBookTag.findFirst)).toEqual({
        id: 3,
        myBook: { userId: 7 },
      });
    });

    it('본인 소유가 아니면 NotFoundException을 던지고 삭제하지 않는다', async () => {
      prismaService.myBookTag.findFirst.mockResolvedValue(null);

      await expect(service.remove(1, 999)).rejects.toThrow(NotFoundException);
      expect(prismaService.myBookTag.delete).not.toHaveBeenCalled();
    });

    it('본인 소유면 삭제한다', async () => {
      prismaService.myBookTag.findFirst.mockResolvedValue({ id: 1 });

      await service.remove(1, 1);

      expect(prismaService.myBookTag.delete).toHaveBeenCalledWith({
        where: { id: 1 },
      });
    });
  });
});
