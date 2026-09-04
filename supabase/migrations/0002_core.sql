-- Freezing Point — kärnmodell (Fas 1)

create type unit_kind        as enum ('chill', 'freeze', 'coldroom');
create type reading_source   as enum ('sensor', 'manual');
create type defrost_source   as enum ('manual', 'observed');
create type incident_kind    as enum ('power_loss', 'silence', 'door_open', 'over_limit', 'under_limit', 'compressor');
create type severity_level   as enum ('warning', 'alarm', 'critical');
create type maintenance_kind as enum ('routine', 'fault', 'predicted');
create type app_role         as enum ('chain_admin', 'site_manager', 'site_staff', 'contractor');

create table chains (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  created_at  timestamptz not null default now()
);

create table sites (
  id          uuid primary key default gen_random_uuid(),
  chain_id    uuid not null references chains(id) on delete restrict,
  name        text not null,
  address     text,
  timezone    text not null default 'Europe/Athens',
  created_at  timestamptz not null default now()
);
create index on sites (chain_id);

-- Elcentraler. Finns enbart för att ett strömbortfall ska kunna grupperas till
-- ETT incident istället för fyrtio.
create table boards (
  id          uuid primary key default gen_random_uuid(),
  site_id     uuid not null references sites(id) on delete cascade,
  label       text not null,
  -- Uteblir incheckning längre än så här anses centralen strömlös.
  heartbeat_timeout_min int not null default 10,
  last_seen_at timestamptz,
  -- Strömgivarens senaste påstående, om en sådan finns. Den mäter orsaken;
  -- heartbeat mäter bara symptomet, och kommer senare.
  power_sensor_online boolean,
  power_sensor_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index on boards (site_id);

create table units (
  id             uuid primary key default gen_random_uuid(),
  site_id        uuid not null references sites(id) on delete cascade,
  board_id       uuid references boards(id) on delete set null,
  code           text not null,
  name_el        text not null,
  name_en        text not null,
  zone           text,
  kind           unit_kind not null,
  setpoint       numeric(5,2) not null,
  limit_low      numeric(5,2) not null,
  limit_high     numeric(5,2) not null,
  -- Tillverkarens tolerans för ackumulerad tid utanför gräns, per dygn.
  -- Underlaget för avvikelsebudgeten: svaret på "ska vi kassera detta".
  excursion_budget_min_per_day int not null default 240,
  model          text,
  installed_at   date,
  warranty_until date,
  -- En enhet utan bekräftat avfrostningsschema får inte gå live. Går den live
  -- larmar den vid varje avfrostning och personalen stänger av notiserna.
  is_live        boolean not null default false,
  created_at     timestamptz not null default now(),
  constraint units_code_unique  unique (site_id, code),
  constraint units_limits_order check (limit_low < limit_high),
  constraint units_setpoint_within check (setpoint between limit_low and limit_high)
);
create index on units (site_id);
create index on units (board_id);

create table sensors (
  id                uuid primary key default gen_random_uuid(),
  unit_id           uuid not null references units(id) on delete cascade,
  hw_id             text not null unique,
  type              text not null default 'temperature',
  calibration_cert  text,
  calibration_until date,
  -- Kalibreringsavvikelse hanteras i larmgränsen, aldrig genom att justera
  -- mätvärdet. Offseten läses av detektorn, den skriver aldrig i readings.
  calibration_offset_c numeric(4,2) not null default 0,
  battery_pct       int check (battery_pct between 0 and 100),
  placement_note    text,
  -- Tystnad är ett larm. last_seen_at är vad tystnadsdetektorn läser.
  last_seen_at      timestamptz,
  silence_timeout_min int not null default 45,
  created_at        timestamptz not null default now()
);
create index on sensors (unit_id);
create index on sensors (last_seen_at);

create table defrost_windows (
  id            uuid primary key default gen_random_uuid(),
  unit_id       uuid not null references units(id) on delete cascade,
  -- Cron i butikens tidszon. Fem fält.
  cron          text not null,
  duration_min  int not null check (duration_min > 0),
  -- Tid efter fönstrets slut då temperaturen tillåts återgå.
  recovery_min  int not null default 30,
  source        defrost_source not null default 'manual',
  -- Ett förslag ur data aktiveras aldrig utan att installatören godkänner.
  -- Ett felinlärt schema maskerar ett verkligt fel; det är den värsta bugg
  -- produkten kan ha.
  confirmed_by  uuid references auth.users(id),
  confirmed_at  timestamptz,
  created_at    timestamptz not null default now(),
  constraint defrost_observed_needs_confirmation
    check (source = 'manual' or confirmed_by is not null)
);
create index on defrost_windows (unit_id);

create table incidents (
  id         uuid primary key default gen_random_uuid(),
  site_id    uuid not null references sites(id) on delete cascade,
  board_id   uuid references boards(id) on delete set null,
  kind       incident_kind not null,
  severity   severity_level not null,
  opened_at  timestamptz not null default now(),
  closed_at  timestamptz,
  ack_by     uuid references auth.users(id),
  ack_at     timestamptz,
  cause      text,
  action_taken text,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  -- Nyckel för avduplicering: en pågående orsak öppnar inte ett nytt incident
  -- vid varje detektorkörning.
  dedupe_key text not null,
  created_at timestamptz not null default now()
);
create index on incidents (site_id, opened_at desc);
create index on incidents (board_id) where closed_at is null;
-- Ett öppet incident per orsak. Grunden för grupperingen.
create unique index incidents_open_dedupe on incidents (dedupe_key) where closed_at is null;

create table incident_units (
  incident_id uuid not null references incidents(id) on delete cascade,
  unit_id     uuid not null references units(id) on delete cascade,
  primary key (incident_id, unit_id)
);
create index on incident_units (unit_id);

-- Undertryckt är inte osynligt. Utan denna tabell finns en mekanism som kan
-- dölja fel utan spår.
create table suppressed_alerts (
  id                 uuid primary key default gen_random_uuid(),
  unit_id            uuid not null references units(id) on delete cascade,
  would_have_fired_at timestamptz not null,
  reason             text not null,
  defrost_window_id  uuid references defrost_windows(id) on delete set null,
  value_c            numeric(5,2),
  created_at         timestamptz not null default now()
);
create index on suppressed_alerts (unit_id, would_have_fired_at desc);

create table contractors (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  phone      text,
  email      text,
  created_at timestamptz not null default now()
);

create table maintenance (
  id            uuid primary key default gen_random_uuid(),
  unit_id       uuid not null references units(id) on delete cascade,
  kind          maintenance_kind not null,
  scheduled_for date,
  performed_at  timestamptz,
  contractor_id uuid references contractors(id) on delete set null,
  notes         text,
  -- Underlaget bakom en predicted-post: återhämtningstrenden som utlöste den.
  evidence      jsonb,
  created_at    timestamptz not null default now()
);
create index on maintenance (unit_id, created_at desc);

create table escalations (
  id         uuid primary key default gen_random_uuid(),
  site_id    uuid not null references sites(id) on delete cascade,
  step       int not null,
  delay_min  int not null,
  channel    text not null check (channel in ('push', 'sms', 'call', 'email')),
  target     text not null,
  min_severity severity_level not null default 'alarm',
  constraint escalations_step_unique unique (site_id, step)
);

-- Behörighet. En rad per människa och sammanhang.
create table memberships (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  role          app_role not null,
  chain_id      uuid references chains(id) on delete cascade,
  site_id       uuid references sites(id) on delete cascade,
  contractor_id uuid references contractors(id) on delete cascade,
  created_at    timestamptz not null default now(),
  constraint membership_scope check (
    (role = 'chain_admin' and chain_id is not null and site_id is null and contractor_id is null)
    or (role in ('site_manager','site_staff') and site_id is not null and contractor_id is null)
    or (role = 'contractor' and contractor_id is not null and site_id is null)
  )
);
create index on memberships (user_id);
