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

  actions.installer = async () => {
    if (invitation) { const i = invitation; invitation = null; await i.prompt(); return; }
    const d = $("#fenetre");
    document.body.append($("#message"));
    poser(d, html`<div class="titre"><h2>Télécharger l'application</h2><button type="button" class="fermer" data-action="fermer" aria-label="Fermer">×</button></div>
      ${web ? html`<p><b>Sur Android (Chrome)</b><br>Ouvrez le menu ⋮ puis « Installer l'application » ou « Ajouter à l'écran d'accueil ».</p>
        <p><b>Sur iPhone (Safari)</b><br>Touchez le bouton Partager puis « Sur l'écran d'accueil ».</p>`
      : html`<p>Le téléchargement sera disponible quand la boutique sera mise en ligne avec une adresse commençant par https.</p>`}`);
    d.showModal();
  };
})();
