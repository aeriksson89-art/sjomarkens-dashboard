// Freezing Point — all gränssnittstext.
//
// Ingen sträng skrivs i en komponent. Grekiska är förstaspråk i butiken,
// engelska är arbetsspråk för kedja och revisor; båda finns från första
// commit så att ingen vy hinner byggas enspråkig.

export const locales = ['el', 'en'] as const
export type Locale = (typeof locales)[number]
export const defaultLocale: Locale = 'el'

type Entry = Record<Locale, string>

export const dictionary = {
  'app.name':            { el: 'Freezing Point', en: 'Freezing Point' },
  'app.tagline':         { el: 'Παρακολούθηση ψυκτικής αλυσίδας', en: 'Cold chain monitoring' },

  'nav.sites':           { el: 'Καταστήματα', en: 'Sites' },
  'nav.chain':           { el: 'Αλυσίδα', en: 'Chain' },
  'nav.incidents':       { el: 'Συμβάντα', en: 'Incidents' },
  'nav.report':          { el: 'Αναφορά', en: 'Report' },
  'nav.contractor':      { el: 'Συνεργείο', en: 'Service portal' },

  'status.ok':           { el: 'Εντός ορίων', en: 'Within limits' },
  'status.warning':      { el: 'Προειδοποίηση', en: 'Warning' },
  'status.alarm':        { el: 'Συναγερμός', en: 'Alarm' },
  'status.critical':     { el: 'Κρίσιμο', en: 'Critical' },
  'status.silent':       { el: 'Σιωπή αισθητήρα', en: 'Sensor silent' },
  'status.defrost':      { el: 'Απόψυξη', en: 'Defrost' },
  'status.not_live':     { el: 'Δεν είναι σε λειτουργία', en: 'Not live' },

  'unit.setpoint':       { el: 'Ρύθμιση', en: 'Setpoint' },
  'unit.limits':         { el: 'Όρια', en: 'Limits' },
  'unit.zone':           { el: 'Ζώνη', en: 'Zone' },
  'unit.kind.chill':     { el: 'Ψύξη', en: 'Chill' },
  'unit.kind.freeze':    { el: 'Κατάψυξη', en: 'Freeze' },
  'unit.kind.coldroom':  { el: 'Ψυκτικός θάλαμος', en: 'Cold room' },
  'unit.last_reading':   { el: 'Τελευταία μέτρηση', en: 'Last reading' },
  'unit.no_data':        { el: 'Χωρίς δεδομένα', en: 'No data' },

  'tab.temperature':     { el: 'Θερμοκρασία', en: 'Temperature' },
  'tab.maintenance':     { el: 'Συντήρηση', en: 'Maintenance' },
  'tab.history':         { el: 'Ιστορικό', en: 'History' },

  'chart.24h':           { el: 'Τελευταίες 24 ώρες', en: 'Last 24 hours' },
  'chart.limit_band':    { el: 'Ζώνη ορίων', en: 'Limit band' },
  'chart.gap':           { el: 'Κενό δεδομένων', en: 'Data gap' },

  'maint.model':         { el: 'Μοντέλο', en: 'Model' },
  'maint.warranty':      { el: 'Εγγύηση έως', en: 'Warranty until' },
  'maint.contractor':    { el: 'Συνεργείο', en: 'Service company' },
  'maint.phone':         { el: 'Τηλέφωνο', en: 'Phone' },
  'maint.installed':     { el: 'Εγκατάσταση', en: 'Installed' },
  'maint.predicted':     { el: 'Προβλεπόμενη συντήρηση', en: 'Predicted maintenance' },
  'maint.none':          { el: 'Καμία καταγραφή', en: 'No records' },

  'hist.uptime':         { el: 'Διαθεσιμότητα', en: 'Uptime' },
  'hist.fault_count':    { el: 'Βλάβες', en: 'Faults' },
  'hist.past_incidents': { el: 'Προηγούμενα συμβάντα', en: 'Past incidents' },

  'incident.kind.power_loss':  { el: 'Διακοπή ρεύματος', en: 'Power loss' },
  'incident.kind.silence':     { el: 'Σιωπή', en: 'Silence' },
  'incident.kind.door_open':   { el: 'Ανοιχτή πόρτα', en: 'Door open' },
  'incident.kind.over_limit':  { el: 'Υπέρβαση άνω ορίου', en: 'Above upper limit' },
  'incident.kind.under_limit': { el: 'Υπέρβαση κάτω ορίου', en: 'Below lower limit' },
  'incident.kind.compressor':  { el: 'Απόδοση συμπιεστή', en: 'Compressor performance' },
  'incident.opened':     { el: 'Άνοιξε', en: 'Opened' },
  'incident.closed':     { el: 'Έκλεισε', en: 'Closed' },
  'incident.ack':        { el: 'Επιβεβαίωση', en: 'Acknowledge' },
  'incident.acked_by':   { el: 'Επιβεβαιώθηκε από', en: 'Acknowledged by' },
  'incident.cause':      { el: 'Αιτία', en: 'Cause' },
  'incident.action':     { el: 'Ενέργεια', en: 'Action taken' },
  'incident.verified_by':{ el: 'Επαληθεύτηκε από', en: 'Verified by' },
  'incident.units_n':    { el: '{n} μονάδες', en: '{n} units' },
  'incident.none':       { el: 'Κανένα ανοιχτό συμβάν', en: 'No open incidents' },

  'budget.title':        { el: 'Προϋπολογισμός απόκλισης', en: 'Excursion budget' },
  'budget.used':         { el: '{used} από {total} λεπτά', en: '{used} of {total} minutes' },
  'budget.exceeded':     { el: 'Υπέρβαση ανοχής κατασκευαστή', en: 'Manufacturer tolerance exceeded' },

  'suppressed.title':    { el: 'Κατασταλμένοι συναγερμοί', en: 'Suppressed alerts' },
  'suppressed.reason':   { el: 'Λόγος', en: 'Reason' },
  'suppressed.none':     { el: 'Κανένας', en: 'None' },
  'suppressed.defrost':  { el: 'Εντός παραθύρου απόψυξης', en: 'Within defrost window' },

  'defrost.title':       { el: 'Παράθυρα απόψυξης', en: 'Defrost windows' },
  'defrost.missing':     { el: 'Χωρίς πρόγραμμα απόψυξης — η μονάδα δεν μπορεί να τεθεί σε λειτουργία', en: 'No defrost schedule — unit cannot go live' },
  'defrost.confirmed_by':{ el: 'Εγκρίθηκε από', en: 'Confirmed by' },
  'defrost.unconfirmed': { el: 'Εκκρεμεί έγκριση εγκαταστάτη', en: 'Awaiting installer confirmation' },

  'report.title':        { el: 'Αναφορά συμμόρφωσης', en: 'Compliance report' },
  'report.period':       { el: 'Περίοδος', en: 'Period' },
  'report.site':         { el: 'Κατάστημα', en: 'Site' },
  'report.gaps':         { el: 'Κενά δεδομένων', en: 'Data gaps' },
  'report.gaps_none':    { el: 'Κανένα κενό', en: 'No gaps' },
  'report.gap_row':      { el: '{start} έως {end} — {n} μετρήσεις λείπουν', en: '{start} to {end} — {n} readings missing' },
  'report.integrity':    { el: 'Έλεγχος ακεραιότητας', en: 'Integrity check' },
  'report.integrity_ok': { el: 'Η αλυσίδα κατακερματισμού είναι ακέραιη', en: 'Hash chain intact' },
  'report.integrity_broken': { el: 'Η αλυσίδα έχει σπάσει στην περίοδο {period}', en: 'Chain broken at period {period}' },
  'report.deviation':    { el: 'Απόκλιση', en: 'Deviation' },
  'report.print':        { el: 'Εκτύπωση', en: 'Print' },
  'report.ts_device':    { el: 'Ώρα αισθητήρα', en: 'Sensor time' },
  'report.ts_server':    { el: 'Ώρα λήψης', en: 'Received' },
  'report.late_data':    { el: 'Καθυστερημένη παράδοση', en: 'Late delivery' },

  'wo.title':            { el: 'Εντολή εργασίας', en: 'Work order' },
  'wo.status.open':      { el: 'Ανοιχτή', en: 'Open' },
  'wo.status.dispatched':{ el: 'Ανατέθηκε', en: 'Dispatched' },
  'wo.status.on_site':   { el: 'Στο σημείο', en: 'On site' },
  'wo.status.completed': { el: 'Ολοκληρώθηκε', en: 'Completed' },
  'wo.status.verified':  { el: 'Επαληθεύτηκε', en: 'Verified' },
  'wo.kind.emergency':   { el: 'Έκτακτη', en: 'Emergency' },
  'wo.kind.planned':     { el: 'Προγραμματισμένη', en: 'Planned' },
  'wo.kind.predicted':   { el: 'Προβλεπόμενη', en: 'Predicted' },
  'wo.symptom':          { el: 'Σύμπτωμα', en: 'Symptom' },
  'wo.diagnosis':        { el: 'Διάγνωση', en: 'Diagnosis' },
  'wo.work_done':        { el: 'Εργασία που έγινε', en: 'Work done' },
  'wo.parts':            { el: 'Ανταλλακτικά', en: 'Parts used' },
  'wo.assign':           { el: 'Ανάθεση τεχνικού', en: 'Assign technician' },
  'wo.response_time':    { el: 'Χρόνος απόκρισης', en: 'Response time' },
  'wo.sla_met':          { el: 'Εντός SLA', en: 'Within SLA' },
  'wo.sla_missed':       { el: 'Εκτός SLA', en: 'SLA missed' },
  'wo.attachments':      { el: 'Συνημμένα', en: 'Attachments' },
  'wo.verify_other':     { el: 'Η επαλήθευση γίνεται από άλλο πρόσωπο', en: 'Verification is done by someone else' },

  'contractor.units':    { el: 'Μονάδες υπό σύμβαση', en: 'Units under contract' },
  'contractor.month':    { el: 'Μηνιαία επισκόπηση', en: 'Monthly overview' },
  'contractor.repeat_faults': { el: 'Επαναλαμβανόμενες βλάβες', en: 'Repeat faults' },
  'contractor.degrading':{ el: 'Μονάδες σε επιδείνωση', en: 'Units degrading' },

  'common.loading':      { el: 'Φόρτωση…', en: 'Loading…' },
  'common.save':         { el: 'Αποθήκευση', en: 'Save' },
  'common.cancel':       { el: 'Ακύρωση', en: 'Cancel' },
  'common.back':         { el: 'Πίσω', en: 'Back' },
  'common.none':         { el: '—', en: '—' },
  'common.language':     { el: 'Γλώσσα', en: 'Language' },
} satisfies Record<string, Entry>

export type TranslationKey = keyof typeof dictionary
