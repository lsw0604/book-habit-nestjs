import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, map } from 'rxjs';
import type { Response } from 'express';
import { ResponseDto } from './response.dto';
import { RESPONSE_MESSAGE_METADATA_KEY } from './response-message.decorator';
import { Reflector } from '@nestjs/core';

@Injectable()
export class ResponseDtoInterceptor<T> implements NestInterceptor<
  T,
  ResponseDto<T | null>
> {
  constructor(private readonly reflector: Reflector) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<ResponseDto<T | null>> {
    const apiResponse = this.reflector.get<{ message?: string }>(
      RESPONSE_MESSAGE_METADATA_KEY,
      context.getHandler(),
    );

    return next.handle().pipe(
      map((data: T) => {
        const customMessage = apiResponse?.message;
        const statusCode = context
          .switchToHttp()
          .getResponse<Response>().statusCode;

        if (statusCode === 201) {
          return ResponseDto.created(
            data,
            customMessage || '성공적으로 생성되었습니다',
          );
        } else if (statusCode === 204) {
          return ResponseDto.noContent(customMessage || '콘텐츠가 없습니다');
        }

        return ResponseDto.success(
          data,
          customMessage || '성공적으로 처리되었습니다',
        );
      }),
    );
  }
}
