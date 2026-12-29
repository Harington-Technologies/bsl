// Données INVENTÉES pour essayer l'application. Jamais enregistrées.
window.EXEMPLE = (function () {
  var L = [], ca = {}, vus = {};
  function add(qui, mois, jour, type, motif, ttc, just) {
    var f = { qui: qui, cle: IMPORT.cle(qui), mois: mois, date: jour, type: type, motif: motif, ttc: ttc, justificatif: just !== false };
    var k = [f.cle, mois, jour, type, motif, ttc].join('|'); vus[k] = (vus[k] || 0) + 1; f.id = k + '#' + vus[k]; L.push(f);
  }
  ['2026-09', '2026-10', '2026-11'].forEach(function (m) {
    [['Camille EXEMPLE', 19.4, 9500], ['Nadia MODELE', 15.5, 10800], ['Victor SPECIMEN', 21, 8400]].forEach(function (c, n) {
      for (var d = 1; d <= 28; d++) {
        var iso = m + '-' + String(d).padStart(2, '0'), j = new Date(iso + 'T12:00:00Z').getUTCDay();
        if (j && j < 6 && !MOTEUR.estFerie(iso) && (d + n) % 2) add(c[0], m, iso, 'Restaurant', 'Repas mission', c[1], false);
      }
      add(c[0], m, m + '-05', 'Téléphone', 'Forfait mobile', 29.99);
      ca[IMPORT.cle(c[0]) + '|' + m] = c[2];
    });
  });
  add('Camille EXEMPLE', '2026-11', '2026-11-14', 'Restaurant', 'Repas client', 86.5);
  add('Camille EXEMPLE', '2026-11', '2026-11-18', 'Divers / à préciser', 'Achat écran 27 pouces', 389);
  add('Camille EXEMPLE', '2026-10', '2026-10-07', 'Divers / à préciser', 'Ordinateur portable', 1649);
  add('Nadia MODELE', '2026-11', '2026-11-12', 'Taxi / Transport', 'Taxi gare', 42, false);
  add('Nadia MODELE', '2026-11', '2026-11-12', 'Taxi / Transport', 'Taxi gare', 42, false);
  add('Nadia MODELE', '2026-11', '2026-07-20', 'Train / Avion', 'Train Lyon', 118);
  add('Victor SPECIMEN', '2026-11', '2026-11-19', 'Divers / à préciser', '', 164);
  add('Victor SPECIMEN', '2026-11', '2026-11-24', 'Hôtel', 'Séminaire', 612);
  return { lignes: L, ca: ca };
})();
