export function TxStatus({ status, doneText = "Transaction confirmée" }) {
  if (status.phase === "signing") return <p className="muted">Confirmez la transaction dans MetaMask…</p>;
  if (status.phase === "pending") return <p className="muted">Transaction envoyée : <span className="mono">{status.hash}</span></p>;
  if (status.phase === "done")
    return (
      <div className="banner ok">
        {doneText}.<br />Hash : <span className="mono">{status.hash}</span>
      </div>
    );
  if (status.phase === "error") return <div className="banner error">{status.message}</div>;
  return null;
}
