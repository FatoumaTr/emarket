-- ============================================================
--  EMarket : motif obligatoire, historique, suivi des vendeurs,
--  limite des demandes « Devenir vendeur ».
--  À exécuter APRÈS securite.sql (SQL Editor > coller tout > Run).
--  Ne supprime aucune donnée. Peut être relancé sans risque.
-- ============================================================
begin;

-- ---------- 1. Motif obligatoire pour refuser ou annuler ----------
alter table public.order_items add column if not exists motif text not null default '' check (char_length(motif) <= 300);

create or replace function public.controler_motif()
returns trigger language plpgsql security definer set search_path = '' as $$
declare m text := trim(coalesce(current_setting('app.motif', true), ''));
begin
  if new.status is distinct from old.status then
    if new.status in ('refusee','annulee') then
      if auth.uid() is not null and char_length(m) < 5 then raise exception 'Indiquez le motif du refus ou de l''annulation'; end if;
      new.motif := left(m, 300);
    else
      new.motif := '';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ligne_motif on public.order_items;
create trigger ligne_motif before update on public.order_items
  for each row execute function public.controler_motif();

create or replace function public.declarer_echec(p_item bigint, p_status text, p_motif text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status is null or p_status not in ('refusee','annulee') then raise exception 'Changement de statut impossible'; end if;
  if char_length(trim(coalesce(p_motif,''))) not between 5 and 300 then raise exception 'Expliquez le motif en 5 à 300 caractères'; end if;
  perform set_config('app.motif', trim(p_motif), true);
  perform public.set_item_status(p_item, p_status);  -- vérifie que l'article appartient bien au vendeur
  perform set_config('app.motif', '', true);
end $$;

-- ---------- 2. Historique : écrit automatiquement, lisible par l'administrateur seul ----------
create table if not exists public.order_history (
  id bigint generated always as identity primary key,
  item_id bigint not null,
  vendor_id uuid not null,
  reference text not null default '',
  product_name text not null,
  action text not null check (action in ('changement','suppression')),
  old_status text not null,
  new_status text not null default '',
  old_payment text not null,
  new_payment text not null default '',
  motif text not null default '',
  actor uuid,
  created_at timestamptz not null default now()
);
alter table public.order_history enable row level security;
revoke all on public.order_history from anon, authenticated;
grant select on public.order_history to authenticated;
drop policy if exists historique_admin on public.order_history;
create policy historique_admin on public.order_history for select to authenticated using (public.is_admin());

create or replace function public.noter_historique()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r text := coalesce((select reference from public.orders where id = old.order_id), '');
begin
  if tg_op = 'DELETE' then
    insert into public.order_history(item_id, vendor_id, reference, product_name, action, old_status, old_payment, motif, actor)
    values (old.id, old.vendor_id, r, old.product_name, 'suppression', old.status, old.payment_status, old.motif, auth.uid());
  elsif new.status is distinct from old.status or new.payment_status is distinct from old.payment_status then
    insert into public.order_history(item_id, vendor_id, reference, product_name, action, old_status, new_status, old_payment, new_payment, motif, actor)
    values (old.id, old.vendor_id, r, old.product_name, 'changement', old.status, new.status, old.payment_status, new.payment_status, new.motif, auth.uid());
  end if;
  return null;
end $$;
drop trigger if exists ligne_historique on public.order_items;
create trigger ligne_historique after update or delete on public.order_items
  for each row execute function public.noter_historique();

-- ---------- 3. Suivi par vendeur (administrateur uniquement) ----------
create or replace function public.admin_suivi_vendeurs()
returns table(vendor_id uuid, shop_name text, active boolean, total bigint, livrees bigint, refusees bigint, annulees bigint, en_retard bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Action non autorisée'; end if;
  return query
    select p.id, p.shop_name, p.active, count(i.id),
      count(*) filter (where i.status = 'livree'), count(*) filter (where i.status = 'refusee'), count(*) filter (where i.status = 'annulee'),
      count(*) filter (where i.status = 'nouvelle' and o.created_at < now() - interval '24 hours')
    from public.profiles p
    left join public.order_items i on i.vendor_id = p.id
    left join public.orders o on o.id = i.order_id
    where p.role = 'vendor'
    group by p.id, p.shop_name, p.active
    order by p.shop_name;
end $$;

revoke execute on function public.controler_motif(), public.noter_historique(), public.declarer_echec(bigint,text,text),
  public.admin_suivi_vendeurs() from public, anon, authenticated;
grant execute on function public.declarer_echec(bigint,text,text), public.admin_suivi_vendeurs() to authenticated;

-- ---------- 4. « Devenir vendeur » : 3 demandes par numéro, puis 30 minutes d'attente ----------
do $$
declare d text; neuf text;
begin
  d := pg_get_functiondef('public.submit_application(jsonb)'::regprocedure);
  if position('patienter 30 minutes' in d) = 0 then
    neuf := regexp_replace(d, 'if \(select count\(\*\) from public\.vendor_applications where phone = v_phone.*?end if;',
$n$if (select count(*) from public.vendor_applications where phone = v_phone and created_at > now() - interval '30 minutes') >= 3 then
    raise exception 'Vous avez fait 3 demandes. Veuillez patienter 30 minutes avant de réessayer.';
  end if;
  if (select count(*) from public.vendor_applications where created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Trop de demandes pour le moment. Réessayez plus tard.';
  end if;$n$);
    if neuf = d then raise exception 'Fonction des demandes inattendue : envoyez ce message'; end if;
    execute neuf;
  end if;
end $$;

commit;

-- Résultat attendu : une ligne avec trois fois « true »
select exists(select 1 from pg_trigger where tgname = 'ligne_motif') as motif_obligatoire,
       exists(select 1 from pg_trigger where tgname = 'ligne_historique') as historique,
       position('patienter 30 minutes' in pg_get_functiondef('public.submit_application(jsonb)'::regprocedure)) > 0 as limite_demandes;
