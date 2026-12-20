/* Espaces vendeur et administrateur.
   L'interface masque les boutons non permis, mais la vraie protection est dans la base (RLS). */
(function () {
  "use strict";
  const { $, html, brut, poser, photo, dire, actions, formulaires, naviguer, unPays, numeroWa } = window.UI, PC = window.PAYS_CONFIG || {};
  const S = { moi: null, produits: [], lignes: [], categories: [], vendeurs: [], filtre: "toutes", onglet: "", demandes: [], signalements: [], vue: "miennes", pv: "moi", suivi: [], historique: [] };
  const NOMS = { nouvelle: "Nouvelle", confirmee: "Confirmée", prete: "Prête à livrer", livree: "Livrée", refusee: "Refusée", annulee: "Annulée" };
  /* Messages au client : les mêmes que les notifications (utilisés aussi pour « Prévenir sur WhatsApp »). */
  const MSG_CLIENT = { nouvelle: "Votre commande a bien été reçue, le vendeur va la confirmer.", confirmee: "Votre commande a été confirmée par le vendeur.",
    prete: "Votre commande est prête à être livrée.", livree: "Votre commande a été livrée.", refusee: "Désolé, votre commande a été refusée par le vendeur.", annulee: "Votre commande a été annulée par le vendeur." };
  const MOTIFS = {
    refusee: ["Produit plus disponible", "Livraison impossible à cette adresse", "Client injoignable", "Commande fausse ou en double"],
    annulee: ["Client injoignable à la livraison", "Le client a annulé", "Article refusé à la livraison", "Produit plus disponible"]
  };
  const ETATS = { en_attente: ["nouvelle", "En attente"], acceptee: ["livree", "Acceptée"], refusee: ["annulee", "Refusée"] };
  const paye = l => l.payment_status === "paye";
  const admin = () => S.moi?.role === "admin";
  /* L'administrateur ne mélange pas ses ventes avec celles des autres vendeurs. */
  const miennes = () => S.lignes.filter(l => l.vendor_id === S.moi.id);
  const autres = () => S.lignes.filter(l => l.vendor_id !== S.moi.id);
  const vueAutres = () => admin() && S.vue === "autres";
  const affichees = () => groupes(vueAutres() ? autres() : miennes()).filter(g => S.filtre === "toutes" || g.etape === S.filtre);
  let echecs = 0, bloqueJusque = 0;

  function connexion(zone) {
    poser(zone, html`<div class="connexion">
      <div class="carte"><img class="logo-connexion" src="img/logo-complet.png" alt="${window.CONFIG.NOM}"><h1>Espace vendeur</h1><p>Réservé aux vendeurs et à l'administrateur.</p>
        <form data-form="connexion" class="formulaire">
          <label>Adresse e-mail<input type="email" name="email" required autocomplete="username"></label>
          <label>Mot de passe<input type="password" name="mdp" ${DEMO ? "" : brut("required")} autocomplete="current-password"></label>
          <button class="bouton grand">Se connecter</button>
        </form>
        ${DEMO ? html`<div class="essais"><p>Essayer la démonstration :</p><button class="bouton clair" data-action="essai" data-email="admin@demo.sn">Administrateur</button><button class="bouton clair" data-action="essai" data-email="awa@demo.sn">Vendeuse</button></div>` : ""}
        <details class="oubli"><summary>Mot de passe oublié ?</summary>
          <form data-form="oubli-vendeur" class="formulaire"><p class="aide">Saisissez l'e-mail de votre compte vendeur : nous vous envoyons un lien pour choisir un nouveau mot de passe.</p>
            <label>Adresse e-mail<input type="email" name="email" required autocomplete="username"></label><button class="bouton clair">Recevoir un lien</button></form></details>
        <a href="#/vendre">Pas encore vendeur ? Faire une demande</a>
        <a href="#/">← Retour à la boutique</a></div></div>`);
  }

  async function afficher(onglet, zone) {
    S.moi = await DB.moi();
    document.title = "Espace vendeur";
    if (!S.moi) return connexion(zone);
    const menu = [["tableau", "Tableau de bord"], ["commandes", "Commandes"], ["produits", "Produits et stocks"], ["commissions", "Commissions"], ["avis", "Avis clients"],
      ...(admin() ? [["demandes", "Demandes"], ["vendeurs", "Vendeurs"], ["suivi", "Suivi vendeurs"], ["signalements", "Signalements"], ["categories", "Catégories"]] : []), ["inviter", "Inviter mes clients"], ["compte", "Mon compte"]];
    S.onglet = menu.some(m => m[0] === onglet) ? onglet : "tableau";
    [S.categories, S.produits, S.lignes] = await Promise.all([DB.categories(), DB.mesProduits(S.moi), DB.lignes(S.moi)]);
    [S.vendeurs, S.demandes, S.signalements] = admin() ? await Promise.all([DB.vendeurs(), DB.demandes(), DB.signalements()]) : [[S.moi], [], []];
    S.noms = admin() || S.onglet === "compte" ? await DB.changementsNom() : [];
    if (S.onglet === "suivi") [S.suivi, S.historique] = await Promise.all([DB.suivi(), DB.historique()]);
    if (S.onglet === "avis") { try { S.avis = await DB.mesAvis(S.moi); S.avisErreur = false; } catch (e) { S.avis = []; S.avisErreur = true; } }   // si la base n'a pas encore la table des avis, le reste de l'espace continue de fonctionner
    const pastilles = { commandes: groupes(miennes()).filter(g => g.etape === "nouvelle").length, demandes: S.demandes.filter(d => d.status === "en_attente").length + S.noms.filter(n => n.status === "en_attente").length, signalements: S.signalements.length };
    /* Sur téléphone : barre fine en haut, 5 onglets en bas, le reste dans « Plus ». Sur ordinateur : menu à gauche. */
    if (new URLSearchParams(location.hash.split("?")[1] || "").get("cmd")) S.filtre = "toutes";
    const BAS = [["tableau", "Accueil", ICONES.accueil], ["commandes", "Commandes", ICONES.commandes], ["produits", "Produits", ICONES.produits], ["commissions", "Commissions", ICONES.commissions]];
    const reste = menu.filter(m => !BAS.some(b => b[0] === m[0])), dansPlus = reste.some(m => m[0] === S.onglet);
    const aFaire = pastilles.commandes;
    poser(zone, html`<div class="espace">
      <aside><a class="logo-carte" href="#/"><img src="img/logo-horizontal.png" alt="${window.CONFIG.NOM}"></a>
        <p class="qui"><b>${S.moi.shop_name}</b><span>${admin() ? "Administrateur" : "Vendeur"}</span></p>
        <nav aria-label="Menu de l'espace">${menu.map(m => html`<a href="#/espace/${m[0]}" class="${m[0] === S.onglet ? "actif" : ""}" ${m[0] === S.onglet ? brut('aria-current="page"') : ""}>${m[1]}${pastilles[m[0]] ? html` <b class="pastille">${pastilles[m[0]]}</b>` : ""}</a>`)}</nav>
        <a href="#/">Voir la boutique</a><button class="lien" data-action="deconnexion">Se déconnecter</button></aside>
      <header class="haut-mobile"><a href="#/espace/tableau" class="haut-logo" aria-label="Accueil de l'espace"><img src="img/icone.png" alt=""></a>
        <p><b>${S.moi.shop_name}</b><span>${admin() ? "Administrateur" : "Vendeur"}</span></p>
        <a class="cloche" href="#/espace/commandes" aria-label="${aFaire ? aFaire + " commande(s) à confirmer" : "Commandes"}">${ICONES.cloche}${aFaire ? html`<b class="pastille">${aFaire}</b>` : ""}</a></header>
      <section class="plan">${vues[S.onglet]()}</section>
      <nav class="onglets-bas" aria-label="Menu principal">${BAS.map(b => html`<a href="#/espace/${b[0]}" class="${b[0] === S.onglet ? "actif" : ""}" ${b[0] === S.onglet ? brut('aria-current="page"') : ""}>${b[2]}<span>${b[1]}</span>${pastilles[b[0]] ? html`<b class="pastille">${pastilles[b[0]]}</b>` : ""}</a>`)}
        <button type="button" class="${dansPlus ? "actif" : ""}" data-action="plus-menu" aria-expanded="false" aria-controls="feuille-plus">${ICONES.plus}<span>Plus</span>${reste.some(m => pastilles[m[0]]) ? html`<b class="pastille">!</b>` : ""}</button></nav>
      <div class="feuille" id="feuille-plus" hidden><div class="feuille-fond" data-action="plus-menu"></div><div class="feuille-corps" role="dialog" aria-label="Plus d'options">
        ${reste.map(m => html`<a href="#/espace/${m[0]}" class="${m[0] === S.onglet ? "actif" : ""}">${m[1]}${pastilles[m[0]] ? html` <b class="pastille">${pastilles[m[0]]}</b>` : ""}</a>`)}
        <a href="#/">Voir la boutique</a><button type="button" class="lien" data-action="deconnexion">Se déconnecter</button></div></div></div>`);
    const cible = new URLSearchParams(location.hash.split("?")[1] || "").get("cmd");
    if (cible && S.onglet === "commandes") {   // ouverture depuis une notification : la commande est mise en évidence
      const el = [...zone.querySelectorAll("[data-ref]")].find(x => x.dataset.ref === cible);
      if (el) { el.classList.add("surligne"); el.scrollIntoView({ block: "center" }); el.querySelector("button")?.focus({ preventScroll: true }); }
    }
    if (S.onglet === "compte") majNotif();
    if (S.onglet === "tableau") majRappel();
  }

  /* ---- Notifications push (appareil actuel) ---- */
  const cleVapid = () => String(window.CONFIG.VAPID_PUBLIC_KEY || "");
  const pushPossible = () => !DEMO && !!cleVapid() && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const ios = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installee = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const octets = b64 => { const p = "=".repeat((4 - b64.length % 4) % 4), r = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, c => c.charCodeAt(0)); };
  async function abonnement() { const r = await navigator.serviceWorker.ready; return r.pushManager.getSubscription(); }
  /* Rappel sur le tableau de bord : proposé tant que les notifications ne sont pas activées ici (masqué 7 jours après « Plus tard »). */
  const rappelMasque = () => { try { return Date.now() - Number(localStorage.getItem("rappel-notif") || 0) < 7 * 864e5; } catch (e) { return false; } };
  async function majRappel() {
    const c = $("#rappel-notif"); if (!c) return;
    c.hidden = true;
    if (DEMO || !cleVapid() || rappelMasque() || !("serviceWorker" in navigator)) return;
    const detail = $("#rappel-detail"), bouton = $("#rappel-activer");
    if (!pushPossible()) {
      if (!(ios() && !installee())) return;
      detail.textContent = "Pour recevoir les notifications, téléchargez d'abord l'application sur votre écran d'accueil, puis ouvrez-la depuis l'icône et activez-les ici.";
      bouton.hidden = true; $("#rappel-installer").hidden = false; c.hidden = false; return;
    }
    if (Notification.permission === "denied") return;
    let sub = null; try { sub = await abonnement(); } catch (e) { return; }
    if (sub) return;
    detail.textContent = "Un message sur ce téléphone dès qu'une commande arrive, même si l'application est fermée.";
    bouton.hidden = false; $("#rappel-installer").hidden = true; c.hidden = false;
  }
  async function majNotif() {
    const t = $("#etat-notif"), on = $("#notif-activer"), off = $("#notif-desactiver"); if (!t) return;
    on.hidden = off.hidden = true; $("#notif-installer").hidden = true;
    if (DEMO) { t.textContent = "Disponible quand la boutique sera connectée à Supabase."; return; }
    if (!pushPossible()) {
      const aInstaller = ios() && !installee();
      t.textContent = aInstaller ? "Pour recevoir les notifications, téléchargez d'abord l'application sur votre écran d'accueil, puis ouvrez-la depuis l'icône et revenez ici." : "Les notifications ne sont pas disponibles sur ce navigateur.";
      $("#notif-installer").hidden = !aInstaller; return;
    }
    if (Notification.permission === "denied") { t.textContent = "Les notifications sont bloquées pour ce site : autorisez-les dans les réglages du navigateur."; return; }
    let s = null; try { s = await abonnement(); } catch (e) { console.error(e); }
    t.textContent = s ? "✓ Activées sur cet appareil : vous serez averti dès qu'une commande arrive." : "Désactivées sur cet appareil.";
    on.hidden = !!s; off.hidden = !s;
  }

  const vide = t => html`<p class="vide">${t}</p>`;
  const nomVendeur = id => S.vendeurs.find(v => v.id === id)?.shop_name || "";
  const montant = l => prix(l.unit_price * l.quantity, l.vendor_id);
  /* Dans l'espace vendeur, la monnaie vient du profil (pas de la liste publique, qui n'est pas chargée ici). */
  const paysDe = id => ((id === S.moi?.id ? S.moi : S.vendeurs.find(x => x.id === id)) || {}).country || "SN";
  const devise = id => (PC.DEVISES || {})[unPays(paysDe(id)).devise] || "F CFA";
  const prix = (n, id) => Number(n).toLocaleString("fr-FR") + " " + devise(id === undefined ? S.moi?.id : id);
  /* Icônes simples (traits), sans dépendance externe. */
  const svg = d => brut('<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>');
  const ICONES = {
    accueil: svg('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>'),
    commandes: svg('<path d="M6 7h12l-1 13H7L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/>'),
    produits: svg('<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>'),
    commissions: svg('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>'),
    plus: svg('<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>'),
    cloche: svg('<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2z"/><path d="M10 20a2 2 0 0 0 4 0"/>')
  };

  /* ---- Une carte par commande : le vendeur fait avancer toute sa commande d'un seul bouton ---- */
  const ORDRE = ["nouvelle", "confirmee", "prete", "livree"];
  function groupes(lignes) {
    const m = new Map();
    lignes.forEach(l => { const k = l.order_id + "|" + l.vendor_id; if (!m.has(k)) m.set(k, { cle: k, order_id: l.order_id, vendor_id: l.vendor_id, o: l.orders || {}, lignes: [] }); m.get(k).lignes.push(l); });
    return [...m.values()].map(g => {
      const actives = g.lignes.filter(l => ORDRE.includes(l.status));
      // étape de la commande = l'article le moins avancé ; refusée / annulée seulement si plus rien n'est en cours
      g.etape = actives.length ? ORDRE.find(s => actives.some(l => l.status === s)) : g.lignes.every(l => l.status === "refusee") ? "refusee" : "annulee";
      g.total = g.lignes.filter(l => !["refusee", "annulee"].includes(l.status)).reduce((t, l) => t + l.unit_price * l.quantity, 0);
      g.aPayer = g.lignes.filter(l => ["confirmee", "prete", "livree"].includes(l.status) && !paye(l));
      g.paye = g.lignes.some(l => ["confirmee", "prete", "livree"].includes(l.status)) && !g.aPayer.length;
      return g;
    });
  }
  const groupeDe = el => groupes(S.lignes).find(g => g.cle === el.dataset.cle);
  const frise = e => ORDRE.includes(e) ? html`<ol class="frise" aria-label="Avancement">${[["confirmee", "Confirmée"], ["prete", "Prête"], ["livree", "Livrée"]].map(([s, n]) => html`<li class="${ORDRE.indexOf(e) >= ORDRE.indexOf(s) ? "fait" : ""}">${n}</li>`)}</ol>` : "";
  const SUITE = { nouvelle: ["confirmee", "Confirmer la commande"], confirmee: ["prete", "Passer à : Prête à livrer"], prete: ["livree", "Passer à : Livrée"] };
  function carteCommande(g) {
    const o = g.o, mienne = g.vendor_id === S.moi.id, suite = SUITE[g.etape];
    const tel = numeroWa(o.phone, paysDe(g.vendor_id)), n = g.lignes.length;
    const lienSuivi = location.origin + location.pathname + "#/suivi?ref=" + o.reference;
    const wa = "https://wa.me/" + tel + "?text=" + encodeURIComponent("Bonjour " + (o.customer_name || "") + ", votre commande " + o.reference + " sur EMarket : " + MSG_CLIENT[g.etape] + (g.paye ? " Paiement reçu, merci !" : "") + "\nSuivez-la ici : " + lienSuivi);
    const annulable = ["confirmee", "prete"].includes(g.etape) && !g.lignes.some(l => ["confirmee", "prete"].includes(l.status) && paye(l));
    return html`<article class="commande-carte groupe" data-ref="${o.reference}">
      <header><b class="ref">${o.reference}</b><span class="etiquette ${g.etape}">${NOMS[g.etape]}</span>${g.aPayer.length || g.paye ? html`<span class="etiquette ${g.paye ? "livree" : "nouvelle"}">${g.paye ? "Payé" : "Non payé"}</span>` : ""}<time>${new Date(o.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</time></header>
      ${frise(g.etape)}
      <h3>${n} article${n > 1 ? "s" : ""} <strong>${prix(g.total, g.vendor_id)}</strong></h3>
      <p><b>${o.customer_name}</b> · <a href="tel:${o.phone}">${o.phone}</a><br>${o.address}</p>
      ${o.note ? html`<p class="note">« ${o.note} »</p>` : ""}${!mienne ? html`<p class="aide">Vendeur : ${nomVendeur(g.vendor_id)}</p>` : ""}
      ${mienne ? html`<div class="actions-commande">
        ${suite ? html`<button class="bouton grand" data-action="etape" data-cle="${g.cle}" data-statut="${suite[0]}">${suite[1]}</button>` : ""}
        ${g.etape === "nouvelle" ? html`<button class="bouton clair" data-action="etape" data-cle="${g.cle}" data-statut="refusee">Refuser…</button>` : ""}
        ${g.aPayer.length ? html`<button class="bouton clair" data-action="payer-commande" data-cle="${g.cle}">💰 Paiement reçu</button>` : ""}
        <a class="bouton clair" href="${wa}" target="_blank" rel="noopener noreferrer">Prévenir sur WhatsApp</a>
        ${annulable ? html`<button class="bouton danger" data-action="etape" data-cle="${g.cle}" data-statut="annulee">Annuler…</button>` : ""}</div>` : ""}
      <details class="articles"><summary>Détail des articles (${n})</summary><ul>${g.lignes.map(l => html`<li><div><b>${l.quantity} × ${l.product_name}</b> <span>${montant(l)}</span></div>
        <div class="etats"><span class="etiquette ${l.status}">${NOMS[l.status]}</span>${["confirmee", "prete", "livree"].includes(l.status) ? html`<span class="etiquette ${paye(l) ? "livree" : "nouvelle"}">${paye(l) ? "Payé" : "Non payé"}</span>` : ""}
        ${mienne && l.status !== "nouvelle" ? html`<button class="lien" data-action="corriger" data-id="${l.id}">Modifier</button>` : ""}${admin() ? html`<button class="supprimer-historique" data-action="suppr-commande" data-id="${l.id}">Supprimer de l'historique</button>` : ""}</div>
        ${["refusee", "annulee"].includes(l.status) && l.motif ? html`<p class="motif">Motif : ${l.motif}</p>` : ""}</li>`)}</ul></details></article>`;
  }

  function commande(l) {
    const o = l.orders || {}, mienne = l.vendor_id === S.moi.id;
    const suite = ({ nouvelle: [["confirmee", "Confirmer"], ["refusee", "Refuser"]], confirmee: [["prete", "Prête à livrer"], ["annulee", "Annuler"]], prete: [["livree", "Marquer livrée"], ["annulee", "Annuler"]] }[l.status] || []).filter(s => !(s[0] === "annulee" && paye(l)));
    const suivi = ["confirmee", "prete", "livree"].includes(l.status);
    const tel = numeroWa(o.phone, paysDe(l.vendor_id));
    return html`<article class="commande-carte">
      <header><span class="etiquette ${l.status}">${NOMS[l.status]}</span>${suivi ? html`<span class="etiquette ${paye(l) ? "livree" : "nouvelle"}">${paye(l) ? "Payé" : "Non payé"}</span>` : ""}<b>${o.reference}</b><time>${new Date(o.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</time></header>
      <h3>${l.quantity} × ${l.product_name} <strong>${montant(l)}</strong></h3>
      <p><b>${o.customer_name}</b> · <a href="tel:${o.phone}">${o.phone}</a> · <a href="https://wa.me/${tel}" target="_blank" rel="noopener noreferrer">WhatsApp</a><br>${o.address}</p>
      ${o.note ? html`<p class="note">« ${o.note} »</p>` : ""}${["refusee", "annulee"].includes(l.status) && l.motif ? html`<p class="motif">Motif : ${l.motif}</p>` : ""}${mienne ? "" : html`<p class="aide">Vendeur : ${nomVendeur(l.vendor_id)}</p>`}
      <div class="boutons">${mienne ? html`${suite.map(s => html`<button class="bouton ${["annulee", "refusee"].includes(s[0]) ? "clair" : ""}" data-action="statut" data-id="${l.id}" data-statut="${s[0]}">${s[1]}</button>`)}${suivi && !paye(l) ? html`<button class="bouton clair" data-action="paiement" data-id="${l.id}">Paiement reçu</button>` : ""}${l.status !== "nouvelle" ? html`<button class="bouton clair" data-action="corriger" data-id="${l.id}">Modifier</button>` : ""}` : ""}${admin() ? html`<button class="supprimer-historique" data-action="suppr-commande" data-id="${l.id}">Supprimer de l'historique</button>` : ""}</div></article>`;
  }

  /* Retour en arrière autorisé depuis chaque état (mêmes règles que la base). */
  const RETOURS = { confirmee: "nouvelle", prete: "confirmee", livree: "prete", refusee: "nouvelle", annulee: "confirmee" };
  const ligneDe = el => S.lignes.find(x => x.id === Number(el.dataset.id));

  function meilleures() {
    const t = new Map();
    miennes().filter(l => l.status === "livree").forEach(l => t.set(l.product_name, (t.get(l.product_name) || 0) + l.quantity));
    const top = [...t].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return top.length ? html`<div class="carte"><ol class="top">${top.map(x => html`<li>${x[0]} : <b>${x[1]}</b> vendu(s)</li>`)}</ol></div>` : vide("Les ventes livrées apparaîtront ici.");
  }

  /* Cumul des commissions par vendeur et par semaine (lundi au dimanche, heure de Dakar). */
  function semaines() {
    const t = new Map();
    S.lignes.filter(l => l.status === "livree" && l.commission > 0).forEach(l => {
      const d = new Date(l.delivered_at); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
      const cle = d.getTime() + "|" + l.vendor_id + "|" + (l.commission_paid_at ? 1 : 0);
      const s = t.get(cle) || { debut: d, vendeur: l.vendor_id, paye: !!l.commission_paid_at, ventes: 0, montant: 0, ids: [] };
      s.ventes += l.unit_price * l.quantity; s.montant += l.commission; s.ids.push(l.id); t.set(cle, s);
    });
    return [...t.values()].sort((a, b) => b.debut - a.debut || a.paye - b.paye);
  }
  const jour = d => d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
  function commissions() {
    const l = semaines();
    /* Chaque vendeur compte dans la monnaie de son pays : les totaux sont donnés monnaie par monnaie. */
    const somme = x => { const m = new Map(); x.forEach(s => { const e = devise(s.vendeur); m.set(e, (m.get(e) || 0) + s.montant); });
      return m.size ? [...m].map(([e, v]) => v.toLocaleString("fr-FR") + " " + e).join(" + ") : "0 " + devise(S.moi.id); };
    const enCours = s => Date.now() < s.debut.getTime() + 7 * 864e5;
    const dues = l.filter(s => !s.paye && !enCours(s));
    return html`<h1>Commissions</h1>
      <div class="chiffres"><div class="fort"><span>${admin() ? "À recevoir maintenant" : "À verser maintenant"}</span><b>${somme(dues)}</b></div>
        <div><span>Semaine en cours</span><b>${somme(l.filter(s => !s.paye && enCours(s)))}</b></div>
        <div><span>${admin() ? "Déjà reçu" : "Déjà versé"}</span><b>${somme(l.filter(s => s.paye))}</b></div></div>
      <p class="aide">${window.GRATUIT ? "Aucune commission jusqu'au " + window.GRATUIT.fin + " inclus. Ensuite : " : ""}${window.CONFIG.AFFICHER_TAUX ? window.CONFIG.COMMISSION + " % sur les articles livrés." : "une commission sur les articles livrés (le taux sera annoncé avant la fin du lancement)."} Le cumul d'une semaine (lundi au dimanche) est à envoyer le lundi suivant.</p>
      ${l.length ? html`<div class="tableau"><table><thead><tr><th>Semaine</th>${admin() ? html`<th>Vendeur</th>` : ""}<th>Ventes livrées</th><th>Commission</th><th>État</th></tr></thead><tbody>
        ${l.map(s => html`<tr><td>${jour(s.debut)} au ${jour(new Date(s.debut.getTime() + 6 * 864e5))}</td>${admin() ? html`<td>${nomVendeur(s.vendeur)}</td>` : ""}<td>${prix(s.ventes, s.vendeur)}</td><td><b>${prix(s.montant, s.vendeur)}</b></td>
          <td>${s.paye ? html`<span class="etiquette livree">Reçue</span>` : html`<span class="etiquette ${enCours(s) ? "confirmee" : "nouvelle"}">${enCours(s) ? "En cours" : "À verser"}</span> ${admin() ? html`<button class="bouton clair" data-action="commission-recue" data-ids="${s.ids.join(",")}">Marquer reçue</button>` : ""}`}</td></tr>`)}</tbody></table></div>`
        : vide("Les commissions apparaissent quand des articles de vendeurs sont marqués livrés.")}`;
  }

  const fiche = d => html`<article class="commande-carte">
    <header><span class="etiquette ${ETATS[d.status][0]}">${ETATS[d.status][1]}</span><time>${new Date(d.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</time></header>
    <h3>${d.shop_name}</h3>
    <dl><dt>Nom</dt><dd>${d.full_name}</dd><dt>E-mail</dt><dd>${d.email}</dd><dt>Téléphone</dt><dd>${d.phone}</dd><dt>Pays</dt><dd>${unPays(d.country).drapeau} ${unPays(d.country).nom}</dd><dt>Région</dt><dd>${d.region || "—"}</dd><dt>Ville</dt><dd>${d.city}</dd><dt>Quartier</dt><dd>${d.district || "—"}</dd><dt>Catégories</dt><dd>${d.category}</dd><dt>Produits</dt><dd>${d.products}</dd><dt>Vend aujourd'hui</dt><dd>${d.experience}</dd><dt>Livraison</dt><dd>${d.delivery}</dd>${d.refusal_reason ? html`<dt>Motif du refus</dt><dd>${d.refusal_reason}</dd>` : ""}</dl>
    ${d.status === "en_attente" ? html`${!DEMO && !d.admin_notified ? html`<p class="aide">L'e-mail d'alerte n'a pas pu être envoyé.</p>` : ""}<div class="boutons"><button class="bouton" data-action="accepter" data-id="${d.id}">Accepter</button><button class="bouton clair" data-action="refuser" data-id="${d.id}">Refuser</button></div>`
      : html`${!DEMO && !d.candidate_notified ? html`<p class="aide">Le candidat n'a pas reçu d'e-mail : contactez-le au ${d.phone}.</p>` : ""}${d.status === "acceptee" && d.user_id ? html`<div class="boutons"><button class="bouton clair" data-action="lien-demande" data-id="${d.id}">Lien WhatsApp</button></div>` : ""}`}
    <div class="boutons"><button class="supprimer-historique" data-action="suppr-demande" data-id="${d.id}">Supprimer de l'historique</button></div></article>`;

  const champRegion = (code, val = "") => code === "SN"
    ? html`Région<select name="region" required><option value="">Choisir la région</option>${(PC.REGIONS_SN || []).map(r => html`<option ${r === val ? brut("selected") : ""}>${r}</option>`)}</select>`
    : html`Région, province ou État<input name="region" required maxlength="60" value="${val}" placeholder="Ex. Bamako, Québec…">`;
  const carteLieu = () => { const m = S.moi, code = m.country || "SN"; return html`<div class="carte"><h2>Où se trouve ma boutique</h2>
    <p class="aide">Les clientes peuvent chercher les boutiques par pays, région et ville. Le pays détermine aussi la monnaie de vos prix : ${devise(m.id)}.</p>
    <form data-form="lieu" class="formulaire"><label>Pays<select name="pays">${(PC.PAYS || []).map(x => html`<option value="${x.code}" ${x.code === code ? brut("selected") : ""}>${x.drapeau} ${x.nom}</option>`)}</select></label>
      <label id="zone-region-compte">${champRegion(code, m.region || "")}</label>
      <label>Ville<input name="ville" required minlength="2" maxlength="80" value="${m.city || ""}"></label><button class="bouton">Enregistrer</button></form></div>`; };
  const carteNomAdmin = () => html`<div class="carte"><h2>Nom de ma boutique</h2><p class="aide">Nom actuel : <b>${S.moi.shop_name}</b>. En tant qu'administratrice, vous le changez directement, sans validation. Le lien de votre boutique change avec le nom : repartagez-le.</p>
    <form data-form="nom-admin" class="formulaire"><label>Nouveau nom<input name="nom" required minlength="2" maxlength="60"></label><button class="bouton">Changer le nom</button></form></div>`;
  function carteNom() {
    const attente = S.noms.find(n => n.status === "en_attente"), dernier = S.noms[0];
    return html`<div class="carte"><h2>Nom de ma boutique</h2><p class="aide">Nom actuel : <b>${S.moi.shop_name}</b>. Pour éviter les abus, un changement doit être validé par la boutique EMarket, et ne peut se faire qu'une fois tous les 30 jours. Le lien de votre boutique change avec le nom : repartagez-le.</p>
      ${attente ? html`<p class="note">Demande en cours d'examen : « ${attente.new_name} » (motif : ${attente.reason})</p>`
      : html`${dernier && dernier.status === "refusee" ? html`<p class="motif">Dernière demande refusée (« ${dernier.new_name} ») : ${dernier.admin_reason}</p>` : ""}
        <form data-form="nom" class="formulaire"><label>Nouveau nom<input name="nom" required minlength="2" maxlength="60"></label>
          <label>Motif du changement (obligatoire)<textarea name="motif" required minlength="10" maxlength="300" rows="3" placeholder="Ex. Je change de marque, ou le nom actuel prête à confusion"></textarea></label><button class="bouton">Envoyer la demande</button></form>`}</div>`;
  }
  const ficheNom = n => html`<article class="commande-carte">
    <header><span class="etiquette ${n.status === "en_attente" ? "nouvelle" : n.status === "acceptee" ? "livree" : "refusee"}">${{ en_attente: "En attente", acceptee: "Acceptée", refusee: "Refusée" }[n.status]}</span><time>${new Date(n.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</time></header>
    <h3>${n.old_name} → ${n.new_name}</h3><p class="note">Motif : « ${n.reason} »</p>${n.admin_reason ? html`<p class="motif">Réponse : ${n.admin_reason}</p>` : ""}
    ${n.status === "en_attente" ? html`<p class="aide">Si vous acceptez, le lien de la boutique change aussi : l'ancien lien déjà partagé ne marchera plus.</p><div class="boutons"><button class="bouton" data-action="nom-accepter" data-id="${n.id}">Accepter</button><button class="bouton clair" data-action="nom-refuser" data-id="${n.id}">Refuser</button></div>` : ""}</article>`;

  const vues = {
    commissions,
    demandes() {
      const attente = S.demandes.filter(d => d.status === "en_attente"), autres = S.demandes.filter(d => d.status !== "en_attente");
      return html`<div class="titre"><h1>Demandes vendeurs</h1><button class="bouton clair" data-action="actualiser">Actualiser</button></div>
        ${S.noms.length ? html`<h2>Changements de nom</h2><div class="liste">${S.noms.map(ficheNom)}</div>` : ""}
        <h2>Nouveaux vendeurs</h2>
        ${attente.length ? html`<div class="liste">${attente.map(fiche)}</div>` : vide("Aucune demande en attente.")}
        ${autres.length ? html`<h2>Déjà traitées</h2><div class="liste">${autres.map(fiche)}</div>` : ""}`;
    },
    avis() {
      const l = S.avis || [], adm = admin();
      return html`<div class="titre"><h1>Avis clients</h1><button class="bouton clair" data-action="actualiser">Actualiser</button></div>
        <p class="aide">${adm ? "Vous pouvez masquer un avis abusif : il disparaît du site et de la moyenne. Vous pouvez le réafficher à tout moment." : "Voici les avis laissés par vos clients sur vos produits. Seule l'administratrice peut masquer un avis abusif : signalez-le-lui si besoin."}</p>
        ${S.avisErreur ? vide("Les avis ne sont pas disponibles pour le moment.") : l.length ? html`<div class="liste">${l.map(a => html`<article class="commande-carte">
          <header>${adm ? html`<span class="etiquette ${a.hidden ? "annulee" : "livree"}">${a.hidden ? "Masqué" : "Visible"}</span>` : html`<span></span>`}<time>${new Date(a.created_at).toLocaleString("fr-FR", { dateStyle: "medium" })}</time></header>
          <h3>${a.products?.name || "Produit supprimé"}</h3>
          <p><span class="etoiles" role="img" aria-label="Note de ${a.rating} sur 5">${"★".repeat(a.rating)}<span class="vides">${"★".repeat(5 - a.rating)}</span></span> · ${a.display_name}</p>
          ${a.comment ? html`<p class="avis-texte">${a.comment}</p>` : ""}
          ${adm ? html`<div class="boutons"><button class="bouton clair" data-action="avis-masquer" data-id="${a.id}" data-masque="${a.hidden ? "0" : "1"}">${a.hidden ? "Réafficher" : "Masquer"}</button></div>` : ""}</article>`)}</div>`
        : vide("Les avis de vos clients apparaîtront ici après leurs livraisons.")}`;
    },
    signalements: () => html`<h1>Produits signalés</h1>${S.signalements.length ? html`<div class="liste">${S.signalements.map(s => {
      const p = S.produits.find(x => x.id === s.product_id);
      return html`<article class="commande-carte"><h3>${p ? p.name : "Produit supprimé"}</h3><p class="note">« ${s.reason} »</p>
        ${p ? html`<p class="aide">Vendeur : ${nomVendeur(p.vendor_id)} · ${p.blocked ? "Bloqué" : p.published ? "En ligne" : "Masqué"}</p>` : ""}
        <div class="boutons">${p ? html`${boutonModeration(p)}<button class="bouton danger" data-action="suppr-produit" data-id="${p.id}">Supprimer</button>` : ""}<button class="bouton clair" data-action="classer" data-id="${s.id}">Classer</button></div></article>`;
    })}</div>` : vide("Aucun signalement à traiter.")}`,
    tableau() {
      const mes = miennes(), produits = S.produits.filter(p => p.vendor_id === S.moi.id), cmd = groupes(mes);
      const n = s => cmd.filter(g => g.etape === s).length;
      const aTraiter = cmd.filter(g => ["nouvelle", "confirmee", "prete"].includes(g.etape)).sort((a, b) => ORDRE.indexOf(a.etape) - ORDRE.indexOf(b.etape) || new Date(a.o.created_at) - new Date(b.o.created_at));
      const ventes = mes.filter(l => l.status === "livree").reduce((t, l) => t + l.unit_price * l.quantity, 0);
      const bas = produits.filter(p => p.stock <= 3);
      return html`<h1>Bonjour, ${S.moi.shop_name}</h1>
        <div class="carte rappel" id="rappel-notif" hidden><p id="rappel-texte"><b>🔔 Soyez averti à chaque commande</b><br><span id="rappel-detail"></span></p>
          <div class="boutons"><button type="button" class="bouton" id="rappel-activer" data-action="notif-activer">Activer les notifications</button><button type="button" class="bouton" id="rappel-installer" data-action="installer" hidden>Télécharger l'application</button><button type="button" class="bouton clair" data-action="rappel-plus-tard">Plus tard</button></div></div>
        <div class="chiffres"><a class="fort" href="#/espace/commandes" data-action="filtre-lien" data-valeur="nouvelle"><span>À confirmer</span><b>${n("nouvelle")}</b></a><a href="#/espace/commandes" data-action="filtre-lien" data-valeur="confirmee"><span>À préparer</span><b>${n("confirmee")}</b></a><a href="#/espace/commandes" data-action="filtre-lien" data-valeur="prete"><span>Prêtes à livrer</span><b>${n("prete")}</b></a><div><span>Livré, non payé</span><b>${prix(mes.filter(l => l.status === "livree" && !paye(l)).reduce((t, l) => t + l.unit_price * l.quantity, 0))}</b></div><div><span>Ventes livrées</span><b>${prix(ventes)}</b></div><div><span>Produits</span><b>${produits.length}</b></div><div><span>En rupture</span><b>${produits.filter(p => !p.stock).length}</b></div></div>
        <h2>À traiter</h2>${aTraiter.length ? html`<div class="liste">${aTraiter.slice(0, 4).map(carteCommande)}</div>${aTraiter.length > 4 ? html`<p><a href="#/espace/commandes">Voir les ${aTraiter.length} commandes à traiter →</a></p>` : ""}` : vide("Rien à traiter pour le moment.")}
        <h2>Meilleures ventes</h2>${meilleures()}
        <h2>Stocks faibles</h2>${bas.length ? tableauProduits(bas) : vide("Tous vos stocks sont suffisants.")}`;
    },
    commandes() {
      const l = affichees(), ailleurs = vueAutres();
      return html`<div class="titre"><h1>Commandes</h1><div class="boutons"><button class="bouton clair" data-action="exporter">Exporter (Excel / CSV)</button><button class="bouton clair" data-action="actualiser">Actualiser</button></div></div>
        ${admin() ? html`<div class="filtres vues">${[["miennes", "Mes commandes", miennes().length], ["autres", "Autres vendeurs", autres().length]].map(v => html`<button class="${S.vue === v[0] ? "actif" : ""}" aria-pressed="${S.vue === v[0] ? "true" : "false"}" data-action="vue" data-valeur="${v[0]}">${v[1]} (${v[2]})</button>`)}</div>` : ""}
        <div class="filtres">${[["toutes", "Toutes"], ...Object.entries(NOMS)].map(f => html`<button class="${S.filtre === f[0] ? "actif" : ""}" aria-pressed="${S.filtre === f[0] ? "true" : "false"}" data-action="filtre" data-valeur="${f[0]}">${f[1]}</button>`)}</div>
        <p class="aide">${ailleurs ? "Rien à faire ici : chaque vendeur traite ses commandes. Cette liste sert à suivre l'activité ou à supprimer un essai." : "Un bouton fait avancer toute la commande : Confirmée → Prête à livrer → Livrée. Le client est prévenu à chaque étape. Le stock diminue à la confirmation et revient en cas d'annulation."}</p>
        ${l.length ? html`<div class="liste">${l.map(carteCommande)}</div>` : vide("Aucune commande dans cette liste.")}`;
    },
    produits() {
      /* L'administratrice voit d'abord ses propres produits ; la liste déroulante permet de consulter ceux d'un vendeur ou de tous. */
      const adm = admin(), liste = adm ? S.produits.filter(p => S.pv === "tous" || p.vendor_id === (S.pv === "moi" ? S.moi.id : S.pv)) : S.produits;
      const boutiques = adm ? S.vendeurs.filter(v => v.id !== S.moi.id && S.produits.some(p => p.vendor_id === v.id)) : [];
      return html`<div class="titre"><h1>Produits et stocks</h1><button class="bouton" data-action="produit">+ Ajouter un produit</button></div>
      ${S.produits.length ? html`<p class="aide">Astuce : le bouton « Partager » prépare une image prête pour votre statut WhatsApp, Instagram ou TikTok, avec le prix et le lien pour commander.</p>` : ""}
      ${S.produits.length ? html`<div class="outils">${adm ? html`<select id="boutique-produit" aria-label="Choisir la boutique"><option value="moi" ${S.pv === "moi" ? brut("selected") : ""}>Mes produits</option><option value="tous" ${S.pv === "tous" ? brut("selected") : ""}>Tous les vendeurs</option>${boutiques.map(v => html`<option value="${v.id}" ${S.pv === v.id ? brut("selected") : ""}>${v.shop_name} (${S.produits.filter(p => p.vendor_id === v.id).length})</option>`)}</select>` : ""}<input type="search" id="cherche-produit" placeholder="Chercher dans les produits" aria-label="Chercher dans les produits">
        <select id="etat-produit" aria-label="Filtrer par état"><option value="">Tous les états</option><option value="rupture">En rupture</option><option value="faible">Stock faible (1 à 3)</option><option value="masque">Masqués</option><option value="bloque">Bloqués</option></select></div>
        ${liste.length ? tableauProduits(liste) : vide("Aucun produit ici. Choisissez un vendeur dans la liste pour voir les siens.")}` : vide("Ajoutez votre premier produit.")}`;
    },
    vendeurs: () => html`<h1>Vendeurs</h1>
      <div class="carte"><h2>Ajouter un vendeur</h2>
        <p class="aide">Les inscriptions se traitent dans « Demandes ». Ce formulaire reste utile pour un compte déjà créé dans Supabase (Authentication, Users).</p>
        <form data-form="vendeur" class="formulaire ligne"><label>E-mail<input type="email" name="email" required maxlength="120"></label><label>Nom de sa boutique<input name="boutique" required minlength="2" maxlength="60"></label><label>Téléphone<input name="tel" type="tel" maxlength="20"></label><button class="bouton">Ajouter</button></form></div>
      <div class="tableau"><table><thead><tr><th>Boutique</th><th>Contact</th><th>État</th><th>Action</th></tr></thead><tbody>
        ${S.vendeurs.map(v => html`<tr><td><b>${v.shop_name}</b><br><small>${unPays(v.country).drapeau} ${[v.city, v.region].filter(Boolean).join(", ") || unPays(v.country).nom}</small></td><td>${v.email}<br>${v.phone}</td><td><span class="etiquette ${v.active ? "livree" : "annulee"}">${v.active ? "Actif" : "Désactivé"}</span></td>
          <td>${v.role === "admin" ? "Administrateur" : html`<button class="bouton clair" data-action="activer" data-id="${v.id}" data-actif="${v.active ? "0" : "1"}">${v.active ? "Désactiver" : "Réactiver"}</button> ${v.active ? html`<button class="bouton clair" data-action="relancer" data-id="${v.id}">Envoyer un lien d'accès</button> <button class="bouton clair" data-action="lien-direct" data-id="${v.id}">Lien WhatsApp</button>` : ""}`}</td></tr>`)}</tbody></table></div>`,
    suivi() {
      const echecs = autres().filter(l => ["refusee", "annulee"].includes(l.status));
      const suspect = v => v.refusees + v.annulees >= 3 && (v.refusees + v.annulees) / v.total >= 0.3;
      const date = d => new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
      const etat = (s, p) => NOMS[s] + (p === "paye" ? ", payé" : "");
      return html`<div class="titre"><h1>Suivi des vendeurs</h1></div>
        <p class="aide">« À vérifier » signale au moins 3 refus ou annulations représentant 30 % des articles ou plus. Ce n'est pas une preuve : appelez les clients avant de décider.</p>
        ${S.suivi.length ? html`<div class="tableau"><table><thead><tr><th>Boutique</th><th>Articles commandés</th><th>Livrés</th><th>Refusés</th><th>Annulés</th><th>En attente depuis plus de 24 h</th><th>Avis</th></tr></thead><tbody>
          ${S.suivi.map(v => html`<tr><td><b>${v.shop_name}</b>${v.active ? "" : " (désactivé)"}</td><td>${v.total}</td><td>${v.livrees}</td><td>${v.refusees}</td><td>${v.annulees}</td><td>${v.en_retard}</td><td>${suspect(v) ? html`<span class="etiquette annulee">À vérifier</span>` : v.en_retard ? html`<span class="etiquette nouvelle">En retard</span>` : "Rien à signaler"}</td></tr>`)}</tbody></table></div>` : vide("Aucun vendeur pour le moment.")}
        <h2>Refus et annulations</h2>${echecs.length ? html`<div class="liste">${echecs.slice(0, 30).map(commande)}</div>` : vide("Aucun refus ni annulation chez les autres vendeurs.")}
        <h2>Historique des changements</h2>${S.historique.length ? html`<div class="tableau"><table><thead><tr><th>Date</th><th>Vendeur</th><th>Commande</th><th>Changement</th><th>Motif</th></tr></thead><tbody>
          ${S.historique.map(h => html`<tr><td>${date(h.created_at)}</td><td>${nomVendeur(h.vendor_id)}</td><td>${h.reference}<br>${h.product_name}</td><td>${h.action === "suppression" ? "Supprimée (était : " + etat(h.old_status, h.old_payment) + ")" : etat(h.old_status, h.old_payment) + " → " + etat(h.new_status, h.new_payment)}</td><td>${h.motif}</td></tr>`)}</tbody></table></div>` : vide("Les changements de commandes apparaîtront ici.")}`;
    },
    categories: () => html`<div class="titre"><h1>Catégories</h1><button class="bouton" data-action="categorie">+ Nouvelle catégorie</button></div>
      <div class="tableau"><table><tbody>${S.categories.map(c => html`<tr><td><img src="${photo(c.image)}" alt=""></td><td><b>${c.name}</b></td><td>Position ${c.position}</td><td><button class="bouton clair" data-action="categorie" data-id="${c.id}">Modifier</button> <button class="bouton danger" data-action="suppr-categorie" data-id="${c.id}">Supprimer</button></td></tr>`)}</tbody></table></div>`,
    inviter() {
      const lien = location.origin + location.pathname + "#/boutique?vendeur=" + window.cleBoutique(S.moi.id, S.moi.shop_name);
      const message = "Bonjour 👋 Ma boutique « " + S.moi.shop_name + " » est maintenant sur EMarket !\n\nTu peux voir tous mes produits et commander ici :\n👉 " + lien + "\n\nPartage-la à ceux qui pourraient être intéressés. Merci !";
      return html`<h1>Inviter mes clients</h1>
        <p class="aide">Vos clients voient seulement vos produits avec ce lien. Partagez-le sur votre statut WhatsApp, Instagram ou TikTok, une fois par semaine : c'est le meilleur moyen d'avoir des commandes.</p>
        <div class="carte"><div class="formulaire"><label>Le lien de votre boutique<input id="copie-lien" readonly value="${lien}"></label></div>
          <div class="boutons"><button type="button" class="bouton" data-action="copier" data-cible="copie-lien">Copier le lien</button><a class="bouton clair" href="${lien}" target="_blank" rel="noopener noreferrer">Voir ma boutique</a></div></div>
        <div class="carte"><div class="formulaire"><label>Message prêt à envoyer<textarea id="copie-message" readonly rows="7">${message}</textarea></label></div>
          <div class="boutons"><a class="bouton" href="https://wa.me/?text=${encodeURIComponent(message)}" target="_blank" rel="noopener noreferrer">Envoyer par WhatsApp</a><button type="button" class="bouton clair" data-action="copier" data-cible="copie-message">Copier le message</button></div></div>`;
    },
    compte: () => html`<h1>Mon compte</h1>
      ${carteLieu()}
      <div class="carte"><h2>Photo de ma boutique</h2><p class="aide">Votre logo ou une belle photo : elle s'affiche dans la liste « Boutiques » du site. Une photo carrée est idéale.</p>
        <div class="logo-compte">${/^(https:\/\/|data:image\/jpeg;)/.test(S.moi.logo || "") ? html`<img class="logo-b" src="${S.moi.logo}" alt="Logo actuel">` : html`<span class="logo-b initiale" aria-hidden="true">${String(S.moi.shop_name).trim().charAt(0).toUpperCase()}</span>`}
          <form data-form="logo" class="formulaire"><label>Choisir une photo<input type="file" name="fichier" accept="image/jpeg,image/png,image/webp" required></label><button class="bouton">Enregistrer la photo</button></form></div>
        ${S.moi.logo ? html`<div class="boutons"><button type="button" class="bouton clair" data-action="retirer-logo">Retirer la photo</button></div>` : ""}</div>
      ${admin() ? carteNomAdmin() : carteNom()}
      <div class="carte"><h2>Présentation de ma boutique</h2><p class="aide">Quelques mots pour vos clients (200 caractères). Pas de numéro de téléphone, de lien ni d'e-mail : les commandes passent par EMarket.</p>
        <form data-form="bio" class="formulaire"><label>Présentation<textarea name="bio" rows="3" maxlength="200" placeholder="Ex. Huiles et soins naturels faits main à Dakar">${S.moi.bio || ""}</textarea></label><button class="bouton">Enregistrer</button></form></div>
      <div class="carte"><h2>Notifications de commande</h2><p class="aide">Recevez une alerte sur ce téléphone ou cet ordinateur quand une commande arrive, même si l'application est fermée. À faire sur chaque appareil.</p>
        <p id="etat-notif" class="note">Vérification…</p>
        <div class="boutons"><button type="button" class="bouton" id="notif-activer" data-action="notif-activer" hidden>Activer les notifications</button><button type="button" class="bouton clair" id="notif-desactiver" data-action="notif-desactiver" hidden>Désactiver sur cet appareil</button><button type="button" class="bouton" id="notif-installer" data-action="installer" hidden>Télécharger l'application</button></div></div>
      <div class="carte"><p><b>${S.moi.shop_name}</b><br>${S.moi.email}</p>
      <form data-form="motdepasse" class="formulaire"><label>Nouveau mot de passe (10 caractères minimum)<input type="password" name="mdp" required minlength="10" autocomplete="new-password"></label><label>Confirmer<input type="password" name="mdp2" required minlength="10" autocomplete="new-password"></label><button class="bouton">Changer le mot de passe</button></form></div>`
  };

  /* Partage d'un produit : une image (photo, prix, lien) à publier sur le statut WhatsApp, Instagram, TikTok… */
  const lienProduit = p => location.origin + location.pathname + "#/produit/" + p.id;
  const legendeProduit = (p, avecDescription) => [p.name,
    p.old_price > p.price ? "En promotion : " + prix(p.price, p.vendor_id) + " au lieu de " + prix(p.old_price, p.vendor_id) : prix(p.price, p.vendor_id),
    "Boutique : " + S.moi.shop_name,
    ...(avecDescription && p.description ? ["", String(p.description).trim().slice(0, 300)] : []),
    "", "Commander ici 👉 " + lienProduit(p)].join("\n");
  const chargerImage = src => new Promise((ok, ko) => {
    const i = new Image(); if (!/^(data:|img\/)/.test(src)) i.crossOrigin = "anonymous";
    i.onload = () => ok(i); i.onerror = () => ko(new Error("Photo illisible")); i.src = src;
  });
  const arrondi = (x, a, b, w, h, r) => { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); };
  function lignesTexte(x, texte, largeur, max) {
    const out = []; let l = "";
    for (const m of String(texte).replace(/\s+/g, " ").trim().split(" ")) {
      const t = l ? l + " " + m : m;
      if (!l || x.measureText(t).width <= largeur) l = t; else { out.push(l); l = m; }
    }
    if (l) out.push(l);
    if (out.length > max) { out.length = max; let d = out[max - 1]; while (d.length > 1 && x.measureText(d + "…").width > largeur) d = d.slice(0, -1); out[max - 1] = d.trimEnd() + "…"; }
    return out;
  }
  async function afficheProduit(p, o) {
    const carre = o.format === "carre", W = 1080, H = carre ? 1080 : 1920, c = document.createElement("canvas");
    c.width = W; c.height = H;
    const x = c.getContext("2d"), police = "Figtree, 'Segoe UI', Roboto, Arial, sans-serif";
    try { await Promise.all([document.fonts.load("800 60px Figtree"), document.fonts.load("600 40px Figtree")]); } catch { /* police de secours */ }
    const [img, logo] = await Promise.all([chargerImage(photo(o.photo)), chargerImage("img/logo-complet.png").catch(() => null)]);
    const promo = p.old_price > p.price, orange = "#ff8a00";
    x.fillStyle = "#161616"; x.fillRect(0, 0, W, H); x.textBaseline = "top";
    const bx = carre ? 0 : 40, by = carre ? 0 : 200, bw = carre ? W : 1000, bh = carre ? (o.description ? 470 : 520) : (o.description ? 900 : 1000);
    x.save(); if (carre) { x.beginPath(); x.rect(bx, by, bw, bh); x.clip(); } else { arrondi(x, bx, by, bw, bh, 48); x.clip(); }
    x.fillStyle = "#fff"; x.fillRect(bx, by, bw, bh);
    const iw = img.naturalWidth || 400, ih = img.naturalHeight || 400, r = Math.max(bw / iw, bh / ih);
    x.drawImage(img, bx + (bw - iw * r) / 2, by + (bh - ih * r) / 2, iw * r, ih * r);
    x.restore();
    // logo EMarket
    const lw = carre ? 210 : 300, lh = carre ? 96 : 140, lx = carre ? 24 : 40, ly = carre ? 24 : 36;
    x.fillStyle = "#fff"; arrondi(x, lx, ly, lw, lh, 28); x.fill();
    if (logo) { const h = lh - 20, w = h * (logo.naturalWidth || 755) / (logo.naturalHeight || 520); x.drawImage(logo, lx + (lw - w) / 2, ly + 10, w, h); }
    if (!carre) { x.fillStyle = "#fff"; x.textAlign = "right"; x.font = "800 46px " + police; x.fillText(S.moi.shop_name, W - 40, 82, 640); x.textAlign = "left"; }
    if (promo) { x.fillStyle = orange; const px = carre ? W - 254 : bx + 24, py = carre ? 24 : by + 24; arrondi(x, px, py, 230, 80, 40); x.fill(); x.fillStyle = "#161616"; x.textAlign = "center"; x.font = "800 48px " + police; x.fillText("PROMO", px + 115, py + 17); x.textAlign = "left"; }
    // texte
    let y = by + bh + (carre ? 50 : 80);
    const nom = carre ? 60 : 74; x.font = "800 " + nom + "px " + police; x.fillStyle = "#fff";
    for (const l of lignesTexte(x, p.name, 1000, 2)) { x.fillText(l, 40, y, 1000); y += Math.round(nom * 1.15); }
    y += carre ? 14 : 20;
    const gros = carre ? 92 : 116; x.font = "800 " + gros + "px " + police; x.fillStyle = orange;
    const texteprix = prix(p.price, p.vendor_id); x.fillText(texteprix, 40, y, 1000);
    if (promo) { const w = Math.min(1000, x.measureText(texteprix).width), pt = carre ? 40 : 50; x.font = "600 " + pt + "px " + police; x.fillStyle = "#b8b8b8"; const a = prix(p.old_price, p.vendor_id), ax = 40 + w + 28, ay = y + gros - pt - 16; x.fillText(a, ax, ay, 1040 - ax); const aw = Math.min(1040 - ax, x.measureText(a).width); x.fillRect(ax, ay + pt * .52, aw, 4); }
    y += Math.round(gros * 1.1) + (carre ? 16 : 24);
    if (o.description && p.description) { const t = carre ? 36 : 44; x.font = "500 " + t + "px " + police; x.fillStyle = "#d8d8d8"; for (const l of lignesTexte(x, p.description, 1000, carre ? 2 : 3)) { x.fillText(l, 40, y, 1000); y += Math.round(t * 1.3); } }
    // bandeau du bas
    const bb = carre ? 130 : 190; x.fillStyle = orange; x.fillRect(0, H - bb, W, bb); x.fillStyle = "#161616"; x.textAlign = "center";
    x.font = "800 " + (carre ? 48 : 62) + "px " + police; x.fillText("Commandez sur EMarket", W / 2, H - bb + (carre ? 18 : 34), 1000);
    x.font = "600 " + (carre ? 34 : 40) + "px " + police;
    x.fillText((carre ? S.moi.shop_name + " · " : "") + location.host + location.pathname.replace(/\/$/, ""), W / 2, H - bb + (carre ? 80 : 112), 1000);
    return c;
  }

  const tableauProduits = l => html`<div class="tableau produits-liste"><table><thead><tr><th></th><th>Produit</th><th>Prix</th><th>Stock</th><th>Actions</th></tr></thead><tbody>
    ${l.map(p => html`<tr data-nom="${p.name.toLowerCase()}" data-etat="${!p.stock ? "rupture" : p.stock <= 3 ? "faible" : ""} ${p.published ? "" : "masque"} ${p.blocked ? "bloque" : ""}"><td><img src="${photo(p.image)}" alt=""></td>
      <td class="nom-produit"><b>${p.name}</b><br><small>${p.blocked ? "Bloqué : " + p.blocked_reason : p.published ? "En ligne" : "Masqué"}${admin() ? " · " + nomVendeur(p.vendor_id) : ""}</small></td><td class="prix-produit">${prix(p.price, p.vendor_id)}</td>
      <td class="stock-produit"><form data-form="stock" data-id="${p.id}" class="stock-form"><input type="number" name="stock" value="${p.stock}" min="0" max="100000" required aria-label="Stock de ${p.name}" class="${p.stock <= 3 ? "faible" : ""}"><button class="bouton clair">OK</button></form></td>
      <td class="actions-produit">${p.vendor_id === S.moi.id && p.published && !p.blocked ? html`<button class="bouton" data-action="partager" data-id="${p.id}">Partager</button> ` : ""}<button class="bouton clair" data-action="produit" data-id="${p.id}">Modifier</button> <button class="bouton danger" data-action="suppr-produit" data-id="${p.id}">Supprimer</button> ${admin() && p.vendor_id !== S.moi.id ? boutonModeration(p) : ""}</td></tr>`)}</tbody></table></div>`;

  const boutonModeration = p => p.blocked ? html`<button class="bouton clair" data-action="debloquer" data-id="${p.id}">Débloquer</button>`
    : html`<button class="bouton danger" data-action="bloquer" data-id="${p.id}">Bloquer</button>`;

  /* Après une décision : confirme, ou propose le lien à transmettre si l'e-mail n'est pas parti. */
  async function annoncer(r, texte, tel, pays, direct = false) {
    await naviguer(true);
    if (r?.demo) return dire(texte + " (démonstration : aucun e-mail)");
    if (r?.envoye) return dire(texte + " : e-mail envoyé");
    const n = tel ? numeroWa(tel, pays) : "";
    const message = r?.lien ? (direct
      ? "Bonjour 👋 Voici ton lien d'accès personnel EMarket (il ne sert qu'une fois : ouvre-le quand tu veux) :\n👉 " + r.lien + "\n\nChoisis ton mot de passe, puis connecte-toi à ton espace vendeur. Si tu as une question, écris-moi ici. Merci"
      : "Bonjour 👋 Ta demande est validée, bienvenue sur EMarket ! 🎉\n\nVoici ton lien d'accès personnel (il ne sert qu'une fois : ouvre-le quand tu veux) :\n👉 " + r.lien + "\n\nChoisis ton mot de passe, puis ajoute tes produits (jusqu'à 5 photos chacun). Si tu as une question, écris-moi ici. Merci")
      : "Réponse à votre demande vendeur EMarket : elle n'a pas été retenue.";
    fenetre(direct ? "Lien d'accès" : "E-mail non envoyé", html`<p>${texte}${direct ? "" : ", mais l'e-mail n'est pas parti"}. Envoyez ce message à la personne (le lien est personnel).</p>
      ${r?.lien ? html`<div class="formulaire"><label>Lien personnel<input id="copie-lien" readonly value="${r.lien}"></label></div><div class="boutons"><button type="button" class="bouton" data-action="copier" data-cible="copie-lien">Copier le lien</button></div>` : ""}
      <div class="formulaire"><label>Message prêt à envoyer<textarea id="copie-message" readonly rows="8">${message}</textarea></label></div>
      <div class="boutons"><button type="button" class="bouton clair" data-action="copier" data-cible="copie-message">Copier le message</button></div>
      ${n ? html`<div class="boutons"><a class="bouton" href="https://wa.me/${n}?text=${encodeURIComponent(message)}" target="_blank" rel="noopener noreferrer">Envoyer par WhatsApp</a> <a class="bouton clair" href="sms:+${n}?body=${encodeURIComponent(message)}">Envoyer par SMS</a></div>` : ""}`);
  }

  /* Confirmation intégrée à la page : le navigateur peut bloquer les fenêtres « confirm », pas celle-ci. */
  function demander(texte, libelle = "Confirmer") {
    return new Promise(fin => {
      const d = $("#fenetre"); let rendu = false;
      const rendre = v => { if (rendu) return; rendu = true; d.removeEventListener("close", annule); fin(v); };
      const annule = () => rendre(false);
      fenetre("Confirmation", html`<p>${texte}</p><div class="boutons confirmation"><button type="button" class="bouton grand" data-oui>${libelle}</button><button type="button" class="bouton clair grand" data-non>Annuler</button></div>`);
      d.addEventListener("close", annule);
      d.querySelector("[data-oui]").addEventListener("click", () => { rendre(true); d.close(); });
      d.querySelector("[data-non]").addEventListener("click", () => d.close());
      d.querySelector("[data-oui]").focus();
    });
  }
  function fenetre(titre, corps) {
    const d = $("#fenetre");
    document.body.append($("#message"));
    poser(d, html`<div class="titre"><h2>${titre}</h2><button type="button" class="fermer" data-action="fermer" aria-label="Fermer">×</button></div>${corps}`);
    d.showModal();
  }

  /* La photo est redessinée : taille réduite et métadonnées (position GPS) supprimées. */
  async function preparerPhoto(fichier, maxi = 1000) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(fichier.type)) throw new Error("Photo au format JPG, PNG ou WebP uniquement");
    if (fichier.size > 10 * 1024 * 1024) throw new Error("Photo trop lourde (10 Mo maximum)");
    const image = await createImageBitmap(fichier).catch(() => { throw new Error("Fichier image illisible"); });
    const r = Math.min(1, maxi / Math.max(image.width, image.height));
    const c = document.createElement("canvas");
    c.width = Math.round(image.width * r); c.height = Math.round(image.height * r);
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(image, 0, 0, c.width, c.height);
    return new Promise(res => c.toBlob(res, "image/jpeg", .82));
  }

  async function agir(promesse, texte) { await promesse; await naviguer(true); dire(texte); }

  /* Numérote les catégories 1, 2, 3… en plaçant celle choisie au rang demandé. */
  async function ranger(id, nom, rang) {
    const liste = await DB.categories();
    const choisie = liste.find(c => id ? c.id === id : c.name === nom);
    const ordre = liste.filter(c => c !== choisie);
    if (choisie) ordre.splice(Math.max(0, rang - 1), 0, choisie);
    for (const [i, c] of ordre.entries())
      if (c.position !== i + 1) await DB.enregistrerCategorie({ name: c.name, image: c.image, position: i + 1 }, c.id);
  }

  /* Les valeurs commençant par = + - @ sont neutralisées pour qu'Excel ne les exécute pas. */
  const cellule = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  function exporter() {
    if (window.APERCU) return dire("L'export fonctionne dans la version téléchargée", true);
    const l = affichees().flatMap(g => g.lignes);
    if (!l.length) return dire("Aucune commande à exporter", true);
    const lignes = [["Référence", "Date", "Livraison", "Paiement", "Produit", "Quantité", "Prix unitaire", "Montant", "Monnaie", "Client", "Téléphone", "Adresse", "Vendeur", "Motif"],
      ...l.map(x => [x.orders.reference, new Date(x.orders.created_at).toLocaleString("fr-FR"), NOMS[x.status], paye(x) ? "Payé" : "Non payé", x.product_name, x.quantity, x.unit_price, x.unit_price * x.quantity, devise(x.vendor_id),
        x.orders.customer_name, x.orders.phone, x.orders.address, nomVendeur(x.vendor_id), x.motif || ""])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + lignes.map(r => r.map(cellule).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    a.download = "commandes-" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* Promotion : un seul champ « prix en promotion », avec l'aperçu de ce que verront les clients. */
  function majPromo(f) {
    if (!f?.elements.promo) return;
    const e = f.elements, promo = e.promo.checked, n = Number(e.normal.value), r = Number(e.price.value);
    const F = x => x.toLocaleString("fr-FR") + " " + devise(S.moi.id);
    f.querySelector(".promo-champ").hidden = !promo;
    f.querySelector(".apercu-promo").textContent = !promo || !(n > 0) || !(r > 0) ? ""
      : r < n ? `Vos clients verront : ${F(n)} barré, puis ${F(r)} (−${Math.round((1 - r / n) * 100)} %)`
      : "Le prix en promotion doit être plus bas que le prix normal";
  }
  document.addEventListener("input", e => majPromo(e.target.closest('[data-form="produit"]')));

  document.addEventListener("change", async e => {
    if (e.target.name === "pays" && e.target.form?.dataset.form === "lieu") { poser($("#zone-region-compte", e.target.form), champRegion(e.target.value)); return; }
    if (e.target.id !== "boutique-produit") return;
    S.pv = e.target.value; await naviguer(true);
  });
  document.addEventListener("input", e => {
    if (!["cherche-produit", "etat-produit"].includes(e.target.id)) return;
    const mot = $("#cherche-produit").value.trim().toLowerCase(), etat = $("#etat-produit").value;
    document.querySelectorAll("tr[data-nom]").forEach(r => { r.hidden = !r.dataset.nom.includes(mot) || (etat && !r.dataset.etat.split(" ").includes(etat)); });
  });

  document.addEventListener("keydown", e => { const f = $("#feuille-plus"); if (e.key === "Escape" && f && !f.hidden) actions["plus-menu"](); });

  /* Vérifie chaque minute l'arrivée de nouvelles commandes, sans gêner une saisie en cours. */
  setInterval(async () => {
    const libre = () => location.hash.startsWith("#/espace") && S.moi && ["tableau", "commandes"].includes(S.onglet) && !document.hidden && !$("#fenetre").open && !document.activeElement?.matches("input,textarea,select");
    if (!libre()) return;
    try {
      const connues = new Set(S.lignes.map(l => l.id));
      const l = await DB.lignes(S.moi);
      if (libre() && l.some(x => x.vendor_id === S.moi.id && !connues.has(x.id))) { await naviguer(true); dire("Nouvelle commande reçue"); }
    } catch (e) { console.error(e); }
  }, 60000);

  Object.assign(actions, {
    "avis-masquer": async el => {
      const masque = el.dataset.masque === "1";
      if (masque && !await demander("Masquer cet avis ? Il disparaîtra du site et de la moyenne.")) return;
      return agir(DB.masquerAvis(Number(el.dataset.id), masque), masque ? "Avis masqué" : "Avis réaffiché");
    },
    "commission-recue": async el => { if (await demander("Confirmer que vous avez reçu cette commission ?")) return agir(DB.payerCommissions(el.dataset.ids.split(",").map(Number)), "Commission enregistrée"); },
    exporter,
    essai: async el => { await DB.connexion(el.dataset.email, ""); location.hash = "#/espace/tableau"; await naviguer(); },
    deconnexion: async () => { await DB.deconnexion(); location.hash = "#/espace"; await naviguer(); },
    fermer: () => $("#fenetre").close(),
    actualiser: () => agir(Promise.resolve(), "Liste actualisée"),
    vue: async el => { S.vue = el.dataset.valeur; await naviguer(true); },
    filtre: async el => { S.filtre = el.dataset.valeur; await naviguer(true); },
    "filtre-lien": el => { S.filtre = el.dataset.valeur; if (location.hash === "#/espace/commandes") naviguer(true); else location.hash = "#/espace/commandes"; },   // ouvre « Commandes » déjà filtré
    "plus-menu": el => {
      const f = $("#feuille-plus"), b = $('[data-action="plus-menu"][aria-controls]'); if (!f) return;
      f.hidden = !f.hidden; b?.setAttribute("aria-expanded", String(!f.hidden));
      if (!f.hidden) f.querySelector("a,button")?.focus();
    },
    etape: async el => {
      const g = groupeDe(el), s = el.dataset.statut; if (!g) return;
      const ref = g.o.reference, verbe = { confirmee: "Confirmer", prete: "Passer à « Prête à livrer »", livree: "Passer à « Livrée »", refusee: "Refuser", annulee: "Annuler" }[s];
      if (MOTIFS[s]) return fenetre(verbe + " la commande " + ref, html`<p>${g.lignes.length} article(s) · ${g.o.customer_name}</p>
        <form data-form="echec-commande" data-cle="${g.cle}" data-statut="${s}" class="formulaire">
          <label>Motif (obligatoire)<select name="motif" required><option value="">Choisissez un motif</option>${[...MOTIFS[s], "Autre"].map(m => html`<option>${m}</option>`)}</select></label>
          <label>Précision (obligatoire pour « Autre »)<textarea name="precision" maxlength="200" rows="3"></textarea></label>
          <p class="aide">Le client sera prévenu. Le motif est enregistré et visible par la boutique ; une fausse déclaration entraîne la désactivation du compte.</p>
          <button class="bouton grand">${s === "refusee" ? "Confirmer le refus" : "Confirmer l'annulation"}</button></form>`);
      if (!await demander(verbe + " la commande " + ref + " ? Le client sera prévenu.")) return;
      return agir(DB.avancer(g.order_id, s), s === "confirmee" ? "Commande confirmée" : "Commande passée à : " + NOMS[s]);
    },
    "payer-commande": async el => {
      const g = groupeDe(el); if (!g) return;
      const somme = g.aPayer.reduce((t, l) => t + l.unit_price * l.quantity, 0);
      if (!await demander("Confirmer que vous avez reçu " + prix(somme, g.vendor_id) + " pour la commande " + g.o.reference + " (espèces, Wave, Orange Money…) ? Le client sera prévenu.")) return;
      return agir(DB.payerCommande(g.order_id), "Paiement enregistré");
    },
    statut: async el => {
      const l = ligneDe(el), verbe = { confirmee: "Confirmer", refusee: "Refuser", livree: "Marquer comme livrée", annulee: "Annuler" }[el.dataset.statut];
      const s = el.dataset.statut;
      if (MOTIFS[s]) return fenetre(verbe + " la commande", html`<p>${l.orders.reference} · ${l.quantity} × ${l.product_name}</p>
        <form data-form="echec" data-id="${l.id}" data-statut="${s}" class="formulaire">
          <label>Motif (obligatoire)<select name="motif" required><option value="">Choisissez un motif</option>${[...MOTIFS[s], "Autre"].map(m => html`<option>${m}</option>`)}</select></label>
          <label>Précision (obligatoire pour « Autre »)<textarea name="precision" maxlength="200" rows="3"></textarea></label>
          <p class="aide">Le motif est enregistré et visible par la boutique. Une fausse déclaration entraîne la désactivation du compte.</p>
          <button class="bouton grand">${s === "refusee" ? "Confirmer le refus" : "Confirmer l'annulation"}</button></form>`);
      if (!await demander(verbe + " la commande " + l.orders.reference + " (" + l.product_name + ") ?")) return;
      return agir(DB.statut(l.id, el.dataset.statut), "Commande mise à jour");
    },
    paiement: async el => {
      const l = ligneDe(el);
      if (!await demander("Confirmer que vous avez reçu " + montant(l) + " pour la commande " + l.orders.reference + " (espèces, Wave, Orange Money…) ?")) return;
      return agir(DB.paiement(l.id, true), "Paiement enregistré");
    },
    corriger: el => {
      const l = ligneDe(el), choix = [l.status, RETOURS[l.status]];
      fenetre("Modifier la commande", html`<p>${l.orders.reference} · ${l.quantity} × ${l.product_name}</p>
        <form data-form="correction" data-id="${l.id}" class="formulaire">
          <label>Livraison<select name="statut">${choix.map(c => html`<option value="${c}">${NOMS[c]}${c === l.status ? " (actuel)" : ""}</option>`)}</select></label>
          <label>Paiement<select name="paye"><option value="0">Non payé</option><option value="1" ${paye(l) ? brut("selected") : ""}>Payé</option></select></label>
          <p class="aide">Pour corriger une erreur : la commande revient d'une étape, sans prévenir le client. Un paiement se note sur une commande confirmée, prête ou livrée. Le stock est ajusté automatiquement.</p>
          <button class="bouton grand">Enregistrer la modification</button></form>`);
    },
    "suppr-commande": el => {
      const l = ligneDe(el), enStock = ["confirmee", "prete", "livree"].includes(l.status);
      fenetre("Supprimer de l'historique", html`<p><b>${l.orders.reference}</b> · ${l.quantity} × ${l.product_name} · ${montant(l)}<br>${l.orders.customer_name} · ${NOMS[l.status]}</p>
        <form data-form="suppression" data-id="${l.id}" class="formulaire">
          ${enStock ? html`<label class="case"><input type="checkbox" name="stock" checked> Remettre la quantité en stock (pour un essai)</label>` : ""}
          <p class="aide">Suppression définitive : l'article disparaît aussi des ventes, des commissions et de l'espace du vendeur${l.commission_paid_at ? ", alors que sa commission est déjà enregistrée comme reçue" : ""}.</p>
          <button class="bouton danger grand">Supprimer définitivement</button></form>`);
    },
    "notif-activer": async () => {
      if (!pushPossible()) return majNotif();
      if (await Notification.requestPermission() !== "granted") { await majNotif(); return dire("Notifications refusées"); }
      const r = await navigator.serviceWorker.ready;
      const s = (await r.pushManager.getSubscription()) || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octets(cleVapid()) });
      await DB.enregistrerPush(s.toJSON()); await majNotif(); await majRappel(); dire("Notifications activées");
    },
    "rappel-plus-tard": () => { try { localStorage.setItem("rappel-notif", String(Date.now())); } catch (e) { /* tant pis */ } const c = $("#rappel-notif"); if (c) c.hidden = true; },
    "notif-desactiver": async () => {
      const s = await abonnement(); if (s) { await DB.retirerPush(s.endpoint).catch(e => console.error(e)); await s.unsubscribe(); }
      await majNotif(); dire("Notifications désactivées");
    },
    "retirer-logo": async () => { await DB.definirLogo(""); await naviguer(true); dire("Photo retirée"); },
    copier: async el => {
      const c = document.getElementById(el.dataset.cible); if (!c) return;
      try { await navigator.clipboard.writeText(c.value); }
      catch { c.focus(); c.select(); if (!document.execCommand("copy")) throw new Error("Copie impossible : sélectionnez le texte et copiez-le"); }
      dire("Copié");
    },
    "lien-demande": async el => { const d = S.demandes.find(x => x.id === Number(el.dataset.id)); if (!d?.user_id) return; await annoncer(await DB.relancer(d.user_id, "lien"), "Lien créé", d.phone, d.country, true); },
    "suppr-demande": async el => {
      const d = S.demandes.find(x => x.id === Number(el.dataset.id));
      if (await demander("Supprimer définitivement la demande de « " + d.shop_name + " » ?" + (d.status === "acceptee" ? " Le compte vendeur reste en place." : ""))) return agir(DB.supprimerDemande(d.id), "Demande supprimée");
    },
    accepter: async el => {
      if (!await demander("Accepter cette demande et créer le compte vendeur ?")) return;
      const d = S.demandes.find(x => x.id === Number(el.dataset.id));
      el.disabled = true;
      try { await annoncer(await DB.decider(d.id, "accepter"), "Vendeur accepté", d.phone, d.country); } finally { el.disabled = false; }
    },
    refuser: el => fenetre("Refuser la demande", html`<form data-form="refus" data-id="${Number(el.dataset.id)}" class="formulaire"><label>Motif envoyé au candidat (facultatif)<textarea name="motif" maxlength="300" rows="3"></textarea></label><button class="bouton">Confirmer le refus</button></form>`),
    "nom-accepter": async el => { if (await demander("Accepter ce changement de nom ? Le lien de la boutique changera.")) await agir(DB.deciderNom(Number(el.dataset.id), true, ""), "Nom changé"); },
    "nom-refuser": el => fenetre("Refuser le changement de nom", html`<form data-form="nom-refus" data-id="${Number(el.dataset.id)}" class="formulaire"><label>Motif du refus (obligatoire, visible par le vendeur)<textarea name="motif" required minlength="3" maxlength="300" rows="3"></textarea></label><button class="bouton">Confirmer le refus</button></form>`),
    relancer: async el => { const v = S.vendeurs.find(x => x.id === el.dataset.id); await annoncer(await DB.relancer(v.id), "Lien créé", v.phone, v.country); },
    "lien-direct": async el => { const v = S.vendeurs.find(x => x.id === el.dataset.id); await annoncer(await DB.relancer(v.id, "lien"), "Lien créé", v.phone, v.country, true); },
    bloquer: el => fenetre("Bloquer le produit", html`<form data-form="blocage" data-id="${Number(el.dataset.id)}" class="formulaire"><label>Motif affiché au vendeur<input name="motif" required minlength="3" maxlength="300"></label><button class="bouton">Bloquer</button></form>`),
    debloquer: el => agir(DB.moderer(Number(el.dataset.id), false, ""), "Produit débloqué : le vendeur peut le republier"),
    classer: el => agir(DB.classer(Number(el.dataset.id)), "Signalement classé"),
    activer: el => agir(DB.activerVendeur(el.dataset.id, el.dataset.actif === "1"), "Vendeur mis à jour"),
    "suppr-produit": async el => { if (await demander("Supprimer définitivement ce produit ?")) return agir(DB.supprimerProduit(Number(el.dataset.id)), "Produit supprimé"); },
    "suppr-categorie": async el => { if (await demander("Supprimer cette catégorie ?")) return agir(DB.supprimerCategorie(Number(el.dataset.id)).then(() => ranger()), "Catégorie supprimée"); },
    produit: el => {
      const p = S.produits.find(x => x.id === Number(el.dataset.id)) || {};
      fenetre(p.id ? "Modifier le produit" : "Nouveau produit", html`<form data-form="produit" data-id="${p.id || ""}" class="formulaire" novalidate>
        <div class="corrections" role="alert" hidden></div>
        ${p.blocked ? html`<p class="corrections">Produit bloqué : ${p.blocked_reason}</p>` : ""}
        <label>Nom du produit<input name="name" required minlength="2" maxlength="80" value="${p.name || ""}"></label>
        <label>Catégorie<select name="category_id" required>${S.categories.map(c => html`<option value="${c.id}" ${c.id === p.category_id ? brut("selected") : ""}>${c.name}</option>`)}</select></label>
        <label>Prix normal (${devise(S.moi.id)})<input type="number" name="normal" required min="1" max="100000000" value="${(p.old_price > p.price ? p.old_price : p.price) || ""}"></label>
        <label class="case"><input type="checkbox" name="promo" ${p.old_price > p.price ? brut("checked") : ""}> Mettre ce produit en promotion</label>
        <div class="promo-champ" ${p.old_price > p.price ? "" : "hidden"}><label>Prix en promotion (${devise(S.moi.id)})<input type="number" name="price" min="1" max="100000000" value="${p.old_price > p.price ? p.price : ""}"></label><p class="apercu-promo" aria-live="polite"></p></div>
        <label>Quantité en stock<input type="number" name="stock" required min="0" max="100000" value="${p.stock ?? 1}"></label>
        <label>Description<textarea name="description" maxlength="1000" rows="4">${p.description || ""}</textarea></label>
        <fieldset class="photos-produit"><legend>Photos du produit (5 au maximum)</legend>
          ${[p.image, ...(p.images || [])].filter(Boolean).map((u, i) => html`<div class="photo-ligne"><img src="${photo(u)}" alt=""><label class="case"><input type="radio" name="principale" value="${i}" ${i === 0 ? brut("checked") : ""}> Photo principale</label><label class="case"><input type="checkbox" name="retirer" value="${i}"> Retirer</label></div>`)}
          <label>${p.image ? "Ajouter des photos" : "Ajouter des photos (la première sera la photo principale)"}<input type="file" name="fichiers" accept="image/jpeg,image/png,image/webp" multiple></label>
          <p class="aide">Face, dos, détail, couleurs : jusqu'à 5 photos.</p></fieldset>
        <label class="case"><input type="checkbox" name="published" ${p.published === false ? "" : brut("checked")}> Visible dans la boutique</label>
        <button class="bouton grand">Enregistrer</button></form>`);
      majPromo(document.querySelector('[data-form="produit"]'));
    },
    categorie: el => {
      const c = S.categories.find(x => x.id === Number(el.dataset.id)) || {};
      const images = ["mode-femme", "mode-homme", "beaute", "cosmetiques", "maison", "electronique", "alimentation", "enfants", "accessoires", "autre"];
      fenetre(c.id ? "Modifier la catégorie" : "Nouvelle catégorie", html`<form data-form="categorie" data-id="${c.id || ""}" class="formulaire">
        <label>Nom<input name="name" required minlength="2" maxlength="40" value="${c.name || ""}"></label>
        ${c.image ? html`<img class="apercu-categorie" src="${photo(c.image)}" alt="Image actuelle">` : ""}
        <label>Votre photo (JPG, PNG ou WebP)<input type="file" name="fichier" accept="image/jpeg,image/png,image/webp"></label>
        <label>Sans photo, utiliser un dessin<select name="image">${c.image && !c.image.startsWith("img/") ? html`<option value="${c.image}" selected>garder ma photo actuelle</option>` : ""}${images.map(i => html`<option value="img/cat-${i}.svg" ${c.image === "img/cat-" + i + ".svg" ? brut("selected") : ""}>${i.replace("-", " ")}</option>`)}</select></label>
        <label>Position (les autres se décalent automatiquement)<input type="number" name="position" required min="1" max="${S.categories.length + (c.id ? 0 : 1)}" value="${c.id ? S.categories.findIndex(x => x.id === c.id) + 1 : S.categories.length + 1}"></label>
        <button class="bouton grand">Enregistrer</button></form>`);
    }
  });

  Object.assign(actions, {
    partager: async el => {
      const p = S.produits.find(x => x.id === Number(el.dataset.id)); if (!p) return;
      const photos = [p.image, ...(p.images || [])].filter(Boolean);
      fenetre("Partager ce produit", html`<p class="aide"><b>${p.name}</b> : publiez cette image sur votre statut WhatsApp, Instagram, TikTok ou Facebook. Vos clients voient la photo et le prix, puis touchent le lien pour commander.</p>
        <div class="formulaire partage">
          <label>Format<select name="format"><option value="statut">Statut (vertical)</option><option value="carre">Carré (Facebook, Instagram)</option></select></label>
          ${photos.length > 1 ? html`<label>Photo<select name="photo">${photos.map((_, i) => html`<option value="${i}">Photo ${i + 1}${i ? "" : " (principale)"}</option>`)}</select></label>` : ""}
          ${p.description ? html`<label class="case"><input type="checkbox" name="desc"> Ajouter la description sur l'image</label>` : ""}
          <div class="apercu-affiche" id="apercu-affiche" aria-live="polite">Préparation…</div>
          <div class="boutons"><button type="button" class="bouton" id="aff-partager" hidden>Partager l'image</button><button type="button" class="bouton clair" id="aff-telecharger">Télécharger l'image</button></div>
          <label>Légende à coller avec l'image (le lien devient cliquable)<textarea id="copie-legende" readonly rows="6"></textarea></label>
          <div class="boutons"><button type="button" class="bouton clair" data-action="copier" data-cible="copie-legende">Copier la légende</button></div>
          <p class="aide">Sur WhatsApp : touchez « Partager l'image », choisissez WhatsApp puis « Mon statut » si le choix apparaît. Sinon, téléchargez l'image, ajoutez-la depuis votre galerie et collez la légende.</p>
        </div>`);
      const z = document.getElementById("fenetre"), f = z.querySelector(".partage"), zone = z.querySelector("#apercu-affiche");
      const champ = n => f.querySelector("[name=" + n + "]");
      const nomFichier = "emarket-" + (p.name.normalize("NFD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 40) || "produit") + ".jpg";
      let blob = null, tour = 0;
      const refaire = async () => {
        const mien = ++tour; blob = null; zone.textContent = "Préparation…";
        const o = { format: champ("format").value, photo: photos[Number(champ("photo")?.value || 0)], description: !!champ("desc")?.checked };
        z.querySelector("#copie-legende").value = legendeProduit(p, o.description);
        try {
          const c = await afficheProduit(p, o);
          const b = await new Promise((ok, ko) => { try { c.toBlob(x => x ? ok(x) : ko(new Error("vide")), "image/jpeg", .92); } catch (e) { ko(e); } });
          if (mien !== tour) return; blob = b; zone.replaceChildren(c);
        } catch (e) { if (mien === tour) zone.textContent = "Image impossible à préparer ici. Copiez la légende ci-dessous et envoyez la photo du produit depuis votre téléphone."; console.error(e); }
      };
      f.addEventListener("change", refaire);
      const peut = typeof File === "function" && navigator.canShare && navigator.canShare({ files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] });
      const bp = z.querySelector("#aff-partager"); bp.hidden = !peut;
      bp.addEventListener("click", async () => {
        if (!blob) return dire("L'image n'est pas prête");
        const d = { files: [new File([blob], nomFichier, { type: "image/jpeg" })], text: z.querySelector("#copie-legende").value };
        try { await navigator.share(d); } catch (e) { if (e.name !== "AbortError") dire("Partage impossible : téléchargez l'image"); }
      });
      z.querySelector("#aff-telecharger").addEventListener("click", () => {
        if (!blob) return dire("L'image n'est pas prête");
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nomFichier; document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000); dire("Image téléchargée : ajoutez-la à votre statut depuis la galerie");
      });
      refaire();
    }
  });

  Object.assign(formulaires, {
    async correction(f) {
      const l = ligneDe(f), statut = f.elements.statut.value, regle = f.elements.paye.value === "1";
      if (statut === l.status && regle === paye(l)) throw new Error("Aucun changement à enregistrer");
      const changements = [statut !== l.status && "livraison : " + NOMS[l.status] + " → " + NOMS[statut], regle !== paye(l) && "paiement : " + (regle ? "Payé" : "Non payé")].filter(Boolean);
      if (!await demander("Confirmer la modification (" + changements.join(" ; ") + ") ?")) return;
      await DB.corriger(l.id, statut, regle);
      $("#fenetre").close(); await agir(Promise.resolve(), "Commande modifiée");
    },
    async "echec-commande"(f) {
      const g = groupeDe(f), motif = f.elements.motif.value, precision = f.elements.precision.value.trim();
      if (!g) throw new Error("Commande introuvable : actualisez la page");
      if (!motif) throw new Error("Choisissez un motif");
      if (motif === "Autre" && precision.length < 5) throw new Error("Précisez le motif (5 caractères minimum)");
      await DB.avancer(g.order_id, f.dataset.statut, motif === "Autre" ? precision : motif + (precision ? " : " + precision : ""));
      $("#fenetre").close(); await agir(Promise.resolve(), "Commande mise à jour");
    },
    async echec(f) {
      const motif = f.elements.motif.value, precision = f.elements.precision.value.trim();
      if (!motif) throw new Error("Choisissez un motif");
      if (motif === "Autre" && precision.length < 5) throw new Error("Précisez le motif (5 caractères minimum)");
      await DB.statut(Number(f.dataset.id), f.dataset.statut, motif === "Autre" ? precision : motif + (precision ? " : " + precision : ""));
      $("#fenetre").close(); await agir(Promise.resolve(), "Commande mise à jour");
    },
    async suppression(f) {
      await DB.supprimerLigne(Number(f.dataset.id), !!f.elements.stock?.checked);
      $("#fenetre").close(); await agir(Promise.resolve(), "Commande supprimée");
    },
    async "oubli-vendeur"(f) {
      await DB.oubliVendeur(f.elements.email.value.trim());
      f.reset(); dire("Si cet e-mail est celui d'un vendeur, un lien vient d'être envoyé. Pensez à regarder les courriers indésirables.");
    },
    async connexion(f) {
      const attente = Math.ceil((bloqueJusque - Date.now()) / 1000);
      if (attente > 0) throw new Error("Trop d'essais. Patientez " + attente + " secondes.");
      try { await DB.connexion(f.elements.email.value, f.elements.mdp.value); echecs = 0; }
      catch (e) { if (++echecs >= 5) { bloqueJusque = Date.now() + 60000; echecs = 0; } throw e; }
      location.hash = "#/espace/tableau"; await naviguer();
    },
    stock: f => agir(DB.enregistrerProduit({ stock: Number(f.elements.stock.value) }, Number(f.dataset.id)), "Stock mis à jour"),
    async produit(f) {
      const d = new FormData(f), id = Number(f.dataset.id) || null, ancien = S.produits.find(p => p.id === id);
      const normal = Number(d.get("normal")), promo = d.has("promo");
      const p = { name: d.get("name").trim(), category_id: Number(d.get("category_id")), price: promo ? Number(d.get("price")) : normal, old_price: promo ? normal : null,
        stock: Number(d.get("stock")), description: d.get("description").trim(), published: d.has("published") };
      const cadre = f.querySelector('[role="alert"]');
      // photos : celles gardées (la principale en premier), puis les nouvelles
      const vues = ancien ? [ancien.image, ...(ancien.images || [])].filter(Boolean) : [];
      const retirer = new Set(d.getAll("retirer").map(Number));
      let gardees = vues.filter((u, i) => !retirer.has(i));
      const choisie = !retirer.has(Number(d.get("principale"))) && vues[Number(d.get("principale"))] || gardees[0];
      if (choisie) gardees = [choisie, ...gardees.filter(u => u !== choisie)];
      const fichiers = d.getAll("fichiers").filter(x => x && x.size);
      const corriger = liste => {
        poser(cadre, html`<b>Veuillez corriger :</b><ul>${liste.map(x => html`<li>${x}</li>`)}</ul>`);
        cadre.hidden = false; cadre.scrollIntoView({ block: "nearest" });
      };
      // en ligne, une vraie photo envoyée est exigée ; la démonstration accepte ses illustrations
      const aUnePhoto = fichiers.length > 0 || gardees.some(u => DEMO || /\/storage\/v1\/object\/public\/produits\//.test(u));
      const inchange = ancien?.published && ["name", "description", "category_id", "price", "old_price"].every(k => ancien[k] === p[k])
        && !fichiers.length && JSON.stringify(gardees) === JSON.stringify(vues);
      if (gardees.length + fichiers.length > 5) return corriger(["5 photos au maximum par produit"]);
      if (promo && !(p.price > 0)) return corriger(["Indiquez le prix en promotion"]);
      const pb = window.controlerProduit(inchange ? { ...p, published: false } : p, aUnePhoto);
      if (pb.length) return corriger(pb);
      try {
        const toutes = [...gardees];
        for (const x of fichiers) toutes.push(await DB.envoyerPhoto(await preparerPhoto(x), S.moi));
        p.image = toutes[0] || ""; p.images = toutes.slice(1);
        if (!ancien) p.vendor_id = S.moi.id;
        await agir(DB.enregistrerProduit(p, id), p.published ? "Produit publié" : "Brouillon enregistré");
      } catch (e) { corriger([e.message.replace(/^Produit à corriger : /, "")]); }
    },
    async refus(f) {
      const d = S.demandes.find(x => x.id === Number(f.dataset.id));
      const r = await DB.decider(d.id, "refuser", f.elements.motif.value.trim());
      await annoncer(r, "Demande refusée", d.phone, d.country);
    },
    "nom-admin": f => agir(DB.renommerBoutique(f.elements.nom.value), "Nom changé"),
    nom: f => agir(DB.demanderNom(f.elements.nom.value, f.elements.motif.value), "Demande envoyée : la boutique va l'examiner"),
    async "nom-refus"(f) { await DB.deciderNom(Number(f.dataset.id), false, f.elements.motif.value.trim()); $("#fenetre").close(); await naviguer(true); dire("Demande refusée"); },
    blocage: f => agir(DB.moderer(Number(f.dataset.id), true, f.elements.motif.value.trim()), "Produit bloqué"),
    vendeur: f => { const d = Object.fromEntries(new FormData(f)); return agir(DB.ajouterVendeur(d), "Vendeur ajouté"); },
    async categorie(f) {
      const d = new FormData(f), id = Number(f.dataset.id) || null, fichier = d.get("fichier");
      const c = { name: d.get("name").trim(), image: d.get("image"), position: Number(d.get("position")) };
      if (c.name.length < 2) throw new Error("Nom de 2 caractères minimum");
      if (fichier?.size) c.image = await DB.envoyerPhoto(await preparerPhoto(fichier), S.moi);
      await DB.enregistrerCategorie(c, id);
      await agir(ranger(id, c.name, c.position), "Catégorie enregistrée");
    },
    async lieu(f) {
      await DB.definirLieu({ pays: f.elements.pays.value, region: f.elements.region.value, ville: f.elements.ville.value });
      await naviguer(true); dire("Lieu enregistré");
    },
    async bio(f) { await DB.definirBio(f.elements.bio.value); await naviguer(true); dire("Présentation enregistrée"); },
    async logo(f) {
      const fichier = f.elements.fichier.files[0]; if (!fichier) throw new Error("Choisissez une photo");
      await DB.definirLogo(await DB.envoyerPhoto(await preparerPhoto(fichier, 400), S.moi));
      await naviguer(true); dire("Photo de la boutique enregistrée");
    },
    async motdepasse(f) {
      if (f.elements.mdp.value !== f.elements.mdp2.value) throw new Error("Les deux mots de passe sont différents");
      await DB.changerMotDePasse(f.elements.mdp.value); f.reset(); dire("Mot de passe modifié");
    }
  });

  window.Espace = { afficher };
})();
