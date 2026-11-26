import * as XLSX from "xlsx";
import { PRIORITIES } from "./constants";

export const COLUMNS = ["issueId", "issueType", "location", "description", "reportDate", "priority", "reportedBy", "assignedTo", "status"];
export const REQUIRED = ["issueId", "issueType", "location", "description", "reportDate", "priority"];
const MAX_LEN = 300;

// Tolère « Issue ID », « issue_id », « ISSUEID »…
const canon = (s) => String(s).toLowerCase().replace(/[\s_\-]/g, "");
const HEADER_MAP = Object.fromEntries(COLUMNS.map((c) => [canon(c), c]));
const PRIORITY_MAP = Object.fromEntries(PRIORITIES.map((p, i) => [p.toLowerCase(), i]));

const pad = (n) => String(n).padStart(2, "0");

function isRealIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function cellToString(value, column) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" && column === "reportDate") {
    // Numéro de série Excel -> date ISO (époque 1899-12-30)
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  if (value instanceof Date) return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  return String(value).trim();
}

// Garde-fou RGPD : pas d'e-mail ni de numéro de téléphone dans les champs texte envoyés on-chain.
const looksPersonal = (s) => /\S+@\S+\.\S+/.test(s) || /(\+?\d[\s.-]?){9,}/.test(s);

/**
 * Lit un .xlsx / .csv (ArrayBuffer) et renvoie les lignes normalisées et validées.
 * @returns {{ rows: Array<{line:number, data:object, errors:string[]}>, fileErrors: string[] }}
 */
export function parseIssueFile(arrayBuffer, fileName = "") {
  let wb;
  try {
    wb = /\.csv$/i.test(fileName)
      ? XLSX.read(new TextDecoder("utf-8").decode(arrayBuffer), { type: "string", raw: true })
      : XLSX.read(arrayBuffer, { type: "array" });
  } catch {
    return { rows: [], fileErrors: ["Fichier illisible : format .xlsx ou .csv attendu."] };
  }

  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return { rows: [], fileErrors: ["Le fichier ne contient aucune feuille."] };

  const raw = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: true });
  if (raw.length === 0) return { rows: [], fileErrors: ["Aucune ligne de données trouvée."] };

  const present = new Set(Object.keys(raw[0]).map((h) => HEADER_MAP[canon(h)]).filter(Boolean));
  const missing = REQUIRED.filter((c) => !present.has(c));
  if (missing.length) return { rows: [], fileErrors: [`Colonnes obligatoires manquantes : ${missing.join(", ")}.`] };

  const seen = new Map();
  const rows = raw.map((r, i) => {
    const data = Object.fromEntries(COLUMNS.map((c) => [c, ""]));
    for (const [header, value] of Object.entries(r)) {
      const col = HEADER_MAP[canon(header)];
      if (col) data[col] = cellToString(value, col);
    }

    const errors = [];
    for (const c of REQUIRED) if (!data[c]) errors.push(`${c} manquant`);
    for (const c of COLUMNS) if (data[c].length > MAX_LEN) errors.push(`${c} trop long (> ${MAX_LEN})`);
    if (data.reportDate && !isRealIsoDate(data.reportDate)) errors.push("reportDate doit être au format AAAA-MM-JJ");
    if (data.priority && PRIORITY_MAP[data.priority.toLowerCase()] === undefined)
      errors.push(`priority invalide (${PRIORITIES.join(" / ")})`);
    if (data.status && data.status.toLowerCase() !== "reported")
      errors.push("status doit être « Reported » (le suivi se fait ensuite dans l'application)");
    for (const c of ["reportedBy", "location", "description"])
      if (data[c] && looksPersonal(data[c])) errors.push(`${c} : donnée personnelle détectée (e-mail / téléphone)`);

    if (data.issueId) {
      if (seen.has(data.issueId)) errors.push(`doublon de la ligne ${seen.get(data.issueId)}`);
      else seen.set(data.issueId, i + 2);
    }
    return { line: i + 2, data, errors }; // +2 : en-tête + base 1
  });

  return { rows, fileErrors: [] };
}

/** Ligne validée -> struct IssueInput attendue par le contrat. */
export function toIssueInput(data) {
  return {
    issueCode: data.issueId,
    issueType: data.issueType,
    location: data.location,
    description: data.description,
    reportDate: data.reportDate,
    priority: PRIORITY_MAP[data.priority.toLowerCase()],
    reportedBy: data.reportedBy,
    assignedTo: data.assignedTo,
  };
}
