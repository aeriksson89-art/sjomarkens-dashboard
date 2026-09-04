-- Freezing Point — larmmotorns tillstånd (Fas 4)

-- Fördröjningsfönstret behöver minnas när överskridandet började. Utan detta
-- larmar systemet på första mätvärdet över gränsen, vilket är brus.
create table unit_alert_state (
  unit_id            uuid primary key references units(id) on delete cascade,
  breach_started_at  timestamptz,
  breach_kind        incident_kind,
  last_evaluated_at  timestamptz not null default now(),
  -- Återhämtningstider per kylcykel, senaste fjorton dagarna. Underlaget för
  -- kompressortrenden; hålls här för att slippa läsa råtabellen vid varje körning.
  recovery_samples   jsonb not null default '[]'::jsonb
);

-- Utgående notiser. Också eskaleringens minne: nästa steg är det lägsta steg
-- som ännu inte har en rad här.
create table notifications (
  id          uuid primary key default gen_random_uuid(),
  incident_id uuid not null references incidents(id) on delete cascade,
  step        int not null,
  channel     text not null,
  target      text not null,
  sent_at     timestamptz not null default now(),
  delivered_at timestamptz,
  error       text,
  constraint notifications_step_once unique (incident_id, step)
);
create index on notifications (incident_id);

-- Fördröjning innan ett överskridande blir larm, per typ. Ligger per butik så
-- att en butik med långsamma kylrum kan sätta egna tider utan kodändring.
create table alarm_policies (
  site_id            uuid primary key references sites(id) on delete cascade,
  over_limit_delay_min   int not null default 20,
  under_limit_delay_min  int not null default 20,
  -- Dörrdetektorn: lutning i grader per tio minuter som ger warning.
  door_slope_c_per_10min numeric(4,2) not null default 1.5,
  -- Återhämtning inom denna tid räknas som en dörröppning som stängdes igen.
  door_recovery_min      int not null default 20,
  -- Kompressortrend: procentuell ökning av återhämtningstid över 14 dagar.
  compressor_trend_pct   int not null default 30,
  created_at         timestamptz not null default now()
);
