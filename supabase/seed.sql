-- Freezing Point — demodata för lokal utveckling.
--
-- En butik, två elcentraler, en handfull enheter. Varje enhet har ett
-- avfrostningsschema, eftersom en enhet utan schema inte får sättas live —
-- och seed-data som bryter mot den regeln lär ut fel vana.

insert into chains (id, name) values
  ('11111111-1111-1111-1111-111111111111', 'Demo Foods');

insert into sites (id, chain_id, name, address, timezone) values
  ('22222222-2222-2222-2222-222222222222',
   '11111111-1111-1111-1111-111111111111',
   'Demo Αθήνα Κέντρο', 'Ερμού 1, Αθήνα', 'Europe/Athens');

insert into alarm_policies (site_id) values ('22222222-2222-2222-2222-222222222222');

insert into boards (id, site_id, label) values
  ('33333333-3333-3333-3333-333333333331', '22222222-2222-2222-2222-222222222222', 'Πίνακας A'),
  ('33333333-3333-3333-3333-333333333332', '22222222-2222-2222-2222-222222222222', 'Πίνακας B');

insert into units (id, site_id, board_id, code, name_el, name_en, zone, kind,
                   setpoint, limit_low, limit_high, model, installed_at, warranty_until, is_live)
values
  ('44444444-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222',
   '33333333-3333-3333-3333-333333333331', 'CH-01', 'Γαλακτοκομικά 1', 'Dairy 1',
   'Γαλακτοκομικά', 'chill', 4, 0, 8, 'Carrier XV-200', '2023-04-01', '2028-04-01', true),
  ('44444444-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222',
   '33333333-3333-3333-3333-333333333331', 'CH-02', 'Κρέας 1', 'Meat 1',
   'Κρέας', 'chill', 2, -1, 5, 'Carrier XV-200', '2023-04-01', '2028-04-01', true),
  ('44444444-0000-0000-0000-000000000003', '22222222-2222-2222-2222-222222222222',
   '33333333-3333-3333-3333-333333333332', 'FR-01', 'Κατάψυξη 1', 'Freezer 1',
   'Κατάψυξη', 'freeze', -20, -24, -16, 'Bitzer F-90', '2022-09-15', '2027-09-15', true),
  ('44444444-0000-0000-0000-000000000004', '22222222-2222-2222-2222-222222222222',
   '33333333-3333-3333-3333-333333333332', 'CR-01', 'Ψυκτικός θάλαμος', 'Cold room',
   'Αποθήκη', 'coldroom', 3, 0, 6, 'Danfoss CR-40', '2021-06-01', '2026-06-01', false);

insert into sensors (unit_id, hw_id, calibration_until, calibration_offset_c, battery_pct) values
  ('44444444-0000-0000-0000-000000000001', '70b3d57ed0000001', '2027-01-01', 0.0, 92),
  ('44444444-0000-0000-0000-000000000002', '70b3d57ed0000002', '2027-01-01', 0.3, 88),
  ('44444444-0000-0000-0000-000000000003', '70b3d57ed0000003', '2027-01-01', -0.2, 74),
  ('44444444-0000-0000-0000-000000000004', '70b3d57ed0000004', '2026-11-01', 0.0, 61);

-- Scheman matas in manuellt. source = 'manual' kräver ingen godkännande-rad;
-- ett 'observed' schema hade krävt confirmed_by för att ens få sparas.
insert into defrost_windows (unit_id, cron, duration_min, recovery_min, source) values
  ('44444444-0000-0000-0000-000000000001', '0 2,14 * * *', 20, 30, 'manual'),
  ('44444444-0000-0000-0000-000000000002', '30 3 * * *', 20, 30, 'manual'),
  ('44444444-0000-0000-0000-000000000003', '0 1 * * *', 35, 45, 'manual'),
  ('44444444-0000-0000-0000-000000000004', '0 4 * * *', 25, 30, 'manual');

insert into escalations (site_id, step, delay_min, channel, target, min_severity) values
  ('22222222-2222-2222-2222-222222222222', 1, 0,  'push', 'site_manager', 'warning'),
  ('22222222-2222-2222-2222-222222222222', 2, 10, 'sms',  '+30690000001', 'alarm'),
  ('22222222-2222-2222-2222-222222222222', 3, 15, 'call', '+30690000001', 'alarm'),
  ('22222222-2222-2222-2222-222222222222', 4, 20, 'call', '+30690000002', 'critical');

insert into contractors (id, name, phone, email) values
  ('55555555-5555-5555-5555-555555555555', 'Psyxi Service AE', '+30210000000', 'service@example.com');

insert into contractor_users (contractor_id, name, phone, role) values
  ('55555555-5555-5555-5555-555555555555', 'Nikos P.', '+30690000010', 'lead'),
  ('55555555-5555-5555-5555-555555555555', 'Maria K.', '+30690000011', 'tech');

-- scope = 'listed': avtalet omfattar tre av fyra enheter. Reparatören ser
-- ingenting om den fjärde, och det är hela poängen med agreement_units.
insert into service_agreements (id, contractor_id, site_id, starts_on, scope,
                                response_time_hours, rate_per_unit)
values ('66666666-6666-6666-6666-666666666666',
        '55555555-5555-5555-5555-555555555555',
        '22222222-2222-2222-2222-222222222222',
        '2025-01-01', 'listed', 4, 12.50);

insert into agreement_units (agreement_id, unit_id) values
  ('66666666-6666-6666-6666-666666666666', '44444444-0000-0000-0000-000000000001'),
  ('66666666-6666-6666-6666-666666666666', '44444444-0000-0000-0000-000000000002'),
  ('66666666-6666-6666-6666-666666666666', '44444444-0000-0000-0000-000000000003');
