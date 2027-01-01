import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { PrismaService } from '../src/prisma/prisma.service';
import { createE2eApp, signup } from './support/e2e-app';

// 단위 테스트의 mock Prisma로는 확인할 수 없는 것들: 회원 탈퇴 cascade(FK 동작), 템플릿 수정이
// 기존 노트에 반영되는지, 뺀 섹션과 삭제한 템플릿의 글이 남는지, 남의 템플릿 접근이 404인지.
// 책 담기는 외부 API(Kakao)를 타므로 Book/MyBook은 Prisma로 직접 만든다.
describe('CustomBookNoteTemplate (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let c: { cookie: string; userId: number };

  const stamp = Date.now();
  let isbnSeq = 0;

  /** 테스트마다 새 책을 담아 앞 테스트의 노트에 기대지 않게 한다. */
  async function shelve(userId: number): Promise<number> {
    isbnSeq += 1;
    const isbn = `7${String(stamp).slice(-9)}${String(isbnSeq).padStart(3, '0')}`;
    const myBook = await prisma.myBook.create({
      data: {
        user: { connect: { id: userId } },
        // totalPage를 생략하면 DB가 거부한다(컬럼에 기본값이 없음). 앱처럼 null을 직접 쓴다.
        book: {
          create: { isbn, title: `e2e 템플릿 ${isbn}`, totalPage: null },
        },
      },
    });
    return myBook.id;
  }

  beforeAll(async () => {
    ({ app, prisma } = await createE2eApp());
    c = await signup(app, prisma, `e2e-template-c-${stamp}@example.com`);
  });

  afterAll(async () => {
    await app.close();
  });

  it('기본 템플릿 목록은 공개이고 CUSTOM은 나오지 않는다', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/book-note/templates')
      .expect(200);

    const { data } = res.body as { data: { template: string }[] };
    expect(data.map(({ template }) => template)).toEqual([
      'ONE_SENTENCE',
      'BON_KKAE_JEOK',
      'KWL',
      'THREE_TWO_ONE',
      'FREE',
    ]);
  });

  // customTemplateId를 Restrict로 바꾸면 템플릿이 노트보다 먼저 지워지며 탈퇴가 실패한다.
  it('내 템플릿으로 쓴 노트가 있는 회원도 탈퇴할 수 있다', async () => {
    const myBookId = await shelve(c.userId);
    const template = await prisma.customBookNoteTemplate.create({
      data: {
        userId: c.userId,
        name: '탈퇴 확인',
        sections: {
          create: [{ key: 'c_0000000000000001', label: '인물', order: 0 }],
        },
      },
    });
    await prisma.bookNote.create({
      data: {
        myBookId,
        template: 'CUSTOM',
        customTemplateId: template.id,
        sections: { create: [{ key: 'c_0000000000000001', content: '글' }] },
      },
    });

    await request(app.getHttpServer())
      .delete(`/api/user/${c.userId}`)
      .set('Cookie', c.cookie)
      .expect(200);

    expect(
      await prisma.customBookNoteTemplate.count({
        where: { id: template.id },
      }),
    ).toBe(0);
    expect(await prisma.bookNote.count({ where: { myBookId } })).toBe(0);
  });
});
