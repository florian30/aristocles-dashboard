/* ============================================================
   Mock des actions `verite_liste` et `verite_evaluer` (DICTEE-VERITE
   lot 208 ; contrat aristocles-A docs/revues/contrat-verite-dictee-
   2026-12-01.md). Formes brutes de l'Edge. Comme reecoute.js, ce mock
   a un ÉTAT : un verdict posé reste jusqu'au rechargement de la page.
   Il rejoue les règles du serveur : découpage sur les espaces, écarts
   validés (400), raccourci « tout bien vu » (409 si une faute d'Ari
   n'est pas placée), origine vue / manquée / inventée, nature.

   Douze dictées fictives de CE2-CM1, de la plus ancienne à la plus
   récente. Deux sont déjà vérifiées. Parmi les dix à juger : Ari a tout
   bien vu ; une faute manquée par Ari ; un point oublié et une majuscule
   oubliée ; une faute inventée par Ari ; une faute d'Ari non placée ;
   deux pages sans copie redressée ; une dictée de mots ; deux mots
   collés ; deux copies justes. Aucun prénom : `enfant` vaut
   « E-xxxxxx ». Les photos sont des SVG dessinés à partir du texte de
   l'enfant (aucune vraie copie).
   ============================================================ */

import { ApiError } from '../api.js';

const VALIDITE_S = 3600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUTS = ['fait', 'ecarter', 'a_faire'];
const NB_MOTS_MAX = 5;

const id = (k, prefixe = '90000000') => prefixe + '-0000-4000-8000-' + String(k).padStart(12, '0');
const mots = (texte) => texte.split(/\s+/).filter(Boolean);
const brut = (s) => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

function natureEcart(reference, ecrit) {
  if (ecrit == null || brut(ecrit) === brut(reference)) return 'mot';
  const sansSignes = (x) => String(x).normalize('NFC').split(/\s+/)
    .map((m) => m.replace(/[^\p{L}\p{N}]+/gu, '')).filter((m) => m !== '').join(' ');
  const r = sansSignes(reference);
  const e = sansSignes(ecrit);
  if (r === e) return 'ponctuation';
  if (r.toLowerCase() === e.toLowerCase()) return 'majuscule';
  return 'mot';
}

const MARCHE = [
  'Le samedi matin, nous allons au marché avec ma grand-mère.',
  'Les marchands crient le prix des pommes et des poireaux.',
  'Je porte le panier pendant qu\'elle choisit les fromages.',
  'Au retour, nous mangeons une crêpe chaude.',
];
const TEMPETE = [
  'La pluie tombe fort sur le jardin.',
  'Le vent souffle dans les branches du vieux chêne.',
  'La chatte se cache sous le lit : elle a peur.',
];
const RENTREE = [
  'Ce matin, les enfants entrent dans la cour de l\'école.',
  'La maîtresse sourit et ouvre la porte de la classe.',
];
const HIBOU = ['un hibou', 'des cailloux', 'un genou', 'des bijoux', 'un chou'];

// [titre, classe, phrases, de mots, écrits par l'enfant { 'p:pos': texte },
//  fautes d'Ari [phrase, position|null, nb_mots, segment, lecture], photos { redressee, pages }, verdict déjà posé]
const GRAINES = [
  ['Le marché du samedi', 'CE2', MARCHE, false, { '0:4': 'allon' }, [[0, 4, 1, 'allons', 'allon']], { redressee: true, pages: 1 },
    { statut: 'fait', ecarts: null }],
  ['La tempête', 'CM1', TEMPETE, false, {}, [], { redressee: true, pages: 1 }, { statut: 'fait', ecarts: [] }],
  // A : Ari a tout bien vu.
  ['Le marché du samedi', 'CE2', MARCHE, false, { '0:4': 'allon', '1:9': 'poirots.', '2:6': 'choisi' },
    [[0, 4, 1, 'allons', 'allon'], [1, 9, 1, 'poireaux.', 'poirots.'], [2, 6, 1, 'choisit', 'choisi']], { redressee: true, pages: 1 }, null],
  // B : « marcher » vu par Ari, « crie » manqué.
  ['Le marché du samedi', 'CE2', MARCHE, false, { '0:6': 'marcher', '1:2': 'crie' }, [[0, 6, 1, 'marché', 'marcher']], { redressee: true, pages: 1 }, null],
  // Ponctuation vue par Ari, majuscule manquée.
  ['La tempête', 'CM1', TEMPETE, false, { '0:6': 'jardin', '2:0': 'la' }, [[0, 6, 1, 'jardin.', 'jardin']], { redressee: true, pages: 1 }, null],
  // Faute inventée par Ari : l'enfant a bien écrit « branches ».
  ['La tempête', 'CM1', TEMPETE, false, { '1:7': 'vieu' }, [[1, 5, 1, 'branches', 'branche'], [1, 7, 1, 'vieux', 'vieu']], { redressee: true, pages: 1 }, null],
  // Une faute d'Ari non placée (segment introuvable dans le texte).
  ['La rentrée', 'CE2', RENTREE, false, { '0:4': 'entre', '1:1': 'maitresse' }, [[0, 4, 1, 'entrent', 'entre'], [1, null, 1, 'maîtresses', 'maitresse']],
    { redressee: true, pages: 1 }, null],
  // Deux pages, sans copie redressée.
  ['La tempête', 'CM1', TEMPETE, false, { '1:8': 'chène.' }, [[1, 8, 1, 'chêne.', 'chène.']], { redressee: false, pages: 2 }, null],
  // Dictée de mots.
  ['Les mots en -ou', 'CE2', HIBOU, true, { '1:1': 'caillous', '3:1': 'bijous' }, [[1, 1, 1, 'cailloux', 'caillous'], [3, 1, 1, 'bijoux', 'bijous']],
    { redressee: true, pages: 1 }, null],
  // Deux mots collés : « la cour » écrit « lacour ».
  ['La rentrée', 'CE2', RENTREE, false, { '0:6': 'lacour', '0:7': '' }, [[0, 6, 2, 'la cour', 'lacour']], { redressee: true, pages: 1 }, null],
  // Copies justes.
  ['Le marché du samedi', 'CE2', MARCHE, false, {}, [], { redressee: true, pages: 1 }, null],
  ['La rentrée', 'CE2', RENTREE, false, {}, [], { redressee: true, pages: 1 }, null],
];

// ---------- Photo factice : la copie de l'enfant, dessinée ----------

function echapper(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function lignes(texte, largeur) {
  const res = [];
  let ligne = '';
  for (const m of mots(texte)) {
    if (ligne && (ligne + ' ' + m).length > largeur) { res.push(ligne); ligne = m; } else ligne = ligne ? ligne + ' ' + m : m;
  }
  if (ligne) res.push(ligne);
  return res;
}

function svgCopie(texte, { date, page, nbPages, originale }) {
  const L = 600;
  const H = 800;
  const pas = 46;
  const corps = lignes(texte, 34).map((l, k) =>
    `<text x="92" y="${226 + k * pas}" font-family="'Segoe Script','Snell Roundhand','Comic Sans MS',cursive" font-size="25" fill="#1F2F6B">${echapper(l)}</text>`).join('');
  const reglure = Array.from({ length: 14 }, (_, k) => `<line x1="0" y1="${190 + k * pas + 46}" x2="${L}" y2="${190 + k * pas + 46}" stroke="#B9C7E6" stroke-width="1.5"/>`).join('');
  const feuille = `<rect width="${L}" height="${H}" fill="#FFFDF7"/>${reglure}<line x1="74" y1="0" x2="74" y2="${H}" stroke="#E8A3A3" stroke-width="2"/>` +
    `<text x="92" y="92" font-family="'Segoe Script','Snell Roundhand',cursive" font-size="20" fill="#1F2F6B">${echapper(date)}</text>` +
    `<text x="300" y="148" text-anchor="middle" font-family="'Segoe Script','Snell Roundhand',cursive" font-size="30" fill="#1F2F6B">Dictée${nbPages > 1 ? ' (' + page + '/' + nbPages + ')' : ''}</text>${corps}`;
  const svg = originale
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="900" viewBox="0 0 700 900"><rect width="700" height="900" fill="#8C7A64"/>` +
      `<g transform="translate(60 40) rotate(-4 300 400)"><rect x="6" y="8" width="${L}" height="${H}" fill="#5E4F3E" opacity="0.5"/>${feuille}</g>` +
      `<rect width="700" height="900" fill="#000" opacity="0.08"/></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="${H}" viewBox="0 0 ${L} ${H}">${feuille}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

// ---------- Les dictées ----------

function graines(maintenant) {
  const base = maintenant - 4 * 86400000;
  return GRAINES.map(([titre, classe, textes, deMots, ecrits, fautes, photos, verite], k) => {
    const phrases = textes.map((t, i) => ({ index: i, texte: t, mots: mots(t).map((m, p) => ({ position: p, texte: m })) }));
    const copie = phrases.map((p) => p.mots.map((m) => ecrits[p.index + ':' + m.position] ?? m.texte).filter(Boolean).join(' '));
    const lectures = new Map();
    for (const [p] of fautes) lectures.set(p, copie[p]);
    const finie = base + k * 5 * 3600000;
    const date = new Date(finie).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
    const texteCopie = copie.join(deMots ? ', ' : ' ');
    const pages = photos.pages;
    const decoupe = pages > 1 ? [copie.slice(0, 2).join(' '), copie.slice(2).join(' ')] : [texteCopie];
    const d = {
      dictation_id: id(k + 1),
      finie_le: new Date(finie).toISOString(),
      enfant: 'E-' + ['4f2a9c', '81c03d', '2b7d10', 'a03e55'][k % 4],
      classe,
      titre,
      dictee_de_mots: deMots,
      copie_de_mots: false,
      phrases: phrases.map((p) => ({ ...p, lecture_ari: lectures.get(p.index) ?? null })),
      fautes_ari: fautes.map(([p, pos, nb, seg, lecture], f) => ({
        fault_id: id((k + 1) * 100 + f + 1, '91000000'),
        phrase_index: p,
        position: pos,
        nb_mots: pos == null ? 1 : nb,
        segment_reference: seg,
        lecture_probable: lecture,
        regle_code: 'orthographe',
        type_ecart: 'lettre',
        confiance: 0.9,
        verdict: 'confirme',
        reglee_par: 'trouvee_seule',
      })),
      _photos: decoupe.map((t, i) => ({
        rang: i + 1,
        redressee: photos.redressee ? svgCopie(t, { date, page: i + 1, nbPages: pages, originale: false }) : null,
        originale: svgCopie(t, { date, page: i + 1, nbPages: pages, originale: true }),
      })),
      verite: null,
    };
    if (verite) d.verite = poser(d, { statut: verite.statut, ...(verite.ecarts ? { ecarts: verite.ecarts } : {}) }, maintenant - 86400000);
    return d;
  });
}

// ---------- Règles de `verite_evaluer` (contrat § 5) ----------

function refuser(message) {
  throw new ApiError(message, 400);
}

function poser(d, params, instant) {
  const statut = params.statut;
  const commentaire = typeof params.commentaire === 'string' && params.commentaire.trim() ? params.commentaire.trim() : null;
  const raison = statut === 'ecarter' ? params.raison.trim() : null;
  let ecarts = [];
  if (statut === 'fait') {
    const placees = d.fautes_ari.filter((f) => f.position != null);
    let envoyes = params.ecarts;
    if (envoyes == null) {
      if (placees.length !== d.fautes_ari.length) throw new ApiError('ari_fault_not_placed', 409);
      envoyes = placees.map((f) => ({ phrase_index: f.phrase_index, position: f.position, nb_mots: f.nb_mots, mot_ecrit: f.lecture_probable, fault_id: f.fault_id }));
    }
    const liees = new Set();
    ecarts = envoyes.map((e) => {
      const phrase = d.phrases[e.phrase_index];
      const nb = e.nb_mots ?? 1;
      const reference = phrase.mots.slice(e.position, e.position + nb).map((m) => m.texte).join(' ');
      let faute = e.fault_id ? d.fautes_ari.find((f) => f.fault_id === e.fault_id) : null;
      if (!faute) {
        const couvrent = placees.filter((f) => f.phrase_index === e.phrase_index && e.position < f.position + f.nb_mots && f.position < e.position + nb);
        if (couvrent.length === 1 && !liees.has(couvrent[0].fault_id)) faute = couvrent[0];
      }
      if (faute) liees.add(faute.fault_id);
      return {
        phrase_index: e.phrase_index, position: e.position, nb_mots: nb, mot_reference: reference, mot_ecrit: e.mot_ecrit,
        lecture_ari: faute ? faute.lecture_probable : null, fault_id: faute ? faute.fault_id : null, origine: faute ? 'vue' : 'manquee',
      };
    });
    for (const f of d.fautes_ari) {
      if (liees.has(f.fault_id)) continue;
      const reference = f.position == null ? f.segment_reference
        : d.phrases[f.phrase_index].mots.slice(f.position, f.position + f.nb_mots).map((m) => m.texte).join(' ');
      ecarts.push({
        phrase_index: f.phrase_index, position: f.position, nb_mots: f.nb_mots, mot_reference: reference, mot_ecrit: null,
        lecture_ari: f.lecture_probable, fault_id: f.fault_id, origine: 'inventee',
      });
    }
    for (const e of ecarts) e.nature = natureEcart(e.mot_reference, e.origine === 'inventee' ? e.lecture_ari : e.mot_ecrit);
    ecarts.sort((a, b) => a.phrase_index - b.phrase_index || (a.position ?? Infinity) - (b.position ?? Infinity));
  }
  return { statut, raison, commentaire, evalue_le: new Date(instant).toISOString(), ecarts };
}

function verifier(d, params) {
  if (!STATUTS.includes(params.statut)) refuser("'statut' must be one of 'fait', 'ecarter', 'a_faire'");
  if (params.statut === 'ecarter' && (typeof params.raison !== 'string' || !params.raison.trim() || params.raison.length > 200)) {
    refuser("'raison' is required with 'ecarter' (1-200 characters)");
  }
  if (params.commentaire != null && (typeof params.commentaire !== 'string' || params.commentaire.length > 2000)) {
    refuser("'commentaire' must be a string of at most 2000 characters");
  }
  if (params.ecarts == null) return;
  if (params.statut !== 'fait') refuser("'ecarts' only with 'fait'");
  if (!Array.isArray(params.ecarts) || params.ecarts.length > 300) refuser("'ecarts' must be an array of at most 300 items");
  const pris = new Map();
  for (const e of params.ecarts) {
    const phrase = d.phrases[e?.phrase_index];
    if (!Number.isInteger(e?.phrase_index) || !phrase) refuser("'phrase_index' is not a sentence of this dictation");
    const nb = e.nb_mots ?? 1;
    if (!Number.isInteger(nb) || nb < 1 || nb > NB_MOTS_MAX) refuser("'nb_mots' must be an integer from 1 to 5");
    if (!Number.isInteger(e.position) || e.position < 0 || e.position + nb > phrase.mots.length) refuser("'position' is not a word of this sentence");
    if (typeof e.mot_ecrit !== 'string' || e.mot_ecrit.length > 200) refuser("'mot_ecrit' must be a string of at most 200 characters");
    const reference = phrase.mots.slice(e.position, e.position + nb).map((m) => m.texte).join(' ');
    if (brut(e.mot_ecrit) === brut(reference)) refuser("'mot_ecrit' must differ from the reference words");
    if (e.fault_id != null && !d.fautes_ari.some((f) => f.fault_id === e.fault_id)) refuser("'fault_id' is not a fault of this dictation");
    const occupes = pris.get(e.phrase_index) || new Set();
    for (let k = e.position; k < e.position + nb; k++) {
      if (occupes.has(k)) refuser('two ecarts overlap');
      occupes.add(k);
    }
    pris.set(e.phrase_index, occupes);
  }
}

const aJuger = (d) => !d.verite || d.verite.statut === 'a_faire';

export function creerVeriteMock({ maintenant = () => Date.now() } = {}) {
  const dictees = graines(maintenant());

  return {
    verite_liste(params = {}) {
      const page = params.page ?? 1;
      const parPage = params.par_page ?? 20;
      if (!Number.isInteger(page) || page < 1) refuser("'page' must be an integer >= 1");
      if (!Number.isInteger(parPage) || parPage < 1) refuser("'par_page' must be an integer >= 1");
      if (params.statut != null && !['a_juger', 'fait', 'ecarter'].includes(params.statut)) refuser("'statut' must be one of 'a_juger', 'fait', 'ecarter'");
      const taille = Math.min(parPage, 50);
      const ordre = [...dictees.filter(aJuger), ...dictees.filter((d) => !aJuger(d))];
      const filtrees = ordre.filter((d) => !params.statut || (params.statut === 'a_juger' ? aJuger(d) : d.verite?.statut === params.statut));
      const debut = (page - 1) * taille;
      return {
        compteurs: {
          total: dictees.length,
          a_juger: dictees.filter(aJuger).length,
          faites: dictees.filter((d) => d.verite?.statut === 'fait').length,
          ecartees: dictees.filter((d) => d.verite?.statut === 'ecarter').length,
        },
        nb_resultats: filtrees.length,
        page,
        par_page: taille,
        nb_pages: Math.ceil(filtrees.length / taille),
        validite_s: VALIDITE_S,
        expire_le: new Date(maintenant() + VALIDITE_S * 1000).toISOString(),
        dictees: filtrees.slice(debut, debut + taille).map(({ _photos, ...d }, i) => ({
          ...d,
          rang: debut + i + 1,
          photos: _photos,
          verite: d.verite ? structuredClone(d.verite) : null,
        })),
      };
    },

    verite_evaluer(params = {}) {
      if (typeof params.dictation_id !== 'string' || !UUID.test(params.dictation_id)) refuser("'dictation_id' is required and must be a uuid");
      const d = dictees.find((x) => x.dictation_id === params.dictation_id);
      if (!d) throw new ApiError('Unknown dictation_id', 404);
      verifier(d, params);
      d.verite = poser(d, params, maintenant());
      return { dictation_id: d.dictation_id, ...structuredClone(d.verite) };
    },
  };
}
