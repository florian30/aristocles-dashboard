/* ============================================================
   Aristocles — Accès aux données de l'Edge `dashboard`
   POST {url}/functions/v1/dashboard, corps { action, params },
   en-têtes Authorization: Bearer <access_token> + apikey (anon).
   Réponses : 401 { error } (jeton absent/invalide), 403 { error }
   (compte non autorisé), sinon le JSON de l'action.

   Ce module ne dépend ni du DOM ni de supabase-js : le jeton
   est fourni par une fonction injectée (auth.js), le transport
   est remplaçable (mock/). Les adaptateurs traduisent les formes
   Edge en formes de vue et sont testés sous Deno.

   Formes de retour :
   sessions(env, from, to, childId) → { seances: [{ id, date, time, childId,
     childName, mode, status, theme, durationMin, exerciseCount }] (récentes
     d'abord), sansEchange }
   Séances sans échange (lot SÉANCES) : session, journee, apercu, enfants
     et enfant les écartent sauf options.avecSansEchange (→ param
     `avec_sans_echange: true`) ; `sansEchange` est leur nombre dans la
     plage, null si l'Edge de l'environnement ne le renvoie pas encore.
   Comptes de test internes (contrat v2.8 § 1.10) : session, journee,
     apercu, sante, enfants, retours et coach reçoivent `avec_internes: true` si
     options.avecInternes ; sinon rien n'est posé (une Edge d'avant le
     paramètre l'ignore, celle d'après écarte les internes par défaut).
     `enfant` n'écarte pas : la fiche dit `identite.compteInterne`.
   detail(env, sessionId) → { …, resume, homework, consignes[], ecrans[]
     (avec interactions[], dictee, premiereActiviteAt, reponses[] ; dans l'ordre reçu,
     l'Edge les trie par 1re activité), acquisitions[], evenements[] } ou null
   photosSeance(env, sessionId) → voir adapterPhotosSeance, JAMAIS mis en
     cache (URLs signées d'1 h) ; null pour une séance inconnue
   voixSeance(env, sessionId) → voir adapterVoixSeance (prises de voix de
     l'enfant, contrat v2.9 § 2.16), JAMAIS mis en cache (URLs signées
     d'1 h) ; null pour une séance inconnue
   questionsAri(env, childId, date) → voir adapterQuestionsAri (mot à mot
     de « Pose-moi des questions » d'un jour, contrat v2.11 § 2.17),
     JAMAIS mis en cache (URLs signées d'1 h) ; null pour un enfant inconnu
   enfants(env, from?, to?) → voir adapterEnfants (Familles)
   enfant(env, childId, from?, to?) → voir adapterEnfant ou null
   tour(env, generationId) → voir adapterTour ou null
   photo(env, interactionId) → { url, expireLe, nomFichier }, JAMAIS
     mis en cache (URL signée de 5 min) ; 404 `photo_purgee` propagé
   journee(env, date) → voir adapterJournee (La veille)
   apercu(env, from, to) → voir adapterApercu (Vue d'ensemble)
   sante(env, from, to) → voir adapterSante (Santé & coûts)
   veille(env, jours) → voir adapterVeille (Incidents : familles F1-F8,
     série par jour, lignes de la vue ; `jours` entier 1..92)
   retours(env, {from?, to?, statut?}) → voir adapterRetours (page Retours ;
     compteurs sur toute la fenêtre, 92 derniers jours par défaut)
   coach(env, from?, to?) → voir adapterCoach (ui/coach.js, « Demandez à
     Ari », contrat v2.18 § 2.22 : par compte parent, compteurs du mois,
     conversations avec ou sans enfant ; `avec_internes` comme retours)
   retour(env, retourId) → voir adapterRetour ou null, JAMAIS mis en cache
     (URL signée d'1 h de la capture)
   retourStatut(env, retourId, statut, refRegistre?) → { id, statut,
     refRegistre } ; la seule écriture de l'Edge `dashboard`, hors cache,
     et elle vide le cache de l'env (liste et pastille à jour)
   reecouteListe(env, params) → voir adapterReecouteListe (ui/reecoute.js,
     contrat § 2.18 : toutes les prises de voix gardées, page par page),
     JAMAIS mis en cache (URLs signées d'1 h)
   reecouteEvaluer(env, params) → { priseId, verdict, bonTexte,
     commentaire, evalueLe } (§ 2.19, écriture, hors cache)
   veriteListe(env, params) → voir adapterVeriteListe (ui/verite.js,
     contrat vérité des dictées § 4 : dictées à juger puis jugées, page
     par page), JAMAIS mis en cache (URLs signées d'1 h des photos)
   veriteEvaluer(env, params) → { dictationId, statut, raison,
     commentaire, evalueLe, ecarts } (§ 5, écriture, hors cache)
   console.* → Edge `notifs_console` (rubrique Messages), JAMAIS en
     cache : écritures, envois, et des lectures qui doivent être fraîches.
     Formes de l'Edge rendues telles quelles (snake_case), complétées des
     valeurs par défaut (adapterResultats, adapterMessages). Un refus garde
     son corps sur ApiError.donnees (409 doublon / en_cours / deja_partie).
   Pour ces actions, les jours sont des jours civils de Paris
   ('AAAA-MM-JJ') ; from/to sont convertis en bornes ISO (≤ 92 j).
   ============================================================ */

import { CACHE_TTL_MS, ENVS, urlEdge } from './config.js';
import { dateLocale, enMinutes, heureLocale } from './ui/format.js';
import { bornesParis, heureParis } from './ui/paris.js';
import { adapterLlm } from './ui/unites.js';
import { adapterTourDeroule } from './ui/deroule.js';
import { adapterReponsesExercices } from './ui/reponses.js';
import { adapterEvaluation, adapterReecouteListe } from './ui/reecoute.js';
import { adapterVerite, adapterVeriteListe } from './ui/verite.js';
import { adapterCoach, adapterConversationCoach } from './ui/coach.js';

export class ApiError extends Error {
  constructor(message, status, donnees = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status; // 0 = serveur injoignable
    // Corps JSON de la réponse d'erreur : un 409 de `notifs_console`
    // porte la campagne en cause, l'écran en a besoin.
    this.donnees = donnees;
  }
}

export function estAnnulation(e) {
  return e && e.name === 'AbortError';
}

// ---------- Cache mémoire (env, action, params) ----------

export function cleCache(env, action, params) {
  const tries = Object.keys(params || {}).sort().map((k) => [k, params[k]]);
  return JSON.stringify([env, action, tries]);
}

export function creerCache({ ttlMs = CACHE_TTL_MS, maintenant = () => Date.now() } = {}) {
  const entrees = new Map();
  return {
    lire(cle) {
      const e = entrees.get(cle);
      if (!e) return undefined;
      if (maintenant() - e.a > ttlMs) {
        entrees.delete(cle);
        return undefined;
      }
      return e.valeur;
    },
    ecrire(cle, valeur) {
      entrees.set(cle, { a: maintenant(), valeur });
    },
    viderEnv(env) {
      for (const cle of entrees.keys()) if (JSON.parse(cle)[0] === env) entrees.delete(cle);
    },
  };
}

// ---------- Transport HTTP ----------

// obtenirJeton(env) → access_token courant (ou null).
// options.edge : 'dashboard' (défaut) ou 'notifs_console'.
export function transportHttp(obtenirJeton, fetchImpl = (...a) => fetch(...a)) {
  return async (env, action, params, { signal, edge = 'dashboard' } = {}) => {
    const jeton = await obtenirJeton(env);
    if (!jeton) throw new ApiError('Session absente — reconnectez-vous.', 401);
    let reponse;
    try {
      reponse = await fetchImpl(urlEdge(env, edge), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + jeton,
          apikey: ENVS[env].anonKey,
        },
        body: JSON.stringify({ action, params }),
        signal,
      });
    } catch (e) {
      if (estAnnulation(e)) throw e;
      throw new ApiError('Impossible de contacter le serveur ' + env + '.', 0);
    }
    let donnees = null;
    try { donnees = await reponse.json(); } catch (_) { /* réponse non JSON */ }
    if (!reponse.ok) {
      const message = (donnees && donnees.error) || 'Erreur serveur (' + reponse.status + ')';
      throw new ApiError(message, reponse.status, donnees);
    }
    return donnees;
  };
}

// ---------- Adaptateurs forme Edge → forme vue ----------

// 'AAAA-MM-JJ' inclusifs → bornes ISO de journée locale.
function borneJour(dateStr, suffixe, nom) {
  const d = new Date(dateStr + suffixe);
  if (isNaN(d.getTime())) throw new ApiError("Date '" + nom + "' invalide.", 400);
  return d.toISOString();
}

export function paramsPlage(from, to) {
  const params = {};
  if (from) params.from = borneJour(from, 'T00:00:00', 'from');
  if (to) params.to = borneJour(to, 'T23:59:59.999', 'to');
  return params;
}

// Nombre de séances sans échange écartées ; null = Edge pas encore à jour.
const nbSansEchange = (data) => (typeof data.seances_sans_echange === 'number' ? data.seances_sans_echange : null);

export function adapterSessions(data) {
  return { seances: adapterListeSessions(data), sansEchange: nbSansEchange(data) };
}

function adapterListeSessions(data) {
  return (data.sessions || []).map((s) => ({
    id: s.id,
    date: dateLocale(s.started_at),
    time: heureLocale(s.started_at),
    childId: s.child_id,
    childName: s.first_name,
    mode: s.mode,
    status: s.status,
    theme: s.theme_libelle || null,
    durationMin: enMinutes(s.duration_seconds),
    exerciseCount: s.exercises,
  }));
}

// Une ligne `interaction` (§ 2.3) : le mot à mot d'un écran.
export function adapterInteraction(i) {
  return {
    id: i.id,
    position: i.position,
    type: i.type,
    locuteur: i.locuteur || null,
    texte: i.contenu_texte ?? null,
    createdAt: i.created_at || null,
    generationId: i.llm_generation_id || null,
    modele: i.modele_llm_utilise || null,
    aPhoto: i.a_photo === true,
    metadata: i.metadata ?? null,
    tour: Number.isInteger(i.tour) ? i.tour : null, // DEROULE-COMPLET
  };
}

export function adapterDetail(data) {
  const s = data.session;
  const ecrans = (data.ecrans || []).map((e) => ({
    id: e.id || null,
    position: e.position,
    type: e.type,
    synthese: e.synthese_redigee || null,
    statutFermeture: e.statut_fermeture || null,
    pouce: e.pouce_enfant || null,
    exercices: (e.exercices || []).map((x) => ({
      id: x.id,
      enonce: x.enonce || null,
      resultat: x.resultat,
      origine: x.origine,
      dureeSec: x.duree_secondes,
      notions: x.notions || [],
    })),
    interactions: tableau(e.interactions).map(adapterInteraction)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    dictee: e.dictee ? adapterDictee(e.dictee) : null,
    premiereActiviteAt: e.premiere_activite_at || null,
    // DASH-REPONSES-UI (contrat v2.14) : absent d'une Edge plus ancienne → [].
    reponses: adapterReponsesExercices(e.reponses_exercices),
  }));
  return {
    id: s.id,
    date: dateLocale(s.started_at),
    time: heureLocale(s.started_at),
    childId: s.child_id,
    childName: s.first_name,
    classe: s.classe || null,
    mode: s.mode,
    status: s.status,
    theme: s.theme_libelle || null,
    notion: s.notion_principale || null,
    durationMin: enMinutes(s.duration_seconds),
    endedAt: s.ended_at || null,
    cloture: s.cloture ? { soldeeAt: s.cloture.soldee_at || null, motif: s.cloture.motif || null } : null,
    exerciseCount: ecrans.reduce((acc, e) => acc + e.exercices.length, 0),
    resume: data.resume_seance || null,
    homework: data.homework ? adapterDevoir(data.homework) : null,
    consignes: adapterConsignes(ecrans),
    ecrans,
    acquisitions: (data.acquisitions || []).map((a) => ({
      notion: a.notion || null,
      maitrise: a.statut_maitrise,
      vuEnClasse: a.statut_vu_en_classe,
      majDate: a.derniere_mise_a_jour ? dateLocale(a.derniere_mise_a_jour) : null,
    })),
    evenements: (data.evenements ?? []).map((e) => ({
      seq: e.seq,
      type: e.type,
      ts: e.client_ts,
      ecranType: e.ecran_type || null,
      exerciseId: e.exercise_id || null,
      detail: e.detail ?? null,
    })),
    // DEROULE-COMPLET (contrat v2.10) : absent d'une Edge plus ancienne → [].
    deroule: tableau(data.deroule).map(adapterTourDeroule),
  };
}

// Consignes de devoirs (DASH-4), par position d'écran : celles qu'a vues
// l'enfant. `exercice_presente` porte le texte (corrigé le cas échéant),
// l'original lu sur la photo dans metadata.enonce_origine. `origine` n'est
// rempli que s'il diffère du texte (seule la matière a pu être corrigée).
export function adapterConsignes(ecrans) {
  return ecrans
    .filter((e) => e.type === 'exercice')
    .map((e) => {
      const presente = e.interactions.find((i) => i.type === 'exercice_presente');
      const m = presente?.metadata || {};
      const retiree = e.statutFermeture === 'retire_par_enfant';
      if (!presente && !retiree) return null;
      const texte = presente?.texte ?? e.exercices[0]?.enonce ?? null;
      const origine = typeof m.enonce_origine === 'string' && m.enonce_origine !== texte ? m.enonce_origine : null;
      return {
        ecranId: e.id,
        position: e.position,
        texte,
        origine,
        matiere: typeof m.matiere === 'string' ? m.matiere : null,
        corrigee: m.corrige_par_enfant === true,
        ajoutee: m.ajoute_par_enfant === true,
        retiree,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.position - b.position);
}

// ---------- Adaptateurs contrat v2 (journee, apercu, sante) ----------

const nombreOuNull = (v) => (v == null ? null : Number(v));
const tableau = (v) => (Array.isArray(v) ? v : []);

// Bloc `ia` (§ 2.8) : volumes dans l'unité du rôle, coût null = inconnu.
export function adapterIa(ia) {
  if (!ia) return { appels: 0, echecs: 0, eur: null, appelsCoutInconnu: 0, parRole: [] };
  return {
    appels: ia.appels || 0,
    echecs: ia.echecs || 0,
    eur: nombreOuNull(ia.cout_total_eur),
    appelsCoutInconnu: ia.appels_cout_inconnu || 0,
    parRole: tableau(ia.par_role).map((r) => ({
      role: r.role,
      unite: r.unite || 'token',
      appels: r.appels || 0,
      echecs: r.echecs || 0,
      p50: nombreOuNull(r.latence_p50_ms),
      p95: nombreOuNull(r.latence_p95_ms),
      eur: nombreOuNull(r.cout_eur),
      appelsCoutInconnu: r.appels_cout_inconnu || 0,
      volumeEntree: nombreOuNull(r.volume_input),
      volumeSortie: nombreOuNull(r.volume_output),
    })),
  };
}

function adapterErreurClient(e) {
  return {
    type: e.type || null,
    zone: e.zone || null,
    ecran: e.ecran || null,
    version: e.app_version || null,
    plateforme: e.plateforme || null,
    nb: e.nb || 0,
    derniere: e.derniere_occurrence || null,
    pile: e.exemple_pile || null,
  };
}

function adapterVersion(v) {
  return {
    version: v.app_version || null,
    build: v.app_build ?? null,
    plateforme: v.plateforme || null,
    enfants: v.enfants || 0,
    lancements: v.lancements || 0,
    dernierVu: v.dernier_vu || null,
  };
}

function adapterIncidents(i) {
  return {
    parType: tableau(i && i.par_type).map((t) => ({ type: t.type, nb: t.nb || 0 })),
    recents: tableau(i && i.recents).map((r) => ({
      sessionId: r.session_id || null,
      type: r.type,
      ecranType: r.ecran_type || null,
      ts: r.client_ts || null,
      detail: r.detail ?? null,
    })),
  };
}

function adapterEchecIa(e) {
  return {
    generationId: e.llm_generation_id || null,
    childId: e.child_id || null,
    role: e.role,
    modele: e.modele || null,
    erreur: e.erreur || null,
    createdAt: e.created_at || null,
  };
}

// Devoir (§ 2.5 `devoirs[]`, § 2.3 `homework`).
export function adapterDevoir(d) {
  return {
    id: d.id,
    sessionId: d.session_id || null,
    pourLe: d.pour_le || null,
    matiere: d.matiere || null,
    titre: d.titre || null,
    nbConsignes: d.nb_consignes ?? null,
  };
}

const nombreFini = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// Dictée (§ 2.5 `dictees[]` ; sans `session_id` dans `session_detail`).
// Champs DICT-12 (classe, etape, fautes, journal) : null tant que l'Edge
// ne les rend pas, et la vue n'affiche alors pas la partie concernée.
export function adapterDictee(d) {
  const ev = d.evenements_par_type;
  return {
    id: d.id,
    sessionId: d.session_id || null,
    origine: d.origine || null,
    texte: d.texte_reference || null,
    motsCibles: d.mots_cibles ?? null,
    niveau: d.niveau_difficulte ?? null,
    validation: d.validation_status || null,
    tentatives: d.validation_tentatives ?? null,
    ecarts: d.ecarts_detectes ?? null,
    classe: d.classe || null,
    etape: d.etape || null,
    creeAt: d.created_at || null,
    heure: d.created_at ? heureParis(d.created_at) : null,
    finieAt: d.finie_at || null,
    nbFautes: nombreFini(d.nb_fautes_comptees),
    nbContestees: nombreFini(d.nb_fautes_contestees),
    reglesRevues: Array.isArray(d.regles_revues) ? d.regles_revues.filter((r) => typeof r === 'string') : null,
    evenements: ev && typeof ev === 'object' && !Array.isArray(ev)
      ? Object.fromEntries(Object.entries(ev).filter(([, n]) => nombreFini(n) != null))
      : null,
    // DASH-DICTEE-EDGE (v2.6) : absents tant que l'Edge n'est pas à jour.
    titre: texteOuNull(d.titre),
    refaitDe: texteOuNull(d.refait_de),
    nbPhrases: nombreFini(d.nb_phrases),
    nbMots: nombreFini(d.nb_mots),
    liste: adapterListeDictee(d),
    fautesDouteuses: Array.isArray(d.fautes_douteuses)
      ? d.fautes_douteuses.filter((f) => f && typeof f === 'object').map(adapterFauteDouteuse)
      : null,
    // Lot 42 : les fautes une à une ; absent ou vide → rien d'affiché.
    fautes: Array.isArray(d.fautes)
      ? d.fautes.filter((f) => f && typeof f === 'object').map(adapterFauteDictee)
          .sort((a, b) => (a.phraseIndex ?? Infinity) - (b.phraseIndex ?? Infinity) || (a.ordre ?? Infinity) - (b.ordre ?? Infinity))
      : null,
  };
}

const texteOuNull = (v) => (typeof v === 'string' && v ? v : null);

// Liste de mots d'une dictée (v2.6). Champ absent (Edge d'avant) → null,
// rien d'affiché ; `liste: null` → dictée « mots libres » (libre: true).
// `devoirs` (lot 173) : la liste a été notée pendant les Devoirs ; absent
// (Edge d'avant) → false.
function adapterListeDictee(d) {
  if (!('liste' in d)) return null;
  const l = d.liste;
  if (!l || typeof l !== 'object') return { libre: true, nom: null, source: null, devoirs: false, provenance: null, mots: [] };
  return {
    libre: false,
    nom: texteOuNull(l.nom),
    source: texteOuNull(l.source),
    devoirs: l.devoirs === true,
    provenance: texteOuNull(l.provenance),
    mots: Array.isArray(l.mots)
      ? l.mots.filter((m) => m && typeof m.mot === 'string').map((m) => ({ mot: m.mot, provenance: texteOuNull(m.provenance) }))
      : [],
  };
}

function adapterFauteDictee(f) {
  return {
    phraseIndex: nombreFini(f.phrase_index),
    ordre: nombreFini(f.ordre),
    segmentReference: texteOuNull(f.segment_reference),
    lectureProbable: texteOuNull(f.lecture_probable),
    regleCode: texteOuNull(f.regle_code),
    confiance: nombreFini(f.confiance),
    verdict: texteOuNull(f.verdict),
    comptee: f.comptee === true,
    verifiePar: texteOuNull(f.verifie_par),
    regleePar: texteOuNull(f.reglee_par),
    essais: nombreFini(f.essais),
  };
}

function adapterFauteDouteuse(f) {
  return {
    origine: texteOuNull(f.origine),
    mot: texteOuNull(f.mot),
    lectureProbable: texteOuNull(f.lecture_probable),
    confiance: nombreFini(f.confiance),
    verdict: texteOuNull(f.verdict),
    verifiePar: texteOuNull(f.verifie_par),
    texteTape: texteOuNull(f.texte_tape),
    regleePar: texteOuNull(f.reglee_par),
    essais: nombreFini(f.essais),
    regleCode: texteOuNull(f.regle_code),
    phraseIndex: nombreFini(f.phrase_index),
  };
}

// Rubrique Dictée de l'aperçu (§ 2.4 `dictees`, D20) ; null si absente.
export function adapterApercuDictees(x) {
  if (!x || typeof x !== 'object') return null;
  return {
    lancees: nombreFini(x.lancees) ?? 0,
    finies: nombreFini(x.finies) ?? 0,
    nonCorrigees: nombreFini(x.non_corrigees) ?? 0,
    echecsGeneration: nombreFini(x.echecs_generation) ?? 0,
    tauxEchecGeneration: nombreFini(x.taux_echec_generation),
  };
}

// Résumé de séance (§ 2.5), heures en heure de Paris.
export function adapterResumeSeance(s) {
  const x = s.exercices || {};
  return {
    id: s.id,
    mode: s.mode,
    status: s.status,
    theme: s.theme_libelle || null,
    heure: heureParis(s.started_at),
    heureFin: heureParis(s.ended_at),
    startedAt: s.started_at,
    dureeSec: s.duration_seconds ?? null,
    nbEcrans: s.nb_ecrans || 0,
    exercices: { nb: x.nb || 0, succes: x.succes || 0, fragile: x.fragile || 0, autres: x.autres || 0 },
    pouces: { haut: s.pouces?.haut || 0, bas: s.pouces?.bas || 0 },
    cloture: s.cloture ? { soldeeAt: s.cloture.soldee_at || null, motif: s.cloture.motif || null } : null,
    sansEchange: s.sans_echange === true,
  };
}

export function adapterJournee(data) {
  const enfants = tableau(data.enfants).map((c) => ({
    childId: c.child_id,
    prenom: c.first_name,
    classe: c.classe || null,
    seances: tableau(c.seances).map(adapterResumeSeance)
      .sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt))),
    devoirs: tableau(c.devoirs).map(adapterDevoir),
    dictees: tableau(c.dictees).map(adapterDictee)
      .sort((a, b) => (a.creeAt || '').localeCompare(b.creeAt || '')),
    ecrans: tableau(c.ecrans).map((e) => ({ ecran: e.ecran, nb: e.nb || 0, dureeMs: e.duree_totale_ms || 0 })),
    ouvertures: c.ouvertures_app || 0,
    erreursClient: tableau(c.erreurs_client).map(adapterErreurClient),
  }));

  const t = data.technique || {};
  const technique = {
    ia: adapterIa(t.ia),
    echecsIa: tableau(t.echecs_ia).map(adapterEchecIa),
    versions: tableau(t.versions).map(adapterVersion),
    incidents: adapterIncidents(t.incidents),
    erreursClient: tableau(t.erreurs_client).map(adapterErreurClient),
    ouvertures: t.ouvertures_app || 0,
  };

  const seances = enfants.flatMap((c) => c.seances);
  const secondes = seances.reduce((acc, s) => acc + (s.status === 'archivee' ? s.dureeSec || 0 : 0), 0);
  return {
    date: data.date,
    sansEchange: nbSansEchange(data),
    enfants,
    technique,
    resume: {
      enfantsActifs: enfants.length,
      seances: seances.length,
      seancesEnCours: seances.filter((s) => s.status === 'active').length,
      minutes: Math.round(secondes / 60),
      exercices: seances.reduce((acc, s) => acc + s.exercices.nb, 0),
      exercicesReussis: seances.reduce((acc, s) => acc + s.exercices.succes, 0),
      ouvertures: technique.ouvertures,
      erreurs: technique.erreursClient.reduce((acc, e) => acc + e.nb, 0),
      incidents: technique.incidents.parType.reduce((acc, i) => acc + i.nb, 0),
      echecsIa: technique.ia.echecs,
    },
    // Vide = rien du tout : un jour qui n'a que des incidents de séance
    // ou des échecs IA n'est pas « sans activité ».
    estVide: enfants.length === 0 && technique.ia.appels === 0 && technique.ia.echecs === 0 &&
      technique.ouvertures === 0 && technique.erreursClient.length === 0 &&
      technique.echecsIa.length === 0 && technique.versions.length === 0 &&
      technique.incidents.recents.length === 0 && technique.incidents.parType.every((t) => t.nb === 0),
  };
}

export function adapterApercu(data) {
  const r = (x) => ({ eligibles: x?.eligibles || 0, revenus: x?.revenus || 0, taux: nombreOuNull(x?.taux) });
  const ex = data.exercices || {};
  const ent = data.entrees_par_mode || {};
  return {
    enfantsActifs: data.enfants_actifs || 0,
    famillesActives: data.familles_actives || 0,
    sansEchange: nbSansEchange(data),
    seances: {
      total: data.seances?.total || 0,
      parMode: { devoirs: 0, entrainement: 0, ...(data.seances?.par_mode || {}) },
    },
    // Absente tant que l'Edge de l'environnement n'a pas la rubrique Dictée.
    dictees: adapterApercuDictees(data.dictees),
    minutes: data.minutes || 0,
    exercices: { total: ex.total || 0, succes: ex.succes || 0, fragile: ex.fragile || 0, autres: ex.autres || 0 },
    ouvertures: data.ouvertures_app || 0,
    entreesParMode: { apprentissage: 0, devoirs: 0, dictee: 0, autre: 0, ...ent },
    retention: { j7: r(data.retention?.j7), j30: r(data.retention?.j30) },
    serie: tableau(data.serie).map((p) => ({
      jour: p.jour,
      seances: p.seances || 0,
      enfantsActifs: p.enfants_actifs || 0,
      minutes: p.minutes || 0,
      ouvertures: p.ouvertures_app || 0,
    })),
    couts: adapterLlm(data.couts),
  };
}

export function adapterSante(data) {
  return {
    erreursClient: tableau(data.erreurs_client).map(adapterErreurClient),
    versions: tableau(data.versions).map(adapterVersion),
    ia: adapterIa(data.ia),
    echecsIa: tableau(data.echecs_ia).map(adapterEchecIa),
    incidents: adapterIncidents(data.incidents),
    quotas: data.quotas
      ? {
        plafond: data.quotas.plafond ?? null,
        auPlafond: tableau(data.quotas.au_plafond).map((q) => ({ parentId: q.parent_id, jour: q.jour, unites: q.unites })),
      }
      : null,
    lecturesPhoto: adapterLecturesPhoto(data.lectures_photo),
  };
}

// PHOTO-ECHEC-2 (contrat v2.12, § 2.8) : photos de devoir non lues, par
// jour de Paris × famille. `null` si l'Edge d'un env est d'avant.
function adapterComptesPhoto(c) {
  return {
    nonLues: c?.photos_non_lues || 0,
    nbPhotos: c?.nb_photos || 0,
    secours: c?.lues_par_secours || 0,
    telephoneLu: c?.telephone_lu || 0,
    telephoneNonLu: c?.telephone_non_lu || 0,
    telephoneSansSuite: c?.telephone_sans_suite || 0,
  };
}

export function adapterLecturesPhoto(lp) {
  if (!lp || typeof lp !== 'object') return null;
  return {
    totaux: adapterComptesPhoto(lp.totaux),
    parJour: tableau(lp.par_jour).map((j) => ({
      jour: j.jour,
      parentId: j.parent_id || null,
      ...adapterComptesPhoto(j),
      seances: tableau(j.seances),
    })),
  };
}

// ---------- Adaptateurs lot 5 (enfants, enfant, tour, photo) ----------

function adapterIdentite(c) {
  return {
    childId: c.child_id,
    prenom: c.first_name,
    classe: c.classe || null,
    genre: c.genre || null,
    createdAt: c.created_at || null,
    parentId: c.parent_id || null,
    parentEmail: c.parent_email || null,
  };
}

// Ordre de la page Familles : dernière activité la plus récente
// d'abord, les enfants sans activité ensuite, puis par prénom.
export function trierParActivite(enfants) {
  return [...enfants].sort((a, b) => {
    if (a.derniereActivite !== b.derniereActivite) {
      if (!a.derniereActivite) return 1;
      if (!b.derniereActivite) return -1;
      return Date.parse(b.derniereActivite) - Date.parse(a.derniereActivite);
    }
    return String(a.prenom).localeCompare(String(b.prenom), 'fr');
  });
}

// § 2.6 — tous les enfants, triés par dernière activité.
export function adapterEnfants(data) {
  return {
    from: data.from || null,
    to: data.to || null,
    sansEchange: nbSansEchange(data),
    enfants: trierParActivite(tableau(data.enfants).map((c) => ({
      ...adapterIdentite(c),
      derniereActivite: c.derniere_activite || null,
      seances: c.seances || 0,
      notionsAcquises: c.notions_acquises || 0,
    }))),
  };
}

// § 2.7 — la fiche d'un enfant. Contenus parent, bilans et mémoire
// restent des objets bruts : la vue les affiche en texte, jamais en HTML.
export function adapterEnfant(data) {
  const m = data.memory_profile;
  return {
    from: data.from || null,
    to: data.to || null,
    identite: {
      ...adapterIdentite(data.identite || {}),
      // Contrat v2.8 § 1.10 : sur la fiche seule ; absent avant → false.
      compteInterne: data.identite?.compte_interne === true,
    },
    sansEchange: nbSansEchange(data),
    seances: tableau(data.seances).map(adapterResumeSeance),
    maitrise: tableau(data.maitrise).map((x) => ({
      conceptId: x.concept_id || null,
      notion: x.notion || null,
      maitrise: x.statut_maitrise,
      vuEnClasse: x.statut_vu_en_classe,
      majAt: x.derniere_mise_a_jour || null,
    })),
    notionsAcquises: data.notions_acquises || 0,
    devoirs: tableau(data.devoirs).map(adapterDevoir),
    dictees: tableau(data.dictees).map(adapterDictee)
      .sort((a, b) => (b.creeAt || '').localeCompare(a.creeAt || '')),
    bilans: tableau(data.bilans).map((b) => ({
      id: b.id,
      type: b.type || null,
      periodeCle: b.periode_cle || null,
      statut: b.statut || null,
      contenu: b.contenu ?? null,
      modele: b.modele || null,
      genereAt: b.genere_at || null,
      regenereAt: b.regenere_at || null,
      luAt: b.lu_at || null,
    })),
    conversationsParent: tableau(data.conversations_parent).map((c) => ({
      id: c.id,
      entreeType: c.entree_type || null,
      entreePeriodeCle: c.entree_periode_cle || null,
      messages: tableau(c.messages).map((x) => ({ role: x.role || null, contenu: x.content ?? null })),
      modele: c.modele || null,
      creeAt: c.cree_at || null,
      majAt: c.maj_at || null,
    })),
    // Contrat v2.18 § 2.7 : questions du parent au coach qui nomment cet
    // enfant. Absent (Edge d'avant le lot T1) → null, distinct de [].
    conversationsCoach: Array.isArray(data.conversations_coach) ? data.conversations_coach.map(adapterConversationCoach) : null,
    memoire: m
      ? {
        intelligencesEmergentes: m.intelligences_emergentes ?? null,
        preferencesPedagogiques: m.preferences_pedagogiques ?? null,
        interetsPersonnels: m.interets_personnels ?? null,
        contextePersonnel: m.contexte_personnel ?? null,
        niveauDictee: m.niveau_dictee ?? null,
        derniereExtractionAt: m.derniere_extraction_at || null,
        updatedAt: m.updated_at || null,
      }
      : null,
    ecrans: tableau(data.ecrans).map((e) => ({ ecran: e.ecran, nb: e.nb || 0, dureeMs: e.duree_totale_ms || 0 })),
    versions: tableau(data.versions).map(adapterVersion),
    photos: tableau(data.photos).map((p) => ({
      interactionId: p.interaction_id,
      ecranId: p.ecran_id || null,
      sessionId: p.session_id || null,
      createdAt: p.created_at || null,
    })),
  };
}

// § 2.9 — un appel IA. `trace` et `promptSysteme` valent null quand
// la trace est purgée (90 jours) ou n'a jamais existé.
export function adapterTour(data) {
  const g = data.generation || {};
  const t = data.trace;
  const p = data.prompt_systeme;
  return {
    generation: {
      id: g.id,
      childId: g.child_id || null,
      role: g.role || null,
      unite: g.unite || 'token',
      modele: g.modele || null,
      promptVersion: g.prompt_version ?? null,
      latenceMs: nombreOuNull(g.latence_ms),
      volumeEntree: nombreOuNull(g.tokens_input),
      volumeSortie: nombreOuNull(g.tokens_output),
      eur: nombreOuNull(g.cout_estime_eur),
      succes: g.succes === true,
      erreur: g.erreur || null,
      metadata: g.metadata ?? null,
      createdAt: g.created_at || null,
    },
    trace: t
      ? {
        id: t.id,
        fournisseur: t.fournisseur || null,
        modele: t.modele || null,
        promptVersion: t.prompt_version ?? null,
        requete: t.requete ?? null,
        reponse: t.reponse ?? null,
        createdAt: t.created_at || null,
      }
      : null,
    promptSysteme: p
      ? {
        sha256: p.sha256 || null,
        regime: p.regime || null,
        promptVersion: p.prompt_version ?? null,
        taille: p.taille ?? null,
        texte: p.texte ?? null,
        premiereVueAt: p.premiere_vue_at || null,
      }
      : null,
  };
}

// § 2.10 — URL signée de téléchargement (5 min).
export function adapterPhoto(data) {
  return { url: data.url, expireLe: data.expire_le || null, nomFichier: data.nom_fichier || null };
}

// DASH-3 — photos d'une séance signées en lot (URLs d'1 h, sans
// `download`), dans l'ordre de prise de vue ; une version redressée suit
// son originale. Une photo purgée a `url` null.
export function adapterPhotosSeance(data) {
  return {
    sessionId: data.session_id || null,
    validiteS: nombreOuNull(data.validite_s),
    expireLe: data.expire_le || null,
    photos: tableau(data.photos).map((p) => ({
      rang: p.rang ?? null,
      // « liste » : la photo de la liste de mots d'une dictée (DASH-5).
      source: p.source === 'dictee' || p.source === 'liste' ? p.source : 'devoirs',
      ecranId: p.ecran_id || null,
      interactionId: p.interaction_id || null,
      dicteeId: p.dictee_id || null,
      redressee: p.redressee === true,
      priseLe: p.prise_le || null,
      purgee: p.etat === 'purgee' || !p.url,
      url: p.etat === 'purgee' ? null : p.url || null,
    })),
  };
}

// Prises de voix d'une séance (STOCKAGE-AUDIO-STT lot 2, contrat v2.9
// § 2.16). Une prise purgée (ou sans URL) n'a jamais d'URL ; un tour de
// `toursEffaces` a perdu sa prise (ligne purgée après 30 jours).
export function adapterVoixSeance(data) {
  return {
    sessionId: data.session_id || null,
    validiteS: nombreOuNull(data.validite_s),
    expireLe: data.expire_le || null,
    prises: tableau(data.prises).map((p) => {
      const purgee = p.etat === 'purgee' || !p.url;
      return {
        rang: p.rang ?? null,
        interactionId: p.interaction_id || null,
        filtre: typeof p.filtre === 'string' && p.filtre ? p.filtre : 'aucun',
        transcription: typeof p.transcription === 'string' ? p.transcription : '',
        dureeS: nombreOuNull(p.duree_s),
        priseLe: p.prise_le || null,
        purgee,
        url: purgee ? null : p.url,
      };
    }),
    toursEffaces: tableau(data.tours_effaces).filter((id) => typeof id === 'string'),
  };
}

// Mot à mot de « Pose-moi des questions » (GAMIF-L15, contrat v2.11
// § 2.17). `voix` : 'ok' (url d'écoute), 'effacee' (purgée, ou « ok »
// sans url) ou null (aucune prise retrouvée : rien n'est affirmé).
// `reponse` null = Ari n'a pas pu répondre (phrase de secours).
function adapterVoixQuestion(v) {
  if (!v || typeof v !== 'object') return null;
  const effacee = v.etat === 'purgee' || !v.url;
  return {
    etat: effacee ? 'effacee' : 'ok',
    url: effacee ? null : v.url,
    dureeS: nombreOuNull(v.duree_s),
    priseLe: v.prise_le || null,
  };
}

export function adapterQuestionsAri(data) {
  return {
    childId: data.child_id || null,
    from: data.from || null,
    to: data.to || null,
    validiteS: nombreOuNull(data.validite_s),
    expireLe: data.expire_le || null,
    nbEchanges: Number(data.nb_echanges) || 0,
    jours: tableau(data.jours).map((j) => ({
      jour: j.jour || null,
      echanges: tableau(j.echanges).map((e) => ({
        id: e.id || null,
        rang: e.rang ?? null,
        poseeLe: e.posee_le || null,
        question: typeof e.question === 'string' ? e.question : '',
        reponse: typeof e.reponse === 'string' ? e.reponse : null,
        promptVersion: e.prompt_version || null,
        voix: adapterVoixQuestion(e.voix),
      })),
    })),
  };
}

// Erreur de l'action `photo` → état affichable. Une photo purgée
// (404 `photo_purgee`) est un état normal, pas une panne.
export function etatErreurPhoto(e) {
  if (e && e.status === 404 && e.message === 'photo_purgee') {
    return { code: 'purgee', message: 'Photo effacée (purge automatique)' };
  }
  return { code: 'erreur', message: 'Téléchargement impossible, réessayez.' };
}

// ---------- Veille de la prod (page Incidents, veille-prod.md § 7) ----------

const FAMILLES_VEILLE = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8'];
const NIVEAUX_VEILLE = ['vert', 'orange', 'rouge'];
const niveauVeille = (n) => (NIVEAUX_VEILLE.includes(n) ? n : 'vert');

// `familles` est rendu F1 → F8 par l'Edge ; l'ordre est garanti ici aussi.
// Un coût null reste null (inconnu), jamais 0.
export function adapterVeille(data) {
  const rang = (f) => (FAMILLES_VEILLE.includes(f) ? FAMILLES_VEILLE.indexOf(f) : FAMILLES_VEILLE.length);
  return {
    genereLe: data.genere_le || null,
    aujourdhui: data.aujourdhui || null,
    jours: data.jours ?? null,
    premierJour: data.premier_jour || null,
    niveau: niveauVeille(data.niveau),
    familles: tableau(data.familles).map((f) => ({
      famille: f.famille,
      libelle: f.libelle || f.famille,
      niveau: niveauVeille(f.niveau),
      nb: f.nb || 0,
      joursRouges: f.jours_rouges || 0,
      joursOrange: f.jours_orange || 0,
      dernierJourSignale: f.dernier_jour_signale || null,
      seuil: { orange: f.seuil?.orange ?? null, rouge: f.seuil?.rouge ?? null },
    })).sort((a, b) => rang(a.famille) - rang(b.famille)),
    serie: tableau(data.serie).map((p) => ({
      jour: p.jour,
      partiel: p.partiel === true,
      niveau: niveauVeille(p.niveau),
      appelsLlm: p.appels_llm || 0,
      eur: nombreOuNull(p.cout_eur),
      familles: Object.fromEntries(Object.entries(p.familles || {}).map(([cle, f]) => [cle, {
        niveau: niveauVeille(f?.niveau),
        nb: f?.nb || 0,
        motifs: tableau(f?.motifs),
      }])),
    })),
    lignes: tableau(data.lignes).map((l) => ({
      jour: l.jour,
      famille: l.famille,
      fonction: l.fonction || null,
      role: l.role || null,
      modele: l.modele || null,
      code: l.code,
      nb: l.nb || 0,
      nbTotal: nombreOuNull(l.nb_total),
      p50: nombreOuNull(l.latence_p50_ms),
      p95: nombreOuNull(l.latence_p95_ms),
      eur: nombreOuNull(l.cout_eur),
      premierAt: l.premier_at || null,
      dernierAt: l.dernier_at || null,
    })),
  };
}

// ---------- Console Messages (`notifs_console`) ----------

const tableauOuVide = (v) => (Array.isArray(v) ? v : []);
const entierOuZero = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function adapterCampagne(c) {
  return {
    ...c,
    cible: c.cible || {},
    parents: entierOuZero(c.parents),
    appareils: entierOuZero(c.appareils),
    envoyes: entierOuZero(c.envoyes),
    perimes: entierOuZero(c.perimes),
    echecs: entierOuZero(c.echecs),
    ouverts: entierOuZero(c.ouverts),
    en_retard: Boolean(c.en_retard),
    codes_echec: c.codes_echec || {},
  };
}

export function adapterResultats(data) {
  return {
    jours: data.jours,
    campagnes: tableauOuVide(data.campagnes).map(adapterCampagne),
    automatiques: tableauOuVide(data.automatiques).map((a) => ({
      type: a.type, envoyes: entierOuZero(a.envoyes), perimes: entierOuZero(a.perimes), echecs: entierOuZero(a.echecs),
    })),
  };
}

export function adapterMessages(data) {
  return tableauOuVide(data.messages).map((m) => ({ ...m, points: tableauOuVide(m.points), cible: m.cible || {} }));
}

export function adapterApercuNotif(data) {
  const a = data.audience || {};
  return {
    message: data.message || {},
    audience: {
      familles: entierOuZero(a.familles),
      avecAppareil: entierOuZero(a.avec_appareil),
      joignables: entierOuZero(a.joignables),
      typeCoupe: entierOuZero(a.type_coupe),
      appareils: entierOuZero(a.appareils),
      parPlateforme: { ios: entierOuZero(a.par_plateforme?.ios), android: entierOuZero(a.par_plateforme?.android) },
    },
    avertissements: tableauOuVide(data.avertissements),
  };
}

// ---------- Retours parents (page Retours, contrat § 2.13 à 2.15) ----------

export const STATUTS_RETOUR = ['nouveau', 'lu', 'inscrit', 'clos'];
const statutRetour = (s) => (STATUTS_RETOUR.includes(s) ? s : 'nouveau');

function adapterResumeRetour(r) {
  const app = r.app || {};
  return {
    id: r.id,
    creeLe: r.cree_le || null,
    parentId: r.parent_id || null,
    parentEmail: r.parent_email || null,
    enfant: r.enfant ? { childId: r.enfant.child_id || null, prenom: r.enfant.prenom || null, classe: r.enfant.classe || null } : null,
    categorie: r.categorie || null,
    ou: r.ou || null,
    saisie: r.saisie || null,
    app: { version: app.version || null, build: app.build ?? null, plateforme: app.plateforme || null, env: app.env || null },
    statut: statutRetour(r.statut),
    refRegistre: r.ref_registre || null,
    aCapture: r.a_capture === true,
    sessionId: r.session_id || null,
  };
}

// § 2.13 — liste, les plus récents d'abord ; compteurs sur toute la fenêtre.
export function adapterRetours(data) {
  const c = data.compteurs || {};
  return {
    from: data.from || null,
    to: data.to || null,
    statut: data.statut || null,
    compteurs: { nouveau: entierOuZero(c.nouveau), lu: entierOuZero(c.lu), inscrit: entierOuZero(c.inscrit), clos: entierOuZero(c.clos) },
    retours: tableau(data.retours).map((r) => ({ ...adapterResumeRetour(r), extrait: r.extrait || '' })),
  };
}

// § 2.14 — détail. La capture garde son état : absente, ok (URL d'1 h)
// ou purgee ; l'URL n'existe que pour `ok`.
export function adapterRetour(data) {
  const r = data.retour || {};
  const c = data.capture || {};
  const etat = ['absente', 'ok', 'purgee'].includes(c.etat) ? c.etat : 'absente';
  return {
    retour: {
      ...adapterResumeRetour(r),
      texte: r.texte ?? '',
      prisesVoix: r.prises_voix ?? null,
      lancementId: r.lancement_id || null,
      clientTs: r.client_ts || null,
      appareil: r.appareil && typeof r.appareil === 'object' ? r.appareil : null,
    },
    seance: data.seance
      ? { sessionId: data.seance.session_id || null, debut: data.seance.debut || null, mode: data.seance.mode || null, theme: data.seance.theme || null }
      : null,
    capture: {
      etat,
      url: etat === 'ok' ? c.url || null : null,
      expireLe: etat === 'ok' ? c.expire_le || null : null,
      validiteS: nombreOuNull(c.validite_s),
    },
    fil: tableau(data.fil).map((e) => ({
      seq: e.seq ?? null,
      clientTs: e.client_ts || null,
      type: e.type_evenement || null,
      ecran: e.ecran || null,
      detail: e.detail ?? null,
      apresRetour: e.apres_retour === true,
    })),
    filTronque: data.fil_tronque === true,
    erreurs7j: tableau(data.erreurs_7j).map((e) => ({
      clientTs: e.client_ts || null,
      ecran: e.ecran || null,
      detail: e.detail ?? null,
      build: e.app_build ?? null,
      lancementId: e.lancement_id || null,
      memeLancement: e.meme_lancement === true,
    })),
    erreursTronque: data.erreurs_tronque === true,
    fiche: typeof data.fiche === 'string' ? data.fiche : '',
  };
}

// ---------- Client ----------

export function creerApi({ transport, cache = creerCache() }) {
  async function appeler(env, action, params, options = {}) {
    const cle = cleCache(env, action, params);
    const enCache = cache.lire(cle);
    if (enCache !== undefined) return enCache;
    const donnees = await transport(env, action, params, options);
    // Une requête annulée ne remplit jamais le cache.
    if (options.signal && options.signal.aborted) {
      throw new DOMException('Requête annulée', 'AbortError');
    }
    cache.ecrire(cle, donnees);
    return donnees;
  }

  // Plage optionnelle (jours civils de Paris) : les deux bornes ou aucune.
  const plageOptionnelle = (from, to) => (from && to ? bornesParis(from, to) : {});

  // options.avecSansEchange → param `avec_sans_echange: true`,
  // options.avecInternes → param `avec_internes: true` (posés seulement
  // s'ils sont vrais : la clé de cache reste celle d'avant sinon).
  const usage = (params, options = {}) => {
    const { avecSansEchange, avecInternes, ...reste } = options;
    const p = { ...params };
    if (avecSansEchange === true) p.avec_sans_echange = true;
    if (avecInternes === true) p.avec_internes = true;
    return [p, reste];
  };

  return {
    async sessions(env, from, to, childId, options) {
      const params = paramsPlage(from, to);
      if (childId && childId !== 'all') params.child_id = childId;
      return adapterSessions(await appeler(env, 'session', ...usage(params, options)));
    },
    async detail(env, sessionId, options) {
      try {
        return adapterDetail(await appeler(env, 'session_detail', { session_id: sessionId }, options));
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    async journee(env, date, options) {
      return adapterJournee(await appeler(env, 'journee', ...usage({ date }, options)));
    },
    async apercu(env, from, to, options) {
      return adapterApercu(await appeler(env, 'apercu', ...usage(bornesParis(from, to), options)));
    },
    async sante(env, from, to, options) {
      return adapterSante(await appeler(env, 'sante', ...usage(bornesParis(from, to), options)));
    },
    async veille(env, jours, options) {
      return adapterVeille(await appeler(env, 'veille', { jours }, options));
    },
    async enfants(env, from, to, options) {
      return adapterEnfants(await appeler(env, 'enfants', ...usage(plageOptionnelle(from, to), options)));
    },
    async enfant(env, childId, from, to, options) {
      try {
        return adapterEnfant(await appeler(env, 'enfant', ...usage({ child_id: childId, ...plageOptionnelle(from, to) }, { ...options, avecInternes: false })));
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    async tour(env, generationId, options) {
      try {
        return adapterTour(await appeler(env, 'tour', { llm_generation_id: generationId }, options));
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    // Hors cache : l'URL signée expire en 5 minutes, on la redemande à chaque clic.
    async photo(env, interactionId, options = {}) {
      return adapterPhoto(await transport(env, 'photo', { interaction_id: interactionId }, options));
    },
    // Hors cache : les URLs signées expirent en 1 h ; une miniature qui ne
    // charge plus fait redemander le lot.
    async photosSeance(env, sessionId, options = {}) {
      try {
        return adapterPhotosSeance(await transport(env, 'photos_seance', { session_id: sessionId }, options));
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    // Hors cache : les liens d'écoute expirent en 1 h ; « Recharger »
    // redemande le lot.
    async voixSeance(env, sessionId, options = {}) {
      try {
        return adapterVoixSeance(await transport(env, 'voix_seance', { session_id: sessionId }, options));
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    // Hors cache : les liens d'écoute expirent en 1 h ; un jour civil de
    // Paris à la fois (`date`).
    async questionsAri(env, childId, date, options = {}) {
      try {
        return adapterQuestionsAri(await transport(env, 'questions_ari', { child_id: childId, date }, options));
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    // Liste : en cache (5 min), vidé par retourStatut. Filtre statut optionnel ;
    // options.avecInternes → `avec_internes: true` (contrat v2.8 § 1.10).
    async retours(env, { from, to, statut } = {}, options) {
      const params = plageOptionnelle(from, to);
      if (statut) params.statut = statut;
      return adapterRetours(await appeler(env, 'retours', ...usage(params, options)));
    },
    // « Demandez à Ari » (contrat v2.18 § 2.22) : en cache (5 min).
    // Plage optionnelle (fenêtre des conversations seulement ; les
    // compteurs sont ceux du mois de Paris) ; options.avecInternes →
    // `avec_internes: true` (§ 1.10).
    async coach(env, from, to, options) {
      return adapterCoach(await appeler(env, 'coach', ...usage(plageOptionnelle(from, to), options)));
    },
    // Hors cache : la capture est une URL signée d'1 h.
    async retour(env, retourId, options = {}) {
      try {
        return adapterRetour(await transport(env, 'retour', { retour_id: retourId }, options));
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    // La seule écriture. `refRegistre` undefined → colonne inchangée,
    // null → effacée. Le cache de l'env est vidé : liste et pastille.
    async retourStatut(env, retourId, statut, refRegistre, options = {}) {
      const params = { retour_id: retourId, statut };
      if (refRegistre !== undefined) params.ref_registre = refRegistre;
      const r = await transport(env, 'retour_statut', params, options);
      cache.viderEnv(env);
      return { id: r.id, statut: statutRetour(r.statut), refRegistre: r.ref_registre || null };
    },
    // Hors cache : les liens d'écoute expirent en 1 h (`expireLe`).
    async reecouteListe(env, params, options = {}) {
      return adapterReecouteListe(await transport(env, 'reecoute_liste', params, options));
    },
    // Écriture : remplace toute la grille de la prise. 404 propagé (prise purgée).
    async reecouteEvaluer(env, params, options = {}) {
      const r = await transport(env, 'reecoute_evaluer', params, options);
      return { priseId: r.prise_id || params.prise_id, ...adapterEvaluation(r) };
    },
    // Hors cache : les photos des copies expirent en 1 h (`expireLe`).
    async veriteListe(env, params, options = {}) {
      return adapterVeriteListe(await transport(env, 'verite_liste', params, options));
    },
    // Écriture : remplace tout le verdict de la dictée. 409 propagé
    // (`ari_faults_changed` : recharger puis rejouer).
    async veriteEvaluer(env, params, options = {}) {
      const r = await transport(env, 'verite_evaluer', params, options);
      return { dictationId: r.dictation_id || params.dictation_id, ...adapterVerite(r) };
    },
    console: creerConsole(transport),
    viderCache(env) {
      cache.viderEnv(env);
    },
  };
}

// Les neuf actions de `notifs_console`, hors cache.
function creerConsole(transport) {
  const appeler = (env, action, params, options = {}) =>
    transport(env, action, params, { ...options, edge: 'notifs_console' });
  return {
    async apercu(env, params, options) {
      return adapterApercuNotif(await appeler(env, 'apercu', params, options));
    },
    async appareils(env, parentId, options) {
      return tableauOuVide((await appeler(env, 'appareils', { parent_id: parentId }, options)).appareils);
    },
    envoyerTest(env, appareilId, message, options) {
      return appeler(env, 'envoyer_test', { appareil_id: appareilId, message }, options);
    },
    async envoyer(env, params, options) {
      const r = await appeler(env, 'envoyer', params, options);
      return { ...r, campagne: adapterCampagne(r.campagne || {}), avertissements: tableauOuVide(r.avertissements) };
    },
    async annuler(env, campagneId, options) {
      const r = await appeler(env, 'annuler', { campagne_id: campagneId }, options);
      return { ...r, campagne: adapterCampagne(r.campagne || {}) };
    },
    async resultats(env, jours, options) {
      return adapterResultats(await appeler(env, 'resultats', jours ? { jours } : {}, options));
    },
    async messages(env, options) {
      return adapterMessages(await appeler(env, 'messages', {}, options));
    },
    async ecrireMessage(env, messageId, params, options) {
      return (await appeler(env, 'message_ecrire', { message_id: messageId, ...params }, options)).message;
    },
    async activerMessage(env, messageId, actif, options) {
      return (await appeler(env, 'message_activer', { message_id: messageId, actif }, options)).message;
    },
  };
}
