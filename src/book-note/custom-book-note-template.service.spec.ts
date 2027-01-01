import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { WithdrawnUserException } from '../common';
import {
  callData,
  callWhere,
  createPrismaError,
} from '../common/testing/test-helpers';
import { PrismaService } from '../prisma/prisma.service';
import { CustomBookNoteTemplateService } from './custom-book-note-template.service';

const OWNED = { id: 12, userId: 7, deletedAt: null };

/** DB 행. c_a, c_c는 쓰는 섹션이고 c_b는 템플릿에서 뺀 섹션이다. */
function fakeRow() {
  return {
    id: 12,
    name: '소설 노트',
    description: '',
    deletedAt: null,
    sections: [
      { key: 'c_a', label: '인물', prompt: '누구?', removedAt: null },
      { key: 'c_b', label: '장면', prompt: '', removedAt: new Date() },
      { key: 'c_c', label: '문장', prompt: '', removedAt: null },
    ],
  };
}

describe('CustomBookNoteTemplateService', () => {
  let service: CustomBookNoteTemplateService;
  let template: Record<
    | 'findMany'
    | 'findFirst'
    | 'findUniqueOrThrow'
    | 'count'
    | 'create'
    | 'update'
    | 'delete'
    | 'deleteMany',
    jest.Mock
  >;
  let section: Record<
    'createMany' | 'update' | 'updateMany' | 'delete' | 'deleteMany',
    jest.Mock
  >;
  let transaction: jest.Mock;

  beforeEach(async () => {
    template = {
      findMany: jest.fn().mockResolvedValue([fakeRow()]),
      findFirst: jest.fn().mockResolvedValue(fakeRow()),
      findUniqueOrThrow: jest.fn().mockResolvedValue(fakeRow()),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue(fakeRow()),
      update: jest.fn().mockResolvedValue(fakeRow()),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    };
    section = {
      createMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    };
    const prisma: Record<string, unknown> = {
      customBookNoteTemplate: template,
      customBookNoteTemplateSection: section,
    };
    transaction = jest.fn((fn: (tx: unknown) => unknown) => fn(prisma));
    prisma.$transaction = transaction;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomBookNoteTemplateService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    service = module.get(CustomBookNoteTemplateService);
  });

  describe('findAll', () => {
    it('내 것 중 삭제하지 않은 템플릿만 조회한다', async () => {
      await service.findAll(7);

      expect(callWhere(template.findMany)).toEqual({
        userId: 7,
        deletedAt: null,
      });
    });

    it('뺀 섹션과 내부 필드는 응답에 넣지 않는다', async () => {
      await expect(service.findAll(7)).resolves.toEqual([
        {
          id: 12,
          name: '소설 노트',
          description: '',
          sections: [
            {
              key: 'c_a',
              label: '인물',
              prompt: '누구?',
              placeholder: '',
              maxLength: 1000,
            },
            {
              key: 'c_c',
              label: '문장',
              prompt: '',
              placeholder: '',
              maxLength: 1000,
            },
          ],
        },
      ]);
    });
  });

  describe('create', () => {
    const dto = {
      name: '소설 노트',
      sections: [{ label: '인물', prompt: '누구?' }, { label: '장면' }],
    };

    it('삭제하지 않은 템플릿이 20개면 409이고 만들지 않는다', async () => {
      template.count.mockResolvedValue(20);

      await expect(service.create(7, dto)).rejects.toThrow(ConflictException);
      expect(callWhere(template.count)).toEqual({ userId: 7, deletedAt: null });
      expect(template.create).not.toHaveBeenCalled();
    });

    it('19개면 만들 수 있다', async () => {
      template.count.mockResolvedValue(19);

      await service.create(7, dto);

      expect(template.create).toHaveBeenCalledTimes(1);
    });

    it('섹션 key는 서버가 만들고, 순서는 배열 순서이며, 생략한 값은 빈 문자열이다', async () => {
      await service.create(7, dto);

      const data = callData<{
        userId: number;
        description: string;
        sections: {
          create: {
            key: string;
            label: string;
            prompt: string;
            order: number;
          }[];
        };
      }>(template.create);
      expect(data).toMatchObject({
        userId: 7,
        name: '소설 노트',
        description: '',
      });
      const created = data.sections.create;
      expect(
        created.map(({ label, prompt, order }) => ({ label, prompt, order })),
      ).toEqual([
        { label: '인물', prompt: '누구?', order: 0 },
        { label: '장면', prompt: '', order: 1 },
      ]);
      const keys = created.map(({ key }) => key);
      keys.forEach((key) => expect(key).toMatch(/^c_[0-9a-f]{16}$/));
      expect(new Set(keys).size).toBe(2);
    });

    it('탈퇴한 계정이면 401이다', async () => {
      template.create.mockRejectedValue(
        createPrismaError('P2003', {
          constraint: 'CustomBookNoteTemplate_userId_fkey',
        }),
      );

      await expect(service.create(7, dto)).rejects.toThrow(
        WithdrawnUserException,
      );
    });
  });

  describe('update', () => {
    it('내 것 중 삭제하지 않은 템플릿만 읽고 고친다', async () => {
      await service.update(7, 12, {
        name: '새 이름',
        sections: [{ key: 'c_a', label: '인물' }],
      });

      expect(callWhere(template.findFirst)).toEqual(OWNED);
      expect(callWhere(template.update)).toEqual(OWNED);
      expect(callData(template.update)).toEqual({
        name: '새 이름',
        description: '',
      });
    });

    it('템플릿이 없거나 남의 것이면 404이고 쓰지 않는다', async () => {
      template.findFirst.mockResolvedValue(null);

      await expect(
        service.update(7, 12, { name: 'x', sections: [{ label: 'y' }] }),
      ).rejects.toThrow(NotFoundException);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('읽은 직후 삭제된 템플릿(P2025)도 404다', async () => {
      template.update.mockRejectedValue(createPrismaError('P2025'));

      await expect(
        service.update(7, 12, { name: 'x', sections: [{ label: 'y' }] }),
      ).rejects.toThrow(NotFoundException);
    });

    it('남은 섹션은 고치고, 새 섹션은 만들고, 빠진 섹션은 지우지 않고 표시한다', async () => {
      await service.update(7, 12, {
        name: '소설 노트',
        sections: [{ label: '새 섹션' }, { key: 'c_a', label: '등장인물' }],
      });

      expect(section.update).toHaveBeenCalledTimes(1);
      expect(section.update).toHaveBeenCalledWith({
        where: { templateId_key: { templateId: 12, key: 'c_a' } },
        data: { label: '등장인물', prompt: '', order: 1 },
      });

      const [created] = callData<
        { key: string; templateId: number; label: string; order: number }[]
      >(section.createMany);
      expect(created).toMatchObject({
        templateId: 12,
        label: '새 섹션',
        order: 0,
      });
      expect(created.key).toMatch(/^c_[0-9a-f]{16}$/);

      // 이미 뺀 c_b는 다시 표시하지 않는다.
      expect(callWhere(section.updateMany)).toEqual({
        templateId: 12,
        key: { in: ['c_c'] },
      });
      expect(
        callData<{ removedAt: unknown }>(section.updateMany).removedAt,
      ).toBeInstanceOf(Date);
      for (const mock of [
        section.delete,
        section.deleteMany,
        template.delete,
        template.deleteMany,
      ]) {
        expect(mock).not.toHaveBeenCalled();
      }
    });

    it.each([
      ['모르는 key', [{ key: 'c_x', label: 'x' }]],
      ['이미 뺀 key', [{ key: 'c_b', label: 'x' }]],
      [
        '중복된 key',
        [
          { key: 'c_a', label: 'x' },
          { key: 'c_a', label: 'y' },
        ],
      ],
    ])('%s는 400이고 쓰지 않는다', async (_, sections) => {
      await expect(
        service.update(7, 12, { name: 'x', sections }),
      ).rejects.toThrow(BadRequestException);
      expect(transaction).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('행을 지우지 않고 deletedAt만 쓴다', async () => {
      await service.remove(7, 12);

      expect(callWhere(template.update)).toEqual(OWNED);
      expect(
        callData<{ deletedAt: unknown }>(template.update).deletedAt,
      ).toBeInstanceOf(Date);
      expect(template.delete).not.toHaveBeenCalled();
      expect(template.deleteMany).not.toHaveBeenCalled();
    });

    it('없거나 남의 것이거나 이미 삭제했으면 404다', async () => {
      template.update.mockRejectedValue(createPrismaError('P2025'));

      await expect(service.remove(7, 12)).rejects.toThrow(NotFoundException);
    });
  });
});
