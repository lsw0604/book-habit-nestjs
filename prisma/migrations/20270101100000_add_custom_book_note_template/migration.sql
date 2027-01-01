-- AlterTable
ALTER TABLE `BookNote` ADD COLUMN `customTemplateId` INTEGER NULL,
    MODIFY `template` ENUM('ONE_SENTENCE', 'BON_KKAE_JEOK', 'KWL', 'THREE_TWO_ONE', 'FREE', 'CUSTOM') NOT NULL;

-- CreateTable
CREATE TABLE `CustomBookNoteTemplate` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `name` VARCHAR(30) NOT NULL,
    `description` VARCHAR(100) NOT NULL DEFAULT '',
    `deletedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `CustomBookNoteTemplate_userId_deletedAt_idx`(`userId`, `deletedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CustomBookNoteTemplateSection` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `templateId` INTEGER NOT NULL,
    `key` VARCHAR(30) NOT NULL,
    `label` VARCHAR(30) NOT NULL,
    `prompt` VARCHAR(100) NOT NULL DEFAULT '',
    `order` INTEGER NOT NULL,
    `removedAt` DATETIME(3) NULL,

    UNIQUE INDEX `CustomBookNoteTemplateSection_templateId_key_key`(`templateId`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `BookNote` ADD CONSTRAINT `BookNote_customTemplateId_fkey` FOREIGN KEY (`customTemplateId`) REFERENCES `CustomBookNoteTemplate`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CustomBookNoteTemplate` ADD CONSTRAINT `CustomBookNoteTemplate_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CustomBookNoteTemplateSection` ADD CONSTRAINT `CustomBookNoteTemplateSection_templateId_fkey` FOREIGN KEY (`templateId`) REFERENCES `CustomBookNoteTemplate`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

