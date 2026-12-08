import { useEffect, useMemo, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { CalendarClock, Wallet, Hourglass, CalendarDays, Plus, Check, Loader2, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { updateReservationStatus } from '@/lib/admin.functions';
import { AdminReservation, STATUS_LABEL, STATUS_STYLE, formatDateFr, isoDate, toMinutes } from './types';
import { formatDuree } from '@/lib/catalogue';

interface Props {
  reservations: AdminReservation[];
  loading: boolean;
  onChange: () => void;
  onNouveauRdv: () => void;
}

const ouvrir = (r: AdminReservation) =>
  window.dispatchEvent(new CustomEvent('admin:open-reservation', { detail: r }));

const euros = (n: number) =>
  n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

const parHeure = (a: AdminReservation, b: AdminReservation) =>
  `${a.appointment_date} ${a.appointment_time}`.localeCompare(`${b.appointment_date} ${b.appointment_time}`);

/**
 * Première page de l'espace patron : la réponse à « qu'est-ce qui m'attend
 * aujourd'hui ? », avant l'agenda détaillé.
 */
export function TodayTab({ reservations, loading, onChange, onNouveauRdv }: Props) {
  const changerStatut = useServerFn(updateReservationStatus);
  const [maintenant, setMaintenant] = useState(() => new Date());
  const [confirmation, setConfirmation] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setMaintenant(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const auj = isoDate(maintenant);
  const demain = useMemo(() => {
    const d = new Date(maintenant);
    d.setDate(d.getDate() + 1);
    return isoDate(d);
  }, [maintenant]);
  const minute = maintenant.getHours() * 60 + maintenant.getMinutes();

  const { jour, demainListe, aConfirmer } = useMemo(() => {
    const actives = reservations.filter((r) => r.status !== 'cancelled');
    return {
      jour: actives.filter((r) => r.appointment_date === auj).sort(parHeure),
      demainListe: actives.filter((r) => r.appointment_date === demain).sort(parHeure),
      aConfirmer: actives.filter((r) => r.status === 'pending' && r.appointment_date >= auj).sort(parHeure),
    };
  }, [reservations, auj, demain]);

  const caJour = jour.filter((r) => r.status !== 'no_show').reduce((s, r) => s + Number(r.total_price || 0), 0);
  const prochain = jour.find(
    (r) => (r.status === 'pending' || r.status === 'confirmed') && toMinutes(r.appointment_time) >= minute,
  );
  const enCours = jour.find((r) => {
    const debut = toMinutes(r.appointment_time);
    return r.status !== 'no_show' && debut <= minute && minute < debut + (r.duration_min || 60);
  });

  const confirmer = async (r: AdminReservation) => {
    setConfirmation(r.id);
    try {
      await changerStatut({ data: { id: r.id, status: 'confirmed' } });
      toast.success(`Rendez-vous de ${r.client_name} confirmé`);
      onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Confirmation impossible');
    } finally {
      setConfirmation(null);
    }
  };

  const titreJour = maintenant.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  let resume: string;
  if (jour.length === 0) resume = "Aucun rendez-vous aujourd'hui.";
  else if (enCours) resume = `En ce moment : ${enCours.client_name}${prochain ? `. Ensuite, ${prochain.client_name} à ${prochain.appointment_time.slice(0, 5)}.` : '. C’est le dernier rendez-vous de la journée.'}`;
  else if (prochain) resume = `Prochaine cliente : ${prochain.client_name} à ${prochain.appointment_time.slice(0, 5)}.`;
  else resume = 'Tous les rendez-vous du jour sont passés.';

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl text-[#2A241C] first-letter:uppercase">{titreJour}</h2>
          <p className="text-base text-[#6E6455] mt-1">{loading ? 'Chargement…' : resume}</p>
        </div>
      </header>

      {/* Chiffres du jour */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Tuile icone={CalendarClock} label="Rendez-vous aujourd'hui" valeur={String(jour.length)} />
        <Tuile icone={Wallet} label="Chiffre d'affaires prévu" valeur={euros(caJour)} />
        <Tuile
          icone={Hourglass}
          label="À confirmer"
          valeur={String(aConfirmer.length)}
          alerte={aConfirmer.length > 0}
        />
        <Tuile icone={CalendarDays} label="Rendez-vous demain" valeur={String(demainListe.length)} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        {/* Déroulé de la journée */}
        <div className="xl:col-span-2 bg-white rounded-2xl border border-[#DDCCB2]">
          <div className="px-5 py-4 border-b border-[#EFE7D2] flex items-center justify-between gap-3">
            <h3 className="font-serif text-lg text-[#2A241C]">Déroulé de la journée</h3>
            <button
              onClick={onNouveauRdv}
              className="h-10 px-4 rounded-full border border-[#DDCCB2] text-sm text-[#2A241C] hover:bg-[#EFE7D2] inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Ajouter
            </button>
          </div>
          {jour.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-[#6E6455]">La journée est libre.</p>
              <button
                onClick={onNouveauRdv}
                className="mt-4 h-11 px-5 rounded-full bg-[#7F6129] text-white text-sm font-medium hover:bg-[#6B5022] inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Créer un rendez-vous
              </button>
            </div>
          ) : (
            <ol className="divide-y divide-[#EFE7D2]">
              {jour.map((r) => {
                const debut = toMinutes(r.appointment_time);
                const fini = debut + (r.duration_min || 60) <= minute;
                const actuel = enCours?.id === r.id;
                return (
                  <li key={r.id}>
                    <button
                      onClick={() => ouvrir(r)}
                      className={`w-full text-left px-5 py-4 flex items-center gap-4 hover:bg-[#FBF7EF] transition-colors ${
                        actuel ? 'bg-[#F6F0DF]' : ''
                      } ${fini && !actuel ? 'opacity-60' : ''}`}
                    >
                      <span className="w-16 shrink-0 font-serif text-xl text-[#2A241C] tabular-nums">
                        {r.appointment_time.slice(0, 5)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="font-semibold text-[#2A241C] truncate">{r.client_name}</span>
                          {actuel && (
                            <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-[#C0392B]">
                              <Clock className="w-3.5 h-3.5" /> en cours
                            </span>
                          )}
                        </span>
                        <span className="block text-sm text-[#6E6455] truncate">
                          {r.services.map((s) => s.name).join(' + ')} · {formatDuree(r.duration_min || 60)}
                        </span>
                      </span>
                      <span className={`shrink-0 text-xs px-2 py-0.5 rounded-full border ${STATUS_STYLE[r.status].bg} ${STATUS_STYLE[r.status].text} ${STATUS_STYLE[r.status].border}`}>
                        {STATUS_LABEL[r.status]}
                      </span>
                      <span className="shrink-0 w-16 text-right font-semibold text-[#2A241C] tabular-nums">
                        {Number(r.total_price).toFixed(0)} €
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div className="space-y-6">
          {/* À confirmer */}
          <div className="bg-white rounded-2xl border border-[#DDCCB2]">
            <div className="px-5 py-4 border-b border-[#EFE7D2]">
              <h3 className="font-serif text-lg text-[#2A241C]">À confirmer</h3>
            </div>
            {aConfirmer.length === 0 ? (
              <p className="px-5 py-6 text-sm text-[#6E6455]">Rien en attente. Tout est confirmé.</p>
            ) : (
              <ul className="divide-y divide-[#EFE7D2]">
                {aConfirmer.slice(0, 8).map((r) => (
                  <li key={r.id} className="px-5 py-3 flex items-center gap-3">
                    <button onClick={() => ouvrir(r)} className="min-w-0 flex-1 text-left">
                      <span className="block font-medium text-[#2A241C] truncate">{r.client_name}</span>
                      <span className="block text-sm text-[#6B6152]">
                        {r.appointment_date === auj ? "Aujourd'hui" : formatDateFr(r.appointment_date)} à {r.appointment_time.slice(0, 5)}
                      </span>
                    </button>
                    <button
                      onClick={() => confirmer(r)}
                      disabled={confirmation === r.id}
                      className="shrink-0 h-9 px-3 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800 inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {confirmation === r.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                      Confirmer
                    </button>
                  </li>
                ))}
                {aConfirmer.length > 8 && (
                  <li className="px-5 py-3 text-sm text-[#6B6152]">
                    Et {aConfirmer.length - 8} autre{aConfirmer.length - 8 > 1 ? 's' : ''}, dans l'onglet Réservations.
                  </li>
                )}
              </ul>
            )}
          </div>

          {/* Demain */}
          <div className="bg-white rounded-2xl border border-[#DDCCB2]">
            <div className="px-5 py-4 border-b border-[#EFE7D2]">
              <h3 className="font-serif text-lg text-[#2A241C]">Demain</h3>
            </div>
            {demainListe.length === 0 ? (
              <p className="px-5 py-6 text-sm text-[#6E6455]">Aucun rendez-vous prévu.</p>
            ) : (
              <ul className="divide-y divide-[#EFE7D2]">
                {demainListe.map((r) => (
                  <li key={r.id}>
                    <button onClick={() => ouvrir(r)} className="w-full text-left px-5 py-3 flex items-center gap-3 hover:bg-[#FBF7EF]">
                      <span className="w-12 shrink-0 font-semibold text-[#2A241C] tabular-nums">{r.appointment_time.slice(0, 5)}</span>
                      <span className="min-w-0 flex-1 truncate text-[#2A241C]">{r.client_name}</span>
                      {r.status === 'pending' && <span className="shrink-0 text-xs text-amber-800">en attente</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function Tuile({
  icone: Icone, label, valeur, alerte = false,
}: {
  icone: typeof Wallet;
  label: string;
  valeur: string;
  alerte?: boolean;
}) {
  return (
    <div className={`rounded-2xl border p-4 ${alerte ? 'bg-amber-50 border-amber-300' : 'bg-white border-[#DDCCB2]'}`}>
      <div className="flex items-center gap-2 text-sm text-[#6E6455]">
        <Icone className={`w-4 h-4 ${alerte ? 'text-amber-800' : 'text-[#7F6129]'}`} />
        {label}
      </div>
      <p className={`mt-2 font-serif text-3xl tabular-nums ${alerte ? 'text-amber-900' : 'text-[#2A241C]'}`}>{valeur}</p>
    </div>
  );
}
