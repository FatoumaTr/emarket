// Fonction serveur EMarket : envoie les notifications push.
//  - aux vendeurs et à l'administratrice : nouvelle commande, demande de vendeur, changement de nom ;
//  - au client : chaque étape de sa commande et le paiement (type « client »).
// Appelée uniquement par la base de données (en-tête secret). Les notifications ne contiennent
// que la référence de la commande : jamais de nom, de téléphone, d'adresse ni de produit.
// Secrets à ajouter : NOTIF_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (ex. mailto:vous@exemple.com)
// Réglage : désactiver « Verify JWT » (le secret NOTIF_SECRET protège la fonction).

type Env = (nom: string) => string | undefined;
type Abonne = { id: number; user_id: string; endpoint: string; p256dh: string; auth: string };
type Deps = { db: any; env: Env; pousser: (a: Abonne, charge: string) => Promise<void> };

type AbonneClient = { id: number; endpoint: string; p256dh: string; auth: string };

// Messages au client, tels que validés (référence seulement, rien de visible sur l'écran verrouillé).
export const MESSAGES: Record<string, string> = {
  confirmee: "Votre commande a été confirmée par le vendeur.",
  refusee: "Désolé, votre commande a été refusée par le vendeur.",
  prete: "Votre commande est prête à être livrée.",
  livree: "Votre commande a été livrée.",
  annulee: "Votre commande a été annulée par le vendeur.",
  paye: "Votre paiement a bien été reçu. Merci !",
};
const REF = /^CMD-[A-Z0-9]{4,12}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rep = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { "Content-Type": "application/json" } });

function egal(a: string, b: string) { // comparaison à durée constante
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function traiter(req: Request, { db, env, pousser }: Deps): Promise<Response> {
  if (req.method !== "POST") return rep({ erreur: "Méthode non autorisée" }, 405);
  const secret = env("NOTIF_SECRET") ?? "";
  if (secret.length < 16 || !egal(req.headers.get("x-notif-secret") ?? "", secret)) return rep({ erreur: "Non autorisé" }, 401);
  let d: any;
  try { const t = await req.text(); if (t.length > 4000) return rep({ erreur: "Trop long" }, 413); d = JSON.parse(t); } catch { return rep({ erreur: "Illisible" }, 400); }
  if (d.type === "client") return client(d, { db, env, pousser });
  const type = d.type === "demande" || d.type === "nom" ? d.type : "commande"; // « demande » : nouveau vendeur ; « nom » : changement de nom ; ces deux-là ne concernent que l'administrateur
  const vendeurs: string[] = Array.isArray(d.vendeurs) ? [...new Set<string>(d.vendeurs.filter((v: unknown) => typeof v === "string" && UUID.test(v)))].slice(0, 50) : [];

  try {
    const a = await db.from("profiles").select("id").eq("role", "admin").eq("active", true);
    if (a.error) throw a.error;
    const admins: string[] = (a.data ?? []).map((x: any) => x.id);
    const v = type === "commande" && vendeurs.length ? await db.from("profiles").select("id").eq("role", "vendor").eq("active", true).in("id", vendeurs) : { data: [], error: null };
    if (v.error) throw v.error;
    const vendeursActifs = new Set<string>((v.data ?? []).map((x: any) => x.id));
    const cibles = [...new Set([...vendeursActifs, ...admins])];
    if (!cibles.length) return rep({ ok: true, envoyes: 0 });
    // référence et nombre d'articles par vendeur, pour un message précis (sans nom de produit)
    let ref = ""; const nb = new Map<string, number>();
    const idCommande = Number(d.commande);
    if (type === "commande" && Number.isSafeInteger(idCommande) && idCommande > 0) {
      const o = await db.from("orders").select("reference").eq("id", idCommande).maybeSingle();
      if (!o.error && REF.test(o.data?.reference ?? "")) ref = o.data.reference;
      const l = await db.from("order_items").select("vendor_id").eq("order_id", idCommande);
      for (const x of (l.error ? [] : l.data ?? [])) nb.set(x.vendor_id, (nb.get(x.vendor_id) ?? 0) + 1);
    }
    const s = await db.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").in("user_id", cibles);
    if (s.error) throw s.error;
    let envoyes = 0; const morts: number[] = [];
    await Promise.all((s.data ?? []).map(async (ab: Abonne) => {
      const pourVendeur = vendeursActifs.has(ab.user_id);
      const charge = JSON.stringify(type === "demande" ? { titre: "Nouvelle demande de vendeur", texte: "Une personne veut devenir vendeur sur EMarket." }
        : type === "nom" ? { titre: "Changement de nom", texte: "Un vendeur demande à changer le nom de sa boutique." }
        : pourVendeur
        ? { titre: "Nouvelle commande 🛍️", texte: ref ? `Commande ${ref} · ${articles(nb.get(ab.user_id))} à traiter.` : "Vous avez une commande à traiter sur EMarket.",
            url: ref ? `#/espace/commandes?cmd=${ref}` : "#/espace/commandes", tag: ref ? `cmd-${ref}` : "commande" }
        : { titre: "Nouvelle commande 🛍️", texte: ref ? `Commande ${ref} reçue sur EMarket.` : "Une commande vient d'arriver sur EMarket.", url: "#/espace/commandes" });
      try { await pousser(ab, charge); envoyes++; }
      catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) morts.push(ab.id); else console.error("push", e?.statusCode ?? e?.message); }
    }));
    if (morts.length) await db.from("push_subscriptions").delete().in("id", morts); // appareils désinscrits : on les oublie
    return rep({ ok: true, envoyes });
  } catch (e) { console.error(e); return rep({ erreur: "Erreur du serveur" }, 500); }
}

const articles = (n = 0) => n > 1 ? `${n} articles` : "1 article";

// ---------- Notifications au client ----------
// La base écrit d'abord l'événement dans notif_journal (une seule fois par commande, vendeur et étape),
// puis appelle cette fonction avec son numéro. On « réserve » la ligne avant d'envoyer : deux appels
// simultanés ne peuvent donc pas envoyer deux fois la même notification.
async function client(d: any, { db, pousser }: Deps): Promise<Response> {
  const id = Number(d.journal);
  if (!Number.isSafeInteger(id) || id <= 0) return rep({ erreur: "Illisible" }, 400);
  try {
    let envoyes = await envoyerEvenement(db, pousser, id);
    // rattrapage : événements restés en attente (panne réseau…), 3 essais au plus
    // (seulement les dernières 24 h : une vieille étape n'a plus de sens pour le client)
    const avant = new Date(Date.now() - 2 * 60 * 1000).toISOString(), hier = new Date(Date.now() - 864e5).toISOString();
    const r = await db.from("notif_journal").select("id").is("envoye_at", null).lt("tentatives", 3).lt("created_at", avant).gt("created_at", hier).neq("id", id).order("id").limit(10);
    for (const x of (r.error ? [] : r.data ?? [])) envoyes += await envoyerEvenement(db, pousser, x.id);
    return rep({ ok: true, envoyes });
  } catch (e) { console.error(e); return rep({ erreur: "Erreur du serveur" }, 500); }
}

async function envoyerEvenement(db: any, pousser: Deps["pousser"], id: number): Promise<number> {
  const j = await db.from("notif_journal").select("id, order_id, evenement, tentatives, envoye_at").eq("id", id).maybeSingle();
  if (j.error) throw j.error;
  const ev = j.data;
  if (!ev || ev.envoye_at || ev.tentatives >= 3 || !MESSAGES[ev.evenement]) return 0;
  // réservation : seul l'appel qui réussit cette mise à jour envoie
  const pris = await db.from("notif_journal").update({ tentatives: ev.tentatives + 1 })
    .eq("id", id).is("envoye_at", null).eq("tentatives", ev.tentatives).select("id");
  if (pris.error) throw pris.error;
  if (!pris.data?.length) return 0;
  const o = await db.from("orders").select("reference").eq("id", ev.order_id).maybeSingle();
  if (o.error) throw o.error;
  const ref = o.data?.reference ?? "";
  if (!REF.test(ref)) { await db.from("notif_journal").update({ envoye_at: new Date().toISOString() }).eq("id", id); return 0; }
  const s = await db.from("push_suivi").select("id, endpoint, p256dh, auth").eq("order_id", ev.order_id);
  if (s.error) throw s.error;
  const charge = JSON.stringify({ titre: `Commande ${ref}`, texte: MESSAGES[ev.evenement], url: `#/suivi?ref=${ref}`, tag: `cmd-${ref}` });
  let envoyes = 0, echecs = 0; const morts: number[] = [];
  await Promise.all((s.data ?? []).map(async (ab: AbonneClient) => {
    try { await pousser(ab as Abonne, charge); envoyes++; }
    catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) morts.push(ab.id); else { echecs++; console.error("push client", e?.statusCode ?? e?.message); } }
  }));
  if (morts.length) await db.from("push_suivi").delete().in("id", morts);
  // envoyé, ou rien à faire (appareils tous désinscrits) ; sinon on retentera plus tard
  if (envoyes > 0 || echecs === 0) {
    const fin = await db.from("notif_journal").update({ envoye_at: new Date().toISOString() }).eq("id", id);
    if (fin.error) console.error("journal", fin.error.message);
  }
  return envoyes;
}

const D = (globalThis as any).Deno;
if (D) {
  const { createClient } = await import("npm:@supabase/supabase-js@2");
  const webpush = (await import("npm:web-push@3.6.7")).default;
  const secrete = JSON.parse(D.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? D.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const db = createClient(D.env.get("SUPABASE_URL"), secrete, { auth: { persistSession: false, autoRefreshToken: false } });
  webpush.setVapidDetails(D.env.get("VAPID_SUBJECT") ?? "mailto:contact@example.com", D.env.get("VAPID_PUBLIC_KEY") ?? "", D.env.get("VAPID_PRIVATE_KEY") ?? "");
  const pousser = (a: Abonne, charge: string) =>
    webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, charge, { TTL: 86400, urgency: "high" });
  D.serve((req: Request) => traiter(req, { db, env: (n: string) => D.env.get(n), pousser }));
}
