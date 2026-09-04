-- Freezing Point — behörighet (Fas 7)
--
-- Läggs RLS på i efterhand blir den läckande. Den ligger därför här, före
-- första raden produktionsdata.
--
-- contractor är avsiktligt smalast: åtkomsten löses på agreement_units,
-- aldrig på site_id.

-- Ett avtal med scope = 'all_units' expanderas till rader i agreement_units,
-- så att kontrollen alltid kan ställas mot samma tabell.
create or replace function fp.expand_all_units_agreement()
returns trigger language plpgsql as $$
begin
  if new.scope = 'all_units' then
    insert into agreement_units (agreement_id, unit_id)
    select new.id, u.id from units u where u.site_id = new.site_id
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger service_agreements_expand
  after insert or update of scope on service_agreements
  for each row execute function fp.expand_all_units_agreement();

create or replace function fp.attach_unit_to_all_units_agreements()
returns trigger language plpgsql as $$
begin
  insert into agreement_units (agreement_id, unit_id)
  select a.id, new.id
  from service_agreements a
  where a.site_id = new.site_id
    and a.scope = 'all_units'
    and (a.ends_on is null or a.ends_on >= current_date)
  on conflict do nothing;
  return new;
end;
$$;

create trigger units_attach_agreements
  after insert on units
  for each row execute function fp.attach_unit_to_all_units_agreements();

-- --------------------------------------------------------------------------
-- Hjälpfunktioner
-- --------------------------------------------------------------------------
create or replace function fp.accessible_sites()
returns table (site_id uuid)
language sql stable security definer set search_path = public, fp as $$
  select s.id
  from memberships m
  join sites s on s.chain_id = m.chain_id
  where m.user_id = auth.uid() and m.role = 'chain_admin'
  union
  select m.site_id
  from memberships m
  where m.user_id = auth.uid() and m.role in ('site_manager', 'site_staff')
$$;

create or replace function fp.accessible_units()
returns table (unit_id uuid)
language sql stable security definer set search_path = public, fp as $$
  select u.id from units u where u.site_id in (select site_id from fp.accessible_sites())
  union
  -- Reparatören ser enbart enheter under aktivt avtal.
  select au.unit_id
  from memberships m
  join service_agreements a on a.contractor_id = m.contractor_id
  join agreement_units au on au.agreement_id = a.id
  where m.user_id = auth.uid()
    and m.role = 'contractor'
    and a.starts_on <= current_date
    and (a.ends_on is null or a.ends_on >= current_date)
$$;

create or replace function fp.has_site_role(p_site_id uuid, p_roles app_role[])
returns boolean
language sql stable security definer set search_path = public, fp as $$
  select exists (
    select 1 from memberships m
    left join sites s on s.chain_id = m.chain_id
    where m.user_id = auth.uid()
      and m.role = any(p_roles)
      and (m.site_id = p_site_id or s.id = p_site_id)
  )
$$;

create or replace function fp.my_contractor_id()
returns uuid
language sql stable security definer set search_path = public, fp as $$
  select contractor_id from memberships
  where user_id = auth.uid() and role = 'contractor' limit 1
$$;

-- --------------------------------------------------------------------------
-- Policyer
-- --------------------------------------------------------------------------
alter table chains             enable row level security;
alter table sites              enable row level security;
alter table boards             enable row level security;
alter table units              enable row level security;
alter table sensors            enable row level security;
alter table readings           enable row level security;
alter table reading_keys       enable row level security;
alter table unit_latest        enable row level security;
alter table defrost_windows    enable row level security;
alter table incidents          enable row level security;
alter table incident_units     enable row level security;
alter table suppressed_alerts  enable row level security;
alter table maintenance        enable row level security;
alter table contractors        enable row level security;
alter table escalations        enable row level security;
alter table memberships        enable row level security;
alter table unit_alert_state   enable row level security;
alter table notifications      enable row level security;
alter table alarm_policies     enable row level security;
alter table contractor_users   enable row level security;
alter table service_agreements enable row level security;
alter table agreement_units    enable row level security;
alter table work_orders        enable row level security;
alter table wo_attachments     enable row level security;
alter table audit_chain        enable row level security;

create policy chains_read on chains for select using (
  exists (select 1 from memberships m where m.user_id = auth.uid() and m.chain_id = chains.id)
);

create policy sites_read on sites for select using (
  id in (select site_id from fp.accessible_sites())
  -- Reparatören ser butikens namn för de enheter avtalet omfattar, inget mer.
  or exists (select 1 from units u where u.site_id = sites.id
             and u.id in (select unit_id from fp.accessible_units()))
);

create policy boards_read on boards for select using (
  site_id in (select site_id from fp.accessible_sites())
);

create policy units_read on units for select using (
  id in (select unit_id from fp.accessible_units())
);

-- Gränsvärden ändras av butikschef eller kedjeadmin. site_staff kan kvittera,
-- inte flytta gränsen.
create policy units_write on units for update using (
  fp.has_site_role(site_id, array['chain_admin','site_manager']::app_role[])
) with check (
  fp.has_site_role(site_id, array['chain_admin','site_manager']::app_role[])
);

create policy sensors_read on sensors for select using (
  unit_id in (select unit_id from fp.accessible_units())
);

create policy readings_read on readings for select using (
  unit_id in (select unit_id from fp.accessible_units())
);
-- Ingen insert-policy: mätvärden skrivs bara via ingest_reading (security definer).

create policy reading_keys_none on reading_keys for select using (false);

create policy unit_latest_read on unit_latest for select using (
  unit_id in (select unit_id from fp.accessible_units())
);

create policy defrost_read on defrost_windows for select using (
  unit_id in (select unit_id from fp.accessible_units())
);
create policy defrost_write on defrost_windows for all using (
  exists (select 1 from units u where u.id = defrost_windows.unit_id
          and fp.has_site_role(u.site_id, array['chain_admin','site_manager']::app_role[]))
) with check (
  exists (select 1 from units u where u.id = defrost_windows.unit_id
          and fp.has_site_role(u.site_id, array['chain_admin','site_manager']::app_role[]))
);

create policy incidents_read on incidents for select using (
  site_id in (select site_id from fp.accessible_sites())
  or exists (select 1 from incident_units iu where iu.incident_id = incidents.id
             and iu.unit_id in (select unit_id from fp.accessible_units()))
);
-- Kvittens, orsak och åtgärd. All personal i butiken får kvittera.
create policy incidents_ack on incidents for update using (
  fp.has_site_role(site_id, array['chain_admin','site_manager','site_staff']::app_role[])
) with check (
  fp.has_site_role(site_id, array['chain_admin','site_manager','site_staff']::app_role[])
);

create policy incident_units_read on incident_units for select using (
  unit_id in (select unit_id from fp.accessible_units())
);

create policy suppressed_read on suppressed_alerts for select using (
  unit_id in (select unit_id from fp.accessible_units())
);

create policy maintenance_read on maintenance for select using (
  unit_id in (select unit_id from fp.accessible_units())
);
create policy maintenance_write on maintenance for all using (
  exists (select 1 from units u where u.id = maintenance.unit_id
          and fp.has_site_role(u.site_id, array['chain_admin','site_manager']::app_role[]))
) with check (
  exists (select 1 from units u where u.id = maintenance.unit_id
          and fp.has_site_role(u.site_id, array['chain_admin','site_manager']::app_role[]))
);

create policy contractors_read on contractors for select using (
  id = fp.my_contractor_id()
  or exists (select 1 from service_agreements a
             where a.contractor_id = contractors.id
               and a.site_id in (select site_id from fp.accessible_sites()))
);

create policy contractor_users_read on contractor_users for select using (
  contractor_id = fp.my_contractor_id()
  or exists (select 1 from service_agreements a
             where a.contractor_id = contractor_users.contractor_id
               and a.site_id in (select site_id from fp.accessible_sites()))
);

create policy escalations_read on escalations for select using (
  site_id in (select site_id from fp.accessible_sites())
);
create policy escalations_write on escalations for all using (
  fp.has_site_role(site_id, array['chain_admin','site_manager']::app_role[])
) with check (
  fp.has_site_role(site_id, array['chain_admin','site_manager']::app_role[])
);

create policy memberships_self on memberships for select using (user_id = auth.uid());

create policy alert_state_read on unit_alert_state for select using (
  unit_id in (select unit_id from fp.accessible_units())
);

create policy notifications_read on notifications for select using (
  exists (select 1 from incidents i where i.id = notifications.incident_id
          and i.site_id in (select site_id from fp.accessible_sites()))
);

create policy alarm_policies_read on alarm_policies for select using (
  site_id in (select site_id from fp.accessible_sites())
);
create policy alarm_policies_write on alarm_policies for all using (
  fp.has_site_role(site_id, array['chain_admin','site_manager']::app_role[])
) with check (
  fp.has_site_role(site_id, array['chain_admin','site_manager']::app_role[])
);

create policy agreements_read on service_agreements for select using (
  contractor_id = fp.my_contractor_id()
  or site_id in (select site_id from fp.accessible_sites())
);
create policy agreements_write on service_agreements for all using (
  fp.has_site_role(site_id, array['chain_admin']::app_role[])
) with check (
  fp.has_site_role(site_id, array['chain_admin']::app_role[])
);

create policy agreement_units_read on agreement_units for select using (
  unit_id in (select unit_id from fp.accessible_units())
);

create policy work_orders_read on work_orders for select using (
  site_id in (select site_id from fp.accessible_sites())
  or (contractor_id = fp.my_contractor_id()
      and unit_id in (select unit_id from fp.accessible_units()))
);
create policy work_orders_site_write on work_orders for all using (
  fp.has_site_role(site_id, array['chain_admin','site_manager','site_staff']::app_role[])
) with check (
  fp.has_site_role(site_id, array['chain_admin','site_manager','site_staff']::app_role[])
);
-- Reparatören har skrivrätt på sina egna arbetsordrar, inte på butikens data.
create policy work_orders_contractor_write on work_orders for update using (
  contractor_id = fp.my_contractor_id()
  and unit_id in (select unit_id from fp.accessible_units())
) with check (
  contractor_id = fp.my_contractor_id()
);

create policy wo_attachments_read on wo_attachments for select using (
  exists (select 1 from work_orders w where w.id = wo_attachments.work_order_id)
);
create policy wo_attachments_insert on wo_attachments for insert with check (
  exists (select 1 from work_orders w where w.id = wo_attachments.work_order_id)
);

create policy audit_chain_read on audit_chain for select using (
  site_id in (select site_id from fp.accessible_sites())
);
