/** The subject label on a dataset, worked out from the words about it. A guide for browsing, not a fact from the source. */

export const TOPICS = ['Health', 'Biology', 'Finance', 'Business', 'Society', 'Science', 'Other', 'Places to search'] as const
export type Topic = (typeof TOPICS)[number]

const WORDS: [Topic, string][] = [
  ['Health', 'health healthcare patient clinical medical medicine disease diabetes diabetic cancer tumor tumour hospital heart cardiac cardio cardiovascular cardiotocography kidney renal liver blood ehr icu mortality covid obesity bmi stroke hepatitis thyroid parkinson alzheimer dementia biomedical immunology drug surgery mental sleep glucose insulin'],
  ['Biology', 'biology gene genes genome genomic genomics genetics protein proteomics transcriptomics transcriptomic metabolomics cell omics dna rna species plant iris animal ecology yeast ecoli molecule molecular'],
  ['Finance', 'finance financial bank banking credit loan fraud stock stocks market trading price insurance income tax economy economic crypto bitcoin payment default'],
  ['Business', 'business customer churn sales retail marketing employee hr product ecommerce shop order supply hotel booking telecom advertising review company'],
  ['Society', 'society social census government public education student school crime population election survey demographic adult housing transport traffic sport sports movie music game news'],
  ['Science', 'science physics chemistry energy power climate weather environment air water sensor image images signal engineering manufacturing machine robot vehicle car cars flight satellite earth soil']
]
const TABLE = WORDS.map(([t, w]) => [t, new Set(w.split(' '))] as const)

/** The topic with the most matching words; the title counts three times as much as the description. */
export function topicOf(title: string, about = ''): Topic {
  const tokens = (s: string): string[] =>
    s
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
  const all = [...tokens(title), ...tokens(title), ...tokens(title), ...tokens(about)]
  let best: Topic = 'Other'
  let most = 0
  for (const [topic, words] of TABLE) {
    const n = all.filter((w) => words.has(w) || (w.endsWith('s') && words.has(w.slice(0, -1)))).length
    if (n > most) {
      best = topic
      most = n
    }
  }
  return best
}
