
// ══════════════════════════════════════════════════════
// FICHIER 2 : src/routes/wallet.js — VERSION INTERNATIONALE
// Remplace complètement le fichier précédent
// ══════════════════════════════════════════════════════
// Importer io
let io;
try { io = require('../app').io } catch(e) {}
// src/routes/wallet.js
const express  = require('express');
const supabase = require('../config/db');
const authMW   = require('../middlewares/auth');
const {
  PAYS, METHODES_PAIEMENT, NUMEROS_RECEPTION,
  TAUX_CONVERSION, SYMBOLES,
  convertirEnJetons, convertirEnDevise, getMethodesDuPays
} = require('../config/countries');
const router = express.Router();

const COMMISSION_RETRAIT = 0.10;
const RETRAIT_MIN_JETONS = 1000;

function success(res, data, code = 200) {
  return res.status(code).json({ success: true, ...data });
}
function fail(res, message, code = 400) {
  return res.status(code).json({ success: false, message });
}

// ════════════════════════════════════════════════════
// GET /api/wallet/pays — Liste de tous les pays
// ════════════════════════════════════════════════════
router.get('/pays', async (req, res) => {
  try {
    const liste = Object.entries(PAYS).map(([code, p]) => ({
      code,
      nom:       p.nom,
      drapeau:   p.drapeau,
      indicatif: p.indicatif,
      devise:    p.devise,
      symbole:   SYMBOLES[p.devise],
      langue:    p.langue,
      methodes:  p.methodes.length
    }));

    return success(res, { pays: liste });
  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/wallet/methodes/:codePays — Méthodes d'un pays
// ════════════════════════════════════════════════════
router.get('/methodes/:codePays', async (req, res) => {
  try {
    const { codePays } = req.params;
    const pays = PAYS[codePays.toUpperCase()];

    if (!pays)
      return fail(res, `Pays "${codePays}" non supporté.`, 404);

    const methodes = getMethodesDuPays(codePays.toUpperCase());

    return success(res, {
      pays: {
        code:      codePays.toUpperCase(),
        nom:       pays.nom,
        drapeau:   pays.drapeau,
        devise:    pays.devise,
        symbole:   SYMBOLES[pays.devise],
        taux:      `1 ${pays.devise} = ${TAUX_CONVERSION[pays.devise]} jetons`,
        depot_min: pays.depotMin,
        depot_max: pays.depotMax
      },
      methodes
    });
  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/wallet/taux — Taux de conversion
// ════════════════════════════════════════════════════
router.get('/taux', async (req, res) => {
  try {
    const taux = Object.entries(TAUX_CONVERSION).map(([devise, valeur]) => ({
      devise,
      symbole:         SYMBOLES[devise] || devise,
      jetons_par_unite: valeur,
      exemple:         `1 ${devise} = ${valeur} jetons`
    }));
    return success(res, { taux });
  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/wallet/solde — Solde du joueur
// ════════════════════════════════════════════════════
router.get('/solde', authMW, async (req, res) => {
  try {
    const { data: user } = await supabase
      .from('users')
      .select('balance, username, country, devise')
      .eq('id', req.user.id)
      .maybeSingle();

    if (!user) return fail(res, 'Utilisateur introuvable.', 404);

    const devise  = user.devise || 'XOF';
    const symbole = SYMBOLES[devise] || devise;

    return success(res, {
      username:       user.username,
      balance_jetons: user.balance,
      balance_devise: convertirEnDevise(user.balance, devise),
      devise,
      symbole,
      affichage:      `${convertirEnDevise(user.balance, devise)} ${symbole}`
    });
  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/wallet/depot/initier — Initier un dépôt
// ════════════════════════════════════════════════════
router.post('/depot/initier', authMW, async (req, res) => {
  try {
    const { montant, devise, methode, numero_envoi } = req.body;

    if (!montant || montant <= 0)
      return fail(res, 'Montant invalide.');
    if (!devise || !TAUX_CONVERSION[devise])
      return fail(res, 'Devise invalide.');
    if (!methode || !METHODES_PAIEMENT[methode])
      return fail(res, 'Méthode de paiement invalide.');
    if (!numero_envoi)
      return fail(res, 'Numéro d\'envoi requis.');

    // Récupérer le pays du joueur
    const { data: user } = await supabase
      .from('users')
      .select('country')
      .eq('id', req.user.id)
      .maybeSingle();

    const pays    = PAYS[user?.country || 'CI'];
    const depotMin = pays?.depotMin || 500;
    const depotMax = pays?.depotMax || 500000;

    if (montant < depotMin)
      return fail(res, `Dépôt minimum : ${depotMin} ${SYMBOLES[devise]}.`);
    if (montant > depotMax)
      return fail(res, `Dépôt maximum : ${depotMax} ${SYMBOLES[devise]}.`);

    // Convertir en jetons
    const montant_jetons  = convertirEnJetons(montant, devise);
    const taux            = TAUX_CONVERSION[devise];
    const infoMethode     = METHODES_PAIEMENT[methode];
    const numeroReception = NUMEROS_RECEPTION[methode] || 'N/A';

    // Enregistrer la demande
    const { data: depot, error } = await supabase
      .from('depots')
      .insert([{
        user_id:         req.user.id,
        montant_fcfa:    montant,   // on garde le champ pour compatibilité
        montant_jetons,
        methode,
        numero_envoi:    numero_envoi.trim(),
        devise,
        montant_devise:  montant,
        taux_conversion: taux,
        statut:          'en_attente'
      }])
      .select()
      .single();

    if (error) {
      console.error('Erreur dépôt:', error);
      return fail(res, 'Erreur lors de la demande.', 500);
    }

    return success(res, {
      message:    'Demande de dépôt enregistrée !',
      depot_id:   depot.id,
      instructions: {
        etape1: `Envoie ${montant} ${SYMBOLES[devise]} via ${infoMethode.nom}`,
        etape2: `${infoMethode.type === 'crypto' ? 'Adresse' : 'Numéro'} : ${numeroReception}`,
        etape3: 'Reviens confirmer avec ton ID de transaction',
        etape4: `Tes ${montant_jetons.toLocaleString()} jetons seront crédités après validation`
      },
      details: {
        montant:          `${montant} ${SYMBOLES[devise]}`,
        montant_jetons,
        taux:             `1 ${devise} = ${taux} jetons`,
        methode:          infoMethode.nom,
        numero_reception: numeroReception,
        delai:            'Moins de 30 minutes'
      }
    }, 201);

  } catch (err) {
    console.error('Erreur initier dépôt:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/wallet/depot/confirmer — Confirmer un dépôt
// ════════════════════════════════════════════════════
router.post('/depot/confirmer', authMW, async (req, res) => {
  try {
    const { depot_id, id_transaction } = req.body;

    if (!depot_id)       return fail(res, 'depot_id requis.');
    if (!id_transaction) return fail(res, 'ID de transaction requis.');

    const { data: depot } = await supabase
      .from('depots')
      .select('*')
      .eq('id', depot_id)
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (!depot)
      return fail(res, 'Demande de dépôt introuvable.', 404);
    if (depot.statut !== 'en_attente')
      return fail(res, `Cette demande est déjà ${depot.statut}.`);

    // Vérifier que l'ID transaction n'existe pas déjà
    const { data: txExist } = await supabase
      .from('depots')
      .select('id')
      .eq('id_transaction', id_transaction.trim())
      .maybeSingle();

    if (txExist)
      return fail(res, 'Cet ID de transaction a déjà été soumis.');

    await supabase
      .from('depots')
      .update({ id_transaction: id_transaction.trim(), statut: 'en_verification' })
      .eq('id', depot_id);

    return success(res, {
      message: '✅ Confirmation reçue ! Un admin va vérifier sous 30 minutes.',
      depot_id,
      montant_jetons: depot.montant_jetons,
      devise:         depot.devise || 'XOF'
    });

  } catch (err) {
    console.error('Erreur confirmer dépôt:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// Notifier l'admin
if (io) {
  io.emit('depot_soumis', {
    username:  req.user.username || 'Joueur',
    montant:   depot.montant_fcfa,
    devise:    depot.devise || 'FCFA',
    methode:   depot.methode
  })
}

// ════════════════════════════════════════════════════
// POST /api/wallet/retrait — Demander un retrait
// ════════════════════════════════════════════════════
router.post('/retrait', authMW, async (req, res) => {
  try {
    const { montant_jetons, methode, numero_reception, devise } = req.body;

    if (!montant_jetons || montant_jetons < RETRAIT_MIN_JETONS)
      return fail(res, `Minimum : ${RETRAIT_MIN_JETONS} jetons.`);
    if (!methode || !METHODES_PAIEMENT[methode])
      return fail(res, 'Méthode invalide.');
    if (!numero_reception)
      return fail(res, 'Numéro de réception requis.');

    // Vérifier le solde
    const { data: user } = await supabase
      .from('users')
      .select('balance, devise, country')
      .eq('id', req.user.id)
      .maybeSingle();

    if (!user || user.balance < montant_jetons)
      return fail(res, `Solde insuffisant. Tu as ${user?.balance || 0} jetons.`);

    const deviseRetrait = devise || user.devise || 'XOF';
    const commission    = Math.round(montant_jetons * COMMISSION_RETRAIT);
    const montant_net   = montant_jetons - commission;
    const montant_fcfa  = convertirEnDevise(montant_net, deviseRetrait);
    const symbole       = SYMBOLES[deviseRetrait] || deviseRetrait;

    // Débiter le solde
    await supabase
      .from('users')
      .update({ balance: user.balance - montant_jetons })
      .eq('id', req.user.id);

    // Enregistrer la demande
    const { data: retrait, error } = await supabase
      .from('retraits')
      .insert([{
        user_id:          req.user.id,
        montant_jetons,
        commission,
        montant_net,
        montant_fcfa,
        methode,
        numero_reception: numero_reception.trim(),
        devise:           deviseRetrait,
        montant_devise:   montant_fcfa,
        statut:           'en_attente'
      }])
      .select()
      .single();

    if (error) {
      await supabase
        .from('users')
        .update({ balance: user.balance })
        .eq('id', req.user.id);
      return fail(res, 'Erreur lors de la demande.', 500);
    }

    await supabase.from('transactions').insert([{
      user_id:    req.user.id,
      type:       'retrait',
      amount:     montant_jetons,
      commission,
      net_amount: montant_net,
      method:     methode,
      status:     'pending',
      reference:  `RET-${retrait.id.slice(0, 8)}`
    }]);

    return success(res, {
      message:    'Demande de retrait enregistrée !',
      retrait_id: retrait.id,
      details: {
        montant_brut:     `${montant_jetons} jetons`,
        commission:       `${commission} jetons (10%)`,
        montant_net:      `${montant_net} jetons`,
        montant_devise:   `${montant_fcfa} ${symbole}`,
        methode:          METHODES_PAIEMENT[methode].nom,
        numero_reception: numero_reception.trim(),
        delai:            'Traitement sous 24h ouvrées'
      }
    });

  } catch (err) {
    console.error('Erreur retrait:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/wallet/historique
// ════════════════════════════════════════════════════
router.get('/historique', authMW, async (req, res) => {
  try {
    const page  = parseInt(req.query.page)  || 1;
    const limit = parseInt(req.query.limit) || 20;
    const from  = (page - 1) * limit;
    const to    = from + limit - 1;

    const { data: transactions, count } = await supabase
      .from('transactions')
      .select('*', { count: 'exact' })
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false })
      .range(from, to);

    const { data: depots } = await supabase
      .from('depots')
      .select('id, montant_jetons, methode, statut, devise, created_at')
      .eq('user_id', req.user.id)
      .in('statut', ['en_attente', 'en_verification']);

    const { data: retraits } = await supabase
      .from('retraits')
      .select('id, montant_jetons, montant_devise, methode, statut, devise, created_at')
      .eq('user_id', req.user.id)
      .eq('statut', 'en_attente');

    const ICONES = {
      depot: '⬇️', retrait: '⬆️', gain: '🏆',
      bonus: '🎁', achat: '🃏',   mise: '🎮',
      remboursement: '↩️', credit_admin: '💰', debit_admin: '💸'
    };

    return success(res, {
      transactions: (transactions || []).map(tx => ({
        ...tx,
        icone: ICONES[tx.type] || '💰'
      })),
      en_attente: { depots: depots || [], retraits: retraits || [] },
      pagination: {
        page, limit,
        total:       count || 0,
        total_pages: Math.ceil((count || 0) / limit)
      }
    });
  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/wallet/stats
// ════════════════════════════════════════════════════
router.get('/stats', authMW, async (req, res) => {
  try {
    const { data: user } = await supabase
      .from('users')
      .select('balance, devise')
      .eq('id', req.user.id)
      .maybeSingle();

    const devise  = user?.devise || 'XOF';
    const symbole = SYMBOLES[devise] || devise;

    const { data: depots   } = await supabase.from('transactions')
      .select('amount').eq('user_id', req.user.id).eq('type', 'depot').eq('status', 'success');
    const { data: retraits } = await supabase.from('transactions')
      .select('net_amount').eq('user_id', req.user.id).eq('type', 'retrait').eq('status', 'success');
    const { data: gains    } = await supabase.from('transactions')
      .select('net_amount').eq('user_id', req.user.id).eq('type', 'gain');

    const totD = (depots   || []).reduce((s, t) => s + t.amount,     0);
    const totR = (retraits || []).reduce((s, t) => s + t.net_amount, 0);
    const totG = (gains    || []).reduce((s, t) => s + t.net_amount, 0);

    return success(res, {
      solde: {
        jetons: user?.balance || 0,
        devise: convertirEnDevise(user?.balance || 0, devise),
        symbole
      },
      total_depose:  { jetons: totD, devise: convertirEnDevise(totD, devise), symbole },
      total_retire:  { jetons: totR, devise: convertirEnDevise(totR, devise), symbole },
      total_gagne:   { jetons: totG, devise: convertirEnDevise(totG, devise), symbole },
      taux: `1 ${devise} = ${TAUX_CONVERSION[devise]} jetons`
    });
  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

module.exports = router;