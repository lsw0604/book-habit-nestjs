import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookNoteTemplate } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * 요청 크기 제한일 뿐이고, 어떤 섹션을 받을지는 key로 검증한다. 템플릿의 섹션은 10개까지지만
 * 템플릿에서 뺀 섹션도 내용이 있으면 함께 보낼 수 있어 넉넉하게 둔다.
 */
const MAX_SECTIONS_PER_REQUEST = 50;

export class BookNoteSectionInputDto {
  // 내 템플릿의 key는 미리 정해져 있지 않다. 검증은 partitionBookNoteSections가 템플릿 기준으로 한다.
  @ApiProperty({
    description:
      '섹션 key. 고른 템플릿에 속한 key만 받는다(GET /book-note/templates, GET /book-note/custom-templates 참고). 템플릿에서 뺀 섹션에는 이 노트에 내용이 있을 때만 쓸 수 있고, 비우는 것은 언제나 된다.',
    example: 'seen',
  })
  @IsString()
  @MaxLength(30)
  key: string;

  @ApiProperty({
    description:
      '섹션 내용. 공백만 보내면 그 섹션을 비운다. 길이 제한은 섹션마다 다르다(템플릿의 maxLength).',
    example: '남의 기대가 아니라 내 과제에 집중하라는 이야기',
  })
  @IsString()
  content: string;
}

export class UpsertBookNoteDto {
  @ApiProperty({
    description:
      '기록법 템플릿. 내 템플릿은 CUSTOM이고 customTemplateId를 함께 보낸다.',
    enum: BookNoteTemplate,
  })
  @IsEnum(BookNoteTemplate, { message: '유효한 템플릿이 아닙니다.' })
  template: BookNoteTemplate;

  @ApiPropertyOptional({
    description:
      '내 템플릿 ID. template이 CUSTOM이면 필수이고, 아니면 보낼 수 없다.',
    example: 12,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  customTemplateId?: number;

  @ApiProperty({
    description:
      '저장할 섹션. 보낸 섹션만 바뀌고 보내지 않은 섹션은 그대로다(부분 저장). 템플릿을 바꾸면 기존 섹션은 모두 지워진다.',
    type: [BookNoteSectionInputDto],
  })
  @IsArray()
  @ArrayMaxSize(MAX_SECTIONS_PER_REQUEST)
  @ValidateNested({ each: true })
  @Type(() => BookNoteSectionInputDto)
  sections: BookNoteSectionInputDto[];
}
