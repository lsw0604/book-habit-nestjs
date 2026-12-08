import { ApiProperty } from '@nestjs/swagger';

/**
 * 에러 응답의 문서용 스키마. 실제 본문은 ResponseExceptionFilter가 만드는
 * ResponseDto.error()이고, data 키가 없다.
 *
 * ResponseDto를 에러에 그대로 쓰면 예시 값(success: true, statusCode: 200)이 따라와서
 * Postman 같은 도구가 모든 에러 예시를 성공 응답 모양으로 만든다.
 */
export class ErrorResponseDto {
  @ApiProperty({ description: '항상 false', example: false })
  success: boolean;

  @ApiProperty({
    description: 'HTTP 상태 코드와 같다',
    type: 'integer',
    example: 404,
  })
  statusCode: number;

  @ApiProperty({
    description:
      '에러 원인. 요청 값 검증 실패는 여러 메시지를 ", "로 이어 붙인다.',
    example: '해당 리소스를 찾을 수 없습니다.',
  })
  message: string;
}
