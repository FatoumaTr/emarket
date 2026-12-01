-- EMarket : un candidat vendeur peut choisir plusieurs catégories.
-- À exécuter une fois dans Supabase > SQL Editor (relançable sans risque).
begin;
alter table public.vendor_applications drop constraint if exists vendor_applications_category_check;
alter table public.vendor_applications add constraint vendor_applications_category_check
  check (char_length(category) between 2 and 500);
commit;

-- Résultat attendu : une ligne avec « true »
select pg_get_constraintdef(oid) like '%500%' as plusieurs_categories
from pg_constraint where conname = 'vendor_applications_category_check';
