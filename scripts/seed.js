// Crée quelques signalements fictifs sur le réseau local pour la démo / les captures d'écran.
//   npm run seed:local   (après npm run deploy:local)
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const file = path.join(__dirname, "..", "frontend", "src", "contract", "deployments.json");
  const chainId = Number((await hre.ethers.provider.getNetwork()).chainId);
  const address = JSON.parse(fs.readFileSync(file, "utf8"))[chainId];
  if (!address) throw new Error("Contrat non déployé sur ce réseau : lancez d'abord le déploiement.");

  const registry = await hre.ethers.getContractAt("UrbanIssueRegistry", address);
  const mk = (code, type, location, description, priority, by, team = "") => ({
    issueCode: code, issueType: type, location, description,
    reportDate: "2026-11-19", priority, reportedBy: by, assignedTo: team,
  });

  await (await registry.createIssue(mk("DEMO-001", "StreetLight", "Avenue Mohammed V", "Streetlight not working", 2, "Citizen01"))).wait();
  await (await registry.createIssue(mk("DEMO-002", "Pothole", "Rue Hassan II", "Large pothole near the crossing", 1, "Citizen02"))).wait();
  await (await registry.createIssue(mk("DEMO-003", "Waste", "Boulevard Zerktouni", "Overflowing public bin", 0, "Citizen03"))).wait();

  // DEMO-002 : affecté puis en cours ; DEMO-003 : traité jusqu'à Resolved
  await (await registry.assignIssue(2, "UrbanTeam02", "Equipe voirie dépêchée")).wait();
  await (await registry.updateStatus(2, 2, "Travaux commencés")).wait();
  await (await registry.assignIssue(3, "UrbanTeam03", "Collecte planifiée")).wait();
  await (await registry.updateStatus(3, 2, "Collecte en cours")).wait();
  await (await registry.updateStatus(3, 3, "Bac vidé et nettoyé")).wait();

  console.log("3 signalements de démonstration créés (DEMO-001 à DEMO-003).");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
