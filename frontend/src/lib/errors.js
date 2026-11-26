// Transforme les erreurs viem / MetaMask en messages lisibles.
const CUSTOM = {
  NotAgent: () => "Ce compte n'est pas un agent municipal : action refusée. Utilisez le compte owner ou un agent autorisé.",
  NotOwner: () => "Action réservée à l'owner du contrat.",
  EmptyField: (a) => `Champ obligatoire vide : ${a?.[0] ?? "?"}.`,
  FieldTooLong: (a) => `Champ trop long : ${a?.[0] ?? "?"} (300 octets maximum).`,
  DuplicateIssueCode: (a) => `Un signalement existe déjà avec le code « ${a?.[0]} ».`,
  BatchTooLarge: (a) => `Lot trop grand (${a?.[0]} > ${a?.[1]}).`,
  EmptyBatch: () => "Le lot est vide.",
  IssueNotFound: () => "Aucun signalement avec cet identifiant.",
  InvalidTransition: () => "Changement de statut non autorisé depuis l'état actuel (l'ordre doit être respecté).",
  IssueClosed: () => "Ce signalement est clôturé : il n'est plus modifiable.",
  ZeroAddress: () => "Adresse nulle interdite.",
};

export function readableError(e) {
  if (!e) return "Erreur inconnue";
  if (typeof e.walk === "function") {
    const rejected = e.walk((x) => x?.name === "UserRejectedRequestError" || x?.code === 4001);
    if (rejected) return "Transaction refusée dans MetaMask.";
    const reverted = e.walk((x) => x?.name === "ContractFunctionRevertedError");
    if (reverted) {
      const name = reverted.data?.errorName;
      if (name && CUSTOM[name]) return CUSTOM[name](reverted.data?.args);
      return reverted.reason || reverted.shortMessage || "Transaction annulée par le contrat.";
    }
  }
  return e.shortMessage || e.message || String(e);
}
