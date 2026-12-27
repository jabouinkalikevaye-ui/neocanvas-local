// The observed Doubao webpage only confirms model, aspect ratio and duration.
// Never silently discard explicit parameters retained from a generic gateway.
function validateDoubaoParameters(request={}) {
  if (request.kind !== 'video' || request.recoverUrl) return;
  const unsupported=[];
  if (request.videoMode) unsupported.push('生成方式');
  if (request.resolution) unsupported.push('清晰度');
  if (typeof request.generateAudio === 'boolean') unsupported.push('音频开关');
  if (unsupported.length) throw new Error(`豆包网页暂不能确认设置${unsupported.join('、')}；任务未发送。请在生成参数面板恢复为网页默认后重试。`);
}
module.exports={validateDoubaoParameters};
