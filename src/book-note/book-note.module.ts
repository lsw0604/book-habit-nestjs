import { Module } from '@nestjs/common';
import { BookNoteService } from './book-note.service';
import { BookNoteController } from './book-note.controller';
import { CustomBookNoteTemplateService } from './custom-book-note-template.service';
import { CustomBookNoteTemplateController } from './custom-book-note-template.controller';
import { MyBookModule } from '../my-book/my-book.module';

@Module({
  imports: [MyBookModule],
  controllers: [BookNoteController, CustomBookNoteTemplateController],
  providers: [BookNoteService, CustomBookNoteTemplateService],
})
export class BookNoteModule {}
