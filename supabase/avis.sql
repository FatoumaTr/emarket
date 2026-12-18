-- =====================================================================
-- EMarket : avis clients (version 1)
-- À lancer dans Supabase > SQL Editor, AVANT de publier le site.
-- Ne supprime ni ne modifie aucune donnée existante : il ajoute une table
-- et cinq fonctions. track_order() n'est pas touchée.
-- Peut être relancé sans danger (create ... if not exists / create or replace).
-- Tout est dans une seule transaction : en cas d'erreur, rien n'est appliqué.
-- =====================================================================

begin;

-- ---------- 1. La table des avis ----------
create table if not exists public.reviews (
  id            bigint generated always as identity primary key,
  order_item_id bigint not null unique references public.order_items(id) on delete cascade,
  product_id    bigint not null references public.products(id) on delete cascade,
  vendor_id     uuid   not null references public.profiles(id),
  rating        smallint not null check (rating between 1 and 5),
  comment       text not null default '' check (char_length(comment) <= 300),
  display_name  text not null check (char_length(display_name) between 1 and 30),
  hidden        boolean not null default false,
  source        text,
  created_at    timestamptz not null default now()
);
create index if not exists reviews_produit_idx on public.reviews (product_id, created_at desc) where not hidden;
create index if not exists reviews_vendeur_idx on public.reviews (vendor_id, created_at desc);
create index if not exists reviews_source_idx  on public.reviews (source, created_at);
create index if not exists reviews_date_idx    on public.reviews (created_at);

-- ---------- 2. Droits : personne n'écrit directement, tout passe par les fonctions ----------
alter table public.reviews enable row level security;
revoke all on public.reviews from anon, authenticated;
-- colonnes publiques seulement : ni source, ni order_item_id, ni vendor_id
grant select (id, product_id, rating, comment, display_name, hidden, created_at) on public.reviews to anon, authenticated;
grant select (vendor_id) on public.reviews to authenticated;

drop policy if exists avis_publics on public.reviews;
create policy avis_publics on public.reviews for select to anon, authenticated
  using (not hidden);
drop policy if exists avis_admin on public.reviews;
create policy avis_admin on public.reviews for select to authenticated
  using (public.is_admin());

-- ---------- 3. Limite d'envoi (même principe que les signalements) ----------
create or replace function public.limiter_avis()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(724004);   -- deux envois simultanés ne dépassent pas les plafonds
  new.source := public.empreinte_visiteur();
  if new.source is not null and (select count(*) from public.reviews
       where source = new.source and created_at > now() - interval '1 hour') >= 15 then
    raise exception 'Trop d''avis envoyés depuis cette connexion. Réessayez plus tard.';
  end if;
  if (select count(*) from public.reviews where created_at > now() - interval '1 hour') >= 300 then
    raise exception 'Trop d''avis pour le moment. Réessayez plus tard.';
  end if;
  return new;
end $$;
drop trigger if exists avis_limite on public.reviews;
revoke execute on function public.limiter_avis() from public, anon, authenticated;
create trigger avis_limite before insert on public.reviews
  for each row execute function public.limiter_avis();

-- ---------- 4. Articles livrés d'une commande, avec l'avis déjà donné ----------
-- Même vérification que track_order : référence + téléphone (nettoyé).
create or replace function public.avis_a_donner(p_ref text, p_phone text)
returns table(item_id bigint, product_id bigint, product_name text, rating smallint, comment text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.product_id, i.product_name, r.rating, r.comment
  from public.orders o
  join public.order_items i on i.order_id = o.id
  left join public.reviews r on r.order_item_id = i.id
  where o.reference = upper(trim(coalesce(p_ref, '')))
    and o.phone = regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g')
    and i.status = 'livree'
    and i.product_id is not null
  order by i.id
$$;
revoke execute on function public.avis_a_donner(text, text) from public, anon, authenticated;
grant execute on function public.avis_a_donner(text, text) to anon, authenticated;

-- ---------- 5. Donner un avis ----------
create or replace function public.donner_avis(p_ref text, p_phone text, p_item bigint, p_rating int, p_comment text, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  it public.order_items%rowtype;
  -- espaces normalisés, puis caractères de contrôle, invisibles et d'inversion de sens de lecture retirés
  v_comment text := btrim(regexp_replace(regexp_replace(coalesce(p_comment, ''), '\s+', ' ', 'g'), '[\u0001-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]', '', 'g'));
  v_name text := btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'), '[\u0001-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]', '', 'g'));
begin
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Choisissez une note de 1 à 5'; end if;
  if char_length(v_comment) > 300 then raise exception 'Commentaire trop long (300 caractères au plus)'; end if;
  if char_length(v_name) not between 1 and 30 then raise exception 'Indiquez votre prénom (30 caractères au plus)'; end if;

  -- un seul message pour tout refus d'accès : on ne laisse pas deviner une référence
  select i.* into it
  from public.orders o join public.order_items i on i.order_id = o.id
  where i.id = p_item
    and o.reference = upper(trim(coalesce(p_ref, '')))
    and o.phone = regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g')
    and i.status = 'livree'
    and i.product_id is not null
  for share of i;
  if not found then raise exception 'Cet article ne peut pas être noté'; end if;

  begin
    insert into public.reviews(order_item_id, product_id, vendor_id, rating, comment, display_name)
    values (it.id, it.product_id, it.vendor_id, p_rating, v_comment, v_name);
  exception when unique_violation then
    raise exception 'Vous avez déjà donné votre avis sur cet article';
  end;
end $$;
revoke execute on function public.donner_avis(text, text, bigint, int, text, text) from public, anon, authenticated;
grant execute on function public.donner_avis(text, text, bigint, int, text, text) to anon, authenticated;

-- ---------- 6. Moyenne et nombre d'avis par produit ----------
create or replace function public.resume_avis()
returns table(product_id bigint, moyenne numeric, nombre int)
language sql stable security definer set search_path = '' as $$
  select r.product_id, round(avg(r.rating)::numeric, 1), count(*)::int
  from public.reviews r
  where not r.hidden
  group by r.product_id
$$;
revoke execute on function public.resume_avis() from public, anon, authenticated;
grant execute on function public.resume_avis() to anon, authenticated;

-- ---------- 7. Masquer ou réafficher un avis (administratrice seulement) ----------
create or replace function public.masquer_avis(p_id bigint, p_hidden boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Action non autorisée'; end if;
  if p_hidden is null then raise exception 'Choix invalide'; end if;
  update public.reviews set hidden = p_hidden where id = p_id;
  if not found then raise exception 'Avis introuvable'; end if;
end $$;
revoke execute on function public.masquer_avis(bigint, boolean) from public, anon, authenticated;
grant execute on function public.masquer_avis(bigint, boolean) to authenticated;

commit;

-- ---------- Vérification : les trois valeurs doivent être true, true, true ----------
select (select count(*) = 5 from information_schema.routines where routine_schema = 'public'
          and routine_name in ('limiter_avis','avis_a_donner','donner_avis','resume_avis','masquer_avis')) as fonctions_ok,
       (select relrowsecurity from pg_class where oid = 'public.reviews'::regclass) as rls_active,
       not has_table_privilege('anon', 'public.reviews', 'insert') as ecriture_directe_fermee;
