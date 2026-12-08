import { HttpStatus } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';

export class ResponseDto<T> {
  @ApiProperty({ description: '성공 여부', example: true })
  success: boolean;

  // 예시는 응답마다 실제 상태 코드로 채운다(common/swagger의 데코레이터).
  // 여기에 200을 두면 allOf 병합에서 그 값이 이겨 201 응답 예시도 200이 된다.
  @ApiProperty({ description: 'HTTP 상태 코드', type: 'integer' })
  statusCode: number;

  @ApiProperty({
    description: '응답 메시지',
    example: '성공적으로 처리되었습니다',
  })
  message: string;

  // 문서에는 응답마다 실제 타입으로 붙인다(ApiResponseDto). 여기서 object로 선언하면
  // 목록 응답(배열)과 타입이 충돌하고, data가 없는 응답에도 data: {}가 예시로 찍힌다.
  data?: T;

  constructor(options: {
    success: boolean;
    statusCode: number;
    message: string;
    data?: T;
  }) {
    this.success = options.success;
    this.statusCode = options.statusCode;
    this.message = options.message;
    this.data = options.data;
  }

  static success<T>(
    data?: T,
    message = '성공적으로 처리되었습니다',
  ): ResponseDto<T> {
    return new ResponseDto<T>({
      success: true,
      statusCode: HttpStatus.OK,
      message,
      data,
    });
  }

  static created<T>(
    data?: T,
    message = '성공적으로 생성되었습니다',
  ): ResponseDto<T> {
    return new ResponseDto<T>({
      success: true,
      statusCode: HttpStatus.CREATED,
      message,
      data,
    });
  }

  static noContent(message = '콘텐츠가 없습니다'): ResponseDto<null> {
    return new ResponseDto<null>({
      success: true,
      statusCode: HttpStatus.NO_CONTENT,
      message,
    });
  }

  static error(
    message: string,
    statusCode: number = HttpStatus.INTERNAL_SERVER_ERROR,
  ): ResponseDto<null> {
    return new ResponseDto<null>({
      success: false,
      statusCode,
      message,
    });
  }
}
