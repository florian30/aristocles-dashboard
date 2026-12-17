// « Demandez à Ari » (COACH-PARENTS T2, contrat v2.18 § 2.22 et § 2.7) :
// adaptateur (exemples du contrat recopiés), états d'un compte, socle
// absent, param `avec_internes`, cache, fiche enfant, rendu des fils sur
// un mini-DOM, mock, route. Données factices.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { adapterEnfant, creerApi } from '../api.js';
import { coach as coachMock } from '../mock/coach.js';
import { enfant as enfantMock } from '../mock/familles.js';
import { transportMock } from '../mock/transport.js';
import { analyserHash, construireHash } from '../router.js';
import {
  adapterCoach, conversationsDe, etatCoach, etatCompte, extrait, libelleEnfant, libelleMois, libelleQuota,
  listeConversationsCoach, messageErreurCoach,
} from '../ui/coach.js';
import { EXEMPLE_COACH, EXEMPLE_ENFANT_COACH } from './contrat_coach_exemples.js';

Deno.test('coach : adaptateur — exemple du contrat § 2.22', () => {
  const c = adapterCoach(EXEMPLE_COACH);
  assertEquals([c.mois, c.socle, c.coachOuvert, c.plafondDefaut], ['2026-12-01', true, true, 200]);
  assertEquals(c.totaux, { comptes: 3, questionsMois: 200, conversations: 2, conversationsSansEnfant: 1, comptesCoupes: 1, comptesAuPlafond: 1 });
  assertEquals(c.comptes.map((x) => [x.parentEmail, x.quota.questionsMois, x.quota.plafond, x.quota.plafondPersonnalise, x.quota.coupe, x.quota.plafondAtteint]), [
    ['parent-a@example.org', 150, 200, false, false, false],
    ['parent-b@example.org', 50, 50, true, false, true],
    ['parent-c@example.org', 0, 200, false, true, false],
  ]);
  assertEquals(c.comptes[1].quota.reglageMajAt, '2026-12-01T09:00:00.000Z');
  const [lea, sans] = c.comptes[0].conversations;
  assertEquals([lea.enfantId, lea.prenomEnfant, lea.nbMessages, lea.modele, lea.entreePeriodeCle], ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Léa', 2, 'anthropic/claude-sonnet-5.5', '2026-2027']);
  assertEquals(lea.messages, [
    { role: 'user', contenu: 'Léa bloque sur les fractions, que faire ?' },
    { role: 'assistant', contenu: 'Bonne question, regardons ensemble.' },
  ]);
  assertEquals([sans.enfantId, sans.prenomEnfant, libelleEnfant(sans), libelleEnfant(lea)], [null, null, 'Sans enfant', 'Léa']);
});

Deno.test('coach : états — coupé avant plafond, coach ouvert / fermé, quota, mois', () => {
  const c = adapterCoach(EXEMPLE_COACH);
  assertEquals(c.comptes.map((x) => etatCompte(x.quota).label), ['Actif', 'Plafond atteint', 'Coupé']);
  assertEquals(etatCompte({ coupe: true, plafondAtteint: true }).label, 'Coupé');
  assertEquals(c.comptes.map((x) => libelleQuota(x.quota)), ['150 / 200', '50 / 50', '0 / 200']);
  assertEquals(etatCoach(c), { label: 'Ouvert', cls: 'is-success' });
  assertEquals(etatCoach({ ...c, coachOuvert: false }).label, 'Fermé');
  assertEquals([libelleMois('2026-12-01'), libelleMois('2027-01-01'), libelleMois(null), libelleMois('2026-13-01')],
    ['décembre 2026', 'janvier 2027', 'ce mois-ci', 'ce mois-ci']);
  assertEquals(messageErreurCoach({ status: 400 }, 'prod'), 'Pas encore disponible sur prod (Edge à mettre à jour).');
  assertEquals(messageErreurCoach({ status: 500 }, 'prod'), 'Impossible de charger le coach (erreur 500).');
  assertEquals(extrait('  a\n  b  '), 'a b');
  assertEquals(extrait('x'.repeat(100)).length, 90);
});

Deno.test('coach : socle absent — rien de lu comme une valeur, conversations gardées ; formes vides', () => {
  const brut = { ...EXEMPLE_COACH, socle: false, coach_ouvert: false };
  const c = adapterCoach(brut);
  assertEquals([c.socle, c.coachOuvert], [false, false]);
  assertEquals(etatCoach(c), { label: 'Pas encore en base', cls: 'is-muted' });
  assertEquals(etatCompte(c.comptes[2].quota, false).label, '—');
  assertEquals(libelleQuota(c.comptes[0].quota, false), '—');
  assertEquals(conversationsDe(c).length, 2);
  // Réponse vide : défauts sûrs, coach fermé, socle présumé là.
  const v = adapterCoach({});
  assertEquals([v.socle, v.coachOuvert, v.plafondDefaut, v.comptes, v.totaux.comptes, v.totaux.conversations], [true, false, 200, [], 0, 0]);
  // Totaux absents : recalculés sur les comptes rendus.
  const { totaux: _t, ...sansTotaux } = EXEMPLE_COACH;
  assertEquals(adapterCoach(sansTotaux).totaux, adapterCoach(EXEMPLE_COACH).totaux);
});

Deno.test('coach : toutes les conversations, plus récentes d’abord, filtre par compte', () => {
  const c = adapterCoach(EXEMPLE_COACH);
  const toutes = conversationsDe(c);
  assertEquals(toutes.map((x) => [x.id.slice(-1), x.parentEmail]), [['2', 'parent-a@example.org'], ['1', 'parent-a@example.org']]);
  assertEquals(conversationsDe(c, '0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b'), []);
  assertEquals(conversationsDe(c, '0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a').length, 2);
});

Deno.test('api : coach — action, plage optionnelle, avec_internes seulement si vrai, en cache', async () => {
  const vus = [];
  const api = creerApi({
    transport: async (_env, action, params) => {
      vus.push([action, params]);
      return EXEMPLE_COACH;
    },
  });
  await api.coach('prod', null, null);
  await api.coach('prod', null, null); // cache
  await api.coach('prod', null, null, { avecInternes: true });
  await api.coach('prod', '2026-12-01', '2026-12-17', { avecInternes: false });
  assertEquals(vus.map(([a]) => a), ['coach', 'coach', 'coach']);
  assertEquals(vus[0][1], {});
  assertEquals(vus[1][1], { avec_internes: true });
  assertEquals(vus[2][1], { from: '2026-11-30T23:00:00.000Z', to: '2026-12-17T22:59:59.999Z' });
});

Deno.test('fiche enfant : conversations_coach — exemple du contrat ; absent → null (Edge d’avant) ; [] gardé', () => {
  const f = adapterEnfant({ identite: { child_id: 'x', first_name: 'Léa' }, ...EXEMPLE_ENFANT_COACH });
  assertEquals(f.conversationsCoach.length, 1);
  assertEquals([f.conversationsCoach[0].prenomEnfant, f.conversationsCoach[0].messages[0].contenu], ['Léa', 'Léa bloque sur les fractions, que faire ?']);
  assertEquals(f.conversationsParent, []);
  assertEquals(adapterEnfant({ identite: {} }).conversationsCoach, null);
  assertEquals(adapterEnfant({ identite: {}, conversations_coach: [] }).conversationsCoach, []);
});

// Mini-DOM : assez pour ui/coach.js (el, repliable, append, classList).
function avecDom(f) {
  class Noeud {
    constructor(tag) {
      this.tag = tag; this.enfants = []; this.className = ''; this._texte = ''; this.attrs = {}; this.hidden = false;
      const soi = this;
      this.classList = {
        toggle(c, etat) { soi.className = (soi.className.split(' ').filter((x) => x && x !== c).concat(etat ? [c] : [])).join(' '); },
        contains: (c) => soi.className.split(' ').includes(c),
        add: (...c) => { soi.className = [soi.className, ...c].filter(Boolean).join(' '); },
      };
    }
    append(...n) { for (const x of n) this.enfants.push(typeof x === 'string' ? { textContent: x } : x); }
    setAttribute(k, v) { this.attrs[k] = v; }
    addEventListener() {}
    set textContent(t) { this._texte = String(t); this.enfants = []; }
    get textContent() { return this._texte + this.enfants.map((e) => e.textContent).join(''); }
    get innerHTML() { throw new Error('innerHTML interdit'); }
    tous(classe) { return [...(this.className.split(' ').includes(classe) ? [this] : []), ...this.enfants.flatMap((e) => (e.tous ? e.tous(classe) : []))]; }
  }
  const avant = globalThis.document;
  globalThis.document = { createElement: (tag) => new Noeud(tag) };
  try { return f(); } finally { globalThis.document = avant; }
}

Deno.test('coach : rendu des fils — mot à mot complet, « Sans enfant », e-mail du compte, texte brut', () => {
  const c = adapterCoach(EXEMPLE_COACH);
  avecDom(() => {
    const liste = listeConversationsCoach(conversationsDe(c), { avecCompte: true });
    const cartes = liste.tous('coach-conversation');
    assertEquals(cartes.length, 2);
    assert(cartes[0].textContent.includes('Léa bloque sur les fractions, que faire ?'));
    assert(cartes[0].textContent.includes('Bonne question, regardons ensemble.'));
    assert(cartes[0].textContent.includes('parent-a@example.org'));
    assert(cartes[0].textContent.includes('Modèle : anthropic/claude-sonnet-5.5'));
    assert(cartes[1].textContent.includes('Sans enfant'));
    assertEquals(liste.tous('bulle').length, 4);
    // Un message balisé reste du texte.
    const piege = { ...c.comptes[0].conversations[0], messages: [{ role: 'user', contenu: '<img src=x onerror=alert(1)>' }] };
    assert(listeConversationsCoach([piege]).textContent.includes('<img src=x onerror=alert(1)>'));
    // Fiche enfant : pas d'e-mail ; liste vide → message.
    assert(!listeConversationsCoach([c.comptes[0].conversations[0]]).textContent.includes('parent-a@example.org'));
    assertEquals(listeConversationsCoach([], { vide: 'Rien.' }).textContent, 'Rien.');
  });
});

Deno.test('mock : coach — internes écartés par défaut, dev sans socle, fenêtre, fiche enfant', async () => {
  const api = creerApi({ transport: transportMock({ estConnecte: () => true, estAutorise: () => true, delaiMs: 0 }) });
  const prod = await api.coach('prod', null, null);
  assertEquals([prod.socle, prod.coachOuvert], [true, true]);
  assert(!prod.comptes.some((c) => c.parentEmail === 'equipe.test@example.org'));
  assertEquals(prod.comptes.map((c) => etatCompte(c.quota).label), ['Plafond atteint', 'Actif', 'Actif', 'Coupé']);
  assert(prod.totaux.conversationsSansEnfant >= 2);
  const avec = await api.coach('prod', null, null, { avecInternes: true });
  const interne = avec.comptes.find((c) => c.parentEmail === 'equipe.test@example.org');
  assertEquals([interne.compteInterne, interne.quota.plafond, interne.quota.plafondPersonnalise], [true, 500, true]);

  const dev = await api.coach('dev', null, null);
  assertEquals([dev.socle, dev.coachOuvert, dev.totaux.questionsMois, dev.totaux.comptesCoupes], [false, false, 0, 0]);
  assert(dev.comptes.every((c) => c.conversations.length > 0));

  // Fenêtre : 7 derniers jours seulement (la conversation d'il y a 40 jours sort).
  const brut = coachMock({ from: new Date(Date.now() - 7 * 86400000).toISOString(), to: new Date().toISOString() });
  assert(!brut.comptes.flatMap((c) => c.conversations).some((x) => x.id === 'cc-0003'));
  assertEquals(coachMock({}).comptes.flatMap((c) => c.conversations).some((x) => x.id === 'cc-0003'), true);

  // Fiche : seulement celles qui nomment l'enfant, jamais celles sans enfant.
  const lina = enfantMock({ child_id: 'c1' });
  assertEquals(lina.conversations_coach.map((x) => x.id), ['cc-0001', 'cc-0003']);
  assert(lina.conversations_parent.every((x) => x.entree_type !== 'coach'));
  assertEquals(enfantMock({ child_id: 'c3' }).conversations_coach, []);
});

Deno.test('route : #/{env}/coach canonique, query gardée', () => {
  const r = analyserHash('#/prod/coach?parent=p-0001&internes=1');
  assertEquals([r.vue, r.canonique, r.query.parent, r.query.internes], ['coach', true, 'p-0001', '1']);
  assertEquals(construireHash({ env: 'dev', vue: 'coach', query: { periode: '30j' } }), '#/dev/coach?periode=30j');
  assertEquals(analyserHash('#/prod/coach/x').canonique, false);
});
