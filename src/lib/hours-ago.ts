// ISO time N hours ago. A helper so pages do not call the clock inside render code.
export const hoursAgoIso = (hours: number) => new Date(Date.now() - hours * 3600 * 1000).toISOString();
