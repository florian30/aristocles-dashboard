// Vérité des dictées (DICTEE-VERITE lot 208, contrat aristocles-A
// docs/revues/contrat-verite-dictee-2026-12-01.md) : adaptateur
// (exemples du contrat recopiés), jamais en cache, « tout bien vu » en un
// clic, bascule d'un mot, ponctuation et majuscule, écarter avec raison,
// flèche ←, route, mock à état (aucun prénom, aucune vraie copie), et la
// vue entière sur un mini-DOM. Données factices.
import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { creerApi } from '../api.js';
import { CHILDREN } from '../mock/donnees.js';
import { transportMock } from '../mock/transport.js';
import { creerVeriteMock } from '../mock/verite.js';
import { analyserHash, construireHash, VUES } from '../router.js';
import {
  adapterVeriteListe, compteursApres, estToutBienVu, filtresDepuisQuery, indexInitial, indexSuivant, marquesInitiales, messageErreurVerite,
  natureEcart, paramsEcarter, paramsListe, paramsValider, poserMarque, progression, raccourci, raisonDepuisTexte, retirerMarque,
} from '../ui/verite.js';
import { EXEMPLE_VERITE_EVALUER, EXEMPLE_VERITE_LISTE } from './contrat_verite_exemples.js';

const dicteeExemple = () => adapterVeriteListe(EXEMPLE_VERITE_LISTE).dictees[0];

Deno.test('verite : adaptateur — exemple du contrat § 4', () => {
  const l = adapterVeriteListe(EXEMPLE_VERITE_LISTE);
  assertEquals(l.compteurs, { total: 12, aJuger: 9, faites: 2, ecartees: 1 });
  assertEquals([l.nbResultats, l.page, l.parPage, l.nbPages, l.validiteS, l.expireLe], [12, 1, 20, 1, 3600, '2026-12-20T10:00:00.000Z']);
  const d = l.dictees[0];
  assertEquals([d.dictationId, d.rang, d.enfant, d.classe, d.titre, d.dicteeDeMots, d.copieDeMots, d.verite], ['uuid', 1, 'E-aaaaaa', 'CE2', 'Le chat', false, false, null]);
  assertEquals(d.phrases, [{ index: 0, texte: 'Le chat dort.', mots: [{ position: 0, texte: 'Le' }, { position: 1, texte: 'chat' }, { position: 2, texte: 'dort.' }], lectureAri: 'Le chas dort.' }]);
  assertEquals(d.fautesAri[0], {
    faultId: 'uuid', phraseIndex: 0, position: 1, nbMots: 1, segmentReference: 'chat', lectureProbable: 'chas', regleCode: 'lettre_muette',
    typeEcart: 'lettre', confiance: 0.9, verdict: 'confirme', regleePar: 'trouvee_seule',
  });
  assertEquals(d.photos, [{ rang: 1, redressee: 'https://…signée…', originale: 'https://…signée…' }]);
});

Deno.test('api : veriteListe jamais en cache ; veriteEvaluer → exemple § 5 ; 409 propagé', async () => {
  const vus = [];
  const api = creerApi({
    transport: (_env, action, params) => Promise.resolve().then(() => {
      vus.push([action, params]);
      if (action === 'verite_liste') return EXEMPLE_VERITE_LISTE;
      if (params.dictation_id === 'relue') throw Object.assign(new Error('ari_faults_changed'), { status: 409 });
      return EXEMPLE_VERITE_EVALUER;
    }),
  });
  await api.veriteListe('prod', paramsListe({}, 1));
  await api.veriteListe('prod', paramsListe({}, 1));
  assertEquals(vus.filter(([a]) => a === 'verite_liste').length, 2);
  assertEquals(vus[0][1], { page: 1, par_page: 50, statut: 'a_juger' });
  const r = await api.veriteEvaluer('prod', { dictation_id: 'uuid', statut: 'fait' });
  assertEquals(r, {
    dictationId: 'uuid', statut: 'fait', raison: null, commentaire: null, evalueLe: '2026-12-20T09:00:00.000Z',
    ecarts: [{ phraseIndex: 0, position: 1, nbMots: 1, motReference: 'chat', motEcrit: 'chas', lectureAri: 'chas', faultId: 'uuid', origine: 'vue', nature: 'mot' }],
  });
  const e = await assertRejects(() => api.veriteEvaluer('prod', { dictation_id: 'relue', statut: 'fait' }), Error, 'ari_faults_changed');
  assert(messageErreurVerite(e, 'prod').includes('rechargez la page'));
});

Deno.test('verite : un clic « tout bien vu » → { statut: "fait" } sans ecarts', () => {
  const d = dicteeExemple();
  const marques = marquesInitiales(d);
  assertEquals(marques, [{ phraseIndex: 0, position: 1, nbMots: 1, motEcrit: 'chas', faultId: 'uuid' }]);
  assert(estToutBienVu(d, marques));
  assertEquals(paramsValider(d, marques), { dictation_id: 'uuid', statut: 'fait' });
  // Une faute d'Ari non placée : jamais le raccourci (le serveur rendrait 409).
  const nonPlacee = { ...d, fautesAri: [...d.fautesAri, { ...d.fautesAri[0], faultId: 'f2', position: null }] };
  assert(!estToutBienVu(nonPlacee, marques));
  assertEquals(paramsValider(nonPlacee, marques).ecarts, [{ phrase_index: 0, position: 1, nb_mots: 1, mot_ecrit: 'chas', fault_id: 'uuid' }]);
});

Deno.test('verite : bascule d’un mot — juste ↔ faute, liste complète des écarts', () => {
  const d = dicteeExemple();
  // « Le » était juste : l'enfant a écrit « Les ».
  let m = poserMarque(d, marquesInitiales(d), 0, 0, 'Les');
  assert(!estToutBienVu(d, m));
  assertEquals(paramsValider(d, m), {
    dictation_id: 'uuid', statut: 'fait',
    ecarts: [{ phrase_index: 0, position: 0, nb_mots: 1, mot_ecrit: 'Les' }, { phrase_index: 0, position: 1, nb_mots: 1, mot_ecrit: 'chas', fault_id: 'uuid' }],
  });
  // « chat » : Ari s'est trompé, le mot redevient juste (le serveur le dira « inventée »).
  m = retirerMarque(m, 0, 1);
  assertEquals(paramsValider(d, m).ecarts, [{ phrase_index: 0, position: 0, nb_mots: 1, mot_ecrit: 'Les' }]);
  // Retaper le mot de référence = mot juste ; vide = mot oublié.
  assertEquals(poserMarque(d, m, 0, 0, ' Le '), []);
  assertEquals(poserMarque(d, [], 0, 2, '')[0].motEcrit, '');
  // Corriger le texte d'une faute d'Ari garde son fault_id.
  assertEquals(poserMarque(d, marquesInitiales(d), 0, 1, 'cha'), [{ phraseIndex: 0, position: 1, nbMots: 1, motEcrit: 'cha', faultId: 'uuid' }]);
  // Rien ne bascule tout : copie juste → ecarts [].
  assertEquals(paramsValider(d, []).ecarts, []);
});

Deno.test('verite : faute de ponctuation et de majuscule (nature, comme le serveur)', () => {
  assertEquals(natureEcart('dort.', 'dort'), 'ponctuation');
  assertEquals(natureEcart('matin,', 'matin'), 'ponctuation');
  assertEquals(natureEcart('Le', 'le'), 'majuscule');
  assertEquals(natureEcart('chat', 'chas'), 'mot');
  assertEquals(natureEcart('dort.', null), 'mot');
  assertEquals(natureEcart('dort.', ''), 'mot');
  const d = dicteeExemple();
  const m = poserMarque(d, marquesInitiales(d), 0, 2, 'dort');
  assertEquals(paramsValider(d, m).ecarts[1], { phrase_index: 0, position: 2, nb_mots: 1, mot_ecrit: 'dort' });
  // « dort. » retapé tel quel (point compris) n'est pas une faute.
  assertEquals(poserMarque(d, [], 0, 2, 'dort.'), []);
});

Deno.test('verite : à écarter avec raison — trois raisons, « autre » + phrase', () => {
  const d = dicteeExemple();
  assertEquals(paramsEcarter(d, 'illisible'), { dictation_id: 'uuid', statut: 'ecarter', raison: 'photo illisible' });
  assertEquals(paramsEcarter(d, 'pas_la_bonne'), { dictation_id: 'uuid', statut: 'ecarter', raison: 'pas la bonne dictée' });
  assertEquals(paramsEcarter(d, 'autre', '  copie   coupée '), { dictation_id: 'uuid', statut: 'ecarter', raison: 'autre : copie coupée' });
  assertEquals(paramsEcarter(d, 'autre', ''), { dictation_id: 'uuid', statut: 'ecarter', raison: 'autre' });
  assertEquals(paramsEcarter(d, 'autre', 'x'.repeat(300)).raison.length, 200);
  assertEquals(paramsEcarter(d, null), null);
  assertEquals(raisonDepuisTexte('photo illisible'), { cle: 'illisible', phraseAutre: '' });
  assertEquals(raisonDepuisTexte('autre : copie coupée'), { cle: 'autre', phraseAutre: 'copie coupée' });
  assertEquals(raisonDepuisTexte('photo floue'), { cle: 'autre', phraseAutre: 'photo floue' });
});

Deno.test('verite : raccourcis — Entrée valider, O photo d’origine, ← précédente ; rien dans un champ', () => {
  const t = (key, tagName = 'SECTION', extra = {}) => raccourci({ key, target: { tagName }, ...extra });
  assertEquals([t('Enter'), t('o'), t('O'), t('ArrowLeft'), t('x')], ['valider', 'originale', 'originale', 'precedente', null]);
  assertEquals([t('Enter', 'BUTTON'), t('Enter', 'A')], [null, null]);
  assertEquals([t('Enter', 'INPUT'), t('ArrowLeft', 'INPUT'), t('o', 'TEXTAREA')], [null, null, null]);
  assertEquals([t('ArrowLeft', 'SECTION', { metaKey: true }), t('Enter', 'SECTION', { ctrlKey: true })], [null, null]);
});

Deno.test('verite : compteurs, ordre de passage, filtres, route', () => {
  const c = { total: 12, aJuger: 10, faites: 2, ecartees: 0 };
  assertEquals(compteursApres(c, null, 'fait'), { total: 12, aJuger: 9, faites: 3, ecartees: 0 });
  assertEquals(compteursApres(c, 'fait', 'ecarter'), { total: 12, aJuger: 10, faites: 1, ecartees: 1 });
  assertEquals(progression({ total: 12, aJuger: 9, faites: 2, ecartees: 1 }), 25);
  const ds = [{ verite: { statut: 'fait' } }, { verite: null }, { verite: { statut: 'a_faire' } }, { verite: null }];
  assertEquals(indexInitial(ds), 1);
  assertEquals([indexSuivant(ds, 1), indexSuivant(ds, 3), indexSuivant(ds, 3, { revoir: true })], [2, 1, null]);
  assertEquals(indexInitial([]), null);
  assertEquals(filtresDepuisQuery({ revoir: '1' }), { revoir: true });
  assertEquals(paramsListe({ revoir: true }, 2), { page: 2, par_page: 50 });
  assert(VUES.includes('verite'));
  const r = analyserHash('#/dev/verite?revoir=1');
  assertEquals([r.env, r.vue, r.query], ['dev', 'verite', { revoir: '1' }]);
  assertEquals(construireHash({ env: 'prod', vue: 'verite', query: { revoir: '1' } }), '#/prod/verite?revoir=1');
});

Deno.test('mock : liste, verdicts gardés, règles du contrat ; aucun prénom, aucune vraie copie', () => {
  const m = creerVeriteMock({ maintenant: () => Date.parse('2026-12-01T10:00:00Z') });
  const erreur = (f) => { try { f(); } catch (e) { return [e.status, e.message]; } return null; };
  const l = m.verite_liste({ statut: 'a_juger', par_page: 50 });
  assertEquals(l.compteurs, { total: 12, a_juger: 10, faites: 2, ecartees: 0 });
  assertEquals(l.dictees.length, 10);
  assert(l.dictees.every((d) => /^E-[0-9a-f]{6}$/.test(d.enfant) && d.verite === null));
  const texte = JSON.stringify(m.verite_liste({}));
  for (const c of CHILDREN) assert(!texte.includes('"' + c.name + '"'));
  assert(l.dictees.every((d) => d.photos.every((p) => (p.redressee ?? 'data:image/svg').startsWith('data:image/svg') && p.originale.startsWith('data:image/svg'))));
  // Tri : à juger d'abord, puis du plus ancien au plus récent.
  const toutes = m.verite_liste({}).dictees;
  assertEquals(toutes.slice(-2).map((d) => d.verite.statut), ['fait', 'fait']);

  const [a, b, ponct] = l.dictees;
  // A : tout bien vu → les fautes d'Ari, en « vue ».
  const ra = m.verite_evaluer({ dictation_id: a.dictation_id, statut: 'fait' });
  assertEquals(ra.ecarts.map((e) => [e.mot_reference, e.mot_ecrit, e.origine, e.nature]),
    [['allons', 'allon', 'vue', 'mot'], ['poireaux.', 'poirots.', 'vue', 'mot'], ['choisit', 'choisi', 'vue', 'mot']]);
  // B : une faute manquée par Ari, liée d'office sans fault_id pour celle d'Ari.
  const rb = m.verite_evaluer({ dictation_id: b.dictation_id, statut: 'fait', ecarts: [
    { phrase_index: 0, position: 6, nb_mots: 1, mot_ecrit: 'marcher' }, { phrase_index: 1, position: 2, nb_mots: 1, mot_ecrit: 'crie' }] });
  assertEquals(rb.ecarts.map((e) => [e.mot_reference, e.origine]), [['marché', 'vue'], ['crient', 'manquee']]);
  // Ponctuation et majuscule ; Ari ne les avait pas toutes : rien d'oublié.
  const rp = m.verite_evaluer({ dictation_id: ponct.dictation_id, statut: 'fait', ecarts: [
    { phrase_index: 0, position: 6, mot_ecrit: 'jardin' }, { phrase_index: 2, position: 0, mot_ecrit: 'la' }] });
  assertEquals(rp.ecarts.map((e) => [e.mot_reference, e.mot_ecrit, e.origine, e.nature]), [['jardin.', 'jardin', 'vue', 'ponctuation'], ['La', 'la', 'manquee', 'majuscule']]);
  // Une faute d'Ari non reprise → « inventee », mot_ecrit null.
  const rc = m.verite_evaluer({ dictation_id: a.dictation_id, statut: 'fait', ecarts: [] });
  assertEquals(rc.ecarts.map((e) => [e.origine, e.mot_ecrit]), [['inventee', null], ['inventee', null], ['inventee', null]]);
  // Écarter, compteurs.
  m.verite_evaluer({ dictation_id: l.dictees[3].dictation_id, statut: 'ecarter', raison: 'photo illisible' });
  assertEquals(m.verite_liste({}).compteurs, { total: 12, a_juger: 6, faites: 5, ecartees: 1 });
  assertEquals(m.verite_liste({ statut: 'ecarter' }).dictees[0].verite.raison, 'photo illisible');

  const id = l.dictees[5].dictation_id;
  const nonPlacee = l.dictees.find((d) => d.fautes_ari.some((f) => f.position == null));
  assertEquals(erreur(() => m.verite_evaluer({ dictation_id: nonPlacee.dictation_id, statut: 'fait' })), [409, 'ari_fault_not_placed']);
  assertEquals(erreur(() => m.verite_evaluer({ dictation_id: id, statut: 'ecarter' }))[0], 400);
  assertEquals(erreur(() => m.verite_evaluer({ dictation_id: id, statut: 'ecarter', raison: 'x', ecarts: [] }))[0], 400);
  assertEquals(erreur(() => m.verite_evaluer({ dictation_id: id, statut: 'fait', ecarts: [{ phrase_index: 0, position: 0, mot_ecrit: 'La' }] })),
    [400, "'mot_ecrit' must differ from the reference words"]);
  assertEquals(erreur(() => m.verite_evaluer({ dictation_id: id, statut: 'fait', ecarts: [
    { phrase_index: 0, position: 0, nb_mots: 2, mot_ecrit: 'x' }, { phrase_index: 0, position: 1, mot_ecrit: 'y' }] })), [400, 'two ecarts overlap']);
  assertEquals(erreur(() => m.verite_evaluer({ dictation_id: '90000000-0000-4000-8000-999999999999', statut: 'fait' })), [404, 'Unknown dictation_id']);
  assertEquals(erreur(() => m.verite_liste({ statut: 'tout' }))[0], 400);
});

// ---------- La vue entière sur un faux DOM (clavier, clics, mock) ----------
class Elt {
  constructor(tag) {
    Object.assign(this, { tagName: tag.toUpperCase(), enfants: [], className: '', _texte: '', attrs: {}, style: {}, dataset: {}, ecouteurs: {}, hidden: false, value: '', disabled: false });
    this.classList = {
      add: (c) => { if (!this.classList.contains(c)) this.className = (this.className + ' ' + c).trim(); },
      remove: (c) => { this.className = this.className.split(' ').filter((x) => x && x !== c).join(' '); },
      contains: (c) => this.className.split(' ').includes(c),
    };
  }
  get isConnected() { return true; }
  append(...n) { for (const x of n) this.enfants.push(typeof x === 'string' ? Object.assign(new Elt('#text'), { _texte: x }) : x); }
  replaceChildren(...n) { this.enfants = []; this._texte = ''; this.append(...n); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(type, f) { (this.ecouteurs[type] ||= []).push(f); }
  emettre(type, ev = {}) { return Promise.all((this.ecouteurs[type] || []).map((f) => f({ key: '', target: this, preventDefault() {}, stopPropagation() {}, ...ev }))); }
  click() { return this.emettre('click'); }
  focus() { globalThis.document.activeElement = this; }
  select() {}
  scrollIntoView() {}
  set textContent(t) { this._texte = String(t); this.enfants = []; }
  get textContent() { return this._texte + this.enfants.map((e) => e.textContent).join(''); }
  get innerHTML() { throw new Error('innerHTML interdit'); }
  tous(pred) { return [...(pred(this) ? [this] : []), ...this.enfants.flatMap((e) => e.tous(pred))]; }
  un(classe) { return this.tous((e) => e.classList.contains(classe))[0]; }
}
const attendre = async () => { for (let k = 0; k < 20; k++) await new Promise((r) => setTimeout(r, 0)); };

Deno.test('vue Dictées : tout bien vu en un clic, bascule d’un mot, ponctuation, écarter, ←, état vide', async () => {
  const { rendre } = await import('../vues/verite.js');
  const avant = globalThis.document;
  const doc = { ecouteurs: {}, createElement: (t) => new Elt(t), activeElement: null, addEventListener(type, f) { (this.ecouteurs[type] ||= []).push(f); } };
  globalThis.document = doc;
  const touche = (key, tagName = 'SECTION') => Promise.all(doc.ecouteurs.keydown.map((f) => f({ key, target: { tagName }, preventDefault() {} })));
  try {
    const veriteMock = creerVeriteMock();
    const api = creerApi({ transport: transportMock({ estConnecte: () => true, estAutorise: () => true, delaiMs: 0, verite: veriteMock }) });
    const vue = await rendre({ route: { env: 'prod', vue: 'verite', query: {} }, api, signal: new AbortController().signal });
    const carte = () => vue.un('verite-carte');
    const titre = () => carte().un('verite-titre').textContent;
    const mot = (texte) => carte().tous((e) => e.classList.contains('verite-mot') && e.textContent === texte)[0];
    const fautes = () => carte().tous((e) => e.classList.contains('verite-mot') && e.classList.contains('is-faute')).map((e) => e.textContent);
    const chiffres = () => vue.un('verite-chiffres').textContent;

    assertEquals(vue.un('page-count').textContent, '10 dictées à vérifier');
    assertEquals(chiffres(), '3 / 12 dictée en cours · 2 vérifiées · 0 écartée');
    assertEquals(titre(), 'Dictée « Le marché du samedi »');
    assertEquals(fautes(), ['allons', 'poireaux.', 'choisit']);
    assert(carte().textContent.includes('écrit : poirots.'));
    assert(vue.un('verite-ensuite').textContent.includes('Le marché du samedi'));
    assertEquals(carte().tous((e) => e.tagName === 'IMG').length, 1);
    assert(!vue.textContent.includes('data:'), 'URL jamais affichée');
    for (const c of CHILDREN) assert(!vue.textContent.includes(c.name));
    assertEquals(carte().tous((e) => e.classList.contains('verite-raison')).map((b) => b.textContent), ['Photo illisible', 'Pas la bonne dictée', 'Autre']);

    // A : Entrée = « tout bien vu » en un clic → la suivante s'ouvre.
    await touche('Enter');
    await attendre();
    assertEquals(chiffres(), '4 / 12 dictée en cours · 3 vérifiées · 0 écartée');
    assertEquals(fautes(), ['marché']);

    // B : « crient » était juste ; un clic ouvre « L'enfant a écrit », pré-rempli.
    await mot('crient').click();
    const champ = carte().un('verite-champ');
    assertEquals([champ.value, doc.activeElement], ['crient', champ]);
    assertEquals(await touche('Enter', 'INPUT'), [undefined]); // Entrée dans le champ ne valide pas
    champ.value = 'crie';
    await champ.emettre('keydown', { key: 'Enter' });
    assertEquals(fautes(), ['marché', 'crient']);
    assert(carte().textContent.includes('écrit : crie'));
    // Échap annule une saisie.
    await mot('prix').click();
    carte().un('verite-champ').value = 'pri';
    await carte().un('verite-champ').emettre('keydown', { key: 'Escape' });
    assertEquals(fautes(), ['marché', 'crient']);
    // Un mot rouge recliqué redevient juste, puis on le remet.
    await mot('marché').click();
    assertEquals(fautes(), ['crient']);
    await mot('marché').click();
    carte().un('verite-champ').value = 'marcher';
    await carte().un('verite-champ').emettre('blur');
    assertEquals(fautes(), ['marché', 'crient']);
    await carte().un('verite-valider').click();
    await attendre();
    const listeB = (await api.veriteListe('prod', paramsListe({ revoir: true }))).dictees.find((d) => d.titre === 'Le marché du samedi' && d.verite?.ecarts.some((e) => e.origine === 'manquee'));
    assertEquals(listeB.verite.ecarts.map((e) => [e.motReference, e.motEcrit, e.origine]), [['marché', 'marcher', 'vue'], ['crient', 'crie', 'manquee']]);

    // Ponctuation : badge selon la nature ; la majuscule se déclare aussi.
    assertEquals(titre(), 'Dictée « La tempête »');
    assert(carte().tous((e) => e.classList.contains('verite-nature')).map((e) => e.textContent).includes('ponctuation'));
    const la = carte().tous((e) => e.classList.contains('verite-mot') && e.dataset.phrase === '2' && e.dataset.position === '0')[0];
    await la.click();
    assertEquals(carte().un('verite-champ').value, 'La');
    carte().un('verite-champ').value = 'la';
    await carte().un('verite-champ').emettre('keydown', { key: 'Enter' });
    assertEquals(carte().tous((e) => e.classList.contains('verite-nature')).map((e) => e.textContent), ['ponctuation', 'majuscule']);
    assert(!carte().textContent.includes('ajout'), 'aucune marque « ajoutée »');

    // ← : retour à la dictée précédente, avec son verdict.
    await touche('ArrowLeft');
    assertEquals(titre(), 'Dictée « Le marché du samedi »');
    assertEquals(fautes(), ['marché', 'crient']);
    assert(carte().un('verite-statut').textContent.startsWith('Enregistré · Vérifiée · 2 fautes'));
    await touche('ArrowLeft');
    assertEquals(fautes(), ['allons', 'poireaux.', 'choisit']);

    // Écarter avec raison (toujours visible) : un clic, la suivante s'ouvre.
    await touche('Enter'); // A revalidée : rien ne change aux compteurs
    await attendre();
    assertEquals(chiffres(), '5 / 12 dictée en cours · 4 vérifiées · 0 écartée');
    assertEquals(titre(), 'Dictée « La tempête »');
    await carte().tous((e) => e.dataset.raison === 'illisible')[0].click();
    await attendre();
    assertEquals(chiffres(), '6 / 12 dictée en cours · 4 vérifiées · 1 écartée');
    // « Autre » demande une phrase, Entrée l'envoie.
    await carte().tous((e) => e.dataset.raison === 'autre')[0].click();
    const autre = carte().un('verite-phrase-autre');
    assertEquals(doc.activeElement, autre);
    autre.value = 'copie coupée';
    await autre.emettre('keydown', { key: 'Enter' });
    await attendre();
    assertEquals(chiffres(), '7 / 12 dictée en cours · 4 vérifiées · 2 écartées');

    // Fautes d'Ari non placées : montrées à part.
    assertEquals(titre(), 'Dictée « La rentrée »');
    assert(carte().un('verite-non-placees').textContent.includes('maîtresses'));
    // Le reste : tout valider jusqu'à l'état vide.
    for (let k = 0; k < 6; k++) { await touche('Enter'); await attendre(); }
    assertEquals(carte().un('verite-titre').textContent, 'Tout est vérifié');
    assertEquals(vue.un('page-count').textContent, 'Aucune dictée à vérifier');
    assert(carte().textContent.includes('10 vérifiées sur 12 · 2 écartées'));
    assertEquals(carte().tous((e) => e.tagName === 'A')[0].href, '#/prod/verite?revoir=1');
  } finally {
    globalThis.document = avant;
  }
});
