/* Empêche un autre site d'afficher la boutique dans un cadre piégé. */
if (window.top !== window.self) {
  document.documentElement.style.display = "none";
  try { window.top.location.replace(window.location.href); } catch (e) { /* cadre bloqué : la page reste vide */ }
}
