import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { usePublicClient, useWriteContract } from "wagmi";
import { abi } from "../contract";
import { readableError } from "./errors";

/**
 * Hook d'envoi de transaction : MetaMask (signature) → attente du reçu → rafraîchit les lectures.
 * status.phase : idle | signing | pending | done | error
 */
export function useTx(chainId, contractAddress) {
  const publicClient = usePublicClient({ chainId });
  const { writeContractAsync } = useWriteContract();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState({ phase: "idle" });

  async function send(functionName, args, onHash) {
    try {
      setStatus({ phase: "signing" });
      const hash = await writeContractAsync({ address: contractAddress, abi, chainId, functionName, args });
      onHash?.(hash);
      setStatus({ phase: "pending", hash });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("Transaction échouée (revert).");
      await queryClient.invalidateQueries();
      setStatus({ phase: "done", hash, receipt });
      return { hash, receipt };
    } catch (err) {
      setStatus({ phase: "error", message: readableError(err) });
      return null;
    }
  }

  return { send, status, reset: () => setStatus({ phase: "idle" }), busy: ["signing", "pending"].includes(status.phase) };
}
