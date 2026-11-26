const { expect } = require("chai");
const { ethers } = require("hardhat");

// Statuts / priorités (mêmes valeurs que les enums Solidity)
const S = { Reported: 0, Assigned: 1, InProgress: 2, Resolved: 3, Closed: 4 };
const P = { Low: 0, Medium: 1, High: 2, Critical: 3 };
const A = { Created: 0, Assigned: 1, StatusChanged: 2 };

describe("UrbanIssueRegistry", () => {
  let registry, owner, agent, citizen, stranger;

  const issue = (n = 1, extra = {}) => ({
    issueCode: `CITY-2026-${String(n).padStart(3, "0")}`,
    issueType: "StreetLight",
    location: "Avenue Mohammed V",
    description: "Streetlight not working",
    reportDate: "2026-11-19",
    priority: P.High,
    reportedBy: "Citizen01",
    assignedTo: "",
    ...extra,
  });

  beforeEach(async () => {
    [owner, agent, citizen, stranger] = await ethers.getSigners();
    registry = await (await ethers.getContractFactory("UrbanIssueRegistry")).deploy();
    await registry.waitForDeployment();
    await registry.setAgent(agent.address, true);
  });

  // ── Création ──
  it("un citoyen crée un signalement : statut Reported, event, historique initial", async () => {
    await expect(registry.connect(citizen).createIssue(issue(1)))
      .to.emit(registry, "IssueCreated")
      .withArgs(1, "CITY-2026-001", "StreetLight", P.High, citizen.address);

    const i = await registry.getIssue(1);
    expect(i.id).to.equal(1);
    expect(i.issueCode).to.equal("CITY-2026-001");
    expect(i.location).to.equal("Avenue Mohammed V");
    expect(i.priority).to.equal(P.High);
    expect(i.status).to.equal(S.Reported);
    expect(i.assignedTo).to.equal("");
    expect(i.reporter).to.equal(citizen.address);
    expect(await registry.totalIssues()).to.equal(1);

    const h = await registry.getHistory(1);
    expect(h.length).to.equal(1);
    expect(h[0].action).to.equal(A.Created);
    expect(h[0].actor).to.equal(citizen.address);
    expect(h[0].status).to.equal(S.Reported);
  });

  it("les identifiants sont uniques et incrémentés", async () => {
    await registry.createIssue(issue(1));
    await registry.createIssue(issue(2));
    expect((await registry.getIssue(2)).id).to.equal(2);
    expect(await registry.findByCode("CITY-2026-002")).to.equal(2);
    expect(await registry.findByCode("INCONNU")).to.equal(0);
  });

  it("refuse les champs obligatoires vides", async () => {
    for (const f of ["issueCode", "issueType", "location", "description", "reportDate"]) {
      await expect(registry.createIssue(issue(1, { [f]: "" })))
        .to.be.revertedWithCustomError(registry, "EmptyField")
        .withArgs(f);
    }
  });

  it("refuse les champs trop longs", async () => {
    await expect(registry.createIssue(issue(1, { description: "x".repeat(301) })))
      .to.be.revertedWithCustomError(registry, "FieldTooLong")
      .withArgs("description");
  });

  it("refuse un issueCode déjà utilisé", async () => {
    await registry.createIssue(issue(1));
    await expect(registry.connect(citizen).createIssue(issue(1)))
      .to.be.revertedWithCustomError(registry, "DuplicateIssueCode")
      .withArgs("CITY-2026-001");
  });

  it("un citoyen ne peut pas renseigner une équipe à la création", async () => {
    await expect(registry.connect(citizen).createIssue(issue(1, { assignedTo: "UrbanTeam01" })))
      .to.be.revertedWithCustomError(registry, "NotAgent");
  });

  it("un agent peut créer un signalement déjà affecté (2 entrées d'historique)", async () => {
    await registry.connect(agent).createIssue(issue(1, { assignedTo: "UrbanTeam01" }));
    const i = await registry.getIssue(1);
    expect(i.status).to.equal(S.Assigned);
    expect(i.assignedTo).to.equal("UrbanTeam01");
    expect((await registry.getHistory(1)).length).to.equal(2);
  });

  // ── Affectation ──
  it("un agent affecte une équipe : statut Assigned + events + historique", async () => {
    await registry.createIssue(issue(1));
    await expect(registry.connect(agent).assignIssue(1, "UrbanTeam01", "Equipe électricité"))
      .to.emit(registry, "IssueAssigned")
      .withArgs(1, "UrbanTeam01", "Equipe électricité", agent.address)
      .and.to.emit(registry, "StatusUpdated")
      .withArgs(1, S.Reported, S.Assigned, "Equipe électricité", agent.address);

    const i = await registry.getIssue(1);
    expect(i.status).to.equal(S.Assigned);
    expect(i.assignedTo).to.equal("UrbanTeam01");

    const h = await registry.getHistory(1);
    expect(h[1].action).to.equal(A.Assigned);
    expect(h[1].team).to.equal("UrbanTeam01");
    expect(h[1].comment).to.equal("Equipe électricité");
    expect(h[1].actor).to.equal(agent.address);
  });

  it("l'affectation est refusée aux non-agents et avec une équipe vide", async () => {
    await registry.createIssue(issue(1));
    await expect(registry.connect(citizen).assignIssue(1, "UrbanTeam01", "")).to.be.revertedWithCustomError(registry, "NotAgent");
    await expect(registry.connect(agent).assignIssue(1, "", "")).to.be.revertedWithCustomError(registry, "EmptyField");
  });

  it("on peut réaffecter tant que le travail n'a pas commencé, pas ensuite", async () => {
    await registry.createIssue(issue(1));
    await registry.assignIssue(1, "UrbanTeam01", "");
    await registry.assignIssue(1, "UrbanTeam02", "Réaffectation");
    expect((await registry.getIssue(1)).assignedTo).to.equal("UrbanTeam02");
    await registry.updateStatus(1, S.InProgress, "");
    await expect(registry.assignIssue(1, "UrbanTeam03", "")).to.be.revertedWithCustomError(registry, "InvalidTransition");
  });

  // ── Statuts ──
  it("cycle de vie complet : Reported → Assigned → InProgress → Resolved → Closed", async () => {
    await registry.createIssue(issue(1));
    await registry.assignIssue(1, "UrbanTeam01", "");
    await expect(registry.connect(agent).updateStatus(1, S.InProgress, "Intervention en cours"))
      .to.emit(registry, "StatusUpdated")
      .withArgs(1, S.Assigned, S.InProgress, "Intervention en cours", agent.address);
    await registry.updateStatus(1, S.Resolved, "Lampe remplacée");
    await registry.updateStatus(1, S.Closed, "Vérifié");

    expect((await registry.getIssue(1)).status).to.equal(S.Closed);
    const h = await registry.getHistory(1);
    expect(h.length).to.equal(5);
    expect(h.map((e) => Number(e.status))).to.deep.equal([0, 1, 2, 3, 4]);
    expect(h[3].comment).to.equal("Lampe remplacée");
  });

  it("refuse les transitions invalides (saut d'étape, retour arrière, via updateStatus vers Assigned)", async () => {
    await registry.createIssue(issue(1));
    // Reported → InProgress interdit (affectation obligatoire)
    await expect(registry.updateStatus(1, S.InProgress, "")).to.be.revertedWithCustomError(registry, "InvalidTransition");
    await registry.assignIssue(1, "UrbanTeam01", "");
    // Assigned → Resolved (saut)
    await expect(registry.updateStatus(1, S.Resolved, "")).to.be.revertedWithCustomError(registry, "InvalidTransition");
    await registry.updateStatus(1, S.InProgress, "");
    // retour arrière
    await expect(registry.updateStatus(1, S.Assigned, "")).to.be.revertedWithCustomError(registry, "InvalidTransition");
    await expect(registry.updateStatus(1, S.Reported, "")).to.be.revertedWithCustomError(registry, "InvalidTransition");
  });

  it("un signalement clôturé n'est plus modifiable", async () => {
    await registry.createIssue(issue(1));
    await registry.assignIssue(1, "UrbanTeam01", "");
    await registry.updateStatus(1, S.InProgress, "");
    await registry.updateStatus(1, S.Resolved, "");
    await registry.updateStatus(1, S.Closed, "");
    await expect(registry.updateStatus(1, S.Closed, "")).to.be.revertedWithCustomError(registry, "IssueClosed");
  });

  it("la mise à jour du statut est refusée aux non-agents", async () => {
    await registry.createIssue(issue(1));
    await registry.assignIssue(1, "UrbanTeam01", "");
    await expect(registry.connect(stranger).updateStatus(1, S.InProgress, "")).to.be.revertedWithCustomError(registry, "NotAgent");
  });

  // ── Batch ──
  it("batchCreateIssues crée plusieurs signalements (agent)", async () => {
    await expect(registry.connect(agent).batchCreateIssues([issue(1), issue(2, { assignedTo: "UrbanTeam01" }), issue(3)]))
      .to.emit(registry, "IssueCreated");
    expect(await registry.totalIssues()).to.equal(3);
    expect((await registry.getIssue(2)).status).to.equal(S.Assigned);
  });

  it("batchCreateIssues : refusé aux non-agents, vide, trop grand", async () => {
    await expect(registry.connect(citizen).batchCreateIssues([issue(1)])).to.be.revertedWithCustomError(registry, "NotAgent");
    await expect(registry.batchCreateIssues([])).to.be.revertedWithCustomError(registry, "EmptyBatch");
    const big = Array.from({ length: 31 }, (_, i) => issue(i + 1));
    await expect(registry.batchCreateIssues(big)).to.be.revertedWithCustomError(registry, "BatchTooLarge");
  });

  it("batchCreateIssues est atomique : un doublon annule tout le lot", async () => {
    await registry.createIssue(issue(2));
    await expect(registry.batchCreateIssues([issue(1), issue(2), issue(3)])).to.be.revertedWithCustomError(registry, "DuplicateIssueCode");
    expect(await registry.totalIssues()).to.equal(1);
  });

  // ── Administration ──
  it("seul l'owner gère les agents ; un agent retiré perd ses droits", async () => {
    await expect(registry.connect(agent).setAgent(stranger.address, true)).to.be.revertedWithCustomError(registry, "NotOwner");
    await expect(registry.setAgent(ethers.ZeroAddress, true)).to.be.revertedWithCustomError(registry, "ZeroAddress");
    expect(await registry.isAgent(agent.address)).to.equal(true);
    expect(await registry.isAgent(owner.address)).to.equal(true);
    await registry.setAgent(agent.address, false);
    expect(await registry.isAgent(agent.address)).to.equal(false);
    await registry.createIssue(issue(1));
    await expect(registry.connect(agent).assignIssue(1, "T", "")).to.be.revertedWithCustomError(registry, "NotAgent");
  });

  // ── Lecture ──
  it("lecture : id inexistant → IssueNotFound ; pagination getIssues", async () => {
    await expect(registry.getIssue(0)).to.be.revertedWithCustomError(registry, "IssueNotFound");
    await expect(registry.getIssue(1)).to.be.revertedWithCustomError(registry, "IssueNotFound");
    await expect(registry.getHistory(5)).to.be.revertedWithCustomError(registry, "IssueNotFound");

    for (let n = 1; n <= 5; n++) await registry.createIssue(issue(n));
    expect((await registry.getIssues(1, 100)).length).to.equal(5);
    const page = await registry.getIssues(3, 2);
    expect(page.map((x) => Number(x.id))).to.deep.equal([3, 4]);
    expect((await registry.getIssues(9, 2)).length).to.equal(0);
  });
});
