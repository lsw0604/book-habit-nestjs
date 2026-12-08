import { execSync } from 'child_process';
import { PrismaClient } from '@prisma/client';
import { resolveTestDatabaseUrl } from './test-database';

/**
 * e2e 전체 실행 전에 한 번 돈다. 테스트 DB를 최신 마이그레이션으로 맞추고
 * 모든 테이블을 비워, 이전 실행이 남긴 데이터가 결과에 끼어들지 않게 한다.
 */
export default async function globalSetup() {
  const url = resolveTestDatabaseUrl();

  // DB가 없으면 migrate deploy가 만든다.
  execSync('npx prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });

  // FOREIGN_KEY_CHECKS는 연결(세션) 단위 설정이라, 연결을 하나로 묶어야
  // 이어지는 TRUNCATE가 같은 연결에서 실행된다.
  const singleConnectionUrl = new URL(url);
  singleConnectionUrl.searchParams.set('connection_limit', '1');
  const prisma = new PrismaClient({
    datasourceUrl: singleConnectionUrl.toString(),
  });

  try {
    const tables = await prisma.$queryRaw<{ name: string }[]>`
      SELECT TABLE_NAME AS name FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;

    await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    for (const { name } of tables) {
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE \`${name}\``);
    }
    await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    await prisma.$disconnect();
  }
}
