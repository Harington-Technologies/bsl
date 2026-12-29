// BSL Portage — moteur de contrôle des notes de frais.
// Aucune dépendance, aucun accès réseau : utilisable dans la page et dans les tests Node.
(function (racine, fabrique) {
  if (typeof module === 'object' && module.exports) module.exports = fabrique();
  else racine.MOTEUR = fabrique();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- Outils ----------
  function norm(v) {
    return String(v == null ? '' : v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[’‘`]/g, "'").replace(/œ/g, 'oe').replace(/[\s\u00a0\u202f]+/g, ' ').trim();
  }
  var JOUR = 864e5;
  function eur(n) { return Number(n).toLocaleString('fr-FR', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' €'; }
  function dateFr(iso) { return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '—'; }
  function ajoute(o, k, v) { (o[k] = o[k] || []).push(v); }
  function somme(l) { return Math.round(l.reduce(function (t, f) { return t + f.ttc; }, 0) * 100) / 100; }

  // ---------- Catégories (déduites du type, puis du motif) ----------
  var CATS = [
    ['km', 'Frais kilométriques', /kilom|\bkm\b|\bik\b|vehicule personnel/],
    ['repas', 'Repas', /repas|restaurant|\bresto\b|dejeuner|\bdiner|\bmidi\b|sandwich|traiteur/],
    ['materiel', 'Matériel informatique / téléphone', /ordinateur|\bpc\b|laptop|macbook|\becrans?\b|moniteur|clavier|\bsouris\b|tablette|\bipad\b|smartphone|iphone|samsung galaxy|achat (de |d'un |du )?telephone|telephone (portable|mobile) (neuf|achat)|materiel|imprimante/],
    ['telecom', 'Téléphone / internet', /\bbox\b|internet|forfait|abonnement|telephone|\bmobile\b|\bfibre\b/],
    ['transport', 'Transport', /\btrains?\b|sncf|\btgv\b|\bavion|\bvols?\b|aerien|\btaxis?\b|\buber\b|\bvtc\b|peage|parking|navigo|transport|\bmetro\b|\bbus\b|location (de )?voiture|carburant|essence|gasoil/],
    ['hebergement', 'Hébergement', /\bhotels?\b|airbnb|hebergement|nuitee|logement/],
    ['formation', 'Formation / documentation', /formation|\blivres?\b|documentation|certification|licence|logiciel/],
    ['autre', 'Autres', /.*/]
  ];
  var LIB = {}; CATS.forEach(function (c) { LIB[c[0]] = c[1]; });
  function chercheCat(t) {
    for (var i = 0; i < CATS.length; i++) {
      // Un abonnement (box, forfait) n'est jamais un achat de matériel
      if (CATS[i][0] === 'materiel' && /\bbox\b|internet|forfait|abonnement|\bfibre\b/.test(t)) continue;
      if (CATS[i][2].test(t)) return CATS[i][0];
    }
    return 'autre';
  }
  function categorie(f) {
    var parType = chercheCat(norm(f.type));
    // Le type suffit quand il est net ; « Téléphone » ou « Divers » demandent de lire aussi le motif
    if (['km', 'repas', 'transport', 'hebergement', 'materiel'].indexOf(parType) >= 0) return parType;
    return chercheCat(norm((f.type || '') + ' ' + (f.motif || '')));
  }

  // ---------- Calendrier ----------
  function paques(y) {
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    var h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    return Date.UTC(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
  }
  var feries = {};
  function estFerie(iso) {
    var y = Number(iso.slice(0, 4));
    if (!feries[y]) {
      var s = {}, p = paques(y);
      ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'].forEach(function (md) { s[y + '-' + md] = 1; });
      [1, 39, 50].forEach(function (n) { s[new Date(p + n * JOUR).toISOString().slice(0, 10)] = 1; });
      feries[y] = s;
    }
    return !!feries[y][iso];
  }
  function jourSemaine(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay(); }
  function lundi(iso) { var t = Date.parse(iso + 'T12:00:00Z'); return new Date(t - ((jourSemaine(iso) + 6) % 7) * JOUR).toISOString().slice(0, 10); }

  // ---------- Contrôles de base ----------
  // p : réglages modifiables ; niveau : gravité affichée
  var BASE = [
    { code: 'montant', titre: 'Montant important', texte: 'Ligne à partir de {a} € (hors transport et hébergement) ; grave à partir de {b} €, toutes catégories.', p: { a: 150, b: 500 } },
    { code: 'habituel', titre: 'Montant inhabituel', texte: 'Repas et frais kilométriques : écart de plus de {a} % avec le montant habituel du consultant.', p: { a: 15 } },
    { code: 'weekend', titre: 'Week-end ou jour férié', texte: 'Repas et frais kilométriques déclarés un week-end ou un jour férié.', p: {} },
    { code: 'repas_jour', titre: 'Plusieurs repas le même jour', texte: 'Plus d\'un repas le même jour (grave).', p: {} },
    { code: 'materiel', titre: 'Matériel informatique ou téléphone', texte: 'Plus de {a} achat sur 12 mois glissants (grave) ; un achat à partir de {b} € (grave). Les abonnements box et forfait ne comptent pas.', p: { a: 1, b: 1500 } },
    { code: 'doublon', titre: 'Doublons', texte: 'Même jour, même catégorie, même montant (grave).', p: {} },
    { code: 'justificatif', titre: 'Justificatif manquant', texte: 'Aucun justificatif joint, sauf pour les repas (grave).', p: {} },
    { code: 'ancien', titre: 'Dépense ancienne', texte: 'Dépense de plus de {a} mois avant le mois de la note.', p: { a: 3 } },
    { code: 'motif', titre: 'Sans motif', texte: 'Ligne sans motif.', p: {} },
    { code: 'hausse', titre: 'Mois en hausse', texte: 'Total du mois supérieur à {a} fois la moyenne des autres mois du consultant.', p: { a: 1.5 } },
    { code: 'part_ca', titre: 'Part du chiffre d\'affaires', texte: 'Frais du mois supérieurs à {a} % du CA du consultant.', p: { a: 15 } }
  ];
  function reglagesBase(sauves) {
    var o = {};
    BASE.forEach(function (b) {
      var s = (sauves || {})[b.code] || {}, p = {};
      Object.keys(b.p).forEach(function (k) { var n = Number((s.p || {})[k]); p[k] = n > 0 ? n : b.p[k]; });
      o[b.code] = { actif: s.actif !== false, p: p };
    });
    return o;
  }

  // ---------- Filtre d'une règle écrite ----------
  function correspond(r, f) {
    var x = r.filtre, t = f._t;
    if (x.objets.length && !x.objets.some(function (o) { return o.cat ? f.cat === o.cat : new RegExp(o.re).test(t); })) return false;
    if (!x.mots.every(function (m) { return contient(t, m); })) return false;
    if (x.qui.length && x.qui.indexOf(f.cle) < 0) return false;
    if (x.jours.length && !dansJours(x.jours, f.date)) return false;
    var s = r.sauf;
    if (s.objets.some(function (o) { return o.cat ? f.cat === o.cat : new RegExp(o.re).test(t); })) return false;
    if (s.mots.some(function (m) { return contient(t, m); })) return false;
    if (s.qui.indexOf(f.cle) >= 0) return false;
    if (s.jours.length && dansJours(s.jours, f.date)) return false;
    return true;
  }
  function contient(t, mot) { return new RegExp('(^|[^a-z0-9])' + mot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(t); }
  function dansJours(jours, iso) {
    if (!iso) return false;
    var j = jourSemaine(iso);
    return jours.some(function (d) { return d === 'ferie' ? estFerie(iso) : d === j; });
  }
  function compare(v, op, n) { return op === '>' ? v > n + 1e-9 : op === '>=' ? v >= n - 1e-9 : op === '<' ? v < n - 1e-9 : op === '<=' ? v <= n + 1e-9 : op === '=' ? Math.abs(v - n) < 0.005 : Math.abs(v - n) >= 0.005; }
  var OPS = { '>': 'plus de ', '>=': 'à partir de ', '<': 'moins de ', '<=': 'au plus ', '=': 'exactement ', '!=': 'différent de ' };

  // ---------- Contrôle complet ----------
  // lignes : { id, qui, cle, mois 'AAAA-MM', date 'AAAA-MM-JJ'|null, type, motif, ttc, justificatif true|false|null }
  // Renvoie { alertes } et pose f.cat, f.anomalies, f.validee sur chaque ligne.
  function controler(lignes, opts) {
    opts = opts || {};
    var base = reglagesBase(opts.base), regles = (opts.regles || []).filter(function (r) { return r.actif !== false; }), ca = opts.ca || {}, valides = opts.valides || {};
    var parQui = {}, alertes = [];
    lignes.forEach(function (f) {
      f._t = norm((f.type || '') + ' ' + (f.motif || '')); f.cat = categorie(f); f.anomalies = []; f.validee = null;
      ajoute(parQui, f.cle, f);
    });
    function ano(f, code, haute, texte) { f.anomalies.push({ code: code, niveau: haute ? 'haute' : 'moyenne', texte: texte }); }
    function alerte(code, haute, l, periode, texte, valeur) {
      var d = l[l.length - 1];
      alertes.push({ id: ['A', code, d.cle, periode, valeur].join('|'), code: code, cle: d.cle, qui: d.qui, mois: d.mois, niveau: haute ? 'haute' : 'moyenne', texte: texte });
    }

    Object.keys(parQui).forEach(function (cle) {
      var l = parQui[cle], on = function (c) { return base[c].actif; }, P = function (c) { return base[c].p; };
      if (on('habituel')) ['repas', 'km'].forEach(function (c) {
        var x = l.filter(function (f) { return f.cat === c && f.ttc > 0; }), h = habituel(x);
        if (h == null) return;
        x.forEach(function (f) { var e = Math.abs(f.ttc - h); if (e > 2 && e / h > P('habituel').a / 100) ano(f, 'habituel', false, LIB[c] + ' : ' + eur(f.ttc) + ' au lieu de ' + eur(h) + ' habituellement'); });
      });
      var cles = {}, repas = {};
      l.forEach(function (f) { if (!f.date) return; ajoute(cles, f.date + '|' + f.cat + '|' + f.ttc.toFixed(2), f); if (f.cat === 'repas') ajoute(repas, f.date, f); });
      if (on('doublon')) Object.keys(cles).forEach(function (k) { var g = cles[k]; if (g.length > 1) g.forEach(function (f) { ano(f, 'doublon', true, 'Doublon possible : ' + g.length + ' lignes identiques le même jour'); }); });
      if (on('repas_jour')) Object.keys(repas).forEach(function (k) { var g = repas[k]; if (g.length > 1) g.forEach(function (f) { ano(f, 'repas_jour', true, g.length + ' repas déclarés le même jour'); }); });
      if (on('materiel')) {
        var mat = l.filter(function (f) { return f.cat === 'materiel'; });
        mat.forEach(function (f) {
          if (f.date) {
            var autres = mat.filter(function (g) { return g !== f && g.date && Math.abs(Date.parse(g.date) - Date.parse(f.date)) < 365 * JOUR; });
            if (autres.length >= P('materiel').a) ano(f, 'materiel', true, 'Matériel : ' + (autres.length + 1) + ' achats en moins de 12 mois (' + autres.map(function (g) { return dateFr(g.date); }).join(', ') + ')');
          }
          if (f.ttc >= P('materiel').b) ano(f, 'materiel', true, 'Matériel à partir de ' + eur(P('materiel').b));
        });
      }
      l.forEach(function (f) {
        if (on('montant')) {
          if (f.ttc >= P('montant').b) ano(f, 'montant', true, 'Montant élevé (≥ ' + eur(P('montant').b) + ')');
          else if (f.ttc >= P('montant').a && f.cat !== 'hebergement' && f.cat !== 'transport') ano(f, 'montant', false, 'Montant important (≥ ' + eur(P('montant').a) + ')');
        }
        if (on('weekend') && f.date && (f.cat === 'repas' || f.cat === 'km')) {
          var j = jourSemaine(f.date);
          if (j === 0 || j === 6) ano(f, 'weekend', false, LIB[f.cat] + ' un week-end');
          else if (estFerie(f.date)) ano(f, 'weekend', false, LIB[f.cat] + ' un jour férié');
        }
        if (on('ancien') && f.date && avantMois(f) > P('ancien').a * 30.67) ano(f, 'ancien', false, 'Dépense de plus de ' + P('ancien').a + ' mois avant la note');
        if (on('motif') && !norm(f.motif)) ano(f, 'motif', false, 'Sans motif');
        if (on('justificatif') && f.justificatif === false && f.cat !== 'repas') ano(f, 'justificatif', true, 'Aucun justificatif joint');
      });
      // Mois par mois
      var pm = {}; l.forEach(function (f) { ajoute(pm, f.mois, f); });
      var ms = Object.keys(pm).sort();
      ms.forEach(function (m) {
        var t = somme(pm[m]), an = m.slice(0, 4), autres = ms.filter(function (o) { return o !== m && o.slice(0, 4) === an; });
        if (on('hausse') && autres.length >= 2) {
          var moy = autres.reduce(function (s, o) { return s + somme(pm[o]); }, 0) / autres.length;
          if (moy > 0 && t > P('hausse').a * moy) alerte('hausse', false, pm[m], m, eur(t) + ', soit +' + Math.round((t / moy - 1) * 100) + ' % par rapport à la moyenne de ses autres mois', t);
        }
        var c = ca[cle + '|' + m];
        if (on('part_ca') && c > 0 && t / c > P('part_ca').a / 100) alerte('part_ca', false, pm[m], m, (Math.round(1000 * t / c) / 10).toLocaleString('fr-FR') + ' % du CA du mois (' + eur(t) + ' pour ' + eur(c) + ')', t);
      });

      // Règles écrites
      regles.forEach(function (r) {
        if (r.type === 'exemption') return;
        var haute = r.niveau === 'haute', c = 'r:' + r.id, tag = 'Règle « ' + r.texte + ' »';
        var g = l.filter(function (f) { return correspond(r, f); });
        if (r.type === 'ligne' || r.type === 'justificatif' || r.type === 'motif' || r.type === 'delai') {
          g.forEach(function (f) {
            if (r.montant != null && !compare(f.ttc, r.op, r.montant)) return;
            if (r.type === 'justificatif' && f.justificatif !== false) return;
            if (r.type === 'motif' && norm(f.motif)) return;
            if (r.type === 'delai' && !(f.date && avantMois(f) > r.jours)) return;
            ano(f, c, haute, tag);
          });
        } else if (r.type === 'part_ca') {
          var gm = {}; g.forEach(function (f) { ajoute(gm, f.mois, f); });
          Object.keys(gm).forEach(function (m) { var k = ca[cle + '|' + m], t = somme(gm[m]); if (k > 0 && compare(100 * t / k, r.op, r.pct)) alerte(c, haute, gm[m], m, tag + ' : ' + (Math.round(1000 * t / k) / 10).toLocaleString('fr-FR') + ' % du CA', t); });
        } else { // total ou nombre, par période
          var val = function (x) { return r.type === 'total' ? somme(x) : x.length; }, lib = function (v) { return r.type === 'total' ? eur(v) : v + (v > 1 ? ' lignes' : ' ligne'); }, seuil = r.type === 'total' ? r.montant : r.nombre;
          if (r.periode === 'glissant') {
            var tri = g.filter(function (f) { return f.date; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
            tri.forEach(function (f, i) {
              var fen = tri.slice(0, i + 1).filter(function (h) { return Date.parse(f.date) - Date.parse(h.date) < 365 * JOUR; });
              if (compare(val(fen), r.op, seuil)) ano(f, c, haute, tag + ' : ' + lib(val(fen)) + ' sur 12 mois');
            });
          } else {
            var gp = {}; g.forEach(function (f) {
              var k = r.periode === 'mois' ? f.mois : r.periode === 'an' ? f.mois.slice(0, 4) : !f.date ? null : r.periode === 'jour' ? f.date : lundi(f.date);
              if (k) ajoute(gp, k, f);
            });
            Object.keys(gp).forEach(function (k) {
              var x = gp[k].sort(function (a, b) { return a.mois < b.mois ? -1 : a.mois > b.mois ? 1 : 0; }), v = val(x);
              if (!compare(v, r.op, seuil)) return;
              if (r.periode === 'jour') x.forEach(function (f) { ano(f, c, haute, tag + ' : ' + lib(v) + ' ce jour-là'); });
              else alerte(c, haute, x, k, tag + ' : ' + lib(v) + (r.periode === 'semaine' ? ' la semaine du ' + dateFr(k) : r.periode === 'an' ? ' en ' + k : ''), v);
            });
          }
        }
      });
    });

    // Exemptions écrites, puis lignes déjà validées
    regles.filter(function (r) { return r.type === 'exemption'; }).forEach(function (r) {
      lignes.forEach(function (f) {
        if (!f.anomalies.length || !correspond(r, f) || (r.montant != null && !compare(f.ttc, r.op, r.montant))) return;
        f.anomalies = f.anomalies.filter(function (a) { return r.codes.length && r.codes.indexOf(a.code) < 0; });
      });
    });
    lignes.forEach(function (f) { if (valides[f.id] && f.anomalies.length) { f.validee = valides[f.id]; f.anomaliesValidees = f.anomalies; f.anomalies = []; } });
    alertes.forEach(function (a) { a.validee = valides[a.id] || null; });
    return { alertes: alertes };
  }
  function avantMois(f) { return (Date.parse(f.mois + '-01') - Date.parse(f.date)) / JOUR; }
  function habituel(l) {
    if (l.length < 3) return null;
    var c = {}, best = null, n = 1;
    l.forEach(function (f) { var k = f.ttc.toFixed(2); c[k] = (c[k] || 0) + 1; });
    Object.keys(c).forEach(function (k) { if (c[k] > n) { n = c[k]; best = Number(k); } });
    return best;
  }

  // =====================================================================
  // Règles écrites en français → règle applicable
  // =====================================================================
  var OBJETS = [
    ['taxis et VTC', /\b(taxis?|uber|vtc)\b/, { lib: 'taxi, Uber ou VTC', re: '\\b(taxis?|uber|vtc)\\b' }],
    ['trains', /\b(trains?|sncf|tgv)\b/, { lib: 'train', re: '\\b(trains?|sncf|tgv)\\b' }],
    ['avions', /\b(avions?|vols?)\b/, { lib: 'avion', re: '\\b(avions?|vols?|aerien\\w*)\\b' }],
    ['parkings', /\b(parkings?|stationnements?)\b/, { lib: 'parking', re: '\\b(parkings?|stationnements?)\\b' }],
    ['péages', /\bpeages?\b/, { lib: 'péage', re: '\\bpeages?\\b' }],
    ['carburant', /\b(carburants?|essence|gasoil|gazole|diesel)\b/, { lib: 'carburant', re: '\\b(carburants?|essence|gasoil|gazole|diesel)\\b' }],
    ['ordinateurs', /\b(ordinateurs?|pc|laptops?|macbooks?)\b/, { lib: 'ordinateur', re: '\\b(ordinateurs?|pc|laptops?|macbooks?)\\b' }],
    ['écrans', /\b(ecrans?|moniteurs?)\b/, { lib: 'écran', re: '\\b(ecrans?|moniteurs?)\\b' }],
    ['internet', /\b(box|internet|fibre)\b/, { lib: 'internet ou box', re: '\\b(box|internet|fibre)\\b' }],
    ['téléphone', /\b(telephon\w*|smartphones?|iphones?|mobiles?)\b/, { lib: 'téléphone', re: '\\b(telephon\\w*|smartphones?|iphones?|mobiles?)\\b' }],
    ['km', /\b(frais )?(kilometr\w*|km|ik)\b/, { cat: 'km' }],
    ['repas', /\b(repas|restaurants?|restos?|restauration|dejeuners?|diners?)\b/, { cat: 'repas' }],
    ['materiel', /\b(materiels?( informatiques?)?)\b/, { cat: 'materiel' }],
    ['telecom', /\b(telecoms?|abonnements?|forfaits? (telephon\w*|mobiles?))\b/, { cat: 'telecom' }],
    ['transport', /\b(transports?|deplacements?)\b/, { cat: 'transport' }],
    ['hebergement', /\b(hotels?|hebergements?|airbnb|nuitees?|logements?)\b/, { cat: 'hebergement' }],
    ['formation', /\b(formations?|documentations?|livres?|logiciels?|licences?)\b/, { cat: 'formation' }]
  ];
  var JOURS = [['dimanche', 0], ['lundi', 1], ['mardi', 2], ['mercredi', 3], ['jeudi', 4], ['vendredi', 5], ['samedi', 6]];
  var LETTRES = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, douze: 12, quinze: 15, vingt: 20, trente: 30 };
  var NB = '(\\d+|' + Object.keys(LETTRES).join('|') + ')';
  function nb(s) { return LETTRES[s] || Number(s); }
  var VIDES = new RegExp('^(' + ("a|au|aux|avec|alerte\\w*|alerter|aucune?s?|autre|autres|autoris\\w*|accept\\w*|absen\\w*|achat|achats|acheter|annee|annuel\\w*|apres|avant|ancien\\w*|avoir|affaires?|attention|bien|c|ca|ce|ces|cette|chaque|chiffre|civile?|commentaires?|comme|compter|consultants?|controler?|cout\\w*|considere\\w*|critiques?|d|dans|date\\w*|de|declar\\w*|delai|depass\\w*|depenses?|des|description|dessous|dessus|dispens\\w*|doi\\w+|doivent|du|elev\\w*|egale?s?|en|entre|est|et|etre|euros?|eur|exact\\w*|excede\\w*|exclure|exiger?|exige\\w*|factures?|facultati\\w*|fait\\w*|faut|feries?|fois|frais|glissants?|graves?|hebdo\\w*|hors|ici|ignorer?|il|ils|inferieur\\w*|informatiques?|interdi\\w*|inutiles?|j|jamais|joint\\w*|jour|journee|journalier\\w*|jours|jusqu|justificatifs?|justifi\\w*|l|la|le|les|libelle|ligne|lignes|limit\\w*|lorsque|maxi|maximum|max|mensuel\\w*|meme|minimum|mini|moins|mois|montants?|motifs?|n|ne|necessaires?|non|notes?|nuit|obligatoires?|on|ou|par|partir|pas|passer?|personnes?|piece|pieces|plafon\\w*|plus|plusieurs|porte|portes|pour|pourcent|presence|qu|quand|que|qui|quotidien\\w*|recus?|refus\\w*|regle|remont\\w*|rembours\\w*|renseigne\\w*|rester|retard|rouge|s|salaries?|sans|sauf|semaines?|sera|seront|seule?s?|si|signal\\w*|soit|soient|son|sont|sous|sur|superieur\\w*|supplementaires?|systematiquement|ticket|tickets|tolere\\w*|total|totaux|toujours|tous|tout|toute|toutes|un|une|unique|urgent|vides?|vieille\\w*|vieux|week|weekend|weekends|end|ends|y|besoin|bloqu\\w*|cas|contien\\w*|contenant|ont|verifi\\w*|attendu\\w*|vaut|ans?|datant|mettre|marquer|montrer|faire|forfait\\w*|cumul\\w*") + ')$');

  // Isole « sauf … » / « hors … » jusqu'à la virgule ou la fin
  function decoupeSauf(t) {
    var m = t.match(/\b(sauf|hors|hormis|excepte|a l'exception|a part)\b(.*?)(,|$)/);
    return m ? { reste: t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length), sauf: m[2] } : { reste: t, sauf: '' };
  }
  function lireFiltre(t, consultants, citations) {
    var f = { objets: [], mots: citations.slice(), qui: [], jours: [] }, reste = t;
    f.libQui = [];
    // Consultants connus, par nom ou prénom
    var mots = t.split(/[^a-z0-9]+/), scores = (consultants || []).map(function (c) {
      return { c: c, n: norm(c.qui).split(/[^a-z0-9]+/).filter(function (x) { return x.length > 2 && !VIDES.test(x) && mots.indexOf(x) >= 0 && !OBJETS.some(function (o) { return o[1].test(x); }); }) };
    }).filter(function (x) { return x.n.length; });
    scores.forEach(function (x) {
      // « Paul Martin » ne doit pas viser aussi « Paul Durand »
      if (scores.some(function (y) { return y !== x && y.n.length > x.n.length && x.n.every(function (w) { return y.n.indexOf(w) >= 0; }); })) return;
      f.qui.push(x.c.cle); f.libQui.push(x.c.qui); x.n.forEach(function (w) { reste = reste.replace(new RegExp('\\b' + w + '\\b', 'g'), ' '); });
    });
    if (/\bfrais (kilometr|km)/.test(reste)) reste = reste.replace(/\bfrais (?=kilometr|km)/, '');
    OBJETS.forEach(function (o) { if (o[1].test(reste)) { f.objets.push(o[2]); reste = reste.replace(new RegExp(o[1].source, 'g'), ' '); } });
    if (/\bweek[- ]?ends?\b/.test(reste)) f.jours.push(0, 6);
    if (/\bferies?\b/.test(reste)) f.jours.push('ferie');
    JOURS.forEach(function (j) { var re = new RegExp('\\b' + j[0] + 's?\\b', 'g'); if (re.test(reste)) { if (f.jours.indexOf(j[1]) < 0) f.jours.push(j[1]); reste = reste.replace(re, ' '); } });
    f.restants = reste.replace(/\d+([.,]\d+)?/g, ' ').split(/[^a-z0-9]+/).filter(function (w) { return w.length > 1 && !VIDES.test(w) && !LETTRES[w]; });
    return f;
  }
  var singulier = function (w) { return w.length > 4 ? w.replace(/[sx]$/, '') : w; };

  function lireRegle(texte, consultants) {
    texte = String(texte || '').replace(/^[\s\-•*]*(\d+\s*[.)]\s+)?/, '').trim();
    var ko = function (m) { return { ok: false, texte: texte, erreur: m }; };
    if (texte.length < 5) return ko('Règle trop courte.');
    var citations = [], brut = texte.replace(/«\s*([^»]+?)\s*»|"([^"]+)"|“([^”]+)”/g, function (_, a, b, c) { citations.push(norm(a || b || c)); return ' '; });
    var t = norm(brut).replace(/[.;!]+$/, '').replace(/\bpour ?cents?\b|\bpourcents?\b/g, '%');
    // « même pour les repas » élargit la règle, ce n'est pas un filtre
    t = t.replace(/,? ?\b(meme (pour|si|avec|sur|sans)|y compris)\b[^,]*/, ' ');
    if (/\b(seulement|uniquement|exclusivement)\b|\bn(e |')[a-z ]{0,30}\bqu(e|')/.test(t) && !/\bplus qu/.test(t)) return ko('Écrivez ce qu\'il faut signaler plutôt que ce qui est permis, par exemple « interdire les taxis ».');
    if (/\b(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|1er)\b|\d\/\d/.test(t)) return ko('Une règle ne peut pas dépendre d\'une date précise ou d\'un mois de l\'année. Elle s\'applique à toutes les notes.');
    var d = decoupeSauf(t), p = d.reste, avert = [];
    var citSauf = d.sauf && citations.length && norm(texte).search(/\b(sauf|hors|hormis|excepte|a part)\b/) < norm(texte).indexOf(citations[0]);
    var filtre = lireFiltre(p, consultants, citSauf ? [] : citations), sauf = lireFiltre(d.sauf, consultants, citSauf ? citations : []);
    var sansClient = function (l) { return l.length > 1 ? l.filter(function (w) { return w !== 'client'; }) : l; };
    sauf.mots = sauf.mots.concat(sansClient(sauf.restants.map(singulier)));
    if (d.sauf && !(sauf.objets.length || sauf.mots.length || sauf.qui.length || sauf.jours.length)) return ko('Je n\'ai pas compris l\'exception « ' + d.sauf.trim() + ' ». Indiquez une catégorie, un mot, un jour ou un consultant.');
    if (/\d\s*(€|eur|%)/.test(d.sauf)) return ko('Une exception ne peut pas porter sur un montant. Écrivez une seconde règle.');

    var r = { ok: true, texte: texte, type: null, filtre: filtre, sauf: sauf, montant: null, op: null, niveau: /\b(graves?|critiques?|urgent|bloquante?|interdi\w*|refus\w*|jamais)\b/.test(p) ? 'haute' : 'moyenne', codes: [] };

    // Montant, pourcentage, période
    var reM = /(\d{1,3}(?: \d{3})+|\d+)(?:[.,](\d{1,2}))?\s*(?:€|euros?\b|eur\b)/g, montants = [], m;
    while ((m = reM.exec(p))) montants.push({ v: Number(m[1].replace(/ /g, '') + '.' + (m[2] || '0')), i: m.index, f: reM.lastIndex });
    if (montants.length > 1) return ko('Il y a plusieurs montants. Écrivez une règle par montant, une par ligne.');
    var pct = p.match(/(\d+(?:[.,]\d+)?)\s*%/);
    if (pct && montants.length) return ko('Il y a un montant et un pourcentage. Écrivez deux règles séparées.');
    var periode = /\b12 mois( glissants?)?\b|douze mois|glissant/.test(p) ? 'glissant' : /\b(par|chaque) jour\b|journalier|quotidien|meme jour|dans la journee|\/ ?jour/.test(p) ? 'jour' : /\b(par|chaque) semaine\b|hebdo|meme semaine|\/ ?semaine/.test(p) ? 'semaine' : /\b(par|chaque) mois\b|mensuel|meme mois|\/ ?mois/.test(p) ? 'mois' : /\bpar an(nee)?\b|annuel|meme annee|chaque annee|\/ ?an\b/.test(p) ? 'an' : null;

    // Sens de la comparaison, lu autour du nombre
    function sens(avant, apres, direct) {
      var a = avant.slice(-60), op = null;
      if (/(>=|≥|a partir de|superieure?s? ou egale?s? a)\s*(d'|de |les )?$/.test(a)) op = '>=';
      else if (/(<=|≤|inferieure?s? ou egale?s? a)\s*$/.test(a)) op = '<=';
      else if (/(>|plus d(e|')|superieure?s? a|au[- ]dessus d(e|')|depass\w*( pas)?|exced\w*( pas)?)\s*(les |a )?$/.test(a)) op = '>';
      else if (/(<|moins d(e|')|inferieure?s? a|(en|au)[- ]dessous d(e|')|sous (les )?)\s*$/.test(a)) op = '<';
      if (op === '<' && /au moins d(e|')\s*$/.test(a)) op = '>=';
      if (!op && /(d'au moins|de plus ou egal)\s*$/.test(a)) op = '>=';
      if (!direct && op) {
        // « doivent être inférieurs à 25 € » : ce sont les autres qu'il faut signaler
        var obl = /(\bn'?e? ?)?\b(doi(t|vent)|faut)\b( pas| jamais)?[^,]{0,40}$/.exec(a);
        if (obl && !obl[4] && !/depass|exced/.test(a.slice(obl.index)) && !/\b(avoir|signal\w*|alert\w*|refus\w*|interdi\w*|bloqu\w*|verifi\w*|control\w*)\b/.test(a.slice(obl.index))) op = { '>': '<=', '>=': '<', '<': '>=', '<=': '>' }[op];
      }
      if (!op && /(doi(t|vent) etre|minimum|mini|au moins)[^,]{0,25}$/.test(a) && /minimum|mini|au moins/.test(a)) op = '<';
      if (!op && /^\s*(au )?(minimum|mini)\b/.test(apres)) op = '<';
      if (!op && /(max\w*|plafon\w*|limit\w*|jusqu'a|pas plus|dans la limite)[^,]{0,45}$/.test(a)) op = '>';
      if (!op && /^[^,]{0,45}\b(max\w*|plafond|pas plus)\b/.test(apres)) op = '>';
      if (!op && /^\s*(et|ou) plus\b/.test(apres)) op = '>=';
      if (!op && /(exactement|egale?s? a|doi(t|vent) etre (de|a))\s*(de |a )?$/.test(a)) op = /doi(t|vent)/.test(a) ? '!=' : '=';
      if (!op && /(differente?s? de)\s*$/.test(a)) op = '!=';
      return op;
    }
    var justif = /\b(justificatifs?|justifi\w*|factures?|recus?|pieces? jointes?)\b/.test(p);
    var motif = /\b(motifs?|commentaires?|libelle|description)\b/.test(p) && !citations.length;
    var limite = /\bmax\w*\b|plafon|limit|jusqu'a|pas plus/.test(p);
    var nonAutorise = /\b(non|pas|jamais|plus)( \w+)? (autoris|accept|toler|rembours)|n'accept|n'autoris/.test(p);
    var exempte = /\b(ne |n')?(pas|plus|jamais) (signal|alert|control|verifi|remont|compt|marqu)|\bignor|\bexclu(re|s)\b/.test(p) || (!limite && !nonAutorise && /\b(autoris|accept|toler)/.test(p));
    var sansJustifOk = justif && /\b(pas|plus) (besoin|obligatoire|necessaire|exige|requis|demande)|facultati|dispens|inutile|non obligatoire/.test(p);
    var direct = justif || motif || exempte;
    if (montants.length) {
      r.montant = montants[0].v; r.op = sens(p.slice(0, montants[0].i), p.slice(montants[0].f), direct);
      if (!r.op) return ko('Je ne sais pas s\'il faut signaler au-dessus ou en dessous de ' + eur(r.montant) + '. Écrivez par exemple « plus de », « maximum » ou « moins de ».');
    }
    var delai = p.match(new RegExp('\\b' + NB + ' ?(jours?|semaines?|mois|ans?)\\b'));
    var ctxDelai = delai && periode !== 'glissant' && /\b(delai|ancien\w*|vieux|vieill\w*|retard|remont\w*|datant|dat(e|ee|ees|es)\b|apres|avant|age)/.test(p);

    if (sansJustifOk) { r.type = 'exemption'; r.codes = ['justificatif']; }
    else if (exempte) {
      if (periode || pct) return ko('Une exemption ne peut pas porter sur un total ou un nombre par période.');
      r.type = 'exemption';
      // « Ne pas signaler les repas le week-end » ne lève que le contrôle du week-end
      if (filtre.jours.length) r.codes = ['weekend'];
      if (justif) r.codes = ['justificatif']; else if (motif) r.codes = ['motif'];
    }
    else if (justif) r.type = 'justificatif';
    else if (motif) r.type = 'motif';
    else if (pct) {
      if (!/\bca\b|chiffre d'affaires?/.test(p)) return ko('Un pourcentage doit porter sur le CA, par exemple « frais supérieurs à 10 % du CA ».');
      r.type = 'part_ca'; r.pct = Number(pct[1].replace(',', '.')); r.op = sens(p.slice(0, pct.index), p.slice(pct.index + pct[0].length), false) || '>';
    }
    else if (ctxDelai) {
      if (montants.length) return ko('Il y a un délai et un montant. Écrivez deux règles séparées.');
      r.type = 'delai'; r.jours = Math.round(nb(delai[1]) * (/^j/.test(delai[2]) ? 1 : /^s/.test(delai[2]) ? 7 : /^m/.test(delai[2]) ? 30.67 : 365));
      r.libDelai = delai[1] + ' ' + delai[2];
    }
    else if (periode && montants.length) { r.type = 'total'; r.periode = periode; }
    else if (periode) {
      r.type = 'nombre'; r.periode = periode;
      var q = p.replace(/\b(12|douze) mois( glissants?)?/, ' '), k = q.match(new RegExp("(plus d(?:e |')|a partir de |max\\w*(?: de)? |jusqu'a |au moins |pas plus d(?:e |'))?\\b" + NB + '\\b(?! ?(?:jours?|mois|semaines?|ans?)\\b)'));
      if (k) {
        r.nombre = nb(k[2]); r.op = /a partir|au moins/.test(k[1] || '') || (!k[1] && !limite && !/\bseule?\b|\bplus d/.test(p)) ? '>=' : '>';
        // « Un repas par jour », sans autre précision, veut dire un au maximum
        if (r.op === '>=' && !k[1] && r.nombre === 1) r.op = '>';
      } else if (/\bplusieurs\b/.test(p)) { r.nombre = 1; r.op = '>'; }
      else return ko('Indiquez un montant ou un nombre à ne pas dépasser sur cette période.');
    }
    else {
      var nu = p.replace(reM, ' ').match(/\b\d+\b/);
      if (nu && !montants.length) return ko('Je ne sais pas à quoi correspond « ' + nu[0] + ' ». Ajoutez « € », « % du CA », ou une période (« par jour », « par mois »).');
      r.type = 'ligne';
    }

    // Mots qui ne font partie ni du vocabulaire ni des catégories
    var restants = filtre.restants.map(singulier).filter(function (w, i, a) { return a.indexOf(w) === i; });
    if (restants.length) {
      if (!filtre.objets.length && !filtre.mots.length) filtre.mots = sansClient(restants);
      else avert.push('Mot non pris en compte : ' + restants.map(function (w) { return '« ' + w + ' »'; }).join(', ') + '. Pour chercher ce mot dans la ligne, mettez-le entre guillemets.');
    }
    if (filtre.objets.length > 1 && /\b(avec|en plus|en meme temps|cumul)/.test(p)) return ko('Je ne sais pas croiser deux catégories entre elles. Écrivez une règle par catégorie.');
    var vide = !(filtre.objets.length || filtre.mots.length || filtre.qui.length || filtre.jours.length || (r.type === 'ligne' && d.sauf));
    if (vide && r.montant == null && (r.type === 'ligne' || (r.type === 'exemption' && !r.codes.length))) return ko('Je n\'ai pas trouvé ce qu\'il faut contrôler. Citez une catégorie, un mot, un jour, un montant ou un consultant.');
    if (/\bpar nuit\b/.test(p)) avert.push('Le montant est comparé à la ligne entière : une ligne de plusieurs nuits sera comptée comme une seule.');
    if (r.type === 'delai') avert.push('L\'écart est mesuré jusqu\'au 1er jour du mois de la note.');
    r.avertissements = avert;
    r.compris = decrire(r);
    delete filtre.restants; delete sauf.restants;
    return r;
  }
  // Un paragraphe peut contenir plusieurs règles : une par ligne, ou séparées par « ; »
  function lireRegles(texte, consultants) {
    return String(texte || '').split(/\n|;/).map(function (x) { return x.trim(); }).filter(Boolean).map(function (x) { return lireRegle(x, consultants); });
  }

  function decrireFiltre(f) {
    var o = [];
    if (f.objets.length) o.push(f.objets.map(function (x) { return x.cat ? LIB[x.cat].toLowerCase() : 'contenant ' + x.lib; }).join(' ou '));
    if (f.mots.length) o.push('contenant ' + f.mots.map(function (x) { return '« ' + x + ' »'; }).join(' et '));
    if (f.jours.length) {
      var w = f.jours.indexOf(0) >= 0 && f.jours.indexOf(6) >= 0;
      o.push('datées d\'un ' + (w ? ['week-end'] : []).concat(f.jours.filter(function (d) { return !(w && (d === 0 || d === 6)); }).map(function (d) { return d === 'ferie' ? 'jour férié' : JOURS[d][0]; })).join(' ou '));
    }
    if (f.libQui.length) o.push('de ' + f.libQui.join(' ou '));
    return o.join(', ');
  }
  function decrire(r) {
    var q = decrireFiltre(r.filtre), sujet = q ? 'lignes ' + q : 'toutes les lignes', s = decrireFiltre(r.sauf);
    s = s ? ', sauf ' + s : '';
    var mt = r.montant != null ? ' ' + (r.op === '!=' ? 'd\'un montant ' : 'de ').replace(/de $/, r.op === '>=' || r.op === '=' || r.op === '<=' ? '' : 'de ') + OPS[r.op] + eur(r.montant) : '';
    var per = { jour: 'par jour', semaine: 'par semaine', mois: 'par mois', an: 'par année', glissant: 'sur 12 mois glissants' }[r.periode];
    switch (r.type) {
      case 'exemption': return 'Ne plus signaler : ' + sujet + mt + s + (r.codes.length ? ' (contrôle « ' + r.codes.map(function (c) { return BASE.filter(function (b) { return b.code === c; })[0].titre.toLowerCase(); }).join(', ') + ' » seulement)' : ' (aucun contrôle ne s\'appliquera à ces lignes)');
      case 'justificatif': return 'Signaler sans justificatif : ' + sujet + mt + s;
      case 'motif': return 'Signaler sans motif : ' + sujet + mt + s;
      case 'delai': return 'Signaler les dépenses faites plus de ' + r.libDelai + ' avant la note : ' + sujet + s;
      case 'part_ca': return 'Signaler, par consultant et par mois, un total ' + { '>': 'supérieur à ', '>=': 'supérieur ou égal à ', '<': 'inférieur à ', '<=': 'inférieur ou égal à ' }[r.op] + r.pct.toLocaleString('fr-FR') + ' % du CA : ' + sujet + s;
      case 'total': return 'Signaler, par consultant, un total ' + per + ' ' + { '>': 'supérieur à ', '>=': 'supérieur ou égal à ', '<': 'inférieur à ', '<=': 'inférieur ou égal à ', '=': 'égal à ', '!=': 'différent de ' }[r.op] + eur(r.montant) + ' : ' + sujet + s;
      case 'nombre': return 'Signaler, par consultant, ' + (r.op === '>=' ? r.nombre : r.nombre + 1) + ' lignes ou plus ' + per + ' : ' + sujet + s;
      default: return 'Signaler : ' + sujet + mt + s;
    }
  }

  return { norm: norm, eur: eur, dateFr: dateFr, somme: somme, CATS: CATS, LIB: LIB, BASE: BASE, categorie: categorie, estFerie: estFerie, reglagesBase: reglagesBase, controler: controler, habituel: habituel, lireRegle: lireRegle, lireRegles: lireRegles };
});
