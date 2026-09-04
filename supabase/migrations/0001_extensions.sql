-- Freezing Point — tillägg
--
-- timescaledb bär mätserien. 200 enheter × var 15:e minut ≈ 19 miljoner rader
-- per butik och år; en vanlig tabell klarar inte det med acceptabel läsning.
-- pgcrypto ger digest() till hashkedjan.

create extension if not exists timescaledb;
create extension if not exists pgcrypto;
create extension if not exists btree_gist;

create schema if not exists fp;
comment on schema fp is 'Freezing Point — intern logik, ej exponerad via PostgREST.';
