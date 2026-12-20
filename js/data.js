/* Accès aux données : Supabase en production, navigateur en démonstration. */
(function () {
  "use strict";
  const C = window.CONFIG;
  const DEMO = !C.SUPABASE_URL;

  /* Garde-fou : une clé secrète ne doit jamais se trouver dans le site. */
  function cleSecrete(k) {
    if (/^sb_secret_/.test(k)) return true;
    try { return JSON.parse(atob(k.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role"; } catch (e) { return false; }
  }

  /* Mêmes contrôles que la base : ils permettent d'afficher tout ce qu'il faut corriger. */
  function controlerProduit(p, aUnePhoto) {
    const pb = [];
    if ((p.name || "").trim().length < 2) pb.push("Nom du produit obligatoire");
    if (!p.category_id) pb.push("Choisissez une catégorie");
    if (!Number.isInteger(p.price) || p.price < 1 || p.price > 1e8) pb.push("Prix invalide");
    if (!Number.isInteger(p.stock) || p.stock < 0 || p.stock > 100000) pb.push("Stock invalide (0 à 100 000)");
    if ((p.description || "").length > 1000) pb.push("Description trop longue");
    if ((p.images || []).length > 4) pb.push("5 photos au maximum par produit");
    if (!p.published) return pb; // un brouillon masqué peut être complété plus tard
    if ((p.name || "").trim().length < 3) pb.push("Nom de 3 caractères minimum");
    if ((p.description || "").trim().length < 20) pb.push("Description de 20 caractères minimum");
    if (p.old_price && p.old_price <= p.price) pb.push("Le prix en promotion doit être inférieur au prix normal");
    if (!aUnePhoto) pb.push("Ajoutez une photo du produit");
    return pb;
  }

  function production() {
    if (cleSecrete(C.SUPABASE_KEY)) throw new Error("Clé secrète détectée dans config.js : utilisez la clé publique et régénérez la clé secrète");
    const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, {
      auth: { storage: window.sessionStorage }   // déconnexion à la fermeture de l'onglet
    });
    const ok = ({ data, error }) => { if (error) throw new Error(traduire(error.message)); return data; };
    const traduire = m => /Invalid login/i.test(m) ? "E-mail ou mot de passe incorrect"
      : /row-level security|permission denied/i.test(m) ? "Action non autorisée"
      : /foreign key/i.test(m) ? "Impossible : des produits utilisent encore cette catégorie"
      : /duplicate key/i.test(m) ? "Ce nom existe déjà"
      : /check constraint/i.test(m) ? "Valeur invalide : vérifiez les prix, le stock et la longueur des textes" : m;
    const fonction = async corps => {
      const { data, error } = await sb.functions.invoke("vendeurs", { body: corps });
      if (!error) return data;
      const detail = await error.context?.json?.().catch(() => null);
      throw new Error(detail?.erreur || "Service indisponible pour le moment. Réessayez plus tard.");
    };
    let jetonUtilise = "";
    const moi = async () => {
      const { data } = await sb.auth.getSession();
      if (!data.session) return null;
      const p = ok(await sb.from("profiles").select("*").eq("id", data.session.user.id).maybeSingle());
      if (!p || !p.active) { await sb.auth.signOut(); return null; }
      return p;
    };
    return {
      moi,
      categories: async () => ok(await sb.from("categories").select("*").order("position").order("name")),
      boutiques: async () => ok(await sb.from("shops").select("*")),
      definirLogo: async url => { ok(await sb.rpc("definir_logo", { p_url: url })); },
      definirBio: async t => { ok(await sb.rpc("definir_bio", { p_bio: t })); },
      definirLieu: async l => { ok(await sb.rpc("definir_lieu", { p_pays: l.pays, p_region: l.region, p_ville: l.ville })); },
      catalogue: async () => ok(await sb.from("products").select("*").eq("published", true).order("created_at", { ascending: false })),
      commander: async c => ok(await sb.rpc("place_order", { p_name: c.nom, p_phone: c.tel, p_address: c.adresse, p_note: c.note, p_items: c.articles })),
      suivre: async (ref, tel) => ok(await sb.rpc("track_order", { p_ref: ref, p_phone: tel })),
      // avis clients : la moyenne par produit, les avis d'un produit, et les articles livrés qu'un client peut noter
      avisResume: async () => ok(await sb.rpc("resume_avis")),
      avisProduit: async id => ok(await sb.from("reviews").select("id,rating,comment,display_name,created_at").eq("product_id", id).eq("hidden", false).order("created_at", { ascending: false }).limit(50)),
      avisAdonner: async (ref, tel) => ok(await sb.rpc("avis_a_donner", { p_ref: ref, p_phone: tel })),
      donnerAvis: async a => { ok(await sb.rpc("donner_avis", { p_ref: a.ref, p_phone: a.tel, p_item: a.item, p_rating: a.note, p_comment: a.commentaire, p_name: a.nom })); },
      async mesAvis(m) {
        let q = sb.from("reviews").select("id,rating,comment,display_name,created_at,hidden,product_id,products(name)").order("created_at", { ascending: false }).limit(200);
        if (m.role !== "admin") q = q.eq("vendor_id", m.id);   // un vendeur ne voit que les avis de ses produits
        return ok(await q);
      },
      masquerAvis: async (id, masque) => { ok(await sb.rpc("masquer_avis", { p_id: id, p_hidden: masque })); },
      // le téléphone du client est relié à SA commande, jusqu'à 7 jours après la fin de la commande
      abonnerSuivi: async (ref, tel, a) => { ok(await sb.rpc("abonner_suivi", { p_ref: ref, p_phone: tel, p_endpoint: a.endpoint, p_p256dh: a.keys.p256dh, p_auth: a.keys.auth })); },
      async connexion(email, mdp) {
        ok(await sb.auth.signInWithPassword({ email, password: mdp }));
        const p = await moi();
        if (!p) throw new Error("Ce compte n'a pas accès à la boutique");
        return p;
      },
      deconnexion: async () => { await sb.auth.signOut(); },
      changerMotDePasse: async mdp => { ok(await sb.auth.updateUser({ password: mdp })); },
      async mesProduits(p) {
        let q = sb.from("products").select("*").order("created_at", { ascending: false });
        if (p.role !== "admin") q = q.eq("vendor_id", p.id);
        return ok(await q);
      },
      async enregistrerProduit(prod, id) {
        ok(id ? await sb.from("products").update(prod).eq("id", id).select().single()
              : await sb.from("products").insert(prod).select().single());
      },
      supprimerProduit: async id => { ok(await sb.from("products").delete().eq("id", id).select().single()); },
      async envoyerPhoto(blob, p) {
        const chemin = p.id + "/" + crypto.randomUUID() + ".jpg";
        ok(await sb.storage.from("produits").upload(chemin, blob, { contentType: "image/jpeg" }));
        return sb.storage.from("produits").getPublicUrl(chemin).data.publicUrl;
      },
      async lignes(p) {
        let q = sb.from("order_items").select("*, orders(reference,customer_name,phone,address,note,created_at)").order("id", { ascending: false }).limit(500);
        if (p.role !== "admin") q = q.eq("vendor_id", p.id);
        return ok(await q);
      },
      statut: async (id, s, motif) => {
        ok(await (motif ? sb.rpc("declarer_echec", { p_item: id, p_status: s, p_motif: motif }) : sb.rpc("set_item_status", { p_item: id, p_status: s })));
      },
      // une action pour tous les articles du vendeur dans la commande
      avancer: async (commande, s, motif) => ok(await sb.rpc("avancer_commande", { p_order: commande, p_status: s, p_motif: motif || null })),
      payerCommande: async commande => ok(await sb.rpc("payer_commande", { p_order: commande })),
      suivi: async () => ok(await sb.rpc("admin_suivi_vendeurs")),
      historique: async () => ok(await sb.from("order_history").select("*").order("id", { ascending: false }).limit(100)),
      demanderVendeur: d => fonction({ ...d, action: "demander" }),
      demandes: async () => ok(await sb.from("vendor_applications").select("*").order("created_at", { ascending: false }).limit(300)),
      decider: (id, action, motif) => fonction({ action, id, motif }),
      relancer: (vendeur, canal) => fonction({ action: "relancer", vendeur, ...(canal ? { canal } : {}) }),
      oubliVendeur: email => fonction({ action: "oubli", email }),
      renommerBoutique: async nom => { ok(await sb.rpc("renommer_ma_boutique", { p_nom: nom })); },
      changementsNom: async () => ok(await sb.from("name_changes").select("*").order("created_at", { ascending: false }).limit(100)),
      demanderNom: async (nom, motif) => { ok(await sb.rpc("demander_changement_nom", { p_nom: nom, p_motif: motif })); },
      deciderNom: async (id, accepter, motif) => { ok(await sb.rpc("decider_changement_nom", { p_id: id, p_accepter: accepter, p_motif: motif })); },
      enregistrerPush: async a => { ok(await sb.rpc("enregistrer_push", { p_endpoint: a.endpoint, p_p256dh: a.keys.p256dh, p_auth: a.keys.auth })); },
      retirerPush: async endpoint => { ok(await sb.rpc("retirer_push", { p_endpoint: endpoint })); },
      async activer(jeton, type, mdp) {
        if (type === "cle") { // nouveau lien : valable jusqu'au premier clic (fonction serveur « vendeurs »)
          const r = await fonction({ action: "activer", cle: jeton, mdp });
          ok(await sb.auth.signInWithPassword({ email: r.email, password: mdp }));
          if (!await moi()) throw new Error("Ce compte n'a pas accès à la boutique");
          return;
        }
        if (jetonUtilise !== jeton) { // le lien ne sert qu'une fois : on ne le revérifie pas si seul le mot de passe a échoué
          const { error } = await sb.auth.verifyOtp({ token_hash: jeton, type });
          if (error) throw new Error("Lien expiré ou déjà utilisé : demandez-en un nouveau à la boutique");
          jetonUtilise = jeton;
        }
        ok(await sb.auth.updateUser({ password: mdp }));
        if (!await moi()) throw new Error("Ce compte n'a pas accès à la boutique");
      },
      signaler: async (id, motif) => { ok(await sb.rpc("report_product", { p_product: id, p_reason: motif })); },
      signalements: async () => ok(await sb.from("product_reports").select("*").eq("handled", false).order("created_at", { ascending: false }).limit(200)),
      classer: async id => { ok(await sb.from("product_reports").update({ handled: true }).eq("id", id)); },
      moderer: async (id, bloquer, motif) => { ok(await sb.from("products").update(bloquer ? { blocked: true, blocked_reason: motif, published: false } : { blocked: false, blocked_reason: "" }).eq("id", id).select().single()); },
      paiement: async (id, paye) => { ok(await sb.rpc("set_item_payment", { p_item: id, p_paid: paye })); },
      corriger: async (id, s, paye) => { ok(await sb.rpc("correct_item", { p_item: id, p_status: s, p_paid: paye })); },
      supprimerLigne: async (id, stock) => { ok(await sb.rpc("admin_delete_item", { p_item: id, p_restock: stock })); },
      supprimerDemande: async id => { ok(await sb.rpc("admin_delete_application", { p_id: id })); },
      payerCommissions: async ids => { ok(await sb.rpc("pay_commissions", { p_ids: ids })); },
      vendeurs: async () => ok(await sb.from("profiles").select("*").order("created_at")),
      ajouterVendeur: async v => { ok(await sb.rpc("admin_add_vendor", { p_email: v.email, p_shop: v.boutique, p_phone: v.tel })); },
      activerVendeur: async (id, a) => { ok(await sb.rpc("admin_set_vendor", { p_id: id, p_active: a })); },
      async enregistrerCategorie(c, id) {
        ok(id ? await sb.from("categories").update(c).eq("id", id) : await sb.from("categories").insert(c));
      },
      supprimerCategorie: async id => { ok(await sb.from("categories").delete().eq("id", id)); }
    };
  }

  /* ---------- Démonstration (données fictives, aucune sécurité réelle) ---------- */
  function demonstration() {
    const CLE = "boutique-demo-v3";
    let memoire = null, session = null;
    try { session = sessionStorage.getItem(CLE); } catch (e) { /* stockage indisponible */ }

    function depart() {
      const cats = [["Mode femme","mode-femme"],["Mode homme","mode-homme"],["Beauté & soins","beaute"],["Cosmétiques","cosmetiques"],["Maison & cuisine","maison"],
        ["Électronique","electronique"],["Alimentation","alimentation"],["Enfants","enfants"],["Accessoires","accessoires"]]
        .map((c, i) => ({ id: i + 1, name: c[0], image: "img/cat-" + c[1] + ".svg", position: i + 1 }));
      const profils = [
        { id: "a", email: "admin@demo.sn", shop_name: "Boutique principale", phone: "", role: "admin", active: true },
        { id: "v1", email: "awa@demo.sn", shop_name: "Atelier Awa", phone: "", role: "vendor", active: true, country: "SN", region: "Thiès", city: "Thiénaba" },
        { id: "v2", email: "moussa@demo.sn", shop_name: "Moussa Tech", phone: "", role: "vendor", active: true, country: "SN", region: "Dakar", city: "Dakar" },
        { id: "v3", email: "fanta@demo.ml", shop_name: "Bamako Style", phone: "", role: "vendor", active: true, country: "ML", region: "Bamako", city: "Bamako" },
        { id: "v4", email: "kone@demo.ci", shop_name: "Maison Abidjan", phone: "", role: "vendor", active: true, country: "CI", region: "Abidjan", city: "Cocody" },
        { id: "v5", email: "nadia@demo.ca", shop_name: "Montréal Afro Shop", phone: "", role: "vendor", active: true, country: "CA", region: "Québec", city: "Montréal" }];
      const P = [["Robe longue fleurie",1,15000,18000,8,"v1"],["Chemise en coton",2,9500,null,12,"v1"],["Huile capillaire naturelle",3,3500,null,25,"a"],
        ["Marmite 5 litres",5,12000,14500,4,"a"],["Casque sans fil",6,17500,22000,6,"v2"],["Miel local 500 g",7,4000,null,0,"a"],
        ["Jeu de cubes",8,5500,null,10,"v1"],["Sac à main en simili cuir",9,13000,null,3,"v1"],["Rouge à lèvres mat",4,3000,null,15,"v1"],
        ["Boubou brodé",2,25000,null,5,"v3"],["Pagne wax 6 yards",1,12000,15000,9,"v3"],["Attiéké 1 kg",7,2500,null,30,"v4"],["Marmite en fonte",5,18000,null,6,"v4"],
        ["Beurre de karité 250 ml",3,12,15,20,"v5"],["Tresses africaines (kit)",4,25,null,8,"v5"]];
      return {
        categories: cats, profiles: profils, seq: 100,
        products: P.map((p, i) => ({ id: i + 1, name: p[0], category_id: p[1], price: p[2], old_price: p[3], stock: p[4], vendor_id: p[5],
          image: cats[p[1] - 1].image, published: true, created_at: new Date(Date.now() - i * 864e5).toISOString(),
          description: "Article de démonstration. Remplacez-le par votre propre produit, avec votre photo et votre description." })),
        orders: [], order_items: [], demandes: [], signalements: [], avis: []
      };
    }
    function db() {
      if (!memoire) { try { memoire = JSON.parse(localStorage.getItem(CLE)); } catch (e) { /* ignoré */ } }
      if (!memoire) memoire = depart();
      return memoire;
    }
    function sauver() {
      try { localStorage.setItem(CLE, JSON.stringify(memoire)); }
      catch (e) { throw new Error("Mémoire du navigateur pleine : utilisez une photo plus petite"); }
    }
    const copie = x => JSON.parse(JSON.stringify(x));
    const moi = async () => db().profiles.find(p => p.id === session && p.active) || null;
    function noter(l, statut, paiement, motif, action = "changement") {
      const d = db();
      (d.historique = d.historique || []).unshift({ vendor_id: l.vendor_id, reference: d.orders.find(o => o.id === l.order_id)?.reference || "", product_name: l.product_name,
        action, old_status: l.status, new_status: statut, old_payment: l.payment_status || "non_paye", new_payment: paiement, motif: motif || "", created_at: new Date().toISOString() });
    }
    function mienne(id) {
      const l = db().order_items.find(x => x.id === id);
      if (!l || l.vendor_id !== session) throw new Error("Action non autorisée");
      return l;
    }
    async function administrateur() { if ((await moi())?.role !== "admin") throw new Error("Action non autorisée"); }
    const actifs = () => new Set(db().profiles.filter(p => p.active).map(p => p.id));
    return {
      moi,
      categories: async () => copie(db().categories).sort((a, b) => a.position - b.position),
      boutiques: async () => db().profiles.filter(p => p.active).map(p => ({ id: p.id, shop_name: p.shop_name, logo: p.logo || "", bio: p.bio || "", country: p.country || "SN", region: p.region || "", city: p.city || "" })),
      oubliVendeur: async () => {},
      async renommerBoutique(nom) {
        await administrateur(); const d = db(), me = await moi(); nom = String(nom).replace(/\s+/g, " ").trim();
        if (nom.length < 2 || nom.length > 60) throw new Error("Le nom doit contenir entre 2 et 60 caractères");
        if (/(https?:\/\/|www\.|@|[0-9]([ .-]*[0-9]){7,})/i.test(nom)) throw new Error("Pas de numéro de téléphone, de lien ni d'e-mail dans le nom");
        if (d.profiles.some(p => p.id !== me.id && p.shop_name.toLowerCase() === nom.toLowerCase())) throw new Error("Ce nom est déjà pris par une autre boutique");
        me.shop_name = nom; sauver();
      },
      changementsNom: async () => { const d = db(), me = await moi(); return copie((d.noms || []).filter(n => me?.role === "admin" || n.vendor_id === me?.id)); },
      async demanderNom(nom, motif) {
        const d = db(), me = await moi(); if (!me || me.role !== "vendor") throw new Error("Action non autorisée");
        nom = String(nom).replace(/\s+/g, " ").trim(); motif = String(motif).trim(); d.noms = d.noms || [];
        if (nom.length < 2 || nom.length > 60) throw new Error("Le nom doit contenir entre 2 et 60 caractères");
        if (/(https?:\/\/|www\.|@|[0-9]([ .-]*[0-9]){7,})/i.test(nom)) throw new Error("Pas de numéro de téléphone, de lien ni d'e-mail dans le nom");
        if (nom.toLowerCase() === me.shop_name.toLowerCase()) throw new Error("C'est déjà le nom de votre boutique");
        if (motif.length < 10 || motif.length > 300) throw new Error("Expliquez le motif du changement (10 à 300 caractères)");
        if (d.noms.some(n => n.vendor_id === me.id && n.status === "en_attente")) throw new Error("Une demande est déjà en cours d'examen");
        if (d.noms.some(n => n.vendor_id === me.id && n.status === "acceptee" && Date.now() - new Date(n.decided_at) < 30 * 864e5)) throw new Error("Le nom a déjà été changé il y a moins de 30 jours");
        if (d.profiles.some(p => p.id !== me.id && p.shop_name.toLowerCase() === nom.toLowerCase())) throw new Error("Ce nom est déjà pris par une autre boutique");
        d.noms.unshift({ id: ++d.seq, vendor_id: me.id, old_name: me.shop_name, new_name: nom, reason: motif, status: "en_attente", admin_reason: "", created_at: new Date().toISOString(), decided_at: null });
        sauver();
      },
      async deciderNom(id, accepter, motif) {
        await administrateur(); const d = db(), n = (d.noms || []).find(x => x.id === id);
        if (!n || n.status !== "en_attente") throw new Error("Cette demande a déjà été traitée");
        motif = String(motif || "").trim();
        if (accepter) {
          if (d.profiles.some(p => p.id !== n.vendor_id && p.shop_name.toLowerCase() === n.new_name.toLowerCase())) throw new Error("Ce nom est maintenant pris par une autre boutique : refusez la demande");
          d.profiles.find(p => p.id === n.vendor_id).shop_name = n.new_name;
        } else if (motif.length < 3) throw new Error("Indiquez le motif du refus");
        n.status = accepter ? "acceptee" : "refusee"; n.admin_reason = motif; n.decided_at = new Date().toISOString(); sauver();
      },
      enregistrerPush: async () => { throw new Error("Disponible après la connexion à Supabase"); },
      retirerPush: async () => {},
      definirLogo: async url => { (await moi()).logo = url; sauver(); },
      definirBio: async t => {
        t = String(t).trim(); if (t.length > 200) throw new Error("Présentation trop longue (200 caractères maximum)");
        if (/(https?:\/\/|www\.|@|[0-9]([ .-]*[0-9]){7,})/i.test(t)) throw new Error("Pas de numéro de téléphone, de lien ni d'e-mail dans la présentation");
        (await moi()).bio = t; sauver(); },
      definirLieu: async l => {
        const pays = String(l.pays || "").toUpperCase(), region = String(l.region || "").trim(), ville = String(l.ville || "").trim();
        if (!(window.PAYS_CONFIG?.PAYS || []).some(x => x.code === pays)) throw new Error("Ce pays n'est pas encore disponible");
        if (region.length < 2 || region.length > 60) throw new Error("Indiquez la région (2 à 60 caractères)");
        if (ville.length < 2 || ville.length > 80) throw new Error("Indiquez la ville (2 à 80 caractères)");
        Object.assign(await moi(), { country: pays, region, city: ville }); sauver(); },
      catalogue: async () => copie(db().products.filter(p => p.published && actifs().has(p.vendor_id))),
      async commander(c) {
        const d = db(), tel = c.tel.replace(/[^0-9+]/g, "");
        if (!/^\+?[0-9]{9,15}$/.test(tel)) throw new Error("Numéro de téléphone invalide");
        const choisis = c.articles.map(a => {
          const p = d.products.find(x => x.id === a.id);
          if (!p || !p.published) throw new Error("Un article n'est plus disponible");
          if (p.stock < a.qty) throw new Error("Stock insuffisant pour « " + p.name + " »");
          return [p, a.qty];
        });
        const id = ++d.seq, ref = "CMD-" + Math.random().toString(16).slice(2, 10).toUpperCase();
        d.orders.push({ id, reference: ref, customer_name: c.nom, phone: tel, address: c.adresse, note: c.note, created_at: new Date().toISOString() });
        choisis.forEach(([p, q]) => d.order_items.push({ id: ++d.seq, order_id: id, product_id: p.id, vendor_id: p.vendor_id, product_name: p.name, unit_price: p.price, quantity: q, status: "nouvelle", payment_status: "non_paye" }));
        sauver(); return ref;
      },
      async abonnerSuivi() { throw new Error("Disponible après la connexion à Supabase"); },
      async avancer(commande, s, motif) {
        const me = await moi(), avant = { confirmee: ["nouvelle"], refusee: ["nouvelle"], prete: ["confirmee"], livree: ["prete"], annulee: ["confirmee", "prete"] }[s];
        if (!me || !avant) throw new Error("Changement de statut impossible");
        const ids = db().order_items.filter(l => l.order_id === commande && l.vendor_id === me.id && avant.includes(l.status)).map(l => l.id);
        if (!ids.length) throw new Error("Rien à changer : la commande a peut-être déjà été mise à jour");
        const sauvegarde = JSON.stringify(db());
        try { for (const id of ids) await this.statut(id, s, motif); }
        catch (e) { Object.assign(db(), JSON.parse(sauvegarde)); sauver(); throw e; }   // tout ou rien, comme la base
        return ids.length;
      },
      async payerCommande(commande) {
        const me = await moi();
        const l = db().order_items.filter(x => x.order_id === commande && x.vendor_id === me?.id && ["confirmee", "prete", "livree"].includes(x.status) && x.payment_status !== "paye");
        if (!l.length) throw new Error("Rien à changer : le paiement est peut-être déjà noté");
        for (const x of l) await this.paiement(x.id, true);
        return l.length;
      },
      /* Avis clients (démonstration) : mêmes règles que la base. */
      avisResume: async () => {
        const t = new Map();
        (db().avis || []).filter(a => !a.hidden).forEach(a => { const e = t.get(a.product_id) || { product_id: a.product_id, somme: 0, nombre: 0 }; e.somme += a.rating; e.nombre++; t.set(a.product_id, e); });
        return [...t.values()].map(e => ({ product_id: e.product_id, moyenne: Math.round(e.somme / e.nombre * 10) / 10, nombre: e.nombre }));
      },
      avisProduit: async id => copie((db().avis || []).filter(a => a.product_id === id && !a.hidden).sort((a, b) => b.id - a.id)),
      async avisAdonner(ref, tel) {
        const d = db(), t = tel.replace(/[^0-9+]/g, ""), o = d.orders.find(x => x.reference === ref.trim().toUpperCase() && x.phone === t);
        if (!o) return [];
        return d.order_items.filter(l => l.order_id === o.id && l.status === "livree" && l.product_id).map(l => {
          const a = (d.avis || []).find(x => x.order_item_id === l.id);
          return { item_id: l.id, product_id: l.product_id, product_name: l.product_name, rating: a ? a.rating : null, comment: a ? a.comment : null };
        });
      },
      async donnerAvis(a) {
        const d = db(), t = String(a.tel || "").replace(/[^0-9+]/g, "");
        const note = Number(a.note), commentaire = String(a.commentaire || "").replace(/\s+/g, " ").trim(), nom = String(a.nom || "").replace(/\s+/g, " ").trim();
        if (!Number.isInteger(note) || note < 1 || note > 5) throw new Error("Choisissez une note de 1 à 5");
        if (commentaire.length > 300) throw new Error("Commentaire trop long (300 caractères au plus)");
        if (nom.length < 1 || nom.length > 30) throw new Error("Indiquez votre prénom (30 caractères au plus)");
        const o = d.orders.find(x => x.reference === String(a.ref || "").trim().toUpperCase() && x.phone === t);
        const l = o && d.order_items.find(x => x.id === a.item && x.order_id === o.id && x.status === "livree" && x.product_id);
        if (!l) throw new Error("Cet article ne peut pas être noté");
        d.avis = d.avis || [];
        if (d.avis.some(x => x.order_item_id === l.id)) throw new Error("Vous avez déjà donné votre avis sur cet article");
        d.avis.unshift({ id: ++d.seq, order_item_id: l.id, product_id: l.product_id, vendor_id: l.vendor_id, rating: note, comment: commentaire, display_name: nom, hidden: false, created_at: new Date().toISOString() });
        sauver();
      },
      async mesAvis(m) {
        const d = db();
        return copie((d.avis || []).filter(a => m.role === "admin" || a.vendor_id === m.id).sort((a, b) => b.id - a.id)
          .map(a => Object.assign({}, a, { products: { name: d.products.find(p => p.id === a.product_id)?.name } })));
      },
      async masquerAvis(id, masque) {
        await administrateur();
        const a = (db().avis || []).find(x => x.id === id);
        if (!a) throw new Error("Avis introuvable");
        a.hidden = !!masque; sauver();
      },
      async suivre(ref, tel) {
        const d = db(), t = tel.replace(/[^0-9+]/g, "");
        const o = d.orders.find(x => x.reference === ref.trim().toUpperCase() && x.phone === t);
        return o ? copie(d.order_items.filter(l => l.order_id === o.id).map(l => Object.assign({}, l, { created_at: o.created_at }))) : [];
      },
      async connexion(email) {
        const p = db().profiles.find(x => x.email === email.trim().toLowerCase() && x.active);
        if (!p) throw new Error("Compte inconnu ou désactivé");
        session = p.id; try { sessionStorage.setItem(CLE, p.id); } catch (e) { /* ignoré */ }
        return p;
      },
      async deconnexion() { session = null; try { sessionStorage.removeItem(CLE); } catch (e) { /* ignoré */ } },
      async changerMotDePasse() { throw new Error("Disponible après la connexion à Supabase"); },
      mesProduits: async m => copie(db().products.filter(p => m.role === "admin" || p.vendor_id === m.id)),
      async enregistrerProduit(prod, id) {
        const d = db();
        const ancien = d.products.find(p => p.id === id), futur = Object.assign({ published: true, description: "" }, ancien, prod);
        if (futur.blocked && futur.published) throw new Error("Produit bloqué par l'administrateur : " + futur.blocked_reason);
        const contenu = ["name", "description", "category_id", "price", "old_price", "image"];
        if (futur.published && (!ancien || !ancien.published || contenu.some(k => k in prod && prod[k] !== ancien[k]))) {
          const pb = controlerProduit(futur, !!futur.image);
          if (pb.length) throw new Error("Produit à corriger : " + pb.join(" ; "));
        }
        if (id) Object.assign(ancien, prod);
        else d.products.unshift(Object.assign({ id: ++d.seq, created_at: new Date().toISOString() }, prod));
        sauver();
      },
      async supprimerProduit(id) {
        if (db().order_items.some(l => l.product_id === id && ["nouvelle", "confirmee", "prete"].includes(l.status)))
          throw new Error("Ce produit a une commande en cours : masquez-le au lieu de le supprimer");
        if ((await moi())?.role !== "admin") {
          if (db().products.find(p => p.id === id)?.blocked) throw new Error("Produit bloqué : seul l'administrateur peut le supprimer");
          if ((db().signalements || []).some(x => x.product_id === id && !x.handled))
            throw new Error("Ce produit a un signalement en attente : masquez-le en attendant son examen");
        }
        db().products = db().products.filter(p => p.id !== id);
        db().avis = (db().avis || []).filter(a => a.product_id !== id);   // les avis disparaissent avec le produit, comme dans la base
        sauver(); },
      envoyerPhoto: blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); }),
      lignes: async m => copie(db().order_items.filter(l => m.role === "admin" || l.vendor_id === m.id)
        .map(l => Object.assign({}, l, { orders: db().orders.find(o => o.id === l.order_id) })).reverse()),
      async corriger(id, s, paye) {
        const l = mienne(id), p = db().products.find(x => x.id === l.product_id);
        const retour = { confirmee: "nouvelle", prete: "confirmee", livree: "prete", refusee: "nouvelle", annulee: "confirmee" };
        if (s !== l.status && retour[l.status] !== s) throw new Error("Correction impossible");
        if (paye && !["confirmee", "prete", "livree"].includes(s)) throw new Error("Un paiement ne peut être noté que sur une commande confirmée, prête ou livrée");
        if (l.status === "livree" && s !== "livree" && l.commission > 0) throw new Error("Une commission est liée à cette livraison : contactez la boutique");
        if (l.status === "confirmee" && s === "nouvelle" && p) p.stock += l.quantity;
        if (l.status === "annulee" && s === "confirmee") {
          if (!p || p.stock < l.quantity) throw new Error("Stock insuffisant : mettez à jour le stock du produit");
          p.stock -= l.quantity;
        }
        if (s !== "livree") delete l.delivered_at;
        noter(l, s, paye ? "paye" : "non_paye", "");
        if (s !== l.status) l.motif = "";
        l.status = s; l.payment_status = paye ? "paye" : "non_paye"; sauver();
      },
      async supprimerLigne(id, stock) {
        await administrateur();
        const d = db(), l = d.order_items.find(x => x.id === id), p = d.products.find(x => x.id === l.product_id);
        if (stock && p && ["confirmee", "prete", "livree"].includes(l.status)) p.stock += l.quantity;
        noter(l, "", "", l.motif, "suppression");
        d.order_items = d.order_items.filter(x => x.id !== id);
        if (!d.order_items.some(x => x.order_id === l.order_id)) d.orders = d.orders.filter(o => o.id !== l.order_id);
        sauver();
      },
      async supprimerDemande(id) { await administrateur(); db().demandes = db().demandes.filter(x => x.id !== id); sauver(); },
      async suivi() {
        await administrateur();
        const d = db(), hier = Date.now() - 864e5;
        return d.profiles.filter(p => p.role === "vendor").map(p => {
          const l = d.order_items.filter(x => x.vendor_id === p.id), n = s => l.filter(x => x.status === s).length;
          return { vendor_id: p.id, shop_name: p.shop_name, active: p.active, total: l.length, livrees: n("livree"), refusees: n("refusee"), annulees: n("annulee"),
            en_retard: l.filter(x => x.status === "nouvelle" && new Date(d.orders.find(o => o.id === x.order_id).created_at) < hier).length };
        });
      },
      async historique() { await administrateur(); return copie((db().historique || []).slice(0, 100)); },
      async statut(id, s, motif) {
        mienne(id);
        if (["refusee", "annulee"].includes(s) && String(motif || "").trim().length < 5) throw new Error("Indiquez le motif du refus ou de l'annulation");
        const l = db().order_items.find(x => x.id === id), p = db().products.find(x => x.id === l.product_id);
        const permis = { nouvelle: ["confirmee", "refusee"], confirmee: ["prete", "annulee"], prete: ["livree", "annulee"] };
        if (!(permis[l.status] || []).includes(s)) throw new Error("Changement de statut impossible");
        if (s === "confirmee") {
          if (!p || p.stock < l.quantity) throw new Error("Stock insuffisant : mettez à jour le stock du produit");
          p.stock -= l.quantity;
        } else if (s === "annulee") {
          if (l.payment_status === "paye") throw new Error("Article marqué payé : annulez d'abord le paiement");
          if (p) p.stock += l.quantity;
        }
        noter(l, s, l.payment_status || "non_paye", motif);
        l.status = s; l.motif = ["refusee", "annulee"].includes(s) ? motif.trim() : "";
        if (s === "livree") {
          l.delivered_at = new Date().toISOString();
          l.commission = !window.GRATUIT && db().profiles.find(x => x.id === l.vendor_id).role === "vendor" ? Math.round(l.unit_price * l.quantity * C.COMMISSION / 100) : 0;
        } else l.commission = 0;
        sauver();
      },
      async demanderVendeur(v) {
        if (v["bot-field"]) return;
        const d = db(), email = v.email.trim().toLowerCase();
        const recentes = d.demandes.filter(x => x.phone === v.telephone && Date.now() - new Date(x.created_at) < 18e5);
        if (recentes.length >= 3) throw new Error("Vous avez fait 3 demandes. Veuillez patienter 30 minutes avant de réessayer.");
        if (d.demandes.some(x => x.email === email && x.status === "en_attente")) return;
        d.demandes.unshift({ id: ++d.seq, full_name: v.nom, email, phone: v.telephone, city: v.ville, country: v.pays || "SN", region: v.region || "", district: v.quartier || "", shop_name: v.boutique, category: v.categorie,
          products: v.produits, experience: v.experience, delivery: v.livraison, status: "en_attente", refusal_reason: "", created_at: new Date().toISOString() });
        sauver();
      },
      demandes: async () => copie(db().demandes),
      async decider(id, action, motif) {
        const d = db(), a = d.demandes.find(x => x.id === id);
        if (!a || a.status !== "en_attente") throw new Error("Cette demande a déjà été traitée");
        if (action === "accepter") {
          const p = d.profiles.find(x => x.email === a.email);
          if (p?.role === "admin") throw new Error("Cet e-mail appartient à un administrateur");
          if (p) p.active = true;
          else d.profiles.push({ id: "v" + (++d.seq), email: a.email, shop_name: a.shop_name, phone: a.phone, role: "vendor", active: true, country: a.country || "SN", region: a.region || "", city: a.city || "" });
        }
        a.status = action === "accepter" ? "acceptee" : "refusee"; a.refusal_reason = motif || ""; a.decided_at = new Date().toISOString();
        sauver(); return { ok: true, demo: true };
      },
      async relancer() { throw new Error("Disponible après la connexion à Supabase"); },
      async activer() { throw new Error("Disponible après la connexion à Supabase"); },
      async signaler(id, motif) { db().signalements.unshift({ id: ++db().seq, product_id: id, reason: motif, handled: false, created_at: new Date().toISOString() }); sauver(); },
      signalements: async () => copie(db().signalements.filter(s => !s.handled && db().products.some(p => p.id === s.product_id))),
      async classer(id) { db().signalements.find(s => s.id === id).handled = true; sauver(); },
      async moderer(id, bloquer, motif) {
        Object.assign(db().products.find(p => p.id === id), bloquer ? { blocked: true, blocked_reason: motif, published: false } : { blocked: false, blocked_reason: "" }); sauver();
      },
      async paiement(id, paye) {
        const l = mienne(id);
        if (!["confirmee", "prete", "livree"].includes(l.status)) throw new Error("Confirmez d'abord la commande");
        noter(l, l.status, paye ? "paye" : "non_paye", l.motif);
        l.payment_status = paye ? "paye" : "non_paye"; sauver();
      },
      async payerCommissions(ids) { db().order_items.filter(l => ids.includes(l.id) && !l.commission_paid_at).forEach(l => { l.commission_paid_at = new Date().toISOString(); }); sauver(); },
      vendeurs: async () => copie(db().profiles),
      async ajouterVendeur(v) {
        const email = v.email.trim().toLowerCase();
        if (db().profiles.some(p => p.email === email)) throw new Error("Ce compte est déjà enregistré");
        db().profiles.push({ id: "v" + (++db().seq), email, shop_name: v.boutique, phone: v.tel, role: "vendor", active: true }); sauver();
      },
      async activerVendeur(id, a) { db().profiles.find(p => p.id === id).active = a; sauver(); },
      async enregistrerCategorie(c, id) {
        const d = db();
        if (d.categories.some(x => x.id !== id && x.name.toLowerCase() === c.name.toLowerCase())) throw new Error("Ce nom existe déjà");
        if (id) Object.assign(d.categories.find(x => x.id === id), c); else d.categories.push(Object.assign({ id: ++d.seq }, c));
        sauver();
      },
      async supprimerCategorie(id) {
        if (db().products.some(p => p.category_id === id)) throw new Error("Impossible : des produits utilisent encore cette catégorie");
        db().categories = db().categories.filter(c => c.id !== id); sauver();
      }
    };
  }

  /* Période de lancement sans commission (heure de Dakar = UTC). */
  const debut = C.DEBUT_COMMISSION ? new Date(C.DEBUT_COMMISSION + "T00:00:00Z") : null;
  const jour = d => d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).replace(/^1 /, "1er ");
  window.GRATUIT = debut && Date.now() < debut ? { fin: jour(new Date(debut - 864e5)), debut: jour(debut) } : null;

  window.controlerProduit = controlerProduit;
  try { window.DB = DEMO ? demonstration() : production(); }
  catch (e) {
    // configuration invalide : on l'affiche au lieu de laisser une page blanche
    window.DB = new Proxy({}, { get: () => async () => { throw e; } });
  }
  /* Clé du lien d'une boutique : nom sans accent + 4 caractères de l'identifiant (ex. cocotima-91e1). */
  window.cleBoutique = (id, nom) => String(nom || "boutique").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) + "-" + String(id).replace(/[^a-z0-9]/gi, "").slice(0, 4).toLowerCase();
  window.DEMO = DEMO;
})();
