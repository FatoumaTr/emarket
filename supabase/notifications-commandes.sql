-- ============================================================
--  EMarket : étapes de commande et notifications aux clients.
--  À exécuter UNE FOIS, APRÈS notifications-push.sql et suivi-vendeurs.sql
--  (SQL Editor > New query > coller tout le fichier > Run).
--  Ne supprime aucune donnée. Peut être relancé sans risque.
--
--  Ce que fait ce fichier :
--   1. ajoute l'étape « Prête à livrer » : Confirmée → Prête à livrer → Livrée ;
--   2. permet au vendeur de faire avancer TOUTE sa commande d'un seul clic ;
--   3. relie temporairement le téléphone du client à sa commande
--      (effacé 7 jours après la fin de la commande) ;
--   4. envoie au client une notification par étape et pour le paiement,
--      jamais deux fois la même.
-- ============================================================
begin;

-- ---------- 1. Nouvelle étape « prete » (Prête à livrer) ----------
alter table public.order_items drop constraint if exists order_items_status_check;
alter table public.order_items add constraint order_items_status_check
  check (status in ('nouvelle','confirmee','prete','refusee','livree','annulee'));

-- Étapes obligatoires : Nouvelle → Confirmée → Prête à livrer → Livrée.
-- Refus possible à la réception, annulation possible tant que ce n'est pas livré.
create or replace function public.set_item_status(p_item bigint, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare it public.order_items%rowtype;
begin
  select * into it from public.order_items where id = p_item for update;
  if not found or not coalesce(public.is_seller() and it.vendor_id = auth.uid(), false) then
    raise exception 'Action non autorisée';
  end if;
  if not coalesce((it.status = 'nouvelle'  and p_status in ('confirmee','refusee'))
               or (it.status = 'confirmee' and p_status in ('prete','annulee'))
               or (it.status = 'prete'     and p_status in ('livree','annulee')), false) then
    raise exception 'Changement de statut impossible';
  end if;
  if p_status = 'annulee' and it.payment_status = 'paye' then
    raise exception 'Article marqué payé : annulez d''abord le paiement';
  end if;
  if p_status = 'confirmee' then
    update public.products set stock = stock - it.quantity where id = it.product_id and stock >= it.quantity;
    if not found then raise exception 'Stock insuffisant : mettez à jour le stock du produit'; end if;
  elsif p_status = 'annulee' then
    update public.products set stock = least(stock + it.quantity, 100000) where id = it.product_id;
  end if;
  update public.order_items set status = p_status,
    delivered_at = case when p_status = 'livree' then now() end,
    commission = case when p_status = 'livree' and exists(select 1 from public.profiles where id = it.vendor_id and role = 'vendor')
      then round(it.unit_price::numeric * it.quantity * public.taux_commission() / 100)::int else 0 end
  where id = p_item;
end $$;

-- Le paiement peut être noté dès la confirmation (Wave, Orange Money) ou à la livraison (espèces).
create or replace function public.set_item_payment(p_item bigint, p_paid boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare it public.order_items%rowtype;
begin
  select * into it from public.order_items where id = p_item for update;
  if not found or not coalesce(public.is_seller() and it.vendor_id = auth.uid(), false) then
    raise exception 'Action non autorisée';
  end if;
  if p_paid is null or it.status not in ('confirmee','prete','livree') then raise exception 'Confirmez d''abord la commande'; end if;
  update public.order_items set payment_status = case when p_paid then 'paye' else 'non_paye' end,
    paid_at = case when p_paid then now() end where id = p_item;
end $$;

-- « Modifier » : retour d'une étape en arrière. Une correction ne notifie JAMAIS le client.
create or replace function public.correct_item(p_item bigint, p_status text, p_paid boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare it public.order_items%rowtype;
begin
  perform set_config('app.sans_notif', '1', true);
  select * into it from public.order_items where id = p_item for update;
  if not found or not coalesce(public.is_seller() and it.vendor_id = auth.uid(), false) then
    raise exception 'Action non autorisée';
  end if;
  if p_paid is null or not coalesce(p_status = it.status
       or (it.status = 'confirmee' and p_status = 'nouvelle')
       or (it.status = 'prete'     and p_status = 'confirmee')
       or (it.status = 'livree'    and p_status = 'prete')
       or (it.status = 'refusee'   and p_status = 'nouvelle')
       or (it.status = 'annulee'   and p_status = 'confirmee'), false) then
    raise exception 'Correction impossible';
  end if;
  if p_paid and p_status not in ('confirmee','prete','livree') then
    raise exception 'Un paiement ne peut être noté que sur une commande confirmée, prête ou livrée';
  end if;
  if it.status = 'livree' and p_status <> 'livree' and it.commission > 0 then
    raise exception 'Une commission est liée à cette livraison : contactez la boutique';
  end if;
  if it.status = 'confirmee' and p_status = 'nouvelle' then
    update public.products set stock = least(stock + it.quantity, 100000) where id = it.product_id;
  elsif it.status = 'annulee' and p_status = 'confirmee' then
    update public.products set stock = stock - it.quantity where id = it.product_id and stock >= it.quantity;
    if not found then raise exception 'Stock insuffisant : mettez à jour le stock du produit'; end if;
  end if;
  update public.order_items set status = p_status,
    delivered_at = case when p_status = 'livree' then delivered_at end,
    payment_status = case when p_paid then 'paye' else 'non_paye' end,
    paid_at = case when p_paid then coalesce(paid_at, now()) end
  where id = p_item;
  perform set_config('app.sans_notif', '', true);
end $$;

-- ---------- 2. Une action pour toute la commande du vendeur ----------
-- Fait avancer d'un coup tous les articles de CE vendeur dans la commande qui sont à l'étape précédente.
create or replace function public.avancer_commande(p_order bigint, p_status text, p_motif text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare v_avant text[]; v_id bigint; n int := 0;
begin
  v_avant := case p_status
    when 'confirmee' then array['nouvelle'] when 'refusee' then array['nouvelle']
    when 'prete' then array['confirmee'] when 'livree' then array['prete']
    when 'annulee' then array['confirmee','prete'] end;
  if v_avant is null then raise exception 'Changement de statut impossible'; end if;
  for v_id in select id from public.order_items
      where order_id = p_order and vendor_id = auth.uid() and status = any(v_avant) order by id for update loop
    if p_status in ('refusee','annulee') then
      perform public.declarer_echec(v_id, p_status, p_motif);   -- motif obligatoire, vérifié là-bas
    else
      perform public.set_item_status(v_id, p_status);            -- vérifie que l'article est bien à ce vendeur
    end if;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Rien à changer : la commande a peut-être déjà été mise à jour'; end if;
  return n;
end $$;

create or replace function public.payer_commande(p_order bigint)
returns int language plpgsql security definer set search_path = '' as $$
declare v_id bigint; n int := 0;
begin
  for v_id in select id from public.order_items
      where order_id = p_order and vendor_id = auth.uid() and status in ('confirmee','prete','livree') and payment_status <> 'paye'
      order by id for update loop
    perform public.set_item_payment(v_id, true);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Rien à changer : le paiement est peut-être déjà noté'; end if;
  return n;
end $$;

revoke execute on function public.avancer_commande(bigint,text,text), public.payer_commande(bigint) from public, anon, authenticated;
grant execute on function public.avancer_commande(bigint,text,text), public.payer_commande(bigint) to authenticated;

-- ---------- 3. Téléphone du client relié à SA commande, de façon temporaire ----------
-- Adresses de notification acceptées : celles des vrais services des navigateurs (Chrome, Firefox, Edge, Safari).
create table if not exists public.push_suivi (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders(id) on delete cascade,
  endpoint text not null check (char_length(endpoint) <= 600 and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com)/'),
  p256dh text not null check (char_length(p256dh) between 20 and 200 and p256dh ~ '^[A-Za-z0-9_-]+=*$'),
  auth text not null check (char_length(auth) between 8 and 100 and auth ~ '^[A-Za-z0-9_-]+=*$'),
  created_at timestamptz not null default now(),
  fin_at timestamptz,                       -- fin de la commande : effacement 7 jours plus tard
  unique (order_id, endpoint)
);
alter table public.push_suivi enable row level security;
-- (si la table existait déjà d'un premier essai : contrôle du format des clés)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'push_suivi_cles_format') then
    alter table public.push_suivi add constraint push_suivi_cles_format check (p256dh ~ '^[A-Za-z0-9_-]+=*$' and auth ~ '^[A-Za-z0-9_-]+=*$') not valid;
  end if;
end $$;

-- Ménage, d'après l'état réel des commandes : une commande est terminée quand tout est livré et payé,
-- refusé ou annulé. Son abonnement est effacé 7 jours après ; si une correction la rouvre, le compte à rebours s'arrête.
create or replace function public.menage_suivi()
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.push_suivi s set fin_at = case when ouverte then null else coalesce(s.fin_at, now()) end
  from (select ps.id, exists (select 1 from public.order_items i where i.order_id = ps.order_id
          and (i.status not in ('livree','refusee','annulee') or (i.status = 'livree' and i.payment_status <> 'paye'))) as ouverte
        from public.push_suivi ps) e
  where e.id = s.id and (s.fin_at is null) = not e.ouverte;
  delete from public.push_suivi where fin_at < now() - interval '7 days' or created_at < now() - interval '60 days';
end $$;
revoke all on function public.menage_suivi() from public, anon, authenticated;
revoke all on public.push_suivi from anon, authenticated;   -- aucune lecture depuis le site

create or replace function public.abonner_suivi(p_ref text, p_phone text, p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order bigint;
begin
  perform public.menage_suivi();
  if (select count(*) from public.push_suivi where created_at > now() - interval '10 minutes') >= 500 then
    raise exception 'Trop de demandes pour le moment. Réessayez plus tard.';
  end if;
  select o.id into v_order from public.orders o
  where o.reference = upper(trim(coalesce(p_ref,'')))
    and o.phone = regexp_replace(coalesce(p_phone,''), '[^0-9+]', '', 'g')
    and o.created_at > now() - interval '60 days';
  if v_order is null then raise exception 'Commande introuvable'; end if;
  if not exists (select 1 from public.order_items where order_id = v_order
                 and (status not in ('livree','refusee','annulee') or (status = 'livree' and payment_status <> 'paye'))) then
    raise exception 'Cette commande est terminée';
  end if;
  -- 3 appareils au plus par commande
  delete from public.push_suivi where order_id = v_order and endpoint <> p_endpoint
    and id not in (select id from public.push_suivi where order_id = v_order and endpoint <> p_endpoint order by created_at desc limit 2);
  insert into public.push_suivi(order_id, endpoint, p256dh, auth) values (v_order, p_endpoint, p_p256dh, p_auth)
  on conflict (order_id, endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, fin_at = null;
end $$;
revoke all on function public.abonner_suivi(text,text,text,text,text) from public;
grant execute on function public.abonner_suivi(text,text,text,text,text) to anon, authenticated;

-- ---------- 4. Journal : une étape d'une commande n'est envoyée qu'UNE fois ----------
create table if not exists public.notif_journal (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders(id) on delete cascade,
  vendor_id uuid not null,
  evenement text not null check (evenement in ('confirmee','prete','livree','refusee','annulee','paye')),
  created_at timestamptz not null default now(),
  envoye_at timestamptz,
  tentatives int not null default 0,
  unique (order_id, vendor_id, evenement)
);
create index if not exists notif_journal_attente on public.notif_journal(created_at) where envoye_at is null;
alter table public.notif_journal enable row level security;
revoke all on public.notif_journal from anon, authenticated;

create or replace function public.notifier_suivi()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_evt text; v_id bigint; v_url text; v_secret text;
begin
  -- 1. ménage (aussi après une correction) ; une panne ici ne bloque jamais le vendeur
  begin
    perform public.menage_suivi();
  exception when others then null;
  end;
  if coalesce(current_setting('app.sans_notif', true), '') = '1' then return null; end if;   -- correction : rien au client
  if new.status is distinct from old.status and new.status in ('confirmee','prete','livree','refusee','annulee') then
    v_evt := new.status;
  elsif new.payment_status = 'paye' and old.payment_status is distinct from 'paye' then
    v_evt := 'paye';
  else
    return null;
  end if;
  -- 2. notification : une seule fois par commande, vendeur et étape
  begin
    insert into public.notif_journal(order_id, vendor_id, evenement) values (new.order_id, new.vendor_id, v_evt)
      on conflict do nothing returning id into v_id;
    if v_id is null then return null; end if;                                   -- déjà envoyé : pas de doublon
    select valeur into v_url from public.notif_config where cle = 'url';
    select valeur into v_secret from public.notif_config where cle = 'secret';
    if not exists (select 1 from public.push_suivi where order_id = new.order_id)   -- client non abonné
       or v_url is null or v_secret is null or char_length(v_secret) < 16 then      -- notifications non réglées
      update public.notif_journal set envoye_at = now() where id = v_id;          -- rien à envoyer, ni plus tard
      return null;
    end if;
    perform net.http_post(url := v_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-notif-secret', v_secret),
      body := jsonb_build_object('type', 'client', 'journal', v_id),
      timeout_milliseconds := 3000);
  exception when others then
    null;      -- une panne de notification ne doit JAMAIS bloquer le vendeur
  end;
  return null;
end $$;
revoke all on function public.notifier_suivi() from public, anon, authenticated;

drop trigger if exists suivi_notif on public.order_items;
create trigger suivi_notif after update of status, payment_status on public.order_items
  for each row execute function public.notifier_suivi();

-- ---------- 5. Les règles existantes connaissent la nouvelle étape ----------
do $$
declare d text;
begin
  -- un produit avec une commande « prête à livrer » ne peut pas être supprimé
  d := pg_get_functiondef('public.protect_product()'::regprocedure);
  if position('''nouvelle'',''confirmee'',''prete''' in d) = 0 then
    if position('status in (''nouvelle'',''confirmee'')' in d) = 0 then raise exception 'Fonction protect_product inattendue : envoyez ce message'; end if;
    execute replace(d, 'status in (''nouvelle'',''confirmee'')', 'status in (''nouvelle'',''confirmee'',''prete'')');
  end if;
  -- suppression d'un essai par l'administratrice : le stock revient aussi pour « prête à livrer »
  d := pg_get_functiondef('public.admin_delete_item(bigint,boolean)'::regprocedure);
  if position('''confirmee'',''prete'',''livree''' in d) = 0 then
    if position('it.status in (''confirmee'',''livree'')' in d) = 0 then raise exception 'Fonction admin_delete_item inattendue : envoyez ce message'; end if;
    execute replace(d, 'it.status in (''confirmee'',''livree'')', 'it.status in (''confirmee'',''prete'',''livree'')');
  end if;
end $$;

revoke execute on function public.set_item_status(bigint,text), public.set_item_payment(bigint,boolean), public.correct_item(bigint,text,boolean) from public, anon, authenticated;
grant execute on function public.set_item_status(bigint,text), public.set_item_payment(bigint,boolean), public.correct_item(bigint,text,boolean) to authenticated;

commit;
notify pgrst, 'reload schema';

-- Résultat attendu : une ligne avec cinq fois « true »
select position('''prete''' in pg_get_constraintdef((select oid from pg_constraint where conname = 'order_items_status_check'))) > 0 as etape_prete,
       to_regprocedure('public.avancer_commande(bigint,text,text)') is not null as action_commande,
       to_regclass('public.push_suivi') is not null as abonnement_client,
       exists(select 1 from pg_trigger where tgname = 'suivi_notif') as notifications_client,
       position('''prete''' in pg_get_functiondef('public.protect_product()'::regprocedure)) > 0 as protection_produits;
