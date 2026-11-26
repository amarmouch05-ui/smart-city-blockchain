import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useReadContract } from "wagmi";
import { abi } from "../contract";
import { readableError } from "../lib/errors";
import {
  ACTIONS, ACTION_LABELS, PRIORITIES, PRIORITY_LABELS, STATUSES, STATUS_LABELS, formatDate, short,
} from "../lib/constants";

export function StatusBadge({ status }) {
  const name = STATUSES[Number(status)];
  return <span className={`status s-${name}`}>{STATUS_LABELS[name]}</span>;
}

/** Liste publique des signalements + détail + historique. `renderActions(issue)` ajoute les actions municipales. */
export default function IssueExplorer({ chainId, contractAddress, renderActions }) {
  const queryClient = useQueryClient();
  const common = { address: contractAddress, abi, chainId };
  const enabled = Boolean(contractAddress);

  const total = useReadContract({ ...common, functionName: "totalIssues", query: { enabled } });
  const totalN = total.data !== undefined ? Number(total.data) : 0;
  const list = useReadContract({
    ...common,
    functionName: "getIssues",
    args: [1n, BigInt(Math.max(totalN, 1))],
    query: { enabled: enabled && totalN > 0 },
  });

  const [selectedId, setSelectedId] = useState(() => {
    const v = new URLSearchParams(window.location.search).get("issue");
    return /^\d+$/.test(v ?? "") ? Number(v) : null;
  });
  const [filterStatus, setFilterStatus] = useState("all");
  const [q, setQ] = useState("");

  useEffect(() => {
    if (selectedId !== null) {
      const url = new URL(window.location.href);
      url.searchParams.set("issue", String(selectedId));
      window.history.replaceState(null, "", url);
    }
  }, [selectedId]);

  const issues = useMemo(() => {
    const all = [...(list.data ?? [])].reverse(); // plus récents d'abord
    const needle = q.trim().toLowerCase();
    return all.filter(
      (i) =>
        (filterStatus === "all" || STATUSES[Number(i.status)] === filterStatus) &&
        (!needle || [i.issueCode, i.issueType, i.location, i.description, i.assignedTo].join(" ").toLowerCase().includes(needle))
    );
  }, [list.data, filterStatus, q]);

  const selected = (list.data ?? []).find((i) => Number(i.id) === selectedId);

  if (!contractAddress) return null;

  return (
    <div>
      <div className="row">
        <input placeholder="Rechercher (code, type, lieu, équipe…)" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} style={{ width: "auto" }}>
          <option value="all">Tous les statuts</option>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        <button onClick={() => queryClient.invalidateQueries()}>↻ Actualiser</button>
      </div>
      <p className="muted small">{totalN} signalement(s) enregistré(s) sur ce réseau.</p>
      {list.isError && <div className="banner error">{readableError(list.error)}</div>}

      <div className="split">
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>#</th><th>Code</th><th>Type</th><th>Lieu</th><th>Priorité</th><th>Équipe</th><th>Statut</th></tr>
            </thead>
            <tbody>
              {issues.map((i) => (
                <tr key={String(i.id)} className={Number(i.id) === selectedId ? "selected" : ""} onClick={() => setSelectedId(Number(i.id))}>
                  <td>{String(i.id)}</td>
                  <td className="mono">{i.issueCode}</td>
                  <td>{i.issueType}</td>
                  <td>{i.location}</td>
                  <td><span className={`prio p-${PRIORITIES[Number(i.priority)]}`}>{PRIORITY_LABELS[PRIORITIES[Number(i.priority)]]}</span></td>
                  <td>{i.assignedTo || "—"}</td>
                  <td><StatusBadge status={i.status} /></td>
                </tr>
              ))}
              {issues.length === 0 && (
                <tr><td colSpan={7} className="muted">{totalN === 0 ? "Aucun signalement pour le moment." : "Aucun résultat."}</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {selected ? (
          <IssueDetail issue={selected} common={common} renderActions={renderActions} />
        ) : (
          <div className="card muted">Sélectionnez un signalement pour voir son détail et son historique.</div>
        )}
      </div>
    </div>
  );
}

function IssueDetail({ issue, common, renderActions }) {
  const history = useReadContract({ ...common, functionName: "getHistory", args: [issue.id] });

  return (
    <article className="card">
      <div className="card-head">
        <h3>Signalement n° {String(issue.id)}</h3>
        <StatusBadge status={issue.status} />
      </div>
      <dl>
        <dt>Code</dt><dd className="mono">{issue.issueCode}</dd>
        <dt>Type</dt><dd>{issue.issueType}</dd>
        <dt>Lieu</dt><dd>{issue.location}</dd>
        <dt>Description</dt><dd>{issue.description}</dd>
        <dt>Date du signalement</dt><dd>{issue.reportDate}</dd>
        <dt>Priorité</dt><dd>{PRIORITY_LABELS[PRIORITIES[Number(issue.priority)]]}</dd>
        <dt>Signalé par</dt><dd>{issue.reportedBy || "—"} <span className="mono muted small">({short(issue.reporter)})</span></dd>
        <dt>Équipe affectée</dt><dd>{issue.assignedTo || "Non affecté"}</dd>
        <dt>Dernière mise à jour</dt><dd>{formatDate(issue.updatedAt)}</dd>
      </dl>

      {renderActions?.(issue)}

      <h4>Historique des interventions</h4>
      {history.isLoading && <p className="muted">Lecture de la blockchain…</p>}
      {history.isError && <div className="banner error">{readableError(history.error)}</div>}
      <ol className="timeline">
        {(history.data ?? []).map((h, k) => (
          <li key={k}>
            <div className="t-head">
              <strong>{ACTION_LABELS[ACTIONS[Number(h.action)]]}</strong> → <StatusBadge status={h.status} />
              <span className="muted small"> · {formatDate(h.timestamp)}</span>
            </div>
            {h.team && <div className="small">Équipe : {h.team}</div>}
            {h.comment && <div className="small">« {h.comment} »</div>}
            <div className="small muted">Acteur : <span className="mono" title={h.actor}>{short(h.actor)}</span></div>
          </li>
        ))}
      </ol>
      <button onClick={() => navigator.clipboard?.writeText(window.location.href)}>Copier le lien du signalement</button>
    </article>
  );
}
