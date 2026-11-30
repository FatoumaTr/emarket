-- ============================================================
--  EMarket : gestion des commandes. À exécuter UNE FOIS, APRÈS migration-v2.sql
--  (SQL Editor > coller tout le fichier > Run). Ne supprime aucune donnée.
-- ============================================================
begin;

-- Seul le vendeur de l'article le fait avancer (l'administrateur : uniquement ses propres articles).
create or replace function public.set_item_status(p_item bigint, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare it public.order_items%rowtype;
begin
  select * into it from public.order_items where id = p_item for update;
  if not found or not coalesce(public.is_seller() and it.vendor_id = auth.uid(), false) then
    raise exception 'Action non autorisée';
  end if;
  if not coalesce((it.status = 'nouvelle'  and p_status in ('confirmee','refusee'))
               or (it.status = 'confirmee' and p_status in ('livree','annulee')), false) then
    raise exception 'Changement de statut impossible';
  end if;
  if p_status = 'annulee' and it.payment_status = 'paye' then
    raise exception 'Article marqué payé : annulez d''abord le paiement';
  end if;
  if p_status = 'confirmee' then
    update public.products set stock = stock - it.quantity where id = it.product_id and stock >= it.quantity;
    if not found then raise exception 'Stock insuffisant : mettez à jour le stock du produit'; end if;
  elsif p_status = 'annulee' then
    update public.products set stock = least(stock + it.quantity, 100000) where id = it.product_id;
  end if;
  update public.order_items set status = p_status,
    delivered_at = case when p_status = 'livree' then now() end,
    commission = case when p_status = 'livree' and exists(select 1 from public.profiles where id = it.vendor_id and role = 'vendor')
      then round(it.unit_price::numeric * it.quantity * public.taux_commission() / 100)::int else 0 end
  where id = p_item;
end $$;

create or replace function public.set_item_payment(p_item bigint, p_paid boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare it public.order_items%rowtype;
begin
  select * into it from public.order_items where id = p_item for update;
  if not found or not coalesce(public.is_seller() and it.vendor_id = auth.uid(), false) then
    raise exception 'Action non autorisée';
  end if;
  if p_paid is null or it.status not in ('confirmee','livree') then raise exception 'Confirmez d''abord la commande'; end if;
  update public.order_items set payment_status = case when p_paid then 'paye' else 'non_paye' end,
    paid_at = case when p_paid then now() end where id = p_item;
end $$;

-- Corriger une information saisie par erreur (confirmée à l'écran par le vendeur).
create function public.correct_item(p_item bigint, p_status text, p_paid boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare it public.order_items%rowtype;
begin
  select * into it from public.order_items where id = p_item for update;
  if not found or not coalesce(public.is_seller() and it.vendor_id = auth.uid(), false) then
    raise exception 'Action non autorisée';
  end if;
  if p_paid is null or not coalesce(p_status = it.status
       or (it.status = 'confirmee' and p_status = 'nouvelle')
       or (it.status = 'livree'    and p_status = 'confirmee')
       or (it.status = 'refusee'   and p_status = 'nouvelle')
       or (it.status = 'annulee'   and p_status = 'confirmee'), false) then
    raise exception 'Correction impossible';
  end if;
  if p_paid and p_status not in ('confirmee','livree') then
    raise exception 'Un paiement ne peut être noté que sur une commande confirmée ou livrée';
  end if;
  if it.status = 'livree' and p_status <> 'livree' and it.commission > 0 then
    raise exception 'Une commission est liée à cette livraison : contactez la boutique';
  end if;
  if it.status = 'confirmee' and p_status = 'nouvelle' then
    update public.products set stock = least(stock + it.quantity, 100000) where id = it.product_id;
  elsif it.status = 'annulee' and p_status = 'confirmee' then
    update public.products set stock = stock - it.quantity where id = it.product_id and stock >= it.quantity;
    if not found then raise exception 'Stock insuffisant : mettez à jour le stock du produit'; end if;
  end if;
  update public.order_items set status = p_status,
    delivered_at = case when p_status = 'livree' then delivered_at end,
    payment_status = case when p_paid then 'paye' else 'non_paye' end,
    paid_at = case when p_paid then coalesce(paid_at, now()) end
  where id = p_item;
end $$;
revoke execute on function public.correct_item(bigint,text,boolean) from public, anon, authenticated;
grant execute on function public.correct_item(bigint,text,boolean) to authenticated;

-- ---------- Nettoyage de l'historique (administrateur uniquement) ----------
create function public.admin_delete_item(p_item bigint, p_restock boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare it public.order_items%rowtype;
begin
  if not public.is_admin() then raise exception 'Action non autorisée'; end if;
  select * into it from public.order_items where id = p_item for update;
  if not found then raise exception 'Commande introuvable'; end if;
  perform 1 from public.orders where id = it.order_id for update;
  if p_restock and it.status in ('confirmee','livree') then
    update public.products set stock = least(stock + it.quantity, 100000) where id = it.product_id;
  end if;
  delete from public.order_items where id = p_item;
  if exists(select 1 from public.order_items where order_id = it.order_id) then
    update public.orders set total = (select sum(unit_price::bigint * quantity) from public.order_items where order_id = it.order_id)
    where id = it.order_id;
  else
    delete from public.orders where id = it.order_id;
  end if;
end $$;

create function public.admin_delete_application(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Action non autorisée'; end if;
  delete from public.vendor_applications where id = p_id;
  if not found then raise exception 'Demande introuvable'; end if;
end $$;

revoke execute on function public.admin_delete_item(bigint,boolean), public.admin_delete_application(bigint) from public, anon, authenticated;
grant execute on function public.admin_delete_item(bigint,boolean), public.admin_delete_application(bigint) to authenticated;

commit;
