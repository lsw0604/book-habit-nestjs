import { resolveTestDatabaseUrl } from './test-database';

// 테스트 파일이 AppModule을 불러오기 전에 실행된다. ConfigModule과 Prisma는
// 이미 있는 환경변수를 .env보다 우선하므로, 여기서 바꾼 주소로 앱이 뜬다.
process.env.DATABASE_URL = resolveTestDatabaseUrl();
