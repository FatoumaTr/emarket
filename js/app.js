/* Boutique : accueil, catalogue, fiche produit, panier et commande. */
(function () {
  "use strict";
  const C = window.CONFIG, PC = window.PAYS_CONFIG || {};
  const $ = (s, r = document) => r.querySelector(s);

  /* Tout texte venant de la base est échappé avant affichage (protection XSS). */
  const echap = v => String(v ?? "").replace(/[&<>"'`]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" }[c]));
  const brut = s => ({ brut: s });
  const rendre = v => Array.isArray(v) ? v.map(rendre).join("") : v && v.brut !== undefined ? v.brut : v === false || v == null ? "" : echap(v);
  const html = (t, ...v) => brut(t.reduce((a, s, i) => a + s + (i < v.length ? rendre(v[i]) : ""), ""));
  const poser = (el, h) => { el.innerHTML = h.brut; };
  /* Chaque champ mot de passe reçoit un bouton pour voir ce que l'on écrit. */
  new MutationObserver(() => document.querySelectorAll('input[type="password"]:not([data-voir])').forEach(champ => {
    champ.dataset.voir = "1"; champ.autocapitalize = "off"; champ.spellcheck = false;
    const b = document.createElement("button");
    b.type = "button"; b.className = "voir-mdp"; b.textContent = "Afficher le mot de passe";
    b.addEventListener("click", () => {
      const cache = champ.type === "password";
      champ.type = cache ? "text" : "password";
      b.textContent = cache ? "Masquer le mot de passe" : "Afficher le mot de passe";
    });
    champ.after(b);
  })).observe(document.body, { childList: true, subtree: true });
  const unPays = code => (PC.PAYS || []).find(x => x.code === code) || (PC.PAYS || [])[0] || { code: "SN", nom: "Sénégal", drapeau: "🇸🇳", devise: "XOF", indicatif: "221" };
  const lieu = id => (etat.lieux && etat.lieux[id]) || {};
  const deviseDe = id => unPays(lieu(id).pays).devise;
  const devise = id => (PC.DEVISES || {})[deviseDe(id)] || "F CFA";
  /* Numéro prêt pour WhatsApp (chiffres seulement, avec l'indicatif). Sans « + », on suppose le pays de la boutique. */
  const numeroWa = (tel, code) => {
    const pays = unPays(code); let n = String(tel || "").trim();
    if (n.startsWith("+")) return n.replace(/\D/g, "");
    n = n.replace(/\D/g, "");
    if (n.startsWith("00")) return n.slice(2);
    if (n.startsWith(pays.indicatif) && n.length >= pays.indicatif.length + 8) return n;
    return pays.indicatif + n.replace(/^0+/, "");
  };
  const prix = (n, id) => Number(n).toLocaleString("fr-FR") + " " + ((PC.DEVISES || {})[deviseDe(id)] || "F CFA");
  const photo = u => /^(img\/|https:\/\/|data:image\/(jpeg|png|webp);)/.test(u || "") ? u : "img/cat-autre.svg";

  const numeroBoutique = String(C.WHATSAPP || "").replace(/[^0-9]/g, "");
  const etat = { categories: [], boutiques: {}, lieux: {}, logos: {}, bios: {}, rayons: [], produits: [], avis: {}, panier: lirePanier() };
  /* Avis clients : étoiles pleines et vides, moyenne écrite à la française. */
  const moyenneFr = m => Number(m).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const etoiles = m => { const n = Math.max(0, Math.min(5, Math.round(m))); return html`<span class="etoiles" role="img" aria-label="Note de ${moyenneFr(m)} sur 5">${"★".repeat(n)}<span class="vides">${"★".repeat(5 - n)}</span></span>`; };

  function lirePanier() {
    try {
      const p = JSON.parse(localStorage.getItem("panier"));
      return Array.isArray(p) ? p.filter(a => Number.isInteger(a.id) && Number.isInteger(a.qty) && a.qty > 0 && a.qty <= 20) : [];
    } catch (e) { return []; }
  }
  function garderPanier() {
    try { localStorage.setItem("panier", JSON.stringify(etat.panier)); } catch (e) { /* ignoré */ }
    const n = etat.panier.reduce((s, a) => s + a.qty, 0), b = $("#compteur");
    if (b) { b.textContent = n; b.hidden = !n; }
  }
  const articles = () => etat.panier.map(a => ({ ...a, p: etat.produits.find(p => p.id === a.id) })).filter(a => a.p);
  const total = () => articles().reduce((s, a) => s + a.p.price * a.qty, 0);
  const vendeurPanier = () => articles()[0]?.p.vendor_id;

  let minuterie;
  function dire(texte, erreur) {
    const m = $("#message");
    const d = $("#fenetre");
    (d.open ? d : document.body).append(m); // reste visible au-dessus d'une fenêtre ouverte
    m.textContent = texte; m.className = erreur ? "visible erreur" : "visible";
    clearTimeout(minuterie); minuterie = setTimeout(() => { m.className = ""; }, 4200);
  }

  async function charger() {
    // les avis ne doivent jamais empêcher d'afficher la boutique : en cas d'erreur, on les ignore
    const [c, b, p, r] = await Promise.all([DB.categories(), DB.boutiques(), DB.catalogue(), DB.avisResume().catch(() => [])]);
    etat.avis = Object.fromEntries((r || []).map(x => [x.product_id, { moyenne: Number(x.moyenne), nombre: x.nombre }]));
    etat.categories = c;
    etat.boutiques = Object.fromEntries(b.map(x => [x.id, x.shop_name]));
    etat.lieux = Object.fromEntries(b.map(x => [x.id, { pays: x.country || "SN", region: x.region || "", ville: x.city || "" }]));
    etat.logos = Object.fromEntries(b.map(x => [x.id, x.logo || ""]));
    etat.bios = Object.fromEntries(b.map(x => [x.id, x.bio || ""]));
    etat.produits = p.filter(x => etat.boutiques[x.vendor_id]);
    etat.rayons = etat.categories.filter(c => etat.produits.some(x => x.category_id === c.id)); // seulement les rayons qui ont des produits
    etat.panier = etat.panier.filter(a => etat.produits.some(x => x.id === a.id && x.stock > 0));
    etat.panier.forEach(a => { a.qty = Math.min(a.qty, 20, etat.produits.find(x => x.id === a.id).stock); });
  }

  function entete() {
    poser($("#bandeau"), DEMO ? html`<p class="demo"><strong>Mode démonstration</strong> : produits fictifs, enregistrés uniquement dans ce navigateur.</p>` : html``);
    poser($("#entete"), html`
      <div class="barre largeur">
        <a class="marque" href="#/"><img class="logo-large" src="img/logo-horizontal.png" alt="${C.NOM}"></a>
        <form class="recherche" role="search" data-form="recherche">
          <input type="search" name="q" placeholder="Chercher un produit…" aria-label="Chercher un produit" maxlength="60">
          <button class="bouton">Chercher</button>
        </form>
        <nav class="actions" aria-label="Mon compte et panier">
          <a class="lien" href="#/espace">Espace vendeur</a>
          <button class="panier" data-action="ouvrir-panier">Panier <b id="compteur" hidden>0</b></button>
        </nav>
      </div>
      <nav class="rayons" aria-label="Catégories"><div class="largeur">
        <a href="#/boutique">Tout voir</a>
        <a href="#/boutiques">Boutiques</a>
        <a href="#/suivi">Suivre ma commande</a>
        ${etat.rayons.map(c => html`<a href="#/boutique?cat=${c.id}">${c.name}</a>`)}
      </div></nav>`);
    poser($("#pied"), html`
      <div class="largeur colonnes">
        <div><p class="logo-carte"><img src="img/logo-complet.png" alt="${C.NOM}"></p><p>${C.SLOGAN}</p></div>
        <div><h3>Rayons</h3>${etat.rayons.slice(0, 5).map(c => html`<a href="#/boutique?cat=${c.id}">${c.name}</a>`)}</div>
        <div><h3>Contact</h3><p>${C.VILLE}</p>${/^\d{9,15}$/.test(numeroBoutique) ? html`<a href="https://wa.me/${numeroBoutique}" target="_blank" rel="noopener noreferrer">Écrire sur WhatsApp</a>` : ""}<a href="#/suivi">Suivre ma commande</a><a href="#/vendre">Devenir vendeur</a><a href="#/espace">Espace vendeur</a></div>
      </div>
      <p class="installer"><button class="bouton" data-action="installer">Télécharger l'application</button></p>
      <p class="droits">© ${new Date().getFullYear()} ${C.NOM}</p>`);
    document.title = C.NOM + " | Boutique en ligne";
    garderPanier();
  }

  const carte = p => {
    const remise = p.old_price > p.price ? Math.round((1 - p.price / p.old_price) * 100) : 0;
    return html`<article class="produit apparait">
      <a href="#/produit/${p.id}" class="vignette">
        <img src="${photo(p.image)}" alt="${p.name}" loading="lazy">
        ${remise ? html`<span class="remise">-${remise}%</span>` : ""}
      </a>
      <div class="infos">
        <p class="vendeur">${etat.boutiques[p.vendor_id]}</p>
        <h3><a href="#/produit/${p.id}">${p.name}</a></h3>
        <p class="prix"><strong>${prix(p.price, p.vendor_id)}</strong>${remise ? html`<s>${prix(p.old_price, p.vendor_id)}</s>` : ""}</p>
        ${etat.avis[p.id] ? html`<p class="avis-note">${etoiles(etat.avis[p.id].moyenne)}<span>${moyenneFr(etat.avis[p.id].moyenne)} (${etat.avis[p.id].nombre})</span></p>` : ""}
        ${p.stock > 0 ? html`<button class="bouton plein" data-action="ajouter" data-id="${p.id}">Ajouter au panier</button>`
          : html`<button class="bouton plein" disabled>Rupture de stock</button>`}
      </div></article>`;
  };
  const grille = l => l.length ? html`<div class="grille">${l.map(carte)}</div>`
    : html`<div class="vide"><h3>Aucun produit ici pour le moment</h3><p>Essayez un autre rayon ou un autre mot.</p><a class="bouton" href="#/boutique">Voir tous les produits</a></div>`;

  function accueil() {
    // bandeau qui défile : les promotions d'abord, puis le reste
    const enPromo = etat.produits.filter(p => p.old_price > p.price && p.stock > 0 && p.image);
    const vitrine = (enPromo.length ? enPromo : etat.produits.filter(p => p.stock > 0 && p.image)).slice(0, 12);
    let defilant = vitrine; while (defilant.length && defilant.length < 8) defilant = defilant.concat(vitrine);
    const dansVitrine = new Set(vitrine.map(p => p.id));
    const remiseDe = p => p.old_price > p.price ? Math.round((1 - p.price / p.old_price) * 100) : 0;
    const unArticle = p => html`<a class="defile-item" href="#/produit/${p.id}"><span class="defile-photo"><img src="${photo(p.image)}" alt="${p.name}" loading="lazy">${remiseDe(p) ? html`<span class="remise">-${remiseDe(p)}%</span>` : ""}</span><span class="defile-nom">${p.name}</span><span class="defile-prix">${prix(p.price, p.vendor_id)}</span></a>`;
    const uneCopie = p => html`<a class="defile-item" href="#/produit/${p.id}" tabindex="-1" aria-hidden="true"><span class="defile-photo"><img src="${photo(p.image)}" alt="" loading="lazy">${remiseDe(p) ? html`<span class="remise">-${remiseDe(p)}%</span>` : ""}</span><span class="defile-nom">${p.name}</span><span class="defile-prix">${prix(p.price, p.vendor_id)}</span></a>`;
    // la bannière montre 4 rayons, en priorité ceux qui ont une vraie photo
    const aPhoto = c => !String(c.image).startsWith("img/");
    const vedettes = [...etat.rayons.filter(aPhoto), ...etat.rayons.filter(c => !aPhoto(c))].slice(0, 4);
    return html`
      <section class="hero"><div class="largeur">
        <div class="accroche">
          <p class="sur-titre">Achetez et vendez, où que vous soyez</p>
          <h1>Tout ce qui vous plaît, <em>au même endroit.</em></h1>
          <p>Mode, beauté, maison, électronique : choisissez, commandez en une minute, le vendeur vous contacte pour la livraison.</p>
          <div class="boutons"><a class="bouton grand" href="#/boutique">Découvrir la boutique</a><a class="bouton grand clair" href="#rayons" data-action="rayons">Voir les rayons</a></div>
        </div>
        <div class="scene" aria-label="Quelques rayons">
          ${vedettes.map((c, i) => html`<a class="flotte f${i + 1}" href="#/boutique?cat=${c.id}"><img src="${photo(c.image)}" alt=""><span>${c.name}</span></a>`)}
        </div>
      </div></section>
      ${defilant.length ? html`<section class="defile" aria-label="${enPromo.length ? 'Articles en promotion' : 'Articles du moment'}">
        <div class="largeur defile-tete"><h2>${enPromo.length ? "Articles en promotion" : "Nos articles du moment"}</h2><button type="button" class="defile-pause" data-action="defile-pause" aria-pressed="false">Pause</button></div>
        <div class="defile-fenetre"><div class="defile-piste">${defilant.map(unArticle)}${defilant.map(uneCopie)}</div></div>
      </section>` : ""}
      <section class="largeur bloc" id="rayons"><h2>Nos rayons</h2>
        <div class="categories">${etat.rayons.map(c => html`<a class="categorie apparait" href="#/boutique?cat=${c.id}"><img src="${photo(c.image)}" alt="" loading="lazy"><span>${c.name}</span></a>`)}</div>
      </section>
      <section class="largeur bloc"><div class="titre"><h2>Nouveautés</h2><a href="#/boutique">Tout voir</a></div>${grille((etat.produits.filter(p => !dansVitrine.has(p.id)).length ? etat.produits.filter(p => !dansVitrine.has(p.id)) : etat.produits).slice(0, 8))}</section>
      <section class="largeur appel apparait"><div><h2>Comment ça marche ?</h2></div>
        <ol><li><b>Choisissez</b> vos articles et ajoutez-les au panier.</li><li><b>Indiquez</b> votre nom, votre numéro et votre adresse.</li><li><b>Recevez</b> l'appel du vendeur, puis votre colis.</li></ol></section>
      <section class="largeur recrute apparait" aria-labelledby="recrute-titre">
        <div><h2 id="recrute-titre">Vous vendez ? <em>Postulez.</em></h2>
          <p>Ouvrez votre boutique sur ${C.NOM}, présentez vos produits et recevez vos commandes depuis votre téléphone.${window.GRATUIT ? " Aucune commission jusqu'au " + window.GRATUIT.fin + " inclus." : ""}</p></div>
        <a class="bouton grand" href="#/vendre">Devenir vendeur</a>
      </section>`;
  }

  const logoBoutique = id => /^(https:\/\/|data:image\/jpeg;)/.test(etat.logos[id] || "")
    ? html`<img class="logo-b" src="${etat.logos[id]}" alt="">`
    : html`<span class="logo-b initiale" aria-hidden="true">${String(etat.boutiques[id] || "?").trim().charAt(0).toUpperCase()}</span>`;

  const champRegion = code => code === "SN"
    ? html`Région<select name="region" required><option value="">Choisir la région</option>${(PC.REGIONS_SN || []).map(r => html`<option>${r}</option>`)}</select>`
    : html`Région, province ou État<input name="region" required maxlength="60" placeholder="Ex. Bamako, Québec…">`;
  const sansAccent = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const texteLieu = id => { const l = lieu(id), p = unPays(l.pays); return [l.ville, l.region && sansAccent(l.region) !== sansAccent(l.ville) ? l.region : "", p.nom].filter(Boolean).join(", "); };
  function boutiques(q) {
    const mot = (q.get("q") || "").slice(0, 60), paysC = (q.get("pays") || "").slice(0, 3), regC = (q.get("region") || "").slice(0, 60), vilC = (q.get("ville") || "").slice(0, 60);
    const base = Object.keys(etat.boutiques)
      .map(id => ({ id, nom: etat.boutiques[id], n: etat.produits.filter(p => p.vendor_id === id).length, ...lieu(id) }))
      .filter(b => b.n > 0 && (!mot || sansAccent(b.nom).includes(sansAccent(mot))));
    /* Les listes ne montrent que ce qui existe : pays, puis régions de ce pays, puis villes de cette région. */
    const uniques = (liste, cle, aff) => { const m = new Map(); liste.forEach(b => { const k = sansAccent(b[cle] || ""); if (!k) return; const e = m.get(k) || { cle: b[cle], n: 0 }; e.n++; m.set(k, e); }); return [...m.values()].sort((a, b) => b.n - a.n || String(a.cle).localeCompare(b.cle)); };
    const pays = uniques(base, "pays");
    const dansPays = paysC ? base.filter(b => b.pays === paysC) : base;
    const regions = paysC ? uniques(dansPays, "region") : [];
    const dansRegion = regC ? dansPays.filter(b => sansAccent(b.region) === sansAccent(regC)) : dansPays;
    const villes = regC ? uniques(dansRegion, "ville") : [];
    const liste = (vilC ? dansRegion.filter(b => sansAccent(b.ville) === sansAccent(vilC)) : dansRegion).sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom));
    const lien = o => { const u = new URLSearchParams(); const v = { q: mot, ...o }; Object.entries(v).forEach(([k, x]) => { if (x) u.set(k, x); }); const t = String(u); return "#/boutiques" + (t ? "?" + t : ""); };
    const option = (val, txt, actif) => html`<option value="${val}" ${actif ? brut("selected") : ""}>${txt}</option>`;
    const choix = (nom, tous, items, courant, cle) => html`<select class="lieu" name="${nom}" aria-label="${nom}" data-change="lieu">${option("", tous, !courant)}${items.map(x => option(cle(x), x.cle ? (x.nom || x.cle) + " (" + x.n + ")" : "", courant && sansAccent(courant) === sansAccent(cle(x))))}</select>`;
    return html`<div class="largeur liste-boutiques">
      <div class="titre"><div><h1>Boutiques</h1><p>${liste.length} boutique(s)</p></div>
        <form class="recherche" role="search" data-form="recherche-boutique"><input type="search" name="q" value="${mot}" placeholder="Chercher une boutique…" aria-label="Chercher une boutique" maxlength="60"><button class="bouton">Chercher</button></form></div>
      ${pays.length > 1 || paysC ? html`<div class="filtre-lieu" data-q="${mot}">
        ${choix("pays", "Tous les pays", pays.map(x => ({ ...x, nom: unPays(x.cle).nom })), paysC, x => x.cle)}
        ${regions.length ? choix("region", "Toutes les régions", regions, regC, x => x.cle) : ""}
        ${villes.length ? choix("ville", "Toutes les villes", villes, vilC, x => x.cle) : ""}</div>` : ""}
      ${liste.length ? html`<div class="grille-boutiques">${liste.map(b => html`<a class="carte-boutique" href="#/boutique?vendeur=${window.cleBoutique(b.id, b.nom)}">${logoBoutique(b.id)}<b>${b.nom}</b><span> ${texteLieu(b.id)}</span><span>${b.n} produit${b.n > 1 ? "s" : ""}</span></a>`)}</div>`
        : html`<div class="vide"><h3>Aucune boutique trouvée</h3><p>Essayez un autre lieu ou un autre nom.</p><a class="bouton" href="#/boutiques">Voir toutes les boutiques</a></div>`}
    </div>`;
  }

  function boutique(q) {
    const cat = Number(q.get("cat")), mot = (q.get("q") || "").slice(0, 60), tri = q.get("tri") || "recent";
    const cleV = (q.get("vendeur") || "").slice(0, 60), vend = cleV ? Object.keys(etat.boutiques).find(id => window.cleBoutique(id, etat.boutiques[id]) === cleV) : "";
    const norme = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    let l = etat.produits.filter(p => (!cleV || p.vendor_id === vend) && (!cat || p.category_id === cat) && (!mot || norme(p.name + " " + p.description + " " + etat.boutiques[p.vendor_id]).includes(norme(mot))));
    if (tri === "moins") l.sort((a, b) => a.price - b.price);
    if (tri === "plus") l.sort((a, b) => b.price - a.price);
    if (tri === "promo") l = l.filter(p => p.old_price > p.price);
    const lien = (c, t) => { const u = new URLSearchParams(); if (cleV) u.set("vendeur", cleV); if (c) u.set("cat", c); if (t !== "recent") u.set("tri", t); return "#/boutique" + (String(u) ? "?" + u : ""); };
    const nom = etat.categories.find(c => c.id === cat)?.name;
    const nomV = vend ? etat.boutiques[vend] : "";
    return html`${cleV ? html`<div class="largeur bandeau-boutique">${vend ? html`<p>${logoBoutique(vend)} Vous êtes dans la boutique <b>${nomV}</b> (${unPays(lieu(vend).pays).drapeau} ${texteLieu(vend)}). <a href="#/boutique">Voir toute la boutique EMarket</a></p>${etat.bios[vend] ? html`<p class="bio-b">${etat.bios[vend]}</p>` : ""}` : html`<p>Cette boutique n'existe plus ou le lien est incorrect. <a href="#/boutique">Voir toute la boutique EMarket</a></p>`}</div>` : ""}<div class="largeur catalogue">
      <aside aria-label="Filtrer"><h2>Rayons</h2>
        <a href="${lien(0, tri)}" class="${!cat ? "actif" : ""}">Tous les produits</a>
        ${etat.rayons.filter(c => !cleV || etat.produits.some(x => x.vendor_id === vend && x.category_id === c.id)).map(c => html`<a href="${lien(c.id, tri)}" class="${cat === c.id ? "actif" : ""}">${c.name}</a>`)}
      </aside>
      <section>
        <div class="titre"><div><h1>${mot ? "Résultats pour « " + mot + " »" : nom || (nomV ? "Boutique " + nomV : "") || (tri === "promo" ? "Articles en promotion" : "Tous les produits")}</h1><p>${l.length} article(s)</p></div>
          <label>Trier <select data-change="tri" data-cat="${cat || ""}" data-vendeur="${cleV}">
            ${[["recent", "Nouveautés"], ["moins", "Prix croissant"], ["plus", "Prix décroissant"], ["promo", "En promotion"]].map(o => html`<option value="${o[0]}" ${tri === o[0] ? brut("selected") : ""}>${o[1]}</option>`)}
          </select></label></div>
        ${grille(l)}
      </section></div>`;
  }

  function fiche(id) {
    const p = etat.produits.find(x => x.id === id);
    if (!p) return html`<div class="largeur vide"><h1>Produit introuvable</h1><a class="bouton" href="#/boutique">Retour à la boutique</a></div>`;
    const cat = etat.categories.find(c => c.id === p.category_id);
    const proches = etat.produits.filter(x => x.category_id === p.category_id && x.id !== p.id).slice(0, 4);
    const vues = [p.image, ...(p.images || [])].filter((u, i, t) => u && t.indexOf(u) === i);
    return html`<div class="largeur">
      <p class="fil"><a href="#/">Accueil</a> / <a href="#/boutique?cat=${p.category_id}">${cat?.name}</a></p>
      <div class="fiche">
        <div class="galerie"><img class="grande" src="${photo(vues[0])}" alt="${p.name}">
          ${vues.length > 1 ? html`<div class="miniatures">${vues.map((u, i) => html`<button type="button" class="${i ? "" : "actif"}" data-action="voir-photo" data-src="${photo(u)}" aria-label="Voir la photo ${i + 1}"><img src="${photo(u)}" alt=""></button>`)}</div>` : ""}</div>
        <div><p class="vendeur">Vendu par <a href="#/boutique?vendeur=${window.cleBoutique(p.vendor_id, etat.boutiques[p.vendor_id])}">${etat.boutiques[p.vendor_id]}</a></p><h1>${p.name}</h1>
          <p class="prix gros"><strong>${prix(p.price, p.vendor_id)}</strong>${p.old_price > p.price ? html`<s>${prix(p.old_price, p.vendor_id)}</s><em class="promo-pastille">−${Math.round((1 - p.price / p.old_price) * 100)} %</em>` : ""}</p>
          <p class="stock ${p.stock > 5 ? "ok" : p.stock ? "bas" : "non"}">${p.stock > 5 ? "En stock" : p.stock ? "Plus que " + p.stock + " en stock" : "Rupture de stock"}</p>
          <p class="description">${p.description}</p>
          ${p.stock > 0 ? html`<button class="bouton grand" data-action="ajouter" data-id="${p.id}">Ajouter au panier</button>` : ""}
          <button class="signaler" data-action="signaler" data-id="${p.id}">Signaler ce produit</button>
        </div></div>
      <section class="bloc avis-produit" aria-labelledby="avis-titre"><h2 id="avis-titre">Avis des clients</h2>
        ${etat.avis[p.id] ? html`<p class="avis-resume">${etoiles(etat.avis[p.id].moyenne)}<b>${moyenneFr(etat.avis[p.id].moyenne)} sur 5</b><span>${etat.avis[p.id].nombre} avis</span></p>
          <div id="liste-avis" data-produit="${p.id}" aria-live="polite"><p class="vide">Chargement des avis…</p></div>`
          : html`<p class="vide">Pas encore d'avis. Seuls les clients dont la commande est livrée peuvent donner le leur.</p>`}</section>
      ${proches.length ? html`<section class="bloc"><h2>Dans le même rayon</h2>${grille(proches)}</section>` : ""}
    </div>`;
  }

  /* Les avis d'un produit : chargés après l'affichage de la fiche, sans jamais la bloquer. */
  async function listeAvis(id) {
    const z = $("#liste-avis"); if (!z || Number(z.dataset.produit) !== id) return;
    try {
      const l = await DB.avisProduit(id), cible = $("#liste-avis");
      if (!cible || Number(cible.dataset.produit) !== id) return;   // le visiteur a changé de page entre-temps
      poser(cible, l.length ? html`<ul class="avis">${l.map(a => html`<li><div class="avis-tete">${etoiles(a.rating)}<b>${a.display_name}</b><span class="verifie">✓ Achat vérifié</span><time datetime="${a.created_at}">${new Date(a.created_at).toLocaleDateString("fr-FR", { dateStyle: "medium" })}</time></div>${a.comment ? html`<p class="avis-texte">${a.comment}</p>` : ""}</li>`)}</ul>`
        : html`<p class="vide">Aucun avis à afficher pour le moment.</p>`);
    } catch (e) { const cible = $("#liste-avis"); if (cible) poser(cible, html`<p class="vide">Les avis ne sont pas disponibles pour le moment.</p>`); }
  }

  function panier() {
    const l = articles();
    if (!l.length) return html`<div class="largeur vide"><h1>Votre panier est vide</h1><a class="bouton" href="#/boutique">Faire mes achats</a></div>`;
    return html`<div class="largeur commande">
      <section><h1>Finaliser ma commande</h1>
        <form data-form="commande" class="formulaire"><h2 class="etape-form">Vos coordonnées de livraison</h2>
          <label>Prénom et nom<input name="nom" required minlength="2" maxlength="80" autocomplete="name"></label>
          <label>Téléphone / WhatsApp<input name="tel" type="tel" required minlength="9" maxlength="20" autocomplete="tel" placeholder="${unPays(lieu(vendeurPanier()).pays).code === "SN" ? "77 123 45 67" : "+" + unPays(lieu(vendeurPanier()).pays).indicatif + " …"}"></label>${unPays(lieu(vendeurPanier()).pays).code === "SN" ? "" : html`<p class="aide">Boutique : ${unPays(lieu(vendeurPanier()).pays).nom}. Si votre numéro est d'un autre pays, écrivez + puis l'indicatif de votre pays.</p>`}
          <label>Adresse de livraison<input name="adresse" required minlength="5" maxlength="200" autocomplete="street-address" placeholder="Quartier, rue, repère"></label>
          <label>Message au vendeur (facultatif)<textarea name="note" maxlength="300" rows="3"></textarea></label>
          <label class="piege" aria-hidden="true">Ne pas remplir<input name="site" tabindex="-1" autocomplete="off"></label>
          <p class="aide">Vos coordonnées sont transmises uniquement à la boutique et aux vendeurs de vos articles.</p>
          <button class="bouton grand">Valider la commande · ${prix(total(), vendeurPanier())}</button>
        </form></section>
      <aside class="resume"><h2>Récapitulatif de ma commande</h2>${lignesPanier()}<p class="total"><span>Total</span><strong>${prix(total(), vendeurPanier())}</strong></p><p class="aide">Paiement à la livraison. Les frais de livraison sont à convenir avec le vendeur.</p></aside>
    </div>`;
  }
  const lignesPanier = () => html`<ul class="lignes">${articles().map(a => html`<li>
      <img src="${photo(a.p.image)}" alt="">
      <div><b>${a.p.name}</b><span>${prix(a.p.price, a.p.vendor_id)}</span>
        <div class="quantite"><button type="button" data-action="moins" data-id="${a.id}" aria-label="Retirer un ${a.p.name}">−</button><output aria-live="polite" aria-label="Quantité">${a.qty}</output><button type="button" data-action="plus" data-id="${a.id}" aria-label="Ajouter un ${a.p.name}">+</button>
        <button type="button" class="retirer" data-action="retirer" data-id="${a.id}">Supprimer</button></div></div></li>`)}</ul>`;

  /* ---------- Commandes passées sur CE téléphone (gardées seulement sur l'appareil, 10 au plus, 60 jours) ---------- */
  function mesCommandes() {
    try {
      const l = JSON.parse(localStorage.getItem("mes-commandes")) || [];
      return l.filter(c => /^CMD-[A-Z0-9]{4,12}$/.test(c.ref) && Date.now() - c.date < 60 * 864e5).slice(0, 10);
    } catch (e) { return []; }
  }
  function garderCommande(ref, tel) {
    try { localStorage.setItem("mes-commandes", JSON.stringify([{ ref, tel, date: Date.now() }, ...mesCommandes().filter(c => c.ref !== ref)].slice(0, 10))); } catch (e) { /* tant pis */ }
  }
  const telDe = ref => mesCommandes().find(c => c.ref === ref)?.tel || "";

  /* ---------- Notifications au client : « Me prévenir de l'avancement » ---------- */
  const cleVapid = () => String(C.VAPID_PUBLIC_KEY || "");
  const ios = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installee = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const integre = () => /FBAN|FBAV|Instagram|WhatsApp|TikTok|musical_ly|Snapchat|Line\//i.test(navigator.userAgent);
  const pushPossible = () => !!cleVapid() && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const octets = b64 => { const p = "=".repeat((4 - b64.length % 4) % 4), r = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, c => c.charCodeAt(0)); };
  /* Avis après livraison : le bloc n'apparaît que pour les articles livrés. Si la base ne répond pas, le suivi reste intact. */
  const suiviCourant = { ref: "", tel: "" };
  async function blocAvis(ref, tel) {
    const z = $("#avis-client"); if (!z) return;
    suiviCourant.ref = ref; suiviCourant.tel = tel;
    let l = [];
    try { l = await DB.avisAdonner(ref, tel); } catch (e) { return; }
    const cible = $("#avis-client"); if (!cible || !l.length) return;
    poser(cible, html`<section class="avis-client"><h2>Votre avis compte</h2>
      <ul class="lignes">${l.map(x => html`<li><div><b>${x.product_name}</b>${x.rating ? html`<p class="avis-donne">${etoiles(x.rating)}<span>Merci pour votre avis.</span></p>${x.comment ? html`<p class="avis-texte">« ${x.comment} »</p>` : ""}`
        : html`<button type="button" class="bouton clair" data-action="avis" data-item="${x.item_id}" data-nom="${x.product_name}">Donner mon avis</button>`}</div></li>`)}</ul></section>`);
  }
  const MSG_OK = "✓ Vous serez prévenu ici à chaque étape de cette commande.";
  async function blocNotif(ref) {
    const z = $("#notif-client"); if (!z) return;
    const montrer = (texte, bouton) => poser(z, html`<div class="carte notif-client"><p>${texte}</p>${bouton ? html`<button class="bouton" data-action="suivi-activer" data-ref="${ref}">🔔 Me prévenir de l'avancement</button>` : ""}</div>`);
    if (!telDe(ref)) return;
    if (DEMO) return montrer("Démonstration : les notifications fonctionneront une fois le site relié à Supabase.");
    if (integre()) return montrer("Pour être prévenu de l'avancement, ouvrez cette page dans Chrome ou Safari (menu ⋮ ou ⋯ puis « Ouvrir dans le navigateur »).");
    if (ios() && !installee()) return montrer("Sur iPhone, pour être prévenu : touchez Partager ⬆️ puis « Sur l'écran d'accueil », ouvrez EMarket depuis l'icône, puis « Suivre ma commande ».");
    if (!pushPossible()) return montrer("Ce navigateur ne peut pas afficher de notifications. Gardez votre référence pour suivre votre commande ici.");
    if (Notification.permission === "denied") return montrer("Les notifications sont bloquées pour ce site. Autorisez-les dans les réglages du navigateur pour être prévenu.");
    if (Notification.permission === "granted") {
      // déjà autorisé sur ce téléphone : la commande est suivie automatiquement, sans rien demander
      try { await abonnerIci(ref); return montrer(MSG_OK); } catch (e) { console.error(e); }
    }
    montrer("Recevez une notification quand le vendeur confirme, quand c'est prêt, à la livraison et au paiement.", true);
  }
  async function abonnerIci(ref) {
    const r = await navigator.serviceWorker.ready;
    const s = (await r.pushManager.getSubscription()) || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octets(cleVapid()) });
    await DB.abonnerSuivi(ref, telDe(ref), s.toJSON());
  }

  const merci = ref => html`<div class="largeur vide merci"><span class="coche">✓</span><h1>Merci, votre commande est enregistrée !</h1><p>Référence : <strong>${ref}</strong></p><p>Le vendeur va confirmer votre commande, puis vous appeler pour la livraison.</p><div id="notif-client" aria-live="polite"></div><div class="boutons"><a class="bouton" href="#/suivi?ref=${ref}">Suivre ma commande</a><a class="bouton clair" href="#/">Retour à l'accueil</a></div></div>`;

  const suivi = q => { const ref = /^CMD-[A-Z0-9]{4,12}$/.test(q.get("ref") || "") ? q.get("ref") : "", miennes = mesCommandes(); return html`<div class="largeur suivi"><h1>Suivre ma commande</h1>
    ${miennes.length ? html`<section class="mes-commandes"><h2>Mes commandes sur ce téléphone</h2><ul>${miennes.map(c => html`<li><a href="#/suivi?ref=${c.ref}" ${c.ref === ref ? brut('aria-current="true"') : ""}><b>${c.ref}</b><span>${new Date(c.date).toLocaleDateString("fr-FR", { dateStyle: "medium" })}</span></a></li>`)}</ul></section>` : ""}
    <p class="aide">Saisissez la référence reçue et le numéro de téléphone utilisé pour commander.</p>
    <form data-form="suivi" class="formulaire ligne"><label>Référence<input name="ref" required maxlength="20" placeholder="CMD-XXXXXXXX" value="${ref}"></label>
      <label>Téléphone<input name="tel" type="tel" required maxlength="20" value="${telDe(ref)}"></label><button class="bouton">Voir l'état</button></form>
    <div id="resultat" aria-live="polite"></div></div>`; };

  const devenirVendeur = () => html`<div class="largeur vendre">
    <h1>Devenir vendeur sur ${C.NOM}</h1>
    <p class="intro-vendre">Remplissez le formulaire en 3 minutes. La boutique étudie chaque demande, puis vous répond par e-mail et sur WhatsApp.</p>
    <ul class="repere">
      <li>Réponse par e-mail et sur WhatsApp après étude de votre demande.</li>
      <li>Vous confirmez ou refusez chaque commande sous 24 heures.</li>
      ${window.GRATUIT ? html`<li>Aucune commission jusqu'au ${window.GRATUIT.fin} inclus.</li>` : html`<li>Commission annoncée avant la fin du lancement.</li>`}
    </ul>
    <form data-form="candidature" class="formulaire carte">
      <h2>Votre demande</h2>
      <fieldset class="groupe-form"><legend>Vos coordonnées</legend>
        <label>Prénom et nom<input name="nom" required maxlength="80" autocomplete="name"></label>
        <label>Adresse e-mail<input type="email" name="email" required maxlength="120" autocomplete="email"></label>
        <label>Téléphone / WhatsApp<input type="tel" name="telephone" required minlength="8" maxlength="20" autocomplete="tel" placeholder="77 123 45 67"></label>
        <p class="aide" id="aide-tel">Pour le Sénégal, le numéro seul suffit. Pour un autre pays, ajoutez l'indicatif (ex. +223…).</p></fieldset>
      <fieldset class="groupe-form"><legend>Où êtes-vous ?</legend>
        <label>Pays<select name="pays" required data-change="pays">${(PC.PAYS || []).map(x => html`<option value="${x.code}">${x.drapeau} ${x.nom}</option>`)}</select></label>
        <label id="zone-region">${champRegion("SN")}</label>
        <label>Ville<input name="ville" required maxlength="80" placeholder="Ex. Thiénaba"></label>
        <label>Quartier<input name="quartier" maxlength="80" placeholder="Votre quartier"></label></fieldset>
      <fieldset class="groupe-form"><legend>Votre boutique</legend>
        <label>Nom de votre boutique<input name="boutique" required minlength="2" maxlength="60"></label>
        <fieldset class="choix-categories"><legend>Vos catégories (plusieurs choix possibles)</legend>
          ${etat.categories.map(c => html`<label class="case"><input type="checkbox" name="categorie" value="${c.name}"> ${c.name}</label>`)}
          <label class="case"><input type="checkbox" name="categorie" value="__autre" data-change="autre-categorie"> Autre (ma catégorie n'est pas dans la liste)</label>
          <label class="autre-categorie" hidden>Précisez votre catégorie<input name="autre_categorie" maxlength="60" placeholder="Ex. Tissus, bijoux, jus naturels…" autocomplete="off"></label></fieldset>
        <label>Quels produits voulez-vous vendre ?<textarea name="produits" required minlength="10" maxlength="800" rows="3"></textarea></label>
        <label>Où vendez-vous aujourd'hui ?<select name="experience" required><option value="">Choisir</option><option>Statut WhatsApp</option><option>Réseaux sociaux</option><option>Boutique ou marché</option><option>Je débute</option></select></label>
        <label>Comment livrez-vous ?<input name="livraison" required maxlength="200" placeholder="Moi-même, livreur, retrait sur place…"></label></fieldset>
      <label class="piege" aria-hidden="true">Ne pas remplir<input name="bot-field" tabindex="-1" autocomplete="off"></label>
      <p class="aide">Avant d'envoyer, <button type="button" class="lien-regles" data-action="voir-regles">lisez les règles de la boutique</button>.</p>
      <label class="case consentement"><input type="checkbox" name="accord" value="oui" required> <span>J'ai lu les règles et je les accepte.</span></label>
      <p class="aide">Vos réponses sont envoyées à la boutique uniquement pour étudier votre demande. Si elle est acceptée, vous recevrez <b>un e-mail</b> et <b>un message sur votre numéro</b> (WhatsApp ou SMS).</p>
      <button class="bouton grand">Envoyer ma demande</button>
    </form>
    <section class="carte essentiel" id="regles"><h2>Les règles de la boutique</h2><ul>
      <li><b>Acceptation :</b> si votre demande est acceptée, un lien d'activation arrive par e-mail et sur WhatsApp. Pensez à vérifier vos courriers indésirables.</li>
      <li><b>Commandes :</b> vous confirmez ou refusez chaque commande dans les 24 heures, puis vous la faites avancer jusqu'à la livraison. Le client est prévenu à chaque étape.</li>
      ${window.GRATUIT ? html`<li><b>Lancement :</b> aucune commission jusqu'au ${window.GRATUIT.fin} inclus.</li>` : ""}
      ${C.AFFICHER_TAUX ? html`<li><b>Commission :</b> ${C.COMMISSION} % sur chaque article livré, hors frais de livraison. Pour 15 000 F CFA vendus : ${prix(Math.round(15000 * C.COMMISSION / 100))}. Vous l'envoyez chaque lundi par Wave ou Orange Money.</li>`
        : html`<li><b>Commission :</b> une petite commission sur chaque article livré, annoncée avant la fin du lancement. Vous l'envoyez chaque lundi par Wave ou Orange Money.</li>`}
      <li><b>Sérieux :</b> produits autorisés et bien décrits, prix et stocks exacts, motif exact pour tout refus. Un compte qui ne respecte pas les règles peut être désactivé.</li></ul>
      <details class="regles"><summary>Lire toutes les règles</summary><ol>
      <li>La boutique étudie chaque demande. Elle peut l'accepter ou la refuser.</li>
      <li>Si votre demande est acceptée, vous recevez un lien d'activation par e-mail et sur WhatsApp. Ouvrez-le pour créer votre accès. Pensez à vérifier vos courriers indésirables.</li>
      <li>Une fois accepté, vous publiez vos produits librement. La boutique peut masquer ou supprimer un produit interdit ou signalé.</li>
      <li>Tous les vendeurs ont les mêmes droits et les mêmes règles. Vous encaissez directement vos ventes, selon le moyen de paiement convenu avec la cliente.</li>
      <li>Vous vendez uniquement des produits autorisés, authentiques et dont l'état est clairement décrit.</li>
      <li>Vos photos, vos prix et vos stocks sont exacts et mis à jour par vous.</li>
      <li>Vous confirmez ou refusez chaque commande dans les 24 heures.</li>
      <li>Pour recevoir les notifications de commande, téléchargez d'abord l'application, puis activez-les dans « Mon compte ».</li>
      <li>Un refus ou une annulation doit avoir un motif exact. Une fausse déclaration entraîne la désactivation du compte.</li>
      <li>Vous organisez la livraison avec la cliente et annoncez ses frais avant de livrer.</li>
      <li>Les coordonnées des clientes servent uniquement à traiter leurs commandes.</li>
      ${window.GRATUIT ? html`<li><b>Lancement : aucune commission jusqu'au ${window.GRATUIT.fin} inclus.</b> La règle ci-dessous s'applique aux articles livrés à partir du ${window.GRATUIT.debut}.</li>` : ""}
      ${C.AFFICHER_TAUX ? html`<li><b>Commission : ${C.COMMISSION} %</b> sur chaque article livré, calculée sur son prix, hors frais de livraison. Exemple : pour 15 000 F CFA vendus, la commission est de ${prix(Math.round(15000 * C.COMMISSION / 100))}.</li>`
        : html`<li><b>Commission :</b> une petite commission sera prélevée sur chaque article livré, calculée sur son prix, hors frais de livraison. Le taux sera annoncé aux vendeurs avant la fin de la période de lancement.</li>`}
      <li><b>Chaque lundi</b>, vous envoyez à la boutique le cumul des commissions de la semaine précédente (lundi au dimanche), par Wave ou Orange Money, au numéro communiqué par la boutique. Le montant figure dans votre espace, rubrique « Commissions ».</li>
      <li>Vous marquez chaque article « Livré » le jour de la remise.</li>
      <li>La boutique peut désactiver un compte qui ne respecte pas ces règles.</li></ol></details></section>
</div>`;

  let lienActivation = null;
  function activation(q) {
    const jeton = q.get("token_hash"), type = q.get("type"), cle = q.get("cle");
    if (cle && /^[A-Za-z0-9_-]{20,64}$/.test(cle)) {
      lienActivation = { jeton: cle, type: "cle" };
      history.replaceState(null, "", "#/activer"); // le lien secret ne reste pas dans l'adresse
    } else if (jeton && ["invite", "recovery"].includes(type)) { // anciens liens (1 h)
      lienActivation = { jeton, type };
      history.replaceState(null, "", "#/activer"); // le jeton ne reste pas dans l'adresse
    }
    if (!lienActivation) return html`<div class="largeur vide"><h1>Lien incomplet</h1><p>Ouvrez le lien reçu par e-mail ou par message, ou demandez-en un nouveau à la boutique.</p><a class="bouton" href="#/espace">Espace vendeur</a></div>`;
    return html`<div class="largeur vendre"><h1>Choisissez votre mot de passe</h1>
      <form data-form="activation" class="formulaire carte"><label>Mot de passe (10 caractères minimum)<input type="password" name="mdp" required minlength="10" autocomplete="new-password"></label>
        <label>Confirmer<input type="password" name="mdp2" required minlength="10" autocomplete="new-password"></label><button class="bouton grand">Activer mon compte</button></form></div>`;
  }

  function tiroir(ouvert) {
    const t = $("#tiroir");
    document.body.classList.toggle("bloque", ouvert);
    if (!ouvert) { t.replaceChildren(); return; }
    poser(t, html`<div class="voile" data-action="fermer-panier"></div>
      <aside class="panneau" role="dialog" aria-modal="true" aria-label="Panier">
        <div class="titre"><h2>Mon panier</h2><button class="fermer" data-action="fermer-panier" aria-label="Fermer">×</button></div>
        ${articles().length ? html`${lignesPanier()}<p class="total"><span>Total</span><strong>${prix(total(), vendeurPanier())}</strong></p><a class="bouton grand" href="#/panier">Commander</a>`
          : html`<p>Votre panier est vide.</p><a class="bouton" href="#/boutique">Voir les produits</a>`}
      </aside>`);
    $(".fermer", t).focus();
  }

  function changer(id, delta) {
    const p = etat.produits.find(x => x.id === id); if (!p) return false;
    const autre = articles().find(x => deviseDe(x.p.vendor_id) !== deviseDe(p.vendor_id));
    if (delta > 0 && autre) { dire("Votre panier contient des articles en " + ((PC.DEVISES || {})[deviseDe(autre.p.vendor_id)] || "") + ". Terminez cette commande avant d'acheter dans une autre monnaie.", true); return false; }
    let a = etat.panier.find(x => x.id === id);
    if (!a) { a = { id, qty: 0 }; etat.panier.push(a); }
    const voulu = a.qty + delta, max = Math.min(p.stock, 20);
    if (voulu > max) dire("Quantité maximale disponible : " + max, true);
    a.qty = Math.min(voulu, max);
    if (a.qty <= 0) etat.panier = etat.panier.filter(x => x !== a);
    garderPanier(); return voulu <= max;
  }

  let observateur;
  function animer() {
    if (!("IntersectionObserver" in window)) return;
    observateur?.disconnect();
    observateur = new IntersectionObserver(e => e.forEach(x => { if (x.isIntersecting) { x.target.classList.add("vu"); observateur.unobserve(x.target); } }), { threshold: .08 });
    document.querySelectorAll(".apparait").forEach(el => { el.classList.add("attend"); observateur.observe(el); });
  }

  let tour = 0;
  async function naviguer(garderPosition) {
    const moi = ++tour, [chemin, requete] = location.hash.slice(1).split("?");
    const parts = (chemin || "/").split("/").filter(Boolean), q = new URLSearchParams(requete);
    const zone = $("#contenu");
    tiroir(false); $("#fenetre").close(); document.body.append($("#message"));
    document.body.classList.toggle("espace-actif", parts[0] === "espace");
    try {
      if (parts[0] === "espace") await window.Espace.afficher(parts[1], zone);
      else {
        await charger(); if (moi !== tour) return;
        entete();
        if (parts[0] === "boutique") poser(zone, boutique(q));
        else if (parts[0] === "boutiques") poser(zone, boutiques(q));
        else if (parts[0] === "produit") { poser(zone, fiche(Number(parts[1]))); listeAvis(Number(parts[1])); }
        else if (parts[0] === "panier") poser(zone, panier());
        else if (parts[0] === "merci") { const ref = /^CMD-[A-Z0-9]{4,12}$/.test(parts[1] || "") ? parts[1] : ""; poser(zone, merci(ref)); blocNotif(ref); }
        else if (parts[0] === "suivi") {
          poser(zone, suivi(q));
          const f = $('[data-form="suivi"]', zone);
          if (f.elements.ref.value && f.elements.tel.value) formulaires.suivi(f).then(() => $("#resultat")?.scrollIntoView({ block: "start" })).catch(e => dire(e.message, true));   // clic sur une notification : la commande s'ouvre directement
        }
        else if (parts[0] === "vendre") poser(zone, devenirVendeur());
        else if (parts[0] === "activer") poser(zone, activation(q));
        else poser(zone, accueil());
        animer();
      }
      if (!garderPosition) window.scrollTo(0, 0);
    } catch (e) {
      console.error(e);
      poser(zone, html`<div class="largeur vide"><h1>Une erreur est survenue</h1><p>${e.message}</p><button class="bouton" data-action="recharger">Réessayer</button></div>`);
    }
  }

  const actions = {
    "suivi-activer": async el => {
      const ref = el.dataset.ref;
      if (await Notification.requestPermission() !== "granted") { await blocNotif(ref); return dire("Notifications refusées", true); }
      el.disabled = true;
      try { await abonnerIci(ref); poser($("#notif-client"), html`<div class="carte notif-client"><p>${MSG_OK}</p></div>`); dire("Notifications activées"); }
      finally { el.disabled = false; }
    },
    ajouter: el => { if (changer(Number(el.dataset.id), 1)) { dire("Ajouté au panier"); tiroir(true); } },
    "voir-regles": () => {
      const z = document.getElementById("regles"); if (!z) return;
      const d = z.querySelector("details"); if (d) d.open = true;
      z.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    },
    "defile-pause": el => {
      const zone = el.closest(".defile"), pause = zone.classList.toggle("pause");
      el.setAttribute("aria-pressed", String(pause)); el.textContent = pause ? "Reprendre" : "Pause";
    },
    "voir-photo": el => {
      if (!/^(img\/|https:\/\/|data:image\/(jpeg|png|webp);)/.test(el.dataset.src || "")) return;
      const g = el.closest(".galerie");
      g.querySelector(".grande").src = el.dataset.src;
      g.querySelectorAll("button").forEach(b => b.classList.toggle("actif", b === el));
    },
    "ouvrir-panier": () => tiroir(true),
    "fermer-panier": () => tiroir(false),
    plus: el => majPanier(el, 1), moins: el => majPanier(el, -1), retirer: el => majPanier(el, -99),
    rayons: () => $("#rayons").scrollIntoView({ behavior: "smooth" }),
    evitement: () => $("#contenu").focus(),
    recharger: () => naviguer(),
    avis: el => {
      const d = $("#fenetre");
      document.body.append($("#message"));
      poser(d, html`<div class="titre"><h2>Votre avis</h2><button type="button" class="fermer" data-action="fermer" aria-label="Fermer">×</button></div>
        <form data-form="avis" data-item="${Number(el.dataset.item)}" class="formulaire"><p><b>${el.dataset.nom}</b></p>
          <fieldset class="note-choix"><legend>Votre note</legend><div class="etoiles-choix">${[5, 4, 3, 2, 1].map(n => html`<input type="radio" name="note" id="note-${n}" value="${n}" required><label for="note-${n}" title="${n} sur 5"><span class="cache">${n} sur 5</span><span aria-hidden="true">★</span></label>`)}</div></fieldset>
          <label>Votre commentaire (facultatif)<textarea name="commentaire" maxlength="300" rows="3" placeholder="Qualité, livraison, conseil aux autres clients…"></textarea></label>
          <label>Votre prénom (affiché avec l'avis)<input name="nom" required maxlength="30" autocomplete="given-name"></label>
          <p class="aide">Votre numéro et votre référence ne sont jamais affichés. Un avis ne peut pas être modifié après l'envoi.</p>
          <button class="bouton">Envoyer mon avis</button></form>`);
      d.showModal();
    },
    signaler: el => {
      const d = $("#fenetre");
      document.body.append($("#message"));
      poser(d, html`<div class="titre"><h2>Signaler ce produit</h2><button type="button" class="fermer" data-action="fermer" aria-label="Fermer">×</button></div>
        <form data-form="signalement" data-id="${Number(el.dataset.id)}" class="formulaire"><label>Quel est le problème ?<textarea name="motif" required minlength="5" maxlength="300" rows="3"></textarea></label><button class="bouton">Envoyer</button></form>`);
      d.showModal();
    }
  };
  function majPanier(el, d) {
    changer(Number(el.dataset.id), d);
    if (el.closest("#tiroir")) tiroir(true);
    else { // conserver ce que la cliente a déjà saisi
      const saisie = [...(document.querySelector('[data-form="commande"]')?.elements || [])].map(i => [i.name, i.value]);
      poser($("#contenu"), panier());
      const f = document.querySelector('[data-form="commande"]');
      if (f) saisie.forEach(([n, v]) => { if (n) f.elements[n].value = v; });
    }
  }
  const formulaires = {
    "recherche-boutique": f => { location.hash = "#/boutiques?q=" + encodeURIComponent(f.elements.q.value.trim()); },
    recherche: f => { location.hash = "#/boutique?q=" + encodeURIComponent(f.elements.q.value.trim()); },
    async suivi(f) {
      const ref = f.elements.ref.value.trim().toUpperCase(), tel = f.elements.tel.value;
      const l = await DB.suivre(ref, tel);
      const noms = { nouvelle: "En attente de confirmation", confirmee: "Confirmée", prete: "Prête à livrer", refusee: "Refusée par le vendeur", livree: "Livrée", annulee: "Annulée" };
      const ETAPES = ["confirmee", "prete", "livree"];
      const frise = s => ETAPES.includes(s) || s === "nouvelle" ? html`<ol class="frise" aria-label="Avancement">${["Confirmée", "Prête à livrer", "Livrée"].map((n, i) => html`<li class="${i <= ETAPES.indexOf(s) ? "fait" : ""}">${n}</li>`)}</ol>` : "";
      if (l.length) garderCommande(ref, tel);   // ce téléphone connaît maintenant cette commande
      poser($("#resultat"), l.length ? html`<p>Commande <b>${ref}</b> du ${new Date(l[0].created_at).toLocaleDateString("fr-FR", { dateStyle: "long" })}</p>
        <ul class="lignes">${l.map(x => html`<li><div><b>${x.quantity} × ${x.product_name}</b><span>${prix(x.unit_price * x.quantity, x.vendor_id)}</span>${frise(x.status)}<span class="etats"><span class="etiquette ${x.status}">${noms[x.status] || x.status}</span>${["confirmee", "prete", "livree"].includes(x.status) ? html`<span class="etiquette ${x.payment_status === "paye" ? "livree" : "nouvelle"}">Paiement : ${x.payment_status === "paye" ? "reçu ✓" : "à faire"}</span>` : ""}</span></div></li>`)}</ul>
        ${l.some(x => !["livree", "refusee", "annulee"].includes(x.status) || (x.status === "livree" && x.payment_status !== "paye")) ? html`<div id="notif-client" aria-live="polite"></div>` : ""}
        ${l.some(x => x.status === "livree") ? html`<div id="avis-client" aria-live="polite"></div>` : ""}`
        : html`<p class="vide">Aucune commande trouvée. Vérifiez la référence et le numéro.</p>`);
      if (l.length) blocNotif(ref);
      if (l.some(x => x.status === "livree")) blocAvis(ref, tel);
    },
    async candidature(f) {
      const reponses = new FormData(f);
      let categories = reponses.getAll("categorie");
      if (categories.includes("__autre")) {
        const autre = String(reponses.get("autre_categorie") || "").trim().replace(/\s+/g, " ");
        if (autre.length < 2) throw new Error("Précisez votre catégorie dans le champ « Autre »");
        categories = categories.filter(c => c !== "__autre").concat("Autre : " + autre);
      }
      if (!categories.length) throw new Error("Cochez au moins une catégorie");
      const d = Object.fromEntries(reponses); delete d.autre_categorie;
      // hors Sénégal : le numéro est enregistré avec son indicatif (+223…), pour que WhatsApp fonctionne
      if (d.pays && d.pays !== "SN" && !String(d.telephone).trim().startsWith("+")) d.telephone = "+" + numeroWa(d.telephone, d.pays);
      await DB.demanderVendeur({ ...d, categorie: categories.join(", ") });
      poser($("#contenu"), html`<div class="largeur vide merci"><span class="coche">✓</span><h1>Demande envoyée</h1><p>La boutique vous répondra après lecture de vos réponses. Si vous êtes accepté, vous recevrez un e-mail et un message sur votre numéro (WhatsApp ou SMS). Surveillez aussi vos courriers indésirables.</p>${DEMO ? html`<p class="aide">Démonstration : la demande est visible dans l'espace administrateur, aucun e-mail n'est envoyé.</p>` : ""}<a class="bouton" href="#/">Retour à l'accueil</a></div>`);
      window.scrollTo(0, 0);
    },
    async activation(f) {
      if (f.elements.mdp.value !== f.elements.mdp2.value) throw new Error("Les deux mots de passe sont différents");
      await DB.activer(lienActivation.jeton, lienActivation.type, f.elements.mdp.value);
      lienActivation = null; location.hash = "#/espace/tableau"; dire("Compte activé, bienvenue !");
    },
    async avis(f) {
      const d = Object.fromEntries(new FormData(f));
      await DB.donnerAvis({ ref: suiviCourant.ref, tel: suiviCourant.tel, item: Number(f.dataset.item), note: Number(d.note), commentaire: d.commentaire || "", nom: d.nom || "" });
      $("#fenetre").close(); dire("Merci, votre avis est publié");
      await blocAvis(suiviCourant.ref, suiviCourant.tel);
    },
    async signalement(f) {
      await DB.signaler(Number(f.dataset.id), f.elements.motif.value.trim());
      $("#fenetre").close(); dire("Merci, le produit a été signalé à la boutique");
    },
    async commande(f) {
      const d = Object.fromEntries(new FormData(f));
      if (d.site) return; // robot
      const ref = await DB.commander({ nom: d.nom.trim(), tel: d.tel, adresse: d.adresse.trim(), note: d.note.trim(), articles: etat.panier.map(a => ({ id: a.id, qty: a.qty })) });
      etat.panier = []; garderPanier(); garderCommande(ref, d.tel); location.hash = "#/merci/" + ref;
    }
  };

  document.addEventListener("click", async e => {
    const el = e.target.closest("[data-action]"); if (!el) return;
    const f = actions[el.dataset.action]; if (!f) return;
    e.preventDefault();
    try { await f(el); } catch (err) { dire(err.message, true); }
  });
  document.addEventListener("submit", async e => {
    const f = e.target.closest("[data-form]"); if (!f) return;
    e.preventDefault();
    const b = e.submitter || f.querySelector("button:not([type=button])");
    if (b?.disabled) return;
    if (b) b.disabled = true;
    try { await formulaires[f.dataset.form](f); }
    catch (err) { dire(err.message, true); }
    finally { if (b) b.disabled = false; }
  });
  document.addEventListener("change", async e => {
    const el = e.target.closest("[data-change]"); if (!el) return;
    try {
      if (el.dataset.change === "tri") location.hash = "#/boutique?" + new URLSearchParams({ ...(el.dataset.vendeur && { vendeur: el.dataset.vendeur }), ...(el.dataset.cat && { cat: el.dataset.cat }), tri: el.value });
      if (el.dataset.change === "lieu") {
        const z = el.closest(".filtre-lieu"), v = n => z.querySelector('[name="' + n + '"]')?.value || "";
        const u = new URLSearchParams(); const o = { q: z.dataset.q, pays: v("pays"), region: el.name === "pays" ? "" : v("region"), ville: el.name === "ville" ? v("ville") : "" };
        Object.entries(o).forEach(([k, x]) => { if (x) u.set(k, x); });
        location.hash = "#/boutiques" + (String(u) ? "?" + String(u) : "");
      }
      if (el.dataset.change === "autre-categorie") {
        const z = el.closest(".choix-categories").querySelector(".autre-categorie"); z.hidden = !el.checked;
        z.querySelector("input").required = el.checked; if (el.checked) z.querySelector("input").focus();
      }
      if (el.dataset.change === "pays") {
        const f = el.form, pays = unPays(el.value);
        poser($("#zone-region", f), champRegion(el.value));
        f.elements.telephone.placeholder = el.value === "SN" ? "77 123 45 67" : "+" + pays.indicatif + " …";
        $("#aide-tel", f).textContent = el.value === "SN" ? "Pour le Sénégal, le numéro seul suffit. Pour un autre pays, ajoutez l'indicatif (ex. +223…)." : "Ajoutez l'indicatif du pays : +" + pays.indicatif + " puis votre numéro.";
      }
    } catch (err) { dire(err.message, true); }
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") tiroir(false); });
  window.addEventListener("hashchange", () => naviguer());
  window.addEventListener("DOMContentLoaded", () => naviguer());

  window.UI = { $, html, brut, poser, prix, photo, dire, actions, formulaires, naviguer, entete, unPays, devise, numeroWa, lieu, texteLieu };
})();
