export type UpdateBlockReason = 'timer-running' | 'audience-connected' | 'fullscreen';

export interface UpdateSafetyContext {
  timerRunning: boolean;
  audienceConnected: boolean;
  isFullscreen: boolean;
}

export interface UpdateSafetyResult {
  safe: boolean;
  reasons: UpdateBlockReason[];
}

export function evaluateUpdateSafety(ctx: UpdateSafetyContext): UpdateSafetyResult {
  const reasons: UpdateBlockReason[] = [];
  if (ctx.timerRunning) reasons.push('timer-running');
  if (ctx.audienceConnected) reasons.push('audience-connected');
  if (ctx.isFullscreen) reasons.push('fullscreen');
  return {
    safe: reasons.length === 0,
    reasons,
  };
}
