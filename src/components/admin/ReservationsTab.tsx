import { useEffect, useMemo, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Search, Download, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, X, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { bulkUpdateReservationStatus } from '@/lib/admin.functions';
import {
  AdminReservation, ReservationStatus, STATUS_LABEL, SOURCE_LABEL, SOURCE_STYLE, STATUS_STYLE,
  formatDateFr, isoDate,
} from './types';

interface Props {
  reservations: AdminReservation[];
  loading: boolean;
  onChange: () => void;
}

type Periode = 'tout' | 'avenir' | 'aujourdhui' | '7j' | 'mois' | '30j' | 'perso';
type Tri = 'date' | 'client' | 'montant' | 'statut';

const PERIODES: { key: Periode; label: string }[] = [
  { key: 'tout', label: 'Toutes les dates' },
  { key: 'avenir', label: 'À venir' },
  { key: 'aujourdhui', label: "Aujourd'hui" },
  { key: '7j', label: '7 prochains jours' },
  { key: 'mois', label: 'Ce mois-ci' },
  { key: '30j', label: '30 derniers jours' },
  { key: 'perso', label: 'Période…' },
];

const PAR_PAGE = 25;

const decaler = (iso: string, jours: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + jours);
  return isoDate(d);
};

/** Bornes incluses [du, au] d'une période ; null = sans borne. */
function bornes(p: Periode, du: string, au: string): [string | null, string | null] {
  const auj = isoDate(new Date());
  switch (p) {
    case 'avenir': return [auj, null];
    case 'aujourdhui': return [auj, auj];
    case '7j': return [auj, decaler(auj, 6)];
    case 'mois': {
      const d = new Date();
      return [isoDate(new Date(d.getFullYear(), d.getMonth(), 1)), isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
    }
    case '30j': return [decaler(auj, -29), auj];
    case 'perso': return [du || null, au || null];
    default: return [null, null];
  }
}

const ORDRE_STATUT: Record<ReservationStatus, number> = { pending: 0, confirmed: 1, done: 2, no_show: 3, cancelled: 4 };

const ACTIONS_GROUPEES: { status: ReservationStatus; label: string; style: string }[] = [
  { status: 'confirmed', label: 'Confirmer', style: 'bg-emerald-700 text-white hover:bg-emerald-800' },
  { status: 'done', label: 'Terminée', style: 'bg-[#2A241C] text-white hover:bg-[#3A2F26]' },
  { status: 'no_show', label: 'Absente', style: 'bg-white text-rose-900 border border-rose-300 hover:bg-rose-50' },
  { status: 'cancelled', label: 'Annuler', style: 'bg-white text-red-800 border border-red-300 hover:bg-red-50' },
];

function exporterCsv(lignes: AdminReservation[]) {
  const cellule = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const entete = ['Référence', 'Date', 'Heure', 'Cliente', 'Téléphone', 'Email', 'Prestations', 'Montant (€)', 'Statut', 'Paiement', 'Source'];
  const corps = lignes.map((r) => [
    r.reference, r.appointment_date, r.appointment_time.slice(0, 5), r.client_name, r.client_phone, r.client_email,
    r.services.map((s) => s.name).join(' + '), Number(r.total_price).toFixed(2).replace('.', ','),
    STATUS_LABEL[r.status], r.payment_status === 'paid' ? 'Payé' : 'Non payé', SOURCE_LABEL[r.source],
  ].map(cellule).join(';'));
  // BOM + point-virgule : Excel en français ouvre le fichier sans réglage.
  const blob = new Blob(['﻿' + [entete.map(cellule).join(';'), ...corps].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `reservations-${isoDate(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const ouvrir = (r: AdminReservation) =>
  window.dispatchEvent(new CustomEvent('admin:open-reservation', { detail: r }));

export function ReservationsTab({ reservations, loading, onChange }: Props) {
  const changerStatuts = useServerFn(bulkUpdateReservationStatus);

  const [filter, setFilter] = useState<'all' | ReservationStatus>('all');
  const [query, setQuery] = useState('');
  const [periode, setPeriode] = useState<Periode>('tout');
  const [du, setDu] = useState('');
  const [au, setAu] = useState('');
  const [tri, setTri] = useState<{ cle: Tri; sens: 'asc' | 'desc' }>({ cle: 'date', sens: 'desc' });
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [occupe, setOccupe] = useState(false);

  // Période d'abord : les compteurs des statuts portent sur elle.
  const dansPeriode = useMemo(() => {
    const [debut, fin] = bornes(periode, du, au);
    const q = query.trim().toLowerCase();
    return reservations.filter((r) => {
      if (debut && r.appointment_date < debut) return false;
      if (fin && r.appointment_date > fin) return false;
      if (q) {
        return (
          r.client_name.toLowerCase().includes(q) ||
          r.client_email.toLowerCase().includes(q) ||
          r.client_phone.toLowerCase().includes(q) ||
          r.reference.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [reservations, periode, du, au, query]);

  const counts = useMemo(() => {
    const c = { all: dansPeriode.length, pending: 0, confirmed: 0, done: 0, cancelled: 0, no_show: 0 };
    for (const r of dansPeriode) c[r.status]++;
    return c;
  }, [dansPeriode]);

  const filtered = useMemo(() => {
    const l = filter === 'all' ? [...dansPeriode] : dansPeriode.filter((r) => r.status === filter);
    const k = tri.sens === 'asc' ? 1 : -1;
    l.sort((a, b) => {
      let d = 0;
      if (tri.cle === 'date') d = `${a.appointment_date} ${a.appointment_time}`.localeCompare(`${b.appointment_date} ${b.appointment_time}`);
      else if (tri.cle === 'client') d = a.client_name.localeCompare(b.client_name, 'fr');
      else if (tri.cle === 'montant') d = Number(a.total_price) - Number(b.total_price);
      else d = ORDRE_STATUT[a.status] - ORDRE_STATUT[b.status];
      return d * k;
    });
    return l;
  }, [dansPeriode, filter, tri]);

  const nbPages = Math.max(1, Math.ceil(filtered.length / PAR_PAGE));
  const pageCourante = Math.min(page, nbPages);
  const visibles = filtered.slice((pageCourante - 1) * PAR_PAGE, pageCourante * PAR_PAGE);

  // Un nouveau filtre ramène en page 1 et vide la sélection.
  useEffect(() => {
    setPage(1);
    setSelection(new Set());
  }, [filter, query, periode, du, au]);

  // Les réservations sorties de la liste quittent la sélection.
  useEffect(() => {
    setSelection((s) => {
      const ids = new Set(filtered.map((r) => r.id));
      const garde = [...s].filter((id) => ids.has(id));
      return garde.length === s.size ? s : new Set(garde);
    });
  }, [filtered]);

  const choisirPeriode = (p: Periode) => {
    setPeriode(p);
    // À venir : le plus proche d'abord. Passé ou tout : le plus récent d'abord.
    setTri({ cle: 'date', sens: p === 'avenir' || p === 'aujourdhui' || p === '7j' ? 'asc' : 'desc' });
  };

  const trier = (cle: Tri) =>
    setTri((t) => (t.cle === cle ? { cle, sens: t.sens === 'asc' ? 'desc' : 'asc' } : { cle, sens: cle === 'montant' || cle === 'date' ? 'desc' : 'asc' }));

  const basculer = (id: string) =>
    setSelection((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  const toutePageCochee = visibles.length > 0 && visibles.every((r) => selection.has(r.id));
  const basculerPage = () =>
    setSelection((s) => {
      const n = new Set(s);
      if (toutePageCochee) visibles.forEach((r) => n.delete(r.id));
      else visibles.forEach((r) => n.add(r.id));
      return n;
    });

  const appliquer = async (status: ReservationStatus) => {
    const ids = [...selection];
    if (status === 'cancelled' && !window.confirm(`Annuler ${ids.length} réservation${ids.length > 1 ? 's' : ''} ?`)) return;
    setOccupe(true);
    try {
      const r = await changerStatuts({ data: { ids, status } });
      toast.success(`${r.count} réservation${r.count > 1 ? 's' : ''} : ${STATUS_LABEL[status].toLowerCase()}`);
      setSelection(new Set());
      onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Modification impossible');
    } finally {
      setOccupe(false);
    }
  };

  return (
    <section>
      {/* Statuts et recherche */}
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between mb-3">
        <div className="flex flex-wrap gap-2">
          {(['all', 'pending', 'confirmed', 'done', 'cancelled', 'no_show'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`h-9 px-3 rounded-full text-xs border transition-colors ${
                filter === f
                  ? 'bg-[#2A241C] text-white border-[#2A241C]'
                  : 'bg-white text-[#2A241C] border-[#DDCCB2] hover:bg-[#EFE7D2]'
              }`}
            >
              {f === 'all' ? 'Toutes' : STATUS_LABEL[f]} ({counts[f]})
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6B6152]" />
          <input
            type="search"
            placeholder="Nom, email, tél., réf."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-10 pl-9 pr-3 rounded-full border border-[#DDCCB2] bg-white text-sm w-full focus:outline-none focus:ring-2 focus:ring-[#B88F4D]"
          />
        </div>
      </div>

      {/* Période et export */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <label className="sr-only" htmlFor="resa-periode">Période</label>
        <select
          id="resa-periode"
          value={periode}
          onChange={(e) => choisirPeriode(e.target.value as Periode)}
          className="h-10 px-3 rounded-full border border-[#DDCCB2] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#B88F4D]"
        >
          {PERIODES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        {periode === 'perso' && (
          <>
            <label className="text-sm text-[#6B6152]" htmlFor="resa-du">du</label>
            <input id="resa-du" type="date" value={du} onChange={(e) => setDu(e.target.value)}
              className="h-10 px-3 rounded-full border border-[#DDCCB2] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#B88F4D]" />
            <label className="text-sm text-[#6B6152]" htmlFor="resa-au">au</label>
            <input id="resa-au" type="date" value={au} onChange={(e) => setAu(e.target.value)}
              className="h-10 px-3 rounded-full border border-[#DDCCB2] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#B88F4D]" />
          </>
        )}
        <span className="text-sm text-[#6B6152]">
          {filtered.length} réservation{filtered.length > 1 ? 's' : ''}
        </span>
        <button
          onClick={() => exporterCsv(filtered)}
          disabled={filtered.length === 0}
          className="ml-auto h-10 px-4 rounded-full border border-[#DDCCB2] bg-white text-sm text-[#2A241C] hover:bg-[#EFE7D2] inline-flex items-center gap-2 disabled:opacity-40"
        >
          <Download className="w-4 h-4" /> Exporter (CSV)
        </button>
      </div>

      {/* Actions groupées */}
      {selection.size > 0 && (
        <div className="sticky top-[81px] z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#2A241C] bg-[#FBF7EF] px-4 py-2.5 shadow-md">
          <span className="text-sm font-semibold text-[#2A241C] mr-2">
            {selection.size} sélectionnée{selection.size > 1 ? 's' : ''}
          </span>
          {ACTIONS_GROUPEES.map((a) => (
            <button
              key={a.status}
              onClick={() => appliquer(a.status)}
              disabled={occupe}
              className={`h-9 px-3 rounded-lg text-sm font-medium disabled:opacity-40 ${a.style}`}
            >
              {a.label}
            </button>
          ))}
          {occupe && <Loader2 className="w-4 h-4 animate-spin text-[#6B6152]" />}
          <button
            onClick={() => setSelection(new Set())}
            className="ml-auto h-9 px-3 rounded-lg text-sm text-[#2A241C] hover:bg-[#EFE7D2] inline-flex items-center gap-1"
          >
            <X className="w-4 h-4" /> Tout désélectionner
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-center py-16 text-[#6E6455]">Chargement…</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-[#6E6455] bg-white/60 rounded-2xl border border-[#DDCCB2]">
          Aucune réservation pour ces filtres.
        </div>
      ) : (
        <>
          {/* Ordinateur : tableau */}
          <div className="hidden lg:block bg-white rounded-2xl border border-[#DDCCB2]">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-[#6B6152] border-b border-[#DDCCB2]">
                  <th className="w-10 pl-4 py-3">
                    <input
                      type="checkbox"
                      checked={toutePageCochee}
                      onChange={basculerPage}
                      aria-label="Sélectionner toute la page"
                      className="w-4 h-4 accent-[#7F6129]"
                    />
                  </th>
                  <Entete label="Date" cle="date" tri={tri} onTrier={trier} />
                  <Entete label="Cliente" cle="client" tri={tri} onTrier={trier} />
                  <th className="py-3 px-3 font-semibold">Prestations</th>
                  <Entete label="Statut" cle="statut" tri={tri} onTrier={trier} />
                  <th className="py-3 px-3 font-semibold">Source</th>
                  <Entete label="Montant" cle="montant" tri={tri} onTrier={trier} droite />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7D2]">
                {visibles.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => ouvrir(r)}
                    className={`cursor-pointer hover:bg-[#FBF7EF] ${selection.has(r.id) ? 'bg-[#F6F0DF]' : ''}`}
                  >
                    <td className="pl-4 py-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selection.has(r.id)}
                        onChange={() => basculer(r.id)}
                        aria-label={`Sélectionner ${r.client_name}`}
                        className="w-4 h-4 accent-[#7F6129]"
                      />
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="font-medium text-[#2A241C]">{formatDateFr(r.appointment_date)}</span>
                      <span className="block text-[#6B6152]">{r.appointment_time.slice(0, 5)}</span>
                    </td>
                    <td className="py-3 px-3 max-w-[220px]">
                      <span className="block font-medium text-[#2A241C] truncate">{r.client_name}</span>
                      <span className="block text-xs text-[#6B6152] truncate">{r.client_phone} · #{r.reference}</span>
                    </td>
                    <td className="py-3 px-3 text-[#6E6455] max-w-[260px] truncate">
                      {r.services.map((s) => s.name).join(' + ')}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className={`inline-block text-xs px-2 py-0.5 rounded-full border ${STATUS_STYLE[r.status].bg} ${STATUS_STYLE[r.status].text} ${STATUS_STYLE[r.status].border}`}>
                        {STATUS_LABEL[r.status]}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className={`inline-block text-xs px-2 py-0.5 rounded-full border ${SOURCE_STYLE[r.source]}`}>
                        {SOURCE_LABEL[r.source]}
                      </span>
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <span className="font-semibold text-[#2A241C]">{Number(r.total_price).toFixed(0)} €</span>
                      <span className={`block text-xs ${r.payment_status === 'paid' ? 'text-emerald-800' : 'text-[#6B6152]'}`}>
                        {r.payment_status === 'paid' ? 'Payé' : 'Non payé'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Tablette et mobile : cartes */}
          <ul className="lg:hidden space-y-3">
            {visibles.map((r) => (
              <li key={r.id} className="relative">
                <input
                  type="checkbox"
                  checked={selection.has(r.id)}
                  onChange={() => basculer(r.id)}
                  aria-label={`Sélectionner ${r.client_name}`}
                  className="absolute left-4 top-5 z-10 w-5 h-5 accent-[#7F6129]"
                />
                <button
                  onClick={() => ouvrir(r)}
                  className={`w-full text-left bg-white rounded-2xl border transition-colors py-4 pr-4 pl-12 sm:py-5 sm:pr-5 shadow-sm ${
                    selection.has(r.id) ? 'border-[#7F6129]' : 'border-[#DDCCB2] hover:border-[#B88F4D]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className={`inline-block text-xs px-2 py-0.5 rounded-full border ${STATUS_STYLE[r.status].bg} ${STATUS_STYLE[r.status].text} ${STATUS_STYLE[r.status].border}`}>
                          {STATUS_LABEL[r.status]}
                        </span>
                        <span className={`inline-block text-xs px-2 py-0.5 rounded-full border ${SOURCE_STYLE[r.source]}`}>
                          {SOURCE_LABEL[r.source]}
                        </span>
                        {r.payment_status === 'paid' && (
                          <span className="inline-block text-xs px-2 py-0.5 rounded-full border bg-emerald-50 text-emerald-800 border-emerald-200">
                            Payé
                          </span>
                        )}
                        <span className="text-xs text-[#6B6152]">#{r.reference}</span>
                      </div>
                      <p className="font-serif text-lg text-[#2A241C] truncate">{r.client_name}</p>
                      <p className="text-sm text-[#6E6455] truncate">{r.services.map((s) => s.name).join(' + ')}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm text-[#2A241C] font-semibold">{formatDateFr(r.appointment_date)}</p>
                      <p className="text-sm text-[#6E6455]">{r.appointment_time.slice(0, 5)}</p>
                      <p className="text-base font-semibold text-[#7F6129] mt-1">{Number(r.total_price).toFixed(0)} €</p>
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>

          {/* Pages */}
          {nbPages > 1 && (
            <nav className="mt-4 flex items-center justify-center gap-2" aria-label="Pages">
              <button
                onClick={() => setPage(pageCourante - 1)}
                disabled={pageCourante === 1}
                aria-label="Page précédente"
                className="h-10 w-10 rounded-full border border-[#DDCCB2] bg-white inline-flex items-center justify-center hover:bg-[#EFE7D2] disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm text-[#2A241C] px-2">
                Page {pageCourante} sur {nbPages}
              </span>
              <button
                onClick={() => setPage(pageCourante + 1)}
                disabled={pageCourante === nbPages}
                aria-label="Page suivante"
                className="h-10 w-10 rounded-full border border-[#DDCCB2] bg-white inline-flex items-center justify-center hover:bg-[#EFE7D2] disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

function Entete({
  label, cle, tri, onTrier, droite = false,
}: {
  label: string;
  cle: Tri;
  tri: { cle: Tri; sens: 'asc' | 'desc' };
  onTrier: (c: Tri) => void;
  droite?: boolean;
}) {
  const actif = tri.cle === cle;
  const Icone = actif && tri.sens === 'asc' ? ChevronUp : ChevronDown;
  return (
    <th
      className={`py-3 font-semibold ${droite ? 'pl-3 pr-4 text-right' : 'px-3'}`}
      aria-sort={actif ? (tri.sens === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        onClick={() => onTrier(cle)}
        className={`inline-flex items-center gap-1 uppercase tracking-wider hover:text-[#2A241C] ${actif ? 'text-[#2A241C]' : ''}`}
      >
        {label}
        <Icone className={`w-3.5 h-3.5 ${actif ? '' : 'opacity-30'}`} />
      </button>
    </th>
  );
}
