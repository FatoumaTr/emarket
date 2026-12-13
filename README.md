# EMarket : guide (version 2)

## Essayer tout de suite (démonstration)
Dézippez, puis double-cliquez sur `index.html`. Dans « Espace vendeur », les boutons
« Administrateur » et « Vendeuse » ouvrent les deux espaces sans mot de passe.
Les données restent dans votre navigateur. La démonstration n'est PAS sécurisée : ne la publiez pas pour vendre.

## Mettre la vraie boutique en ligne

### A. Base de données
1. Sur https://supabase.com, créez un nouveau projet (séparé de vos autres applications).
2. SQL Editor : collez tout `supabase/schema.sql`, puis Run (sautez cette étape si vous l'avez déjà fait).
3. SQL Editor : collez tout `supabase/migration-v2.sql`, puis Run. Une seule fois.
4. Authentication > Sign In / Providers : désactivez « Allow new users to sign up ».
   Réglez la longueur minimale du mot de passe à 10. Dans le fournisseur Email, « Email OTP expiration »
   fixe la durée des liens d'activation (1 heure par défaut) : mettez 86400 (24 heures).
5. Votre compte, si ce n'est pas déjà fait : Authentication > Users > Add user (mot de passe long et unique,
   « Auto Confirm User »), puis `supabase/creer-admin.sql` avec votre e-mail, votre nom et votre numéro.

### B. Mettre le site en ligne
6. Dans `js/config.js` : SUPABASE_URL, SUPABASE_KEY (clé « publishable » ou « anon ») et votre WhatsApp.
   N'y mettez JAMAIS la clé « secret » ou « service_role ».
7. Hébergez le dossier sur Netlify ou Cloudflare Pages et notez l'adresse exacte (ex. `https://mon-emarket.netlify.app`).

### C. E-mails (Brevo)
8. Créez un compte sur https://www.brevo.com, ajoutez un expéditeur (Senders) et vérifiez-le,
   puis créez une clé API (SMTP & API > API keys).
   Un nom de domaine à vous, authentifié dans Brevo, est vivement conseillé : avec une adresse Gmail ou Yahoo,
   vos messages risquent d'arriver dans les spams.

### D. Fonction serveur
9. Supabase > Edge Functions > Deploy a new function > Via Editor. Nom exact : `vendeurs`.
   Remplacez le code par le contenu de `supabase/functions/vendeurs/index.ts`, puis Deploy.
10. Sur la page de cette fonction, désactivez la vérification JWT (option « Verify JWT ») et enregistrez.
    La fonction doit accepter les candidats non connectés ; elle vérifie elle-même que seul
    l'administrateur peut accepter, refuser ou renvoyer un lien.
11. Edge Functions > Secrets, ajoutez :

| Nom | Valeur |
|---|---|
| `BREVO_API_KEY` | votre clé API Brevo |
| `MAIL_FROM` | l'adresse d'expéditeur vérifiée dans Brevo |
| `ADMIN_EMAIL` | l'adresse qui reçoit les demandes |
| `SITE_URL` | l'adresse exacte du site (étape 7) |

Les clés Supabase de la fonction sont fournies automatiquement : ne les copiez nulle part.
Si le formulaire affiche « Service indisponible », vérifiez le nom de la fonction, l'étape 10 et `SITE_URL`
(même adresse que celle ouverte dans le navigateur, avec ou sans « www »).

### E. Essai réel avant d'ouvrir
12. Envoyez une demande avec une seconde adresse e-mail, vérifiez que vous la recevez, acceptez-la,
    ouvrez le lien reçu, choisissez un mot de passe, publiez un produit avec photo, passez une commande,
    confirmez-la, livrez-la, marquez le paiement. Faites aussi un refus.

## Télécharger l'application sur un téléphone
Mettez d'abord le dossier en ligne en HTTPS (étape 7, ou https://app.netlify.com/drop pour un essai).
Ouvrez ensuite l'adresse sur le téléphone :
- Android (Chrome) : bouton « Télécharger l'application », ou menu ⋮ > « Installer l'application ».
- iPhone (Safari) : bouton Partager > « Sur l'écran d'accueil ».
L'installation est impossible depuis le fichier ouvert directement sur l'ordinateur.

## Inscription d'un vendeur
1. Le candidat remplit « Devenir vendeur ». La demande est enregistrée et vous recevez un e-mail.
2. Espace administrateur > Demandes : Accepter ou Refuser (motif facultatif).
3. Accepté : son compte est créé (ou réactivé) et il reçoit un lien pour choisir son mot de passe.
   Refusé : il reçoit un e-mail.
4. Si un e-mail ne part pas, l'écran vous le signale et propose WhatsApp (avec le lien personnel en cas d'acceptation).
5. Lien expiré ou mot de passe oublié : Vendeurs > « Envoyer un lien d'accès ».

## Publication et modération
- Publication immédiate si le contrôle automatique réussit : nom (3 caractères), description (20), catégorie,
  prix (1 minimum, dans la monnaie du vendeur), ancien prix supérieur au prix, stock de 0 à 100 000, photo envoyée depuis le formulaire.
- Sinon, le vendeur voit la liste des corrections. Il peut enregistrer un brouillon en décochant « Visible ».
- Ce contrôle vérifie la présence d'une photo, pas ce qu'elle montre ni si le produit est autorisé.
- Les clients utilisent « Signaler ce produit ». Vous les traitez dans « Signalements ».
- Bloquer masque le produit et empêche sa republication ; le vendeur voit le motif. Débloquer le laisse masqué
  jusqu'à ce que le vendeur le republie. Vous pouvez aussi le supprimer (sauf commande en cours).
  Un vendeur peut recréer une fiche semblable : en cas de récidive, désactivez-le dans « Vendeurs ».
- Tous les vendeurs ont les mêmes droits.

## Commandes et paiement
- La cliente commande sans compte. Aucun paiement électronique : le vendeur s'arrange avec elle, notamment à la livraison.
- Livraison : Nouvelle > Confirmée ou Refusée ; Confirmée > Livrée ou Annulée.
  Le stock baisse à la confirmation et revient en cas d'annulation.
- Paiement, suivi à part : « Paiement reçu » après confirmation (« Annuler le paiement » corrige une erreur).
  Un article marqué payé ne peut pas être annulé sans annuler d'abord le paiement.
- La cliente voit les deux statuts dans « Suivre ma commande ».
- Aucun SMS ni e-mail de commande : le vendeur consulte son espace régulièrement.

## Commissions
- 10 % sur chaque article livré d'un vendeur (rien sur les produits de l'administrateur).
- Pour changer le taux : `taux_commission` dans `supabase/schema.sql` ET `COMMISSION` dans `js/config.js`.
- Chaque lundi, le vendeur envoie le cumul de la semaine précédente ; cliquez « Marquer reçue » après avoir vérifié l'argent.

## Gestion
- Export CSV des commandes (ouvrable dans Excel), selon le filtre affiché.
- Le tableau de bord montre aussi le montant « Livré, non payé ».
- Le tableau de bord et les commandes se vérifient chaque minute tant que la page est ouverte.

## Sécurité en place
Règles d'accès dans la base (RLS), prix et stocks vérifiés côté serveur, textes échappés,
politique de contenu (CSP), photos redimensionnées sans données GPS, limites anti-abus (commandes, demandes, signalements), décisions sur les vendeurs réservées à la fonction serveur,
déconnexion à la fermeture de l'onglet.

## Limites à connaître
Aucune application n'est sûre à 100 %. Activez la double authentification sur votre compte Supabase,
exportez régulièrement vos données, et pensez à un captcha si de fausses commandes apparaissent.
Les limites anti-abus peuvent être contournées ou saturées par un robot : commandes (3 par numéro et 60 au total
par 10 minutes), demandes vendeurs (3 par numéro par jour, 20 au total par heure), signalements.
Les produits publiés avant la version 2 restent en ligne ; toute modification de leur contenu exigera une vraie photo.
La commission est due sur chaque article livré, même s'il n'est pas encore marqué payé.
Pas encore disponibles : paiement électronique, remboursements, livraison intégrée, SMS.
Vous collectez des noms, numéros et adresses : informez vos clients et renseignez-vous sur la déclaration à la CDP (Sénégal).
