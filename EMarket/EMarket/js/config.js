/* Réglages de la boutique : c'est le SEUL fichier à modifier.
   Tant que SUPABASE_URL est vide, l'application fonctionne en mode démonstration. */
window.CONFIG = Object.freeze({
  NOM: "EMarket",
  SLOGAN: "Le marché de nos vendeurs, à portée de main",
  WHATSAPP: "",            // numéro de la boutique, ex : "221771234567"
  VILLE: "Dakar, Sénégal",
  COMMISSION: 10,          // % affiché ; le même taux est à régler dans supabase/schema.sql (taux_commission)
  SUPABASE_URL: "",        // ex : "https://xxxx.supabase.co"
  SUPABASE_KEY: ""         // clé publique "publishable" ou "anon". JAMAIS "secret" ni "service_role" !
});
