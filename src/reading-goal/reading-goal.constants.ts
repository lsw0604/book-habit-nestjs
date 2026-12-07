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
