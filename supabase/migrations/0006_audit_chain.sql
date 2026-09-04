-- Freezing Point — hashkedja per butik (Fas 6)
--
-- Kedjan gör mätserien verifierbar i efterhand. Ett ändrat, borttaget eller
-- inskjutet mätvärde bryter kedjan från och med den period det ligger i.

create table audit_chain (
  id         uuid primary key default gen_random_uuid(),
  site_id    uuid not null references sites(id) on delete restrict,
  -- Perioden som förseglas, halvöppet intervall [period_start, period_end).
  period     daterange not null,
  prev_hash  text,
  hash       text not null,
  reading_count int not null,
  sealed_at  timestamptz not null default now(),
  constraint audit_chain_period_unique unique (site_id, period),
  -- Perioder får inte överlappa: kedjan ska vara en kedja, inte ett nät.
  exclude using gist (site_id with =, period with &&)
);
create index on audit_chain (site_id, sealed_at desc);

create trigger audit_chain_no_update before update on audit_chain
  for each statement execute function fp.deny_mutation();
create trigger audit_chain_no_delete before delete on audit_chain
  for each statement execute function fp.deny_mutation();

-- Periodens fingeravtryck. Bara fält som aldrig ändras ingår.
create or replace function fp.period_digest(p_site_id uuid, p_period daterange)
returns table (digest_hex text, n int)
language sql stable as $$
  select
    coalesce(
      encode(
        digest(
          string_agg(
            r.id::text || '|' || r.unit_id::text || '|' || r.sensor_id::text || '|' ||
            to_char(r.ts_server at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.USOF') || '|' ||
            to_char(r.ts_device at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.USOF') || '|' ||
            r.value_c::text || '|' || r.source::text,
            E'\n' order by r.ts_server, r.id
          ),
          'sha256'
        ),
        'hex'
      ),
      encode(digest('', 'sha256'), 'hex')
    ),
    count(*)::int
  from readings r
  join units u on u.id = r.unit_id
  where u.site_id = p_site_id
    and r.ts_server >= lower(p_period)::timestamptz
    and r.ts_server <  upper(p_period)::timestamptz;
$$;

create or replace function seal_period(p_site_id uuid, p_period daterange)
returns audit_chain
language plpgsql security definer set search_path = public, fp as $$
declare
  v_prev  text;
  v_digest text;
  v_n     int;
  v_row   audit_chain%rowtype;
begin
  if upper(p_period)::timestamptz > now() then
    raise exception 'Perioden är inte slut ännu; den kan inte förseglas.';
  end if;

  select hash into v_prev
  from audit_chain
  where site_id = p_site_id
  order by upper(period) desc
  limit 1;

  select digest_hex, n into v_digest, v_n from fp.period_digest(p_site_id, p_period);

  insert into audit_chain (site_id, period, prev_hash, hash, reading_count)
  values (
    p_site_id, p_period, v_prev,
    encode(digest(coalesce(v_prev, '') || '|' || v_digest, 'sha256'), 'hex'),
    v_n
  )
  returning * into v_row;

  return v_row;
end;
$$;

-- Integritetskontrollen som rapporten redovisar. Räknar om varje länk.
create or replace function verify_chain(p_site_id uuid)
returns table (period daterange, sealed_at timestamptz, expected text, actual text, ok boolean)
language plpgsql stable security definer set search_path = public, fp as $$
declare
  v_link  record;
  v_prev  text := null;
  v_digest text;
  v_expected text;
begin
  for v_link in
    select * from audit_chain where site_id = p_site_id order by lower(period)
  loop
    select digest_hex into v_digest from fp.period_digest(p_site_id, v_link.period);
    v_expected := encode(digest(coalesce(v_prev, '') || '|' || v_digest, 'sha256'), 'hex');

    period    := v_link.period;
    sealed_at := v_link.sealed_at;
    expected  := v_expected;
    actual    := v_link.hash;
    -- Bryts en länk är alla följande länkar också otillförlitliga; det syns
    -- av att prev_hash inte längre stämmer.
    ok := (v_expected = v_link.hash and coalesce(v_prev, '') = coalesce(v_link.prev_hash, ''));
    return next;

    v_prev := v_link.hash;
  end loop;
end;
$$;
