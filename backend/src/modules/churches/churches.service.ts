import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../../prisma/generated/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CacheService } from '../../cache/cache.service';
import { NotificationsService } from '../notifications/notifications.service';
import { isAdmin, OK } from '../reports/is-admin';
import type { ChurchDto } from './churches.controller';
import { RecurringInput, recurringOut, toRecurringData } from './recurring';
import { assertAllowed } from '../../common/content-filter';
import { parseGivingLinks } from './giving';
import { parseLeaders, parseServiceTimes } from './church-lists';

export const VISIT_WINDOW_DAYS = 60;

/** "Sun, Nov 8, 9:00 AM" in the church owner's time zone (UTC, labelled, when unknown or invalid). */
export function visitWhen(at: Date, timezone: string | null | undefined): string {
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
  try {
    if (timezone) return at.toLocaleString('en-US', { ...opts, timeZone: timezone });
  } catch {
    // fall through to UTC
  }
  return `${at.toLocaleString('en-US', { ...opts, timeZone: 'UTC' })} UTC`;
}

@Injectable()
export class ChurchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly cache: CacheService,
  ) {}

  /** churches_select policy: hidden churches only for their owner and admins. */
  private async visible(uid: string | undefined) {
    if (await isAdmin(this.prisma, uid)) return {};
    return uid ? { OR: [{ hidden: false }, { claimed_by: uid }] } : { hidden: false };
  }

  /** Owner (claimed_by) or admin, else 403; 404 when missing. Returns whether the caller is an admin. */
  private async assertManager(uid: string, churchId: string) {
    const c = await this.prisma.churches.findUnique({ where: { id: churchId }, select: { claimed_by: true } });
    if (!c) throw new NotFoundException('Church not found.');
    const admin = await isAdmin(this.prisma, uid);
    if (c.claimed_by !== uid && !admin) throw new ForbiddenException('Only the church owner can do this.');
    return admin;
  }

  /** Giving links show only on verified churches (and to the owner and admins), so nobody can collect gifts in a church's name. */
  private async withGiving<T extends { verified: boolean; claimed_by: string | null; giving_links: unknown }>(uid: string | undefined, rows: T[]) {
    if (rows.every((c) => c.verified || c.claimed_by === uid)) return rows;
    if (await isAdmin(this.prisma, uid)) return rows;
    return rows.map((c) => (c.verified || c.claimed_by === uid ? c : { ...c, giving_links: [] }));
  }

  /** Checked service times and leaders for a write; absent ones stay as they are. */
  private lists(times: unknown, leaders: unknown) {
    const out: { service_times?: Prisma.InputJsonValue; leaders?: Prisma.InputJsonValue } = {};
    if (times !== undefined) out.service_times = parseServiceTimes(times) as unknown as Prisma.InputJsonValue;
    if (leaders !== undefined) {
      const l = parseLeaders(leaders);
      assertAllowed(...l.map((x) => x.name), ...l.map((x) => x.title));
      out.leaders = l as unknown as Prisma.InputJsonValue;
    }
    return out;
  }

  async search(uid: string | undefined, q: string, limit: number) {
    const term = q.trim().replace(/[%_\\,()]/g, '');
    const match = term
      ? { OR: [{ name: { contains: term, mode: 'insensitive' as const } }, { city: { contains: term, mode: 'insensitive' as const } }] }
      : {};
    const rows = await this.prisma.churches.findMany({
      where: { AND: [await this.visible(uid), match] },
      orderBy: [{ verified: 'desc' }, { name: 'asc' }],
      take: limit,
    });
    return this.withGiving(uid, rows);
  }

  async get(uid: string | undefined, id: string) {
    const c = await this.prisma.churches.findFirst({ where: { AND: [{ id }, await this.visible(uid)] } });
    return c ? (await this.withGiving(uid, [c]))[0] : null;
  }

  mine(uid: string) {
    return this.prisma.churches.findMany({ where: { claimed_by: uid }, orderBy: { name: 'asc' } });
  }

  /**
   * churches_guard on insert: non-admins get verified=false, hidden=false and own the church — unless `as_member`:
   * then nobody owns it (leaders can claim it later), and the same name in the same city returns the existing church
   * instead of a duplicate.
   */
  async create(uid: string, b: ChurchDto) {
    if (!b.name) throw new BadRequestException('Church name is required.');
    assertAllowed(b.name, (b as { description?: unknown }).description);
    const { verified, hidden, as_member: asMember, giving_links: givingInput, service_times: timesInput, leaders: leadersInput, ...fields } = b;
    const lists = this.lists(timesInput, leadersInput);
    // A member listing a church they don't run can't add where to give
    const giving = asMember || givingInput === undefined ? undefined : parseGivingLinks(givingInput);
    if (giving) assertAllowed(...giving.map((g) => g.label));
    if (asMember) {
      if (!fields.city?.trim()) throw new BadRequestException('City is required.');
      const existing = await this.prisma.churches.findFirst({
        where: {
          hidden: false,
          name: { equals: fields.name.trim(), mode: 'insensitive' },
          city: { equals: fields.city.trim(), mode: 'insensitive' },
          ...(fields.country ? { OR: [{ country: null }, { country: fields.country }] } : {}),
        },
      });
      if (existing) return existing;
    }
    const admin = await isAdmin(this.prisma, uid);
    return this.prisma.churches.create({
      data: {
        ...fields,
        ...(giving ? { giving_links: giving as unknown as Prisma.InputJsonValue } : {}),
        ...lists,
        name: fields.name.trim(),
        created_by: uid,
        claimed_by: admin || asMember ? null : uid,
        verified: admin ? verified ?? false : false,
        hidden: admin ? hidden ?? false : false,
      },
    });
  }

  /** churches_guard on update: verified/hidden only change for admins; claimed_by/created_by never through this route. */
  async update(uid: string, id: string, b: ChurchDto) {
    const admin = await this.assertManager(uid, id);
    assertAllowed(b.name, (b as { description?: unknown }).description);
    const { verified, hidden, giving_links: givingInput, service_times: timesInput, leaders: leadersInput, ...fields } = b;
    const lists = this.lists(timesInput, leadersInput);
    const giving = givingInput === undefined ? undefined : parseGivingLinks(givingInput);
    if (giving) assertAllowed(...giving.map((g) => g.label));
    return this.prisma.churches.update({
      where: { id },
      data: {
        ...fields,
        ...(giving ? { giving_links: giving as unknown as Prisma.InputJsonValue } : {}),
        ...lists,
        name: fields.name?.trim(),
        ...(admin ? { verified, hidden } : {}),
      },
    });
  }

  async claim(uid: string, churchId: string, roleAtChurch: string | null, note: string | null) {
    if (!(await this.get(uid, churchId))) throw new NotFoundException('Church not found.');
    await this.prisma.church_claims.createMany({
      data: [{ church_id: churchId, user_id: uid, role_at_church: roleAtChurch, note }],
      skipDuplicates: true,
    });
    return OK;
  }

  pendingClaims() {
    return this.prisma.church_claims.findMany({
      where: { status: 'pending' },
      orderBy: { created_at: 'asc' },
      include: { churches: { select: { name: true } } },
    });
  }

  /** decide_church_claim(): approving hands the church to the claimant and verifies it; the claimant is notified. */
  async decide(adminId: string, claimId: string, approve: boolean) {
    const claim = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.church_claims.updateMany({
        where: { id: claimId },
        data: { status: approve ? 'approved' : 'rejected', decided_by: adminId, decided_at: new Date() },
      });
      if (!count) throw new NotFoundException('Claim not found');
      const c = await tx.church_claims.findUnique({ where: { id: claimId } });
      if (approve) await tx.churches.update({ where: { id: c.church_id }, data: { claimed_by: c.user_id, verified: true } });
      return c;
    });
    await this.notifications.create(
      claim.user_id,
      'church_claim',
      approve ? 'Church claim approved' : 'Church claim not approved',
      approve ? 'You can now manage your church page.' : 'Reply to support if you think this is a mistake.',
      { churchId: claim.church_id },
    );
    return OK;
  }

  async recurring(churchId: string) {
    const rows = await this.prisma.church_recurring_events.findMany({
      where: { church_id: churchId },
      orderBy: [{ is_service: 'desc' }, { weekday: 'asc' }],
    });
    return rows.map(recurringOut);
  }

  async addRecurring(uid: string, churchId: string, b: RecurringInput) {
    await this.assertManager(uid, churchId);
    const data = toRecurringData(b);
    const row = await this.prisma.church_recurring_events.create({
      data: { ...data, name: data.name, frequency: data.frequency, start_time: data.start_time, church_id: churchId },
    });
    return recurringOut(row);
  }

  async updateRecurring(uid: string, id: string, b: RecurringInput) {
    const existing = await this.prisma.church_recurring_events.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Recurring event not found.');
    await this.assertManager(uid, existing.church_id);
    const row = await this.prisma.church_recurring_events.update({ where: { id }, data: toRecurringData(b, existing) });
    return recurringOut(row);
  }

  async deleteRecurring(uid: string, id: string) {
    const existing = await this.prisma.church_recurring_events.findUnique({ where: { id }, select: { church_id: true } });
    if (!existing) throw new NotFoundException('Recurring event not found.');
    await this.assertManager(uid, existing.church_id);
    await this.prisma.church_recurring_events.delete({ where: { id } });
    return OK;
  }

  /**
   * Upcoming events on a church page: events linked to it plus every event its owner hosts, minus those taken off the
   * page (hidden_from_church). A series shows once (its next date). Same shape as before: a list of event ids.
   */
  async eventIds(churchId: string): Promise<string[]> {
    const church = await this.prisma.churches.findUnique({ where: { id: churchId }, select: { claimed_by: true } });
    if (!church) return [];
    const linked = (await this.prisma.church_events.findMany({ where: { church_id: churchId }, select: { event_id: true } })).map((r) => r.event_id);
    const sources: Prisma.eventsWhereInput[] = [{ id: { in: linked } }];
    if (church.claimed_by) sources.push({ host_id: church.claimed_by });
    const rows = await this.prisma.events.findMany({
      where: {
        OR: sources,
        hidden_from_church: false,
        status: { notIn: ['draft', 'cancelled'] },
        AND: [{ OR: [{ start_date: null }, { start_date: { gt: new Date(Date.now() - 2 * 3_600_000) } }] }],
      },
      select: { id: true, series_id: true },
      orderBy: { start_date: 'asc' },
      take: 300,
    });
    const seenSeries = new Set<string>();
    const ids: string[] = [];
    for (const r of rows) {
      if (r.series_id) {
        if (seenSeries.has(r.series_id)) continue;
        seenSeries.add(r.series_id);
      }
      ids.push(r.id);
      if (ids.length >= 20) break;
    }
    return ids;
  }

  /** The event, or all dates of its series: a church page shows or hides a repeating event as a whole. */
  private async eventScope(eventId: string) {
    const ev = await this.prisma.events.findUnique({ where: { id: eventId }, select: { id: true, host_id: true, series_id: true } });
    if (!ev) throw new NotFoundException('Event not found.');
    const ids = ev.series_id
      ? (await this.prisma.events.findMany({ where: { series_id: ev.series_id }, select: { id: true } })).map((r) => r.id)
      : [ev.id];
    return { ev, ids };
  }

  /** church_events_insert policy: the caller hosts the event and owns the church (admins included in neither). */
  async linkEvent(uid: string, churchId: string, eventId: string) {
    const church = await this.prisma.churches.findUnique({ where: { id: churchId }, select: { claimed_by: true } });
    if (!church) throw new NotFoundException('Church not found.');
    const { ev, ids } = await this.eventScope(eventId);
    if (church.claimed_by !== uid || ev.host_id !== uid) {
      throw new ForbiddenException('Only the church owner can link their own events.');
    }
    await this.prisma.$transaction([
      this.prisma.church_events.createMany({ data: ids.map((event_id) => ({ church_id: churchId, event_id })), skipDuplicates: true }),
      this.prisma.events.updateMany({ where: { id: { in: ids } }, data: { hidden_from_church: false } }),
    ]);
    await this.cache.bump('events'); // lists carry the hosting church
    return OK;
  }

  /** Takes an event (or its whole series) off the church page. The event's host or the church owner may do it. */
  async unlinkEvent(uid: string, churchId: string, eventId: string) {
    const church = await this.prisma.churches.findUnique({ where: { id: churchId }, select: { claimed_by: true } });
    if (!church) throw new NotFoundException('Church not found.');
    const { ev, ids } = await this.eventScope(eventId);
    if (ev.host_id !== uid && church.claimed_by !== uid) throw new ForbiddenException('Only the host or the church owner can do this.');
    await this.prisma.$transaction([
      this.prisma.church_events.deleteMany({ where: { church_id: churchId, event_id: { in: ids } } }),
      // An owner's own events show on their page by default, so they need the flag to stay off it
      ...(ev.host_id === church.claimed_by
        ? [this.prisma.events.updateMany({ where: { id: { in: ids } }, data: { hidden_from_church: true } })]
        : []),
    ]);
    await this.cache.bump('events');
    return OK;
  }

  async eventChurchLinks(uid: string, eventId: string) {
    const ev = await this.prisma.events.findUnique({ where: { id: eventId }, select: { host_id: true, hidden_from_church: true } });
    if (!ev) throw new NotFoundException('Event not found.');
    if (ev.host_id !== uid) throw new ForbiddenException('Only the host can do this.');
    const [churches, links] = await Promise.all([
      this.prisma.churches.findMany({ where: { claimed_by: uid }, select: { id: true, name: true, logo_url: true }, orderBy: { name: 'asc' } }),
      this.prisma.church_events.findMany({ where: { event_id: eventId }, select: { church_id: true } }),
    ]);
    const linked = new Set(links.map((l) => l.church_id));
    // The host owns each of these churches, so their event shows unless it was taken off
    return { churches: churches.map((c) => ({ ...c, shown: linked.has(c.id) || !ev.hidden_from_church })) };
  }

  async isFollowing(uid: string, churchId: string) {
    const row = await this.prisma.church_follows.findUnique({ where: { church_id_user_id: { church_id: churchId, user_id: uid } } });
    return { following: !!row };
  }

  /**
   * "Plan a visit" connect card. One per person per service time (sending it again updates it). The church owner hears
   * about it; email is shared only when the visitor opts in.
   */
  async planVisit(uid: string, churchId: string, b: { visit_at: string; service_label?: string; party_size?: number; note?: string; share_contact?: boolean }) {
    const church = await this.get(uid, churchId);
    if (!church) throw new NotFoundException('Church not found.');
    const at = new Date(b.visit_at);
    const now = Date.now();
    if (isNaN(at.getTime()) || at.getTime() < now - 3_600_000 || at.getTime() > now + VISIT_WINDOW_DAYS * 86_400_000) {
      throw new BadRequestException(`Pick a service in the next ${VISIT_WINDOW_DAYS} days.`);
    }
    const data = {
      service_label: b.service_label?.trim() || null,
      party_size: b.party_size ?? 1,
      note: b.note?.trim() || null,
      share_contact: !!b.share_contact,
    };
    const key = { church_id_user_id_visit_at: { church_id: churchId, user_id: uid, visit_at: at } };
    const existed = await this.prisma.church_visits.findUnique({ where: key, select: { id: true } });
    const visit = await this.prisma.church_visits.upsert({
      where: key,
      create: { church_id: churchId, user_id: uid, visit_at: at, ...data },
      update: data,
    });
    const ownerId = (church as { claimed_by?: string | null }).claimed_by;
    if (!existed && ownerId && ownerId !== uid) {
      const [who, ownerSettings] = await Promise.all([
        this.prisma.profiles.findUnique({ where: { id: uid }, select: { full_name: true } }),
        this.prisma.user_settings.findUnique({ where: { user_id: ownerId }, select: { timezone: true } }),
      ]);
      const name = who?.full_name?.trim() || 'Someone';
      const party = data.party_size > 1 ? ` (party of ${data.party_size})` : '';
      await this.notifications.create(
        ownerId,
        'church_visit',
        `${name} is planning to visit${party}`,
        `${data.service_label ?? 'Service'} · ${visitWhen(at, ownerSettings?.timezone)}`,
        { churchId, visitId: visit.id },
      );
    }
    return visit;
  }

  /** The member's own upcoming visits, soonest first (their phone sets reminders from these). */
  async myVisits(uid: string) {
    const rows = await this.prisma.church_visits.findMany({
      where: { user_id: uid, visit_at: { gte: new Date() }, churches: { hidden: false } },
      orderBy: { visit_at: 'asc' },
      take: 50,
      select: { id: true, church_id: true, visit_at: true, service_label: true, churches: { select: { name: true } } },
    });
    return rows.map(({ churches: c, ...v }) => ({ ...v, church_name: c.name }));
  }

  async cancelVisit(uid: string, visitId: string) {
    await this.prisma.church_visits.deleteMany({ where: { id: visitId, user_id: uid } });
    return OK;
  }

  /** Owner/admin: upcoming visits (from an hour ago), soonest first. */
  async visits(uid: string, churchId: string) {
    await this.assertManager(uid, churchId);
    const rows = await this.prisma.church_visits.findMany({
      where: { church_id: churchId, visit_at: { gte: new Date(Date.now() - 3_600_000) } },
      orderBy: { visit_at: 'asc' },
      take: 200,
      include: { profiles: { select: { id: true, full_name: true, avatar_url: true, avatar_color: true, email: true } } },
    });
    return rows.map(({ profiles: p, ...v }) => ({
      ...v,
      visitor: { id: p.id, full_name: p.full_name, avatar_url: p.avatar_url, avatar_color: p.avatar_color, email: v.share_contact ? p.email : null },
    }));
  }

  async setFollow(uid: string, churchId: string, follow: boolean) {
    if (follow) {
      if (!(await this.get(uid, churchId))) throw new NotFoundException('Church not found.');
      await this.prisma.church_follows.createMany({ data: [{ church_id: churchId, user_id: uid }], skipDuplicates: true });
    } else {
      await this.prisma.church_follows.deleteMany({ where: { church_id: churchId, user_id: uid } });
    }
    return { following: follow };
  }
}
