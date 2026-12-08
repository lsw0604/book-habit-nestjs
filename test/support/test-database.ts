import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parse } from 'dotenv';

const TEST_DATABASE_SUFFIX = '_test';

/**
 * e2e가 쓰는 DB 주소. global-setup이 실행할 때마다 이 DB를 비우므로
 * 이름이 `_test`로 끝나는 DB만 허용한다.
 *
 * - TEST_DATABASE_URL이 있으면(CI처럼 따로 지정할 때) 그대로 쓰되, `_test`로
 *   끝나지 않으면 실행을 거부한다. 잘못 넣은 개발·운영 주소를 비우지 않기 위함이다.
 * - 없으면 DATABASE_URL(환경변수, 없으면 .env)의 DB 이름 뒤에 `_test`를 붙인다
 *   (book_habit_nest → book_habit_nest_test). 이미 붙어 있으면 그대로 쓴다.
 */
export function resolveTestDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  if (explicit) {
    if (!databaseName(explicit).endsWith(TEST_DATABASE_SUFFIX)) {
      throw new Error(
        `TEST_DATABASE_URL의 DB 이름은 ${TEST_DATABASE_SUFFIX}로 끝나야 합니다. e2e는 실행할 때마다 이 DB를 비웁니다.`,
      );
    }
    return explicit;
  }

  const base = process.env.DATABASE_URL ?? readDotEnv().DATABASE_URL;
  if (!base) {
    throw new Error('DATABASE_URL이 없어 e2e용 DB 주소를 만들 수 없습니다.');
  }
  const url = new URL(base);
  const name = databaseName(base);
  if (!name.endsWith(TEST_DATABASE_SUFFIX)) {
    url.pathname = `/${name}${TEST_DATABASE_SUFFIX}`;
  }
  return url.toString();
}

function databaseName(databaseUrl: string): string {
  return new URL(databaseUrl).pathname.slice(1);
}

function readDotEnv(): Record<string, string> {
  try {
    return parse(readFileSync(resolve(__dirname, '../../.env')));
  } catch {
    return {};
  }
}
