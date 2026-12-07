import { applyDecorators, HttpStatus } from '@nestjs/common';
import { ApiParam } from '@nestjs/swagger';
import { ApiErrorResponse } from './api-error-response.decorator';

/**
 * `ParseIntPipe`가 붙은 경로 파라미터 선언 + 그 파이프가 내는 400을 한 번에 문서화한다.
 * 파라미터마다 400을 따로 붙이면 새 엔드포인트에서 빠뜨리기 쉬워서 묶었다.
 *
 * 같은 상태 코드의 `@ApiResponse`는 나중 것이 앞의 것을 덮어쓴다. 그래서 이 엔드포인트의
 * 다른 400 사유(본문 검증 등)는 별도 `@ApiErrorResponse(400, ...)`가 아니라
 * `badRequest`로 넘겨 한 문장으로 합친다.
 */
export const ApiIdParam = (
  name: string,
  description: string,
  options?: { badRequest?: string },
) => {
  const notInteger = `${name}가 정수가 아님`;
  return applyDecorators(
    ApiParam({ name, description, type: 'integer' }),
    ApiErrorResponse(
      HttpStatus.BAD_REQUEST,
      options?.badRequest
        ? `${notInteger}, 또는 ${options.badRequest}`
        : notInteger,
    ),
  );
};
