"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = __dirname;
const SITE = "https://emarket.africa";
const MARKER = "EMARKET-SEO-GENERATED";
const OUT_PRODUCTS = path.join(ROOT, "produits");
const OUT_SHOPS = path.join(ROOT, "boutiques");

function loadConfig(file) {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, file), "utf8"), { window });
  return window;
}

const config = loadConfig("js/config.js");
const paysConfig = loadConfig("js/pays.js").PAYS_CONFIG;
const C = config.CONFIG;

if (!C || !C.SUPABASE_URL || !C.SUPABASE_KEY) {
  throw new Error("Configuration Supabase absente ou incomplète.");
}

const pays = paysConfig.PAYS || [];
const devises = paysConfig.DEVISES || {};

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
}

function cleanText(value, max = 300) {
  return String(value ?? "").replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

function slugBoutique(id, nom) {
  return String(nom || "boutique")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 40)
    + "-" + String(id).replace(/[^a-z0-9]/gi, "").slice(0, 4).toLowerCase();
}

function paysBoutique(shop) {
  return pays.find(p => p.code === String(shop.country || "SN").toUpperCase())
    || pays.find(p => p.code === "SN")
    || { code: "SN", nom: "Sénégal", devise: "XOF" };
}

function prixProduit(value, shop) {
  const devise = paysBoutique(shop).devise;
  const montant = Number(value);
  if (!Number.isFinite(montant)) return "";
  return montant.toLocaleString("fr-FR") + " " + (devises[devise] || "F CFA");
}

function imageURL(value) {
  const raw = String(value || "").trim();
  if (!raw || raw.startsWith("data:")) return "";
  try {
    const url = new URL(raw, SITE + "/");
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function pageHTML({ title, description, canonical, image, body, jsonld }) {
  const img = image || SITE + "/img/logo-horizontal.png";
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHTML(title)}</title>
<meta name="description" content="${escapeHTML(description)}">
<link rel="canonical" href="${escapeHTML(canonical)}">
<meta name="robots" content="index,follow">
<meta property="og:type" content="website">
<meta property="og:site_name" content="EMarket">
<meta property="og:title" content="${escapeHTML(title)}">
<meta property="og:description" content="${escapeHTML(description)}">
<meta property="og:url" content="${escapeHTML(canonical)}">
<meta property="og:image" content="${escapeHTML(img)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHTML(title)}">
<meta name="twitter:description" content="${escapeHTML(description)}">
<meta name="twitter:image" content="${escapeHTML(img)}">
<link rel="icon" href="/img/icone.png">
<style>
body{font-family:Arial,sans-serif;max-width:850px;margin:40px auto;padding:0 20px;color:#222;line-height:1.6}
header,main,footer{margin-bottom:28px}img{max-width:100%;height:auto;border-radius:12px}
a{color:#155eaa} .bouton{display:inline-block;background:#161616;color:white;padding:12px 20px;border-radius:8px;text-decoration:none}
.prix{font-size:1.4rem;font-weight:bold}footer{border-top:1px solid #ddd;padding-top:18px}
</style>
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>
</head>
<body>
<header><a href="${SITE}/"><strong>EMarket</strong></a> — Toutes les boutiques, un seul endroit.</header>
<main>${body}</main>
<footer><a href="${SITE}/">Visiter EMarket</a></footer>
</body>
</html>
<!-- ${MARKER} -->`;
}

function writeGenerated(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) {
    const old = fs.readFileSync(file, "utf8");
    if (!old.includes(MARKER)) {
      throw new Error("Fichier déjà présent et non généré par ce script : " + file);
    }
  }
  fs.writeFileSync(file, content, "utf8");
}

async function supabase(table, query) {
  const base = C.SUPABASE_URL.replace(/\/+$/, "");
  const url = base + "/rest/v1/" + table + "?" + query;
  const response = await fetch(url, {
    headers: {
      apikey: C.SUPABASE_KEY,
      Authorization: "Bearer " + C.SUPABASE_KEY
    }
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error("Supabase (" + table + ") : HTTP " + response.status + " — " + detail);
  }
  return response.json();
}

async function main() {
  console.log("Récupération des boutiques et produits publiés…");

  const [shops, products] = await Promise.all([
    supabase("shops", "select=*"),
    supabase("products", "select=*&published=eq.true&order=created_at.desc")
  ]);

  if (!Array.isArray(shops) || !Array.isArray(products)) {
    throw new Error("Réponse Supabase inattendue.");
  }

  const shopsById = new Map(
    shops.filter(s => s.id != null).map(s => [String(s.id), s])
  );

  const urls = new Set([SITE + "/"]);
  let shopCount = 0;
  let productCount = 0;

  for (const shop of shops) {
    const id = String(shop.id ?? "");
    const name = cleanText(shop.shop_name, 120);
    if (!id || !name) continue;

    const slug = slugBoutique(id, name);
    const relative = "/boutiques/" + slug + "/";
    const canonical = SITE + relative;
    const country = paysBoutique(shop);
    const city = cleanText(shop.city, 80);
    const region = cleanText(shop.region, 80);
    const bio = cleanText(shop.bio, 280);
    const shopProducts = products.filter(p => String(p.vendor_id) === id);
    const logo = imageURL(shop.logo);

    const productLinks = shopProducts.map(p => {
      const productName = cleanText(p.name, 120);
      const url = SITE + "/produits/" + encodeURIComponent(String(p.id)) + "/";
      return `<li><a href="${escapeHTML(url)}">${escapeHTML(productName)}</a> — ${escapeHTML(prixProduit(p.price, shop))}</li>`;
    }).join("\n");

    const description = (bio || "Découvrez les produits de " + name)
      + " — " + country.nom + (city ? ", " + city : "") + ".";

    const body = `
<h1>${escapeHTML(name)}</h1>
${logo ? `<img src="${escapeHTML(logo)}" alt="${escapeHTML(name)}" loading="lazy">` : ""}
<p>${escapeHTML(description)}</p>
<p>Localisation : ${escapeHTML([city, region, country.nom].filter(Boolean).join(", "))}</p>
<h2>Produits de cette boutique</h2>
${productLinks ? `<ul>${productLinks}</ul>` : "<p>Les produits de cette boutique seront bientôt disponibles.</p>"}
<p><a class="bouton" href="${SITE}/#/boutique?vendeur=${encodeURIComponent(slug)}">Visiter la boutique</a></p>`;

    const jsonld = {
      "@context": "https://schema.org",
      "@type": "Store",
      name,
      description,
      url: canonical,
      image: logo || undefined,
      address: {
        "@type": "PostalAddress",
        addressLocality: city || undefined,
        addressRegion: region || undefined,
        addressCountry: country.code
      }
    };

    writeGenerated(
      path.join(OUT_SHOPS, slug, "index.html"),
      pageHTML({
        title: name + " | Boutique sur EMarket",
        description,
        canonical,
        image: logo,
        body,
        jsonld
      })
    );

    urls.add(canonical);
    shopCount++;
  }

  for (const product of products) {
    const id = String(product.id ?? "");
    const name = cleanText(product.name, 150);
    const shop = shopsById.get(String(product.vendor_id));
    if (!id || !name || !shop) continue;

    const shopName = cleanText(shop.shop_name, 120);
    const slug = slugBoutique(shop.id, shopName);
    const relative = "/produits/" + encodeURIComponent(id) + "/";
    const canonical = SITE + relative;
    const image = imageURL(product.image);
    const country = paysBoutique(shop);
    const price = Number(product.price);
    const priceText = prixProduit(product.price, shop);
    const description = cleanText(product.description, 280)
      || name + " disponible chez " + shopName + " sur EMarket.";

    const body = `
<h1>${escapeHTML(name)}</h1>
${image ? `<img src="${escapeHTML(image)}" alt="${escapeHTML(name)}">` : ""}
<p>${escapeHTML(description)}</p>
<p class="prix">${escapeHTML(priceText)}</p>
<p>Vendu par : <a href="${SITE}/boutiques/${encodeURIComponent(slug)}/">${escapeHTML(shopName)}</a></p>
<p>Pays : ${escapeHTML(country.nom)}</p>
<p><a class="bouton" href="${SITE}/#/produit/${encodeURIComponent(id)}">Voir le produit et commander</a></p>`;

    const jsonld = {
      "@context": "https://schema.org",
      "@type": "Product",
      name,
      description,
      image: image ? [image] : undefined,
      sku: id,
      brand: { "@type": "Brand", name: shopName },
      offers: Number.isFinite(price) ? {
        "@type": "Offer",
        price: String(price),
        priceCurrency: country.devise,
        url: canonical,
        seller: { "@type": "Organization", name: shopName }
      } : undefined
    };

    writeGenerated(
      path.join(OUT_PRODUCTS, id, "index.html"),
      pageHTML({
        title: name + " | Acheter sur EMarket",
        description,
        canonical,
        image,
        body,
        jsonld
      })
    );

    urls.add(canonical);
    productCount++;
  }

  const today = new Date().toISOString().slice(0, 10);
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${MARKER} -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...urls].map(url => `  <url><loc>${escapeHTML(url)}</loc><lastmod>${today}</lastmod></url>`).join("\n")}
</urlset>`;

  writeGenerated(path.join(ROOT, "sitemap.xml"), sitemap);

  const robots = `# ${MARKER}
User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`;
  writeGenerated(path.join(ROOT, "robots.txt"), robots);

  console.log("");
  console.log("Génération terminée.");
  console.log("Boutiques : " + shopCount);
  console.log("Produits : " + productCount);
  console.log("URLs dans le sitemap : " + urls.size);
  console.log("Fichiers créés : produits/, boutiques/, sitemap.xml, robots.txt");
}

main().catch(error => {
  console.error("\nERREUR :", error.message);
  process.exitCode = 1;
});
