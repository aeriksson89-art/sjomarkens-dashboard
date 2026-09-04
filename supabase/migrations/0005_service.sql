-- Freezing Point — reparatörsportal och serviceflöde (Fas 7)

create type wo_kind   as enum ('emergency', 'planned', 'predicted');
create type wo_status as enum ('open', 'dispatched', 'on_site', 'completed', 'verified');
create type agreement_scope as enum ('all_units', 'listed');

create table contractor_users (
  id            uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references contractors(id) on delete cascade,
  user_id       uuid references auth.users(id) on delete set null,
  name          text not null,
  phone         text,
  email         text,
  role          text not null check (role in ('lead', 'tech')),
  created_at    timestamptz not null default now()
);
create index on contractor_users (contractor_id);

create table service_agreements (
  id                 uuid primary key default gen_random_uuid(),
  contractor_id      uuid not null references contractors(id) on delete restrict,
  site_id            uuid not null references sites(id) on delete restrict,
  starts_on          date not null,
  ends_on            date,
  scope              agreement_scope not null default 'listed',
  response_time_hours int not null default 8,
  -- Fast avgift per övervakad enhet och månad. Aldrig per genererat jobb:
  -- per jobb bygger in en intressekonflikt där fler larm ger mer betalt.
  billing_model      text not null default 'per_unit_month'
                     check (billing_model = 'per_unit_month'),
  rate_per_unit      numeric(10,2) not null,
  created_at         timestamptz not null default now(),
  constraint agreement_dates check (ends_on is null or ends_on > starts_on)
);
create index on service_agreements (contractor_id);
create index on service_agreements (site_id);

-- Behörigheten löses här, aldrig på site_id. En kedja lämnar inte ut
-- driftdata för hela butiken till en extern leverantör.
create table agreement_units (
  agreement_id uuid not null references service_agreements(id) on delete cascade,
  unit_id      uuid not null references units(id) on delete cascade,
  primary key (agreement_id, unit_id)
);
create index on agreement_units (unit_id);

create table work_orders (
  id            uuid primary key default gen_random_uuid(),
  unit_id       uuid not null references units(id) on delete restrict,
  site_id       uuid not null references sites(id) on delete restrict,
  contractor_id uuid not null references contractors(id) on delete restrict,
  incident_id   uuid references incidents(id) on delete set null,
  maintenance_id uuid references maintenance(id) on delete set null,
  kind          wo_kind not null,
  status        wo_status not null default 'open',
  -- Tidsstämpel på varje övergång. Skillnaderna gör SLA mätbart i stället
  -- för påstått.
  opened_at     timestamptz not null default now(),
  dispatched_at timestamptz,
  arrived_at    timestamptz,
  completed_at  timestamptz,
  verified_at   timestamptz,
  assigned_to   uuid references contractor_users(id) on delete set null,
  verified_by   uuid references auth.users(id),
  symptom       text,
  diagnosis     text,
  work_done     text,
  parts_used    jsonb not null default '[]'::jsonb,
  follow_up_needed boolean not null default false,
  created_at    timestamptz not null default now()
);
create index on work_orders (contractor_id, status);
create index on work_orders (site_id, opened_at desc);
create index on work_orders (unit_id, opened_at desc);

-- Tillståndsmaskinen: open → dispatched → on_site → completed → verified.
-- Ingen övergång bakåt, och verified sätts av någon annan än den som utförde
-- arbetet.
create or replace function fp.work_order_transition()
returns trigger language plpgsql as $$
declare
  v_order constant text[] := array['open','dispatched','on_site','completed','verified'];
  v_from int := array_position(v_order, old.status::text);
  v_to   int := array_position(v_order, new.status::text);
begin
  if v_to < v_from then
    raise exception 'Arbetsorder kan inte gå från % till %', old.status, new.status;
  end if;
  if v_to > v_from + 1 then
    raise exception 'Arbetsorder kan inte hoppa över steg (% → %)', old.status, new.status;
  end if;

  if new.status = 'dispatched' and new.assigned_to is null then
    raise exception 'dispatched kräver angiven tekniker';
  end if;
  if new.status = 'completed'
     and (coalesce(new.diagnosis,'') = '' or coalesce(new.work_done,'') = '') then
    raise exception 'completed kräver diagnos och utfört arbete';
  end if;
  if new.status = 'verified' then
    if new.verified_by is null then
      raise exception 'verified kräver verifierande person';
    end if;
    if new.verified_by = (select user_id from contractor_users where id = new.assigned_to) then
      raise exception 'Arbetet kan inte verifieras av den som utförde det';
    end if;
  end if;

  if v_to > v_from then
    case new.status
      when 'dispatched' then new.dispatched_at := coalesce(new.dispatched_at, now());
      when 'on_site'    then new.arrived_at    := coalesce(new.arrived_at, now());
      when 'completed'  then new.completed_at  := coalesce(new.completed_at, now());
      when 'verified'   then new.verified_at   := coalesce(new.verified_at, now());
      else null;
    end case;
  end if;
  return new;
end;
$$;

create trigger work_orders_transition
  before update of status on work_orders
  for each row execute function fp.work_order_transition();

-- Foton får serverstämpel vid uppladdning och byts inte ut i efterhand —
-- samma append-only-princip som gäller överallt annars.
create table wo_attachments (
  id            uuid primary key default gen_random_uuid(),
  work_order_id uuid not null references work_orders(id) on delete cascade,
  kind          text not null check (kind in ('photo', 'receipt', 'certificate')),
  storage_path  text not null,
  sha256        text,
  uploaded_by   uuid references auth.users(id),
  uploaded_at   timestamptz not null default now()
);
create index on wo_attachments (work_order_id);

create trigger wo_attachments_no_update before update on wo_attachments
  for each statement execute function fp.deny_mutation();
create trigger wo_attachments_no_delete before delete on wo_attachments
  for each statement execute function fp.deny_mutation();

-- SLA: tiden mellan open och arrived_at mot avtalets utlovade svarstid.
create or replace view work_order_sla as
select
  w.id, w.site_id, w.contractor_id, w.unit_id, w.kind, w.status, w.opened_at,
  a.response_time_hours,
  extract(epoch from (w.arrived_at - w.opened_at)) / 3600.0 as response_hours,
  case
    when w.arrived_at is null then null
    else extract(epoch from (w.arrived_at - w.opened_at)) / 3600.0 <= a.response_time_hours
  end as within_sla
from work_orders w
join agreement_units au on au.unit_id = w.unit_id
join service_agreements a on a.id = au.agreement_id
                          and a.contractor_id = w.contractor_id
                          and a.starts_on <= w.opened_at::date
                          and (a.ends_on is null or a.ends_on >= w.opened_at::date);
