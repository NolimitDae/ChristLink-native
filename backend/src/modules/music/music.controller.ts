import { Controller, Get, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { MusicService } from './music.service';

// Typing searches as you go (the app waits ~350 ms between keys); generous per person, the service caps Apple calls
const SEARCH_LIMIT = { long: { limit: 120, ttl: 60_000 } };

@Controller('music')
export class MusicController {
  constructor(private readonly music: MusicService) {}

  /** Signed-in only: the results are Apple's, but every search spends the server's shared allowance. */
  @Get('search')
  @Throttle(SEARCH_LIMIT)
  search(@Query('q') q?: string) {
    return this.music.search(q);
  }
}
