
const express   = require('express');
const supabase  = require('../config/db');
const authMW    = require('../middlewares/auth');
const adminAuth = require('../middlewares/adminAuth');
const {
  CONFIGS, genererRound1, genererRoundSuivant,
  calculerGains, getRoundLabel, getTypeMatch
} = require('../services/tournamentLogic');
const router = express.Router();

function success(res, data, code = 200) {
  return res.status(code).json({ success: true, ...data });
}
function fail(res, message, code = 400) {
  return res.status(code).json({ success: false, message });
}

// ════════════════════════════════════════════════════
// GET /api/tournaments — Liste des tournois disponibles
// ════════════════════════════════════════════════════
router.get('/', async (req, res) => {
  try {
    const { type, statut } = req.query;

    let query = supabase
      .from('tournaments')
      .select(`
        id, nom, type, statut, mise_entree,
        max_joueurs, joueurs_inscrits,
        cagnotte_nette, gains_1er, gains_2eme,
        repartition_1er, repartition_2eme,
        round_actuel, nb_rounds,
        debut_at, created_at
      `)
      .order('debut_at', { ascending: true });

    if (type)   query = query.eq('type', type);
    if (statut) query = query.eq('statut', statut);
    else        query = query.in('statut', ['ouvert', 'en_cours']);

    const { data: tournois, error } = await query;
    if (error) return fail(res, 'Erreur récupération tournois.', 500);

    // Ajouter infos calculées
    const enrichis = (tournois || []).map(t => ({
      ...t,
      places_restantes: t.max_joueurs - t.joueurs_inscrits,
      complet:          t.joueurs_inscrits >= t.max_joueurs,
      round_label:      getRoundLabel(t.type, t.round_actuel),
      commission:       '15%'
    }));

    return success(res, { tournois: enrichis });

  } catch (err) {
    console.error('Erreur GET /tournaments:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/tournaments/:id — Détails d'un tournoi
// ════════════════════════════════════════════════════
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    // Tournoi
    const { data: tournoi } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (!tournoi) return fail(res, 'Tournoi introuvable.', 404);

    // Joueurs inscrits
    const { data: joueurs } = await supabase
      .from('tournament_players')
      .select(`
        user_id, statut, position, gains,
        users(username, avatar, level)
      `)
      .eq('tournament_id', id)
      .order('inscrit_at', { ascending: true });

    // Matchs du round actuel
    const { data: matchs } = await supabase
      .from('tournament_matches')
      .select('*')
      .eq('tournament_id', id)
      .eq('round', tournoi.round_actuel)
      .order('match_num', { ascending: true });

    return success(res, {
      tournoi: {
        ...tournoi,
        places_restantes: tournoi.max_joueurs - tournoi.joueurs_inscrits,
        complet:          tournoi.joueurs_inscrits >= tournoi.max_joueurs,
        round_label:      getRoundLabel(tournoi.type, tournoi.round_actuel)
      },
      joueurs:  joueurs || [],
      matchs:   matchs  || []
    });

  } catch (err) {
    console.error('Erreur GET /tournaments/:id:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/tournaments/creer — Créer un tournoi (Admin)
// ════════════════════════════════════════════════════
router.post('/creer', adminAuth, async (req, res) => {
  try {
    const {
      nom, type, mise_entree,
      repartition_1er, repartition_2eme,
      debut_at
    } = req.body;

    // Validations
    if (!nom)        return fail(res, 'Nom du tournoi requis.');
    if (!type || !['vendredi', 'mardi', 'flash'].includes(type))
      return fail(res, 'Type invalide : vendredi, mardi ou flash.');
    if (!mise_entree || mise_entree < 100)
      return fail(res, 'Mise minimum : 100 jetons.');

    const rep1 = repartition_1er  || 0.70;
    const rep2 = repartition_2eme || 0.30;

    if (Math.abs(rep1 + rep2 - 1) > 0.001)
      return fail(res, 'La somme des répartitions doit être égale à 100%.');

    const config      = CONFIGS[type];
    const maxJoueurs  = config.maxJoueurs;
    const gains       = calculerGains(mise_entree, maxJoueurs, rep1, rep2);

    // Date de début par défaut selon le type
    let debutAt = debut_at ? new Date(debut_at) : null;
    if (!debutAt) {
      const now = new Date();
      if (type === 'flash') {
        // Prochain début d'heure
        debutAt = new Date(now);
        debutAt.setMinutes(0, 0, 0);
        debutAt.setHours(debutAt.getHours() + 1);
      } else if (type === 'vendredi') {
        // Prochain vendredi 21h00
        const day = now.getDay();
        const diff = (5 - day + 7) % 7 || 7;
        debutAt = new Date(now);
        debutAt.setDate(debutAt.getDate() + diff);
        debutAt.setHours(21, 0, 0, 0);
      } else if (type === 'mardi') {
        // Prochain mardi 20h00
        const day = now.getDay();
        const diff = (2 - day + 7) % 7 || 7;
        debutAt = new Date(now);
        debutAt.setDate(debutAt.getDate() + diff);
        debutAt.setHours(20, 0, 0, 0);
      }
    }

    const { data: tournoi, error } = await supabase
      .from('tournaments')
      .insert([{
        nom,
        type,
        statut:          'ouvert',
        mise_entree,
        commission:      0.15,
        max_joueurs:     maxJoueurs,
        joueurs_inscrits: 0,
        cagnotte_brute:  gains.brut,
        cagnotte_nette:  gains.net,
        gains_1er:       gains.gains1er,
        gains_2eme:      gains.gains2eme,
        repartition_1er: rep1,
        repartition_2eme: rep2,
        round_actuel:    0,
        nb_rounds:       config.nbRounds,
        debut_at:        debutAt.toISOString(),
        cree_par:        null
      }])
      .select()
      .single();

    if (error) {
      console.error('Erreur création tournoi:', error);
      return fail(res, 'Erreur lors de la création.', 500);
    }

    return success(res, {
      message: `Tournoi "${nom}" créé avec succès !`,
      tournoi: {
        ...tournoi,
        gains_potentiels: {
          '1er': gains.gains1er,
          '2eme': gains.gains2eme,
          commission: gains.commission
        }
      }
    }, 201);

  } catch (err) {
    console.error('Erreur POST /tournaments/creer:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/tournaments/:id/inscrire — S'inscrire
// ════════════════════════════════════════════════════
router.post('/:id/inscrire', authMW, async (req, res) => {
  try {
    const { id } = req.params;

    // Vérifier le tournoi
    const { data: tournoi } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (!tournoi)
      return fail(res, 'Tournoi introuvable.', 404);
    if (tournoi.statut !== 'ouvert')
      return fail(res, 'Les inscriptions sont fermées.');
    if (tournoi.joueurs_inscrits >= tournoi.max_joueurs)
      return fail(res, 'Tournoi complet.');

    // Vérifier si déjà inscrit
    const { data: dejaInscrit } = await supabase
      .from('tournament_players')
      .select('id')
      .eq('tournament_id', id)
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (dejaInscrit)
      return fail(res, 'Tu es déjà inscrit à ce tournoi.');

    // Vérifier le solde
    const { data: user } = await supabase
      .from('users')
      .select('balance, username')
      .eq('id', req.user.id)
      .maybeSingle();

    if (!user || user.balance < tournoi.mise_entree)
      return fail(res, `Solde insuffisant. Mise : ${tournoi.mise_entree} jetons.`);

    // Débiter la mise
    await supabase
      .from('users')
      .update({ balance: user.balance - tournoi.mise_entree })
      .eq('id', req.user.id);

    // Enregistrer la transaction
    await supabase.from('transactions').insert([{
      user_id:    req.user.id,
      type:       'mise',
      amount:     tournoi.mise_entree,
      net_amount: tournoi.mise_entree,
      status:     'success',
      reference:  `TOURN-${id}-${req.user.id.slice(0, 8)}`
    }]);

    // Inscrire le joueur
    await supabase.from('tournament_players').insert([{
      tournament_id: id,
      user_id:       req.user.id,
      statut:        'actif'
    }]);

    // Mettre à jour le compteur
    const nouveauNb = tournoi.joueurs_inscrits + 1;
    await supabase
      .from('tournaments')
      .update({ joueurs_inscrits: nouveauNb })
      .eq('id', id);

    // Si tournoi complet → démarrer
    if (nouveauNb >= tournoi.max_joueurs) {
      await demarrerTournoi(id);
    }

    return success(res, {
      message: `Inscription confirmée ! Mise de ${tournoi.mise_entree} jetons déduite.`,
      tournoi: {
        id:              tournoi.id,
        nom:             tournoi.nom,
        joueurs:         nouveauNb,
        max:             tournoi.max_joueurs,
        places_restantes: tournoi.max_joueurs - nouveauNb,
        debut_at:        tournoi.debut_at
      }
    });

  } catch (err) {
    console.error('Erreur inscription tournoi:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/tournaments/:id/resultat — Enregistrer résultat
// (Appelé par le serveur de jeu après chaque match)
// ════════════════════════════════════════════════════
router.post('/:id/resultat', authMW, async (req, res) => {
  try {
    const { id }       = req.params;
    const { match_id, gagnant_id, perdant_id } = req.body;

    if (!match_id || !gagnant_id)
      return fail(res, 'match_id et gagnant_id requis.');

    // Récupérer le match
    const { data: match } = await supabase
      .from('tournament_matches')
      .select('*')
      .eq('id', match_id)
      .maybeSingle();

    if (!match) return fail(res, 'Match introuvable.', 404);
    if (match.statut === 'termine') return fail(res, 'Match déjà terminé.');

    // Récupérer le tournoi
    const { data: tournoi } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (!tournoi) return fail(res, 'Tournoi introuvable.', 404);

    // Marquer le match terminé
    await supabase
      .from('tournament_matches')
      .update({
        gagnant_id,
        statut:  'termine',
        fini_at: new Date().toISOString()
      })
      .eq('id', match_id);

    // Éliminer le(s) perdant(s)
    if (perdant_id) {
      await supabase
        .from('tournament_players')
        .update({ statut: 'elimine' })
        .eq('tournament_id', id)
        .eq('user_id', perdant_id);
    }

    // Vérifier si tous les matchs du round sont terminés
    const { data: matchsRound } = await supabase
      .from('tournament_matches')
      .select('statut')
      .eq('tournament_id', id)
      .eq('round', tournoi.round_actuel);

    const tousTermines = (matchsRound || []).every(m => m.statut === 'termine');

    if (tousTermines) {
      await passerRoundSuivant(tournoi);
    }

    return success(res, {
      message: 'Résultat enregistré.',
      round_complet: tousTermines
    });

  } catch (err) {
    console.error('Erreur résultat tournoi:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/tournaments/:id/abandonner — Abandon
// ════════════════════════════════════════════════════
router.post('/:id/abandonner', authMW, async (req, res) => {
  try {
    const { id }     = req.params;
    const { match_id } = req.body;

    // Éliminer le joueur qui abandonne
    await supabase
      .from('tournament_players')
      .update({ statut: 'elimine' })
      .eq('tournament_id', id)
      .eq('user_id', req.user.id);

    // Si match en cours → l'adversaire gagne automatiquement
    if (match_id) {
      const { data: match } = await supabase
        .from('tournament_matches')
        .select('*')
        .eq('id', match_id)
        .maybeSingle();

      if (match) {
        // Trouver l'adversaire
        const adversaireId = match.joueur1_id === req.user.id
          ? match.joueur2_id
          : match.joueur1_id;

        await supabase
          .from('tournament_matches')
          .update({
            gagnant_id: adversaireId,
            statut:     'termine',
            fini_at:    new Date().toISOString()
          })
          .eq('id', match_id);
      }
    }

    return success(res, {
      message: 'Tu as abandonné le tournoi. Ta mise est perdue.'
    });

  } catch (err) {
    console.error('Erreur abandon:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/tournaments/:id/bracket — Voir le bracket
// ════════════════════════════════════════════════════
router.get('/:id/bracket', async (req, res) => {
  try {
    const { id } = req.params;

    const { data: matchs } = await supabase
      .from('tournament_matches')
      .select('*')
      .eq('tournament_id', id)
      .order('round', { ascending: true })
      .order('match_num', { ascending: true });

    const { data: tournoi } = await supabase
      .from('tournaments')
      .select('type, nb_rounds, round_actuel, statut')
      .eq('id', id)
      .maybeSingle();

    if (!tournoi) return fail(res, 'Tournoi introuvable.', 404);

    // Grouper les matchs par round
    const bracket = {};
    (matchs || []).forEach(m => {
      if (!bracket[m.round]) {
        bracket[m.round] = {
          round:  m.round,
          label:  getRoundLabel(tournoi.type, m.round),
          matchs: []
        };
      }
      bracket[m.round].matchs.push(m);
    });

    return success(res, {
      bracket:      Object.values(bracket),
      round_actuel: tournoi.round_actuel,
      nb_rounds:    tournoi.nb_rounds,
      statut:       tournoi.statut
    });

  } catch (err) {
    console.error('Erreur bracket:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// FONCTIONS INTERNES
// ════════════════════════════════════════════════════

// ── Démarrer un tournoi ───────────────────────────────
async function demarrerTournoi(tournamentId) {
  const { data: tournoi } = await supabase
    .from('tournaments')
    .select('*')
    .eq('id', tournamentId)
    .maybeSingle();

  if (!tournoi) return;

  // Récupérer les joueurs
  const { data: joueurs } = await supabase
    .from('tournament_players')
    .select('user_id, users(username)')
    .eq('tournament_id', tournamentId)
    .eq('statut', 'actif');

  if (!joueurs || joueurs.length < 2) return;

  // Passer au round 1
  await supabase
    .from('tournaments')
    .update({ statut: 'en_cours', round_actuel: 1 })
    .eq('id', tournamentId);

  // Générer les matchs du round 1
  const config     = CONFIGS[tournoi.type];
  const round1Info = config.rounds[0];
  const joueursIds = joueurs.map(j => ({ id: j.user_id }));
  const matchs     = genererRound1(joueursIds, round1Info.type);

  // Insérer les matchs en base
  await supabase.from('tournament_matches').insert(
    matchs.map(m => ({
      tournament_id: tournamentId,
      round:         1,
      ...m,
      statut: 'en_cours'
    }))
  );

  console.log(`🏆 Tournoi ${tournoi.nom} démarré — Round 1 généré (${matchs.length} matchs)`);
}

// ── Passer au round suivant ───────────────────────────
async function passerRoundSuivant(tournoi) {
  const prochainRound = tournoi.round_actuel + 1;

  // Récupérer les gagnants du round actuel
  const { data: matchsTermines } = await supabase
    .from('tournament_matches')
    .select('gagnant_id')
    .eq('tournament_id', tournoi.id)
    .eq('round', tournoi.round_actuel)
    .eq('statut', 'termine');

  const gagnants = (matchsTermines || []).map(m => ({ id: m.gagnant_id }));

  // Si plus qu'un gagnant → c'est le vainqueur final
  if (gagnants.length === 1) {
    await terminerTournoi(tournoi, gagnants[0].id);
    return;
  }

  // Si 2 gagnants → finale
  if (gagnants.length === 2 && prochainRound > tournoi.nb_rounds - 1) {
    await terminerTournoi(tournoi, gagnants[0].id, gagnants[1].id);
    return;
  }

  // Mettre à jour le round
  await supabase
    .from('tournaments')
    .update({ round_actuel: prochainRound })
    .eq('id', tournoi.id);

  // Générer les matchs du prochain round
  const typeMatch = getTypeMatch(tournoi.type, prochainRound);
  const matchs    = genererRoundSuivant(gagnants, prochainRound);

  await supabase.from('tournament_matches').insert(
    matchs.map(m => ({
      tournament_id: tournoi.id,
      round:         prochainRound,
      ...m,
      statut: 'en_cours'
    }))
  );

  console.log(`🏆 Tournoi ${tournoi.nom} — Round ${prochainRound} généré (${matchs.length} matchs)`);
}

// ── Terminer le tournoi et créditer les gagnants ─────
async function terminerTournoi(tournoi, gagnant1Id, gagnant2Id = null) {
  // Marquer terminé
  await supabase
    .from('tournaments')
    .update({ statut: 'termine', fin_at: new Date().toISOString() })
    .eq('id', tournoi.id);

  // Créditer le 1er
  const { data: premier } = await supabase
    .from('users').select('balance').eq('id', gagnant1Id).maybeSingle();
  await supabase.from('users')
    .update({ balance: (premier?.balance || 0) + tournoi.gains_1er, wins: supabase.rpc('increment', { x: 1 }) })
    .eq('id', gagnant1Id);
  await supabase.from('transactions').insert([{
    user_id: gagnant1Id, type: 'gain',
    amount: tournoi.gains_1er, net_amount: tournoi.gains_1er,
    status: 'success',
    reference: `TOURN-WIN1-${tournoi.id.slice(0, 8)}`
  }]);
  await supabase.from('tournament_players')
    .update({ statut: 'gagnant', position: 1, gains: tournoi.gains_1er })
    .eq('tournament_id', tournoi.id).eq('user_id', gagnant1Id);

  // Créditer le 2ème
  if (gagnant2Id) {
    const { data: deuxieme } = await supabase
      .from('users').select('balance').eq('id', gagnant2Id).maybeSingle();
    await supabase.from('users')
      .update({ balance: (deuxieme?.balance || 0) + tournoi.gains_2eme })
      .eq('id', gagnant2Id);
    await supabase.from('transactions').insert([{
      user_id: gagnant2Id, type: 'gain',
      amount: tournoi.gains_2eme, net_amount: tournoi.gains_2eme,
      status: 'success',
      reference: `TOURN-WIN2-${tournoi.id.slice(0, 8)}`
    }]);
    await supabase.from('tournament_players')
      .update({ statut: 'gagnant', position: 2, gains: tournoi.gains_2eme })
      .eq('tournament_id', tournoi.id).eq('user_id', gagnant2Id);
  }

  console.log(`🏆 Tournoi ${tournoi.nom} TERMINÉ !`);
  console.log(`   🥇 1er (${gagnant1Id}) : +${tournoi.gains_1er} jetons`);
  if (gagnant2Id) console.log(`   🥈 2ème (${gagnant2Id}) : +${tournoi.gains_2eme} jetons`);
}

module.exports = router;