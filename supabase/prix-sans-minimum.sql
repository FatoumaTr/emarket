-- EMarket : prix sans minimum de 50 (seul plancher : 1, dans la monnaie du vendeur).
-- Remplace seulement la règle de contrôle des produits. Ne supprime et ne modifie AUCUNE donnée.
-- À lancer UNE FOIS dans Supabase > SQL Editor, AVANT de publier le site (ordre : SQL, puis site).
-- Peut être relancé sans danger.

create or replace function public.control_product() returns trigger
language plpgsql security definer set search_path = '' as $$
declare pb text[] := '{}'; chemin text; moderateur boolean := auth.uid() is null or public.is_admin();
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    if not moderateur and (new.blocked or new.blocked_reason <> '') then raise exception 'Action non autorisée'; end if;
  elsif not moderateur then
    new.created_at := old.created_at;
    if new.blocked is distinct from old.blocked or new.blocked_reason is distinct from old.blocked_reason then
      raise exception 'Action non autorisée';
    end if;
  end if;
  if new.blocked and new.published then
    if moderateur then new.published := false;
    else raise exception 'Produit bloqué par l''administrateur : %', coalesce(nullif(new.blocked_reason,''), 'contactez la boutique');
    end if;
  end if;
  -- contrôle à la publication, ou quand le contenu d'un produit publié change (pas pour un simple stock)
  if new.published then
    if tg_op = 'INSERT' or not old.published
       or (new.name, new.description, new.category_id, new.price, new.old_price, new.image, new.vendor_id)
          is distinct from (old.name, old.description, old.category_id, old.price, old.old_price, old.image, old.vendor_id) then
      if char_length(trim(new.name)) < 3 then pb := array_append(pb, 'nom de 3 caractères minimum'); end if;
      if char_length(trim(new.description)) < 20 then pb := array_append(pb, 'description de 20 caractères minimum'); end if;
      if not exists(select 1 from public.categories where id = new.category_id) then pb := array_append(pb, 'catégorie existante'); end if;
      if new.price is null or new.price < 1 then pb := array_append(pb, 'prix de 1 minimum'); end if;
      if new.old_price is not null and new.old_price <= new.price then pb := array_append(pb, 'ancien prix supérieur au prix actuel'); end if;
      if new.stock is null or new.stock < 0 then pb := array_append(pb, 'stock positif ou nul'); end if;
      chemin := substring(new.image from '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/produits/([0-9a-f-]+/[0-9a-f-]+\.jpg)$');
      if chemin is null or not exists(
           select 1 from storage.objects o where o.bucket_id = 'produits' and o.name = chemin
           and (split_part(chemin,'/',1) = new.vendor_id::text
                or exists(select 1 from public.profiles a where a.id::text = split_part(chemin,'/',1) and a.role = 'admin'))) then
        pb := array_append(pb, 'photo du produit envoyée depuis ce formulaire');
      end if;
      if array_length(pb,1) > 0 then raise exception 'Produit à corriger : %', array_to_string(pb, ' ; '); end if;
    end if;
  end if;
  return new;
end $$;

-- Les droits restent inchangés (la fonction n'est appelable que par le déclencheur).
revoke execute on function public.control_product() from public, anon, authenticated;

-- Vérification : doit renvoyer deux fois « true » puis « false ».
select position('prix de 1 minimum' in pg_get_functiondef('public.control_product()'::regprocedure)) > 0 as regle_1_presente,
       position('< 1 then' in pg_get_functiondef('public.control_product()'::regprocedure)) > 0 as plancher_1,
       position('< 50' in pg_get_functiondef('public.control_product()'::regprocedure)) > 0 as ancien_minimum_encore_la;
