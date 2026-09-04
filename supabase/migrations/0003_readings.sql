-- Freezing Point — mätserien (Fas 1 + Fas 2)
--
-- Fyra egenskaper är inte förhandlingsbara här:
--   1. append-only  — ingen UPDATE, ingen DELETE, ingen backdatering
--   2. ts_server sätts av servern, aldrig av klienten eller sensorn
--   3. rådata lagras orört
--   4. luckor redovisas, de fylls aldrig

create table readings (
  id          uuid not null default gen_random_uuid(),
  unit_id     uuid not null references units(id) on delete restrict,
  sensor_id   uuid not null references sensors(id) on delete restrict,
  -- Sätts av servern. Trigger nedan skriver över allt inkommande värde.
  ts_server   timestamptz not null default now(),
  -- Sensorns egen tidsstämpel. Vid datalogg efter nätbortfall ligger den
  -- långt före ts_server. Rapporten visar båda.
  ts_device   timestamptz not null,
  value_c     numeric(5,2) not null,
  source      reading_source not null default 'sensor',
  raw_payload jsonb,
  primary key (id, ts_server)
);

select create_hypertable('readings', 'ts_server', chunk_time_interval => interval '7 days');

create index on readings (unit_id, ts_server desc);
create index on readings (sensor_id, ts_device desc);

alter table readings set (
  timescaledb.compress,
  timescaledb.compress_segmentby = 'unit_id',
  timescaledb.compress_orderby   = 'ts_server desc'
);
select add_compression_policy('readings', interval '7 days');

-- Ingen retention policy. Mätserien är beviset; den gallras inte automatiskt.

-- --------------------------------------------------------------------------
-- Servern äger tiden
-- --------------------------------------------------------------------------
create or replace function fp.readings_set_server_time()
returns trigger language plpgsql as $$
begin
  -- Oavsett vad klienten skickade.
  new.ts_server := now();
  if new.ts_device > now() + interval '5 minutes' then
    raise exception 'ts_device ligger i framtiden (%): sensorklockan driver', new.ts_device;
  end if;
  return new;
end;
$$;

create trigger readings_server_time
  before insert on readings
  for each row execute function fp.readings_set_server_time();

-- --------------------------------------------------------------------------
-- Append-only
-- --------------------------------------------------------------------------
create or replace function fp.deny_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'Tabellen % är append-only. % är inte tillåtet.',
    tg_table_name, tg_op;
end;
$$;

create trigger readings_no_update before update on readings
  for each statement execute function fp.deny_mutation();
create trigger readings_no_delete before delete on readings
  for each statement execute function fp.deny_mutation();

revoke update, delete, truncate on readings from public, anon, authenticated, service_role;

-- --------------------------------------------------------------------------
-- Idempotens på (sensor_id, ts_device)
--
-- Ett unikt index på en hypertable måste innehålla partitionsnyckeln, och
-- ts_server duger inte som del av nyckeln — samma mätvärde som skickas om
-- får ny ts_server. Nyckeln ligger därför i en egen tabell och skrivs i
-- samma transaktion som mätvärdet.
-- --------------------------------------------------------------------------
create table reading_keys (
  sensor_id uuid not null references sensors(id) on delete restrict,
  ts_device timestamptz not null,
  primary key (sensor_id, ts_device)
);

-- Senaste mätvärdet per enhet.
--
-- Finns för att dashboarden aldrig ska behöva röra råtabellen ens för en
-- punktuppslagning. Den är härledd data och får skrivas över; mätserien den
-- härleds ur är fortfarande orörd.
create table unit_latest (
  unit_id   uuid primary key references units(id) on delete cascade,
  sensor_id uuid not null references sensors(id) on delete restrict,
  ts_server timestamptz not null,
  ts_device timestamptz not null,
  value_c   numeric(5,2) not null
);

create or replace function ingest_reading(
  p_hw_id       text,
  p_ts_device   timestamptz,
  p_value_c     numeric,
  p_source      reading_source default 'sensor',
  p_raw_payload jsonb default null
) returns table (accepted boolean, reason text)
language plpgsql security definer set search_path = public, fp as $$
declare
  v_sensor sensors%rowtype;
begin
  select * into v_sensor from sensors where hw_id = p_hw_id;
  if not found then
    return query select false, 'unknown_sensor';
    return;
  end if;

  insert into reading_keys (sensor_id, ts_device)
  values (v_sensor.id, p_ts_device)
  on conflict do nothing;

  if not found then
    -- Redan mottaget. Nätverksservern gör om leveransen; det är väntat.
    return query select false, 'duplicate';
    return;
  end if;

  insert into readings (unit_id, sensor_id, ts_device, value_c, source, raw_payload)
  values (v_sensor.unit_id, v_sensor.id, p_ts_device, p_value_c, p_source, p_raw_payload);

  -- last_seen_at är tystnadsdetektorns enda underlag.
  update sensors set last_seen_at = now() where id = v_sensor.id;

  -- Efterlevererad datalogg skriver inte över ett nyare värde: den fyller
  -- historik, den beskriver inte nuläget.
  insert into unit_latest (unit_id, sensor_id, ts_server, ts_device, value_c)
  values (v_sensor.unit_id, v_sensor.id, now(), p_ts_device, p_value_c)
  on conflict (unit_id) do update
    set sensor_id = excluded.sensor_id,
        ts_server = excluded.ts_server,
        ts_device = excluded.ts_device,
        value_c   = excluded.value_c
    where excluded.ts_device > unit_latest.ts_device;

  return query select true, null::text;
end;
$$;

-- --------------------------------------------------------------------------
-- Kontinuerliga aggregat. Dashboarden läser aldrig råtabellen.
-- --------------------------------------------------------------------------
create materialized view readings_hourly
with (timescaledb.continuous) as
select
  unit_id,
  time_bucket(interval '1 hour', ts_server) as bucket,
  min(value_c)   as min_c,
  max(value_c)   as max_c,
  avg(value_c)   as avg_c,
  count(*)       as sample_count
from readings
group by unit_id, bucket
with no data;

select add_continuous_aggregate_policy('readings_hourly',
  start_offset => interval '3 days',
  end_offset   => interval '30 minutes',
  schedule_interval => interval '15 minutes');

create materialized view readings_daily
with (timescaledb.continuous) as
select
  unit_id,
  time_bucket(interval '1 day', bucket) as day,
  min(min_c) as min_c,
  max(max_c) as max_c,
  avg(avg_c) as avg_c,
  sum(sample_count) as sample_count
from readings_hourly
group by unit_id, day
with no data;

select add_continuous_aggregate_policy('readings_daily',
  start_offset => interval '30 days',
  end_offset   => interval '1 hour',
  schedule_interval => interval '1 hour');

-- --------------------------------------------------------------------------
-- Luckor
--
-- En lucka är frånvaro av data. Den räknas fram, den gissas inte, och den
-- fylls aldrig med interpolerade värden.
-- --------------------------------------------------------------------------
create or replace function unit_gaps(
  p_unit_id  uuid,
  p_from     timestamptz,
  p_to       timestamptz,
  p_expected_interval interval default interval '15 minutes'
) returns table (gap_start timestamptz, gap_end timestamptz, missing_samples int)
language sql stable as $$
  with pts as (
    select ts_server,
           lag(ts_server) over (order by ts_server) as prev_ts
    from readings
    where unit_id = p_unit_id and ts_server between p_from and p_to
    union all
    select p_to, max(ts_server) from readings
    where unit_id = p_unit_id and ts_server between p_from and p_to
  )
  select prev_ts as gap_start,
         ts_server as gap_end,
         (extract(epoch from (ts_server - prev_ts)) / extract(epoch from p_expected_interval))::int - 1
  from pts
  where prev_ts is not null
    and ts_server - prev_ts > p_expected_interval * 2
  order by 1;
$$;

-- Ackumulerad tid utanför gräns. Avvikelsebudgeten mäts på timaggregatet;
-- personalen behöver svaret "hur länge", inte "hur varmt".
create or replace function unit_excursion_minutes(
  p_unit_id uuid,
  p_from    timestamptz,
  p_to      timestamptz
) returns numeric
language sql stable as $$
  select coalesce(sum(
    case when h.max_c > u.limit_high or h.min_c < u.limit_low
         then 60.0 else 0 end), 0)
  from readings_hourly h
  join units u on u.id = h.unit_id
  where h.unit_id = p_unit_id and h.bucket between p_from and p_to;
$$;
