import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaErrorUtil, WithdrawnUserException } from '../common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CUSTOM_TEMPLATE_MAX_COUNT,
  CustomBookNoteTemplateSelect,
  customSectionDefinitions,
  type CustomBookNoteTemplateRow,
} from './custom-book-note-template.constants';
import type { CustomBookNoteTemplateResponseDto } from './dto/custom-book-note-template-response.dto';
import type {
  CreateCustomBookNoteTemplateDto,
  UpdateCustomBookNoteTemplateDto,
  UpdateCustomTemplateSectionInputDto,
} from './dto/save-custom-book-note-template.dto';

/**
 * 사용자가 만든 독서 노트 템플릿. 만든 사람만 보고 고친다.
 *
 * 템플릿과 섹션 행은 지우지 않는다. 이미 쓴 노트가 그 행에서 섹션 제목과 질문을 읽으므로,
 * 삭제는 deletedAt, 섹션 빼기는 removedAt으로 표시만 한다.
 */
@Injectable()
export class CustomBookNoteTemplateService {
  constructor(private readonly prismaService: PrismaService) {}

  async findAll(userId: number): Promise<CustomBookNoteTemplateResponseDto[]> {
    const templates = await this.prismaService.customBookNoteTemplate.findMany({
      where: { userId, deletedAt: null },
      select: CustomBookNoteTemplateSelect,
      orderBy: { id: 'asc' },
    });
    return templates.map((template) => this.toResponse(template));
  }

  async create(
    userId: number,
    { name, description, sections }: CreateCustomBookNoteTemplateDto,
  ): Promise<CustomBookNoteTemplateResponseDto> {
    // 동시에 만들면 상한을 조금 넘을 수 있다. 남용을 막는 값이라 잠그지 않는다.
    const count = await this.prismaService.customBookNoteTemplate.count({
      where: { userId, deletedAt: null },
    });
    if (count >= CUSTOM_TEMPLATE_MAX_COUNT) {
      throw new ConflictException(
        `노트 템플릿은 ${CUSTOM_TEMPLATE_MAX_COUNT}개까지 만들 수 있습니다.`,
      );
    }

    try {
      const created = await this.prismaService.customBookNoteTemplate.create({
        data: {
          userId,
          name,
          description: description ?? '',
          sections: {
            create: sections.map(({ label, prompt }, order) => ({
              key: this.createSectionKey(),
              label,
              prompt: prompt ?? '',
              order,
            })),
          },
        },
        select: CustomBookNoteTemplateSelect,
      });
      return this.toResponse(created);
    } catch (error) {
      if (PrismaErrorUtil.isForeignKeyViolation(error, 'userId')) {
        throw new WithdrawnUserException();
      }
      throw error;
    }
  }

  /** 보낸 내용으로 전체를 바꾼다. 보내지 않은 섹션은 템플릿에서 뺀다. */
  async update(
    userId: number,
    id: number,
    { name, description, sections }: UpdateCustomBookNoteTemplateDto,
  ): Promise<CustomBookNoteTemplateResponseDto> {
    const current = await this.prismaService.customBookNoteTemplate.findFirst({
      where: { id, userId, deletedAt: null },
      select: CustomBookNoteTemplateSelect,
    });
    if (!current) throw this.notFound();

    const removedKeys = this.resolveRemovedKeys(current, sections);
    const ordered = sections.map(({ key, label, prompt }, order) => ({
      key,
      data: { label, prompt: prompt ?? '', order },
    }));

    try {
      const updated = await this.prismaService.$transaction(async (tx) => {
        await tx.customBookNoteTemplate.update({
          where: { id, userId, deletedAt: null },
          data: { name, description: description ?? '' },
        });

        // 뺄 key를 직접 지정한다. "보낸 key가 아닌 것"으로 고르면 다른 탭에서 방금 추가한
        // 섹션까지 빠진다.
        if (removedKeys.length > 0) {
          await tx.customBookNoteTemplateSection.updateMany({
            where: { templateId: id, key: { in: removedKeys } },
            data: { removedAt: new Date() },
          });
        }

        for (const { key, data } of ordered) {
          if (key === undefined) continue;
          await tx.customBookNoteTemplateSection.update({
            where: { templateId_key: { templateId: id, key } },
            data,
          });
        }

        const added = ordered.filter(({ key }) => key === undefined);
        if (added.length > 0) {
          await tx.customBookNoteTemplateSection.createMany({
            data: added.map(({ data }) => ({
              ...data,
              templateId: id,
              key: this.createSectionKey(),
            })),
          });
        }

        return tx.customBookNoteTemplate.findUniqueOrThrow({
          where: { id },
          select: CustomBookNoteTemplateSelect,
        });
      });
      return this.toResponse(updated);
    } catch (error) {
      if (PrismaErrorUtil.isRecordNotFound(error)) throw this.notFound();
      throw error;
    }
  }

  async remove(userId: number, id: number): Promise<void> {
    try {
      await this.prismaService.customBookNoteTemplate.update({
        where: { id, userId, deletedAt: null },
        data: { deletedAt: new Date() },
      });
    } catch (error) {
      if (PrismaErrorUtil.isRecordNotFound(error)) throw this.notFound();
      throw error;
    }
  }

  /** 보낸 key가 모두 지금 쓰는 섹션인지 확인하고, 템플릿에서 빠질 key를 돌려준다. */
  private resolveRemovedKeys(
    current: CustomBookNoteTemplateRow,
    sections: readonly UpdateCustomTemplateSectionInputDto[],
  ): string[] {
    const remaining = new Set(
      current.sections
        .filter(({ removedAt }) => removedAt === null)
        .map(({ key }) => key),
    );

    for (const { key } of sections) {
      // 이미 나온 key도 지웠으므로 중복도 여기서 걸린다.
      if (key !== undefined && !remaining.delete(key)) {
        throw new BadRequestException(
          `'${key}'는 이 템플릿의 섹션이 아니거나 중복되었습니다.`,
        );
      }
    }

    return [...remaining];
  }

  /**
   * 제목에서 만들지 않는다 - 제목을 바꿔도 쓴 글과의 연결이 남아야 한다. 클라이언트 폼이 모든
   * 템플릿의 칸을 key 하나로 모아 담으므로 템플릿끼리도 겹치지 않아야 한다.
   */
  private createSectionKey(): string {
    return `c_${randomBytes(8).toString('hex')}`;
  }

  private notFound() {
    return new NotFoundException('노트 템플릿을 찾을 수 없습니다.');
  }

  private toResponse({
    id,
    name,
    description,
    sections,
  }: CustomBookNoteTemplateRow): CustomBookNoteTemplateResponseDto {
    return {
      id,
      name,
      description,
      sections: customSectionDefinitions(sections)
        .filter(({ removed }) => !removed)
        .map(({ key, label, prompt, placeholder, maxLength }) => ({
          key,
          label,
          prompt,
          placeholder,
          maxLength,
        })),
    };
  }
}
