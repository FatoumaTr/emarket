// Fonction serveur EMarket : demandes vendeurs, décisions de l'administrateur et e-mails.
// La clé secrète reste ICI (fournie par Supabase), jamais dans le site.
// Secrets à ajouter : BREVO_API_KEY, MAIL_FROM, ADMIN_EMAIL, SITE_URL
// Réglage : désactiver « Verify JWT » (la fonction vérifie elle-même l'administrateur).

type Env = (nom: string) => string | undefined;
type Deps = { db: any; env: Env; envoyer?: typeof fetch };

class Refus extends Error {
  statut: number;
  constructor(message: string, statut = 400) { super(message); this.statut = statut; }
}

const ligne = (v: unknown, max = 100) => String(v ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);

export async function traiter(req: Request, { db, env, envoyer = fetch }: Deps): Promise<Response> {
  const site = (env("SITE_URL") ?? "").replace(/\/+$/, "");
  let origine = "null";
  try { if (site) origine = new URL(site).origin; } catch { console.error("SITE_URL invalide"); }
  const entetes = {
    "Access-Control-Allow-Origin": origine,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-region",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
    "Vary": "Origin",
  };
  const repondre = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: entetes });
  if (req.method === "OPTIONS") return new Response("ok", { headers: entetes });

  async function courriel(to: string, sujet: string, texte: string): Promise<boolean> {
    const cle = env("BREVO_API_KEY"), de = env("MAIL_FROM");
    if (!cle || !de || !to) { console.error("E-mail non configuré"); return false; }
    try {
      const r = await envoyer("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": cle, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ sender: { email: de, name: "EMarket" }, to: [{ email: to }], subject: sujet, textContent: texte }),
      });
      if (!r.ok) console.error("Brevo", r.status, await r.text());
      return r.ok;
    } catch (e) { console.error(e); return false; }
  }
  const verifier = <T>({ data, error }: { data: T; error: any }): T => {
    if (error) {
      // seuls les messages métier écrits en base (code P0001) sont renvoyés à l'écran
      if (error.code === "P0001") throw new Refus(error.message);
      console.error(error); throw new Refus("Opération impossible pour le moment", 500);
    }
    return data;
  };

  async function administrateur(): Promise<string> {
    const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!jeton) throw new Refus("Connexion requise", 401);
    const { data, error } = await db.auth.getUser(jeton);
    if (error || !data?.user) throw new Refus("Connexion requise", 401);
    const p: any = verifier(await db.from("profiles").select("role, active").eq("id", data.user.id).maybeSingle());
    if (!p || p.role !== "admin" || !p.active) throw new Refus("Action non autorisée", 403);
    return data.user.id;
  }

  const sha256 = async (t: string) =>
    [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const cleAleatoire = () => {
    const a = new Uint8Array(32); crypto.getRandomValues(a);
    return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };

  /* Crée le compte (ou reprend l'existant) et fabrique un lien personnel : valable jusqu'au premier clic.
     Un nouveau lien remplace les anciens liens non utilisés. Seul l'empreinte (SHA-256) du lien est gardée en base. */
  async function lienAcces(email: string) {
    let r = await db.auth.admin.generateLink({ type: "invite", email }); // crée le compte (aucun e-mail Supabase)
    if (r.error) r = await db.auth.admin.generateLink({ type: "recovery", email });
    if (r.error || !r.data?.user?.id) { console.error(r.error); throw new Refus("Impossible de créer le compte", 500); }
    const id = r.data.user.id as string;
    verifier(await db.from("access_links").delete().eq("user_id", id).is("used_at", null));
    const cle = cleAleatoire();
    verifier(await db.from("access_links").insert({ token_hash: await sha256(cle), user_id: id }));
    return { id, lien: `${site}/#/activer?cle=${cle}` };
  }
  const texteAcces = (boutique: string, lien: string) =>
    `Bonjour,\n\nVotre compte vendeur « ${boutique} » sur EMarket est prêt.\nChoisissez votre mot de passe avec ce lien personnel (il ne sert qu'une fois : ouvrez-le quand vous voulez) :\n${lien}\n\nEnsuite, connectez-vous dans « Espace vendeur » avec cette adresse e-mail.\nSi le lien ne marche plus, demandez-en un nouveau à la boutique.\n\nEMarket`;

  try {
    if (req.method !== "POST") throw new Refus("Méthode non autorisée", 405);
    const brutRecu = await req.text();
    if (brutRecu.length > 6000) throw new Refus("Demande trop longue", 413);
    let d: any;
    try { d = JSON.parse(brutRecu); } catch { throw new Refus("Demande illisible"); }

    if (d.action === "demander") {
      if (d["bot-field"]) return repondre({ ok: true }); // robot
      const id = Number(verifier(await db.rpc("submit_application", { p: d })));
      if (id) {
        const texte = [
          "Nouvelle demande vendeur sur EMarket", "",
          `Nom : ${ligne(d.nom, 80)}`, `E-mail : ${ligne(d.email, 120)}`, `Téléphone : ${ligne(d.telephone, 20)}`, `Pays : ${ligne(d.pays || "SN", 3)}`, `Région : ${ligne(d.region, 60)}`, `Ville : ${ligne(d.ville, 80)}`, `Quartier : ${ligne(d.quartier, 80)}`,
          `Boutique : ${ligne(d.boutique, 60)}`, `Catégories : ${ligne(d.categorie, 500)}`, `Produits : ${ligne(d.produits, 800)}`,
          `Vend aujourd'hui : ${ligne(d.experience, 60)}`, `Livraison : ${ligne(d.livraison, 200)}`, "Règles acceptées : oui", "",
          site ? `Accepter ou refuser : ${site}/#/espace/demandes` : "Ouvrez votre espace administrateur, rubrique Demandes.",
        ].join("\n");
        if (await courriel(env("ADMIN_EMAIL") ?? "", `Demande vendeur : ${ligne(d.boutique, 60)}`, texte)) {
          verifier(await db.from("vendor_applications").update({ admin_notified: true }).eq("id", id));
        }
      }
      return repondre({ ok: true });
    }

    if (d.action === "activer") { // appelé par le vendeur lui-même, sans connexion : le lien secret fait foi
      const cle = ligne(d.cle, 100), mdp = String(d.mdp ?? "");
      if (!/^[A-Za-z0-9_-]{20,64}$/.test(cle)) throw new Refus("Lien invalide : demandez-en un nouveau à la boutique");
      if (mdp.length < 10 || mdp.length > 72) throw new Refus("Le mot de passe doit contenir entre 10 et 72 caractères");
      const h = await sha256(cle);
      // on « consomme » le lien d'abord, en une seule opération : deux clics en même temps ne passent pas tous les deux
      const pris: any = verifier(await db.from("access_links").update({ used_at: new Date().toISOString() }).eq("token_hash", h).is("used_at", null).select("user_id"));
      if (!pris?.length) throw new Refus("Lien déjà utilisé ou invalide : demandez-en un nouveau à la boutique");
      const rendre = async () => { await db.from("access_links").update({ used_at: null }).eq("token_hash", h); };
      const uid = pris[0].user_id as string;
      const p: any = verifier(await db.from("profiles").select("email, role, active").eq("id", uid).maybeSingle());
      if (!p || p.role !== "vendor" || !p.active) { await rendre(); throw new Refus("Ce compte n'est pas actif : contactez la boutique", 403); }
      const r = await db.auth.admin.updateUserById(uid, { password: mdp, email_confirm: true });
      if (r.error) {
        await rendre(); console.error(r.error);
        if (r.error.status === 422 || /password/i.test(String(r.error.code ?? r.error.message))) throw new Refus("Mot de passe refusé : choisissez-en un plus solide");
        throw new Refus("Impossible d'enregistrer le mot de passe", 500);
      }
      return repondre({ ok: true, email: p.email });
    }

    if (d.action === "oubli") { // « mot de passe oublié » d'un vendeur : réponse toujours identique (on ne révèle pas qui est vendeur)
      const reponse = () => repondre({ ok: true });
      const email = ligne(d.email, 120).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !site) return reponse();
      const p: any = verifier(await db.from("profiles").select("id, email, shop_name, role, active").ilike("email", email.replace(/[\\%_]/g, (m) => "\\" + m)).maybeSingle());
      if (!p || p.role !== "vendor" || !p.active) return reponse();
      // au plus un lien toutes les 2 minutes par vendeur : pas d'inondation de sa boîte mail
      const recent: any = verifier(await db.from("access_links").select("created_at").eq("user_id", p.id).gt("created_at", new Date(Date.now() - 120000).toISOString()).limit(1));
      if (recent?.length) return reponse();
      const { lien } = await lienAcces(p.email);
      await courriel(p.email, "Votre nouveau mot de passe EMarket", texteAcces(p.shop_name, lien).replace("est prêt.", "est prêt (vous avez demandé un nouveau mot de passe)."));
      return reponse();
    }

    const admin = await administrateur();

    if (d.action === "accepter" || d.action === "refuser") {
      const id = Number(d.id);
      if (!Number.isInteger(id) || id < 1) throw new Refus("Demande inconnue");
      const a: any = verifier(await db.from("vendor_applications").select("*").eq("id", id).maybeSingle());
      if (!a || a.status !== "en_attente") throw new Refus("Cette demande a déjà été traitée");
      let envoye: boolean, lien = "";
      if (d.action === "accepter") {
        if (!site) throw new Refus("Ajoutez le secret SITE_URL à la fonction", 500);
        const existant: any = verifier(await db.from("profiles").select("role").eq("email", a.email).maybeSingle());
        if (existant?.role === "admin") throw new Refus("Cet e-mail appartient à un administrateur");
        const acces = await lienAcces(a.email);
        verifier(await db.rpc("accept_application", { p_id: id, p_user: acces.id, p_admin: admin }));
        lien = acces.lien;
        envoye = await courriel(a.email, "Votre demande EMarket est acceptée", texteAcces(a.shop_name, lien));
      } else {
        const motif = ligne(d.motif, 300);
        verifier(await db.rpc("refuse_application", { p_id: id, p_admin: admin, p_reason: motif }));
        envoye = await courriel(a.email, "Votre demande vendeur EMarket",
          `Bonjour,\n\nAprès étude, votre demande pour la boutique « ${a.shop_name} » n'a pas été retenue.${motif ? `\nMotif : ${motif}` : ""}\n\nMerci de votre intérêt.\n\nEMarket`);
      }
      if (envoye) verifier(await db.from("vendor_applications").update({ candidate_notified: true }).eq("id", id));
      // le lien n'est rendu à l'administrateur que si l'e-mail n'a pas pu partir
      return repondre({ ok: true, envoye, lien: envoye ? "" : lien });
    }

    if (d.action === "relancer") {
      const p: any = verifier(await db.from("profiles").select("email, shop_name, role, active").eq("id", String(d.vendeur ?? "")).maybeSingle());
      if (!p || p.role !== "vendor" || !p.active) throw new Refus("Vendeur introuvable ou désactivé");
      if (!site) throw new Refus("Ajoutez le secret SITE_URL à la fonction", 500);
      const { lien } = await lienAcces(p.email);
      // canal « lien » : aucun e-mail. Le lien est rendu à l'administrateur, qui l'envoie lui-même (WhatsApp, SMS)
      if (d.canal === "lien") return repondre({ ok: true, envoye: false, lien });
      const envoye = await courriel(p.email, "Votre accès vendeur EMarket", texteAcces(p.shop_name, lien));
      return repondre({ ok: true, envoye, lien: envoye ? "" : lien });
    }

    throw new Refus("Action inconnue");
  } catch (e) {
    if (e instanceof Refus) return repondre({ erreur: e.message }, e.statut);
    console.error(e);
    return repondre({ erreur: "Erreur du serveur" }, 500);
  }
}

const D = (globalThis as any).Deno;
if (D) {
  const { createClient } = await import("npm:@supabase/supabase-js@2");
  const secrete = JSON.parse(D.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? D.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const db = createClient(D.env.get("SUPABASE_URL"), secrete, { auth: { persistSession: false, autoRefreshToken: false } });
  D.serve((req: Request) => traiter(req, { db, env: (n) => D.env.get(n) }));
}
