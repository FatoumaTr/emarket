/* Pays acceptés par EMarket, monnaies et régions du Sénégal.
   Ce fichier fait partie du site : ne le confondez pas avec config.js (vos clés). Pour ajouter un pays, ajoutez aussi son code dans supabase/pays-regions.sql (fonction pays_acceptes). */
window.PAYS_CONFIG = Object.freeze({
  PAYS: [
    { code: "SN", nom: "Sénégal", drapeau: "🇸🇳", devise: "XOF", indicatif: "221" },
    { code: "ML", nom: "Mali", drapeau: "🇲🇱", devise: "XOF", indicatif: "223" },
    { code: "CI", nom: "Côte d'Ivoire", drapeau: "🇨🇮", devise: "XOF", indicatif: "225" },
    { code: "BF", nom: "Burkina Faso", drapeau: "🇧🇫", devise: "XOF", indicatif: "226" },
    { code: "GN", nom: "Guinée", drapeau: "🇬🇳", devise: "GNF", indicatif: "224" },
    { code: "MA", nom: "Maroc", drapeau: "🇲🇦", devise: "MAD", indicatif: "212" },
    { code: "FR", nom: "France", drapeau: "🇫🇷", devise: "EUR", indicatif: "33" },
    { code: "CA", nom: "Canada", drapeau: "🇨🇦", devise: "CAD", indicatif: "1" }
  ],
  DEVISES: { XOF: "F CFA", GNF: "GNF", MAD: "MAD", EUR: "€", CAD: "$ CA" },
  REGIONS_SN: ["Dakar", "Diourbel", "Fatick", "Kaffrine", "Kaolack", "Kédougou", "Kolda", "Louga", "Matam", "Saint-Louis", "Sédhiou", "Tambacounda", "Thiès", "Ziguinchor"]
});
