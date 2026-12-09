-- EMarket : pays, région, ville et quartier des boutiques (version internationale)
-- À coller dans Supabase > SQL Editor > Run. Peut être relancé sans danger.
-- Les boutiques existantes passent au Sénégal ; chaque vendeur peut ensuite préciser sa région et sa ville dans « Mon compte ».
begin;

-- 1. Colonnes (rien n'est supprimé)
alter table public.profiles
  add column if not exists country text not null default 'SN',
  add column if not exists region text not null default '',
  add column if not exists city text not null default '';
alter table public.vendor_applications
  add column if not exists country text not null default 'SN',
  add column if not exists region text not null default '',
  add column if not exists district text not null default '';

alter table public.profiles drop constraint if exists profil_lieu_check;
alter table public.profiles add constraint profil_lieu_check
  check (country ~ '^[A-Z]{2}$' and char_length(region) <= 60 and char_length(city) <= 80);
alter table public.vendor_applications drop constraint if exists demande_lieu_check;
alter table public.vendor_applications add constraint demande_lieu_check
  check (country ~ '^[A-Z]{2}$' and char_length(region) <= 60 and char_length(district) <= 80);

-- 2. Liste des pays acceptés (pour en ajouter un : ajoutez son code ici ET dans js/pays.js)
create or replace function public.pays_acceptes() returns text[]
language sql immutable set search_path = '' as $$ select array['SN','ML','CI','BF','GN','MA','FR','CA'] $$;

-- 3. « Devenir vendeur » : reçoit aussi le pays, la région, la ville et le quartier
create or replace function public.submit_application(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p->>'email','')));
  v_phone text := regexp_replace(coalesce(p->>'telephone',''), '[^0-9+]', '', 'g');
  v_pays text := upper(trim(coalesce(nullif(p->>'pays',''), 'SN')));
  v_region text := trim(coalesce(p->>'region',''));
  v_quartier text := trim(coalesce(p->>'quartier',''));
  v_id bigint;
begin
  if coalesce(p->>'accord','') <> 'oui' then raise exception 'Vous devez accepter les règles'; end if;
  if not (v_pays = any (public.pays_acceptes())) then raise exception 'Ce pays n''est pas encore disponible'; end if;
  if char_length(v_region) not between 2 and 60 then raise exception 'Indiquez votre région (2 à 60 caractères)'; end if;
  if char_length(v_quartier) > 80 then raise exception 'Quartier trop long'; end if;
  perform pg_advisory_xact_lock(724002);
  if exists(select 1 from public.vendor_applications where email = v_email and status = 'en_attente') then return 0; end if;
  if (select count(*) from public.vendor_applications where phone = v_phone and created_at > now() - interval '30 minutes') >= 3 then
    raise exception 'Vous avez fait 3 demandes. Veuillez patienter 30 minutes avant de réessayer.';
  end if;
  if (select count(*) from public.vendor_applications where created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Trop de demandes pour le moment. Réessayez plus tard.';
  end if;
  begin
    insert into public.vendor_applications(full_name, email, phone, city, country, region, district, shop_name, category, products, experience, delivery)
    values (trim(p->>'nom'), v_email, v_phone, trim(p->>'ville'), v_pays, v_region, v_quartier, trim(p->>'boutique'), trim(p->>'categorie'),
            trim(p->>'produits'), trim(p->>'experience'), trim(p->>'livraison'))
    returning id into v_id;
  exception when check_violation or not_null_violation then
    raise exception 'Certaines réponses sont manquantes ou invalides (e-mail, téléphone ou longueur du texte)';
  end;
  return v_id;
end $$;

-- 4. Acceptation : la boutique reprend le pays, la région et la ville de la demande
create or replace function public.accept_application(p_id bigint, p_user uuid, p_admin uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.vendor_applications%rowtype; r text;
begin
  if not exists(select 1 from public.profiles where id = p_admin and role = 'admin' and active) then raise exception 'Action non autorisée'; end if;
  select * into a from public.vendor_applications where id = p_id for update;
  if not found or a.status <> 'en_attente' then raise exception 'Cette demande a déjà été traitée'; end if;
  if not exists(select 1 from auth.users where id = p_user and lower(email) = a.email) then raise exception 'Compte incohérent'; end if;
  select role into r from public.profiles where id = p_user;
  if r = 'admin' then raise exception 'Cet e-mail appartient à un administrateur'; end if;
  insert into public.profiles(id, email, shop_name, phone, country, region, city) values (p_user, a.email, a.shop_name, a.phone, a.country, a.region, a.city)
  on conflict (id) do update set active = true;
  update public.vendor_applications set status = 'acceptee', user_id = p_user, decided_by = p_admin, decided_at = now() where id = p_id;
end $$;

-- 5. Le vendeur (ou l'administratrice) règle le lieu de sa boutique dans « Mon compte »
create or replace function public.definir_lieu(p_pays text, p_region text, p_ville text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare pays text := upper(trim(coalesce(p_pays,''))); reg text := trim(coalesce(p_region,'')); vil text := trim(coalesce(p_ville,''));
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and active) then
    raise exception 'Action non autorisée';
  end if;
  if not (pays = any (public.pays_acceptes())) then raise exception 'Ce pays n''est pas encore disponible'; end if;
  if char_length(reg) not between 2 and 60 then raise exception 'Indiquez la région (2 à 60 caractères)'; end if;
  if char_length(vil) not between 2 and 80 then raise exception 'Indiquez la ville (2 à 80 caractères)'; end if;
  update public.profiles set country = pays, region = reg, city = vil where id = auth.uid();
end $$;

-- 6. La liste publique des boutiques montre le lieu (jamais l'e-mail ni le téléphone)
create or replace view public.shops as select id, shop_name, logo, bio, country, region, city from public.profiles where active;

-- 7. Droits : mêmes protections qu'avant
revoke all on function public.pays_acceptes() from public, anon, authenticated;
revoke execute on function public.submit_application(jsonb), public.accept_application(bigint,uuid,uuid) from public, anon, authenticated;
grant execute on function public.submit_application(jsonb), public.accept_application(bigint,uuid,uuid) to service_role;
revoke all on function public.definir_lieu(text, text, text) from public, anon, authenticated;
grant execute on function public.definir_lieu(text, text, text) to authenticated;
revoke all on public.shops from anon, authenticated;
grant select on public.shops to anon, authenticated;

commit;

-- Résultat attendu : une ligne avec quatre fois « true »
select (select count(*) from information_schema.columns where table_name = 'profiles' and column_name in ('country','region','city')) = 3 as profils,
       (select count(*) from information_schema.columns where table_name = 'vendor_applications' and column_name in ('country','region','district')) = 3 as demandes,
       position('country' in pg_get_viewdef('public.shops'::regclass)) > 0 as liste_boutiques,
       position('patienter 30 minutes' in pg_get_functiondef('public.submit_application(jsonb)'::regprocedure)) > 0 as limite_demandes;
