// Summarise NR-1 logs: per run, final pop, min pop after 45k, max true-specialist %, final particle %, peak predators.
import fs from "node:fs";
for (const f of process.argv.slice(2)) {
  const lines = fs.readFileSync(f, "utf8").split("\n");
  let t = 0, pop = 0, minPop = Infinity, maxSpec = 0, maxSpecAt = 0, part = 0, peakPred = 0, low = 0, finalSpec = 0, partSum = 0, partN = 0;
  for (const l of lines) {
    let m = l.match(/^t\s+(\d+) pop\s+(\d+).*pred (\d+)/);
    if (m) { t = +m[1]; pop = +m[2]; if (t >= 45000) minPop = Math.min(minPop, pop); peakPred = Math.max(peakPred, +m[3]); continue; }
    m = l.match(/true specialists.*chemo (\d+) photo (\d+) osmo (\d+).*graze < 0.5: (\d+)/);
    if (m) { const n = +m[1] + +m[2] + +m[3]; const s = (100 * n) / Math.max(1, pop); finalSpec = s; low = +m[4]; if (s > maxSpec) { maxSpec = s; maxSpecAt = t; } continue; }
    m = l.match(/income \d+: particle ([\d.]+)%/);
    if (m) { part = +m[1]; if (t >= 100000) { partSum += part; partN++; } }
  }
  console.log(`${f.padEnd(28)} t ${t} pop ${pop} min>45k ${minPop} peakPred ${peakPred} | true spec max ${maxSpec.toFixed(1)}% @${maxSpecAt} final ${finalSpec.toFixed(1)}% lowGraze ${low} | particle final ${part}% mean>=100k ${(partSum / Math.max(1, partN)).toFixed(1)}%`);
}
