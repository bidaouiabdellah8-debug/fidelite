/**
 * Conditions d'utilisation et protection des données (semaine 8, avant l'essai).
 * BROUILLON à faire relire par un juriste ; les champs entre crochets sont à
 * remplir (société, numéro de déclaration CNDP). En français pour l'instant.
 */
const SECTIONS: [string, string[]][] = [
  ["Qui gère le programme", [
    "Le programme de fidélité est fourni par [nom de la société, RC, ICE, adresse], pour le compte des commerces partenaires. Chaque commerce choisit ses récompenses et ses offres.",
  ]],
  ["Comment ça marche", [
    "Vous gagnez des points à chaque achat dans un commerce partenaire et vous les échangez contre des produits offerts choisis par ce commerce. Les points n'ont pas de valeur en argent : ils ne se vendent pas, ne se remboursent pas et ne passent pas d'un commerce à l'autre.",
    "Les points expirent si vous ne passez pas dans le commerce pendant la durée fixée par lui (12 mois par défaut). Chaque visite repousse l'échéance.",
    "Un commerce peut annuler dans la journée des points donnés par erreur. En cas d'abus (faux comptes, points obtenus sans achat), un compte peut être bloqué.",
  ]],
  ["Les données que nous gardons", [
    "Votre numéro de téléphone (pour vous identifier et vous envoyer le code de connexion), votre prénom si vous le donnez, votre langue, et l'historique de vos points dans chaque commerce (date, montant du ticket, points).",
    "Nous ne recevons jamais votre position. Si vous ajoutez votre carte à Google Wallet, c'est votre téléphone qui peut l'afficher près du commerce, sans nous envoyer votre position. Si vous mettez votre carte dans Apple Wallet, c'est votre iPhone qui la crée : nous n'envoyons rien à Apple.",
  ]],
  ["Les offres", [
    "Vous recevez les offres d'un commerce seulement si vous l'avez accepté pour ce commerce. Vous pouvez arrêter à tout moment, gratuitement, depuis votre carte.",
  ]],
  ["Combien de temps", [
    "Votre compte est gardé tant que vous l'utilisez. Après [durée à fixer, par exemple 24 mois] sans aucune visite, ou dès que vous demandez la suppression, vos données sont effacées ou rendues anonymes. L'historique des points est gardé sans votre nom ni votre numéro, pour la comptabilité des commerces.",
  ]],
  ["Vos droits (loi 09-08)", [
    "Vous pouvez demander l'accès à vos données, leur correction, leur suppression, ou vous opposer à leur utilisation, en écrivant à [adresse e-mail de contact] ou par WhatsApp au [numéro].",
    "Ce traitement a été déclaré à la Commission nationale de contrôle de la protection des données à caractère personnel (CNDP) sous le numéro [numéro de déclaration].",
  ]],
];

export default function Page() {
  return (
    <main lang="fr" dir="ltr" className="mx-auto w-full max-w-2xl flex-1 space-y-5 p-5">
      <h1 className="text-xl font-semibold">Conditions d&apos;utilisation et protection des données</h1>
      <p className="text-sm text-stone-500">Version du [date de mise en ligne].</p>
      {SECTIONS.map(([titre, paragraphes]) => (
        <section key={titre} className="space-y-2">
          <h2 className="font-semibold">{titre}</h2>
          {paragraphes.map((p) => <p key={p.slice(0, 30)} className="text-stone-700">{p}</p>)}
        </section>
      ))}
    </main>
  );
}
