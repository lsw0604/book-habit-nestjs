import { ApiProperty } from '@nestjs/swagger';

export class CustomBookNoteTemplateSectionDto {
  @ApiProperty({
    description: '섹션 key. 서버가 만들고, 제목을 바꿔도 바뀌지 않는다',
    example: 'c_9f2a61c07be4d835',
  })
  key: string;

  @ApiProperty({ description: '섹션 이름', example: '인물' })
  label: string;

  @ApiProperty({
    description: '입력란 위에 보여줄 안내 질문. 없으면 빈 문자열',
    example: '가장 기억에 남는 인물은?',
  })
  prompt: string;

  @ApiProperty({
    description: '입력란 placeholder. 사용자 템플릿은 항상 빈 문자열',
    example: '',
  })
  placeholder: string;

  @ApiProperty({ description: '최대 글자 수', example: 1000 })
  maxLength: number;
}

export class CustomBookNoteTemplateResponseDto {
  @ApiProperty({ description: '템플릿 ID', example: 12 })
  id: number;

  @ApiProperty({ description: '템플릿 이름', example: '소설 노트' })
  name: string;

  @ApiProperty({ description: '템플릿 설명. 없으면 빈 문자열', example: '' })
  description: string;

  @ApiProperty({
    description: '화면에 보여줄 순서대로. 템플릿에서 뺀 섹션은 없다.',
    type: [CustomBookNoteTemplateSectionDto],
  })
  sections: CustomBookNoteTemplateSectionDto[];
}
