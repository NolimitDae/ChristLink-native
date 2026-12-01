import { Module } from '@nestjs/common';
import { PollsController } from './polls.controller';
import { PollsService } from './polls.service';

/** Event polls: host questions with choices, one vote per person. */
@Module({ controllers: [PollsController], providers: [PollsService] })
export class PollsModule {}
