-- ============================================================
--  EMarket : lien d'accès vendeur valable jusqu'au premier clic
--  (au lieu d'expirer après 1 heure).
--  À exécuter dans Supabase > SQL Editor > Run, AVANT de redéployer la fonction « vendeurs ».
--  Ne supprime aucune donnée. Peut être relancé sans risque.
-- ============================================================
begin;

-- Les liens sont gardés SOUS FORME CHIFFRÉE (on ne peut pas retrouver le lien depuis cette table).
create table if not exists public.access_links (
  token_hash text primary key check (char_length(token_hash) = 64),
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at    timestamptz
);
create index if not exists access_links_user_idx on public.access_links(user_id);

-- Personne n'y accède depuis le site : seule la fonction serveur « vendeurs » peut la lire.
alter table public.access_links enable row level security;
revoke all on public.access_links from anon, authenticated;

commit;

-- Résultat attendu : « true »
select to_regclass('public.access_links') is not null as liens_acces;
