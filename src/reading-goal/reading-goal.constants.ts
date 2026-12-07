import { Prisma } from '@prisma/client';
import { ReadingGoalResponseDto } from './dto/reading-goal-response.dto';

/**
 * 응답으로 내보내는 ReadingGoal 필드. ReadingGoalResponseDto와 1:1이다.
 * 소유권 검사에만 쓰는 userId는 응답에 싣지 않는다.
 */
export const ReadingGoalResponseSelect = {
  id: true,
  year: true,
  month: true,
  metric: true,
  targetValue: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.ReadingGoalSelect &
  Record<keyof ReadingGoalResponseDto, true>;

/**
 * DB에서 연간 목표를 나타내는 month 값. API에서는 null이다.
 * NULL은 MySQL 유니크 인덱스에서 서로 다른 값으로 취급돼 연간 목표 중복을 막지 못하므로
 * DB에는 0으로 저장한다(schema.prisma의 ReadingGoal 주석 참고).
 */
export const YEARLY_GOAL_MONTH = 0;
