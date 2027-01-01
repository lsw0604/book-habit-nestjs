import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { BookNoteService } from './book-note.service';
import { PrismaService } from '../prisma/prisma.service';
import { MyBookService } from '../my-book/my-book.service';
import { builtInSectionDefinitions } from './book-note.templates';
import { callWhere } from '../common/testing/test-helpers';

const CREATED_AT = new Date('2026-10-20T00:00:00.000Z');

function fakeNote(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    myBookId: 1,
    template: 'BON_KKAE_JEOK',
    customTemplateId: null,
    customTemplate: null,
    sections: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

/** 기본 템플릿의 모든 섹션을 빈 내용으로 펼친 응답. */
function emptySections(
  template: Parameters<typeof builtInSectionDefinitions>[0],
) {
  return builtInSectionDefinitions(template).map((definition) => ({
    ...definition,
    content: '',
    updatedAt: null,
  }));
}

/** 내 템플릿 행. c_a는 쓰는 섹션, c_b는 템플릿에서 뺀 섹션이다. */
function fakeCustomTemplate(overrides: Record<string, unknown> = {}) {
  return {
    id: 12,
    name: '소설 노트',
    description: '',
    deletedAt: null,
    sections: [
      { key: 'c_a', label: '인물', prompt: '누구?', removedAt: null },
      { key: 'c_b', label: '장면', prompt: '', removedAt: CREATED_AT },
    ],
    ...overrides,
  };
}

describe('BookNoteService', () => {
  let service: BookNoteService;
  let prismaService: {
    bookNote: {
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      findUniqueOrThrow: jest.Mock;
      upsert: jest.Mock;
      deleteMany: jest.Mock;
    };
    bookNoteSection: { deleteMany: jest.Mock; upsert: jest.Mock };
    customBookNoteTemplate: { findFirst: jest.Mock };
    $transaction: jest.Mock;
  };
  let myBookService: { assertOwnership: jest.Mock };
  /** 트랜잭션 안에서 일어난 호출 순서(모델.메서드). */
  let calls: string[];

  beforeEach(async () => {
    calls = [];
    const track = (
      name: string,
      impl: (...args: unknown[]) => unknown = () => undefined,
    ) =>
      jest.fn((...args: unknown[]) => {
        calls.push(name);
        return impl(...args);
      });

    prismaService = {
      bookNote: {
        findFirst: jest.fn(),
        findUnique: track('bookNote.findUnique', () => null),
        findUniqueOrThrow: track('bookNote.findUniqueOrThrow', () =>
          fakeNote(),
        ),
        upsert: track('bookNote.upsert', () => ({ id: 10 })),
        deleteMany: jest.fn(),
      },
      bookNoteSection: {
        deleteMany: track('bookNoteSection.deleteMany'),
        upsert: track('bookNoteSection.upsert'),
      },
      customBookNoteTemplate: {
        findFirst: jest.fn().mockResolvedValue(fakeCustomTemplate()),
      },
      $transaction: jest.fn((fn: (tx: unknown) => unknown) =>
        fn(prismaService),
      ),
    };
    myBookService = { assertOwnership: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookNoteService,
        { provide: PrismaService, useValue: prismaService },
        { provide: MyBookService, useValue: myBookService },
      ],
    }).compile();

    service = module.get(BookNoteService);
  });

  describe('findTemplates', () => {
    it('모든 템플릿을 섹션 정의와 함께 돌려준다', () => {
      const templates = service.findTemplates();

      expect(templates.map(({ template }) => template)).toEqual([
        'ONE_SENTENCE',
        'BON_KKAE_JEOK',
        'KWL',
        'THREE_TWO_ONE',
        'FREE',
      ]);
      expect(
        templates
          .filter(({ recommended }) => recommended)
          .map((t) => t.template),
      ).toEqual(['ONE_SENTENCE']);
    });
  });

  describe('findByMyBookId', () => {
    it('myBook.userId로 소유권을 걸어 조회한다', async () => {
      prismaService.bookNote.findFirst.mockResolvedValue(null);

      await service.findByMyBookId(7, 1);

      expect(callWhere(prismaService.bookNote.findFirst)).toEqual({
        myBookId: 1,
        myBook: { userId: 7 },
      });
    });

    it('노트가 없거나 남의 것이면 null이다', async () => {
      prismaService.bookNote.findFirst.mockResolvedValue(null);

      await expect(service.findByMyBookId(7, 1)).resolves.toBeNull();
    });

    it('템플릿의 모든 섹션을 정의 순서대로 채워 돌려준다', async () => {
      const updatedAt = new Date('2026-10-21T00:00:00.000Z');
      prismaService.bookNote.findFirst.mockResolvedValue(
        fakeNote({
          sections: [{ key: 'apply', content: '매일 10쪽', updatedAt }],
        }),
      );

      const result = await service.findByMyBookId(7, 1);

      const [seen, realized, apply] = emptySections('BON_KKAE_JEOK');
      expect(result?.sections).toEqual([
        seen,
        realized,
        { ...apply, content: '매일 10쪽', updatedAt },
      ]);
    });
  });

  describe('upsert', () => {
    it('소유권을 먼저 확인하고, 실패하면 DB에 쓰지 않는다', async () => {
      myBookService.assertOwnership.mockRejectedValue(new NotFoundException());

      await expect(
        service.upsert(7, 1, { template: 'BON_KKAE_JEOK', sections: [] }),
      ).rejects.toThrow(NotFoundException);
      expect(myBookService.assertOwnership).toHaveBeenCalledWith(7, 1);
      expect(prismaService.$transaction).not.toHaveBeenCalled();
    });

    it('섹션 검증에 실패하면 트랜잭션을 시작하지 않는다(400)', async () => {
      await expect(
        service.upsert(7, 1, {
          template: 'BON_KKAE_JEOK',
          sections: [{ key: 'learned', content: 'KWL의 섹션' }],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prismaService.$transaction).not.toHaveBeenCalled();
    });

    it('myBookId로 노트를 upsert하고, 값이 있는 섹션은 (bookNoteId, key)로 upsert한다', async () => {
      await service.upsert(7, 1, {
        template: 'BON_KKAE_JEOK',
        sections: [{ key: 'seen', content: '핵심' }],
      });

      expect(prismaService.bookNote.upsert).toHaveBeenCalledWith({
        where: { myBookId: 1 },
        create: {
          myBookId: 1,
          template: 'BON_KKAE_JEOK',
          customTemplateId: null,
        },
        update: { template: 'BON_KKAE_JEOK', customTemplateId: null },
        select: { id: true },
      });
      expect(prismaService.bookNoteSection.upsert).toHaveBeenCalledWith({
        where: { bookNoteId_key: { bookNoteId: 10, key: 'seen' } },
        create: { bookNoteId: 10, key: 'seen', content: '핵심' },
        update: { content: '핵심' },
      });
    });

    it('비운 섹션은 행을 지우고, 보내지 않은 섹션은 건드리지 않는다', async () => {
      prismaService.bookNote.findUnique.mockReturnValue({
        template: 'BON_KKAE_JEOK',
        customTemplateId: null,
      });

      await service.upsert(7, 1, {
        template: 'BON_KKAE_JEOK',
        sections: [
          { key: 'seen', content: ' ' },
          { key: 'apply', content: '실천' },
        ],
      });

      expect(prismaService.bookNoteSection.deleteMany).toHaveBeenCalledTimes(1);
      expect(callWhere(prismaService.bookNoteSection.deleteMany)).toEqual({
        bookNoteId: 10,
        key: { in: ['seen'] },
      });
      expect(prismaService.bookNoteSection.upsert).toHaveBeenCalledTimes(1);
      // 'realized'는 요청에 없으므로 어떤 호출에도 나타나지 않는다.
      expect(
        JSON.stringify(prismaService.bookNoteSection.upsert.mock.calls),
      ).not.toContain('realized');
    });

    it('템플릿이 바뀌면 기존 섹션을 모두 지운 뒤 새 섹션을 쓴다', async () => {
      prismaService.bookNote.findUnique.mockReturnValue({
        template: 'ONE_SENTENCE',
        customTemplateId: null,
      });

      await service.upsert(7, 1, {
        template: 'BON_KKAE_JEOK',
        sections: [{ key: 'seen', content: '핵심' }],
      });

      expect(callWhere(prismaService.bookNoteSection.deleteMany)).toEqual({
        bookNoteId: 10,
      });
      expect(calls.indexOf('bookNoteSection.deleteMany')).toBeLessThan(
        calls.indexOf('bookNoteSection.upsert'),
      );
    });

    it('템플릿이 같으면 섹션 전체 삭제를 하지 않는다', async () => {
      prismaService.bookNote.findUnique.mockReturnValue({
        template: 'BON_KKAE_JEOK',
        customTemplateId: null,
      });

      await service.upsert(7, 1, {
        template: 'BON_KKAE_JEOK',
        sections: [{ key: 'seen', content: '핵심' }],
      });

      expect(prismaService.bookNoteSection.deleteMany).not.toHaveBeenCalled();
    });

    it('처음 만드는 노트는 섹션 전체 삭제를 하지 않는다', async () => {
      await service.upsert(7, 1, {
        template: 'KWL',
        sections: [{ key: 'know', content: '조금 안다' }],
      });

      expect(prismaService.bookNoteSection.deleteMany).not.toHaveBeenCalled();
    });

    it('저장한 결과를 다시 읽어 응답 형태로 돌려준다', async () => {
      prismaService.bookNote.findUniqueOrThrow.mockReturnValue(
        fakeNote({ template: 'ONE_SENTENCE' }),
      );

      const result = await service.upsert(7, 1, {
        template: 'ONE_SENTENCE',
        sections: [],
      });

      expect(result).toEqual({
        myBookId: 1,
        template: 'ONE_SENTENCE',
        customTemplate: null,
        sections: emptySections('ONE_SENTENCE'),
        createdAt: CREATED_AT,
        updatedAt: CREATED_AT,
      });
    });
  });

  describe('내 템플릿으로 저장', () => {
    /** 지금 저장돼 있는 노트. 같은 내 템플릿(12)으로 writtenKeys에 글을 썼다. */
    function givenNote(customTemplateId: number, writtenKeys: string[] = []) {
      prismaService.bookNote.findUnique.mockReturnValue({
        template: 'CUSTOM',
        customTemplateId,
        sections: writtenKeys.map((key) => ({ key })),
      });
    }

    function save(
      sections: { key: string; content: string }[] = [],
      customTemplateId: number | undefined = 12,
    ) {
      return service.upsert(7, 1, {
        template: 'CUSTOM',
        customTemplateId,
        sections,
      });
    }

    beforeEach(() => {
      prismaService.bookNote.findUniqueOrThrow.mockReturnValue(
        fakeNote({
          template: 'CUSTOM',
          customTemplateId: 12,
          customTemplate: fakeCustomTemplate(),
        }),
      );
    });

    it('CUSTOM인데 customTemplateId가 없으면 400이다', async () => {
      await expect(
        service.upsert(7, 1, { template: 'CUSTOM', sections: [] }),
      ).rejects.toThrow(BadRequestException);
      expect(prismaService.$transaction).not.toHaveBeenCalled();
    });

    it('기본 템플릿에 customTemplateId를 보내면 400이다', async () => {
      await expect(
        service.upsert(7, 1, {
          template: 'FREE',
          customTemplateId: 12,
          sections: [],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prismaService.$transaction).not.toHaveBeenCalled();
    });

    it('템플릿을 userId로 걸러 조회하고, 없거나 남의 것이면 404다', async () => {
      prismaService.customBookNoteTemplate.findFirst.mockResolvedValue(null);

      await expect(save()).rejects.toThrow(NotFoundException);
      expect(callWhere(prismaService.customBookNoteTemplate.findFirst)).toEqual(
        { id: 12, userId: 7 },
      );
      expect(prismaService.$transaction).not.toHaveBeenCalled();
    });

    it('템플릿 연결을 함께 저장한다', async () => {
      await save([{ key: 'c_a', content: '주인공' }]);

      expect(prismaService.bookNote.upsert).toHaveBeenCalledWith({
        where: { myBookId: 1 },
        create: { myBookId: 1, template: 'CUSTOM', customTemplateId: 12 },
        update: { template: 'CUSTOM', customTemplateId: 12 },
        select: { id: true },
      });
    });

    describe('삭제한 템플릿', () => {
      beforeEach(() => {
        prismaService.customBookNoteTemplate.findFirst.mockResolvedValue(
          fakeCustomTemplate({ deletedAt: CREATED_AT }),
        );
      });

      it('그 템플릿을 쓰던 노트는 저장할 수 있다', async () => {
        givenNote(12);

        await expect(
          save([{ key: 'c_a', content: '수정' }]),
        ).resolves.toBeDefined();
      });

      it('다른 템플릿을 쓰던 노트나 새 노트에는 404다', async () => {
        givenNote(13);
        await expect(save()).rejects.toThrow(NotFoundException);

        prismaService.bookNote.findUnique.mockReturnValue(null);
        await expect(save()).rejects.toThrow(NotFoundException);
        expect(prismaService.$transaction).not.toHaveBeenCalled();
      });
    });

    it('뺀 섹션은 이 노트에 쓴 내용이 있을 때만 저장할 수 있다', async () => {
      givenNote(12, ['c_b']);
      await expect(
        save([{ key: 'c_b', content: '수정' }]),
      ).resolves.toBeDefined();

      givenNote(12, ['c_a']);
      await expect(save([{ key: 'c_b', content: '새로' }])).rejects.toThrow(
        BadRequestException,
      );
    });

    it('내 템플릿을 다른 내 템플릿으로 바꾸면 기존 섹션을 모두 지운다', async () => {
      givenNote(12, ['c_a']);

      await save([], 13);

      expect(callWhere(prismaService.bookNoteSection.deleteMany)).toEqual({
        bookNoteId: 10,
      });
    });

    it('같은 내 템플릿으로 저장하면 섹션 전체 삭제를 하지 않는다', async () => {
      givenNote(12, ['c_a']);

      await save([{ key: 'c_a', content: '수정' }]);

      expect(prismaService.bookNoteSection.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('내 템플릿 노트의 응답', () => {
    it('템플릿 이름과 삭제 여부, 내용이 있는 뺀 섹션을 함께 돌려준다', async () => {
      prismaService.bookNote.findFirst.mockResolvedValue(
        fakeNote({
          template: 'CUSTOM',
          customTemplateId: 12,
          customTemplate: fakeCustomTemplate({ deletedAt: CREATED_AT }),
          sections: [{ key: 'c_b', content: '남은 글', updatedAt: CREATED_AT }],
        }),
      );

      await expect(service.findByMyBookId(7, 1)).resolves.toEqual({
        myBookId: 1,
        template: 'CUSTOM',
        customTemplate: { id: 12, name: '소설 노트', deleted: true },
        sections: [
          {
            key: 'c_a',
            label: '인물',
            prompt: '누구?',
            placeholder: '',
            maxLength: 1000,
            removed: false,
            content: '',
            updatedAt: null,
          },
          {
            key: 'c_b',
            label: '장면',
            prompt: '',
            placeholder: '',
            maxLength: 1000,
            removed: true,
            content: '남은 글',
            updatedAt: CREATED_AT,
          },
        ],
        createdAt: CREATED_AT,
        updatedAt: CREATED_AT,
      });
    });

    // 빈 노트로 보여주면 글이 사라진 것처럼 보인다. DB를 직접 고쳤을 때만 생기므로 드러낸다.
    it('CUSTOM인데 템플릿 연결이 없으면 500이다', async () => {
      prismaService.bookNote.findFirst.mockResolvedValue(
        fakeNote({ template: 'CUSTOM' }),
      );

      await expect(service.findByMyBookId(7, 1)).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });

  describe('remove', () => {
    it('myBook.userId로 소유권을 걸어 지운다', async () => {
      prismaService.bookNote.deleteMany.mockResolvedValue({ count: 1 });

      await service.remove(7, 1);

      expect(callWhere(prismaService.bookNote.deleteMany)).toEqual({
        myBookId: 1,
        myBook: { userId: 7 },
      });
    });

    it('지운 것이 없으면(없거나 남의 것) NotFoundException을 던진다', async () => {
      prismaService.bookNote.deleteMany.mockResolvedValue({ count: 0 });

      await expect(service.remove(7, 1)).rejects.toThrow(NotFoundException);
    });
  });
});
