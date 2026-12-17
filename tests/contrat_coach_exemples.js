// Exemples recopiés du contrat aristocles_voice_proto
// docs/reference/contrat-dashboard.md v2.18 (COACH-PARENTS T1, 17-12-2026) :
// § 2.22 action `coach` (fixture de tests/coach_test.ts, données fictives)
// et § 2.7 champ `conversations_coach[]` de la fiche `enfant`, pour Léa.

export const EXEMPLE_COACH = {
  "from": "2026-09-16T10:00:00.000Z",
  "to": "2026-12-17T10:00:00.000Z",
  "mois": "2026-12-01",
  "socle": true,
  "coach_ouvert": true,
  "plafond_defaut": 200,
  "totaux": {
    "comptes": 3,
    "questions_mois": 200,
    "conversations": 2,
    "conversations_sans_enfant": 1,
    "comptes_coupes": 1,
    "comptes_au_plafond": 1
  },
  "comptes": [
    {
      "parent_id": "0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a",
      "parent_email": "parent-a@example.org",
      "compte_interne": false,
      "quota": {
        "questions_mois": 150,
        "plafond": 200,
        "plafond_personnalise": false,
        "coupe": false,
        "plafond_atteint": false,
        "reglage_maj_at": null
      },
      "derniere_conversation_at": "2026-12-16T19:00:00.000Z",
      "conversations": [
        {
          "id": "c0c0c0c0-0000-4000-8000-000000000002",
          "enfant_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          "prenom_enfant": "Léa",
          "entree_periode_cle": "2026-2027",
          "messages": [
            {
              "role": "user",
              "content": "Léa bloque sur les fractions, que faire ?"
            },
            {
              "role": "assistant",
              "content": "Bonne question, regardons ensemble."
            }
          ],
          "nb_messages": 2,
          "modele": "anthropic/claude-sonnet-5.5",
          "cree_at": "2026-12-16T19:00:00.000Z",
          "maj_at": "2026-12-16T19:00:00.000Z"
        },
        {
          "id": "c0c0c0c0-0000-4000-8000-000000000001",
          "enfant_id": null,
          "prenom_enfant": null,
          "entree_periode_cle": "2026-2027",
          "messages": [
            {
              "role": "user",
              "content": "Comment parler des écrans à mes deux enfants ?"
            },
            {
              "role": "assistant",
              "content": "Bonne question, regardons ensemble."
            }
          ],
          "nb_messages": 2,
          "modele": "anthropic/claude-sonnet-5.5",
          "cree_at": "2026-12-15T19:00:00.000Z",
          "maj_at": "2026-12-15T19:00:00.000Z"
        }
      ]
    },
    {
      "parent_id": "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b",
      "parent_email": "parent-b@example.org",
      "compte_interne": false,
      "quota": {
        "questions_mois": 50,
        "plafond": 50,
        "plafond_personnalise": true,
        "coupe": false,
        "plafond_atteint": true,
        "reglage_maj_at": "2026-12-01T09:00:00.000Z"
      },
      "derniere_conversation_at": null,
      "conversations": []
    },
    {
      "parent_id": "0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c",
      "parent_email": "parent-c@example.org",
      "compte_interne": false,
      "quota": {
        "questions_mois": 0,
        "plafond": 200,
        "plafond_personnalise": false,
        "coupe": true,
        "plafond_atteint": false,
        "reglage_maj_at": "2026-12-02T09:00:00.000Z"
      },
      "derniere_conversation_at": null,
      "conversations": []
    }
  ]
};

export const EXEMPLE_ENFANT_COACH = {
  "conversations_coach": [
    {
      "id": "c0c0c0c0-0000-4000-8000-000000000002",
      "enfant_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "prenom_enfant": "Léa",
      "entree_periode_cle": "2026-2027",
      "messages": [
        {
          "role": "user",
          "content": "Léa bloque sur les fractions, que faire ?"
        },
        {
          "role": "assistant",
          "content": "Bonne question, regardons ensemble."
        }
      ],
      "nb_messages": 2,
      "modele": "anthropic/claude-sonnet-5.5",
      "cree_at": "2026-12-16T19:00:00.000Z",
      "maj_at": "2026-12-16T19:00:00.000Z"
    }
  ]
};
