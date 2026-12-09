/* Installation de l'application sur le téléphone ou l'ordinateur. */
(function () {
  "use strict";
  const { actions, dire, poser, html, $ } = window.UI;
  let invitation = null;
  const web = /^https?:$/.test(location.protocol) && !window.APERCU;

  if (window.matchMedia("(display-mode: standalone)").matches) document.body.classList.add("installee");
  if (web) {
    const lien = document.createElement("link");
    lien.rel = "manifest"; lien.href = "manifest.webmanifest"; document.head.append(lien);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(e => console.error(e));
  }
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); invitation = e; });
  window.addEventListener("appinstalled", () => { document.body.classList.add("installee"); dire("Application installée"); });

  const ua = navigator.userAgent || "";
  const android = /Android/i.test(ua);
  const ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  /* Navigateurs intégrés (TikTok, WhatsApp, Facebook…) : ils ne savent pas installer une application. */
  const dansAppli = /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|Bytedance|WhatsApp|Snapchat|Line\/|Telegram|; wv\)/i.test(ua);
  const chrome = /Chrome\//.test(ua) && !dansAppli && !/OPR\/|OPT\/|Opera|UCBrowser|Phoenix|PHX\/|HeyTap|Vivo|Miui|SamsungBrowser|EdgA|Firefox|DuckDuck/i.test(ua);

  actions.installer = async () => {
    if (document.body.classList.contains("installee")) { dire("L'application est déjà installée"); return; }
    if (invitation) { const i = invitation; invitation = null; await i.prompt(); return; }
    const d = $("#fenetre");
    document.body.append($("#message"));
    const adresse = location.origin + location.pathname;
    const intent = "intent://" + location.host + location.pathname + "#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=" + encodeURIComponent(adresse) + ";end";
    let corps;
    if (!web) corps = html`<p>Le téléchargement sera disponible quand la boutique sera mise en ligne avec une adresse commençant par https.</p>`;
    else if (android && !chrome) corps = html`<p>${dansAppli ? "Vous êtes dans le navigateur d'une autre application (TikTok, WhatsApp…). Il ne peut pas installer EMarket." : "Ce navigateur ne peut pas installer EMarket en un clic."}</p>
      <p><b>Le plus simple :</b> ouvrez EMarket dans Chrome, puis touchez de nouveau « Télécharger l'application ».</p>
      <div class="boutons"><a class="bouton" href="${intent}">Ouvrir dans Chrome</a></div>
      <div class="formulaire"><label>Ou copiez ce lien et collez-le dans Chrome<input id="copie-appli" readonly value="${adresse}"></label></div>
      <div class="boutons"><button type="button" class="bouton clair" data-action="copier" data-cible="copie-appli">Copier le lien</button></div>
      <p><small>Vous pouvez aussi ouvrir le menu ⋮ de ce navigateur et choisir « Ajouter à l'écran d'accueil ».</small></p>`;
    else if (android) corps = html`<p>Ouvrez le menu <b>⋮</b> (en haut à droite) puis touchez <b>« Installer l'application »</b> ou <b>« Ajouter à l'écran d'accueil »</b>.</p>
      <p><small>Si vous ne voyez pas ces mots, visitez quelques pages du site puis réessayez.</small></p>`;
    else if (ios) corps = html`<p>${dansAppli ? "Ouvrez d'abord EMarket dans Safari (menu ⋯ puis « Ouvrir dans Safari »)." : "Sur iPhone, l'installation se fait avec Safari."}</p>
      <p>Touchez le bouton <b>Partager</b> (le carré avec une flèche), puis <b>« Sur l'écran d'accueil »</b>.</p>`;
    else corps = html`<p>Dans la barre d'adresse de votre navigateur, cliquez sur l'icône d'installation, ou ouvrez le menu puis « Installer EMarket ».</p>`;
    poser(d, html`<div class="titre"><h2>Télécharger l'application</h2><button type="button" class="fermer" data-action="fermer" aria-label="Fermer">×</button></div>${corps}`);
    d.showModal();
  };
})();
