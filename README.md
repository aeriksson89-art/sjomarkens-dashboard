# Freezing Point

Kylkedjeövervakning för livsmedelskedjor. Fristående produkt — egen
Supabase-instans, egen domän, egen billing.

Larmmotorn är produkten. Dashboarden är sekundär. Rapporten är biprodukten.

**Stack:** Next.js (App Router) · TypeScript · Supabase (Postgres + Timescale) · Netlify
**Språk:** grekiska och engelska från första commit, all text i `src/lib/i18n/`

---

## Grundprinciper

Dessa gäller före all annan design. Bryts någon av dem är produktens
positionering borta, och då spelar resten ingen roll.

| Princip | Var den upprätthålls |
|---|---|
| Mätvärden är append-only | `readings` — triggers avvisar UPDATE och DELETE, rättigheter återkallade |
| Tidsstämpeln sätts av servern | `fp.readings_set_server_time()` skriver över allt inkommande `ts_server` |
| Hashkedja per butik | `audit_chain`, `seal_period()`, `verify_chain()` |
| Luckor redovisas öppet | `unit_gaps()`, skrafferade fält i diagrammet, egen sektion i rapporten |
| Rådata lagras orört | Kalibreringsavvikelsen ligger på sensorn och flyttar *larmgränsen* |
| Tystnad är ett larm | `detectSilence()`, schemalagd körning var femte minut |

Den sista principen är den som kräver mest: ett system som bara reagerar på
inkommande data kan per definition inte se att data uteblir. Därför är
detektionsmotorn tidsstyrd, inte händelsestyrd.

---

## Kom igång

```bash
npm install
cp .env.example .env.local        # fyll i Supabase-nycklar och webhook-hemligheter
supabase start
supabase db reset                 # kör migrationer + seed
npm run dev
```

### Innan inloggningen finns

Alla RLS-policyer bygger på `auth.uid()`. Utan inloggad användare returnerar
varje fråga tom lista, och gränssnittet ser trasigt ut fast det fungerar.
Sätt `FP_DEV_NO_AUTH=1` i `.env.local` under utvecklingen: `supabaseServer()`
läser då med `service_role` förbi RLS.

Flaggan kastar ett fel i en produktionsbyggnad. Behörighetsmodellen är inte
avstängd, den är bara inte tillämpad än, och skillnaden får inte hinna suddas
ut.

Två saker fungerar inte utan en riktig användare, och det är avsiktligt:
kvittens registreras utan `ack_by`, och en arbetsorder kan inte sättas till
`verified` — triggern kräver en verifierande person, och den som utförde
arbetet får inte vara samma.

```bash
npm test          # detektorer och larmmotor, utan databas
npm run typecheck
npm run build
```

---

## Struktur

```
supabase/migrations/
  0001_extensions.sql   timescaledb, pgcrypto
  0002_core.sql         butiker, elcentraler, enheter, sensorer, incidenter
  0003_readings.sql     hypertable, append-only, idempotent intag, aggregat, luckor
  0004_alarm.sql        fördröjningstillstånd, notiser, larmpolicy per butik
  0005_service.sql      avtal, arbetsordrar, tillståndsmaskin, SLA-vy
  0006_audit_chain.sql  hashkedja, försegling, verifiering
  0007_rls.sql          behörighet — contractor löses på agreement_units

src/lib/detect/         fyra detektorer som rena funktioner
src/lib/alarm/          undertryckning, gruppering, eskalering, kanaler
src/app/api/ingest/     LoRaWAN-webhook och strömgivare
src/app/api/cron/       detect (5 min), escalate (1 min), seal (nattligt)
netlify/functions/      schemaläggarna som anropar dem
```

---

## Datamodellen

`readings` ligger på en Timescale-hypertable partitionerad på `ts_server`, med
komprimering efter sju dagar och kontinuerliga aggregat för timme och dygn.
200 enheter × var 15:e minut ≈ 19 miljoner rader per butik och år.

**Dashboarden läser aldrig råtabellen.** Diagram och listor läser
`readings_hourly` och `readings_daily`; senaste mätvärdet läses ur
`unit_latest`, som intaget uppdaterar. Detektionsmotorn läser råa mätvärden —
den är inte dashboarden, och lutning och kylcykler går inte att se i ett
timaggregat.

**Idempotens** ligger i `reading_keys`, inte som ett unikt index på
mätvärdestabellen. Ett unikt index på en hypertable måste innehålla
partitionsnyckeln, och `ts_server` duger inte som del av nyckeln: samma
mätvärde som skickas om får en ny `ts_server`. Nyckeln `(sensor_id, ts_device)`
skrivs därför i en egen tabell, i samma transaktion.

**Efterlevererad datalogg.** Sensorer som varit utan täckning skickar historik
i efterhand. Den skrivs med sin verkliga `ts_device` och med `ts_server` för när
den togs emot. Rapporten visar båda, i en egen sektion.

---

## Detektionsmotorn

Fyra detektorer, inte en tröskel.

**Strömbortfall** — heartbeat per elcentral, med strömgivaren före heartbeat
när en sådan finns: den ger utslag innan någon temperatur har hunnit röra sig.
Alla enheter på centralen knyts till samma incident.

**Öppen dörr** — lutning över glidande fönster, med sågtandskurvan som
motprov. Stiger temperaturen stadigt *utan* kompressorns riktningsbyten är
dörren öppen. Skillnaden mellan en dörröppning som återhämtar sig och en som
inte gör det är återhämtningen, inte toppen.

**Kompressorförsämring** — återhämtningstid per kylcykel, trend över fjorton
dagar. Utfallet är en `maintenance`-post med `kind = 'predicted'`, aldrig ett
larm. Det är den här detektorn som gör planerat servicebesök av en nattlig
utryckning.

**Undre gräns** — larmar lika hårt under som över. För frys och för allt nära
noll är för kallt lika förstörande som för varmt.

---

## Larmmotorn

Ordningen i `decide()` är avsiktlig: undertryckning före allt annat, gruppering
före notifiering.

**Avfrostningsundertryckning byggs först.** Utan den larmar varje enhet vid
varje avfrostning, och personalen stänger av notiserna inom en vecka.

Scheman matas in manuellt per enhet, eller importeras från CSV vid
driftsättning:

```bash
npm run import:defrost -- <site_id> scheman.csv
# unit_code,cron,duration_min,recovery_min
# FR-01,"0 2,14 * * *",25,30
```

Skriptet listar enheter som fortfarande saknar schema och avslutar med felkod
om någon gör det. **En enhet utan schema får inte gå live** (`units.is_live`).

Det finns *ingen inlärning* i den här versionen. Fältet `defrost_windows.source`
finns för att senare kunna föreslå ett schema ur data, men ett `observed`-schema
används aldrig utan att installatören godkänt det via `confirmed_by` — ett
felinlärt schema maskerar ett verkligt fel, och det är den värsta bugg
produkten kan ha.

**Undertryckt är inte osynligt.** Varje tystat larm skrivs till
`suppressed_alerts` med orsak, visas på enhetsvyn, räknas i kedjevyn och
redovisas i rapporten. Utan den raden hade systemet haft en mekanism som kan
dölja fel utan spår.

Strömbortfall och tystnad undertrycks aldrig — en avfrostning förklarar dem
inte.

**Fördröjningsfönster.** Larm på ihållande överskridande i X minuter, aldrig på
första mätvärdet över gränsen. Klockan lever i `unit_alert_state`.

**Eskalering.** Notis → invänta kvittens → SMS → samtal → nästa person. Ett
okvitterat larm klättrar automatiskt; `notifications` är kedjans minne, och en
misslyckad leverans skrivs ned med sitt fel så att kedjan går vidare i stället
för att fastna.

**Avvikelsebudget.** Ackumulerad tid utanför gränsen mot tillverkarens tolerans
(`units.excursion_budget_min_per_day`). Personalen behöver svar på "ska vi
kassera detta", inte "hur varmt blev det". Tid inom en lucka räknas inte in —
en lucka är okänd, inte känd avvikelse.

---

## Behörighet

| Roll | Ser |
|---|---|
| `chain_admin` | alla butiker i kedjan, hanterar avtal och behörigheter |
| `site_manager` | sin butik, kvitterar larm, redigerar gränsvärden, orsak och åtgärd |
| `site_staff` | sin butik, kvitterar larm, kan **inte** ändra gränsvärden |
| `contractor` | **endast** enheter under aktivt avtal, i de butiker avtalet omfattar |

`contractor` är avsiktligt smalast. En kedja lämnar inte ut driftdata för hela
butiken till en extern leverantör.

Behörigheten löses på `agreement_units`, aldrig på `site_id` — även ett avtal
med `scope = 'all_units'` expanderas till rader i den tabellen, så att
kontrollen alltid ställs mot samma ställe. RLS ligger på plats före första
raden produktionsdata; läggs den på i efterhand blir den läckande.

---

## Serviceflödet

```
open → dispatched → on_site → completed → verified
```

Tillståndsmaskinen ligger i en databastrigger, inte i klienten: tidsstämplarna
sätts på servern, `completed` kräver diagnos och utfört arbete, och `verified`
kräver en annan person än den som utförde arbetet. Tiderna mellan tillstånden
ger svarstid mot avtalets `response_time_hours` och gör SLA mätbart i stället
för påstått (`work_order_sla`).

`wo_attachments` är append-only precis som mätserien: foton före och efter,
kvitton på delar och kalibreringscertifikat får serverstämpel vid uppladdning
och byts inte ut i efterhand.

**Affärsmodell:** reparatören betalar fast avgift per övervakad enhet och månad
(`billing_model = 'per_unit_month'`, spärrat med ett check-villkor). Aldrig per
genererat jobb — per jobb bygger in en intressekonflikt där fler larm ger mer
betalt, och då är integritetspositioneringen borta.

Skriv in i avtalsmallen — inte bara i koden — att butiken äger all data, att
reparatören har läsrätt på sina egna arbetsordrar, och vem som äger hårdvaran
vid uppsägning.

---

## Rapporten

`/report/<siteId>?from=&to=` innehåller mätvärden per enhet, varje avvikelse
med orsak, åtgärd och verifierande person, alla luckor öppet deklarerade, alla
undertryckta larm, efterlevererad datalogg, och integritetskontroll av
hashkedjan. Print-CSS för PDF ligger i `src/app/print.css`.

Hashkedjan förseglas nattligt per butik. Räknas den fram först när rapporten
begärs bevisar den ingenting — den skulle då härledas ur samma data den ska
skydda.

Ett tomt fält i rapporten är ett tomt fält. Rapporten hittar inte på en orsak
som ingen har skrivit.

---

## Utanför scope

Fakturering, spårbarhet av varor, städ- och skadedjursrutiner, allergener,
personalintyg.

Skadedjurskontroll är den enda av dessa värd att ta in tidigt — den delar
installation, pyle och rapport med grundprodukten. Men först när
grundprodukten står.

---

## Delad kod

Moduler märkta `// TODO: kandidat för delat paket` är sådant som troligen
överlappar med aflowdoc. De extraheras **inte** till ett paket nu; markeringen
finns för att den dagen det blir aktuellt ska listan redan vara skriven.
