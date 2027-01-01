import type { Prisma } from '@prisma/client';
import type { BookNoteSectionDefinition } from './book-note.templates';

/** 한 사용자가 가질 수 있는 템플릿 수. 삭제한 것은 세지 않는다. */
export const CUSTOM_TEMPLATE_MAX_COUNT = 20;
export const CUSTOM_TEMPLATE_MAX_SECTIONS = 10;
/** 섹션 내용의 최대 글자 수. 사용자가 정하지 않는다. */
export const CUSTOM_SECTION_MAX_LENGTH = 1000;

/**
 * 템플릿과 섹션 정의를 읽는 필드. userId는 넣지 않는다. deletedAt과 removedAt은 노트 화면이
 * "삭제한 템플릿", "뺀 섹션"을 구분하는 데만 쓰고 응답에는 그대로 싣지 않는다.
 */
export const CustomBookNoteTemplateSelect = {
  id: true,
  name: true,
  description: true,
  deletedAt: true,
  sections: {
    select: { key: true, label: true, prompt: true, removedAt: true },
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
  },
} as const satisfies Prisma.CustomBookNoteTemplateSelect;

export type CustomBookNoteTemplateRow =
  Prisma.CustomBookNoteTemplateGetPayload<{
    select: typeof CustomBookNoteTemplateSelect;
  }>;

/** DB의 섹션 행을 기본 템플릿과 같은 모양의 정의로 바꾼다. 쓰는 섹션이 먼저, 뺀 섹션이 뒤다. */
export function customSectionDefinitions(
  sections: CustomBookNoteTemplateRow['sections'],
): BookNoteSectionDefinition[] {
  const definitions = sections.map(({ key, label, prompt, removedAt }) => ({
    key,
    label,
    prompt,
    placeholder: '',
    maxLength: CUSTOM_SECTION_MAX_LENGTH,
    removed: removedAt !== null,
  }));

  return [
    ...definitions.filter(({ removed }) => !removed),
    ...definitions.filter(({ removed }) => removed),
  ];
}
