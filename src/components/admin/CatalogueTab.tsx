import { useCallback, useEffect, useMemo, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Search, Loader2, Tag, Percent, ChevronDown, Check, X, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  listCatalogueAdmin, createService, updateService, setServicePromo,
  createUpsell, updateUpsell, deleteUpsell,
} from '@/lib/admin.functions';
import { formatDuree, formatJour, prixEffectif } from '@/lib/catalogue';

interface ServiceRow {
  id: string;
  name: string;
  category: string;
  description: string;
  price: number;
  duration_min: number;
  duration_label: string;
  price_on_quote: boolean;
  price_note: string | null;
  active: boolean;
  promo_price: number | null;
  promo_start: string | null;
  promo_end: string | null;
}

interface UpsellRow {
  id: string;
  service_id: string;
  name: string;
  price: number;
  active: boolean;
}

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const dansUnMois = () => {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d.toISOString().slice(0, 10);
};

export function CatalogueTab() {
  const charger = useServerFn(listCatalogueAdmin);
  const enregistrer = useServerFn(updateService);
  const promotionner = useServerFn(setServicePromo);
  const majFinition = useServerFn(updateUpsell);
  const creer = useServerFn(createService);
  const actionsFinition: ActionsFinition = {
    creer: useServerFn(createUpsell),
    maj: majFinition,
    supprimer: useServerFn(deleteUpsell),
  };

  const [services, setServices] = useState<ServiceRow[]>([]);
  const [upsells, setUpsells] = useState<UpsellRow[]>([]);
  const [chargement, setChargement] = useState(true);
  const [recherche, setRecherche] = useState('');
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [creation, setCreation] = useState(false);

  const load = useCallback(async () => {
    setChargement(true);
    try {
      const r = await charger();
      setServices(r.services as unknown as ServiceRow[]);
      setUpsells(r.upsells as unknown as UpsellRow[]);
    } catch (e) {
      toast.error('Chargement du catalogue impossible');
      console.error(e);
    } finally {
      setChargement(false);
    }
  }, [charger]);

  useEffect(() => { load(); }, [load]);

  const filtres = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    if (!q) return services;
    return services.filter(
      (s) => s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q),
    );
  }, [services, recherche]);

  const parCategorie = useMemo(() => {
    const m = new Map<string, ServiceRow[]>();
    for (const s of filtres) {
      const l = m.get(s.category) ?? [];
      l.push(s);
      m.set(s.category, l);
    }
    return [...m.entries()];
  }, [filtres]);

  const nbPromos = services.filter((s) => prixEffectif(s).enPromo).length;
  const categories = useMemo(() => [...new Set(services.map((s) => s.category))], [services]);

  const creerPrestation = async (v: ValeursPrestation) => {
    const r = await creer({ data: v });
    toast.success(`${v.name} ajoutée au catalogue`);
    setCreation(false);
    setRecherche('');
    await load();
    setOuvert(r.id);
  };

  return (
    <section className="space-y-4">
      {/* Barre d'outils */}
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-lg text-[#2A241C]">Prestations et tarifs</h2>
          <p className="text-xs text-[#6E6455]">
            {services.length} prestations · {nbPromos > 0 ? `${nbPromos} promotion${nbPromos > 1 ? 's' : ''} en cours` : 'aucune promotion en cours'}
          </p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
        <div className="relative flex-1 sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8B7F6E]" />
          <input
            type="search"
            placeholder="Chercher une prestation"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            className="h-11 pl-9 pr-3 rounded-full border border-[#DDCCB2] bg-white text-sm w-full focus:outline-none focus:ring-2 focus:ring-[#B88F4D]"
          />
        </div>
        <button
          onClick={() => setCreation(true)}
          disabled={creation}
          className="h-11 px-4 rounded-full bg-[#2A241C] text-white text-sm font-medium inline-flex items-center gap-2 shrink-0 disabled:opacity-40"
        >
          <Plus className="w-4 h-4" /> Nouvelle prestation
        </button>
        </div>
      </div>

      {creation && (
        <div className="bg-white rounded-2xl border-2 border-[#B88F4D] p-5">
          <h3 className="font-serif text-base text-[#2A241C] mb-1">Nouvelle prestation</h3>
          <p className="text-xs text-[#6E6455] mb-4">
            Elle sera proposée à la réservation dès son enregistrement, sauf si vous décochez « Visible sur le site ».
            Les finitions et promotions s'ajoutent ensuite, depuis sa fiche.
          </p>
          <FormulairePrestation
            initiales={VIDE}
            categories={categories}
            libelle="Créer la prestation"
            avecVisibilite
            onValider={creerPrestation}
            onAnnuler={() => setCreation(false)}
          />
        </div>
      )}

      <div className="rounded-xl border border-[#DDCCB2] bg-[#FBF7EF] px-4 py-3 text-xs text-[#6E6455]">
        Un tarif modifié ici s'applique immédiatement sur le site et dans les rendez-vous à venir.
        <strong className="text-[#2A241C]"> Les réservations déjà enregistrées gardent le prix pratiqué le jour où elles ont été prises.</strong>
      </div>

      {chargement && (
        <div className="flex items-center gap-2 text-sm text-[#6E6455]">
          <Loader2 className="w-4 h-4 animate-spin" /> Chargement…
        </div>
      )}

      {parCategorie.map(([categorie, liste]) => (
        <div key={categorie} className="bg-white rounded-2xl border border-[#DDCCB2] overflow-hidden">
          <header className="px-5 py-3 border-b border-[#EFE7D2] bg-[#FBF7EF] flex items-center gap-2">
            <Tag className="w-4 h-4 text-[#B88F4D]" />
            <h3 className="font-serif text-base text-[#2A241C]">{categorie}</h3>
            <span className="ml-auto text-[11px] text-[#8B7F6E]">{liste.length}</span>
          </header>
          <ul className="divide-y divide-[#EFE7D2]">
            {liste.map((s) => (
              <LignePrestation
                key={s.id}
                service={s}
                finitions={upsells.filter((u) => u.service_id === s.id)}
                ouvert={ouvert === s.id}
                onToggle={() => setOuvert(ouvert === s.id ? null : s.id)}
                categories={categories}
                onEnregistre={enregistrer}
                onPromo={promotionner}
                onFinition={actionsFinition}
                onRecharger={load}
              />
            ))}
          </ul>
        </div>
      ))}

      {!chargement && filtres.length === 0 && (
        <div className="text-center py-16 text-[#6E6455] bg-white/60 rounded-2xl border border-[#DDCCB2]">
          Aucune prestation ne correspond à cette recherche.
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- ligne

interface LigneProps {
  service: ServiceRow;
  finitions: UpsellRow[];
  ouvert: boolean;
  categories: string[];
  onToggle: () => void;
  onEnregistre: ReturnType<typeof useServerFn<typeof updateService>>;
  onPromo: ReturnType<typeof useServerFn<typeof setServicePromo>>;
  onFinition: ActionsFinition;
  onRecharger: () => void;
}

function LignePrestation({
  service, finitions, ouvert, categories, onToggle, onEnregistre, onPromo, onFinition, onRecharger,
}: LigneProps) {
  const [promoPrix, setPromoPrix] = useState(service.promo_price !== null ? String(service.promo_price) : '');
  const [promoDebut, setPromoDebut] = useState(service.promo_start ?? aujourdhui());
  const [promoFin, setPromoFin] = useState(service.promo_end ?? dansUnMois());
  const [promoEnCours, setPromoEnCours] = useState(false);

  useEffect(() => {
    setPromoPrix(service.promo_price !== null ? String(service.promo_price) : '');
    setPromoDebut(service.promo_start ?? aujourdhui());
    setPromoFin(service.promo_end ?? dansUnMois());
  }, [service]);

  const etat = prixEffectif(service);

  const sauver = async (v: ValeursPrestation) => {
    // Seuls les champs changés partent : un tarif inchangé ne doit pas buter
    // sur la promotion en cours.
    const { active: _visible, ...champs } = v;
    const patch = Object.fromEntries(
      Object.entries(champs).filter(([k, val]) => val !== service[k as keyof ServiceRow]),
    ) as Partial<ValeursPrestation>;
    if (Object.keys(patch).length === 0) return;
    await onEnregistre({ data: { id: service.id, ...patch } });
    toast.success(`${v.name} mise à jour`);
    onRecharger();
  };

  const basculerActif = async () => {
    try {
      await onEnregistre({ data: { id: service.id, active: !service.active } });
      toast.success(service.active ? 'Prestation masquée du site' : 'Prestation remise en ligne');
      onRecharger();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Modification impossible');
    }
  };

  const poserPromo = async () => {
    setPromoEnCours(true);
    try {
      await onPromo({
        data: {
          id: service.id,
          promo_price: Number(promoPrix),
          promo_start: promoDebut,
          promo_end: promoFin,
        },
      });
      toast.success('Promotion enregistrée');
      onRecharger();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Promotion refusée');
    } finally {
      setPromoEnCours(false);
    }
  };

  const retirerPromo = async () => {
    setPromoEnCours(true);
    try {
      await onPromo({ data: { id: service.id, promo_price: null, promo_start: null, promo_end: null } });
      toast.success('Promotion retirée');
      onRecharger();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Retrait impossible');
    } finally {
      setPromoEnCours(false);
    }
  };

  return (
    <li className={service.active ? '' : 'bg-[#FAF8F4]'}>
      {/* Résumé cliquable */}
      <button
        onClick={onToggle}
        className="w-full text-left px-5 py-3.5 flex items-center gap-3 hover:bg-[#FBF7EF] transition-colors min-h-[56px]"
      >
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-medium truncate ${service.active ? 'text-[#2A241C]' : 'text-[#8B7F6E] line-through'}`}>
            {service.name}
          </p>
          <p className="text-[11px] text-[#8B7F6E]">
            {formatDuree(service.duration_min)}
            {service.price_on_quote && ' · sur devis'}
            {!service.active && ' · masquée du site'}
          </p>
        </div>

        <div className="text-right shrink-0">
          {etat.enPromo ? (
            <>
              <span className="text-[11px] text-[#8B7F6E] line-through block leading-none">{etat.prixBarre} €</span>
              <span className="text-sm font-bold text-[#9E2B25]">{etat.prix} €</span>
            </>
          ) : (
            <span className="text-sm font-semibold text-[#B88F4D]">
              {service.price_on_quote ? 'Sur devis' : `${service.price} €`}
            </span>
          )}
        </div>

        {etat.enPromo && (
          <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#9E2B25] px-2 py-0.5 text-[10px] font-bold text-white">
            <Percent className="w-3 h-3" /> promo
          </span>
        )}

        <ChevronDown className={`w-4 h-4 text-[#8B7F6E] shrink-0 transition-transform ${ouvert ? 'rotate-180' : ''}`} />
      </button>

      {/* Édition */}
      {ouvert && (
        <div className="px-5 pb-5 space-y-4 bg-[#FBF7EF] border-t border-[#EFE7D2]">
          <div className="pt-4 flex justify-end">
            <button
              onClick={basculerActif}
              className="h-10 px-4 rounded-lg border border-[#DDCCB2] bg-white text-sm text-[#2A241C] hover:bg-[#EFE7D2]"
            >
              {service.active ? 'Masquer du site' : 'Remettre en ligne'}
            </button>
          </div>

          {/* Fiche */}
          <div className="rounded-xl border border-[#DDCCB2] bg-white p-4">
            <h4 className="text-sm font-semibold text-[#2A241C] mb-3">Fiche de la prestation</h4>
            <FormulairePrestation
              initiales={valeursDe(service)}
              categories={categories}
              libelle="Enregistrer"
              onValider={sauver}
            />
          </div>

          {/* Promotion */}
          <div className="rounded-xl border border-[#DDCCB2] bg-white p-4">
            <div className="flex items-center gap-2 mb-3">
              <Percent className="w-4 h-4 text-[#B88F4D]" />
              <h4 className="text-sm font-semibold text-[#2A241C]">Promotion</h4>
              {etat.enPromo && etat.finPromo && (
                <span className="ml-auto text-[11px] text-[#9E2B25] font-medium">
                  en cours jusqu'au {formatJour(etat.finPromo)}
                </span>
              )}
            </div>

            {service.price_on_quote ? (
              <p className="text-xs text-[#8B7F6E]">
                Prestation sur devis : le tarif est fixé au diagnostic, une promotion n'a pas de sens ici.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="block">
                    <span className="block text-[10px] uppercase tracking-widest text-[#8B7F6E] mb-1">Tarif promo (€)</span>
                    <input
                      type="number" min={0} step={1} inputMode="decimal"
                      value={promoPrix}
                      onChange={(e) => setPromoPrix(e.target.value)}
                      placeholder={String(Math.round(service.price * 0.8))}
                      className="h-11 w-28 px-3 rounded-lg border border-[#DDCCB2] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#B88F4D]"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[10px] uppercase tracking-widest text-[#8B7F6E] mb-1">Du</span>
                    <input
                      type="date" value={promoDebut}
                      onChange={(e) => setPromoDebut(e.target.value)}
                      className="h-11 px-3 rounded-lg border border-[#DDCCB2] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#B88F4D]"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[10px] uppercase tracking-widest text-[#8B7F6E] mb-1">Au</span>
                    <input
                      type="date" value={promoFin}
                      onChange={(e) => setPromoFin(e.target.value)}
                      className="h-11 px-3 rounded-lg border border-[#DDCCB2] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#B88F4D]"
                    />
                  </label>
                  <button
                    onClick={poserPromo}
                    disabled={promoEnCours || !promoPrix || Number(promoPrix) >= service.price}
                    className="h-11 px-4 rounded-lg bg-[#9E2B25] text-white text-sm font-medium disabled:opacity-40 inline-flex items-center gap-2"
                  >
                    {promoEnCours ? <Loader2 className="w-4 h-4 animate-spin" /> : <Percent className="w-4 h-4" />}
                    Appliquer
                  </button>
                  {service.promo_price !== null && (
                    <button
                      onClick={retirerPromo}
                      disabled={promoEnCours}
                      className="h-11 px-4 rounded-lg border border-[#DDCCB2] bg-white text-sm text-[#2A241C] hover:bg-[#EFE7D2] inline-flex items-center gap-2"
                    >
                      <X className="w-4 h-4" /> Retirer
                    </button>
                  )}
                </div>
                <p className="mt-2 text-[11px] text-[#8B7F6E]">
                  La date de fin est obligatoire : la promotion s'arrête toute seule, sans risque de l'oublier.
                  {promoPrix && Number(promoPrix) >= service.price && (
                    <span className="block text-[#9E2B25] font-medium mt-1">
                      Le tarif promo doit être inférieur à {service.price} €.
                    </span>
                  )}
                </p>
              </>
            )}
          </div>

          {/* Finitions */}
          <BlocFinitions
            serviceId={service.id}
            finitions={finitions}
            actions={onFinition}
            onRecharger={onRecharger}
          />
        </div>
      )}
    </li>
  );
}


// ---------------------------------------------------------------- formulaire

export interface ValeursPrestation {
  name: string;
  category: string;
  description: string;
  price: number;
  duration_min: number;
  price_on_quote: boolean;
  price_note: string | null;
  active: boolean;
}

const VIDE: ValeursPrestation = {
  name: '', category: '', description: '', price: 0, duration_min: 60,
  price_on_quote: false, price_note: null, active: true,
};

function valeursDe(s: ServiceRow): ValeursPrestation {
  return {
    name: s.name,
    category: s.category,
    description: s.description,
    price: Number(s.price),
    duration_min: s.duration_min,
    price_on_quote: s.price_on_quote,
    price_note: s.price_note,
    active: s.active,
  };
}

const champ =
  'h-11 w-full px-3 rounded-lg border border-[#DDCCB2] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#B88F4D]';
const etiquette = 'block text-[10px] uppercase tracking-widest text-[#8B7F6E] mb-1';

function FormulairePrestation({
  initiales, categories, libelle, avecVisibilite = false, onValider, onAnnuler,
}: {
  initiales: ValeursPrestation;
  categories: string[];
  libelle: string;
  avecVisibilite?: boolean;
  onValider: (v: ValeursPrestation) => Promise<void>;
  onAnnuler?: () => void;
}) {
  const [nom, setNom] = useState(initiales.name);
  const [categorie, setCategorie] = useState(initiales.category);
  const [description, setDescription] = useState(initiales.description);
  const [prix, setPrix] = useState(String(initiales.price));
  const [duree, setDuree] = useState(String(initiales.duration_min));
  const [surDevis, setSurDevis] = useState(initiales.price_on_quote);
  const [note, setNote] = useState(initiales.price_note ?? '');
  const [visible, setVisible] = useState(initiales.active);
  const [occupe, setOccupe] = useState(false);

  // Rechargement après enregistrement : le formulaire reprend les valeurs en base.
  useEffect(() => {
    setNom(initiales.name);
    setCategorie(initiales.category);
    setDescription(initiales.description);
    setPrix(String(initiales.price));
    setDuree(String(initiales.duration_min));
    setSurDevis(initiales.price_on_quote);
    setNote(initiales.price_note ?? '');
    setVisible(initiales.active);
  }, [initiales]);

  const valeurs: ValeursPrestation = {
    name: nom.trim(),
    category: categorie.trim(),
    description: description.trim(),
    price: surDevis ? 0 : Number(prix),
    duration_min: Number(duree),
    price_on_quote: surDevis,
    price_note: note.trim() || null,
    active: visible,
  };

  const erreur =
    !valeurs.name ? 'Le nom est obligatoire.'
      : !valeurs.category ? 'Choisissez ou saisissez une catégorie.'
        : !surDevis && (prix.trim() === '' || !Number.isFinite(valeurs.price) || valeurs.price < 0) ? 'Le tarif doit être un montant positif.'
          : !Number.isInteger(valeurs.duration_min) || valeurs.duration_min < 5 || valeurs.duration_min > 1440 ? 'La durée doit être comprise entre 5 et 1440 minutes.'
            : null;

  const modifie = (Object.keys(valeurs) as (keyof ValeursPrestation)[]).some((k) => {
    if (k === 'price' && surDevis) return !initiales.price_on_quote;
    return valeurs[k] !== initiales[k];
  });

  const valider = async () => {
    if (erreur) return;
    setOccupe(true);
    try {
      await onValider(valeurs);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Enregistrement impossible');
    } finally {
      setOccupe(false);
    }
  };

  const idListe = `categories-${useMemo(() => Math.random().toString(36).slice(2), [])}`;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={etiquette}>Nom</span>
          <input value={nom} onChange={(e) => setNom(e.target.value)} maxLength={200} className={champ} placeholder="Soin éclat express" />
        </label>
        <label className="block">
          <span className={etiquette}>Catégorie</span>
          <input
            value={categorie}
            onChange={(e) => setCategorie(e.target.value)}
            list={idListe}
            maxLength={80}
            className={champ}
            placeholder="Choisir ou créer une catégorie"
          />
          <datalist id={idListe}>
            {categories.map((c) => <option key={c} value={c} />)}
          </datalist>
        </label>
      </div>

      <label className="block">
        <span className={etiquette}>Description</span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={1000}
          rows={3}
          className="w-full px-3 py-2 rounded-lg border border-[#DDCCB2] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#B88F4D]"
          placeholder="Ce que comprend le soin, en une ou deux phrases."
        />
      </label>

      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className={etiquette}>Tarif (€)</span>
          <input
            type="number" min={0} step={1} inputMode="decimal"
            value={surDevis ? '' : prix}
            disabled={surDevis}
            placeholder={surDevis ? 'Sur devis' : ''}
            onChange={(e) => setPrix(e.target.value)}
            className={`${champ} !w-28 disabled:bg-[#F4EFE6]`}
          />
        </label>
        <label className="block">
          <span className={etiquette}>Durée (min)</span>
          <input
            type="number" min={5} step={5} inputMode="numeric"
            value={duree}
            onChange={(e) => setDuree(e.target.value)}
            className={`${champ} !w-28`}
          />
        </label>
        <label className="h-11 inline-flex items-center gap-2 text-sm text-[#2A241C] cursor-pointer">
          <input type="checkbox" checked={surDevis} onChange={(e) => setSurDevis(e.target.checked)} className="w-4 h-4 accent-[#B88F4D]" />
          Sur devis
        </label>
        {avecVisibilite && (
          <label className="h-11 inline-flex items-center gap-2 text-sm text-[#2A241C] cursor-pointer">
            <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} className="w-4 h-4 accent-[#B88F4D]" />
            Visible sur le site
          </label>
        )}
      </div>

      {surDevis && (
        <p className="text-[11px] text-[#8B7F6E]">
          Aucun montant n'est facturé à la réservation : le tarif est fixé au diagnostic.
          {!initiales.price_on_quote && ' Une promotion en cours sera retirée.'}
        </p>
      )}

      <label className="block">
        <span className={etiquette}>Précision sur le tarif (facultatif)</span>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          className={champ}
          placeholder="Ex. : tarif établi au diagnostic, selon la longueur"
        />
      </label>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          onClick={valider}
          disabled={!!erreur || !modifie || occupe}
          className="h-11 px-4 rounded-lg bg-[#2A241C] text-white text-sm font-medium disabled:opacity-40 inline-flex items-center gap-2"
        >
          {occupe ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
          {libelle}
        </button>
        {onAnnuler && (
          <button
            onClick={onAnnuler}
            className="h-11 px-4 rounded-lg border border-[#DDCCB2] bg-white text-sm text-[#2A241C] hover:bg-[#EFE7D2]"
          >
            Annuler
          </button>
        )}
        {modifie && erreur && <span className="text-xs text-[#9E2B25] font-medium">{erreur}</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- finitions

interface ActionsFinition {
  creer: ReturnType<typeof useServerFn<typeof createUpsell>>;
  maj: ReturnType<typeof useServerFn<typeof updateUpsell>>;
  supprimer: ReturnType<typeof useServerFn<typeof deleteUpsell>>;
}

function BlocFinitions({
  serviceId, finitions, actions, onRecharger,
}: {
  serviceId: string;
  finitions: UpsellRow[];
  actions: ActionsFinition;
  onRecharger: () => void;
}) {
  const [nom, setNom] = useState('');
  const [prix, setPrix] = useState('');
  const [occupe, setOccupe] = useState(false);

  const ajouter = async () => {
    setOccupe(true);
    try {
      await actions.creer({ data: { service_id: serviceId, name: nom.trim(), price: Number(prix), description: '' } });
      toast.success('Finition ajoutée');
      setNom('');
      setPrix('');
      onRecharger();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Ajout impossible');
    } finally {
      setOccupe(false);
    }
  };

  const prixValide = prix.trim() !== '' && Number.isFinite(Number(prix)) && Number(prix) >= 0;

  return (
    <div className="rounded-xl border border-[#DDCCB2] bg-white p-4">
      <h4 className="text-sm font-semibold text-[#2A241C] mb-1">Finitions proposées</h4>
      <p className="text-[11px] text-[#8B7F6E] mb-3">Options que la cliente peut ajouter au moment de réserver.</p>
      {finitions.length > 0 && (
        <ul className="space-y-2 mb-3">
          {finitions.map((f) => (
            <LigneFinition key={f.id} finition={f} actions={actions} onRecharger={onRecharger} />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EFE7D2]">
        <input
          value={nom}
          onChange={(e) => setNom(e.target.value)}
          maxLength={200}
          placeholder="Nouvelle finition"
          className="h-10 flex-1 min-w-[10rem] px-3 rounded-lg border border-[#DDCCB2] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#B88F4D]"
        />
        <input
          type="number" min={0} step={1} inputMode="decimal"
          value={prix}
          onChange={(e) => setPrix(e.target.value)}
          placeholder="Prix"
          className="h-10 w-24 px-2 rounded-lg border border-[#DDCCB2] bg-white text-sm text-right focus:outline-none focus:ring-2 focus:ring-[#B88F4D]"
        />
        <span className="text-sm text-[#8B7F6E]">€</span>
        <button
          onClick={ajouter}
          disabled={occupe || !nom.trim() || !prixValide}
          className="h-10 px-3 rounded-lg bg-[#2A241C] text-white text-xs inline-flex items-center gap-1 disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5" /> Ajouter
        </button>
      </div>
    </div>
  );
}

function LigneFinition({
  finition, actions, onRecharger,
}: {
  finition: UpsellRow;
  actions: ActionsFinition;
  onRecharger: () => void;
}) {
  const [nom, setNom] = useState(finition.name);
  const [prix, setPrix] = useState(String(finition.price));
  const [occupe, setOccupe] = useState(false);
  useEffect(() => {
    setNom(finition.name);
    setPrix(String(finition.price));
  }, [finition]);

  const executer = async (action: () => Promise<unknown>, succes: string) => {
    setOccupe(true);
    try {
      await action();
      toast.success(succes);
      onRecharger();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Modification impossible');
    } finally {
      setOccupe(false);
    }
  };

  const modifie = nom.trim() !== finition.name || Number(prix) !== Number(finition.price);
  const valide = nom.trim() !== '' && prix.trim() !== '' && Number(prix) >= 0;

  return (
    <li className={`flex flex-wrap items-center gap-2 ${finition.active ? '' : 'opacity-60'}`}>
      <input
        value={nom}
        onChange={(e) => setNom(e.target.value)}
        maxLength={200}
        className="h-10 flex-1 min-w-[10rem] px-3 rounded-lg border border-[#DDCCB2] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#B88F4D]"
      />
      <input
        type="number" min={0} step={1} inputMode="decimal"
        value={prix}
        onChange={(e) => setPrix(e.target.value)}
        className="h-10 w-24 px-2 rounded-lg border border-[#DDCCB2] bg-white text-sm text-right focus:outline-none focus:ring-2 focus:ring-[#B88F4D]"
      />
      <span className="text-sm text-[#8B7F6E]">€</span>
      <button
        onClick={() => executer(
          () => actions.maj({ data: { id: finition.id, name: nom.trim(), price: Number(prix) } }),
          'Finition mise à jour',
        )}
        disabled={occupe || !modifie || !valide}
        className="h-10 px-3 rounded-lg bg-[#2A241C] text-white text-xs disabled:opacity-40"
      >
        {occupe ? '…' : 'OK'}
      </button>
      <button
        onClick={() => executer(
          () => actions.maj({ data: { id: finition.id, active: !finition.active } }),
          finition.active ? 'Finition masquée' : 'Finition remise en ligne',
        )}
        disabled={occupe}
        className="h-10 px-3 rounded-lg border border-[#DDCCB2] bg-white text-xs text-[#2A241C] hover:bg-[#EFE7D2]"
      >
        {finition.active ? 'Masquer' : 'Afficher'}
      </button>
      <button
        onClick={() => {
          if (!window.confirm(`Supprimer la finition « ${finition.name} » ? Les réservations passées la conservent.`)) return;
          executer(() => actions.supprimer({ data: { id: finition.id } }), 'Finition supprimée');
        }}
        disabled={occupe}
        aria-label={`Supprimer ${finition.name}`}
        className="h-10 w-10 inline-flex items-center justify-center rounded-lg border border-[#DDCCB2] bg-white text-[#9E2B25] hover:bg-red-50"
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </li>
  );
}
