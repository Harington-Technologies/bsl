// Lecture d'un Excel ou CSV : repérage des colonnes, dates, montants. Rien n'est envoyé sur Internet.
(function (racine, fabrique) {
  if (typeof module === 'object' && module.exports) module.exports = fabrique(require('../vendor/xlsx.full.min.js'), require('./moteur.js'));
  else racine.IMPORT = fabrique(racine.XLSX, racine.MOTEUR);
})(typeof self !== 'undefined' ? self : this, function (XLSX, M) {
  'use strict';
  var norm = M.norm;
  var CHAMPS = {
    frais: [
      ['qui', 'Consultant', true, ['consultant', 'salarie', 'collaborateur', 'porte', 'nom complet', 'nom du salarie', 'nom prenom', 'nom et prenom', 'employe', 'ressource', 'utilisateur', 'nom']],
      ['prenom', 'Prénom (si séparé)', false, ['prenom']],
      ['date', 'Date de la dépense', true, ['date de la depense', 'date depense', 'date du frais', 'date frais', 'date']],
      ['mois', 'Mois de la note', false, ['mois de la note', 'mois', 'periode', 'note']],
      ['type', 'Type de frais', true, ['type de frais', 'type', 'nature', 'categorie', 'rubrique', 'poste']],
      ['motif', 'Motif', false, ['motif', 'commentaire', 'description', 'libelle', 'objet', 'raison']],
      ['ttc', 'Montant TTC', true, ['montant ttc', 'total ttc', 'ttc', 'montant rembourse', 'montant total', 'montant', 'total']],
      ['justificatif', 'Justificatif', false, ['justificatif', 'piece jointe', 'pieces jointes', 'fichier', 'pj', 'document']]
    ],
    ca: [
      ['qui', 'Consultant', true, ['consultant', 'salarie', 'collaborateur', 'porte', 'nom complet', 'nom prenom', 'employe', 'ressource', 'nom']],
      ['prenom', 'Prénom (si séparé)', false, ['prenom']],
      ['mois', 'Mois', true, ['mois', 'periode', 'date']],
      ['ca', 'CA HT du mois', true, ['ca ht', "chiffre d'affaires ht", "chiffre d'affaires", 'ca', 'montant ht', 'total ht', 'montant']]
    ]
  };
  var MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
  var p2 = function (n) { return String(n).padStart(2, '0'); };

  function iso(y, m, d) {
    y = Number(y); m = Number(m); d = Number(d); if (y < 100) y += 2000;
    var t = new Date(Date.UTC(y, m - 1, d));
    return y >= 2000 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? y + '-' + p2(m) + '-' + p2(d) : null;
  }
  function lireDate(v) {
    if (typeof v === 'number') return v > 36526 && v < 73051 ? new Date(Math.round((Math.floor(v) - 25569) * 864e5)).toISOString().slice(0, 10) : null;
    var s = norm(v), m;
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return iso(m[1], m[2], m[3]);
    if ((m = s.match(/^(?:[a-z]+\.? )?(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/))) return iso(m[3], m[2], m[1]);
    if ((m = s.match(/(\d{1,2})(?:er)? ([a-z]{3,})\.? (\d{4})/))) { var i = numMois(m[2]); return i ? iso(m[3], i, m[1]) : null; }
    return /^\d{5}(\.\d+)?$/.test(s) ? lireDate(Number(s)) : null;
  }
  function numMois(t) {
    if (t === 'juil') return 7;
    for (var i = 0; i < 12; i++) if (MOIS[i] === t || (t.length >= 3 && t !== 'jui' && MOIS[i].indexOf(t) === 0)) return i + 1;
    return 0;
  }
  function lireMois(v) {
    var s = norm(v), m;
    if ((m = s.match(/^(20\d\d)[-/. ]?(0?[1-9]|1[0-2])$/))) return m[1] + '-' + p2(m[2]);
    if ((m = s.match(/^(0?[1-9]|1[0-2])[-/. ](20\d\d)$/))) return m[2] + '-' + p2(m[1]);
    if ((m = s.match(/([a-z]{3,})\.?[ -]*(20\d\d|\d\d)\b/)) && numMois(m[1])) return (m[2].length === 2 ? '20' + m[2] : m[2]) + '-' + p2(numMois(m[1]));
    var d = lireDate(v); return d ? d.slice(0, 7) : null;
  }
  function lireMontant(v) {
    if (typeof v === 'number') return isFinite(v) ? Math.round(v * 100) / 100 : null;
    var s = String(v == null ? '' : v).replace(/[\s\u00a0\u202f€]|eur(os?)?/gi, '');
    if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,(?=\d{3}(\D|$))/g, '');
    return /^[-+]?\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) / 100 : null;
  }
  function lireJustificatif(v) {
    if (typeof v === 'boolean') return v;
    return !/^(|0|non|no|n|false|faux|aucune?|sans|manquante?|absente?|-|—)$/.test(norm(v));
  }
  function cle(qui) { return norm(qui).split(/[^a-z0-9]+/).filter(Boolean).sort().join(' '); }

  // Contenu du fichier → [{ nom, lignes: [[…]] }]
  function ouvrir(buffer, nomFichier) {
    var wb;
    if (/\.(csv|txt)$/i.test(nomFichier)) {
      var t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch (e) { t = new TextDecoder('windows-1252').decode(buffer); }
      wb = XLSX.read(t.replace(/^\ufeff/, ''), { type: 'string', raw: true }); // raw : pas de dates lues à l'américaine
    } else wb = XLSX.read(new Uint8Array(buffer), { type: 'array' });
    return wb.SheetNames.map(function (n) { return { nom: n, lignes: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: false }) }; }).filter(function (f) { return f.lignes.length; });
  }
  function note(titre, noms) {
    var t = norm(titre).replace(/[()*:_]/g, ' ').replace(/ +/g, ' ').trim(), best = 0;
    if (!t || t.length > 60) return 0;
    noms.forEach(function (n, i) { var s = t === n ? 100 - i : t.indexOf(n + ' ') === 0 ? 60 - i : (' ' + t + ' ').indexOf(' ' + n + ' ') >= 0 ? 40 - i : 0; if (s > best) best = s; });
    return best;
  }
  function colonnes(titres, sorte) {
    var paires = [], map = {}, prises = {};
    CHAMPS[sorte].forEach(function (c) { titres.forEach(function (t, i) { var s = note(t, c[3]); if (s) paires.push([s, c[0], i]); }); });
    paires.sort(function (a, b) { return b[0] - a[0]; }).forEach(function (p) { if (map[p[1]] == null && !prises[p[2]]) { map[p[1]] = p[2]; prises[p[2]] = 1; } });
    return map;
  }
  // Ligne d'en-tête : celle des 25 premières qui reconnaît le plus de colonnes
  function analyser(feuille, sorte) {
    var best = { ligne: 0, map: {}, n: -1 };
    feuille.lignes.slice(0, 25).forEach(function (l, i) { var m = colonnes(l, sorte), n = Object.keys(m).length; if (n > best.n) best = { ligne: i, map: m, n: n }; });
    return best;
  }

  function convertir(feuille, entete, map, sorte) {
    var out = [], rejets = [], vus = {}, dernier = '', repris = 0, sansMois = map.mois == null, moisRepris = 0;
    feuille.lignes.slice(entete + 1).forEach(function (l, i) {
      var v = function (k) { return map[k] == null || map[k] === '' ? '' : l[map[k]]; }, no = entete + i + 2;
      var txt = function (k) { return String(v(k) == null ? '' : v(k)).replace(/\s+/g, ' ').trim(); };
      if (!l.some(function (x) { return String(x).trim() !== ''; })) return;
      var qui = [txt('prenom'), txt('qui')].filter(Boolean).join(' ');
      if (/^(sous[- ]?)?total\b/.test(norm(qui)) || /^(sous[- ]?)?total( general)?$/.test(norm(l.find(function (x) { return String(x).trim() !== ''; })))) return;
      var date = lireDate(v('date')), montant = lireMontant(v(sorte === 'ca' ? 'ca' : 'ttc')), mois = lireMois(v('mois'));
      if (!qui && dernier && montant != null && (date || mois)) { qui = dernier; repris++; }
      if (!qui) return rejets.push([no, 'consultant absent']);
      dernier = qui;
      if (montant == null) return rejets.push([no, 'montant illisible']);
      if (sorte === 'ca') { if (!mois) return rejets.push([no, 'mois illisible']); return out.push({ cle: cle(qui), qui: qui, mois: mois, ca: montant }); }
      if (!mois && date) { mois = date.slice(0, 7); if (!sansMois) moisRepris++; }
      if (!mois) return rejets.push([no, 'date illisible']);
      var f = { qui: qui, cle: cle(qui), mois: mois, date: date, type: txt('type').slice(0, 150), motif: txt('motif').slice(0, 500), ttc: montant, justificatif: map.justificatif == null || map.justificatif === '' ? null : lireJustificatif(v('justificatif')) };
      var k = [f.cle, f.mois, f.date || '', norm(f.type), norm(f.motif), f.ttc.toFixed(2)].join('|');
      vus[k] = (vus[k] || 0) + 1; f.id = k + '#' + vus[k];
      out.push(f);
    });
    return { lignes: out, rejets: rejets, repris: repris, moisRepris: moisRepris, sansDate: sorte === 'frais' ? out.filter(function (f) { return !f.date; }).length : 0 };
  }
  // Le nouveau fichier remplace les notes des mêmes consultants pour les mêmes mois
  function fusionner(actuelles, nouvelles) {
    var k = {}; nouvelles.forEach(function (f) { k[f.cle + '|' + f.mois] = 1; });
    var gardees = actuelles.filter(function (f) { return !k[f.cle + '|' + f.mois]; });
    return { lignes: gardees.concat(nouvelles), remplacees: actuelles.length - gardees.length };
  }
  return { CHAMPS: CHAMPS, ouvrir: ouvrir, analyser: analyser, convertir: convertir, fusionner: fusionner, lireDate: lireDate, lireMois: lireMois, lireMontant: lireMontant, cle: cle };
});
