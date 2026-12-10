import { BadRequestException } from '@nestjs/common';

export interface ServiceTime {
  day: number;
  time: string;
  label?: string;
}
export interface Leader {
  name: string;
  title?: string;
}

const MAX_ITEMS = 20;

/** Service times as stored: weekday 0–6, "HH:MM", optional label. Anything else is refused, not silently dropped. */
export function parseServiceTimes(input: unknown): ServiceTime[] {
  if (!Array.isArray(input)) throw new BadRequestException('Service times must be a list.');
  if (input.length > MAX_ITEMS) throw new BadRequestException(`Add up to ${MAX_ITEMS} service times.`);
  return input.map((raw) => {
    const r = (raw ?? {}) as { day?: unknown; time?: unknown; label?: unknown };
    const day = Number(r.day);
    const time = typeof r.time === 'string' ? r.time.trim() : '';
    const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(time);
    if (!Number.isInteger(day) || day < 0 || day > 6 || !m || Number(m[1]) > 23 || Number(m[2]) > 59) {
      throw new BadRequestException('Each service time needs a day and a time.');
    }
    const label = typeof r.label === 'string' ? r.label.trim().slice(0, 60) : '';
    return { day, time: `${m[1].padStart(2, '0')}:${m[2]}`, ...(label ? { label } : {}) };
  });
}

/** Leaders as stored: a name (required) and an optional title. */
export function parseLeaders(input: unknown): Leader[] {
  if (!Array.isArray(input)) throw new BadRequestException('Leaders must be a list.');
  if (input.length > MAX_ITEMS) throw new BadRequestException(`Add up to ${MAX_ITEMS} leaders.`);
  return input
    .map((raw) => {
      const r = (raw ?? {}) as { name?: unknown; title?: unknown };
      const name = typeof r.name === 'string' ? r.name.trim().slice(0, 80) : '';
      const title = typeof r.title === 'string' ? r.title.trim().slice(0, 80) : '';
      return { name, ...(title ? { title } : {}) };
    })
    .filter((l) => l.name);
}
