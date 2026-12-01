/* ============================================================
   Aristocles — Page « Dictées » : la vérité des dictées
   (DICTEE-VERITE lot 208, actions `verite_liste` et `verite_evaluer`,
   contrat aristocles-A docs/revues/contrat-verite-dictee-2026-12-01.md).
   Florian regarde la photo de la copie et juge, mot par mot, ce que
   l'enfant a vraiment écrit. Les mots sont pré-marqués avec les fautes
   d'Ari ; « Valider » en un clic quand Ari a tout bien vu.
   Ce module est PUR (testé sous Deno) : adaptateurs, marques (fautes
   posées sur les mots), ce qui part à l'Edge, compteurs, raccourcis.
   Le DOM est dans vues/verite.js.
   Le serveur découpe les mots ; l'écran ne redécoupe JAMAIS.
   Jamais de prénom : l'Edge ne donne que `enfant` = « E-xxxxxx ».
   Les URLs signées (1 h) ne sont jamais en cache ni affichées.
   ============================================================ */

export const PAR_PAGE = 50;
export const STATUTS = ['fait', 'ecarter', 'a_faire'];
export const NATURES = ['mot', 'ponctuation', 'majuscule'];
export const LIMITE_RAISON = 200;

// Raisons de « À écarter », toujours visibles (décision de Florian,
// 01-12). Le libellé part tel quel dans `raison` ; « autre » y ajoute la
// phrase libre : « autre : … ».
export const RAISONS_ECARTER = [
  { cle: 'illisible', libelle: 'photo illisible', bouton: 'Photo illisible' },
  { cle: 'pas_la_bonne', libelle: 'pas la bonne dictée', bouton: 'Pas la bonne dictée' },
  { cle: 'autre', libelle: 'autre', bouton: 'Autre' },
];

// Badge d'un écart selon `nature` : rien pour un mot (le cas courant).
export const LIBELLE_NATURE = { mot: null, ponctuation: 'ponctuation', majuscule: 'majuscule' };

const tableau = (v) => (Array.isArray(v) ? v : []);
const texte = (v) => (typeof v === 'string' ? v : '');
const texteOuNull = (v) => (typeof v === 'string' && v ? v : null);
const entier = (v, defaut = 0) => (Number.isFinite(Number(v)) && v !== null ? Number(v) : defaut);
const entierOuNull = (v) => (v == null || !Number.isInteger(Number(v)) ? null : Number(v));
const nombreOuNull = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

// ---------- Adaptateurs ----------

function adapterEcart(e) {
  return {
    phraseIndex: entier(e.phrase_index),
    position: entierOuNull(e.position),
    nbMots: Math.max(1, entier(e.nb_mots, 1)),
    motReference: texte(e.mot_reference),
    motEcrit: typeof e.mot_ecrit === 'string' ? e.mot_ecrit : null, // null : faute inventée
    lectureAri: texteOuNull(e.lecture_ari),
    faultId: texteOuNull(e.fault_id),
    origine: texteOuNull(e.origine),
    nature: NATURES.includes(e.nature) ? e.nature : 'mot',
  };
}

export function adapterVerite(v) {
  if (!v || typeof v !== 'object' || !STATUTS.includes(v.statut)) return null;
  return {
    statut: v.statut,
    raison: v.statut === 'ecarter' ? texteOuNull(v.raison) : null,
    commentaire: texteOuNull(v.commentaire),
    evalueLe: texteOuNull(v.evalue_le),
    ecarts: tableau(v.ecarts).filter((e) => e && typeof e === 'object').map(adapterEcart),
  };
}

function adapterPhrase(p, k) {
  return {
    index: entier(p.index, k),
    texte: texte(p.texte),
    mots: tableau(p.mots).filter((m) => m && typeof m === 'object')
      .map((m, i) => ({ position: entier(m.position, i), texte: texte(m.texte) })),
    lectureAri: texteOuNull(p.lecture_ari),
  };
}

function adapterFaute(f) {
  const position = entierOuNull(f.position);
  return {
    faultId: texte(f.fault_id),
    phraseIndex: entier(f.phrase_index),
    position,
    nbMots: position == null ? 1 : Math.max(1, entier(f.nb_mots, 1)),
    segmentReference: texte(f.segment_reference),
    lectureProbable: texte(f.lecture_probable),
    regleCode: texteOuNull(f.regle_code),
    typeEcart: texteOuNull(f.type_ecart),
    confiance: nombreOuNull(f.confiance),
    verdict: texteOuNull(f.verdict),
    regleePar: texteOuNull(f.reglee_par),
  };
}

function adapterDictee(d) {
  return {
    dictationId: texte(d.dictation_id),
    rang: entierOuNull(d.rang),
    finieLe: texteOuNull(d.finie_le),
    enfant: texteOuNull(d.enfant),
    classe: texteOuNull(d.classe),
    titre: texteOuNull(d.titre),
    dicteeDeMots: d.dictee_de_mots === true,
    copieDeMots: d.copie_de_mots === true,
    phrases: tableau(d.phrases).filter((p) => p && typeof p === 'object').map(adapterPhrase),
    fautesAri: tableau(d.fautes_ari).filter((f) => f && typeof f === 'object').map(adapterFaute),
    photos: tableau(d.photos).filter((p) => p && typeof p === 'object')
      .map((p, k) => ({ rang: entier(p.rang, k + 1), redressee: texteOuNull(p.redressee), originale: texteOuNull(p.originale) })),
    verite: adapterVerite(d.verite),
  };
}

export function adapterVeriteListe(data) {
  const c = data.compteurs || {};
  return {
    compteurs: { total: entier(c.total), aJuger: entier(c.a_juger), faites: entier(c.faites), ecartees: entier(c.ecartees) },
    nbResultats: entier(data.nb_resultats),
    page: entier(data.page, 1),
    parPage: entier(data.par_page, PAR_PAGE),
    nbPages: entier(data.nb_pages),
    validiteS: nombreOuNull(data.validite_s),
    expireLe: texteOuNull(data.expire_le),
    dictees: tableau(data.dictees).filter((d) => d && typeof d === 'object').map(adapterDictee),
  };
}

// ---------- Textes et nature (règles copiées du serveur, lot 200) ----------

// Le texte tel quel, pour comparer : NFC, espaces resserrés. Ponctuation
// et casse COMPTENT (contrat § 3 bis).
export function brut(s) {
  return String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

// Ce que touche un écart (contrat § 3 bis). Le serveur la calcule et la
// rend sur les écarts enregistrés ; l'écran la recalcule seulement pour
// le badge d'une faute pas encore enregistrée. Jamais envoyée.
export function natureEcart(reference, ecrit) {
  if (ecrit == null || brut(ecrit) === brut(reference)) return 'mot';
  const sansSignes = (x) => String(x).normalize('NFC').split(/\s+/)
    .map((m) => m.replace(/[^\p{L}\p{N}]+/gu, '')).filter((m) => m !== '').join(' ');
  const r = sansSignes(reference);
  const e = sansSignes(ecrit);
  if (r === e) return 'ponctuation';
  if (r.toLowerCase() === e.toLowerCase()) return 'majuscule';
  return 'mot';
}

// Les mots de référence couverts, joints par une espace (comme le serveur).
export function motsReference(dictee, phraseIndex, position, nbMots = 1) {
  const phrase = dictee.phrases.find((p) => p.index === phraseIndex);
  if (!phrase) return '';
  return phrase.mots.filter((m) => m.position >= position && m.position < position + nbMots).map((m) => m.texte).join(' ');
}

// ---------- Marques : les fautes posées sur les mots ----------
// Une marque = { phraseIndex, position, nbMots, motEcrit, faultId }.
// Rien ne distingue à l'écran une faute d'Ari d'une faute ajoutée par
// Florian (décision 3) : `origine` vit en base seulement.

export function fautesPlacees(dictee) {
  return dictee.fautesAri.filter((f) => f.position != null);
}

export function fautesNonPlacees(dictee) {
  return dictee.fautesAri.filter((f) => f.position == null);
}

const trier = (marques) => [...marques].sort((a, b) => a.phraseIndex - b.phraseIndex || a.position - b.position);

// Ce qu'Ari a vu, tel quel : le point de départ d'une dictée à juger.
export function marquesAri(dictee) {
  return trier(fautesPlacees(dictee).map((f) => ({
    phraseIndex: f.phraseIndex, position: f.position, nbMots: f.nbMots, motEcrit: f.lectureProbable, faultId: f.faultId,
  })));
}

// Pré-remplissage : le verdict déjà posé (« fait »), sinon les fautes
// d'Ari. Une faute « inventée » (Ari s'est trompé) reste un mot juste.
export function marquesInitiales(dictee) {
  const v = dictee.verite;
  if (v && v.statut === 'fait') {
    return trier(v.ecarts.filter((e) => e.origine !== 'inventee' && e.position != null && e.motEcrit != null).map((e) => ({
      phraseIndex: e.phraseIndex, position: e.position, nbMots: e.nbMots, motEcrit: e.motEcrit, faultId: e.faultId,
    })));
  }
  return marquesAri(dictee);
}

export function marqueSur(marques, phraseIndex, position) {
  return marques.find((m) => m.phraseIndex === phraseIndex && position >= m.position && position < m.position + m.nbMots) || null;
}

// Le mot redevient juste (toute la marque qui le couvre).
export function retirerMarque(marques, phraseIndex, position) {
  const m = marqueSur(marques, phraseIndex, position);
  return m ? marques.filter((x) => x !== m) : marques;
}

// Pose (ou corrige) la faute d'un mot. Une marque existante garde sa
// largeur et sa faute d'Ari ; un mot juste devient une marque d'un mot.
// Un texte identique au mot de référence (ponctuation et casse
// comprises) n'est pas une faute : le mot redevient juste.
export function poserMarque(dictee, marques, phraseIndex, position, motEcrit) {
  const ancienne = marqueSur(marques, phraseIndex, position);
  const base = ancienne || { phraseIndex, position, nbMots: 1, faultId: null };
  const reste = ancienne ? marques.filter((x) => x !== ancienne) : marques;
  const ecrit = String(motEcrit ?? '').normalize('NFC').trim();
  if (brut(ecrit) === brut(motsReference(dictee, base.phraseIndex, base.position, base.nbMots))) return reste;
  return trier([...reste, { ...base, motEcrit: ecrit }]);
}

// Ari a-t-il tout bien vu ? Les marques valent exactement ses fautes
// placées, chacune avec sa lecture, et aucune faute n'est hors du texte.
export function estToutBienVu(dictee, marques) {
  if (fautesNonPlacees(dictee).length) return false;
  const ari = marquesAri(dictee);
  if (ari.length !== marques.length) return false;
  const cle = (m) => [m.phraseIndex, m.position, m.nbMots, brut(m.motEcrit)].join('|');
  const vus = new Set(ari.map(cle));
  return marques.every((m) => vus.has(cle(m)));
}

// Ce qui part à `verite_evaluer` pour « Valider ». Ari a tout bien vu :
// un seul appel sans `ecarts` (contrat § 5, cas 1). Sinon la liste
// COMPLÈTE des vrais écarts (cas 2) ; `[]` = la copie est juste.
export function paramsValider(dictee, marques) {
  if (estToutBienVu(dictee, marques)) return { dictation_id: dictee.dictationId, statut: 'fait' };
  return {
    dictation_id: dictee.dictationId,
    statut: 'fait',
    ecarts: trier(marques).map((m) => {
      const e = { phrase_index: m.phraseIndex, position: m.position, nb_mots: m.nbMots, mot_ecrit: m.motEcrit };
      if (m.faultId) e.fault_id = m.faultId;
      return e;
    }),
  };
}

// Texte de `raison` pour une dictée écartée, ou null sans raison.
export function raisonEcarter(cle, phraseAutre) {
  const r = RAISONS_ECARTER.find((x) => x.cle === cle);
  if (!r) return null;
  const phrase = r.cle === 'autre' ? String(phraseAutre || '').trim().replace(/\s+/g, ' ') : '';
  return (phrase ? r.libelle + ' : ' + phrase : r.libelle).slice(0, LIMITE_RAISON);
}

// Inverse : la raison d'une dictée déjà écartée. Un texte inconnu est lu comme « autre ».
export function raisonDepuisTexte(raison) {
  const c = String(raison || '').trim();
  if (!c) return { cle: null, phraseAutre: '' };
  for (const r of RAISONS_ECARTER) if (r.cle !== 'autre' && c === r.libelle) return { cle: r.cle, phraseAutre: '' };
  const m = /^autre(?:\s*:\s*(.*))?$/s.exec(c);
  return { cle: 'autre', phraseAutre: m ? (m[1] || '') : c };
}

export function paramsEcarter(dictee, cle, phraseAutre) {
  const raison = raisonEcarter(cle, phraseAutre);
  return raison ? { dictation_id: dictee.dictationId, statut: 'ecarter', raison } : null;
}

// ---------- Compteurs et parcours ----------

const groupe = (statut) => (statut === 'fait' ? 'faites' : statut === 'ecarter' ? 'ecartees' : 'aJuger');

// Compteurs après un verdict (sans recharger) : `avant` est le statut
// d'avant (null = jamais jugée).
export function compteursApres(c, avant, apres) {
  const n = { ...c };
  n[groupe(avant)] -= 1;
  n[groupe(apres)] += 1;
  return n;
}

export function progression(c) {
  if (!c.total) return 0;
  return Math.min(100, Math.round(((c.faites + c.ecartees) / c.total) * 1000) / 10);
}

export const estJugee = (d) => Boolean(d.verite && d.verite.statut !== 'a_faire');

// Première dictée à ouvrir : la 1re à juger, sinon la 1re.
export function indexInitial(dictees) {
  const k = dictees.findIndex((d) => !estJugee(d));
  return k >= 0 ? k : dictees.length ? 0 : null;
}

// Après un verdict : la 1re à juger qui suit (puis celles d'avant),
// sinon null (tout est fait). En mode « revoir », la suivante tout court.
export function indexSuivant(dictees, index, { revoir = false } = {}) {
  for (let k = index + 1; k < dictees.length; k++) if (revoir || !estJugee(dictees[k])) return k;
  if (!revoir) for (let k = 0; k < index; k++) if (!estJugee(dictees[k])) return k;
  return null;
}

// Filtres du hash : `revoir=1` montre aussi les dictées déjà jugées.
export function filtresDepuisQuery(query = {}) {
  return { revoir: query.revoir === '1' };
}

export function paramsListe({ revoir = false } = {}, page = 1) {
  return revoir ? { page, par_page: PAR_PAGE } : { page, par_page: PAR_PAGE, statut: 'a_juger' };
}

// Raccourci clavier → action, ou null. Rien dans un champ de saisie,
// ni avec Ctrl / Cmd / Alt. Entrée sur un bouton ou un lien : le
// navigateur le clique déjà.
export function raccourci(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const cible = e.target;
  const tag = cible && cible.tagName ? String(cible.tagName).toLowerCase() : '';
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || (cible && cible.isContentEditable)) return null;
  if (e.key === 'ArrowLeft') return 'precedente';
  if (e.key === 'Enter') return tag === 'button' || tag === 'a' ? null : 'valider';
  const k = String(e.key || '').toLowerCase();
  if (k === 'o') return 'originale';
  return null;
}

export function messageErreurVerite(e, env) {
  if (e && e.status === 400) return 'Pas encore disponible sur ' + env + ' (Edge à mettre à jour), ou demande refusée : ' + e.message;
  if (e && e.status === 409 && e.message === 'ari_faults_changed') return 'La copie a été relue entre-temps : rechargez la page, puis refaites cette dictée.';
  if (e && e.status === 409 && e.message === 'ari_fault_not_placed') return 'Une faute d’Ari n’est pas placée : marquez les mots, puis validez.';
  if (e && e.status === 404) return 'Cette dictée n’est plus disponible. Rechargez la page.';
  return 'Échec' + (e && e.status ? ' (erreur ' + e.status + ')' : '') + (e && e.message ? ' : ' + e.message : '');
}
