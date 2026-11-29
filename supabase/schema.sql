-- ============================================================
--  Boutique multi-vendeurs : base de données sécurisée
--  À exécuter UNE FOIS dans Supabase > SQL Editor
-- ============================================================
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  shop_name text not null check (char_length(shop_name) between 2 and 60),
  phone text not null default '' check (char_length(phone) <= 20),
  role text not null default 'vendor' check (role in ('admin','vendor')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.categories (
  id bigint generated always as identity primary key,
  name text not null unique check (char_length(name) between 2 and 40),
  image text not null default 'img/cat-autre.svg' check (char_length(image) <= 500),
  position int not null default 100
);

create table public.products (
  id bigint generated always as identity primary key,
  vendor_id uuid not null references public.profiles(id) on delete cascade,
  category_id bigint not null references public.categories(id),
  name text not null check (char_length(name) between 2 and 80),
  description text not null default '' check (char_length(description) <= 1000),
  price int not null check (price between 1 and 100000000),
  old_price int check (old_price is null or old_price between 1 and 100000000),
  stock int not null default 0 check (stock between 0 and 100000),
  image text not null default '' check (char_length(image) <= 500),
  published boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.orders (
  id bigint generated always as identity primary key,
  reference text not null unique,
  customer_name text not null,
  phone text not null,
  address text not null,
  note text not null default '',
  total bigint not null default 0,
  created_at timestamptz not null default now()
);

create table public.order_items (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders(id) on delete cascade,
  product_id bigint references public.products(id) on delete set null,
  vendor_id uuid not null references public.profiles(id),
  product_name text not null,
  unit_price int not null,
  quantity int not null check (quantity between 1 and 20),
  status text not null default 'nouvelle' check (status in ('nouvelle','confirmee','livree','annulee')),
  delivered_at timestamptz,
  commission int not null default 0 check (commission >= 0),
  commission_paid_at timestamptz
);
create index on public.products(vendor_id);
create index on public.order_items(vendor_id);
create index on public.order_items(order_id);
create index on public.orders(phone, created_at);

-- ---------- Fonctions de contrôle des rôles ----------
create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin' and active)
$$;
create function public.is_seller() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles where id = auth.uid() and active)
$$;
create function public.shop_is_active(shop uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles where id = shop and active)
$$;
create function public.can_see_order(o bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or (public.is_seller() and exists(
    select 1 from public.order_items where order_id = o and vendor_id = auth.uid()))
$$;

-- ---------- Sécurité ligne par ligne (RLS) ----------
alter table public.profiles    enable row level security;
alter table public.categories  enable row level security;
alter table public.products    enable row level security;
alter table public.orders      enable row level security;
alter table public.order_items enable row level security;

revoke all on public.profiles, public.categories, public.products, public.orders, public.order_items from anon, authenticated;
grant select on public.categories, public.products to anon;
grant select on public.profiles, public.categories, public.products, public.order_items to authenticated;
-- le total global d'une commande (tous vendeurs confondus) n'est pas communiqué
grant select (id, reference, customer_name, phone, address, note, created_at) on public.orders to authenticated;
grant insert, update, delete on public.categories, public.products to authenticated;

create policy profil_lecture on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());

create policy cat_lecture on public.categories for select using (true);
create policy cat_admin on public.categories for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy prod_public on public.products for select
  using (published and public.shop_is_active(vendor_id));
create policy prod_proprietaire on public.products for all to authenticated
  using (vendor_id = auth.uid() and public.is_seller())
  with check (vendor_id = auth.uid() and public.is_seller());
create policy prod_admin on public.products for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy cmd_lecture on public.orders for select to authenticated
  using (public.can_see_order(id));
create policy ligne_lecture on public.order_items for select to authenticated
  using (public.is_admin() or (vendor_id = auth.uid() and public.is_seller()));

-- Noms des boutiques visibles par le public (jamais l'e-mail)
create view public.shops as select id, shop_name from public.profiles where active;
revoke all on public.shops from anon, authenticated;
grant select on public.shops to anon, authenticated;

-- ---------- Passer une commande (prix calculés côté serveur) ----------
create function public.place_order(p_name text, p_phone text, p_address text, p_note text, p_items jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone,''), '[^0-9+]', '', 'g');
  v_id bigint; v_ref text; v_total bigint := 0;
  item record; prod public.products%rowtype;
begin
  if char_length(trim(coalesce(p_name,''))) not between 2 and 80 then raise exception 'Nom invalide'; end if;
  if v_phone !~ '^\+?[0-9]{9,15}$' then raise exception 'Numéro de téléphone invalide'; end if;
  if char_length(trim(coalesce(p_address,''))) not between 5 and 200 then raise exception 'Adresse invalide'; end if;
  if char_length(coalesce(p_note,'')) > 300 then raise exception 'Note trop longue'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'Panier invalide'; end if;
  if jsonb_array_length(p_items) not between 1 and 30 then raise exception 'Le panier doit contenir de 1 à 30 articles'; end if;
  -- anti-abus
  perform pg_advisory_xact_lock(724001);
  if (select count(*) from public.orders where phone = v_phone and created_at > now() - interval '10 minutes') >= 3
     or (select count(*) from public.orders where created_at > now() - interval '10 minutes') >= 60 then
    raise exception 'Trop de commandes en peu de temps. Réessayez dans quelques minutes.';
  end if;

  v_ref := 'CMD-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.orders(reference, customer_name, phone, address, note)
  values (v_ref, trim(p_name), v_phone, trim(p_address), trim(coalesce(p_note,''))) returning id into v_id;

  for item in
    select (e->>'id')::bigint as id, sum((e->>'qty')::int) as qty, min((e->>'qty')::int) as mini
    from jsonb_array_elements(p_items) e group by 1
  loop
    if item.qty is null or item.mini < 1 or item.qty > 20 then raise exception 'Quantité invalide (1 à 20)'; end if;
    select * into prod from public.products where id = item.id;
    if not found or not prod.published or not public.shop_is_active(prod.vendor_id) then
      raise exception 'Un article n''est plus disponible';
    end if;
    if prod.stock < item.qty then raise exception 'Stock insuffisant pour « % »', prod.name; end if;
    insert into public.order_items(order_id, product_id, vendor_id, product_name, unit_price, quantity)
    values (v_id, prod.id, prod.vendor_id, prod.name, prod.price, item.qty);
    v_total := v_total + prod.price::bigint * item.qty;
  end loop;

  update public.orders set total = v_total where id = v_id;
  return v_ref;
end $$;

-- ---------- Taux de commission (%) : pour le changer, modifiez le nombre ci-dessous ----------
create function public.taux_commission() returns int language sql immutable set search_path = '' as $$ select 10 $$;

-- ---------- Suivi d'une ligne : le stock baisse à la confirmation ----------
create function public.set_item_status(p_item bigint, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare it public.order_items%rowtype;
begin
  select * into it from public.order_items where id = p_item for update;
  if not found or not coalesce(public.is_admin() or (public.is_seller() and it.vendor_id = auth.uid()), false) then
    raise exception 'Action non autorisée';
  end if;
  if not coalesce((it.status = 'nouvelle'  and p_status in ('confirmee','annulee'))
               or (it.status = 'confirmee' and p_status in ('livree','annulee')), false) then
    raise exception 'Changement de statut impossible';
  end if;
  if p_status = 'confirmee' then
    update public.products set stock = stock - it.quantity where id = it.product_id and stock >= it.quantity;
    if not found then raise exception 'Stock insuffisant : mettez à jour le stock du produit'; end if;
  elsif p_status = 'annulee' and it.status = 'confirmee' then
    update public.products set stock = least(stock + it.quantity, 100000) where id = it.product_id;
  end if;
  update public.order_items set status = p_status,
    delivered_at = case when p_status = 'livree' then now() end,
    -- pas de commission sur les produits de l'administrateur
    commission = case when p_status = 'livree' and exists(select 1 from public.profiles where id = it.vendor_id and role = 'vendor')
      then round(it.unit_price::numeric * it.quantity * public.taux_commission() / 100)::int else 0 end
  where id = p_item;
end $$;

-- ---------- Commissions reçues (administrateur uniquement) ----------
create function public.pay_commissions(p_ids bigint[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Action non autorisée'; end if;
  update public.order_items set commission_paid_at = now()
  where id = any(p_ids) and status = 'livree' and commission > 0 and commission_paid_at is null;
end $$;
revoke execute on function public.pay_commissions(bigint[]) from public, anon, authenticated;
grant execute on function public.pay_commissions(bigint[]) to authenticated;

-- ---------- Suivi par la cliente : référence ET téléphone obligatoires ----------
create function public.track_order(p_ref text, p_phone text)
returns table(product_name text, quantity int, unit_price int, status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.product_name, i.quantity, i.unit_price, i.status, o.created_at
  from public.orders o join public.order_items i on i.order_id = o.id
  where o.reference = upper(trim(p_ref))
    and o.phone = regexp_replace(coalesce(p_phone,''), '[^0-9+]', '', 'g')
  order by i.id
$$;
grant execute on function public.track_order(text,text) to anon, authenticated;

-- ---------- Un produit avec une commande en cours ne peut pas être supprimé ----------
create function public.protect_product() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.order_items where product_id = old.id and status in ('nouvelle','confirmee')) then
    raise exception 'Ce produit a une commande en cours : masquez-le au lieu de le supprimer';
  end if;
  return old;
end $$;
create trigger produit_protege before delete on public.products
  for each row execute function public.protect_product();

-- ---------- Gestion des vendeurs (administrateur uniquement) ----------
create function public.admin_add_vendor(p_email text, p_shop text, p_phone text)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  if not public.is_admin() then raise exception 'Action non autorisée'; end if;
  select id into u from auth.users where lower(email) = lower(trim(p_email));
  if u is null then raise exception 'Créez d''abord ce compte dans Supabase > Authentication > Users'; end if;
  if exists(select 1 from public.profiles where id = u) then raise exception 'Ce compte est déjà enregistré'; end if;
  insert into public.profiles(id, email, shop_name, phone)
  values (u, lower(trim(p_email)), trim(p_shop), trim(coalesce(p_phone,'')));
end $$;

create function public.admin_set_vendor(p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Action non autorisée'; end if;
  update public.profiles set active = p_active where id = p_id and role = 'vendor';
end $$;

revoke execute on function public.place_order(text,text,text,text,jsonb), public.set_item_status(bigint,text),
  public.admin_add_vendor(text,text,text), public.admin_set_vendor(uuid,boolean) from public, anon, authenticated;
grant execute on function public.place_order(text,text,text,text,jsonb) to anon, authenticated;
grant execute on function public.set_item_status(bigint,text), public.admin_add_vendor(text,text,text),
  public.admin_set_vendor(uuid,boolean) to authenticated;

-- ---------- Photos des produits ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('produits','produits', true, 2097152, array['image/jpeg','image/png','image/webp']);
create policy photos_ajout on storage.objects for insert to authenticated
  with check (bucket_id = 'produits' and public.is_seller() and (storage.foldername(name))[1] = auth.uid()::text);
create policy photos_lecture on storage.objects for select to authenticated
  using (bucket_id = 'produits' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy photos_suppression on storage.objects for delete to authenticated
  using (bucket_id = 'produits' and public.is_seller()
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ---------- Catégories de départ ----------
insert into public.categories(name, image, position) values
 ('Mode femme','img/cat-mode-femme.svg',1), ('Mode homme','img/cat-mode-homme.svg',2),
 ('Beauté & soins','img/cat-beaute.svg',3), ('Cosmétiques','img/cat-cosmetiques.svg',4), ('Maison & cuisine','img/cat-maison.svg',5),
 ('Électronique','img/cat-electronique.svg',6), ('Alimentation','img/cat-alimentation.svg',7),
 ('Enfants','img/cat-enfants.svg',8), ('Accessoires','img/cat-accessoires.svg',9);
