import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { assertAllowed } from '../../common/content-filter';
import { isUuid, sanitizeText } from '../events/event-helpers';

const MAX_POLLS = 5;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;

export interface PollView {
  id: string;
  question: string;
  closed: boolean;
  total_votes: number;
  my_vote: string | null;
  options: { id: string; label: string; votes: number }[];
}

/**
 * Event polls (docs/BACKEND.md): the host asks a question with 2-6 choices; anyone signed in votes once and can change
 * or take back their vote until the host closes the poll. Results are visible to everyone.
 */
@Injectable()
export class PollsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(eventId: string, viewerId?: string): Promise<{ polls: PollView[] }> {
    if (!isUuid(eventId)) return { polls: [] };
    const polls = await this.prisma.event_polls.findMany({
      where: { event_id: eventId },
      orderBy: { created_at: 'asc' },
      include: { event_poll_options: { orderBy: { position: 'asc' }, include: { _count: { select: { event_poll_votes: true } } } } },
    });
    const mine = viewerId
      ? await this.prisma.event_poll_votes.findMany({ where: { user_id: viewerId, poll_id: { in: polls.map((p) => p.id) } }, select: { poll_id: true, option_id: true } })
      : [];
    const myVote = new Map(mine.map((v) => [v.poll_id, v.option_id]));
    return {
      polls: polls.map((p) => {
        const options = p.event_poll_options.map((o) => ({ id: o.id, label: o.label, votes: o._count.event_poll_votes }));
        return { id: p.id, question: p.question, closed: !!p.closed_at, total_votes: options.reduce((n, o) => n + o.votes, 0), my_vote: myVote.get(p.id) ?? null, options };
      }),
    };
  }

  async create(eventId: string, userId: string, body: Record<string, unknown>) {
    const ev = isUuid(eventId) ? await this.prisma.events.findUnique({ where: { id: eventId }, select: { host_id: true } }) : null;
    if (!ev) throw new NotFoundException('Event not found.');
    if (ev.host_id !== userId) throw new ForbiddenException('Only the host can add a poll.');
    const question = sanitizeText(typeof body.question === 'string' ? body.question : '');
    if (!question || question.length > 200) throw new BadRequestException('Ask a question (up to 200 characters).');
    const raw = Array.isArray(body.options) ? body.options : [];
    const options = [...new Set(raw.filter((o): o is string => typeof o === 'string').map((o) => sanitizeText(o)).filter((o) => o && o.length <= 80))];
    if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) throw new BadRequestException(`Give ${MIN_OPTIONS} to ${MAX_OPTIONS} different choices (up to 80 characters each).`);
    assertAllowed(question, options);
    if ((await this.prisma.event_polls.count({ where: { event_id: eventId } })) >= MAX_POLLS) throw new BadRequestException(`An event can have up to ${MAX_POLLS} polls.`);
    const poll = await this.prisma.event_polls.create({
      data: { event_id: eventId, question, event_poll_options: { create: options.map((label, position) => ({ label, position })) } },
    });
    return this.one(poll.id, userId);
  }

  private async poll(pollId: string) {
    const p = isUuid(pollId) ? await this.prisma.event_polls.findUnique({ where: { id: pollId }, include: { events: { select: { host_id: true } } } }) : null;
    if (!p) throw new NotFoundException('Poll not found.');
    return p;
  }

  private async one(pollId: string, viewerId: string): Promise<PollView> {
    const p = await this.poll(pollId);
    return (await this.list(p.event_id, viewerId)).polls.find((x) => x.id === pollId)!;
  }

  async vote(pollId: string, userId: string, optionId: unknown) {
    const p = await this.poll(pollId);
    if (p.closed_at) throw new BadRequestException('This poll is closed.');
    const opt = isUuid(optionId) ? await this.prisma.event_poll_options.findFirst({ where: { id: optionId, poll_id: pollId }, select: { id: true } }) : null;
    if (!opt) throw new BadRequestException('Choose one of the poll’s options.');
    await this.prisma.event_poll_votes.upsert({
      where: { poll_id_user_id: { poll_id: pollId, user_id: userId } },
      create: { poll_id: pollId, user_id: userId, option_id: opt.id },
      update: { option_id: opt.id, created_at: new Date() },
    });
    return this.one(pollId, userId);
  }

  async unvote(pollId: string, userId: string) {
    const p = await this.poll(pollId);
    if (p.closed_at) throw new BadRequestException('This poll is closed.');
    await this.prisma.event_poll_votes.deleteMany({ where: { poll_id: pollId, user_id: userId } });
    return this.one(pollId, userId);
  }

  /** Host: close (or reopen) voting. */
  async setClosed(pollId: string, userId: string, closed: unknown) {
    const p = await this.poll(pollId);
    if (p.events.host_id !== userId) throw new ForbiddenException('Only the host can close a poll.');
    await this.prisma.event_polls.update({ where: { id: pollId }, data: { closed_at: closed === false ? null : new Date() } });
    return this.one(pollId, userId);
  }

  async remove(pollId: string, userId: string) {
    const p = await this.poll(pollId);
    if (p.events.host_id !== userId) throw new ForbiddenException('Only the host can delete a poll.');
    await this.prisma.event_polls.delete({ where: { id: pollId } });
    return { success: true };
  }
}
