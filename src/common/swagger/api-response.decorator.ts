import { applyDecorators, HttpStatus, Type } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import { ResponseDto } from '../response/response.dto';

// ResponseDtoInterceptor가 실제로 응답을 { success, statusCode, message, data }로
// 감싸는데, 컨트롤러 메서드에 @ApiOkResponse({ type: Dto })만 붙이면 Swagger는
// data가 감싸지지 않은 것처럼 문서화함. 이 데코레이터는 그 wrapping을 스키마에
// 그대로 반영해서 실제 응답 모양과 문서를 일치시킴.
//
// status를 받는 이유: @HttpCode가 없는 POST는 Nest 기본값인 201로 응답하고
// 인터셉터가 res.statusCode를 읽으므로 봉투의 statusCode도 201이 된다.
// 기본값 200으로 고정해 두면 생성 엔드포인트 전부가 문서와 어긋난다.
// 그래서 생성에는 ApiCreatedResponseDto를 쓴다(아래).
const dataSchema = (
  model: Type,
  options?: { isArray?: boolean; nullable?: boolean },
) => {
  const ref = { $ref: getSchemaPath(model) };
  if (options?.isArray) return { type: 'array', items: ref };
  // OpenAPI 3.0은 $ref 옆의 nullable을 무시하므로 allOf로 감싸야
  // 생성된 클라이언트 타입이 `Dto | null`이 된다.
  if (options?.nullable) return { allOf: [ref], nullable: true };
  return ref;
};

export const ApiResponseDto = <TModel extends Type>(
  model: TModel,
  options?: {
    isArray?: boolean;
    description?: string;
    status?: HttpStatus;
    /** data가 null일 수 있다(예: "없음"을 404 대신 null로 답하는 조회). */
    nullable?: boolean;
  },
) =>
  applyDecorators(
    ApiExtraModels(ResponseDto, model),
    ApiResponse({
      status: options?.status ?? HttpStatus.OK,
      // OpenAPI에서 응답 description은 필수다. 비워 두면 빈 문자열로 나간다.
      description: options?.description ?? '성공',
      schema: {
        allOf: [
          { $ref: getSchemaPath(ResponseDto) },
          {
            properties: {
              // ResponseDto의 공통 예시(200)를 이 응답의 실제 상태 코드로 덮는다.
              // type을 빼면 Postman 변환기가 allOf 병합에서 object로 보고 실패한다.
              statusCode: {
                type: 'integer',
                example: options?.status ?? HttpStatus.OK,
              },
              data: dataSchema(model, options),
            },
          },
        ],
      },
    }),
  );

/**
 * `@HttpCode` 없이 생성하는 `POST` 엔드포인트용. 실제 응답이 201이므로
 * 문서도 201로 맞춘다 — 호출부가 `ApiResponseDto(Dto, { status: 201 })`을
 * 매번 적지 않도록 이름을 따로 둔다.
 */
export const ApiCreatedResponseDto = <TModel extends Type>(
  model: TModel,
  options?: { isArray?: boolean; description?: string },
) =>
  ApiResponseDto(model, {
    ...options,
    description: options?.description ?? '생성됨',
    status: HttpStatus.CREATED,
  });
