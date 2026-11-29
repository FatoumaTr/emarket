/* Espaces vendeur et administrateur.
   L'interface masque les boutons non permis, mais la vraie protection est dans la base (RLS). */
(function () {
  "use strict";
  const { $, html, brut, poser, prix, photo, dire, actions, formulaires, naviguer } = window.UI;
  const S = { moi: null, produits: [], lignes: [], categories: [], vendeurs: [], filtre: "toutes", onglet: "" };
  const NOMS = { nouvelle: "Nouvelle", confirmee: "Confirmée", livree: "Livrée", annulee: "Annulée" };
  const admin = () => S.moi?.role === "admin";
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
        <a href="#/vendre">Pas encore vendeur ? Faire une demande</a>
        <a href="#/">← Retour à la boutique</a></div></div>`);
  }

  async function afficher(onglet, zone) {
    S.moi = await DB.moi();
    document.title = "Espace vendeur";
    if (!S.moi) return connexion(zone);
    const menu = [["tableau", "Tableau de bord"], ["commandes", "Commandes"], ["produits", "Produits et stocks"], ["commissions", "Commissions"],
      ...(admin() ? [["vendeurs", "Vendeurs"], ["categories", "Catégories"]] : []), ["compte", "Mon compte"]];
    S.onglet = menu.some(m => m[0] === onglet) ? onglet : "tableau";
    [S.categories, S.produits, S.lignes] = await Promise.all([DB.categories(), DB.mesProduits(S.moi), DB.lignes(S.moi)]);
    S.vendeurs = admin() ? await DB.vendeurs() : [S.moi];
    const neuves = S.lignes.filter(l => l.status === "nouvelle").length;
    poser(zone, html`<div class="espace">
      <aside><a class="logo-carte" href="#/"><img src="img/logo-horizontal.png" alt="${window.CONFIG.NOM}"></a>
        <p class="qui"><b>${S.moi.shop_name}</b><span>${admin() ? "Administrateur" : "Vendeur"}</span></p>
        <nav>${menu.map(m => html`<a href="#/espace/${m[0]}" class="${m[0] === S.onglet ? "actif" : ""}">${m[1]}${m[0] === "commandes" && neuves ? html` <b class="pastille">${neuves}</b>` : ""}</a>`)}</nav>
        <a href="#/">Voir la boutique</a><button class="lien" data-action="deconnexion">Se déconnecter</button></aside>
      <section class="plan">${vues[S.onglet]()}</section></div>`);
  }

  const vide = t => html`<p class="vide">${t}</p>`;
  const nomVendeur = id => S.vendeurs.find(v => v.id === id)?.shop_name || "";
  function commande(l) {
    const o = l.orders || {};
    const suite = { nouvelle: [["confirmee", "Confirmer"], ["annulee", "Annuler"]], confirmee: [["livree", "Marquer livrée"], ["annulee", "Annuler"]] }[l.status] || [];
    let tel = String(o.phone || "").replace(/\D/g, ""); if (tel.length === 9) tel = "221" + tel;
    return html`<article class="commande-carte">
      <header><span class="etiquette ${l.status}">${NOMS[l.status]}</span><b>${o.reference}</b><time>${new Date(o.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</time></header>
      <h3>${l.quantity} × ${l.product_name} <strong>${prix(l.unit_price * l.quantity)}</strong></h3>
      <p><b>${o.customer_name}</b> · <a href="tel:${o.phone}">${o.phone}</a> · <a href="https://wa.me/${tel}" target="_blank" rel="noopener noreferrer">WhatsApp</a><br>${o.address}</p>
      ${o.note ? html`<p class="note">« ${o.note} »</p>` : ""}${admin() ? html`<p class="aide">Vendeur : ${nomVendeur(l.vendor_id)}</p>` : ""}
      <div class="boutons">${suite.map(s => html`<button class="bouton ${s[0] === "annulee" ? "clair" : ""}" data-action="statut" data-id="${l.id}" data-statut="${s[0]}">${s[1]}</button>`)}</div></article>`;
  }

  function meilleures() {
    const t = new Map();
    S.lignes.filter(l => l.status === "livree").forEach(l => t.set(l.product_name, (t.get(l.product_name) || 0) + l.quantity));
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
    const l = semaines(), somme = x => x.reduce((t, s) => t + s.montant, 0);
    const enCours = s => Date.now() < s.debut.getTime() + 7 * 864e5;
    const dues = l.filter(s => !s.paye && !enCours(s));
    return html`<h1>Commissions</h1>
      <div class="chiffres"><div class="fort"><span>${admin() ? "À recevoir maintenant" : "À verser maintenant"}</span><b>${prix(somme(dues))}</b></div>
        <div><span>Semaine en cours</span><b>${prix(somme(l.filter(s => !s.paye && enCours(s))))}</b></div>
        <div><span>${admin() ? "Déjà reçu" : "Déjà versé"}</span><b>${prix(somme(l.filter(s => s.paye)))}</b></div></div>
      <p class="aide">${window.CONFIG.COMMISSION} % sur les articles livrés. Le cumul d'une semaine (lundi au dimanche) est à envoyer le lundi suivant.</p>
      ${l.length ? html`<div class="tableau"><table><thead><tr><th>Semaine</th>${admin() ? html`<th>Vendeur</th>` : ""}<th>Ventes livrées</th><th>Commission</th><th>État</th></tr></thead><tbody>
        ${l.map(s => html`<tr><td>${jour(s.debut)} au ${jour(new Date(s.debut.getTime() + 6 * 864e5))}</td>${admin() ? html`<td>${nomVendeur(s.vendeur)}</td>` : ""}<td>${prix(s.ventes)}</td><td><b>${prix(s.montant)}</b></td>
          <td>${s.paye ? html`<span class="etiquette livree">Reçue</span>` : html`<span class="etiquette ${enCours(s) ? "confirmee" : "nouvelle"}">${enCours(s) ? "En cours" : "À verser"}</span> ${admin() ? html`<button class="bouton clair" data-action="commission-recue" data-ids="${s.ids.join(",")}">Marquer reçue</button>` : ""}`}</td></tr>`)}</tbody></table></div>`
        : vide("Les commissions apparaissent quand des articles de vendeurs sont marqués livrés.")}`;
  }

  const vues = {
    commissions,
    tableau() {
      const n = s => S.lignes.filter(l => l.status === s).length;
      const ventes = S.lignes.filter(l => l.status === "livree").reduce((t, l) => t + l.unit_price * l.quantity, 0);
      const bas = S.produits.filter(p => p.stock <= 3);
      return html`<h1>Bonjour, ${S.moi.shop_name}</h1>
        <div class="chiffres"><div class="fort"><span>Nouvelles commandes</span><b>${n("nouvelle")}</b></div><div><span>À livrer</span><b>${n("confirmee")}</b></div><div><span>Produits</span><b>${S.produits.length}</b></div><div><span>En rupture</span><b>${S.produits.filter(p => !p.stock).length}</b></div><div><span>Ventes livrées</span><b>${prix(ventes)}</b></div></div>
        <h2>Meilleures ventes</h2>${meilleures()}
        <h2>À traiter</h2>${n("nouvelle") ? html`<div class="liste">${S.lignes.filter(l => l.status === "nouvelle").slice(0, 4).map(commande)}</div>` : vide("Aucune nouvelle commande.")}
        <h2>Stocks faibles</h2>${bas.length ? tableauProduits(bas) : vide("Tous vos stocks sont suffisants.")}`;
    },
    commandes() {
      const l = S.lignes.filter(x => S.filtre === "toutes" || x.status === S.filtre);
      return html`<div class="titre"><h1>Commandes</h1><div class="boutons"><button class="bouton clair" data-action="exporter">Exporter (Excel / CSV)</button><button class="bouton clair" data-action="actualiser">Actualiser</button></div></div>
        <div class="filtres">${[["toutes", "Toutes"], ...Object.entries(NOMS)].map(f => html`<button class="${S.filtre === f[0] ? "actif" : ""}" data-action="filtre" data-valeur="${f[0]}">${f[1]}</button>`)}</div>
        <p class="aide">Le stock diminue automatiquement quand vous confirmez une commande, et revient si vous l'annulez.</p>
        ${l.length ? html`<div class="liste">${l.map(commande)}</div>` : vide("Aucune commande dans cette liste.")}`;
    },
    produits: () => html`<div class="titre"><h1>Produits et stocks</h1><button class="bouton" data-action="produit">+ Ajouter un produit</button></div>
      ${S.produits.length ? html`<div class="outils"><input type="search" id="cherche-produit" placeholder="Chercher dans les produits" aria-label="Chercher dans les produits">
        <select id="etat-produit" aria-label="Filtrer par état"><option value="">Tous les états</option><option value="rupture">En rupture</option><option value="faible">Stock faible (1 à 3)</option><option value="masque">Masqués</option></select></div>
        ${tableauProduits(S.produits)}` : vide("Ajoutez votre premier produit.")}`,
    vendeurs: () => html`<h1>Vendeurs</h1>
      <div class="carte"><h2>Ajouter un vendeur</h2>
        ${DEMO ? "" : html`<p class="aide">Étape 1 : créez son compte dans Supabase (Authentication, Users, Add user). Étape 2 : remplissez ce formulaire avec le même e-mail.</p>`}
        <form data-form="vendeur" class="formulaire ligne"><label>E-mail<input type="email" name="email" required maxlength="120"></label><label>Nom de sa boutique<input name="boutique" required minlength="2" maxlength="60"></label><label>Téléphone<input name="tel" type="tel" maxlength="20"></label><button class="bouton">Ajouter</button></form></div>
      <div class="tableau"><table><thead><tr><th>Boutique</th><th>Contact</th><th>État</th><th>Action</th></tr></thead><tbody>
        ${S.vendeurs.map(v => html`<tr><td><b>${v.shop_name}</b></td><td>${v.email}<br>${v.phone}</td><td><span class="etiquette ${v.active ? "livree" : "annulee"}">${v.active ? "Actif" : "Désactivé"}</span></td>
          <td>${v.role === "admin" ? "Administrateur" : html`<button class="bouton clair" data-action="activer" data-id="${v.id}" data-actif="${v.active ? "0" : "1"}">${v.active ? "Désactiver" : "Réactiver"}</button>`}</td></tr>`)}</tbody></table></div>`,
    categories: () => html`<div class="titre"><h1>Catégories</h1><button class="bouton" data-action="categorie">+ Nouvelle catégorie</button></div>
      <div class="tableau"><table><tbody>${S.categories.map(c => html`<tr><td><img src="${photo(c.image)}" alt=""></td><td><b>${c.name}</b></td><td>Position ${c.position}</td><td><button class="bouton clair" data-action="categorie" data-id="${c.id}">Modifier</button> <button class="bouton danger" data-action="suppr-categorie" data-id="${c.id}">Supprimer</button></td></tr>`)}</tbody></table></div>`,
    compte: () => html`<h1>Mon compte</h1><div class="carte"><p><b>${S.moi.shop_name}</b><br>${S.moi.email}</p>
      <form data-form="motdepasse" class="formulaire"><label>Nouveau mot de passe (10 caractères minimum)<input type="password" name="mdp" required minlength="10" autocomplete="new-password"></label><label>Confirmer<input type="password" name="mdp2" required minlength="10" autocomplete="new-password"></label><button class="bouton">Changer le mot de passe</button></form></div>`
  };

  const tableauProduits = l => html`<div class="tableau"><table><thead><tr><th></th><th>Produit</th><th>Prix</th><th>Stock</th><th>Actions</th></tr></thead><tbody>
    ${l.map(p => html`<tr data-nom="${p.name.toLowerCase()}" data-etat="${!p.stock ? "rupture" : p.stock <= 3 ? "faible" : ""} ${p.published ? "" : "masque"}"><td><img src="${photo(p.image)}" alt=""></td>
      <td><b>${p.name}</b><br><small>${p.published ? "En ligne" : "Masqué"}${admin() ? " · " + nomVendeur(p.vendor_id) : ""}</small></td><td>${prix(p.price)}</td>
      <td><form data-form="stock" data-id="${p.id}" class="stock-form"><input type="number" name="stock" value="${p.stock}" min="0" max="100000" required aria-label="Stock de ${p.name}" class="${p.stock <= 3 ? "faible" : ""}"><button class="bouton clair">OK</button></form></td>
      <td><button class="bouton clair" data-action="produit" data-id="${p.id}">Modifier</button> <button class="bouton danger" data-action="suppr-produit" data-id="${p.id}">Supprimer</button></td></tr>`)}</tbody></table></div>`;

  function fenetre(titre, corps) {
    const d = $("#fenetre");
    document.body.append($("#message"));
    poser(d, html`<div class="titre"><h2>${titre}</h2><button type="button" class="fermer" data-action="fermer" aria-label="Fermer">×</button></div>${corps}`);
    d.showModal();
  }

  /* La photo est redessinée : taille réduite et métadonnées (position GPS) supprimées. */
  async function preparerPhoto(fichier) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(fichier.type)) throw new Error("Photo au format JPG, PNG ou WebP uniquement");
    if (fichier.size > 10 * 1024 * 1024) throw new Error("Photo trop lourde (10 Mo maximum)");
    const image = await createImageBitmap(fichier).catch(() => { throw new Error("Fichier image illisible"); });
    const r = Math.min(1, 1000 / Math.max(image.width, image.height));
    const c = document.createElement("canvas");
    c.width = Math.round(image.width * r); c.height = Math.round(image.height * r);
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(image, 0, 0, c.width, c.height);
    return new Promise(res => c.toBlob(res, "image/jpeg", .82));
  }

  async function agir(promesse, texte) { await promesse; await naviguer(true); dire(texte); }

  /* Les valeurs commençant par = + - @ sont neutralisées pour qu'Excel ne les exécute pas. */
  const cellule = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  function exporter() {
    if (window.APERCU) return dire("L'export fonctionne dans la version téléchargée", true);
    const l = S.lignes.filter(x => S.filtre === "toutes" || x.status === S.filtre);
    if (!l.length) return dire("Aucune commande à exporter", true);
    const lignes = [["Référence", "Date", "État", "Produit", "Quantité", "Prix unitaire", "Montant", "Client", "Téléphone", "Adresse", "Vendeur"],
      ...l.map(x => [x.orders.reference, new Date(x.orders.created_at).toLocaleString("fr-FR"), NOMS[x.status], x.product_name, x.quantity, x.unit_price, x.unit_price * x.quantity,
        x.orders.customer_name, x.orders.phone, x.orders.address, nomVendeur(x.vendor_id)])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + lignes.map(r => r.map(cellule).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    a.download = "commandes-" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  document.addEventListener("input", e => {
    if (!["cherche-produit", "etat-produit"].includes(e.target.id)) return;
    const mot = $("#cherche-produit").value.trim().toLowerCase(), etat = $("#etat-produit").value;
    document.querySelectorAll("tr[data-nom]").forEach(r => { r.hidden = !r.dataset.nom.includes(mot) || (etat && !r.dataset.etat.split(" ").includes(etat)); });
  });

  /* Vérifie chaque minute l'arrivée de nouvelles commandes, sans gêner une saisie en cours. */
  setInterval(async () => {
    const libre = () => location.hash.startsWith("#/espace") && S.moi && ["tableau", "commandes"].includes(S.onglet) && !document.hidden && !$("#fenetre").open && !document.activeElement?.matches("input,textarea,select");
    if (!libre()) return;
    try {
      const connues = new Set(S.lignes.map(l => l.id));
      const l = await DB.lignes(S.moi);
      if (libre() && l.some(x => !connues.has(x.id))) { await naviguer(true); dire("Nouvelle commande reçue"); }
    } catch (e) { console.error(e); }
  }, 60000);

  Object.assign(actions, {
    "commission-recue": el => { if (confirm("Confirmer que vous avez reçu cette commission ?")) return agir(DB.payerCommissions(el.dataset.ids.split(",").map(Number)), "Commission enregistrée"); },
    exporter,
    essai: async el => { await DB.connexion(el.dataset.email, ""); location.hash = "#/espace/tableau"; await naviguer(); },
    deconnexion: async () => { await DB.deconnexion(); location.hash = "#/espace"; await naviguer(); },
    fermer: () => $("#fenetre").close(),
    actualiser: () => agir(Promise.resolve(), "Liste actualisée"),
    filtre: async el => { S.filtre = el.dataset.valeur; await naviguer(true); },
    statut: el => {
      if (el.dataset.statut === "annulee" && !confirm("Annuler cette commande ?")) return;
      return agir(DB.statut(Number(el.dataset.id), el.dataset.statut), "Commande mise à jour");
    },
    activer: el => agir(DB.activerVendeur(el.dataset.id, el.dataset.actif === "1"), "Vendeur mis à jour"),
    "suppr-produit": el => { if (confirm("Supprimer définitivement ce produit ?")) return agir(DB.supprimerProduit(Number(el.dataset.id)), "Produit supprimé"); },
    "suppr-categorie": el => { if (confirm("Supprimer cette catégorie ?")) return agir(DB.supprimerCategorie(Number(el.dataset.id)), "Catégorie supprimée"); },
    produit: el => {
      const p = S.produits.find(x => x.id === Number(el.dataset.id)) || {};
      fenetre(p.id ? "Modifier le produit" : "Nouveau produit", html`<form data-form="produit" data-id="${p.id || ""}" class="formulaire">
        <label>Nom du produit<input name="name" required minlength="2" maxlength="80" value="${p.name || ""}"></label>
        <label>Catégorie<select name="category_id" required>${S.categories.map(c => html`<option value="${c.id}" ${c.id === p.category_id ? brut("selected") : ""}>${c.name}</option>`)}</select></label>
        <div class="deux"><label>Prix (F CFA)<input type="number" name="price" required min="1" max="100000000" value="${p.price || ""}"></label><label>Ancien prix (si promotion)<input type="number" name="old_price" min="1" max="100000000" value="${p.old_price || ""}"></label></div>
        <label>Quantité en stock<input type="number" name="stock" required min="0" max="100000" value="${p.stock ?? 1}"></label>
        <label>Description<textarea name="description" maxlength="1000" rows="4">${p.description || ""}</textarea></label>
        <label>Photo du produit<input type="file" name="fichier" accept="image/jpeg,image/png,image/webp"></label>
        <label class="case"><input type="checkbox" name="published" ${p.published === false ? "" : brut("checked")}> Visible dans la boutique</label>
        <button class="bouton grand">Enregistrer</button></form>`);
    },
    categorie: el => {
      const c = S.categories.find(x => x.id === Number(el.dataset.id)) || {};
      const images = ["mode-femme", "mode-homme", "beaute", "cosmetiques", "maison", "electronique", "alimentation", "enfants", "accessoires", "autre"];
      fenetre(c.id ? "Modifier la catégorie" : "Nouvelle catégorie", html`<form data-form="categorie" data-id="${c.id || ""}" class="formulaire">
        <label>Nom<input name="name" required minlength="2" maxlength="40" value="${c.name || ""}"></label>
        <label>Illustration<select name="image">${images.map(i => html`<option value="img/cat-${i}.svg" ${c.image === "img/cat-" + i + ".svg" ? brut("selected") : ""}>${i.replace("-", " ")}</option>`)}</select></label>
        <label>Position<input type="number" name="position" required min="1" max="999" value="${c.position || S.categories.length + 1}"></label>
        <button class="bouton grand">Enregistrer</button></form>`);
    }
  });

  Object.assign(formulaires, {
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
      const p = { name: d.get("name").trim(), category_id: Number(d.get("category_id")), price: Number(d.get("price")), old_price: Number(d.get("old_price")) || null,
        stock: Number(d.get("stock")), description: d.get("description").trim(), published: d.has("published") };
      if (p.name.length < 2) throw new Error("Nom trop court");
      if (p.old_price && p.old_price <= p.price) throw new Error("L'ancien prix doit être supérieur au prix actuel");
      const fichier = d.get("fichier");
      if (fichier?.size) p.image = await DB.envoyerPhoto(await preparerPhoto(fichier), S.moi);
      else if (!ancien) p.image = S.categories.find(c => c.id === p.category_id).image;
      if (!ancien) p.vendor_id = S.moi.id;
      await agir(DB.enregistrerProduit(p, id), "Produit enregistré");
    },
    vendeur: f => { const d = Object.fromEntries(new FormData(f)); return agir(DB.ajouterVendeur(d), "Vendeur ajouté"); },
    categorie: f => { const d = Object.fromEntries(new FormData(f)); return agir(DB.enregistrerCategorie({ name: d.name.trim(), image: d.image, position: Number(d.position) }, Number(f.dataset.id) || null), "Catégorie enregistrée"); },
    async motdepasse(f) {
      if (f.elements.mdp.value !== f.elements.mdp2.value) throw new Error("Les deux mots de passe sont différents");
      await DB.changerMotDePasse(f.elements.mdp.value); f.reset(); dire("Mot de passe modifié");
    }
  });

  window.Espace = { afficher };
})();
