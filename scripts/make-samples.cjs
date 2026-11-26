// Génère sample/urban_issues.xlsx, .csv et urban_issues_avec_erreurs.xlsx (données fictives).
// Usage : node scripts/make-samples.cjs   (nécessite `npm install` dans frontend/ pour la lib xlsx)
const path = require("path");
const XLSX = require(path.join(__dirname, "..", "frontend", "node_modules", "xlsx"));

const H = ["issueId", "issueType", "location", "description", "reportDate", "priority", "reportedBy", "assignedTo", "status"];
const r = (id, type, loc, desc, date, prio, by, team = "", status = "Reported") => [id, type, loc, desc, date, prio, by, team, status];

const good = [
  r("CITY-2026-001", "StreetLight", "Avenue Mohammed V", "Streetlight not working", "2026-11-19", "High", "Citizen01", "UrbanTeam01"),
  r("CITY-2026-002", "Pothole", "Rue Hassan II", "Large pothole near the crossing", "2026-11-19", "Medium", "Citizen02"),
  r("CITY-2026-003", "Waste", "Boulevard Zerktouni", "Overflowing public bin", "2026-11-18", "Low", "Citizen03"),
  r("CITY-2026-004", "WaterLeak", "Rue des Orangers", "Water leak on the sidewalk", "2026-11-18", "Critical", "Citizen04", "UrbanTeam02"),
  r("CITY-2026-005", "Signage", "Place du Marché", "Stop sign knocked down", "2026-11-17", "High", "Citizen05"),
  r("CITY-2026-006", "Graffiti", "Rue Ibn Sina", "Graffiti on the public library wall", "2026-11-17", "Low", "Citizen06"),
  r("CITY-2026-007", "StreetLight", "Avenue des FAR", "Flickering streetlight", "2026-11-16", "Medium", "Citizen07"),
  r("CITY-2026-008", "Pothole", "Route de Casablanca", "Deep pothole on the right lane", "2026-11-16", "High", "Citizen08"),
  r("CITY-2026-009", "Waste", "Parc Lalla Hasna", "Illegal dumping near the entrance", "2026-11-15", "Medium", "Citizen09"),
  r("CITY-2026-010", "WaterLeak", "Quartier Agdal", "Burst pipe flooding the street", "2026-11-15", "Critical", "Citizen10", "UrbanTeam03"),
];

const bad = [
  r("ERR-001", "StreetLight", "Avenue Mohammed V", "Valid line", "2026-11-19", "High", "Citizen01"),
  r("ERR-002", "Pothole", "", "Missing location", "2026-11-19", "Medium", "Citizen02"),
  r("ERR-003", "Waste", "Rue Hassan II", "Bad date format", "19/11/2026", "Low", "Citizen03"),
  r("ERR-004", "Signage", "Place du Marché", "Unknown priority", "2026-11-18", "Urgent", "Citizen04"),
  r("ERR-005", "Graffiti", "Rue Ibn Sina", "Personal data in reporter", "2026-11-17", "Low", "ahmed.test@example.com"),
  r("ERR-001", "StreetLight", "Avenue des FAR", "Duplicate id (line 2)", "2026-11-16", "Medium", "Citizen07"),
  r("ERR-007", "Pothole", "Route de Casablanca", "Wrong initial status", "2026-11-16", "High", "Citizen08", "", "Closed"),
];

const write = (file, rows) => {
  const ws = XLSX.utils.aoa_to_sheet([H, ...rows]);
  ws["!cols"] = H.map((h) => ({ wch: Math.max(h.length + 2, 16) }));
  // Colonne reportDate en texte pour éviter toute conversion de date par Excel
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "urban_issues");
  XLSX.writeFile(wb, path.join(__dirname, "..", "sample", file));
};
write("urban_issues.xlsx", good);
write("urban_issues_avec_erreurs.xlsx", bad);
const csv = XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet([H, ...good]));
require("fs").writeFileSync(path.join(__dirname, "..", "sample", "urban_issues.csv"), csv + "\n");
console.log("Fichiers générés dans sample/");
