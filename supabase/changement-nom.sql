-- Changement du nom de boutique : le vendeur DEMANDE (avec un motif), l'administrateur valide.
-- À lancer dans Supabase > SQL Editor (peut être relancé sans risque).

create table if not exists public.name_changes (
  id bigint generated always as identity primary key,
  vendor_id uuid not null references public.profiles(id) on delete cascade,
  old_name text not null,
  new_name text not null check (char_length(new_name) between 2 and 60),
  reason text not null check (char_length(reason) between 10 and 300),
  status text not null default 'en_attente' check (status in ('en_attente', 'acceptee', 'refusee')),
  admin_reason text not null default '' check (char_length(admin_reason) <= 300),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
create unique index if not exists name_changes_une_en_attente on public.name_changes(vendor_id) where status = 'en_attente';
alter table public.name_changes enable row level security;
revoke all on public.name_changes from anon, authenticated;
grant select on public.name_changes to authenticated;
drop policy if exists nom_lecture on public.name_changes;
create policy nom_lecture on public.name_changes for select to authenticated
  using (vendor_id = auth.uid() or public.is_admin());      -- aucune écriture directe : tout passe par les fonctions

-- Le vendeur demande un nouveau nom
create or replace function public.demander_changement_nom(p_nom text, p_motif text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
        v_motif text := btrim(coalesce(p_motif, ''));
        v_ancien text;
begin
  select shop_name into v_ancien from public.profiles where id = auth.uid() and active and role = 'vendor';
  if v_ancien is null then raise exception 'Action non autorisée'; end if;
  if char_length(v_nom) not between 2 and 60 then raise exception 'Le nom doit contenir entre 2 et 60 caractères'; end if;
  if v_nom ~* '(https?://|www\.|@|[0-9]([ .-]*[0-9]){7,})' then raise exception 'Pas de numéro de téléphone, de lien ni d''e-mail dans le nom'; end if;
  if lower(v_nom) = lower(v_ancien) then raise exception 'C''est déjà le nom de votre boutique'; end if;
  if char_length(v_motif) not between 10 and 300 then raise exception 'Expliquez le motif du changement (10 à 300 caractères)'; end if;
  if exists(select 1 from public.name_changes where vendor_id = auth.uid() and status = 'en_attente') then
    raise exception 'Une demande est déjà en cours d''examen';
  end if;
  if exists(select 1 from public.name_changes where vendor_id = auth.uid() and status = 'acceptee' and decided_at > now() - interval '30 days') then
    raise exception 'Le nom a déjà été changé il y a moins de 30 jours';
  end if;
  if exists(select 1 from public.profiles where id <> auth.uid() and lower(btrim(shop_name)) = lower(v_nom))
     or exists(select 1 from public.name_changes where vendor_id <> auth.uid() and status = 'en_attente' and lower(new_name) = lower(v_nom)) then
    raise exception 'Ce nom est déjà pris par une autre boutique';
  end if;
  insert into public.name_changes(vendor_id, old_name, new_name, reason) values (auth.uid(), v_ancien, v_nom, v_motif);
end $$;

-- L'administrateur accepte ou refuse
create or replace function public.decider_changement_nom(p_id bigint, p_accepter boolean, p_motif text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.name_changes%rowtype; v_motif text := btrim(coalesce(p_motif, ''));
begin
  if not public.is_admin() then raise exception 'Action non autorisée'; end if;
  select * into c from public.name_changes where id = p_id for update;
  if not found or c.status <> 'en_attente' then raise exception 'Cette demande a déjà été traitée'; end if;
  if char_length(v_motif) > 300 then raise exception 'Motif trop long'; end if;
  if p_accepter then
    if exists(select 1 from public.profiles where id <> c.vendor_id and lower(btrim(shop_name)) = lower(c.new_name)) then
      raise exception 'Ce nom est maintenant pris par une autre boutique : refusez la demande';
    end if;
    update public.profiles set shop_name = c.new_name where id = c.vendor_id;
  elsif char_length(v_motif) < 3 then
    raise exception 'Indiquez le motif du refus';
  end if;
  update public.name_changes set status = case when p_accepter then 'acceptee' else 'refusee' end,
    admin_reason = v_motif, decided_at = now(), decided_by = auth.uid() where id = p_id;
end $$;

revoke all on function public.demander_changement_nom(text, text), public.decider_changement_nom(bigint, boolean, text) from public, anon;
grant execute on function public.demander_changement_nom(text, text), public.decider_changement_nom(bigint, boolean, text) to authenticated;

-- L'administrateur change directement le nom de SA boutique (sans validation)
create or replace function public.renommer_ma_boutique(p_nom text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
begin
  if not public.is_admin() then raise exception 'Action non autorisée'; end if;
  if char_length(v_nom) not between 2 and 60 then raise exception 'Le nom doit contenir entre 2 et 60 caractères'; end if;
  if v_nom ~* '(https?://|www\.|@|[0-9]([ .-]*[0-9]){7,})' then raise exception 'Pas de numéro de téléphone, de lien ni d''e-mail dans le nom'; end if;
  if exists(select 1 from public.profiles where id <> auth.uid() and lower(btrim(shop_name)) = lower(v_nom))
     or exists(select 1 from public.name_changes where status = 'en_attente' and lower(new_name) = lower(v_nom)) then
    raise exception 'Ce nom est déjà pris par une autre boutique';
  end if;
  update public.profiles set shop_name = v_nom where id = auth.uid();
end $$;
revoke all on function public.renommer_ma_boutique(text) from public, anon;
grant execute on function public.renommer_ma_boutique(text) to authenticated;
-- Alerte push à l'administrateur (si les notifications sont installées : voir notifications-push.sql)
do $$ begin
  if to_regprocedure('public.notifier_admin()') is not null then
    drop trigger if exists nom_notif on public.name_changes;
    create trigger nom_notif after insert on public.name_changes
      for each row execute function public.notifier_admin('nom');
  end if;
end $$;
notify pgrst, 'reload schema';

select to_regclass('public.name_changes') is not null as table_noms,
       to_regprocedure('public.demander_changement_nom(text,text)') is not null as fonction_demande,
       to_regprocedure('public.decider_changement_nom(bigint,boolean,text)') is not null as fonction_decision,
       to_regprocedure('public.renommer_ma_boutique(text)') is not null as fonction_admin;
