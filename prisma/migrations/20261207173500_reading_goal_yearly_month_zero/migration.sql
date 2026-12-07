-- 연간 목표를 month NULL에서 0으로 옮긴다. MySQL 유니크 인덱스는 NULL끼리 같은 값으로 보지 않아
-- [userId, year, month, metric]이 연간 목표(month NULL)의 중복을 막지 못했다.
-- 순서가 중요하다: NULL을 먼저 0으로 바꿔야 NOT NULL 변경이 실패하지 않는다.
-- 되돌리기: ALTER TABLE `ReadingGoal` MODIFY `month` INTEGER NULL;
--           UPDATE `ReadingGoal` SET `month` = NULL WHERE `month` = 0;
UPDATE `ReadingGoal` SET `month` = 0 WHERE `month` IS NULL;

-- AlterTable
ALTER TABLE `ReadingGoal` MODIFY `month` INTEGER NOT NULL;
