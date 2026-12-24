import type { ServeShift } from '../../lib/types';

/** Reminders the day before and two hours before a Serve shift. */
export const shiftReminder = (shift: Pick<ServeShift, 'shift_id' | 'role_name' | 'starts_at'>) => ({
  key: `serve:${shift.shift_id}`,
  title: `${shift.role_name} shift`,
  start: shift.starts_at,
  hoursBefore: [24, 2],
  data: { shiftId: shift.shift_id },
});
