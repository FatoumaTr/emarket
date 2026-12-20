/* Application installable : seuls les fichiers de l'application sont gardés hors ligne.
   Les données (produits, commandes, connexion) ne sont jamais mises en cache. */
const CACHE = "emarket-v49";
const FICHIERS = ["./", "index.html", "manifest.webmanifest", "css/style.css", "css/premium.css", "js/app.js", "js/config.js", "js/pays.js", "js/data.js", "js/garde.js", "js/espace.js", "js/installer.js", "js/vendor/supabase.js", "img/app-192.png", "img/app-512.png", "img/apple.png", "img/cat-accessoires.svg", "img/cat-alimentation.svg", "img/cat-autre.svg", "img/cat-beaute.svg", "img/cat-cosmetiques.svg", "img/cat-electronique.svg", "img/cat-enfants.svg", "img/cat-maison.svg", "img/cat-mode-femme.svg", "img/cat-mode-homme.svg", "img/icone.png", "img/logo-complet.png", "img/logo-horizontal.png", "img/masque-192.png", "img/masque-512.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(n => Promise.all(n.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  // le réseau d'abord (toujours la dernière version), le cache si la connexion manque
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copie = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copie))); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || Response.error())));
});

/* Notifications push : seulement la référence de la commande, jamais de donnée personnelle.
   Une notification par commande (étiquette « cmd-REF ») : la nouvelle étape remplace l'ancienne. */
const lien = u => typeof u === "string" && /^#\/[A-Za-z0-9/_?=&.-]{0,120}$/.test(u) ? u : "#/espace/commandes";
self.addEventListener("push", e => {
  let d = {}; try { d = e.data.json(); } catch (x) { /* message vide */ }
  const tag = typeof d.tag === "string" && /^[A-Za-z0-9-]{1,40}$/.test(d.tag) ? d.tag : "commande";
  e.waitUntil(self.registration.showNotification(String(d.titre || "EMarket").slice(0, 80), {
    body: String(d.texte || "Ouvrez EMarket").slice(0, 200), icon: "img/app-192.png", badge: "img/app-192.png",
    tag, renotify: true, data: { url: lien(d.url) } }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL("./" + lien(e.notification.data && e.notification.data.url), self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(l => {
    const c = l.find(x => x.url.startsWith(self.registration.scope));
    return c ? c.focus().then(() => c.navigate(url).catch(() => {})) : self.clients.openWindow(url);
  }));
});
