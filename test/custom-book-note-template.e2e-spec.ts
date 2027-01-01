import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { PrismaService } from '../src/prisma/prisma.service';
import { createE2eApp, signup } from './support/e2e-app';

interface TemplateBody {
  id: number;
  name: string;
  description: string;
  sections: { key: string; label: string; prompt: string }[];
}

// 단위 테스트의 mock Prisma로는 확인할 수 없는 것들: 회원 탈퇴 cascade(FK 동작), 템플릿 수정이
// 기존 노트에 반영되는지, 뺀 섹션과 삭제한 템플릿의 글이 남는지, 남의 템플릿 접근이 404인지.
// 책 담기는 외부 API(Kakao)를 타므로 Book/MyBook은 Prisma로 직접 만든다.
describe('CustomBookNoteTemplate (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let a: { cookie: string; userId: number };
  let b: { cookie: string; userId: number };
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

  function call(
    method: 'get' | 'post' | 'put' | 'delete',
    path: string,
    cookie: string,
    body?: Record<string, unknown>,
  ) {
    const req = request(app.getHttpServer())
      [method](`/api/book-note/${path}`)
      .set('Cookie', cookie);
    return body ? req.send(body) : req;
  }

  function dataOf<T>(res: { body: unknown }): T {
    return (res.body as { data: T }).data;
  }

  async function createTemplate(
    labels: string[],
    cookie = a.cookie,
  ): Promise<TemplateBody> {
    const res = await call('post', 'custom-templates', cookie, {
      name: '템플릿',
      sections: labels.map((label) => ({ label })),
    }).expect(201);
    return dataOf<TemplateBody>(res);
  }

  async function listTemplates(cookie = a.cookie): Promise<TemplateBody[]> {
    const res = await call('get', 'custom-templates', cookie).expect(200);
    return dataOf<TemplateBody[]>(res);
  }

  beforeAll(async () => {
    ({ app, prisma } = await createE2eApp());
    a = await signup(app, prisma, `e2e-template-a-${stamp}@example.com`);
    b = await signup(app, prisma, `e2e-template-b-${stamp}@example.com`);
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

  describe('내 템플릿', () => {
    it('쿠키가 없으면 401이다', async () => {
      await request(app.getHttpServer())
        .get('/api/book-note/custom-templates')
        .expect(401);
    });

    it('만든 템플릿이 목록에 그대로 나온다', async () => {
      const res = await call('post', 'custom-templates', a.cookie, {
        name: '  소설 노트  ',
        sections: [{ label: '인물', prompt: '누구?' }, { label: '장면' }],
      }).expect(201);

      const created = dataOf<TemplateBody>(res);
      expect(created).toMatchObject({
        name: '소설 노트',
        description: '',
        sections: [
          { label: '인물', prompt: '누구?', placeholder: '', maxLength: 1000 },
          { label: '장면', prompt: '', placeholder: '', maxLength: 1000 },
        ],
      });
      expect(await listTemplates()).toContainEqual(created);
      expect(await listTemplates(b.cookie)).toEqual([]);
    });

    it.each([
      ['공백뿐인 이름', { name: '   ', sections: [{ label: '인물' }] }],
      ['공백뿐인 섹션 이름', { name: '노트', sections: [{ label: '   ' }] }],
      // 변형 선택자까지 60자라 VARCHAR(30)에 들어가지 않는다. 검증이 놓치면 500이 난다.
      [
        'DB 길이를 넘는 이모지 이름',
        { name: '\u2764\uFE0F'.repeat(30), sections: [{ label: '인물' }] },
      ],
      ['섹션 0개', { name: '노트', sections: [] }],
      [
        '섹션 11개',
        {
          name: '노트',
          sections: Array.from({ length: 11 }, () => ({ label: '인물' })),
        },
      ],
      [
        '생성할 때 보낸 key',
        { name: '노트', sections: [{ key: 'c_x', label: '인물' }] },
      ],
    ])('%s은(는) 400이다', async (_, body) => {
      await call('post', 'custom-templates', a.cookie, body).expect(400);
    });

    it('이모지 30개 이름은 잘리지 않고 저장된다', async () => {
      const name = '📚'.repeat(30);
      const res = await call('post', 'custom-templates', a.cookie, {
        name,
        sections: [{ label: '인물' }],
      }).expect(201);

      expect(dataOf<TemplateBody>(res).name).toBe(name);
    });

    it('새 섹션을 가운데에 넣고 순서를 바꾸면 보낸 순서로 나온다', async () => {
      const { id, sections } = await createTemplate(['인물', '장면']);
      const [person, scene] = sections;

      const res = await call('put', `custom-templates/${id}`, a.cookie, {
        name: '바꾼 이름',
        sections: [
          { key: scene.key, label: '장면' },
          { label: '문장' },
          { key: person.key, label: '등장인물' },
        ],
      }).expect(200);

      const updated = dataOf<TemplateBody>(res);
      expect(updated.name).toBe('바꾼 이름');
      expect(updated.sections.map(({ label }) => label)).toEqual([
        '장면',
        '문장',
        '등장인물',
      ]);
      expect(updated.sections[0].key).toBe(scene.key);
      expect(updated.sections[2].key).toBe(person.key);
      expect(await listTemplates()).toContainEqual(updated);
    });

    it('남의 템플릿은 수정도 삭제도 404이고 바뀌지 않는다', async () => {
      const template = await createTemplate(['인물']);

      await call('put', `custom-templates/${template.id}`, b.cookie, {
        name: '가로채기',
        sections: [{ label: '인물' }],
      }).expect(404);
      await call('delete', `custom-templates/${template.id}`, b.cookie).expect(
        404,
      );

      expect(await listTemplates()).toContainEqual(template);
    });

    it('삭제하면 목록에서 빠지고, 다시 삭제하거나 고치면 404다', async () => {
      const { id } = await createTemplate(['인물']);

      await call('delete', `custom-templates/${id}`, a.cookie).expect(200);

      expect((await listTemplates()).map((t) => t.id)).not.toContain(id);
      await call('delete', `custom-templates/${id}`, a.cookie).expect(404);
      await call('put', `custom-templates/${id}`, a.cookie, {
        name: '되살리기',
        sections: [{ label: '인물' }],
      }).expect(404);
    });
  });
});
