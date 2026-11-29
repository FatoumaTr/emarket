-- 1) Créez votre compte dans Supabase > Authentication > Users > Add user
-- 2) Remplacez l'e-mail, le nom et le numéro ci-dessous, puis exécutez.
insert into public.profiles (id, email, shop_name, phone, role)
select id, email, 'Chez Fatima', '+221 00 000 00 00', 'admin'
from auth.users where email = 'votre-email@exemple.com';
