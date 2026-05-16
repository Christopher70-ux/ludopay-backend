
// ══════════════════════════════════════════════════════
// FICHIER 3 : src/routes/shop.js
// Boutique cartes spéciales pour les joueurs
// ══════════════════════════════════════════════════════

// src/routes/shop.js
const express  = require('express');
const supabase = require('../config/db');
const authMW   = require('../middlewares/auth');
const router   = express.Router();

function success(res, data, code = 200) {
  return res.status(code).json({ success: true, ...data });
}
function fail(res, message, code = 400) {
  return res.status(code).json({ success: false, message });
}

// ════════════════════════════════════════════════════
// GET /api/shop — Liste des cartes disponibles
// ════════════════════════════════════════════════════
router.get('/', async (req, res) => {
  try {
    const { data: cartes } = await supabase
      .from('shop_cards')
      .select('*')
      .eq('is_active', true)
      .order('prix', { ascending: true });

    return success(res, { cartes: cartes || [] });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/shop/acheter — Acheter une carte
// ════════════════════════════════════════════════════
router.post('/acheter', authMW, async (req, res) => {
  try {
    const { card_type, quantite = 1 } = req.body;

    if (!card_type)
      return fail(res, 'Type de carte requis.');
    if (quantite < 1 || quantite > 10)
      return fail(res, 'Quantité entre 1 et 10.');

    // Vérifier que la carte existe et est active
    const { data: carte } = await supabase
      .from('shop_cards')
      .select('*')
      .eq('type', card_type)
      .eq('is_active', true)
      .maybeSingle();

    if (!carte)
      return fail(res, 'Carte introuvable ou indisponible.');

    const coutTotal = carte.prix * quantite;

    // Vérifier le solde du joueur
    const { data: user } = await supabase
      .from('users')
      .select('balance, username')
      .eq('id', req.user.id)
      .maybeSingle();

    if (!user || user.balance < coutTotal)
      return fail(res, `Solde insuffisant. Coût : ${coutTotal} jetons.`);

    // Débiter le joueur
    await supabase
      .from('users')
      .update({ balance: user.balance - coutTotal })
      .eq('id', req.user.id);

    // Vérifier si le joueur a déjà cette carte
    const { data: carteExistante } = await supabase
      .from('user_cards')
      .select('id, quantity')
      .eq('user_id', req.user.id)
      .eq('card_type', card_type)
      .maybeSingle();

    if (carteExistante) {
      // Incrémenter la quantité
      await supabase
        .from('user_cards')
        .update({ quantity: carteExistante.quantity + quantite })
        .eq('id', carteExistante.id);
    } else {
      // Créer l'entrée
      await supabase.from('user_cards').insert([{
        user_id:   req.user.id,
        card_type,
        quantity:  quantite
      }]);
    }

    // Enregistrer l'achat
    await supabase.from('card_purchases').insert([{
      user_id:   req.user.id,
      card_type,
      prix:      coutTotal
    }]);

    // Enregistrer la transaction
    await supabase.from('transactions').insert([{
      user_id:    req.user.id,
      type:       'achat',
      amount:     coutTotal,
      net_amount: coutTotal,
      status:     'success',
      reference:  `SHOP-${card_type}-${Date.now()}`
    }]);

    return success(res, {
      message:       `${quantite}x ${carte.emoji} ${carte.nom} acheté(s) !`,
      cout:          coutTotal,
      nouveau_solde: user.balance - coutTotal,
      carte: {
        type:     carte.type,
        nom:      carte.nom,
        emoji:    carte.emoji,
        quantite: (carteExistante?.quantity || 0) + quantite
      }
    });

  } catch (err) {
    console.error('Erreur achat carte:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/shop/mes-cartes — Cartes du joueur connecté
// ════════════════════════════════════════════════════
router.get('/mes-cartes', authMW, async (req, res) => {
  try {
    const { data: cartes } = await supabase
      .from('user_cards')
      .select('card_type, quantity')
      .eq('user_id', req.user.id)
      .gt('quantity', 0);

    // Enrichir avec les infos de la boutique
    const { data: shopCartes } = await supabase
      .from('shop_cards')
      .select('type, nom, emoji, description, prix');

    const cartesEnrichies = (cartes || []).map(c => {
      const info = (shopCartes || []).find(s => s.type === c.card_type);
      return {
        type:        c.card_type,
        quantite:    c.quantity,
        nom:         info?.nom         || c.card_type,
        emoji:       info?.emoji       || '🃏',
        description: info?.description || '',
        prix:        info?.prix        || 0
      };
    });

    return success(res, { cartes: cartesEnrichies });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

module.exports = router;