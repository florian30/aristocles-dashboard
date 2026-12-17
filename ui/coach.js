/* ============================================================
   Aristocles — « Demandez à Ari », le coach des parents
   (COACH-PARENTS T2, contrat-dashboard.md v2.18 § 2.22 et § 2.7).
   · adapterCoach : action `coach`, par compte parent (compteurs du
     mois de Paris, plafond effectif, coupure, interrupteur global,
     conversations avec ou sans enfant) ;
   · adapterConversationCoach : forme commune à `coach` et au champ
     `conversations_coach[]` de la fiche `enfant` ;
   · etatCompte, etatCoach, libelleQuota : textes purs (testés) ;
   · listeConversationsCoach : les fils, mot à mot complet.
   Décision F6 : le tableau de bord montre tout. Le texte des parents
   et les réponses du modèle passent uniquement par textContent.
   ============================================================ */

import { el, repliable } from './dom.js';
import { pluriel } from './format.js';
import { fmtInstantParis } from './paris.js';

const tableau = (v) => (Array.isArray(v) ? v : []);
const entier = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export const PLAFOND_DEFAUT = 200;

// § 2.22 conversations[] (aussi § 2.7 conversations_coach[]).
export function adapterConversationCoach(c = {}) {
  const messages = tableau(c.messages).map((m) => ({ role: m?.role || null, contenu: m?.content ?? null }));
  return {
    id: c.id || null,
    enfantId: c.enfant_id || null,
    prenomEnfant: c.prenom_enfant || null,
    entreePeriodeCle: c.entree_periode_cle || null,
    messages,
    nbMessages: typeof c.nb_messages === 'number' ? c.nb_messages : messages.length,
    modele: c.modele || null,
    creeAt: c.cree_at || null,
    majAt: c.maj_at || null,
  };
}

function adapterQuota(q = {}) {
  const questionsMois = entier(q.questions_mois);
  const plafond = typeof q.plafond === 'number' ? q.plafond : PLAFOND_DEFAUT;
  return {
    questionsMois,
    plafond,
    plafondPersonnalise: q.plafond_personnalise === true,
    coupe: q.coupe === true,
    plafondAtteint: typeof q.plafond_atteint === 'boolean' ? q.plafond_atteint : questionsMois >= plafond,
    reglageMajAt: q.reglage_maj_at || null,
  };
}

// § 2.22 — réponse entière. `socle: false` (tables du plafond pas encore
// en base) : compteurs à 0 et coach fermé par construction ; la vue ne
// les montre pas comme des valeurs.
export function adapterCoach(data = {}) {
  const comptes = tableau(data.comptes).map((c) => ({
    parentId: c.parent_id || null,
    parentEmail: c.parent_email || null,
    compteInterne: c.compte_interne === true,
    quota: adapterQuota(c.quota || {}),
    derniereConversationAt: c.derniere_conversation_at || null,
    conversations: tableau(c.conversations).map(adapterConversationCoach),
  }));
  const t = data.totaux || {};
  const toutes = comptes.flatMap((c) => c.conversations);
  return {
    from: data.from || null,
    to: data.to || null,
    mois: data.mois || null,
    socle: data.socle !== false,
    coachOuvert: data.coach_ouvert === true,
    plafondDefaut: typeof data.plafond_defaut === 'number' ? data.plafond_defaut : PLAFOND_DEFAUT,
    totaux: {
      comptes: typeof t.comptes === 'number' ? t.comptes : comptes.length,
      questionsMois: typeof t.questions_mois === 'number' ? t.questions_mois : comptes.reduce((s, c) => s + c.quota.questionsMois, 0),
      conversations: typeof t.conversations === 'number' ? t.conversations : toutes.length,
      conversationsSansEnfant: typeof t.conversations_sans_enfant === 'number' ? t.conversations_sans_enfant : toutes.filter((c) => !c.enfantId).length,
      comptesCoupes: typeof t.comptes_coupes === 'number' ? t.comptes_coupes : comptes.filter((c) => c.quota.coupe).length,
      comptesAuPlafond: typeof t.comptes_au_plafond === 'number' ? t.comptes_au_plafond : comptes.filter((c) => c.quota.plafondAtteint).length,
    },
    comptes,
  };
}

// Toutes les conversations, plus récentes d'abord, chacune avec son compte.
export function conversationsDe(coach, parentId = null) {
  return coach.comptes
    .filter((c) => !parentId || c.parentId === parentId)
    .flatMap((c) => c.conversations.map((x) => ({ ...x, parentId: c.parentId, parentEmail: c.parentEmail, compteInterne: c.compteInterne })))
    .sort((a, b) => (b.majAt || '').localeCompare(a.majAt || '') || String(a.id).localeCompare(String(b.id)));
}

// ---------- Textes (purs) ----------

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// '2026-12-01' → 'décembre 2026'
export function libelleMois(mois) {
  const m = /^(\d{4})-(\d{2})/.exec(mois || '');
  if (!m || +m[2] < 1 || +m[2] > 12) return 'ce mois-ci';
  return MOIS[+m[2] - 1] + ' ' + m[1];
}

// L'interrupteur global. Sans socle, le serveur ne sait pas le lire.
export function etatCoach(coach) {
  if (!coach.socle) return { label: 'Pas encore en base', cls: 'is-muted' };
  return coach.coachOuvert ? { label: 'Ouvert', cls: 'is-success' } : { label: 'Fermé', cls: 'is-failure' };
}

// État d'un compte tel que le contrat le donne (pas de motif calculé
// côté serveur) : coupé passe avant le plafond.
export function etatCompte(quota, socle = true) {
  if (!socle) return { label: '—', cls: 'is-muted' };
  if (quota.coupe) return { label: 'Coupé', cls: 'is-failure' };
  if (quota.plafondAtteint) return { label: 'Plafond atteint', cls: 'is-fragile' };
  return { label: 'Actif', cls: 'is-success' };
}

export function libelleQuota(quota, socle = true) {
  if (!socle) return '—';
  return quota.questionsMois + ' / ' + quota.plafond;
}

export const TEXTE_SOCLE_ABSENT =
  'Le socle du coach n’est pas encore en base sur cet environnement : compteurs, plafonds, coupures et interrupteur ne sont pas lisibles. Les conversations restent listées.';

// 400 : Edge d'avant le lot T1, qui ne connaît pas l'action.
export function messageErreurCoach(e, env) {
  if (e && e.status === 400) return 'Pas encore disponible sur ' + env + ' (Edge à mettre à jour).';
  return 'Impossible de charger le coach' + (e && e.status ? ' (erreur ' + e.status + ').' : '.');
}

export const libelleEnfant = (c) => (c.enfantId ? c.prenomEnfant || 'Enfant supprimé' : 'Sans enfant');

// ---------- Rendu ----------

// Le fil complet, dans l'ordre reçu.
export function filConversation(c) {
  const fil = el('ol', 'bulles');
  for (const m of c.messages) {
    const parent = m.role === 'user';
    const bulle = el('li', 'bulle ' + (parent ? 'is-parent' : 'is-ari'));
    const texte = typeof m.contenu === 'string' ? m.contenu : m.contenu == null ? '' : JSON.stringify(m.contenu, null, 2);
    bulle.append(
      el('span', 'bulle-qui', parent ? 'Parent' : m.role === 'assistant' ? 'Ari' : m.role || '?'),
      el('p', 'bulle-texte' + (texte ? '' : ' is-empty'), texte || '(vide)'),
    );
    fil.append(bulle);
  }
  return fil;
}

// Une carte repliable par conversation. avecCompte : afficher l'e-mail
// du parent (vue « Demandez à Ari ») ; sur la fiche enfant, inutile.
export function carteConversationCoach(c, { avecCompte = false, ouvert = false } = {}) {
  const titre = el('span', 'fil-titre');
  const ligne = el('span', 'row-name');
  ligne.append(el('span', 'chip ' + (c.enfantId ? 'is-info' : 'is-muted'), libelleEnfant(c)));
  const premiere = c.messages.find((m) => m.role === 'user');
  if (premiere && typeof premiere.contenu === 'string') ligne.append(el('span', 'coach-extrait', extrait(premiere.contenu)));
  titre.append(ligne, el('span', 'cell-note', [
    avecCompte ? c.parentEmail || 'e-mail introuvable' : null,
    pluriel(c.nbMessages, 'message'),
    'dernier échange ' + fmtInstantParis(c.majAt),
  ].filter(Boolean).join(' · ')));
  const entete = [titre];
  if (avecCompte && c.compteInterne) entete.push(el('span', 'chip is-muted', 'interne'));
  const corps = el('div', 'fil-corps');
  corps.append(filConversation(c), el('p', 'cell-note', [
    c.modele ? 'Modèle : ' + c.modele : null,
    c.entreePeriodeCle ? 'année ' + c.entreePeriodeCle : null,
    'ouverte ' + fmtInstantParis(c.creeAt),
  ].filter(Boolean).join(' · ')));
  return repliable({ classe: 'fil-card coach-conversation', entete, contenu: [corps], ouvert });
}

export function extrait(texte, max = 90) {
  const t = String(texte).replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

export function listeConversationsCoach(conversations, { avecCompte = false, ouvert = false, vide = 'Aucune conversation.' } = {}) {
  if (!conversations.length) return el('p', 'reader-empty', vide);
  const liste = el('div', 'fils');
  for (const c of conversations) liste.append(carteConversationCoach(c, { avecCompte, ouvert }));
  return liste;
}
