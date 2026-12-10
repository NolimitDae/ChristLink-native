import { Module } from '@nestjs/common';
import { MusicController } from './music.controller';
import { MusicService } from './music.service';

/** Song search (iTunes Search API) for songs on posts, profiles and events; song.ts checks what gets saved. */
@Module({
  controllers: [MusicController],
  providers: [MusicService],
})
export class MusicModule {}
