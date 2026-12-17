/* ============================================================
   Mock de l'action `coach` (« Demandez à Ari », contrat v2.18
   § 2.22) et du champ `conversations_coach[]` de la fiche `enfant`
   (§ 2.7) — formes brutes de l'Edge. Comptes, questions et réponses
   fictifs. Dates relatives à aujourd'hui.
   En démo, `dev` répond `socle: false` (tables du plafond pas encore
   en base) pour montrer cet état ; `prod` a le socle et le coach ouvert.
   ============================================================ */

import { aujourdhuiParis, debutJourParisMs, decalerJour } from '../ui/paris.js';

const aHeure = (joursAvant, h, min = 0) =>
  new Date(debutJourParisMs(decalerJour(aujourdhuiParis(), -joursAvant)) + (h * 60 + min) * 60000).toISOString();

const MODELE = 'anthropic/claude-sonnet-5.5';
const ANNEE = '2026-2027';

function conversation(id, enfantId, prenom, joursAvant, heure, echanges) {
  const messages = echanges.flatMap(([q, r]) => [{ role: 'user', content: q }, ...(r == null ? [] : [{ role: 'assistant', content: r }])]);
  const majAt = aHeure(joursAvant, heure, 5 * echanges.length);
  return {
    id, enfant_id: enfantId, prenom_enfant: prenom, entree_periode_cle: ANNEE,
    messages, nb_messages: messages.length, modele: MODELE, cree_at: aHeure(joursAvant, heure), maj_at: majAt,
  };
}

// Les parent_id et e-mails reprennent ceux de mock/familles.js.
const COMPTES = [
  {
    parent_id: 'p-0001', parent_email: 'famille.moreau@example.org', interne: false,
    quota: { questions_mois: 38, plafond: null, coupe: false, reglage_maj_at: null },
    conversations: [
      conversation('cc-0001', 'c1', 'Lina', 1, 20, [
        ['Lina bloque sur les fractions et pleure le soir. Comment l’aider sans faire les devoirs à sa place ?',
          'C’est fréquent en CM1. Proposez-lui de dessiner la fraction avant de calculer : une tarte, une barre de chocolat. Restez sur une seule question par soir, et arrêtez dès que la fatigue monte.'],
        ['Et si elle dit qu’elle est nulle ?',
          'Nommez ce qu’elle a réussi aujourd’hui, même petit. « Tu as trouvé 3/4 tout seule » vaut mieux que « tu n’es pas nulle ».'],
      ]),
      conversation('cc-0002', null, null, 4, 21, [
        ['Combien de temps d’écran par jour pour des enfants de 9 et 11 ans ?',
          'Il n’y a pas de chiffre magique. Fixez ensemble des moments sans écran (repas, avant de dormir) et tenez-les vous aussi.'],
      ]),
      conversation('cc-0003', 'c1', 'Lina', 40, 19, [
        ['Est-ce normal que Lina oublie ses tables de multiplication pendant les vacances ?', null],
      ]),
    ],
  },
  {
    parent_id: 'p-0002', parent_email: 'k.benali@example.org', interne: false,
    quota: { questions_mois: 50, plafond: 50, coupe: false, reglage_maj_at: aHeure(12, 9) },
    conversations: [
      conversation('cc-0004', null, null, 2, 18, [
        ['Maël et Chiara se disputent pour faire leurs devoirs à la même table. Une idée ?',
          'Séparez les places, ou décalez de vingt minutes : l’un commence pendant que l’autre goûte.'],
      ]),
      conversation('cc-0005', 'c4', 'Chiara', 6, 17, [
        ['Chiara lit très lentement à voix haute, faut-il s’inquiéter ?',
          'Une lecture lente mais juste n’est pas un signal d’alerte en soi. Si elle se fatigue vite ou devine les mots, parlez-en à sa maîtresse.'],
      ]),
    ],
  },
  {
    parent_id: 'p-0004', parent_email: 'n.rossi@example.org', interne: false,
    quota: { questions_mois: 0, plafond: null, coupe: true, reglage_maj_at: aHeure(9, 11) },
    conversations: [],
  },
  {
    parent_id: 'p-0005', parent_email: null, interne: false,
    quota: { questions_mois: 3, plafond: null, coupe: false, reglage_maj_at: null },
    conversations: [
      conversation('cc-0006', 'c6', 'Sacha', 3, 8, [['Sacha refuse de lire, que faire ?', 'Laissez-le choisir le livre, même une BD.']]),
    ],
  },
  {
    parent_id: 'p-0008', parent_email: 'equipe.test@example.org', interne: true,
    quota: { questions_mois: 12, plafond: 500, coupe: false, reglage_maj_at: aHeure(5, 10) },
    conversations: [
      conversation('cc-0007', 'c9', 'Camille', 0, 10, [['Test : question de l’équipe sur Camille.', 'Réponse de test.']]),
    ],
  },
];

const PLAFOND_DEFAUT = 200;
const dansFenetre = (c, params) => (!params.from || c.maj_at >= params.from) && (!params.to || c.maj_at <= params.to);

export function coach(params = {}, env = 'prod') {
  const socle = env !== 'dev';
  const visibles = COMPTES.filter((c) => params.avec_internes === true || !c.interne);
  const comptes = visibles.map((c) => {
    const conversations = c.conversations.filter((x) => dansFenetre(x, params)).sort((a, b) => b.maj_at.localeCompare(a.maj_at));
    const plafond = socle ? c.quota.plafond ?? PLAFOND_DEFAUT : PLAFOND_DEFAUT;
    const questions = socle ? c.quota.questions_mois : 0;
    return {
      parent_id: c.parent_id,
      parent_email: c.parent_email,
      compte_interne: c.interne && params.avec_internes === true,
      quota: {
        questions_mois: questions,
        plafond,
        plafond_personnalise: socle && c.quota.plafond != null,
        coupe: socle && c.quota.coupe,
        plafond_atteint: questions >= plafond,
        reglage_maj_at: socle ? c.quota.reglage_maj_at : null,
      },
      derniere_conversation_at: conversations[0]?.maj_at || null,
      conversations,
    };
  }).filter((c) => !socle ? c.conversations.length : true)
    .sort((a, b) => b.quota.questions_mois - a.quota.questions_mois ||
      (b.derniere_conversation_at || '').localeCompare(a.derniere_conversation_at || '') || a.parent_id.localeCompare(b.parent_id));
  const toutes = comptes.flatMap((c) => c.conversations);
  return {
    from: params.from || null,
    to: params.to || null,
    mois: aujourdhuiParis().slice(0, 8) + '01',
    socle,
    coach_ouvert: socle,
    plafond_defaut: PLAFOND_DEFAUT,
    totaux: {
      comptes: comptes.length,
      questions_mois: comptes.reduce((s, c) => s + c.quota.questions_mois, 0),
      conversations: toutes.length,
      conversations_sans_enfant: toutes.filter((c) => !c.enfant_id).length,
      comptes_coupes: comptes.filter((c) => c.quota.coupe).length,
      comptes_au_plafond: comptes.filter((c) => c.quota.plafond_atteint).length,
    },
    comptes,
  };
}

// § 2.7 — celles qui nomment l'enfant, plus récentes d'abord (pas de filtre
// interne : une fiche s'ouvre par son id).
export function conversationsCoachDe(childId, params = {}) {
  return COMPTES.flatMap((c) => c.conversations)
    .filter((x) => x.enfant_id === childId && dansFenetre(x, params))
    .sort((a, b) => b.maj_at.localeCompare(a.maj_at));
}
