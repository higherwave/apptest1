/** The Carbon tag color for a check score: 80 and over is good, under 50 needs work. */
export const scoreTag = (score: number): 'green' | 'warm-gray' | 'red' => (score >= 80 ? 'green' : score >= 50 ? 'warm-gray' : 'red')
