-- Période de lancement : aucune commission jusqu'au 28 février 2027 inclus, puis 2 %.
-- À exécuter dans Supabase > SQL Editor. Peut être relancé pour changer la date
-- (mettez alors la même date dans js/config.js, DEBUT_COMMISSION).
create or replace function public.taux_commission() returns int
language sql stable set search_path = '' as $$
  select case when now() < timestamptz '2027-03-01 00:00:00+00' then 0 else 2 end
$$;
select public.taux_commission() as taux_actuel;
