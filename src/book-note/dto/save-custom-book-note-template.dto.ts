import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { CUSTOM_TEMPLATE_MAX_SECTIONS } from '../custom-book-note-template.constants';

/**
 * 앞뒤 공백을 지우고 글자 수를 검사한다.
 *
 * @MaxLength를 쓰지 않는다. 그쪽은 '❤️' 같은 이모지의 변형 선택자(U+FE0F)를 빼고 세서, 통과한
 * 값이 VARCHAR보다 길어 500이 날 수 있다. u 플래그 정규식은 MySQL과 같은 단위(코드 포인트)로 센다.
 */
function TrimmedText(label: string, min: 0 | 1, max: number) {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() : value,
    ),
    Matches(new RegExp(`^.{${min},${max}}$`, 'su'), {
      message: `${label}은(는) ${min}~${max}자여야 합니다.`,
    }),
  );
}

export class CustomTemplateSectionInputDto {
  @ApiProperty({ description: '섹션 이름. 1~30자', example: '인물' })
  @TrimmedText('섹션 이름', 1, 30)
  label: string;

  @ApiPropertyOptional({
    description: '안내 질문. 100자까지. 생략하면 빈 문자열',
    example: '가장 기억에 남는 인물은?',
  })
  @IsOptional()
  @TrimmedText('안내 질문', 0, 100)
  prompt?: string;
}

export class UpdateCustomTemplateSectionInputDto extends CustomTemplateSectionInputDto {
  @ApiPropertyOptional({
    description: '고칠 섹션의 key. 생략하면 새 섹션을 만든다',
    example: 'c_9f2a61c07be4d835',
  })
  @IsOptional()
  @IsString()
  key?: string;
}

class CustomBookNoteTemplateBaseDto {
  @ApiProperty({ description: '템플릿 이름. 1~30자', example: '소설 노트' })
  @TrimmedText('템플릿 이름', 1, 30)
  name: string;

  @ApiPropertyOptional({
    description: '템플릿 설명. 100자까지. 생략하면 빈 문자열',
    example: '소설을 읽고 쓰는 노트',
  })
  @IsOptional()
  @TrimmedText('템플릿 설명', 0, 100)
  description?: string;
}

export class CreateCustomBookNoteTemplateDto extends CustomBookNoteTemplateBaseDto {
  @ApiProperty({
    description: '섹션 1~10개. 배열 순서가 화면 순서다.',
    type: [CustomTemplateSectionInputDto],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CUSTOM_TEMPLATE_MAX_SECTIONS)
  @ValidateNested({ each: true })
  @Type(() => CustomTemplateSectionInputDto)
  sections: CustomTemplateSectionInputDto[];
}

export class UpdateCustomBookNoteTemplateDto extends CustomBookNoteTemplateBaseDto {
  @ApiProperty({
    description:
      '바꾼 뒤의 섹션 전체 1~10개. 배열 순서가 화면 순서다. 보내지 않은 섹션은 템플릿에서 빠지고, 이미 내용을 쓴 노트에만 남는다.',
    type: [UpdateCustomTemplateSectionInputDto],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CUSTOM_TEMPLATE_MAX_SECTIONS)
  @ValidateNested({ each: true })
  @Type(() => UpdateCustomTemplateSectionInputDto)
  sections: UpdateCustomTemplateSectionInputDto[];
}
