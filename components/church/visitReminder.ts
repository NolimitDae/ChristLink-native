/** Reminders the day before and two hours before a planned church visit; one set per church. */
export const visitReminder = (church: { id: string; name: string }, service: string, start: string) => ({
  key: `visit:${church.id}`,
  title: `${service} at ${church.name}`,
  start,
  hoursBefore: [24, 2],
  data: { churchId: church.id },
});
