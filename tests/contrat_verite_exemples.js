// Exemples recopiés du contrat vérité des dictées (aristocles-A
// docs/revues/contrat-verite-dictee-2026-12-01.md, § 4 et § 5, lot 200).

export const EXEMPLE_VERITE_LISTE = {
  "compteurs": { "total": 12, "a_juger": 9, "faites": 2, "ecartees": 1 },
  "nb_resultats": 12,
  "page": 1,
  "par_page": 20,
  "nb_pages": 1,
  "validite_s": 3600,
  "expire_le": "2026-12-20T10:00:00.000Z",
  "dictees": [
    {
      "dictation_id": "uuid",
      "rang": 1,
      "finie_le": "2026-12-19T17:02:00.000Z",
      "enfant": "E-aaaaaa",
      "classe": "CE2",
      "titre": "Le chat",
      "dictee_de_mots": false,
      "copie_de_mots": false,
      "phrases": [
        {
          "index": 0,
          "texte": "Le chat dort.",
          "mots": [
            { "position": 0, "texte": "Le" },
            { "position": 1, "texte": "chat" },
            { "position": 2, "texte": "dort." }
          ],
          "lecture_ari": "Le chas dort."
        }
      ],
      "fautes_ari": [
        {
          "fault_id": "uuid",
          "phrase_index": 0,
          "position": 1,
          "nb_mots": 1,
          "segment_reference": "chat",
          "lecture_probable": "chas",
          "regle_code": "lettre_muette",
          "type_ecart": "lettre",
          "confiance": 0.9,
          "verdict": "confirme",
          "reglee_par": "trouvee_seule"
        }
      ],
      "photos": [
        { "rang": 1, "redressee": "https://…signée…", "originale": "https://…signée…" }
      ],
      "verite": null
    }
  ]
};

export const EXEMPLE_VERITE_EVALUER = {
  "dictation_id": "uuid",
  "statut": "fait",
  "raison": null,
  "commentaire": null,
  "evalue_le": "2026-12-20T09:00:00.000Z",
  "ecarts": [
    {
      "phrase_index": 0, "position": 1, "nb_mots": 1,
      "mot_reference": "chat", "mot_ecrit": "chas", "lecture_ari": "chas",
      "fault_id": "uuid", "origine": "vue", "nature": "mot"
    }
  ]
};
