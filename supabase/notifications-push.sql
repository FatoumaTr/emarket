-- Notifications push (vendeurs et administrateur) quand une commande arrive.
-- À lancer UNE fois dans Supabase : SQL Editor > New query > coller > Run.
-- Ensuite : réglez l'adresse et le mot secret avec le petit bloc indiqué tout en bas (à lancer à part, sans l'enregistrer dans un fichier).

create extension if not exists pg_net with schema extensions;

-- ---------- Appareils inscrits aux notifications ----------
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%' and char_length(endpoint) between 20 and 600),
  p256dh text not null check (char_length(p256dh) between 20 and 200),
  auth text not null check (char_length(auth) between 8 and 100),
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;   -- aucune lecture directe : tout passe par les fonctions ci-dessous

-- ---------- Réglages secrets du déclencheur (illisibles depuis le site) ----------
create table if not exists public.notif_config (cle text primary key, valeur text not null);
alter table public.notif_config enable row level security;
revoke all on public.notif_config from anon, authenticated;

-- ---------- Inscrire / retirer l'appareil de la personne connectée ----------
create or replace function public.enregistrer_push(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and active and role in ('vendor', 'admin')) then
    raise exception 'Action non autorisée';
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;      -- un téléphone partagé passe au dernier connecté
  delete from public.push_subscriptions where user_id = auth.uid()
    and id not in (select id from public.push_subscriptions where user_id = auth.uid() order by created_at desc limit 4);  -- 5 appareils au plus
  insert into public.push_subscriptions(user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth);
end $$;

create or replace function public.retirer_push(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke all on function public.enregistrer_push(text, text, text), public.retirer_push(text) from public, anon;
grant execute on function public.enregistrer_push(text, text, text), public.retirer_push(text) to authenticated;

-- ---------- Déclencheur : une commande complète vient d'être enregistrée ----------
-- (place_order met le total à jour en DERNIER, une fois toutes les lignes créées : un seul envoi par commande)
create or replace function public.notifier_commande()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text; v_vendeurs uuid[];
begin
  select valeur into v_url from public.notif_config where cle = 'url';
  select valeur into v_secret from public.notif_config where cle = 'secret';
  if v_url is null or v_secret is null or char_length(v_secret) < 16 then return new; end if;  -- pas encore réglé : rien n'est envoyé
  select array_agg(distinct vendor_id) into v_vendeurs from public.order_items where order_id = new.id;
  perform net.http_post(url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notif-secret', v_secret),
    body := jsonb_build_object('commande', new.id, 'vendeurs', to_jsonb(coalesce(v_vendeurs, '{}'::uuid[]))),
    timeout_milliseconds := 3000);
  return new;
exception when others then
  return new;      -- une panne de notification ne doit JAMAIS bloquer une commande
end $$;
revoke all on function public.notifier_commande() from public, anon, authenticated;

drop trigger if exists commande_notif on public.orders;
create trigger commande_notif after update of total on public.orders
  for each row when (old.total = 0 and new.total > 0) execute function public.notifier_commande();


-- ---------- Alertes administrateur : nouvelle demande de vendeur, demande de changement de nom ----------
create or replace function public.notifier_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  select valeur into v_url from public.notif_config where cle = 'url';
  select valeur into v_secret from public.notif_config where cle = 'secret';
  if v_url is null or v_secret is null or char_length(v_secret) < 16 then return new; end if;
  perform net.http_post(url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notif-secret', v_secret),
    body := jsonb_build_object('type', tg_argv[0], 'vendeurs', '[]'::jsonb), timeout_milliseconds := 3000);
  return new;
exception when others then
  return new;
end $$;
revoke all on function public.notifier_admin() from public, anon, authenticated;

do $$ begin
  if to_regclass('public.vendor_applications') is not null then
    drop trigger if exists demande_notif on public.vendor_applications;
    create trigger demande_notif after insert on public.vendor_applications
      for each row execute function public.notifier_admin('demande');
  end if;
  if to_regclass('public.name_changes') is not null then
    drop trigger if exists nom_notif on public.name_changes;
    create trigger nom_notif after insert on public.name_changes
      for each row execute function public.notifier_admin('nom');
  end if;
end $$;

notify pgrst, 'reload schema';

-- NE METTEZ PAS le mot secret dans ce fichier (il est publié sur GitHub). Il se règle à part, directement dans le SQL Editor :
--   insert into public.notif_config(cle, valeur) values
--     ('url', 'https://zuqqajwxqwaflumrlhhs.supabase.co/functions/v1/notifier'),
--     ('secret', 'UN-MOT-SECRET-LONG-INVENTE-PAR-VOUS')
--   on conflict (cle) do update set valeur = excluded.valeur;

select to_regclass('public.push_subscriptions') is not null as table_push,
       to_regprocedure('public.enregistrer_push(text,text,text)') is not null as fonction_push,
       exists(select 1 from pg_trigger where tgname = 'commande_notif') as declencheur,
       exists(select 1 from pg_trigger where tgname = 'demande_notif') as alerte_demandes,
       exists(select 1 from public.notif_config where cle = 'secret') as secret_regle;
