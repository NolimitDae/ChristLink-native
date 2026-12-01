import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser, OptionalAuth } from '../../common/auth.decorators';
import { PollsService } from './polls.service';

@Controller()
export class PollsController {
  constructor(private readonly polls: PollsService) {}

  /** Public; a signed-in viewer also gets their own vote. */
  @OptionalAuth()
  @Get('events/:id/polls')
  list(@Param('id') id: string, @CurrentUser('id') viewerId?: string) {
    return this.polls.list(id, viewerId);
  }

  @Post('events/:id/polls')
  @HttpCode(200)
  create(@Param('id') id: string, @CurrentUser('id') userId: string, @Body() body: Record<string, unknown>) {
    return this.polls.create(id, userId, body ?? {});
  }

  @Post('polls/:id/vote')
  @HttpCode(200)
  vote(@Param('id') id: string, @CurrentUser('id') userId: string, @Body() body: Record<string, unknown>) {
    return this.polls.vote(id, userId, body?.optionId);
  }

  @Delete('polls/:id/vote')
  unvote(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.polls.unvote(id, userId);
  }

  @Patch('polls/:id')
  setClosed(@Param('id') id: string, @CurrentUser('id') userId: string, @Body() body: Record<string, unknown>) {
    return this.polls.setClosed(id, userId, body?.closed);
  }

  @Delete('polls/:id')
  remove(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.polls.remove(id, userId);
  }
}
