const fs = require('fs');
const f = 'exporter-simulation.usecase.ts';
let s = fs.readFileSync(f, 'utf8');
const rep = (a, b) => { if (!s.includes(a)) throw new Error('not found: ' + a.slice(0, 70)); s = s.replace(a, b); };
rep("    const jsonData = JSON.stringify(data);",
`    // Échappé pour un <script> (spec planning-violations-2, M9) : les
    // violations contiennent des noms d'équipe ; « </script> » ou « <!-- »
    // dans un nom ne doivent pas fermer le script. JSON équivalent une fois relu.
    const jsonData = JSON.stringify(data).replace(/</g, '\\u003c');`);
rep("  item.innerHTML = \`<div class=\"legend-box\" style=\"background:\${couleurActivite(activiteId)}\"></div> \${label}\`;",
`  const box = document.createElement('div');
  box.className = 'legend-box';
  box.style.background = couleurActivite(activiteId);
  item.appendChild(box);
  item.appendChild(document.createTextNode(' ' + label));`);
rep("  v.innerHTML = \`⚠️ \${DATA.violations.length} violation(s) :<br>\` + DATA.violations.map(x => \`&nbsp;&nbsp;• \${x}\`).join('<br>');",
`  // Rendu en texte (M9) : jamais d'innerHTML sur des noms saisis par des humains.
  const titre = document.createElement('div');
  titre.textContent = \\`⚠️ \\${DATA.violations.length} violation(s) :\\`;
  v.appendChild(titre);
  DATA.violations.forEach(x => {
    const ligne = document.createElement('div');
    ligne.textContent = '\\u00a0\\u00a0• ' + x;
    v.appendChild(ligne);
  });`);
fs.writeFileSync(f, s, 'utf8');
console.log('ok');
