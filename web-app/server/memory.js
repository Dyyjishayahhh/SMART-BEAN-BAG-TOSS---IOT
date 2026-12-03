export const memoryMaxLevel = 10
export const memoryMaxLives = 3
export const memoryLeadMs = 600
export const memoryFlashMs = level => 900 - 55 * (level - 1)
export const memoryStepMs = level => memoryFlashMs(level) + 300 - 15 * (level - 1)

export function memoryResult(round, lives) {
  if (round?.game !== 'memory' || round.status !== 'complete') return {}
  const completePattern = round.attempts.length === round.level + 2
  if (lives === undefined && !completePattern && !round.corrections) return {}
  const memoryCleared = completePattern && !round.corrections && round.attempts.every(([target, landed]) => target === landed)
  return {
    memoryCleared,
    nextMemoryLevel: lives === 0 ? 0
      : memoryCleared ? (round.level === memoryMaxLevel ? 1 : round.level + 1) : round.level
  }
}
