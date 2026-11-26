import { useMemo, useState } from "react";
import { useReadContract } from "wagmi";
import { parseEventLogs } from "viem";
import { abi } from "../contract";
import { useTx } from "../lib/useTx";
import { ISSUE_TYPES, PRIORITIES, PRIORITY_LABELS } from "../lib/constants";
import { TxStatus } from "./TxStatus";

const today = () => new Date().toISOString().slice(0, 10);
const EMPTY = { issueType: "StreetLight", location: "", description: "", priority: 1, reportedBy: "" };

// Garde-fou : pas de donnée personnelle (e-mail / téléphone) sur la blockchain
const looksPersonal = (s) => /\S+@\S+\.\S+/.test(s) || /(\+?\d[\s.-]?){9,}/.test(s);

export default function ReportForm({ chainId, contractAddress, walletReady }) {
  const tx = useTx(chainId, contractAddress);
  const [form, setForm] = useState(EMPTY);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const total = useReadContract({ address: contractAddress, abi, chainId, functionName: "totalIssues", query: { enabled: Boolean(contractAddress) } });
  // Code proposé automatiquement : WEB-AAAA-NNN (modifiable ; préfixe distinct des codes CITY-… du fichier Excel d'exemple)
  const suggested = `WEB-${new Date().getFullYear()}-${String(Number(total.data ?? 0n) + 1).padStart(3, "0")}`;
  const [code, setCode] = useState("");
  const issueCode = (code || suggested).trim();

  const problems = useMemo(() => {
    const p = [];
    if (!form.location.trim()) p.push("Localisation requise");
    if (!form.description.trim()) p.push("Description requise");
    if (!issueCode) p.push("Code requis");
    if ([form.location, form.description, form.reportedBy].some((v) => looksPersonal(v))) p.push("Pas d'e-mail ni de téléphone (données personnelles)");
    return p;
  }, [form, issueCode]);

  if (!walletReady) return <div className="banner warn">Connectez MetaMask (réseau supporté) pour déclarer un signalement.</div>;
  if (!contractAddress) return <div className="banner warn">Contrat introuvable sur ce réseau.</div>;

  async function submit(e) {
    e.preventDefault();
    if (problems.length) return;
    const res = await tx.send("createIssue", [{
      issueCode,
      issueType: form.issueType,
      location: form.location.trim(),
      description: form.description.trim(),
      reportDate: today(),
      priority: Number(form.priority),
      reportedBy: form.reportedBy.trim(),
      assignedTo: "",
    }]);
    if (res) {
      setForm(EMPTY);
      setCode("");
    }
  }

  const createdId = (() => {
    if (tx.status.phase !== "done") return undefined;
    const [log] = parseEventLogs({ abi, logs: tx.status.receipt.logs, eventName: "IssueCreated" });
    return log?.args.id;
  })();

  return (
    <div className="card">
      <h3>Déclarer un problème urbain</h3>
      <form className="grid" onSubmit={submit}>
        <label>Type de problème
          <select value={form.issueType} onChange={set("issueType")}>{ISSUE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        </label>
        <label>Priorité
          <select value={form.priority} onChange={set("priority")}>
            {PRIORITIES.map((p, i) => <option key={p} value={i}>{PRIORITY_LABELS[p]}</option>)}
          </select>
        </label>
        <label>Localisation *<input value={form.location} onChange={set("location")} placeholder="Avenue Mohammed V" /></label>
        <label>Description *<input value={form.description} onChange={set("description")} placeholder="Streetlight not working" /></label>
        <label>Pseudonyme (facultatif)<input value={form.reportedBy} onChange={set("reportedBy")} placeholder="Citizen01" /></label>
        <label>Code du signalement<input className="mono" value={code || suggested} onChange={(e) => setCode(e.target.value)} /></label>
        <div className="full">
          <p className="muted small">Ne saisissez aucune donnée personnelle (nom réel, téléphone, e-mail) : la blockchain est publique et permanente.</p>
          {problems.length > 0 && <p className="muted small">{problems.join(" · ")}</p>}
          <button className="primary" type="submit" disabled={problems.length > 0 || tx.busy}>
            {tx.status.phase === "signing" ? "Confirmez dans MetaMask…" : tx.status.phase === "pending" ? "Confirmation en cours…" : "Envoyer le signalement"}
          </button>
        </div>
      </form>
      <TxStatus status={tx.status} doneText={createdId !== undefined ? `Signalement enregistré — identifiant ${createdId}` : "Signalement enregistré"} />
    </div>
  );
}
