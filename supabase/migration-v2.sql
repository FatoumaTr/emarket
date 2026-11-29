-- ============================================================
--  EMarket, évolution v2. À exécuter UNE FOIS, APRÈS schema.sql
--  (SQL Editor > coller tout le fichier > Run). Ne supprime aucune donnée.
-- ============================================================
begin;

-- ---------- 1. Demandes d'inscription des vendeurs ----------
create table public.vendor_applications (
  id bigint generated always as identity primary key,
  full_name text not null check (char_length(full_name) between 2 and 80),
  email text not null check (char_length(email) <= 120 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  phone text not null check (phone ~ '^\+?[0-9]{9,15}$'),
  city text not null check (char_length(city) between 2 and 80),
  shop_name text not null check (char_length(shop_name) between 2 and 60),
  category text not null check (char_length(category) between 2 and 40),
  products text not null check (char_length(products) between 10 and 800),
  experience text not null check (char_length(experience) between 2 and 60),
  delivery text not null check (char_length(delivery) between 2 and 200),
  rules_accepted_at timestamptz not null default now(),
  status text not null default 'en_attente' check (status in ('en_attente','acceptee','refusee')),
  refusal_reason text not null default '' check (char_length(refusal_reason) <= 300),
  user_id uuid references public.profiles(id) on delete set null,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  admin_notified boolean not null default false,
  candidate_notified boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index demande_en_attente_unique on public.vendor_applications (email) where status = 'en_attente';
create index on public.vendor_applications (created_at);
alter table public.vendor_applications enable row level security;
revoke all on public.vendor_applications from anon, authenticated;
grant select on public.vendor_applications to authenticated;
grant select, update on public.vendor_applications to service_role;
grant select on public.profiles to service_role;
-- seul l'administrateur lit les demandes ; personne ne les écrit directement
create policy demandes_admin on public.vendor_applications for select to authenticated using (public.is_admin());

-- Réservée à la fonction serveur. Renvoie 0 si une demande est déjà en attente pour cet e-mail.
create function public.submit_application(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p->>'email','')));
  v_phone text := regexp_replace(coalesce(p->>'telephone',''), '[^0-9+]', '', 'g');
  v_id bigint;
begin
  if coalesce(p->>'accord','') <> 'oui' then raise exception 'Vous devez accepter les règles'; end if;
  perform pg_advisory_xact_lock(724002);
  if exists(select 1 from public.vendor_applications where email = v_email and status = 'en_attente') then return 0; end if;
  if (select count(*) from public.vendor_applications where phone = v_phone and created_at > now() - interval '1 day') >= 3
     or (select count(*) from public.vendor_applications where created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Trop de demandes pour le moment. Réessayez plus tard.';
  end if;
  begin
    insert into public.vendor_applications(full_name, email, phone, city, shop_name, category, products, experience, delivery)
    values (trim(p->>'nom'), v_email, v_phone, trim(p->>'ville'), trim(p->>'boutique'), trim(p->>'categorie'),
            trim(p->>'produits'), trim(p->>'experience'), trim(p->>'livraison'))
    returning id into v_id;
  exception when check_violation or not_null_violation then
    raise exception 'Certaines réponses sont manquantes ou invalides (e-mail, téléphone ou longueur du texte)';
  end;
  return v_id;
end $$;

create function public.accept_application(p_id bigint, p_user uuid, p_admin uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.vendor_applications%rowtype; r text;
begin
  if not exists(select 1 from public.profiles where id = p_admin and role = 'admin' and active) then raise exception 'Action non autorisée'; end if;
  select * into a from public.vendor_applications where id = p_id for update;
  if not found or a.status <> 'en_attente' then raise exception 'Cette demande a déjà été traitée'; end if;
  if not exists(select 1 from auth.users where id = p_user and lower(email) = a.email) then raise exception 'Compte incohérent'; end if;
  select role into r from public.profiles where id = p_user;
  if r = 'admin' then raise exception 'Cet e-mail appartient à un administrateur'; end if;
  insert into public.profiles(id, email, shop_name, phone) values (p_user, a.email, a.shop_name, a.phone)
  on conflict (id) do update set active = true;
  update public.vendor_applications set status = 'acceptee', user_id = p_user, decided_by = p_admin, decided_at = now() where id = p_id;
end $$;

create function public.refuse_application(p_id bigint, p_admin uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.profiles where id = p_admin and role = 'admin' and active) then raise exception 'Action non autorisée'; end if;
  update public.vendor_applications set status = 'refusee', refusal_reason = left(trim(coalesce(p_reason,'')), 300),
    decided_by = p_admin, decided_at = now() where id = p_id and status = 'en_attente';
  if not found then raise exception 'Cette demande a déjà été traitée'; end if;
end $$;

revoke execute on function public.submit_application(jsonb), public.accept_application(bigint,uuid,uuid),
  public.refuse_application(bigint,uuid,text) from public, anon, authenticated;
grant execute on function public.submit_application(jsonb), public.accept_application(bigint,uuid,uuid),
  public.refuse_application(bigint,uuid,text) to service_role;

-- ---------- 2. Publication contrôlée automatiquement + modération ----------
alter table public.products add column blocked boolean not null default false;
alter table public.products add column blocked_reason text not null default '' check (char_length(blocked_reason) <= 300);

create function public.control_product() returns trigger
language plpgsql security definer set search_path = '' as $$
declare pb text[] := '{}'; chemin text; moderateur boolean := auth.uid() is null or public.is_admin();
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    if not moderateur and (new.blocked or new.blocked_reason <> '') then raise exception 'Action non autorisée'; end if;
  elsif not moderateur then
    new.created_at := old.created_at;
    if new.blocked is distinct from old.blocked or new.blocked_reason is distinct from old.blocked_reason then
      raise exception 'Action non autorisée';
    end if;
  end if;
  if new.blocked and new.published then
    if moderateur then new.published := false;
    else raise exception 'Produit bloqué par l''administrateur : %', coalesce(nullif(new.blocked_reason,''), 'contactez la boutique');
    end if;
  end if;
  -- contrôle à la publication, ou quand le contenu d'un produit publié change (pas pour un simple stock)
  if new.published then
    if tg_op = 'INSERT' or not old.published
       or (new.name, new.description, new.category_id, new.price, new.old_price, new.image, new.vendor_id)
          is distinct from (old.name, old.description, old.category_id, old.price, old.old_price, old.image, old.vendor_id) then
      if char_length(trim(new.name)) < 3 then pb := array_append(pb, 'nom de 3 caractères minimum'); end if;
      if char_length(trim(new.description)) < 20 then pb := array_append(pb, 'description de 20 caractères minimum'); end if;
      if not exists(select 1 from public.categories where id = new.category_id) then pb := array_append(pb, 'catégorie existante'); end if;
      if new.price is null or new.price < 50 then pb := array_append(pb, 'prix de 50 F CFA minimum'); end if;
      if new.old_price is not null and new.old_price <= new.price then pb := array_append(pb, 'ancien prix supérieur au prix actuel'); end if;
      if new.stock is null or new.stock < 0 then pb := array_append(pb, 'stock positif ou nul'); end if;
      chemin := substring(new.image from '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/produits/([0-9a-f-]+/[0-9a-f-]+\.jpg)$');
      if chemin is null or not exists(
           select 1 from storage.objects o where o.bucket_id = 'produits' and o.name = chemin
           and (split_part(chemin,'/',1) = new.vendor_id::text
                or exists(select 1 from public.profiles a where a.id::text = split_part(chemin,'/',1) and a.role = 'admin'))) then
        pb := array_append(pb, 'photo du produit envoyée depuis ce formulaire');
      end if;
      if array_length(pb,1) > 0 then raise exception 'Produit à corriger : %', array_to_string(pb, ' ; '); end if;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.control_product() from public, anon, authenticated;
create trigger produit_controle before insert or update on public.products
  for each row execute function public.control_product();

create table public.product_reports (
  id bigint generated always as identity primary key,
  product_id bigint not null references public.products(id) on delete cascade,
  reason text not null check (char_length(reason) between 5 and 300),
  handled boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.product_reports (created_at);
alter table public.product_reports enable row level security;
revoke all on public.product_reports from anon, authenticated;
grant select, update (handled) on public.product_reports to authenticated;
create policy signalements_lecture on public.product_reports for select to authenticated using (public.is_admin());
create policy signalements_traitement on public.product_reports for update to authenticated using (public.is_admin()) with check (public.is_admin());

create function public.report_product(p_product bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if char_length(trim(coalesce(p_reason,''))) not between 5 and 300 then raise exception 'Expliquez le problème en 5 à 300 caractères'; end if;
  if not exists(select 1 from public.products where id = p_product and published) then raise exception 'Produit introuvable'; end if;
  perform pg_advisory_xact_lock(724003);
  if (select count(*) from public.product_reports where product_id = p_product and created_at > now() - interval '1 day') >= 5
     or (select count(*) from public.product_reports where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Signalement déjà bien reçu. Réessayez plus tard.';
  end if;
  insert into public.product_reports(product_id, reason) values (p_product, trim(p_reason));
end $$;
revoke execute on function public.report_product(bigint,text) from public, anon, authenticated;
grant execute on function public.report_product(bigint,text) to anon, authenticated;

-- ---------- 3. Livraison et paiement suivis séparément ----------
alter table public.order_items drop constraint order_items_status_check;
alter table public.order_items add constraint order_items_status_check
  check (status in ('nouvelle','confirmee','refusee','livree','annulee'));
alter table public.order_items add column payment_status text not null default 'non_paye' check (payment_status in ('non_paye','paye'));
alter table public.order_items add column paid_at timestamptz;

create or replace function public.set_item_status(p_item bigint, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare it public.order_items%rowtype;
begin
  select * into it from public.order_items where id = p_item for update;
  if not found or not coalesce(public.is_admin() or (public.is_seller() and it.vendor_id = auth.uid()), false) then
    raise exception 'Action non autorisée';
  end if;
  if not coalesce((it.status = 'nouvelle'  and p_status in ('confirmee','refusee'))
               or (it.status = 'confirmee' and p_status in ('livree','annulee')), false) then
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

create function public.set_item_payment(p_item bigint, p_paid boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare it public.order_items%rowtype;
begin
  select * into it from public.order_items where id = p_item for update;
  if not found or not coalesce(public.is_admin() or (public.is_seller() and it.vendor_id = auth.uid()), false) then
    raise exception 'Action non autorisée';
  end if;
  if p_paid is null or it.status not in ('confirmee','livree') then raise exception 'Confirmez d''abord la commande'; end if;
  update public.order_items set payment_status = case when p_paid then 'paye' else 'non_paye' end,
    paid_at = case when p_paid then now() end where id = p_item;
end $$;
revoke execute on function public.set_item_payment(bigint,boolean) from public, anon, authenticated;
grant execute on function public.set_item_payment(bigint,boolean) to authenticated;

drop function public.track_order(text,text);
create function public.track_order(p_ref text, p_phone text)
returns table(product_name text, quantity int, unit_price int, status text, payment_status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.product_name, i.quantity, i.unit_price, i.status, i.payment_status, o.created_at
  from public.orders o join public.order_items i on i.order_id = o.id
  where o.reference = upper(trim(p_ref))
    and o.phone = regexp_replace(coalesce(p_phone,''), '[^0-9+]', '', 'g')
  order by i.id
$$;
grant execute on function public.track_order(text,text) to anon, authenticated;

commit;
