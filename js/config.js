/* Réglages de la boutique : c'est le SEUL fichier à modifier.
   Tant que SUPABASE_URL est vide, l'application fonctionne en mode démonstration. */
window.CONFIG = Object.freeze({
  NOM: "EMarket",
  SLOGAN: "Toutes les boutiques, un seul endroit.",
  WHATSAPP: "+221781736565",            // numéro de la boutique, ex : "221771234567"
  VILLE: "Dakar, Sénégal",
  AFFICHER_TAUX: true,
  COMMISSION: 2,          // % affiché ; le même taux est à régler dans supabase/schema.sql (taux_commission)
  DEBUT_COMMISSION: "2027-03-01",
  VAPID_PUBLIC_KEY: "BH4mU2D22ymXzQ4t8-HOo7T9Enz41p8eLvNf_dFgZPd3bkAUXfzLt_1KrSb9cmXk6My55zeclXR1rH0q1tkeB-w",
  SUPABASE_URL: "https://zuqqajwxqwaflumrlhhs.supabase.co",        // ex : "https://xxxx.supabase.co"
  SUPABASE_KEY: "sb_publishable_SAMgR71l2iG7p3B5zpdbVg_t31kLruS"         // clé publique "publishable" ou "anon". JAMAIS "secret" ni "service_role" !
});
