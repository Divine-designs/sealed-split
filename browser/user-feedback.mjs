export function actionError(error) {
  if (error?.code === 4001 || error?.cause?.code === 4001) return 'Wallet request declined. No further action was submitted.';
  const message = String(error?.shortMessage ?? error?.message ?? 'The action failed. Refresh the job before retrying.');
  if (/^(Failed to fetch|fetch failed|NetworkError when attempting to fetch resource\.?)$/i.test(message)) return 'The network service could not be reached. Check your connection and the service, then retry explicitly.';
  if (/Invalid session lifetime/.test(message)) return 'This session is expired or has an invalid deadline. Reload the job and review a fresh session. Check transaction history for any payment already submitted.';
  if (/Stale job field: adapterNonce/.test(message)) return 'A participant revoked the previous settlement terms. Reload the job and review a fresh session; old approvals cannot be used.';
  if (/Stale job field: (priorSettled|budget)/.test(message)) return 'The job payment amounts changed. Reload the job and review a fresh session before signing.';
  if (/Stale job field: (platformFeeBP|evaluatorFeeBP|platformTreasury|feeRecipient)/.test(message)) return 'The fees or their recipient changed. Reload the job and review the updated payment terms.';
  return message.slice(0, 350);
}

// These are protocol payload counters, not a percentage, speed estimate or receipt.
export function progressText({ stage, elapsedMs, sentBytes, receivedBytes }) {
  if (elapsedMs === null) return '';
  const timing = elapsedMs < 1000 ? 'under 1s elapsed' : `${Math.floor(elapsedMs / 1000)}s elapsed`;
  const traffic = `${Math.round(sentBytes / 1024)} KiB produced; ${Math.round(receivedBytes / 1024)} KiB received`;
  if (stage === 'complete') return `Private computation complete · ${timing} · ${traffic}. See the result below.`;
  if (stage === 'aborted') return `Private computation stopped · ${timing}. An interrupted session is not a no-deal result.`;
  return `Private computation · ${timing} · ${traffic}. Slow connections can take longer. Computation allows at most 120 seconds; receipt of the final peer acknowledgment can take longer.`;
}
