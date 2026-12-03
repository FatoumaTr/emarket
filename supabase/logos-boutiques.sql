-- ============================================================
--  EMarket : photo de profil (logo) des boutiques + page « Boutiques ».
--  À exécuter APRÈS securite.sql et photos-multiples.sql
--  (SQL Editor > coller tout > Run).
--  Ne supprime aucune donnée. Peut être relancé sans risque.
-- ============================================================
begin;

-- 1. Une colonne pour le logo (vide au départ)
alter table public.profiles add column if not exists logo text not null default '';
alter table public.profiles drop constraint if exists profiles_logo_check;
alter table public.profiles add constraint profiles_logo_check check (char_length(logo) <= 300);

-- 2. Le vendeur change SEULEMENT son logo, et SEULEMENT avec une photo envoyée depuis l'application
create or replace function public.definir_logo(p_url text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare chemin text;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and active) then
    raise exception 'Action non autorisée';
  end if;
  if coalesce(p_url, '') = '' then
    update public.profiles set logo = '' where id = auth.uid();
    return;
  end if;
  chemin := substring(p_url from '^https://zuqqajwxqwaflumrlhhs\.supabase\.co/storage/v1/object/public/produits/([0-9a-f-]+/[0-9a-f-]+\.jpg)$');
  if chemin is null or split_part(chemin, '/', 1) <> auth.uid()::text
     or not exists (select 1 from storage.objects o where o.bucket_id = 'produits' and o.name = chemin) then
    raise exception 'Logo à corriger : photo envoyée depuis ce formulaire';
  end if;
  update public.profiles set logo = p_url where id = auth.uid();
end $$;
revoke all on function public.definir_logo(text) from public, anon, authenticated;
grant execute on function public.definir_logo(text) to authenticated;

-- 3. La liste publique des boutiques montre aussi le logo (jamais l'e-mail ni le téléphone)
create or replace view public.shops as select id, shop_name, logo from public.profiles where active;
revoke all on public.shops from anon, authenticated;
grant select on public.shops to anon, authenticated;

commit;

notify pgrst, 'reload schema';

-- Résultat attendu : une ligne avec trois fois « true »
select exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'logo') as colonne_logo,
       to_regprocedure('public.definir_logo(text)') is not null as fonction_logo,
       exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'shops' and column_name = 'logo') as liste_boutiques;
