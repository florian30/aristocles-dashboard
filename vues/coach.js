/* ============================================================
   « Demandez à Ari » (action `coach`, contrat v2.18 § 2.22,
   COACH-PARENTS T2). Par compte parent : questions du mois de Paris
   sur le plafond effectif, coupé, plafond atteint ; l'interrupteur
   global ; puis toutes les conversations du coach de la période,
   avec ou sans enfant, chacune lisible en entier (décision F6).
   Query du hash : `periode=7j|30j|92j` ou `from`/`to` (fenêtre des
   conversations seulement, 92 j par défaut), `parent=<parent_id>`
   (conversations d'un seul compte), `internes=1` (§ 1.10).
   Lecture seule : plafonds, coupures et interrupteur se changent au
   SQL Editor. Texte des parents et du modèle : textContent.
   ============================================================ */

import { construireHash } from '../router.js';
import {
  conversationsDe, etatCoach, etatCompte, libelleMois, libelleQuota, listeConversationsCoach, messageErreurCoach,
  TEXTE_SOCLE_ABSENT,
} from '../ui/coach.js';
import { carteKpi, el, etatErreur, lien, tableau } from '../ui/dom.js';
import { barrePeriode } from '../ui/filtres.js';
import { fmtEntier, pluriel } from '../ui/format.js';
import { avecInternes, interrupteurInternes } from '../ui/internes.js';
import { fmtInstantParis, fmtJourCourt, jourParis } from '../ui/paris.js';
import { periodeDepuisQuery } from '../ui/periode.js';

export const titre = 'Demandez à Ari';

export async function rendre({ route, api, signal }) {
  const periode = periodeDepuisQuery(route.query, new Date(), { defaut: '92j' });
  const vue = el('div', 'vue vue-coach');
  const tete = el('div', 'page-head');
  tete.append(el('h1', 'page-title', titre));
  vue.append(tete, el('p', 'bloc-explication',
    'Le coach des parents, compte par compte : questions du mois, plafond, coupure, et chaque conversation en entier. Lecture seule : les réglages se changent au SQL Editor.'));

  const barre = barrePeriode(route, periode);
  barre.append(interrupteurInternes(route));
  vue.append(barre);

  let coach;
  try {
    coach = await api.coach(route.env, periode.from, periode.to, { signal, avecInternes: avecInternes(route) });
  } catch (e) {
    // 400 : l'Edge de l'env ne connaît pas encore l'action.
    if (e.status !== 400) throw e;
    vue.append(etatErreur('« Demandez à Ari » indisponible', messageErreurCoach(e, route.env)));
    return vue;
  }

  tete.append(el('span', 'page-count',
    pluriel(coach.totaux.comptes, 'compte') + ' · ' + pluriel(coach.totaux.conversations, 'conversation') + ' sur la période'));

  if (!coach.socle) {
    const note = el('p', 'coach-socle', TEXTE_SOCLE_ABSENT);
    note.setAttribute('role', 'status');
    vue.append(note);
  }
  vue.append(kpis(coach));
  vue.append(section('Comptes parent', coach.comptes.length, tableComptes(coach, route),
    'Questions posées en ' + libelleMois(coach.mois) + ' (mois de Paris) sur le plafond effectif — ' + coach.plafondDefaut +
    ' par défaut. Un clic sur un compte ne montre que ses conversations.'));
  vue.append(sectionConversations(coach, route));
  return vue;
}

function kpis(coach) {
  const t = coach.totaux;
  const etat = etatCoach(coach);
  const grille = el('div', 'kpi-grid kpi-grid-jour coach-kpis');
  const carteEtat = carteKpi('Coach', etat.label, coach.socle ? 'interrupteur global' : 'socle absent');
  if (coach.socle && !coach.coachOuvert) carteEtat.classList.add('is-alerte');
  const sansSocle = (v) => (coach.socle ? fmtEntier(v) : '—');
  grille.append(
    carteEtat,
    carteKpi('Questions du mois', sansSocle(t.questionsMois), libelleMois(coach.mois)),
    carteKpi('Conversations', fmtEntier(t.conversations), pluriel(t.conversationsSansEnfant, 'sans enfant', 'sans enfant')),
    carteKpi('Comptes coupés', sansSocle(t.comptesCoupes)),
    carteKpi('Au plafond', sansSocle(t.comptesAuPlafond)),
  );
  return grille;
}

function section(titreSection, n, contenu, explication) {
  const bloc = el('section', 'fiche-section');
  const t = el('h2', 'section-title', titreSection);
  if (n != null) t.append(el('span', 'section-count', fmtEntier(n)));
  bloc.append(t);
  if (explication) bloc.append(el('p', 'bloc-explication', explication));
  bloc.append(contenu);
  return bloc;
}

const queryParent = (route, parentId) => {
  const { parent: _p, ...reste } = route.query || {};
  return parentId ? { ...reste, parent: parentId } : reste;
};

function tableComptes(coach, route) {
  const filtre = route.query?.parent || null;
  return tableau({
    classe: 'coach-comptes',
    colonnes: [
      { titre: 'E-mail du parent', largeur: 'minmax(200px, 1.6fr)' },
      { titre: 'Questions du mois', classe: 'cell-right', largeur: '150px' },
      { titre: 'État', largeur: '140px' },
      { titre: 'Conversations', classe: 'cell-right', largeur: '120px' },
      { titre: 'Dernière', largeur: '150px' },
    ],
    lignes: coach.comptes.map((c) => {
      const qui = el('span', 'row-name');
      qui.append(c.parentEmail ? el('span', 'mono email', c.parentEmail) : el('span', 'row-muted', 'e-mail introuvable'));
      if (c.compteInterne) qui.append(el('span', 'chip is-muted chip-sans-echange', 'interne'));
      const quota = el('span', null, libelleQuota(c.quota, coach.socle));
      if (coach.socle && c.quota.plafondPersonnalise) {
        quota.append(el('span', 'cell-note', 'plafond réglé' + (c.quota.reglageMajAt ? ' le ' + fmtJourCourt(jourParis(c.quota.reglageMajAt)) : '')));
      }
      const etat = etatCompte(c.quota, coach.socle);
      const actif = filtre === c.parentId;
      return {
        href: construireHash({ ...route, query: queryParent(route, actif ? null : c.parentId) }),
        classe: actif ? 'is-selected' : '',
        cellules: [
          qui,
          quota,
          coach.socle ? el('span', 'chip ' + etat.cls, etat.label) : el('span', 'row-muted', etat.label),
          fmtEntier(c.conversations.length),
          el('span', c.derniereConversationAt ? '' : 'row-muted', c.derniereConversationAt ? fmtInstantParis(c.derniereConversationAt) : 'aucune'),
        ],
      };
    }),
    vide: 'Aucun compte n’a utilisé le coach sur la période.',
  });
}

function sectionConversations(coach, route) {
  const filtre = route.query?.parent || null;
  const compte = filtre ? coach.comptes.find((c) => c.parentId === filtre) : null;
  const conversations = conversationsDe(coach, compte ? filtre : null);
  const bloc = section('Conversations', conversations.length, listeConversationsCoach(conversations, {
    avecCompte: !compte,
    ouvert: Boolean(compte),
    vide: compte ? 'Aucune conversation de ce compte sur la période.' : 'Aucune conversation du coach sur la période.',
  }));
  const note = el('p', 'bloc-explication');
  if (compte) {
    note.append(el('span', null, 'Compte ' + (compte.parentEmail || compte.parentId) + ' seulement. '),
      lien(construireHash({ ...route, query: queryParent(route, null) }), null, 'Voir tous les comptes'));
  } else {
    note.textContent = 'Plus récentes d’abord, avec ou sans enfant. « Sans enfant » : une question sur plusieurs enfants ou sans enfant choisi ; elle n’apparaît dans aucune fiche enfant.';
  }
  bloc.querySelector('.section-title').after(note);
  return bloc;
}
