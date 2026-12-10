-- A validation bug saved church service times and leaders as empty arrays ([[], []]).
-- Keep only object entries; the app needs { day, time } and { name } items.
UPDATE churches
SET service_times = COALESCE((
  SELECT jsonb_agg(e) FROM jsonb_array_elements(service_times::jsonb) e
  WHERE jsonb_typeof(e) = 'object' AND e ? 'day' AND e ? 'time'
), '[]'::jsonb)
WHERE jsonb_typeof(service_times::jsonb) = 'array'
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(service_times::jsonb) e
              WHERE NOT (jsonb_typeof(e) = 'object' AND e ? 'day' AND e ? 'time'));

UPDATE churches
SET leaders = COALESCE((
  SELECT jsonb_agg(e) FROM jsonb_array_elements(leaders::jsonb) e
  WHERE jsonb_typeof(e) = 'object' AND e ? 'name'
), '[]'::jsonb)
WHERE jsonb_typeof(leaders::jsonb) = 'array'
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(leaders::jsonb) e
              WHERE NOT (jsonb_typeof(e) = 'object' AND e ? 'name'));
