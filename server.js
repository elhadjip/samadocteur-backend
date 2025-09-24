const express = require('express');
const mysql = require('mysql2');
const bodyParser = require('body-parser');
const cors = require('cors');
const axios = require('axios');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json());

// Connexion à MySQL
const db = mysql.createConnection({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'samadocteur'
});

db.connect(err => {
  if (err) {
    console.error('Erreur MySQL:', err);
    return;
  }
  console.log('✅ Connecté à MySQL');
});

// Token Orange Sénégal
let token = null;

async function getOrangeToken() {
  try {
    const res = await axios.post('https://api.orange.sn/oauth/v3/token', {
      client_id: process.env.ORANGE_CLIENT_ID,
      client_secret: process.env.ORANGE_CLIENT_SECRET,
      grant_type: 'client_credentials'
    });
    token = res.data.access_token;
  } catch (err) {
    console.error('Erreur récupération token Orange:', err.message);
  }
}

async function envoyerSMS(numero, message) {
  if (!token) await getOrangeToken();
  try {
    await axios.post('https://api.orange.sn/sms/send', {
      to: numero,
      message
    }, {
      headers: { Authorization: `Bearer ${token}` }
    });
  } catch (err) {
    console.error('Erreur envoi SMS:', err.message);
  }
}

// ================== ROUTES ==================

// Test API
app.get('/', (req, res) => {
  res.send('✅ API SamaDocteur est en ligne');
});

// Inscription
app.post('/api/register', (req, res) => {
  const { nom, tel, mdp } = req.body;
  if (!nom || !tel || !mdp) return res.json({ success: false, message: 'Tous les champs sont requis' });
  if (!/^(\+221)[0-9]{7}$/.test(tel)) return res.json({ success: false, message: 'Numéro invalide' });

  db.query('INSERT INTO utilisateurs (nom, tel, mdp) VALUES (?, ?, ?)', [nom, tel, mdp], (err, result) => {
    if (err) return res.json({ success: false, message: 'Utilisateur déjà existant ou erreur serveur' });
    res.json({ success: true });
  });
});

// Connexion
app.post('/api/login', (req, res) => {
  const { tel, mdp } = req.body;
  db.query('SELECT * FROM utilisateurs WHERE tel=? AND mdp=?', [tel, mdp], (err, results) => {
    if (err) return res.json({ success: false, message: 'Erreur serveur' });
    if (results.length === 0) return res.json({ success: false, message: 'Numéro ou mot de passe invalide' });
    res.json({ success: true, nom: results[0].nom });
  });
});

// Liste des médecins
app.get('/api/medecins', (req, res) => {
  const sql = `
    SELECT m.id, m.nom, m.specialite, m.ville, m.telephone, 
           e.nom AS etablissement, e.ville AS villeEtab, e.adresse, e.telephone AS telEtab
    FROM medecins m
    JOIN etablissements e ON m.etablissementId = e.id
  `;
  db.query(sql, (err, results) => {
    if (err) return res.json([]);
    res.json(results);
  });
});

// Prendre rendez-vous
app.post('/api/rdvs', (req, res) => {
  const { tel, medecinId, date, heure, motif } = req.body;
  if (!tel || !medecinId || !date || !heure || !motif) return res.json({ success: false, message: 'Tous les champs sont requis' });
  if (!/^(\+221)[0-9]{7}$/.test(tel)) return res.json({ success: false, message: 'Numéro invalide' });

  db.query(
    'INSERT INTO rdv (tel, medecinId, date, heure, motif) VALUES (?, ?, ?, ?, ?)',
    [tel, medecinId, date, heure, motif],
    (err, result) => {
      if (err) return res.json({ success: false, message: 'Erreur serveur' });

      // Récupérer le nom du médecin pour le SMS
      db.query('SELECT nom FROM medecins WHERE id=?', [medecinId], async (err2, rows) => {
        if (!err2 && rows.length > 0) {
          const message = `Bonjour, votre RDV avec le Dr ${rows[0].nom} est confirmé le ${date} à ${heure}.`;
          await envoyerSMS(tel, message);
        }
      });

      res.json({ success: true });
    }
  );
});

// Historique des RDVs
app.get('/api/rdvs/:tel', (req, res) => {
  const { tel } = req.params;
  const sql = `
    SELECT r.id, r.date, r.heure, r.motif, m.nom AS nomMedecin, e.nom AS etablissement
    FROM rdv r
    JOIN medecins m ON r.medecinId = m.id
    JOIN etablissements e ON m.etablissementId = e.id
    WHERE r.tel=?
  `;
  db.query(sql, [tel], (err, results) => {
    if (err) return res.json([]);
    res.json(results);
  });
});

// Lancer le serveur
app.listen(PORT, () => console.log(`🚀 Serveur SamaDocteur démarré sur http://localhost:${PORT}`));
