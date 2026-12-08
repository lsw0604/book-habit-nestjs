import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
} from './auth/auth.constants';

// main.ts와 분리한 이유: 명세 파일만 뽑는 스크립트가 이 설정을
// 그대로 import해야 한다. 각자 DocumentBuilder를 만들면 servers·securitySchemes가
// 조용히 갈라져서, 생성된 명세가 실제로 뜨는 서버와 달라진다.
export function buildSwaggerDocument(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Book Habit API')
    .setDescription(
      [
        '서재·독서 기록·인용·독서 노트·태그·독서 목표를 다루는 Book Habit의 백엔드 API.',
        '개인 기록 중심이라 공개 서평·피드·좋아요·댓글은 없다.',
        '',
        '- 모든 응답은 `{ success, statusCode, message, data }` 봉투로 감싸진다',
        '  (`ResponseDtoInterceptor`). 실패도 같은 모양이고 `data`가 없다.',
        '- 인증은 Bearer 헤더가 아니라 httpOnly 쿠키(`access_token`)다.',
        '  `refresh_token`은 `/api/auth` 경로에만 전송된다.',
        '- 교차 출처 호출은 `credentials: "include"`가 필요하다.',
      ].join('\n'),
    )
    .setVersion('1.0')
    .addServer('http://localhost:3000', '로컬 개발')
    // 세 번째 인자(securityName)를 생략하면 둘 다 기본 이름 'cookie'로 등록돼
    // 나중 것이 앞 것을 덮어쓴다. @ApiCookieAuth()가 참조하는 이름이기도 하므로
    // 쿠키 이름을 그대로 security 이름으로 쓴다.
    .addCookieAuth(
      ACCESS_TOKEN_COOKIE,
      {
        type: 'apiKey',
        in: 'cookie',
        name: ACCESS_TOKEN_COOKIE,
        description: '로그인 시 발급되는 httpOnly 쿠키',
      },
      ACCESS_TOKEN_COOKIE,
    )
    .addCookieAuth(
      REFRESH_TOKEN_COOKIE,
      {
        type: 'apiKey',
        in: 'cookie',
        name: REFRESH_TOKEN_COOKIE,
        description: 'POST /api/auth/refresh 전용 httpOnly 쿠키',
      },
      REFRESH_TOKEN_COOKIE,
    )
    .build();

  return markNumbersAsInteger(SwaggerModule.createDocument(app, config));
}

// TypeScript의 number는 Swagger에 `type: number`(실수)로 나가서, Postman 같은 도구가
// id·쪽수 예시를 2465.27처럼 만들고 생성된 클라이언트도 정수인지 알 수 없다.
// 이 API의 숫자는 전부 정수이므로 format 없는 number를 integer로 바꾼다.
// 실수 필드가 생기면 `@ApiProperty({ type: Number, format: 'double' })`로 적어 제외한다.
function markNumbersAsInteger<T>(node: T): T {
  if (Array.isArray(node)) {
    node.forEach(markNumbersAsInteger);
  } else if (node && typeof node === 'object') {
    const schema = node as Record<string, unknown>;
    if (schema.type === 'number' && schema.format === undefined) {
      schema.type = 'integer';
    }
    Object.values(schema).forEach(markNumbersAsInteger);
  }
  return node;
}

export function setUpSwagger(app: INestApplication) {
  SwaggerModule.setup('api', app, buildSwaggerDocument(app));
}
