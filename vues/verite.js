/* ============================================================
   Vérité des dictées (DICTEE-VERITE lot 208, actions `verite_liste`
   et `verite_evaluer`, contrat aristocles-A docs/revues/contrat-verite-
   dictee-2026-12-01.md ; maquette du lot 201).
   #/{env}/verite : une dictée à la fois. À gauche la photo de la copie
   (la redressée par défaut, « Photo d'origine » à côté) avec une loupe
   au survol, la molette grossit. À droite le texte de la dictée, mot par
   mot, pré-marqué avec les fautes d'Ari (« écrit : … » sous le mot).
   · Un clic sur un mot juste demande ce que l'enfant a écrit (pré-rempli
     avec le mot, ponctuation comprise) ; Entrée garde, Échap annule,
     un champ vide = mot oublié.
   · Un clic sur un mot rouge le rend juste ; un clic sur « écrit : … »
     corrige ce qui est écrit.
   · Badge « ponctuation » ou « majuscule » selon la nature de l'écart.
     Rien ne marque une faute ajoutée à la main (décision 3).
   · Les fautes d'Ari non placées (`position: null`) sont à part.
   · Valider (Entrée) : un seul appel `{statut:"fait"}` si Ari a tout
     bien vu, sinon la liste complète des écarts. La suivante s'ouvre.
   · À écarter : trois raisons toujours visibles.
   · ← revient à la dictée précédente.
   `?revoir=1` montre aussi les dictées déjà jugées.
   Les URLs signées (1 h) ne sont ni affichées, ni en cache, ni dans le
   hash. Jamais de prénom (`enfant` = « E-xxxxxx »), rien dans la
   console, tout en textContent.
   ============================================================ */

import { estAnnulation } from '../api.js';
import { construireHash } from '../router.js';
import { el, etatErreur, lien } from '../ui/dom.js';
import { pluriel } from '../ui/format.js';
import { heureParis, jourParis } from '../ui/paris.js';
import {
  compteursApres, estJugee, estToutBienVu, fautesNonPlacees, filtresDepuisQuery, indexInitial, indexSuivant, LIBELLE_NATURE,
  LIMITE_RAISON, marqueSur, marquesInitiales, messageErreurVerite, motsReference, natureEcart, paramsEcarter, paramsListe,
  paramsValider, poserMarque, progression, raccourci, raisonDepuisTexte, RAISONS_ECARTER, retirerMarque,
} from '../ui/verite.js';

export const titre = 'Dictées';

const MARGE_EXPIRATION_MS = 60000;
const ZOOM_MIN = 1.5;
const ZOOM_MAX = 5;

export async function rendre({ route, api, signal }) {
  const filtres = filtresDepuisQuery(route.query);
  let premier;
  try {
    premier = await api.veriteListe(route.env, paramsListe(filtres, 1), { signal });
  } catch (e) {
    if (estAnnulation(e)) throw e;
    if (e.status === 400 || e.status === 404) {
      const vue = el('div', 'vue vue-verite');
      vue.append(entetePage(null), etatErreur('Vérification indisponible', messageErreurVerite(e, route.env)));
      return vue;
    }
    throw e;
  }
  return new Page({ route, api, signal, filtres, premier }).noeud;
}

function entetePage(compte) {
  const tete = el('div', 'page-head');
  tete.append(el('h1', 'page-title', 'Vérifier les dictées'));
  if (compte) tete.append(compte);
  return tete;
}

// « 28-11 à 17:42 » (heure de Paris).
function fmtCopie(iso) {
  if (!iso) return null;
  const [, m, d] = jourParis(new Date(iso)).split('-');
  return d + '-' + m + ' à ' + heureParis(iso);
}

function libelleDictee(d) {
  return 'Dictée « ' + (d.titre || 'sans titre') + ' »';
}

class Page {
  constructor({ route, api, signal, filtres, premier }) {
    Object.assign(this, { route, api, signal, filtres });
    this.dictees = premier.dictees;
    this.pagesChargees = [premier.page];
    this.majLot(premier);
    this.actif = null;
    this.pile = []; // index des dictées déjà vues, pour ←
    this.marques = new Map(); // dictationId → marques du brouillon
    this.vueOriginale = new Map(); // dictationId → true si « Photo d'origine »
    this.pageCopie = new Map(); // dictationId → index de la photo affichée
    this.zoom = 2.5;
    this.edition = null; // { phraseIndex, position }
    this.envoi = null;

    const vue = el('div', 'vue vue-verite');
    this.compte = el('span', 'page-count');
    vue.append(entetePage(this.compte));
    vue.append(el('p', 'bloc-explication',
      'Regardez la copie, puis les mots. Les mots en rouge sont les fautes qu’Ari a vues, avec ce qu’il a lu dessous. Un clic sur un mot change sa couleur. Si tout est juste : Valider, et la dictée suivante s’ouvre.'));
    this.avancement = el('section', 'verite-avancement');
    this.annonce = el('p', 'verite-annonce');
    this.annonce.setAttribute('role', 'status');
    this.annonce.setAttribute('aria-live', 'polite');
    this.carte = el('section', 'verite-carte');
    this.carte.tabIndex = -1;
    this.aide = el('p', 'verite-aide', 'Clavier : Entrée valider · O photo d’origine · ← dictée précédente');
    this.ensuite = el('p', 'verite-ensuite');
    vue.append(this.avancement, this.annonce, this.carte, this.aide, this.ensuite);
    this.noeud = vue;

    this.majAvancement();
    this.ouvrir(indexInitial(this.dictees), { focus: false, empiler: false });
    document.addEventListener('keydown', (e) => this.surTouche(e), { signal });
  }

  majLot(r) {
    this.compteurs = r.compteurs;
    this.nbPages = r.nbPages;
    this.nbResultats = r.nbResultats;
    this.dernierLot = r.dictees.length;
    this.expireLe = r.expireLe;
  }

  indexDe(id) {
    return this.dictees.findIndex((d) => d.dictationId === id);
  }

  // ---------- En-tête ----------

  majAvancement() {
    const c = this.compteurs;
    const pct = progression(c);
    const faites = c.faites + c.ecartees;
    const enCours = this.actif != null && !estJugee(this.dictees[this.actif]) ? Math.min(c.total, faites + 1) : null;
    const ligne = el('p', 'verite-chiffres');
    if (enCours != null) {
      ligne.append(el('strong', 'verite-chiffre-valeur', enCours + ' / ' + c.total), el('span', null, ' dictée en cours · '));
    }
    ligne.append(el('span', null, pluriel(c.faites, 'vérifiée') + ' · ' + pluriel(c.ecartees, 'écartée')));
    const barre = el('div', 'verite-barre');
    barre.setAttribute('role', 'progressbar');
    barre.setAttribute('aria-valuemin', '0');
    barre.setAttribute('aria-valuemax', String(c.total));
    barre.setAttribute('aria-valuenow', String(faites));
    barre.setAttribute('aria-label', 'Dictées vérifiées ou écartées');
    const rempli = el('span', 'verite-barre-rempli');
    rempli.style.width = pct + '%';
    barre.append(rempli);
    this.avancement.replaceChildren(ligne, barre);
    this.compte.textContent = c.aJuger ? pluriel(c.aJuger, 'dictée') + ' à vérifier' : 'Aucune dictée à vérifier';
  }

  // ---------- Ouvrir une dictée ----------

  ouvrir(index, { focus = true, empiler = true } = {}) {
    this.finirEdition();
    this.edition = null;
    if (index == null || index < 0 || index >= this.dictees.length) {
      if (empiler && this.actif != null) this.pile.push(this.actif);
      this.actif = null;
      this.rendreFin();
      this.majAvancement();
      return;
    }
    if (empiler && this.actif != null && this.actif !== index) this.pile.push(this.actif);
    this.actif = index;
    const d = this.dictees[index];
    if (!this.marques.has(d.dictationId)) this.marques.set(d.dictationId, marquesInitiales(d));
    this.rendreCarte(d);
    this.majAvancement();
    this.majEnsuite();
    this.prechargerPhoto(this.dictees[indexSuivant(this.dictees, index, { revoir: this.filtres.revoir }) ?? -1]);
    if (focus) {
      this.carte.focus({ preventScroll: true });
      this.carte.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    if (this.expireLe && Date.parse(this.expireLe) - Date.now() < MARGE_EXPIRATION_MS) this.rechargerUrls();
  }

  precedente() {
    let k = this.pile.pop();
    if (k == null) k = this.actif != null ? this.actif - 1 : this.dictees.length - 1;
    if (k == null || k < 0 || k >= this.dictees.length) {
      this.annonce.textContent = 'Pas de dictée précédente.';
      return;
    }
    this.ouvrir(k, { empiler: false });
  }

  async suivante(d) {
    const index = this.indexDe(d.dictationId);
    let k = indexSuivant(this.dictees, index, { revoir: this.filtres.revoir });
    if (k == null && this.resteASuivre()) {
      await this.chargerSuite();
      k = indexSuivant(this.dictees, index, { revoir: this.filtres.revoir });
    }
    this.ouvrir(k);
  }

  resteASuivre() {
    if (this.epuise) return false;
    if (!this.filtres.revoir) return this.nbResultats > this.dernierLot;
    return Math.max(...this.pagesChargees) < this.nbPages;
  }

  // Charge la suite. Filtre « à juger » : les dictées jugées sortent de
  // la liste côté serveur, on relit la page 1 et on garde les nouvelles.
  async chargerSuite() {
    try {
      const page = this.filtres.revoir ? Math.max(...this.pagesChargees) + 1 : 1;
      const r = await this.api.veriteListe(this.route.env, paramsListe(this.filtres, page), { signal: this.signal });
      const connues = new Set(this.dictees.map((d) => d.dictationId));
      const neuves = r.dictees.filter((d) => !connues.has(d.dictationId));
      this.dictees.push(...neuves);
      this.majLot(r);
      if (!this.pagesChargees.includes(page)) this.pagesChargees.push(page);
      if (!neuves.length) this.epuise = true;
    } catch (e) {
      if (!estAnnulation(e)) this.annonce.textContent = messageErreurVerite(e, this.route.env);
    }
  }

  majEnsuite() {
    this.ensuite.replaceChildren();
    const k = this.actif == null ? null : indexSuivant(this.dictees, this.actif, { revoir: this.filtres.revoir });
    if (k == null) return;
    const d = this.dictees[k];
    const jour = d.finieLe ? jourParis(new Date(d.finieLe)).split('-').reverse().slice(0, 2).join('-') : null;
    this.ensuite.append(el('span', 'eyebrow', 'Ensuite'),
      el('span', null, [libelleDictee(d), d.enfant, d.classe, jour].filter(Boolean).join(' · ')));
  }

  // ---------- La carte ----------

  rendreCarte(d) {
    this.carte.classList.remove('is-fin');
    const tete = el('header', 'verite-tete');
    const titreCarte = el('h2', 'verite-titre', libelleDictee(d));
    const meta = el('span', 'verite-meta', [d.enfant, d.classe, d.dicteeDeMots ? 'dictée de mots' : null,
      d.finieLe ? 'copie du ' + fmtCopie(d.finieLe) : null].filter(Boolean).join(' · '));
    tete.append(titreCarte, meta);
    if (d.verite && d.verite.statut !== 'a_faire') {
      tete.append(el('span', 'chip ' + (d.verite.statut === 'fait' ? 'is-success' : 'is-info'),
        (d.verite.statut === 'fait' ? 'Vérifiée' : 'Écartée') + (d.verite.evalueLe ? ' · ' + heureParis(d.verite.evalueLe) : '')));
    }
    const prec = el('button', 'bouton verite-precedente', '← Précédente');
    prec.type = 'button';
    prec.disabled = !this.pile.length && !this.actif;
    prec.addEventListener('click', () => this.precedente());
    tete.append(prec);

    const corps = el('div', 'verite-corps');
    this.colPhoto = el('div', 'verite-photo');
    this.colMots = el('div', 'verite-mots');
    corps.append(this.colPhoto, this.colMots);
    this.rendrePhoto(d);
    this.rendreMots(d);

    this.statut = el('p', 'verite-statut');
    this.statut.setAttribute('role', 'status');
    if (d.verite && d.verite.statut !== 'a_faire') {
      this.statut.className = 'verite-statut is-enregistre';
      this.statut.textContent = texteEnregistre(d.verite);
    }
    this.carte.replaceChildren(tete, corps, this.pied(d), this.statut);
  }

  // ---------- Photo et loupe ----------

  rendrePhoto(d) {
    const col = this.colPhoto;
    col.replaceChildren();
    if (!d.photos.length) {
      col.append(el('p', 'verite-sans-photo', 'Aucune photo de cette copie.'));
      return;
    }
    const k = Math.min(this.pageCopie.get(d.dictationId) || 0, d.photos.length - 1);
    const photo = d.photos[k];
    const aRedressee = d.photos.some((p) => p.redressee);
    const originale = this.vueOriginale.get(d.dictationId) || !photo.redressee;
    const onglets = el('div', 'verite-onglets');
    onglets.setAttribute('role', 'group');
    onglets.setAttribute('aria-label', 'Quelle photo');
    const onglet = (libelle, estOriginale, desactive) => {
      const b = el('button', 'verite-onglet', libelle);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(originale === estOriginale));
      b.disabled = desactive;
      b.addEventListener('click', () => {
        this.vueOriginale.set(d.dictationId, estOriginale);
        this.rendrePhoto(d);
      });
      return b;
    };
    onglets.append(onglet('Copie redressée', false, !photo.redressee), onglet('Photo d’origine', true, !photo.originale));
    col.append(onglets);
    if (!aRedressee) col.append(el('p', 'cell-note', 'Pas de copie redressée : photo d’origine.'));

    const url = originale ? photo.originale : photo.redressee;
    const cadre = el('div', 'verite-cadre');
    if (!url) {
      cadre.append(el('p', 'verite-sans-photo', 'Photo indisponible.'));
      col.append(cadre);
      return;
    }
    const img = el('img', 'verite-image');
    img.setAttribute('alt', 'Copie de l’enfant' + (d.photos.length > 1 ? ', page ' + (k + 1) : '') + (originale ? ', photo d’origine' : ', redressée'));
    img.setAttribute('src', url);
    img.setAttribute('draggable', 'false');
    img.addEventListener('error', () => this.surPannePhoto());
    const loupe = el('div', 'verite-loupe');
    loupe.setAttribute('aria-hidden', 'true');
    loupe.hidden = true;
    cadre.append(img, loupe);
    this.brancherLoupe(cadre, img, loupe, url);
    col.append(cadre);

    if (d.photos.length > 1) {
      const pages = el('div', 'verite-pages');
      pages.setAttribute('role', 'group');
      pages.setAttribute('aria-label', 'Pages de la copie');
      d.photos.forEach((p, i) => {
        const b = el('button', 'bouton bouton-filtre verite-page', 'Page ' + (i + 1));
        b.type = 'button';
        b.setAttribute('aria-pressed', String(i === k));
        b.addEventListener('click', () => {
          this.pageCopie.set(d.dictationId, i);
          this.rendrePhoto(d);
        });
        pages.append(b);
      });
      col.append(pages);
    }
    col.append(el('p', 'verite-astuce', 'Survolez la copie pour zoomer, molette pour grossir.'));
  }

  brancherLoupe(cadre, img, loupe, url) {
    loupe.style.backgroundImage = 'url("' + url.replace(/"/g, '%22') + '")';
    const placer = (e) => {
      const r = img.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (x < 0 || y < 0 || x > r.width || y > r.height) {
        loupe.hidden = true;
        return;
      }
      loupe.hidden = false;
      const taille = loupe.offsetWidth || 180;
      const c = cadre.getBoundingClientRect();
      loupe.style.left = (e.clientX - c.left - taille / 2) + 'px';
      loupe.style.top = (e.clientY - c.top - taille / 2) + 'px';
      loupe.style.backgroundSize = (r.width * this.zoom) + 'px ' + (r.height * this.zoom) + 'px';
      loupe.style.backgroundPosition = (taille / 2 - x * this.zoom) + 'px ' + (taille / 2 - y * this.zoom) + 'px';
    };
    cadre.addEventListener('mousemove', placer);
    cadre.addEventListener('mouseleave', () => { loupe.hidden = true; });
    cadre.addEventListener('wheel', (e) => {
      if (loupe.hidden) return;
      e.preventDefault();
      this.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, this.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      placer(e);
    }, { passive: false });
  }

  prechargerPhoto(d) {
    if (!d || typeof Image !== 'function') return;
    const p = d.photos[0];
    const url = p && (p.redressee || p.originale);
    if (url) new Image().src = url;
  }

  surPannePhoto() {
    if (this.panneSignalee) return;
    this.panneSignalee = true;
    const b = el('button', 'bouton', 'Recharger les photos');
    b.type = 'button';
    b.addEventListener('click', () => {
      b.disabled = true;
      this.rechargerUrls();
    });
    this.annonce.replaceChildren(el('span', null, 'Une photo ne charge plus (lien expiré ?). '), b);
  }

  // Redemande les pages déjà chargées (URLs signées d'1 h, jamais en
  // cache) et remplace les liens des photos.
  async rechargerUrls() {
    if (this.rechargeEnCours) return;
    this.rechargeEnCours = true;
    try {
      const lots = [];
      for (const page of this.pagesChargees) {
        lots.push(await this.api.veriteListe(this.route.env, paramsListe(this.filtres, page), { signal: this.signal }));
      }
      const neuves = new Map(lots.flatMap((l) => l.dictees).map((d) => [d.dictationId, d]));
      if (lots.length) this.expireLe = lots[lots.length - 1].expireLe;
      for (const d of this.dictees) {
        const n = neuves.get(d.dictationId);
        if (n) d.photos = n.photos;
      }
      this.panneSignalee = false;
      this.annonce.textContent = 'Photos rechargées.';
      if (this.actif != null) this.rendrePhoto(this.dictees[this.actif]);
    } catch (e) {
      if (!estAnnulation(e)) this.annonce.textContent = messageErreurVerite(e, this.route.env);
    } finally {
      this.rechargeEnCours = false;
    }
  }

  // ---------- Les mots ----------

  rendreMots(d) {
    const col = this.colMots;
    const marques = this.marques.get(d.dictationId);
    const legende = el('p', 'verite-legende');
    legende.append(el('span', 'verite-pastille is-juste', 'Bien écrit'), el('span', 'verite-pastille is-faute', 'Faute de l’enfant'),
      el('span', null, 'Un clic sur un mot change sa couleur.'));
    const contenu = [legende];

    for (const phrase of d.phrases) {
      const bloc = el('div', 'verite-phrase');
      bloc.append(el('span', 'eyebrow', (d.dicteeDeMots ? 'Mot ' : 'Phrase ') + (phrase.index + 1)));
      const ligne = el('div', 'verite-ligne');
      let editeur = null;
      for (let i = 0; i < phrase.mots.length; i++) {
        const position = phrase.mots[i].position;
        const m = marqueSur(marques, phrase.index, position);
        const enEdition = this.edition && this.edition.phraseIndex === phrase.index && this.edition.position === position;
        if (m && m.position !== position) continue; // mot couvert par une marque déjà rendue
        const reference = m ? motsReference(d, phrase.index, m.position, m.nbMots) : phrase.mots[i].texte;
        const groupe = el('span', 'verite-mot-groupe');
        const mot = el('button', 'verite-mot ' + (m ? 'is-faute' : 'is-juste'), reference);
        mot.type = 'button';
        mot.dataset.phrase = String(phrase.index);
        mot.dataset.position = String(position);
        mot.setAttribute('aria-label', reference + (m ? ' : faute, l’enfant a écrit ' + (m.motEcrit || 'rien') + '. Clic : bien écrit.' : ' : bien écrit. Clic : faute.'));
        sansVolerFocus(mot);
        mot.addEventListener('click', () => {
          this.finirEdition();
          if (marqueSur(this.marques.get(d.dictationId), phrase.index, position)) {
            this.marques.set(d.dictationId, retirerMarque(this.marques.get(d.dictationId), phrase.index, position));
            this.edition = null;
          } else {
            this.edition = { phraseIndex: phrase.index, position };
          }
          this.rendreMots(d);
        });
        groupe.append(mot);
        if (m) {
          const ecrit = el('button', 'verite-ecrit');
          ecrit.type = 'button';
          ecrit.append(el('span', 'verite-ecrit-libelle', 'écrit : '), el('span', 'verite-ecrit-texte', m.motEcrit === '' ? '(oublié)' : m.motEcrit));
          ecrit.setAttribute('aria-label', 'Corriger ce que l’enfant a écrit pour ' + reference);
          sansVolerFocus(ecrit);
          ecrit.addEventListener('click', () => {
            this.finirEdition();
            this.edition = { phraseIndex: phrase.index, position };
            this.rendreMots(d);
          });
          groupe.append(ecrit);
          const nature = LIBELLE_NATURE[natureEcart(reference, m.motEcrit)];
          if (nature) groupe.append(el('span', 'verite-nature is-' + nature, nature));
        }
        if (enEdition) {
          groupe.classList.add('is-edition');
          editeur = this.editeur(d, phrase.index, position, m ? m.motEcrit : reference);
        }
        ligne.append(groupe);
      }
      bloc.append(ligne);
      if (editeur) bloc.append(editeur);
      contenu.push(bloc);
    }

    const horsTexte = fautesNonPlacees(d);
    if (horsTexte.length) {
      const bloc = el('div', 'verite-non-placees');
      bloc.append(el('span', 'eyebrow', 'Fautes d’Ari non placées dans le texte'),
        el('p', 'cell-note', 'Ari les a vues, mais pas sur un mot précis. Si l’enfant les a faites, cliquez le bon mot et saisissez ce qu’il a écrit.'));
      const liste = el('ul', 'verite-non-placees-liste');
      for (const f of horsTexte) {
        const li = el('li');
        li.append(el('span', 'verite-mot is-faute is-statique', f.segmentReference || '—'), el('span', null, ' Ari a lu : '),
          el('strong', null, f.lectureProbable || '—'), el('span', 'cell-note', ' · phrase ' + (f.phraseIndex + 1)));
        liste.append(li);
      }
      bloc.append(liste);
      contenu.push(bloc);
    }
    col.replaceChildren(...contenu);
    if (this.champEdition) {
      this.champEdition.focus();
      try { this.champEdition.select(); } catch (_) { /* sans sélection */ }
    }
  }

  editeur(d, phraseIndex, position, valeur) {
    const bulle = el('div', 'verite-editeur');
    const label = el('label', 'verite-editeur-champ');
    const champ = el('input', 'form-input verite-champ');
    champ.type = 'text';
    champ.maxLength = 200;
    champ.value = valeur;
    champ.setAttribute('autocomplete', 'off');
    champ.setAttribute('autocapitalize', 'off');
    champ.setAttribute('spellcheck', 'false');
    champ.setAttribute('enterkeyhint', 'done');
    label.append(el('span', 'form-label', 'L’enfant a écrit :'), champ);
    bulle.append(label, el('span', 'verite-editeur-aide', 'Entrée pour garder · Échap pour annuler · vide = mot oublié'));
    let fini = false;
    const garder = () => {
      if (fini) return;
      fini = true;
      this.champEdition = null;
      this.garderEdition = null;
      this.marques.set(d.dictationId, poserMarque(d, this.marques.get(d.dictationId), phraseIndex, position, champ.value));
      this.edition = null;
      this.rendreMots(d);
    };
    const annuler = () => {
      if (fini) return;
      fini = true;
      this.champEdition = null;
      this.garderEdition = null;
      this.edition = null;
      this.rendreMots(d);
    };
    champ.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); garder(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); annuler(); }
    });
    champ.addEventListener('blur', garder);
    this.champEdition = champ;
    this.garderEdition = garder;
    return bulle;
  }

  // Garde le mot en cours de saisie (avant un autre clic ou Valider).
  finirEdition() {
    if (this.garderEdition) this.garderEdition();
  }

  // ---------- Valider, écarter ----------

  pied(d) {
    const pied = el('div', 'verite-pied');
    const valider = el('button', 'bouton verite-valider');
    valider.type = 'button';
    valider.append(el('span', null, 'Valider'), el('kbd', 'verite-touche', 'Entrée'));
    sansVolerFocus(valider);
    valider.addEventListener('click', () => this.valider(d));
    this.boutonValider = valider;

    const ecarter = el('div', 'verite-ecarter');
    ecarter.setAttribute('role', 'group');
    ecarter.setAttribute('aria-label', 'À écarter');
    ecarter.append(el('span', 'verite-ecarter-libelle', 'À écarter :'));
    const deja = d.verite?.statut === 'ecarter' ? raisonDepuisTexte(d.verite.raison) : { cle: null, phraseAutre: '' };
    const champAutre = el('label', 'verite-autre');
    const autre = el('input', 'form-input verite-phrase-autre');
    autre.type = 'text';
    autre.maxLength = LIMITE_RAISON - 8;
    autre.value = deja.phraseAutre;
    autre.setAttribute('enterkeyhint', 'done');
    champAutre.append(el('span', 'form-label', 'Autre : en une phrase, puis Entrée'), autre);
    champAutre.hidden = deja.cle !== 'autre';
    const boutons = [];
    for (const r of RAISONS_ECARTER) {
      const b = el('button', 'bouton bouton-filtre verite-raison', r.bouton);
      b.type = 'button';
      b.dataset.raison = r.cle;
      b.setAttribute('aria-pressed', String(deja.cle === r.cle));
      b.addEventListener('click', () => {
        for (const x of boutons) x.setAttribute('aria-pressed', String(x === b));
        if (r.cle === 'autre') {
          champAutre.hidden = false;
          autre.focus();
          this.statut.className = 'verite-statut';
          this.statut.textContent = 'Autre : dites pourquoi en une phrase, puis Entrée.';
          return;
        }
        this.ecarter(d, r.cle, '');
      });
      boutons.push(b);
      ecarter.append(b);
    }
    autre.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      this.ecarter(d, 'autre', autre.value);
    });
    pied.append(valider, ecarter, champAutre);
    return pied;
  }

  async valider(d) {
    this.finirEdition();
    const marques = this.marques.get(d.dictationId);
    const ok = await this.envoyer(d, paramsValider(d, marques), estToutBienVu(d, marques) ? 'Validée : Ari a tout bien vu.' : null);
    if (ok) this.suivante(d);
  }

  async ecarter(d, cle, phraseAutre) {
    const params = paramsEcarter(d, cle, phraseAutre);
    if (!params) return;
    if (await this.envoyer(d, params)) this.suivante(d);
  }

  async envoyer(d, params, message) {
    if (this.envoi) return false;
    this.statut.className = 'verite-statut';
    this.statut.textContent = 'Enregistrement…';
    if (this.boutonValider) this.boutonValider.disabled = true;
    this.envoi = true;
    try {
      const r = await this.api.veriteEvaluer(this.route.env, params, { signal: this.signal });
      const avant = d.verite ? d.verite.statut : null;
      d.verite = r;
      // Le brouillon repart du verdict enregistré (avec ses écarts réels).
      this.marques.set(d.dictationId, marquesInitiales(d));
      this.compteurs = compteursApres(this.compteurs, avant, r.statut);
      this.annonce.textContent = libelleDictee(d) + ' : ' + (message || texteEnregistre(r));
      this.majAvancement();
      return true;
    } catch (e) {
      if (estAnnulation(e)) return false;
      this.statut.className = 'verite-statut is-erreur';
      this.statut.textContent = 'Non enregistré. ' + messageErreurVerite(e, this.route.env);
      return false;
    } finally {
      this.envoi = null;
      if (this.boutonValider) this.boutonValider.disabled = false;
    }
  }

  // ---------- Fin : tout est vérifié ----------

  rendreFin() {
    const c = this.compteurs;
    this.carte.classList.add('is-fin');
    this.ensuite.replaceChildren();
    const fin = el('div', 'verite-fin');
    fin.append(el('span', 'verite-coche', '✓'));
    fin.append(el('h2', 'verite-titre', c.aJuger ? 'Fin de la liste' : 'Tout est vérifié'));
    fin.append(el('p', null, c.aJuger
      ? 'Il reste ' + pluriel(c.aJuger, 'dictée') + ' à vérifier : rechargez la page.'
      : (c.faites === 1 ? 'La dictée est vérifiée.' : 'Les ' + c.faites + ' dictées sont vérifiées.') + ' Les prochaines arriveront ici d’elles-mêmes.'));
    fin.append(el('p', 'cell-note', c.faites + ' vérifiée' + (c.faites > 1 ? 's' : '') + ' sur ' + c.total + ' · ' + pluriel(c.ecartees, 'écartée')));
    if (!this.filtres.revoir) {
      fin.append(lien(construireHash({ env: this.route.env, vue: 'verite', query: { revoir: '1' } }), 'verite-lien', 'Revoir les dictées déjà vérifiées'));
    }
    if (this.pile.length) {
      const b = el('button', 'bouton verite-precedente', '← Dictée précédente');
      b.type = 'button';
      b.addEventListener('click', () => this.precedente());
      fin.append(b);
    }
    this.carte.replaceChildren(fin);
  }

  // ---------- Clavier ----------

  surTouche(e) {
    if (!this.noeud.isConnected) return;
    const action = raccourci(e);
    if (!action) return;
    if (action === 'precedente') {
      e.preventDefault();
      this.precedente();
      return;
    }
    if (this.actif == null) return;
    const d = this.dictees[this.actif];
    e.preventDefault();
    if (action === 'valider') this.valider(d);
    else if (action === 'originale') {
      this.vueOriginale.set(d.dictationId, !this.vueOriginale.get(d.dictationId));
      this.rendrePhoto(d);
    }
  }
}

// Un clic sur ce bouton ne retire pas le focus du champ ouvert : le
// champ ne se ferme pas avant le clic (sinon le bouton disparaît sous
// la souris et le clic se perd).
function sansVolerFocus(b) {
  b.addEventListener('mousedown', (e) => e.preventDefault());
}

function texteEnregistre(v) {
  const base = v.statut === 'fait'
    ? 'Vérifiée' + (v.ecarts ? ' · ' + pluriel(v.ecarts.filter((e) => e.origine !== 'inventee').length, 'faute') : '')
    : v.statut === 'ecarter' ? 'Écartée' + (v.raison ? ' (' + v.raison + ')' : '') : 'Remise à faire';
  return 'Enregistré · ' + base + (v.evalueLe ? ' · ' + heureParis(v.evalueLe) : '');
}
