import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MyBookService } from '../my-book/my-book.service';
import {
  BOOK_NOTE_TEMPLATES,
  BUILT_IN_BOOK_NOTE_TEMPLATES,
  builtInSectionDefinitions,
  type BookNoteSectionDefinition,
  type BookNoteTemplateDef,
} from './book-note.templates';
import {
  partitionBookNoteSections,
  toBookNoteSections,
} from './book-note-sections.util';
import {
  CustomBookNoteTemplateSelect,
  customSectionDefinitions,
} from './custom-book-note-template.constants';
import { UpsertBookNoteDto } from './dto/upsert-book-note.dto';
import type {
  BookNoteResponseDto,
  BookNoteTemplateResponseDto,
} from './dto/book-note-response.dto';

/** 응답을 만드는 데 필요한 관계. 내 템플릿의 정의는 DB에 있어 함께 읽는다. */
const BookNoteInclude = {
  sections: true,
  customTemplate: { select: CustomBookNoteTemplateSelect },
} as const satisfies Prisma.BookNoteInclude;

type BookNoteRow = Prisma.BookNoteGetPayload<{
  include: typeof BookNoteInclude;
}>;

/** 저장할 노트가 쓰는 템플릿. writtenKeys는 이 노트에 이미 내용이 있는 섹션의 key다. */
interface ResolvedTemplate {
  customTemplateId: number | null;
  definitions: BookNoteSectionDefinition[];
  writtenKeys: ReadonlySet<string>;
}

/**
 * 책 한 권 단위 개인 노트. MyBook당 하나라 경로 식별자로 myBookId를 쓴다
 * (MyBook의 by-isbn처럼 상위 리소스 식별자로 유일한 자식을 찾는다).
 *
 * 소유권은 MyBook을 통해서만 확인한다. 조회는 where에 `myBook: { userId }`를 걸어
 * 남의 것이면 null을 돌려주고, 쓰기는 MyBookService.assertOwnership으로 먼저 확인한다.
 */
@Injectable()
export class BookNoteService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly myBookService: MyBookService,
  ) {}

  findTemplates(): BookNoteTemplateResponseDto[] {
    return BUILT_IN_BOOK_NOTE_TEMPLATES.map((template) => {
      const def: BookNoteTemplateDef = BOOK_NOTE_TEMPLATES[template];
      return {
        template,
        name: def.name,
        description: def.description,
        recommended: def.recommended,
        sections: def.sections.map((section) => ({ ...section })),
      };
    });
  }

  /** 노트가 없거나 남의 서재 항목이면 null (404가 아니다 - by-my-book 관례). */
  async findByMyBookId(
    userId: number,
    myBookId: number,
  ): Promise<BookNoteResponseDto | null> {
    const note = await this.prismaService.bookNote.findFirst({
      where: { myBookId, myBook: { userId } },
      include: BookNoteInclude,
    });

    return note ? this.toResponse(note) : null;
  }

  /**
   * 노트를 만들거나 바꾼다. 보낸 섹션만 바뀌고 보내지 않은 섹션은 그대로 둔다.
   * 템플릿이 바뀌면 이전 템플릿의 섹션 행을 모두 지운다(다른 템플릿의 key가 남지 않게).
   * 여러 쿼리라 트랜잭션 하나로 묶는다 - 중간에 실패하면 노트가 반쯤 바뀐 채 남는다.
   */
  async upsert(
    userId: number,
    myBookId: number,
    dto: UpsertBookNoteDto,
  ): Promise<BookNoteResponseDto> {
    await this.myBookService.assertOwnership(userId, myBookId);
    // 트랜잭션 전에 검증해, 400이나 404면 DB에 아무것도 쓰지 않는다.
    const { template } = dto;
    const { customTemplateId, definitions, writtenKeys } =
      await this.resolveTemplate(userId, myBookId, dto);
    const { filled, emptyKeys } = partitionBookNoteSections(
      definitions,
      writtenKeys,
      dto.sections,
    );

    return this.prismaService.$transaction(async (tx) => {
      const previous = await tx.bookNote.findUnique({
        where: { myBookId },
        select: { template: true, customTemplateId: true },
      });

      const note = await tx.bookNote.upsert({
        where: { myBookId },
        create: { myBookId, template, customTemplateId },
        update: { template, customTemplateId },
        select: { id: true },
      });

      // 내 템플릿끼리 바꾸면 template은 둘 다 CUSTOM이라 customTemplateId까지 비교한다.
      if (
        previous &&
        (previous.template !== template ||
          previous.customTemplateId !== customTemplateId)
      ) {
        await tx.bookNoteSection.deleteMany({
          where: { bookNoteId: note.id },
        });
      }

      if (emptyKeys.length > 0) {
        await tx.bookNoteSection.deleteMany({
          where: { bookNoteId: note.id, key: { in: emptyKeys } },
        });
      }

      for (const { key, content } of filled) {
        await tx.bookNoteSection.upsert({
          where: { bookNoteId_key: { bookNoteId: note.id, key } },
          create: { bookNoteId: note.id, key, content },
          update: { content },
        });
      }

      const saved = await tx.bookNote.findUniqueOrThrow({
        where: { id: note.id },
        include: BookNoteInclude,
      });

      return this.toResponse(saved);
    });
  }

  async remove(userId: number, myBookId: number): Promise<void> {
    // 섹션은 DB의 ON DELETE CASCADE로 함께 지워진다.
    const { count } = await this.prismaService.bookNote.deleteMany({
      where: { myBookId, myBook: { userId } },
    });

    if (count === 0) {
      throw new NotFoundException('독서 노트를 찾을 수 없습니다.');
    }
  }

  /**
   * 요청이 고른 템플릿의 섹션 정의를 찾는다. 기본 템플릿은 코드에서, 내 템플릿은 DB에서 읽는다.
   * 삭제한 템플릿과 뺀 섹션은 이미 쓰고 있던 노트만 계속 고칠 수 있어 현재 노트도 함께 읽는다.
   */
  private async resolveTemplate(
    userId: number,
    myBookId: number,
    { template, customTemplateId }: UpsertBookNoteDto,
  ): Promise<ResolvedTemplate> {
    if (template !== 'CUSTOM') {
      if (customTemplateId != null) {
        throw new BadRequestException(
          'customTemplateId는 CUSTOM 템플릿에만 보낼 수 있습니다.',
        );
      }
      return {
        customTemplateId: null,
        definitions: builtInSectionDefinitions(template),
        writtenKeys: new Set(),
      };
    }

    if (customTemplateId == null) {
      throw new BadRequestException(
        'CUSTOM 템플릿에는 customTemplateId가 필요합니다.',
      );
    }

    const customTemplate =
      await this.prismaService.customBookNoteTemplate.findFirst({
        where: { id: customTemplateId, userId },
        select: CustomBookNoteTemplateSelect,
      });
    const note = await this.prismaService.bookNote.findUnique({
      where: { myBookId },
      select: { customTemplateId: true, sections: { select: { key: true } } },
    });
    const isCurrent = note?.customTemplateId === customTemplateId;

    if (!customTemplate || (customTemplate.deletedAt && !isCurrent)) {
      throw new NotFoundException('노트 템플릿을 찾을 수 없습니다.');
    }

    return {
      customTemplateId,
      definitions: customSectionDefinitions(customTemplate.sections),
      writtenKeys: new Set(
        isCurrent ? note.sections.map(({ key }) => key) : [],
      ),
    };
  }

  private toResponse(note: BookNoteRow): BookNoteResponseDto {
    const { customTemplate } = note;

    return {
      myBookId: note.myBookId,
      template: note.template,
      customTemplate: customTemplate && {
        id: customTemplate.id,
        name: customTemplate.name,
        deleted: customTemplate.deletedAt !== null,
      },
      sections: toBookNoteSections(this.definitionsOf(note), note.sections),
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
    };
  }

  private definitionsOf({
    id,
    template,
    customTemplate,
  }: BookNoteRow): BookNoteSectionDefinition[] {
    if (template !== 'CUSTOM') return builtInSectionDefinitions(template);

    // 템플릿 행은 지우지 않으므로 DB를 직접 고쳤을 때만 생긴다. 빈 노트로 보여주면 글이
    // 사라진 것처럼 보이므로 드러낸다.
    if (!customTemplate) {
      throw new InternalServerErrorException(
        `BookNote(id=${id})에 연결된 내 템플릿이 없습니다.`,
      );
    }
    return customSectionDefinitions(customTemplate.sections);
  }
}
