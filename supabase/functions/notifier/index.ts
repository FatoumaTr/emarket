// Fonction serveur EMarket : envoie les notifications push d'une nouvelle commande.
// Appelée uniquement par la base de données (en-tête secret). Aucune donnée client n'est mise dans la notification.
// Secrets à ajouter : NOTIF_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (ex. mailto:vous@exemple.com)
// Réglage : désactiver « Verify JWT » (le secret NOTIF_SECRET protège la fonction).

type Env = (nom: string) => string | undefined;
type Abonne = { id: number; user_id: string; endpoint: string; p256dh: string; auth: string };
type Deps = { db: any; env: Env; pousser: (a: Abonne, charge: string) => Promise<void> };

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
    const s = await db.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").in("user_id", cibles);
    if (s.error) throw s.error;
    let envoyes = 0; const morts: number[] = [];
    await Promise.all((s.data ?? []).map(async (ab: Abonne) => {
      const pourVendeur = vendeursActifs.has(ab.user_id);
      const charge = JSON.stringify(type === "demande" ? { titre: "Nouvelle demande de vendeur", texte: "Une personne veut devenir vendeur sur EMarket." }
        : type === "nom" ? { titre: "Changement de nom", texte: "Un vendeur demande à changer le nom de sa boutique." }
        : pourVendeur
        ? { titre: "Nouvelle commande 🛍️", texte: "Vous avez une commande à traiter sur EMarket." }
        : { titre: "Nouvelle commande 🛍️", texte: "Une commande vient d'arriver sur EMarket." });
      try { await pousser(ab, charge); envoyes++; }
      catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) morts.push(ab.id); else console.error("push", e?.statusCode ?? e?.message); }
    }));
    if (morts.length) await db.from("push_subscriptions").delete().in("id", morts); // appareils désinscrits : on les oublie
    return rep({ ok: true, envoyes });
  } catch (e) { console.error(e); return rep({ erreur: "Erreur du serveur" }, 500); }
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
