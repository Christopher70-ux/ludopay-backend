
// ══════════════════════════════════════════════════════
// FICHIER 1 : src/middlewares/adminAuth.js
// Middleware de vérification du token Admin
// ══════════════════════════════════════════════════════

// src/middlewares/adminAuth.js
const jwt = require('jsonwebtoken');

module.exports = (req, res, next) => {
  const header = req.headers['authorization'];
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Accès admin refusé. Token manquant.'
    });
  }

  const token = header.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_ADMIN_SECRET);
    // Vérifier que c'est bien un token admin
    if (!decoded.isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Accès refusé. Droits administrateur requis.'
      });
    }
    req.admin = decoded;
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Token admin invalide ou expiré.'
    });
  }
};