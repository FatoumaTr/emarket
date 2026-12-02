-- EMarket : plusieurs photos par produit (la photo principale + 4 autres au plus).
-- À exécuter une fois dans Supabase > SQL Editor (relançable sans risque).
begin;

alter table public.products add column if not exists images text[] not null default '{}';
alter table public.products drop constraint if exists products_images_check;
alter table public.products add constraint products_images_check
  check (cardinality(images) <= 4 and char_length(array_to_string(images, ' ')) <= 2000);

-- Une photo supplémentaire doit venir de VOTRE stockage et du dossier de la boutique concernée.
create or replace function public.controler_photos()
returns trigger language plpgsql security definer set search_path = '' as $$
declare u text; chemin text;
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'UPDATE' and new.images is not distinct from old.images then return new; end if;
  foreach u in array new.images loop
    -- adresse de VOTRE projet Supabase : à changer ici si vous changez de projet
    chemin := substring(u from '^https://zuqqajwxqwaflumrlhhs\.supabase\.co/storage/v1/object/public/produits/([0-9a-f-]+/[0-9a-f-]+\.jpg)$');
    if chemin is null or split_part(chemin, '/', 1) <> new.vendor_id::text
       or not exists(select 1 from storage.objects o where o.bucket_id = 'produits' and o.name = chemin) then
      raise exception 'Produit à corriger : photos envoyées depuis ce formulaire';
    end if;
  end loop;
  return new;
end $$;
revoke execute on function public.controler_photos() from public, anon, authenticated;
drop trigger if exists produit_photos on public.products;
create trigger produit_photos before insert or update on public.products
  for each row execute function public.controler_photos();

commit;

-- Résultat attendu : une ligne avec « true »
select exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'products' and column_name = 'images')
   and exists(select 1 from pg_trigger where tgname = 'produit_photos') as photos_multiples;
