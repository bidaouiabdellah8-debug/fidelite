/**
 * Page d'attente de l'essai : répond sur le port de l'essai pendant la préparation, pour
 * ne pas montrer une erreur 502 dans Codespaces si la page s'ouvre trop tôt. Elle
 * passe seule à l'essai dès que l'application répond.
 */
import { createServer } from "node:http";

const PAGE = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Welfa se prépare</title><body style="font-family:sans-serif;text-align:center;padding:20vh 20px">
<h1>Welfa se prépare…</h1><p>La page s'ouvrira toute seule. Cela peut prendre une ou deux minutes.</p>
<script>
setInterval(async () => {
  const r = await fetch("/api/sante", { cache: "no-store" }).catch(() => null);
  if (r && r.ok) location.replace("/fr/essai");
}, 1500);
</script></body></html>`;

createServer((req, res) => {
  const pret = req.url !== "/api/sante"; // « pas encore prêt » pour la page et pour essai.sh
  res.writeHead(pret ? 200 : 503, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", connection: "close" });
  res.end(pret ? PAGE : "");
}).listen(Number(process.env.PORT) || 3000, process.env.HOSTNAME || "0.0.0.0");
