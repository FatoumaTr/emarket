/* Accès aux données : Supabase en production, navigateur en démonstration. */
(function () {
  "use strict";
  const C = window.CONFIG;
  const DEMO = !C.SUPABASE_URL;

  function production() {
    const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, {
      auth: { storage: window.sessionStorage }   // déconnexion à la fermeture de l'onglet
    });
    const ok = ({ data, error }) => { if (error) throw new Error(traduire(error.message)); return data; };
    const traduire = m => /Invalid login/i.test(m) ? "E-mail ou mot de passe incorrect"
      : /row-level security|permission denied/i.test(m) ? "Action non autorisée"
      : /foreign key/i.test(m) ? "Impossible : des produits utilisent encore cette catégorie"
      : /duplicate key/i.test(m) ? "Ce nom existe déjà" : m;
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
      catalogue: async () => ok(await sb.from("products").select("*").eq("published", true).order("created_at", { ascending: false })),
      commander: async c => ok(await sb.rpc("place_order", { p_name: c.nom, p_phone: c.tel, p_address: c.adresse, p_note: c.note, p_items: c.articles })),
      suivre: async (ref, tel) => ok(await sb.rpc("track_order", { p_ref: ref, p_phone: tel })),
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
      statut: async (id, s) => { ok(await sb.rpc("set_item_status", { p_item: id, p_status: s })); },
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
    const CLE = "boutique-demo-v2";
    let memoire = null, session = null;
    try { session = sessionStorage.getItem(CLE); } catch (e) { /* stockage indisponible */ }

    function depart() {
      const cats = [["Mode femme","mode-femme"],["Mode homme","mode-homme"],["Beauté & soins","beaute"],["Cosmétiques","cosmetiques"],["Maison & cuisine","maison"],
        ["Électronique","electronique"],["Alimentation","alimentation"],["Enfants","enfants"],["Accessoires","accessoires"]]
        .map((c, i) => ({ id: i + 1, name: c[0], image: "img/cat-" + c[1] + ".svg", position: i + 1 }));
      const profils = [
        { id: "a", email: "admin@demo.sn", shop_name: "Boutique principale", phone: "", role: "admin", active: true },
        { id: "v1", email: "awa@demo.sn", shop_name: "Atelier Awa", phone: "", role: "vendor", active: true },
        { id: "v2", email: "moussa@demo.sn", shop_name: "Moussa Tech", phone: "", role: "vendor", active: true }];
      const P = [["Robe longue fleurie",1,15000,18000,8,"v1"],["Chemise en coton",2,9500,null,12,"v1"],["Huile capillaire naturelle",3,3500,null,25,"a"],
        ["Marmite 5 litres",5,12000,14500,4,"a"],["Casque sans fil",6,17500,22000,6,"v2"],["Miel local 500 g",7,4000,null,0,"a"],
        ["Jeu de cubes",8,5500,null,10,"v1"],["Sac à main en simili cuir",9,13000,null,3,"v1"],["Rouge à lèvres mat",4,3000,null,15,"v1"]];
      return {
        categories: cats, profiles: profils, seq: 100,
        products: P.map((p, i) => ({ id: i + 1, name: p[0], category_id: p[1], price: p[2], old_price: p[3], stock: p[4], vendor_id: p[5],
          image: cats[p[1] - 1].image, published: true, created_at: new Date(Date.now() - i * 864e5).toISOString(),
          description: "Article de démonstration. Remplacez-le par votre propre produit, avec votre photo et votre description." })),
        orders: [], order_items: []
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
    const actifs = () => new Set(db().profiles.filter(p => p.active).map(p => p.id));
    return {
      moi,
      categories: async () => copie(db().categories).sort((a, b) => a.position - b.position),
      boutiques: async () => db().profiles.filter(p => p.active).map(p => ({ id: p.id, shop_name: p.shop_name })),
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
        choisis.forEach(([p, q]) => d.order_items.push({ id: ++d.seq, order_id: id, product_id: p.id, vendor_id: p.vendor_id, product_name: p.name, unit_price: p.price, quantity: q, status: "nouvelle" }));
        sauver(); return ref;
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
        if (id) Object.assign(d.products.find(p => p.id === id), prod);
        else d.products.unshift(Object.assign({ id: ++d.seq, created_at: new Date().toISOString() }, prod));
        sauver();
      },
      async supprimerProduit(id) {
        if (db().order_items.some(l => l.product_id === id && (l.status === "nouvelle" || l.status === "confirmee")))
          throw new Error("Ce produit a une commande en cours : masquez-le au lieu de le supprimer");
        db().products = db().products.filter(p => p.id !== id); sauver(); },
      envoyerPhoto: blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); }),
      lignes: async m => copie(db().order_items.filter(l => m.role === "admin" || l.vendor_id === m.id)
        .map(l => Object.assign({}, l, { orders: db().orders.find(o => o.id === l.order_id) })).reverse()),
      async statut(id, s) {
        const l = db().order_items.find(x => x.id === id), p = db().products.find(x => x.id === l.product_id);
        if (s === "confirmee") {
          if (!p || p.stock < l.quantity) throw new Error("Stock insuffisant : mettez à jour le stock du produit");
          p.stock -= l.quantity;
        } else if (s === "annulee" && l.status === "confirmee" && p) p.stock += l.quantity;
        l.status = s;
        if (s === "livree") {
          l.delivered_at = new Date().toISOString();
          l.commission = db().profiles.find(x => x.id === l.vendor_id).role === "vendor" ? Math.round(l.unit_price * l.quantity * C.COMMISSION / 100) : 0;
        } else l.commission = 0;
        sauver();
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

  window.DB = DEMO ? demonstration() : production();
  window.DEMO = DEMO;
})();
