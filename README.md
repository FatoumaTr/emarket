# EMarket : guide

## Essayer tout de suite (démonstration)
Dézippez, puis double-cliquez sur `index.html`. Dans « Espace vendeur », les boutons
« Administrateur » et « Vendeuse » ouvrent les deux espaces sans mot de passe.
Les données restent dans votre navigateur. La démonstration n'est PAS sécurisée : ne la publiez pas pour vendre.

## Mettre la vraie boutique en ligne (environ 20 minutes)
1. Sur https://supabase.com, créez un nouveau projet (séparé de vos autres applications).
2. SQL Editor : collez tout `supabase/schema.sql`, puis Run.
3. Authentication > Sign In / Providers : désactivez « Allow new users to sign up ».
   Réglez la longueur minimale du mot de passe à 10.
4. Authentication > Users > Add user : créez votre compte (mot de passe long et unique, « Auto Confirm User »).
5. SQL Editor : ouvrez `supabase/creer-admin.sql`, mettez votre e-mail, votre nom, votre numéro, puis Run.
6. Dans `js/config.js` : renseignez SUPABASE_URL et SUPABASE_KEY (clé « publishable » ou « anon »),
   le nom de la boutique et votre numéro WhatsApp. N'utilisez JAMAIS la clé « secret » ou « service_role ».
7. Hébergez le dossier sur Netlify ou Cloudflare Pages (le fichier `_headers` y ajoute des protections ;
   GitHub Pages fonctionne aussi mais ignore ce fichier).

## Télécharger l'application sur un téléphone
Mettez d'abord le dossier en ligne en HTTPS (étape 7, ou https://app.netlify.com/drop pour un essai).
Ouvrez ensuite l'adresse sur le téléphone :
- Android (Chrome) : bouton « Télécharger l'application », ou menu ⋮ > « Installer l'application ».
- iPhone (Safari) : bouton Partager > « Sur l'écran d'accueil ».
L'installation est impossible depuis le fichier ouvert directement sur l'ordinateur.

## Recevoir les demandes « Devenir vendeur » par e-mail (Netlify)
1. Dans votre projet Netlify : Forms > Enable form detection.
2. Redéposez le dossier `EMarket` (la détection se fait au déploiement).
3. Forms > Submission notifications : ajoutez une notification e-mail pour le formulaire « vendeur »
   avec votre adresse, puis confirmez-la si Netlify vous envoie un message.
4. Envoyez une demande d'essai depuis le site et vérifiez vos e-mails, y compris les spams.
Ensuite, si vous acceptez la personne, suivez « Ajouter un vendeur ».

## Ajouter un vendeur
Supabase > Authentication > Users > Add user, puis dans la boutique : Espace vendeur > Vendeurs
(même e-mail). Le vendeur change ensuite son mot de passe dans « Mon compte ».

## Utilisation
- Commande : la cliente commande sans compte et paie à la livraison.
- Le vendeur confirme (le stock baisse), livre ou annule (le stock revient).
- Aucun SMS ni e-mail n'est envoyé : gardez l'espace vendeur ouvert ou consultez « Commandes » régulièrement.

## Commissions
- 10 % sur chaque article livré d'un vendeur (rien sur les produits de l'administrateur).
- Pour changer le taux : `taux_commission` dans `supabase/schema.sql` ET `COMMISSION` dans `js/config.js`.
- Chaque lundi, le vendeur envoie le cumul de la semaine précédente ; cliquez « Marquer reçue » après avoir vérifié l'argent.

## Gestion
- Suivi : la cliente consulte l'état avec sa référence et son téléphone.
- Un produit avec une commande en cours ne se supprime pas : masquez-le.
- Export CSV des commandes (ouvrable dans Excel), selon le filtre affiché.
- Le tableau de bord et les commandes se vérifient chaque minute tant que la page est ouverte.

## Sécurité en place
Règles d'accès dans la base (RLS), prix et stocks vérifiés côté serveur, textes échappés,
politique de contenu (CSP), photos redimensionnées sans données GPS, limite anti-abus des commandes,
déconnexion à la fermeture de l'onglet.

## Limites à connaître
Aucune application n'est sûre à 100 %. Activez la double authentification sur votre compte Supabase,
exportez régulièrement vos données, et pensez à un captcha si de fausses commandes apparaissent.
La limite anti-abus (3 commandes par numéro et 60 au total par 10 minutes) peut être contournée ou saturée par un robot.
Vous collectez des noms, numéros et adresses : informez vos clients et renseignez-vous sur la déclaration à la CDP (Sénégal).
