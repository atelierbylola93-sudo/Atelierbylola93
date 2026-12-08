import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { formatDuree } from './catalogue';
import type { TablesUpdate } from '@/integrations/supabase/types';

// NOTE: pour rester compatible avec le splitter de server functions, chaque
// handler embarque sa propre vérification admin (pas de helper sibling).

// ---------- Réservations : lecture / statut / paiement / suppression ----------

export const listReservations = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: role } = await context.supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', context.userId)
      .eq('role', 'admin')
      .maybeSingle();
    if (!role) throw new Error('Forbidden');
    const { data, error } = await context.supabase
      .from('reservations')
      .select('*')
      .is('deleted_at', null)
      .order('appointment_date', { ascending: false })
      .order('appointment_time', { ascending: false });
    if (error) throw new Error(error.message);
    return { reservations: data ?? [] };
  });

export const updateReservationStatus = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status: 'pending' | 'confirmed' | 'cancelled' | 'done' | 'no_show' }) =>
    z.object({
      id: z.string().uuid(),
      status: z.enum(['pending', 'confirmed', 'cancelled', 'done', 'no_show']),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const { error } = await context.supabase
      .from('reservations')
      .update({ status: data.status })
      .eq('id', data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const updateReservationPayment = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; payment_status: 'unpaid' | 'paid'; payment_method: 'cb' | 'especes' | 'planity' | 'autre' | null }) =>
    z.object({
      id: z.string().uuid(),
      payment_status: z.enum(['unpaid', 'paid']),
      payment_method: z.enum(['cb', 'especes', 'planity', 'autre']).nullable(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const { error } = await context.supabase
      .from('reservations')
      .update({ payment_status: data.payment_status, payment_method: data.payment_method })
      .eq('id', data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteReservation = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    // Corbeille plutot que suppression : la base n'a pas de sauvegarde, un
    // effacement definitif serait irrattrapable. La ligne quitte les ecrans et
    // libere son creneau, mais reste recuperable.
    const { error } = await context.supabase
      .from('reservations')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getMyAdminStatus = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    return { isAdmin: !!data };
  });

// ---------- Horaires hebdomadaires ----------

export const listBusinessHours = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const { data, error } = await context.supabase
      .from('business_hours')
      .select('*')
      .order('weekday', { ascending: true });
    if (error) throw new Error(error.message);
    return { hours: data ?? [] };
  });

export const upsertBusinessHour = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    weekday: number; is_open: boolean; open_time: string; close_time: string;
    break_start?: string | null; break_end?: string | null;
  }) =>
    z.object({
      weekday: z.number().int().min(0).max(6),
      is_open: z.boolean(),
      open_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
      close_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
      break_start: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
      break_end: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
    })
      .refine((v) => v.close_time > v.open_time, { message: 'Heure de fermeture doit être après ouverture' })
      .refine((v) => (v.break_start == null) === (v.break_end == null), { message: 'Renseignez les deux bornes de la pause' })
      .refine((v) => v.break_start == null || v.break_end! > v.break_start, { message: 'Fin de pause après le début' })
      .refine((v) => v.break_start == null || (v.break_start >= v.open_time && v.break_end! <= v.close_time), { message: 'La pause doit tenir dans la journée' })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const pad = (t: string) => (t.length === 5 ? `${t}:00` : t);
    const open = pad(data.open_time);
    const close = pad(data.close_time);
    const bStart = data.break_start ? pad(data.break_start) : null;
    const bEnd = data.break_end ? pad(data.break_end) : null;
    const { error } = await context.supabase
      .from('business_hours')
      .upsert(
        {
          weekday: data.weekday, is_open: data.is_open,
          open_time: open, close_time: close,
          break_start: bStart, break_end: bEnd,
        },
        { onConflict: 'weekday' },
      );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Fermetures exceptionnelles ----------

export const listClosedDates = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const { data, error } = await context.supabase
      .from('closed_dates')
      .select('*')
      .order('date', { ascending: true });
    if (error) throw new Error(error.message);
    return { closed: data ?? [] };
  });

export const addClosedDates = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { start_date: string; end_date?: string | null; reason?: string | null }) =>
    z.object({
      start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      reason: z.string().trim().max(200).nullable().optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const start = new Date(data.start_date + 'T00:00:00Z');
    const end = data.end_date ? new Date(data.end_date + 'T00:00:00Z') : start;
    if (end < start) throw new Error('Plage invalide');
    const rows: { date: string; reason: string | null }[] = [];
    for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
      rows.push({ date: d.toISOString().slice(0, 10), reason: data.reason ?? null });
    }
    const { error } = await context.supabase
      .from('closed_dates')
      .upsert(rows, { onConflict: 'date' });
    if (error) throw new Error(error.message);
    return { ok: true, count: rows.length };
  });

export const deleteClosedDate = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const { error } = await context.supabase.from('closed_dates').delete().eq('id', data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Créneaux bloqués ----------

export const listBlockedSlots = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const { data, error } = await context.supabase
      .from('blocked_slots')
      .select('*')
      .order('date', { ascending: true })
      .order('start_time', { ascending: true });
    if (error) throw new Error(error.message);
    return { blocked: data ?? [] };
  });

export const addBlockedSlot = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { date: string; start_time: string; end_time: string; reason?: string | null }) =>
    z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
      end_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
      reason: z.string().trim().max(200).nullable().optional(),
    }).refine((v) => v.end_time > v.start_time, { message: 'Fin doit être après début' }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const start = data.start_time.length === 5 ? `${data.start_time}:00` : data.start_time;
    const end = data.end_time.length === 5 ? `${data.end_time}:00` : data.end_time;
    const { error } = await context.supabase
      .from('blocked_slots')
      .insert({ date: data.date, start_time: start, end_time: end, reason: data.reason ?? null });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteBlockedSlot = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const { error } = await context.supabase.from('blocked_slots').delete().eq('id', data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Agenda : réservations sur une plage de dates ----------

export const listReservationsRange = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { start_date: string; end_date: string }) =>
    z.object({
      start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const [resvRes, blockedRes, closedRes] = await Promise.all([
      context.supabase
        .from('reservations')
        .select('*')
        .is('deleted_at', null)
        .gte('appointment_date', data.start_date)
        .lte('appointment_date', data.end_date)
        .order('appointment_date', { ascending: true })
        .order('appointment_time', { ascending: true }),
      context.supabase
        .from('blocked_slots')
        .select('*')
        .gte('date', data.start_date)
        .lte('date', data.end_date),
      context.supabase
        .from('closed_dates')
        .select('*')
        .gte('date', data.start_date)
        .lte('date', data.end_date),
    ]);
    if (resvRes.error) throw new Error(resvRes.error.message);
    if (blockedRes.error) throw new Error(blockedRes.error.message);
    if (closedRes.error) throw new Error(closedRes.error.message);
    return {
      reservations: resvRes.data ?? [],
      blocked: blockedRes.data ?? [],
      closed: closedRes.data ?? [],
    };
  });

// ---------- Création manuelle de RDV ----------

const manualReservationSchema = z.object({
  client_name: z.string().trim().min(1).max(120),
  client_phone: z.string().trim().min(6).max(30),
  client_email: z.string().trim().email().max(255).optional().or(z.literal('')),
  client_note: z.string().trim().max(1000).optional().nullable(),
  services: z.array(z.object({
    id: z.string().max(120),
    name: z.string().max(200),
    price: z.number().nonnegative(),
    duration_min: z.number().int().nonnegative().max(1440),
  })).min(1).max(20),
  appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  appointment_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  source: z.enum(['telephone', 'instagram', 'autre', 'site']).default('telephone'),
});

function toMinLocal(t: string): number {
  const [h, m] = t.slice(0, 5).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export const createManualReservation = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => manualReservationSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');

    const duration_min = data.services.reduce((sum, s) => sum + (s.duration_min || 0), 0);
    const total_price = data.services.reduce((sum, s) => sum + Number(s.price || 0), 0);
    const timeHHMMSS = data.appointment_time.length === 5 ? `${data.appointment_time}:00` : data.appointment_time;
    const timeHHMM = timeHHMMSS.slice(0, 5);
    const startMin = toMinLocal(timeHHMM);
    const endMin = startMin + duration_min;

    // --- Anti-conflit côté serveur ---
    const dt = new Date(data.appointment_date + 'T00:00:00Z');
    const weekday = dt.getUTCDay();

    const [hoursRes, closedRes, blockedRes, resvRes] = await Promise.all([
      context.supabase.from('business_hours')
        .select('is_open,open_time,close_time,break_start,break_end').eq('weekday', weekday).maybeSingle(),
      context.supabase.from('closed_dates')
        .select('date').eq('date', data.appointment_date).maybeSingle(),
      context.supabase.from('blocked_slots')
        .select('start_time,end_time').eq('date', data.appointment_date),
      context.supabase.from('reservations')
        .select('appointment_time,duration_min,status')
        .eq('appointment_date', data.appointment_date)
        .is('deleted_at', null)
        .neq('status', 'cancelled'),
    ]);

    if (!hoursRes.data || !hoursRes.data.is_open || closedRes.data) {
      throw new Error('CONFLICT: jour fermé');
    }
    const openMin = toMinLocal(hoursRes.data.open_time as string);
    const closeMin = toMinLocal(hoursRes.data.close_time as string);
    // Seul le depart doit tomber dans les horaires ; la fin peut les depasser.
    if (startMin < openMin || startMin > closeMin) {
      throw new Error('CONFLICT: hors horaires');
    }
    const conflicts: Array<[number, number]> = [];
    // La pause de la journee bloque comme un creneau occupe.
    if (hoursRes.data.break_start && hoursRes.data.break_end) {
      conflicts.push([
        toMinLocal(hoursRes.data.break_start as string),
        toMinLocal(hoursRes.data.break_end as string),
      ]);
    }
    (blockedRes.data ?? []).forEach((b) =>
      conflicts.push([toMinLocal(b.start_time as string), toMinLocal(b.end_time as string)]),
    );
    (resvRes.data ?? []).forEach((r) => {
      const s = toMinLocal(r.appointment_time as string);
      conflicts.push([s, s + ((r.duration_min as number) || 60)]);
    });
    if (conflicts.some(([bs, be]) => startMin < be && endMin > bs)) {
      throw new Error('CONFLICT: créneau déjà pris');
    }

    // Référence courte
    const reference = `LOL-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

    const { data: inserted, error } = await context.supabase
      .from('reservations')
      .insert({
        reference,
        status: 'confirmed',
        client_name: data.client_name,
        client_email: data.client_email && data.client_email.length > 0 ? data.client_email : 'sans-email@atelier.local',
        client_phone: data.client_phone,
        client_note: data.client_note ?? null,
        services: data.services.map((s) => ({ id: s.id, name: s.name, price: s.price, duration: `${s.duration_min} min` })),
        options: [],
        appointment_date: data.appointment_date,
        appointment_time: timeHHMM,
        duration_min,
        total_price,
        source: data.source,
        payment_status: 'unpaid',
      })
      .select('id, reference')
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, id: inserted.id, reference: inserted.reference };
  });

/**
 * Déplace un rendez-vous (glisser-déposer de l'agenda).
 *
 * Mêmes garde-fous qu'une création manuelle : jour ouvert, départ dans les
 * horaires, ni pause, ni créneau bloqué, ni autre rendez-vous. Le rendez-vous
 * déplacé est exclu de ses propres conflits. La contrainte d'exclusion en base
 * reste le dernier rempart contre deux déplacements simultanés.
 */
export const rescheduleReservation = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; appointment_date: string; appointment_time: string }) =>
    z.object({
      id: z.string().uuid(),
      appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      appointment_time: z.string().regex(/^\d{2}:\d{2}$/),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');

    const { data: resv, error: errResv } = await context.supabase
      .from('reservations').select('id,status,duration_min').eq('id', data.id).is('deleted_at', null).maybeSingle();
    if (errResv) throw new Error(errResv.message);
    if (!resv) throw new Error('Réservation introuvable.');
    if (resv.status !== 'pending' && resv.status !== 'confirmed') {
      throw new Error('Seul un rendez-vous en attente ou confirmé peut être déplacé.');
    }

    const duration = resv.duration_min || 60;
    const startMin = toMinLocal(data.appointment_time);
    const endMin = startMin + duration;
    const weekday = new Date(data.appointment_date + 'T00:00:00Z').getUTCDay();

    const [hoursRes, closedRes, blockedRes, resvRes] = await Promise.all([
      context.supabase.from('business_hours')
        .select('is_open,open_time,close_time,break_start,break_end').eq('weekday', weekday).maybeSingle(),
      context.supabase.from('closed_dates')
        .select('date').eq('date', data.appointment_date).maybeSingle(),
      context.supabase.from('blocked_slots')
        .select('start_time,end_time').eq('date', data.appointment_date),
      context.supabase.from('reservations')
        .select('id,appointment_time,duration_min')
        .eq('appointment_date', data.appointment_date)
        .is('deleted_at', null)
        .neq('status', 'cancelled')
        .neq('id', data.id),
    ]);

    if (!hoursRes.data || !hoursRes.data.is_open || closedRes.data) {
      throw new Error('Le salon est fermé ce jour-là.');
    }
    const openMin = toMinLocal(hoursRes.data.open_time as string);
    const closeMin = toMinLocal(hoursRes.data.close_time as string);
    if (startMin < openMin || startMin > closeMin) {
      throw new Error('Ce créneau est en dehors des horaires d\u2019ouverture.');
    }
    const conflicts: Array<[number, number]> = [];
    if (hoursRes.data.break_start && hoursRes.data.break_end) {
      conflicts.push([toMinLocal(hoursRes.data.break_start as string), toMinLocal(hoursRes.data.break_end as string)]);
    }
    (blockedRes.data ?? []).forEach((b) =>
      conflicts.push([toMinLocal(b.start_time as string), toMinLocal(b.end_time as string)]),
    );
    (resvRes.data ?? []).forEach((r) => {
      const s = toMinLocal(r.appointment_time as string);
      conflicts.push([s, s + ((r.duration_min as number) || 60)]);
    });
    if (conflicts.some(([bs, be]) => startMin < be && endMin > bs)) {
      throw new Error('Ce créneau est déjà pris ou bloqué.');
    }

    const { error } = await context.supabase
      .from('reservations')
      .update({ appointment_date: data.appointment_date, appointment_time: data.appointment_time })
      .eq('id', data.id);
    if (error) {
      if (error.code === '23P01') throw new Error('Ce créneau vient d\u2019être pris.');
      throw new Error(error.message);
    }
    return { ok: true };
  });

/** Change le statut de plusieurs réservations d'un coup (actions groupées). */
export const bulkUpdateReservationStatus = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids: string[]; status: 'pending' | 'confirmed' | 'cancelled' | 'done' | 'no_show' }) =>
    z.object({
      ids: z.array(z.string().uuid()).min(1).max(500),
      status: z.enum(['pending', 'confirmed', 'cancelled', 'done', 'no_show']),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');
    const { data: maj, error } = await context.supabase
      .from('reservations')
      .update({ status: data.status })
      .in('id', data.ids)
      .is('deleted_at', null)
      .select('id');
    if (error) {
      // Remettre en attente/confirmé une annulée peut heurter un autre RDV.
      if (error.code === '23P01') throw new Error('Une des réservations chevauche un autre rendez-vous : rien n\u2019a été modifié.');
      throw new Error(error.message);
    }
    return { ok: true, count: maj?.length ?? 0 };
  });

// ---------- Statistiques ----------

export const getAdminStats = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { start_date: string; end_date: string }) =>
    z.object({
      start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');

    const { data: rows, error } = await context.supabase
      .from('reservations')
      .select('id,reference,client_name,status,source,total_price,appointment_date,appointment_time,services,created_at')
      .is('deleted_at', null)
      .gte('appointment_date', data.start_date)
      .lte('appointment_date', data.end_date);
    if (error) throw new Error(error.message);

    type Row = {
      id: string; reference: string; client_name: string;
      status: 'pending' | 'confirmed' | 'cancelled' | 'done' | 'no_show';
      source: 'site' | 'telephone' | 'instagram' | 'autre';
      total_price: number; appointment_date: string; appointment_time: string;
      services: Array<{ name: string; price: number }>; created_at: string;
    };
    const list = (rows ?? []) as unknown as Row[];

    // KPIs — CA réalisé = uniquement 'done'
    const doneRows = list.filter((r) => r.status === 'done');
    const confirmedUpcomingRows = list.filter((r) => r.status === 'confirmed');
    // Une absence n'est pas un rendez-vous honore : elle ne doit ni gonfler le
    // nombre de RDV ni tirer le panier moyen.
    const nonCancelled = list.filter((r) => r.status !== 'cancelled' && r.status !== 'no_show');
    const cancelled = list.filter((r) => r.status === 'cancelled');
    const noShows = list.filter((r) => r.status === 'no_show');

    const revenueDone = doneRows.reduce((s, r) => s + Number(r.total_price || 0), 0);
    const revenueForecast = confirmedUpcomingRows.reduce((s, r) => s + Number(r.total_price || 0), 0);
    const totalBookings = nonCancelled.length;
    const averageBasket = totalBookings > 0
      ? nonCancelled.reduce((s, r) => s + Number(r.total_price || 0), 0) / totalBookings
      : 0;
    const totalIncludingCancelled = list.length;
    const cancellationRate = totalIncludingCancelled > 0
      ? (cancelled.length / totalIncludingCancelled) * 100
      : 0;
    const noShowRate = totalIncludingCancelled > 0
      ? (noShows.length / totalIncludingCancelled) * 100
      : 0;

    // Série CA par jour (basé sur done)
    const dailyMap = new Map<string, number>();
    // Init tous les jours à 0
    const start = new Date(data.start_date + 'T00:00:00');
    const end = new Date(data.end_date + 'T00:00:00');
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const key = d.toISOString().slice(0, 10);
      dailyMap.set(key, 0);
    }
    doneRows.forEach((r) => {
      dailyMap.set(r.appointment_date, (dailyMap.get(r.appointment_date) ?? 0) + Number(r.total_price || 0));
    });
    const daily = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, revenue]) => ({ date, revenue }));

    // Top prestations par CA (réalisé)
    const serviceMap = new Map<string, { name: string; revenue: number; count: number }>();
    doneRows.forEach((r) => {
      (r.services ?? []).forEach((s) => {
        const name = String(s?.name ?? '—');
        const cur = serviceMap.get(name) ?? { name, revenue: 0, count: 0 };
        cur.revenue += Number(s?.price ?? 0);
        cur.count += 1;
        serviceMap.set(name, cur);
      });
    });
    const topServices = Array.from(serviceMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8);

    // Répartition par canal (non annulées)
    const sourceMap = new Map<string, number>();
    nonCancelled.forEach((r) => {
      const key = r.source ?? 'autre';
      sourceMap.set(key, (sourceMap.get(key) ?? 0) + 1);
    });
    const bySource = Array.from(sourceMap.entries()).map(([source, count]) => ({
      source,
      count,
      pct: totalBookings > 0 ? (count / totalBookings) * 100 : 0,
    }));

    // 10 dernières réservations (créées récemment)
    const recent = [...list]
      .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
      .slice(0, 10)
      .map((r) => ({
        id: r.id, reference: r.reference, client_name: r.client_name,
        status: r.status, source: r.source, total_price: Number(r.total_price || 0),
        appointment_date: r.appointment_date, appointment_time: r.appointment_time,
      }));

    return {
      kpis: {
        revenueDone,
        revenueForecast,
        totalBookings,
        averageBasket,
        cancellationRate,
        noShowRate,
      },
      daily,
      topServices,
      bySource,
      recent,
    };
  });

// ---------- Catalogue : tarifs et promotions ----------

/** Catalogue complet, prestations désactivées comprises. */
export const listCatalogueAdmin = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');

    const [presta, finitions] = await Promise.all([
      context.supabase.from('services').select('*').order('sort_order', { ascending: true }),
      context.supabase.from('service_upsells').select('*').order('sort_order', { ascending: true }),
    ]);
    if (presta.error) throw new Error(presta.error.message);
    if (finitions.error) throw new Error(finitions.error.message);
    return { services: presta.data ?? [], upsells: finitions.data ?? [] };
  });

/** Identifiant lisible tiré du nom : « Soin Éclat 2 » -> « soin-eclat-2 ». */
function slugPrestation(nom: string): string {
  const base = nom
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || 'prestation';
}

const champsPrestation = {
  name: z.string().trim().min(1, 'Le nom est obligatoire.').max(200),
  category: z.string().trim().min(1, 'La catégorie est obligatoire.').max(80),
  description: z.string().trim().max(1000),
  price: z.number().nonnegative().max(100000),
  duration_min: z.number().int().min(5).max(1440),
  price_on_quote: z.boolean(),
  price_note: z.string().trim().max(500).nullable(),
  active: z.boolean(),
};

/**
 * Crée une prestation.
 *
 * L'identifiant est dérivé du nom puis rendu unique : il sert de référence
 * stable aux réservations, il ne change donc plus ensuite, même si le nom
 * est corrigé. La prestation se range à la fin de sa catégorie.
 */
export const createService = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    name: string; category: string; description: string; price: number;
    duration_min: number; price_on_quote: boolean; price_note: string | null; active: boolean;
  }) => z.object(champsPrestation).parse(d))
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');

    const base = slugPrestation(data.name);
    const { data: existants, error: errIds } = await context.supabase
      .from('services').select('id').like('id', `${base}%`);
    if (errIds) throw new Error(errIds.message);
    const pris = new Set((existants ?? []).map((r) => r.id));
    let id = base;
    for (let i = 2; pris.has(id); i++) id = `${base}-${i}`;

    // Fin de la catégorie si elle existe, fin du catalogue sinon.
    const { data: dernier } = await context.supabase
      .from('services').select('sort_order').eq('category', data.category)
      .order('sort_order', { ascending: false }).limit(1).maybeSingle();
    let sort_order: number;
    if (dernier) {
      sort_order = dernier.sort_order + 1;
    } else {
      const { data: fin } = await context.supabase
        .from('services').select('sort_order')
        .order('sort_order', { ascending: false }).limit(1).maybeSingle();
      sort_order = (fin?.sort_order ?? 0) + 10;
    }

    const { error } = await context.supabase.from('services').insert({
      id,
      name: data.name,
      category: data.category,
      description: data.description,
      // Sur devis : aucun montant n'est facturé à la réservation.
      price: data.price_on_quote ? 0 : data.price,
      duration_min: data.duration_min,
      duration_label: formatDuree(data.duration_min),
      price_on_quote: data.price_on_quote,
      price_note: data.price_note || null,
      active: data.active,
      sort_order,
    });
    if (error) throw new Error(error.message);
    return { ok: true, id };
  });

/**
 * Modifie une prestation.
 *
 * Le libellé de durée est recalculé à partir des minutes : l'institut n'a
 * qu'un champ à tenir, et les deux ne peuvent pas se contredire.
 */
export const updateService = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id: string; name?: string; category?: string; description?: string;
    price?: number; duration_min?: number; price_on_quote?: boolean;
    price_note?: string | null; active?: boolean;
  }) =>
    z.object({ id: z.string().min(1).max(120), ...champsPrestation }).partial({
      name: true, category: true, description: true, price: true,
      duration_min: true, price_on_quote: true, price_note: true, active: true,
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');

    const patch: TablesUpdate<'services'> = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.category !== undefined) patch.category = data.category;
    if (data.description !== undefined) patch.description = data.description;
    if (data.price !== undefined) patch.price = data.price;
    if (data.price_note !== undefined) patch.price_note = data.price_note || null;
    if (data.active !== undefined) patch.active = data.active;
    if (data.duration_min !== undefined) {
      patch.duration_min = data.duration_min;
      patch.duration_label = formatDuree(data.duration_min);
    }
    if (data.price_on_quote !== undefined) {
      patch.price_on_quote = data.price_on_quote;
      // Passer sur devis : plus de montant fixe, donc plus de promotion possible.
      if (data.price_on_quote) {
        patch.price = 0;
        patch.promo_price = null;
        patch.promo_start = null;
        patch.promo_end = null;
      }
    }
    if (Object.keys(patch).length === 0) return { ok: true };

    const { error } = await context.supabase.from('services').update(patch).eq('id', data.id);
    if (error) {
      // Baisser un tarif sous le prix promotionnel en cours rendrait la
      // promotion absurde : la base refuse, on l'explique.
      if (error.message.includes('services_promo_check')) {
        throw new Error('Ce tarif est incompatible avec la promotion en cours. Retirez d\u2019abord la promotion.');
      }
      throw new Error(error.message);
    }
    return { ok: true };
  });

/**
 * Pose ou retire une promotion.
 *
 * Une date de fin est obligatoire : sans elle, une offre lancée un mois se
 * vend encore au même prix six mois plus tard.
 */
export const setServicePromo = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id: string; promo_price: number | null; promo_start: string | null; promo_end: string | null;
  }) =>
    z.object({
      id: z.string().min(1).max(120),
      promo_price: z.number().nonnegative().max(100000).nullable(),
      promo_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
      promo_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    })
      .refine(
        (v) => (v.promo_price === null && v.promo_start === null && v.promo_end === null)
          || (v.promo_price !== null && v.promo_start !== null && v.promo_end !== null),
        { message: 'Une promotion demande un tarif, une date de début et une date de fin.' },
      )
      .refine((v) => v.promo_end === null || v.promo_end >= v.promo_start!, {
        message: 'La date de fin doit suivre la date de début.',
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');

    const { error } = await context.supabase
      .from('services')
      .update({ promo_price: data.promo_price, promo_start: data.promo_start, promo_end: data.promo_end })
      .eq('id', data.id);

    if (error) {
      if (error.message.includes('services_promo_check')) {
        throw new Error('Le tarif promotionnel doit être inférieur au tarif habituel.');
      }
      throw new Error(error.message);
    }
    return { ok: true };
  });

/** Ajoute une finition à une prestation. */
export const createUpsell = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { service_id: string; name: string; price: number; description: string }) =>
    z.object({
      service_id: z.string().min(1).max(120),
      name: z.string().trim().min(1, 'Le nom est obligatoire.').max(200),
      price: z.number().nonnegative().max(100000),
      description: z.string().trim().max(500),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');

    // Les réservations retrouvent une finition par son nom : deux finitions
    // homonymes sur une même prestation seraient indiscernables.
    const { data: memes } = await context.supabase
      .from('service_upsells').select('id, name, sort_order').eq('service_id', data.service_id);
    if ((memes ?? []).some((u) => u.name.trim().toLowerCase() === data.name.toLowerCase())) {
      throw new Error('Cette prestation propose déjà une finition de ce nom.');
    }
    const sort_order = Math.max(0, ...(memes ?? []).map((u) => u.sort_order)) + 1;

    const { error } = await context.supabase.from('service_upsells').insert({
      id: `${data.service_id}-up-${crypto.randomUUID().slice(0, 8)}`,
      service_id: data.service_id,
      name: data.name,
      price: data.price,
      description: data.description,
      sort_order,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Modifie une finition : nom, description, tarif ou disponibilité. */
export const updateUpsell = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; name?: string; description?: string; price?: number; active?: boolean }) =>
    z.object({
      id: z.string().min(1).max(120),
      name: z.string().trim().min(1).max(200).optional(),
      description: z.string().trim().max(500).optional(),
      price: z.number().nonnegative().max(100000).optional(),
      active: z.boolean().optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');

    const patch: TablesUpdate<'service_upsells'> = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.description !== undefined) patch.description = data.description;
    if (data.price !== undefined) patch.price = data.price;
    if (data.active !== undefined) patch.active = data.active;
    if (Object.keys(patch).length === 0) return { ok: true };

    const { error } = await context.supabase.from('service_upsells').update(patch).eq('id', data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Supprime une finition.
 *
 * Sans risque pour l'historique : chaque réservation garde le nom et le prix
 * des finitions choisies au moment où elle a été prise.
 */
export const deleteUpsell = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().min(1).max(120) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase
      .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Forbidden');

    const { error } = await context.supabase.from('service_upsells').delete().eq('id', data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
