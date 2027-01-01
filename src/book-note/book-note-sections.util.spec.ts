import { BadRequestException } from '@nestjs/common';
import {
  partitionBookNoteSections,
  toBookNoteSections,
} from './book-note-sections.util';
import {
  builtInSectionDefinitions,
  type BookNoteSectionDefinition,
} from './book-note.templates';

const BON_KKAE_JEOK = builtInSectionDefinitions('BON_KKAE_JEOK');
const NOT_WRITTEN = new Set<string>();

/** 사용자 템플릿처럼 쓰는 섹션 하나와 뺀 섹션 하나가 있는 정의. */
const WITH_REMOVED: BookNoteSectionDefinition[] = [
  {
    key: 'c_a',
    label: '인물',
    prompt: '',
    placeholder: '',
    maxLength: 1000,
    removed: false,
  },
  {
    key: 'c_b',
    label: '장면',
    prompt: '',
    placeholder: '',
    maxLength: 1000,
    removed: true,
  },
];

describe('partitionBookNoteSections', () => {
  it('값이 있는 섹션과 비운 섹션을 나눈다(공백만 있으면 비움)', () => {
    expect(
      partitionBookNoteSections(BON_KKAE_JEOK, NOT_WRITTEN, [
        { key: 'seen', content: '핵심 내용' },
        { key: 'realized', content: '   ' },
      ]),
    ).toEqual({
      filled: [{ key: 'seen', content: '핵심 내용' }],
      emptyKeys: ['realized'],
    });
  });

  it('요청에 없는 섹션은 어느 쪽에도 넣지 않는다(부분 저장)', () => {
    const { filled, emptyKeys } = partitionBookNoteSections(
      BON_KKAE_JEOK,
      NOT_WRITTEN,
      [{ key: 'apply', content: '매일 10쪽' }],
    );

    expect(filled.map(({ key }) => key)).toEqual(['apply']);
    expect(emptyKeys).toEqual([]);
  });

  it.each([
    ['템플릿에 없는 key', [{ key: 'learned', content: 'x' }]],
    [
      '같은 key 중복',
      [
        { key: 'seen', content: 'a' },
        { key: 'seen', content: 'b' },
      ],
    ],
    ['maxLength 초과', [{ key: 'seen', content: 'a'.repeat(1001) }]],
  ])('%s는 400이다', (_, sections) => {
    expect(() =>
      partitionBookNoteSections(BON_KKAE_JEOK, NOT_WRITTEN, sections),
    ).toThrow(BadRequestException);
  });

  it('maxLength와 같은 길이는 허용한다', () => {
    expect(() =>
      partitionBookNoteSections(BON_KKAE_JEOK, NOT_WRITTEN, [
        { key: 'seen', content: 'a'.repeat(1000) },
      ]),
    ).not.toThrow();
  });

  it('뺀 섹션은 이미 쓴 내용이 있으면 고치거나 비울 수 있다', () => {
    const written = new Set(['c_b']);

    expect(
      partitionBookNoteSections(WITH_REMOVED, written, [
        { key: 'c_b', content: '수정' },
      ]),
    ).toEqual({ filled: [{ key: 'c_b', content: '수정' }], emptyKeys: [] });
    expect(
      partitionBookNoteSections(WITH_REMOVED, written, [
        { key: 'c_b', content: '' },
      ]),
    ).toEqual({ filled: [], emptyKeys: ['c_b'] });
  });

  it('이미 비어 있는 뺀 섹션을 또 비우는 것은 받아들이고 나머지를 저장한다', () => {
    expect(
      partitionBookNoteSections(WITH_REMOVED, NOT_WRITTEN, [
        { key: 'c_a', content: '새 글' },
        { key: 'c_b', content: ' ' },
      ]),
    ).toEqual({
      filled: [{ key: 'c_a', content: '새 글' }],
      emptyKeys: ['c_b'],
    });
  });

  it('템플릿에 없는 key는 비우는 요청이어도 400이다', () => {
    expect(() =>
      partitionBookNoteSections(WITH_REMOVED, NOT_WRITTEN, [
        { key: 'c_x', content: '' },
      ]),
    ).toThrow(BadRequestException);
  });

  it('뺀 섹션에 쓴 내용이 없으면 새로 쓸 수 없다(400)', () => {
    expect(() =>
      partitionBookNoteSections(WITH_REMOVED, NOT_WRITTEN, [
        { key: 'c_b', content: '새로 쓰기' },
      ]),
    ).toThrow(BadRequestException);
  });
});

describe('toBookNoteSections', () => {
  it('템플릿 정의 순서대로 모든 섹션을 펼치고, 행이 없는 섹션은 빈 값으로 채운다', () => {
    const updatedAt = new Date('2026-10-20T00:00:00.000Z');

    expect(
      toBookNoteSections(builtInSectionDefinitions('KWL'), [
        { key: 'learned', content: '알게 된 것', updatedAt },
      ]),
    ).toEqual([
      {
        key: 'know',
        label: '이미 알던 것',
        prompt: '읽기 전에: 이 주제에 대해 이미 알고 있는 것은?',
        placeholder: '떠오르는 대로 적어 보세요',
        maxLength: 1000,
        removed: false,
        content: '',
        updatedAt: null,
      },
      {
        key: 'want',
        label: '알고 싶은 것',
        prompt: '읽기 전에: 이 책에서 알고 싶은 것은?',
        placeholder: '질문 형태로 적으면 읽을 때 답을 찾기 쉬워요',
        maxLength: 1000,
        removed: false,
        content: '',
        updatedAt: null,
      },
      {
        key: 'learned',
        label: '새로 알게 된 것',
        prompt: '다 읽은 뒤에: 새로 알게 된 것은?',
        placeholder: '앞에서 적은 질문의 답을 찾았는지도 적어 보세요',
        maxLength: 1000,
        removed: false,
        content: '알게 된 것',
        updatedAt,
      },
    ]);
  });

  it('템플릿에 없는 key의 행은 버린다', () => {
    const sections = toBookNoteSections(
      builtInSectionDefinitions('ONE_SENTENCE'),
      [{ key: 'seen', content: '다른 템플릿의 섹션', updatedAt: new Date() }],
    );

    expect(sections.map(({ key }) => key)).toEqual(['summary', 'reason']);
    expect(sections.every(({ content }) => content === '')).toBe(true);
  });

  it('뺀 섹션은 내용이 있을 때만 펼친다', () => {
    const updatedAt = new Date('2027-01-01T00:00:00.000Z');

    expect(toBookNoteSections(WITH_REMOVED, []).map(({ key }) => key)).toEqual([
      'c_a',
    ]);
    expect(
      toBookNoteSections(WITH_REMOVED, [
        { key: 'c_b', content: '남은 글', updatedAt },
      ]),
    ).toEqual([
      { ...WITH_REMOVED[0], content: '', updatedAt: null },
      { ...WITH_REMOVED[1], content: '남은 글', updatedAt },
    ]);
  });
});
