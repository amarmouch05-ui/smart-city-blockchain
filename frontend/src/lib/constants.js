// Mêmes valeurs que les enums Solidity (UrbanIssueRegistry)
export const STATUSES = ["Reported", "Assigned", "InProgress", "Resolved", "Closed"];
export const STATUS_LABELS = {
  Reported: "Signalé",
  Assigned: "Affecté",
  InProgress: "En cours",
  Resolved: "Résolu",
  Closed: "Clôturé",
};
export const PRIORITIES = ["Low", "Medium", "High", "Critical"];
export const PRIORITY_LABELS = { Low: "Basse", Medium: "Moyenne", High: "Haute", Critical: "Critique" };
export const ACTIONS = ["Created", "Assigned", "StatusChanged"];
export const ACTION_LABELS = { Created: "Création", Assigned: "Affectation", StatusChanged: "Changement de statut" };

export const ISSUE_TYPES = ["StreetLight", "Pothole", "Waste", "WaterLeak", "Signage", "Graffiti", "Other"];
export const TEAM_SUGGESTIONS = ["UrbanTeam01", "UrbanTeam02", "UrbanTeam03"];

export const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—");
export const formatDate = (ts) => new Date(Number(ts) * 1000).toLocaleString("fr-FR");
