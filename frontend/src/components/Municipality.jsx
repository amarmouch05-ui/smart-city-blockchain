import { useMemo, useState } from "react";
import { usePublicClient, useReadContract } from "wagmi";
import { abi } from "../contract";
import { useTx } from "../lib/useTx";
import { parseIssueFile, toIssueInput } from "../lib/parseIssues";
import { STATUSES, STATUS_LABELS, TEAM_SUGGESTIONS } from "../lib/constants";
import IssueExplorer from "./IssueExplorer";
import { TxStatus } from "./TxStatus";

export default function Municipality({ chainId, contractAddress, walletReady, account }) {
  const agent = useReadContract({
    address: contractAddress, abi, chainId, functionName: "isAgent",
    args: account ? [account] : undefined,
    query: { enabled: Boolean(contractAddress && account && walletReady) },
  });

  if (!walletReady) return <div className="banner warn">Connectez MetaMask (réseau supporté) avec un compte agent municipal.</div>;
  if (!contractAddress) return <div className="banner warn">Contrat introuvable sur ce réseau.</div>;

  const isAgent = agent.data === true;
  return (
    <section>
      <h2>Gestion municipale</h2>
      {agent.isError && (
        <div className="banner error">
          Impossible de lire le contrat sur ce réseau. S'il vient d'être relancé, le nœud Hardhat est vide : exécutez <code>npm run deploy:local</code> à la racine du projet,
          effacez les données d'activité et de nonce dans MetaMask, puis rechargez la page.
        </div>
      )}
      {agent.data === false && (
        <div className="banner error">
          Le compte connecté (<span className="mono">{account}</span>) n'est pas un agent municipal : les actions de suivi seront refusées.
          Utilisez le compte qui a déployé le contrat (owner) ou un agent ajouté avec <code>setAgent</code>.
        </div>
      )}
      <IssueExplorer
        chainId={chainId}
        contractAddress={contractAddress}
        renderActions={(issue) => <AgentActions issue={issue} chainId={chainId} contractAddress={contractAddress} disabled={!isAgent} />}
      />
      <ExcelImport chainId={chainId} contractAddress={contractAddress} disabled={!isAgent} />
    </section>
  );
}

/* ───────────────── Affectation + mise à jour du statut ───────────────── */

function AgentActions({ issue, chainId, contractAddress, disabled }) {
  const tx = useTx(chainId, contractAddress);
  const [team, setTeam] = useState("");
  const [comment, setComment] = useState("");
  const status = Number(issue.status);
  const canAssign = status <= 1; // Reported ou Assigned
  const next = status >= 1 && status <= 3 ? status + 1 : null; // Assigned → … → Closed

  async function assign(e) {
    e.preventDefault();
    const res = await tx.send("assignIssue", [issue.id, team.trim(), comment.trim()]);
    if (res) { setTeam(""); setComment(""); }
  }
  async function advance() {
    const res = await tx.send("updateStatus", [issue.id, next, comment.trim()]);
    if (res) setComment("");
  }

  if (status === 4) return <div className="banner ok">Signalement clôturé : aucune action possible.</div>;

  return (
    <div className="actions">
      <h4>Actions municipales</h4>
      <label className="stack">Commentaire d'intervention
        <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Ex. Lampe remplacée" />
      </label>

      {canAssign && (
        <form className="row" onSubmit={assign}>
          <input list="teams" value={team} onChange={(e) => setTeam(e.target.value)} placeholder="Équipe (ex. UrbanTeam01)" />
          <datalist id="teams">{TEAM_SUGGESTIONS.map((t) => <option key={t} value={t} />)}</datalist>
          <button type="submit" className="primary" disabled={disabled || !team.trim() || tx.busy}>
            {status === 0 ? "Affecter l'équipe" : "Réaffecter"}
          </button>
        </form>
      )}

      {next !== null && (
        <button className="primary" onClick={advance} disabled={disabled || tx.busy}>
          Passer à « {STATUS_LABELS[STATUSES[next]]} »
        </button>
      )}
      <TxStatus status={tx.status} />
    </div>
  );
}

/* ───────────────────────── Import Excel / CSV ───────────────────────── */

function ExcelImport({ chainId, contractAddress, disabled }) {
  const tx = useTx(chainId, contractAddress);
  const publicClient = usePublicClient({ chainId });
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState([]);
  const [fileErrors, setFileErrors] = useState([]);
  const [onchain, setOnchain] = useState({}); // line -> true si le code existe déjà
  const [selected, setSelected] = useState(new Set());
  const [batchSize, setBatchSize] = useState(10);
  const [log, setLog] = useState([]);
  const [running, setRunning] = useState(false);

  async function checkOnChain(parsed) {
    const flags = {};
    await Promise.all(
      parsed.filter((r) => r.errors.length === 0).map(async (r) => {
        try {
          const id = await publicClient.readContract({ address: contractAddress, abi, functionName: "findByCode", args: [r.data.issueId] });
          if (id > 0n) flags[r.line] = true;
        } catch { /* lecture impossible : la ligne reste sélectionnable */ }
      })
    );
    setOnchain(flags);
    return flags;
  }

  const emittable = (r, flags = onchain) => r.errors.length === 0 && !flags[r.line];

  async function onFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setLog([]);
    const { rows: parsed, fileErrors: fe } = parseIssueFile(await file.arrayBuffer(), file.name);
    setRows(parsed);
    setFileErrors(fe);
    const flags = await checkOnChain(parsed);
    setSelected(new Set(parsed.filter((r) => emittable(r, flags)).map((r) => r.line)));
  }

  const counts = useMemo(() => {
    const invalid = rows.filter((r) => r.errors.length).length;
    const already = rows.filter((r) => !r.errors.length && onchain[r.line]).length;
    return { total: rows.length, invalid, already, ok: rows.length - invalid - already };
  }, [rows, onchain]);

  const toggle = (line) => setSelected((s) => { const n = new Set(s); n.has(line) ? n.delete(line) : n.add(line); return n; });

  async function save() {
    const chosen = rows.filter((r) => selected.has(r.line) && emittable(r));
    if (!chosen.length) return;
    setRunning(true);
    setLog([]);
    const groups = [];
    for (let i = 0; i < chosen.length; i += batchSize) groups.push(chosen.slice(i, i + batchSize));

    for (let i = 0; i < groups.length; i++) {
      const label = `Lot ${i + 1}/${groups.length} (${groups[i].length} signalements)`;
      setLog((l) => [...l, { label, status: "signing" }]);
      const res = await tx.send("batchCreateIssues", [groups[i].map((r) => toIssueInput(r.data))], (hash) =>
        setLog((l) => l.map((x, k) => (k === i ? { ...x, status: "pending", hash } : x)))
      );
      if (!res) {
        setLog((l) => l.map((x, k) => (k === i ? { ...x, status: "error", message: "voir l'erreur ci-dessous" } : x)));
        break; // arrêt au premier échec (un lot est atomique)
      }
      setLog((l) => l.map((x, k) => (k === i ? { ...x, status: "done" } : x)));
    }
    const flags = await checkOnChain(rows);
    setSelected((s) => new Set([...s].filter((line) => !flags[line])));
    setRunning(false);
  }

  return (
    <div className="card">
      <h3>Import Excel / CSV de signalements</h3>
      <p className="muted small">
        Colonnes : <span className="mono">issueId, issueType, location, description, reportDate (AAAA-MM-JJ), priority (Low/Medium/High/Critical), reportedBy, assignedTo (optionnel), status (Reported)</span>
      </p>
      <input type="file" accept=".xlsx,.xls,.csv" onChange={onFile} disabled={running || disabled} />
      {disabled && <p className="muted small">Réservé aux agents municipaux.</p>}
      {fileName && <p className="muted small">Fichier : {fileName}</p>}
      {fileErrors.map((m) => <div key={m} className="banner error">{m}</div>)}

      {rows.length > 0 && (
        <>
          <p>
            <strong>{counts.total}</strong> ligne(s) · <span className="ok-text">{counts.ok} valide(s)</span> ·{" "}
            <span className="error-text">{counts.invalid} en erreur</span> · {counts.already} déjà enregistrée(s) · <strong>{selected.size}</strong> sélectionnée(s)
          </p>
          {counts.already > 0 && counts.already === counts.total && (
            <div className="banner warn">
              Tous les <code>issueId</code> de ce fichier existent déjà sur la blockchain (fichier déjà importé, ou codes déjà utilisés par un autre signalement) : rien à enregistrer.
              Changez les <code>issueId</code> dans le fichier, ou redéployez sur un nœud neuf.
            </div>
          )}
          <div className="row">
            <button onClick={() => setSelected(new Set(rows.filter((r) => emittable(r)).map((r) => r.line)))} disabled={running}>Sélectionner les valides</button>
            <button onClick={() => setSelected(new Set())} disabled={running}>Tout désélectionner</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th></th><th>#</th><th>issueId</th><th>Type</th><th>Lieu</th><th>Description</th><th>Date</th><th>Priorité</th><th>Par</th><th>Équipe</th><th>État</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.line} className={r.errors.length ? "row-error" : onchain[r.line] ? "row-done" : ""}>
                    <td><input type="checkbox" checked={selected.has(r.line)} disabled={!emittable(r) || running} onChange={() => toggle(r.line)} /></td>
                    <td>{r.line}</td>
                    <td className="mono">{r.data.issueId}</td>
                    <td>{r.data.issueType}</td>
                    <td>{r.data.location}</td>
                    <td>{r.data.description}</td>
                    <td>{r.data.reportDate}</td>
                    <td>{r.data.priority}</td>
                    <td>{r.data.reportedBy}</td>
                    <td>{r.data.assignedTo || "—"}</td>
                    <td>{r.errors.length ? r.errors.join(" ; ") : onchain[r.line] ? "Déjà enregistré" : "OK"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row options">
            <label>Taille des lots
              <select value={batchSize} onChange={(e) => setBatchSize(Number(e.target.value))}>
                {[5, 10, 15].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
          <button className="primary" onClick={save} disabled={running || disabled || selected.size === 0}>
            {running ? "Enregistrement en cours…" : `Enregistrer ${selected.size} signalement(s) sur la blockchain`}
          </button>
        </>
      )}

      {log.length > 0 && (
        <ul className="log">
          {log.map((l, i) => (
            <li key={i}>
              <strong>{l.label}</strong> —{" "}
              {l.status === "signing" && "confirmez dans MetaMask…"}
              {l.status === "pending" && "en attente de confirmation"}
              {l.status === "done" && "confirmé ✔"}
              {l.status === "error" && <span className="error-text">échec</span>}
              {l.hash && <div className="mono small">{l.hash}</div>}
            </li>
          ))}
        </ul>
      )}
      {tx.status.phase === "error" && <div className="banner error">{tx.status.message}</div>}
    </div>
  );
}
