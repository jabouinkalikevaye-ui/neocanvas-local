export const isWebJob = job => ['doubao-web', 'chatgpt-web'].includes(job?.provider);
export const hasWebSendEvidence = job => isWebJob(job) && !!(job.webProgress?.sendIntent || job.webProgress?.receivedAt || job.webProgress?.confirmIntent);
// These stages are explicit observations of a provider rejection. An exception,
// a timeout or a lost browser window never proves that a request was rejected.
export const providerRejectedWebJob = job => job?.webProviderRejected === true || ['quota_exhausted', 'send_failed'].includes(job?.webProgress?.stage);
export const pendingWebReview = job => isWebJob(job) && job?.webReview?.state === 'pending';
export const webReviewMessage = '本轮已尝试发送，结果尚待核对。请先取回原任务；不要重复运行。';

export function recordWebOutcome(job, { providerRejected = false, now = Date.now() } = {}) {
  if (!isWebJob(job)) return;
  if (providerRejected) job.webProviderRejected = true;
  if (job.status === 'success') {
    if (job.webReview) job.webReview = { ...job.webReview, state: 'resolved', reason: 'result_received', resolvedAt: now };
    return;
  }
  if (providerRejectedWebJob(job)) {
    if (job.webReview) job.webReview = { ...job.webReview, state: 'resolved', reason: 'provider_rejected', resolvedAt: now };
    return;
  }
  if (hasWebSendEvidence(job) && job.webReview?.state !== 'released') {
    job.webReview = { ...job.webReview, state: 'pending', reason: job.webProgress?.stage === 'awaiting_manual_confirmation' ? 'confirmation_required' : 'result_uncertain', since: job.webReview?.since || now, checkedAt: now };
  }
}
