-- AlterTable
ALTER TABLE `User` ADD COLUMN `providerId` VARCHAR(191) NULL;

-- 백필: 신원을 합성 이메일(`<kakao_id>@oauth.kakao.com`)에서 providerId로 옮기고,
-- 합성 이메일은 비운다(email은 이제 연락처 전용, NULL은 unique에서 여러 개 허용).
-- User.id는 그대로라서 기존 세션(JWT sub)과 서재 데이터는 영향이 없다.
-- 되돌리기: UPDATE `User` SET `email` = CONCAT(`providerId`, '@oauth.kakao.com')
--           WHERE `provider` = 'KAKAO' AND `email` IS NULL AND `providerId` IS NOT NULL;
UPDATE `User`
SET `providerId` = SUBSTRING_INDEX(`email`, '@', 1),
    `email` = NULL
WHERE `provider` = 'KAKAO' AND `email` LIKE '%@oauth.kakao.com';

-- CreateIndex
CREATE UNIQUE INDEX `User_provider_providerId_key` ON `User`(`provider`, `providerId`);
