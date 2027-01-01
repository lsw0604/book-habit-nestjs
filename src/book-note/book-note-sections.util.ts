import { BadRequestException } from '@nestjs/common';
import type { BookNoteSectionDefinition } from './book-note.templates';

export interface BookNoteSectionInput {
  key: string;
  content: string;
}

export interface BookNoteSectionView extends BookNoteSectionDefinition {
  content: string;
  updatedAt: Date | null;
}

/**
 * 요청 섹션을 템플릿 정의에 비춰 검증하고, 저장할 것(filled)과 지울 것(emptyKeys)으로 나눈다.
 * writtenKeys는 이 노트에 이미 내용이 있는 섹션의 key다.
 *
 * - 템플릿에 없는 key, 같은 key 중복, maxLength 초과는 400이다.
 * - 템플릿에서 뺀 섹션에는 이미 쓴 내용이 있을 때만 쓸 수 있다. 비우는 요청은 내용이 없어도
 *   받는다 - 거부하면 같은 저장을 다시 보냈을 때 함께 보낸 다른 섹션의 글까지 저장되지 않는다.
 * - 공백만 있는 content는 "비움"으로 보고 행을 지운다(빈 섹션은 행을 두지 않는다).
 * - 요청에 없는 key는 어느 쪽에도 넣지 않는다 - 일부 섹션만 보내는 저장을 허용한다.
 */
export function partitionBookNoteSections(
  definitions: readonly BookNoteSectionDefinition[],
  writtenKeys: ReadonlySet<string>,
  sections: readonly BookNoteSectionInput[],
): { filled: BookNoteSectionInput[]; emptyKeys: string[] } {
  const defs = new Map(definitions.map((def) => [def.key, def]));
  const seen = new Set<string>();
  const filled: BookNoteSectionInput[] = [];
  const emptyKeys: string[] = [];

  for (const { key, content } of sections) {
    const def = defs.get(key);
    const isBlank = content.trim() === '';
    if (!def || (def.removed && !writtenKeys.has(key) && !isBlank)) {
      throw new BadRequestException(`'${key}'는 이 템플릿의 섹션이 아닙니다.`);
    }
    if (seen.has(key)) {
      throw new BadRequestException(`'${key}' 섹션이 중복되었습니다.`);
    }
    seen.add(key);

    if (content.length > def.maxLength) {
      throw new BadRequestException(
        `'${key}' 섹션은 ${def.maxLength}자를 넘을 수 없습니다.`,
      );
    }

    if (isBlank) emptyKeys.push(key);
    else filled.push({ key, content });
  }

  return { filled, emptyKeys };
}

/**
 * 저장된 섹션 행을 정의 순서대로 펼친다. 행이 없는 섹션은 content '' / updatedAt null로
 * 채워서, 클라이언트가 템플릿 정의를 따로 합치지 않아도 되게 한다. 템플릿에서 뺀 섹션은 행이
 * 있을 때만 넣는다(쓴 글은 계속 보여야 한다). 정의에 없는 key의 행은 버린다.
 */
export function toBookNoteSections(
  definitions: readonly BookNoteSectionDefinition[],
  rows: readonly { key: string; content: string; updatedAt: Date }[],
): BookNoteSectionView[] {
  const byKey = new Map(rows.map((row) => [row.key, row]));

  return definitions
    .filter(({ key, removed }) => !removed || byKey.has(key))
    .map((definition) => {
      const row = byKey.get(definition.key);
      return {
        ...definition,
        content: row?.content ?? '',
        updatedAt: row?.updatedAt ?? null,
      };
    });
}
