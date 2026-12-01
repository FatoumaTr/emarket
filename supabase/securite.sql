-- ============================================================
--  EMarket : renforcement de la sécurité.
--  À exécuter APRÈS gestion-commandes.sql (SQL Editor > coller tout > Run).
--  Ne supprime aucune donnée. Peut être relancé sans risque.
-- ============================================================
begin;

-- ---------- 1. Fausses commandes et faux signalements : limite par visiteur ----------
-- On garde une empreinte de l'adresse Internet (pas l'adresse elle-même).
alter table public.orders add column if not exists source text;
alter table public.product_reports add column if not exists source text;
create index if not exists orders_source_idx on public.orders(source, created_at);

create or replace function public.empreinte_visiteur()
returns text language plpgsql stable set search_path = '' as $$
declare h json; ip text;
begin
  h := nullif(current_setting('request.headers', true), '')::json;
  ip := trim(coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1)));
  return case when ip <> '' then md5('emarket:' || ip) end;
exception when others then return null;
end $$;

-- 8 commandes par tranche de 10 minutes et par connexion (plusieurs clients peuvent partager un réseau mobile)
create or replace function public.limiter_commandes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.source := public.empreinte_visiteur();
  if new.source is not null and (select count(*) from public.orders
       where source = new.source and created_at > now() - interval '10 minutes') >= 8 then
    raise exception 'Trop de commandes depuis cette connexion. Réessayez dans quelques minutes.';
  end if;
  return new;
end $$;
drop trigger if exists commande_limite on public.orders;
create trigger commande_limite before insert on public.orders
  for each row execute function public.limiter_commandes();

create or replace function public.limiter_signalements()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.source := public.empreinte_visiteur();
  if new.source is not null then
    if exists(select 1 from public.product_reports where source = new.source and product_id = new.product_id
              and created_at > now() - interval '1 day') then
      raise exception 'Vous avez déjà signalé ce produit. Merci.';
    end if;
    if (select count(*) from public.product_reports where source = new.source
        and created_at > now() - interval '1 hour') >= 5 then
      raise exception 'Trop de signalements. Réessayez plus tard.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists signalement_limite on public.product_reports;
create trigger signalement_limite before insert on public.product_reports
  for each row execute function public.limiter_signalements();

-- Les plafonds communs à tous sont relevés : une seule personne ne peut plus les atteindre.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.place_order(text,text,text,text,jsonb)'::regprocedure);
  if position('>= 60 then' in d) > 0 then execute replace(d, '>= 60 then', '>= 300 then'); end if;
  d := pg_get_functiondef('public.report_product(bigint,text)'::regprocedure);
  if position('>= 30 then' in d) > 0 then execute replace(d, '>= 30 then', '>= 200 then'); end if;
end $$;

-- ---------- 2. Un vendeur ne peut plus effacer un produit bloqué ou signalé ----------
create or replace function public.protect_product()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.order_items where product_id = old.id and status in ('nouvelle','confirmee')) then
    raise exception 'Ce produit a une commande en cours : masquez-le au lieu de le supprimer';
  end if;
  if auth.uid() is not null and not public.is_admin() then
    if old.blocked then
      raise exception 'Produit bloqué : seul l''administrateur peut le supprimer';
    end if;
    if exists(select 1 from public.product_reports where product_id = old.id and not handled) then
      raise exception 'Ce produit a un signalement en attente : masquez-le en attendant son examen';
    end if;
  end if;
  return old;
end $$;

-- ---------- 3. Produit bloqué non recopiable, photos de votre boutique uniquement ----------
create or replace function public.securiser_produit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'UPDATE' then
    if old.blocked and new.name is distinct from old.name then
      raise exception 'Produit bloqué : contactez la boutique pour changer son nom';
    end if;
  end if;
  if new.published then
    if exists(select 1 from public.products b where b.vendor_id = new.vendor_id and b.blocked
              and b.id is distinct from new.id and lower(trim(b.name)) = lower(trim(new.name))) then
      raise exception 'Un produit du même nom est bloqué : contactez la boutique';
    end if;
    -- adresse de VOTRE projet Supabase : à changer ici si vous changez de projet
    if (tg_op = 'INSERT' or not old.published or new.image is distinct from old.image)
       and not starts_with(new.image, 'https://zuqqajwxqwaflumrlhhs.supabase.co/storage/v1/object/public/produits/') then
      raise exception 'Produit à corriger : photo du produit envoyée depuis ce formulaire';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists produit_securite on public.products;
create trigger produit_securite before insert or update on public.products
  for each row execute function public.securiser_produit();

-- ---------- 4. Au plus 500 photos par vendeur ----------
create or replace function public.quota_photos_ok()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() or (select count(*) from storage.objects
    where bucket_id = 'produits' and starts_with(name, auth.uid()::text || '/')) < 500
$$;
drop policy if exists photos_quota on storage.objects;
create policy photos_quota on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'produits' or public.quota_photos_ok());

revoke execute on function public.empreinte_visiteur(), public.limiter_commandes(), public.limiter_signalements(),
  public.securiser_produit(), public.quota_photos_ok() from public, anon, authenticated;
grant execute on function public.quota_photos_ok() to authenticated;

commit;

-- Résultat attendu : une ligne avec trois fois « true »
select position('>= 300 then' in pg_get_functiondef('public.place_order(text,text,text,text,jsonb)'::regprocedure)) > 0 as limite_commandes,
       exists(select 1 from pg_trigger where tgname = 'produit_securite') as produits_proteges,
       exists(select 1 from pg_policies where policyname = 'photos_quota') as limite_photos;
