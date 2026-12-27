-- Country of an event's or church's address (ISO 3166-1 alpha-2, e.g. GB). Null on older rows and when not given.
alter table public.events add column country text;
alter table public.churches add column country text;
