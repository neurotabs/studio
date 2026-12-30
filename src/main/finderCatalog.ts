import type { FinderResult } from '../shared/finder'
import { topicOf } from '../shared/finderTopics'

/**
 * A hand-picked list of health and biomedical datasets and places to look. Entries with a `ref`
 * are downloaded through that source; the others need an account, an application, or are a web
 * page, so the app only links to them.
 */
export interface CatalogEntry {
  id: string
  title: string
  summary: string
  link: string
  keywords: string
  access?: string
  licence?: string
  sensitive?: boolean
  /** `openml:45547` or `uci:296`. */
  ref?: string
  /** A portal or list, not one dataset. */
  place?: boolean
}

export const CATALOG: CatalogEntry[] = [
  { id: 'mimic-iv', title: 'MIMIC-IV', summary: 'Hospital and intensive care records.', link: 'https://physionet.org/content/mimiciv/', keywords: 'ehr icu intensive care hospital admissions labs prescriptions mimic', access: 'Credentialed: PhysioNet account, CITI training and a data use agreement.', sensitive: true },
  { id: 'eicu', title: 'eICU Collaborative Research Database', summary: 'Intensive care records from many hospitals.', link: 'https://eicu-crd.mit.edu/', keywords: 'ehr icu intensive care hospital', access: 'Credentialed: PhysioNet access required.', sensitive: true },
  { id: 'ai-readi', title: 'AI-READI', summary: 'Type 2 diabetes: retina images, ECG, glucose monitoring, wearables and surveys.', link: 'https://fairhub.io/datasets/1', keywords: 'diabetes type 2 glucose ecg wearable retina health', access: 'Account and licence attestation on FAIRhub.', licence: 'AI-READI License', sensitive: true },
  { id: 'tabbiomed', title: 'TabBioMed benchmark', summary: 'A benchmark of 94 biomedical tabular datasets across EHR, drug discovery and omics.', link: 'https://huggingface.co/spaces/TabBioMed/leaderboard', keywords: 'biomedical benchmark tabular genomics proteomics transcriptomics metabolomics drug', sensitive: false },
  { id: 'mcm', title: 'Masked Clinical Modelling', summary: 'Code and data for masked modelling of clinical records.', link: 'https://github.com/NicKuo-ResearchStuff/Masked_Clinical_Modelling', keywords: 'ehr clinical records imputation synthetic', sensitive: true },
  { id: 'ckd-abu-dhabi', title: 'Chronic kidney disease EHRs, Abu Dhabi', summary: 'Health records about chronic kidney disease.', link: 'https://www.kaggle.com/datasets/davidechicco/chronic-kidney-disease-ehrs-abu-dhabi', keywords: 'kidney renal ckd ehr disease', access: 'Kaggle account needed to download.', sensitive: true },
  { id: 'uci-296', ref: 'uci:296', title: 'Diabetes 130-US Hospitals, 1999-2008', summary: 'Hospital encounters of patients with diabetes, with readmission.', link: 'https://archive.ics.uci.edu/dataset/296/diabetes+130-us+hospitals+for+years+1999-2008', keywords: 'diabetes hospital readmission ehr age', sensitive: true },
  { id: 'openml-45547', ref: 'openml:45547', title: 'Cardiovascular disease (OpenML 45547)', summary: 'Examination results with a cardiovascular disease label.', link: 'https://www.openml.org/search?type=data&status=active&id=45547', keywords: 'cardiovascular heart disease blood pressure cholesterol bmi age', sensitive: true },
  { id: 'cvd-kaggle', title: 'Cardiovascular Disease dataset', summary: 'Examination results with a cardiovascular disease label.', link: 'https://www.kaggle.com/datasets/sulianova/cardiovascular-disease-dataset', keywords: 'cardiovascular heart disease blood pressure cholesterol', access: 'Kaggle account needed to download.', sensitive: true },
  { id: 'immunocompass', title: 'ImmunoCompass', summary: 'Immunology data downloads.', link: 'https://www.immuno-compass.com/download/index.html', keywords: 'immunology immune cancer', sensitive: true },
  { id: 'sprint', title: 'SPRINT: Systolic Blood Pressure Intervention Trial', summary: 'Clinical trial data on blood pressure targets.', link: 'https://biolincc.nhlbi.nih.gov/studies/sprint/', keywords: 'clinical trial blood pressure hypertension cardiovascular rct', access: 'Request through NHLBI BioLINCC.', sensitive: true },
  { id: 'accord', title: 'ACCORD: Control of Cardiovascular Risk in Diabetes', summary: 'Clinical trial data on diabetes and cardiovascular risk.', link: 'https://biolincc.nhlbi.nih.gov/studies/accord/', keywords: 'clinical trial diabetes cardiovascular glucose rct', access: 'Request through NHLBI BioLINCC.', sensitive: true },
  { id: 'bridge2ai', title: 'Bridge2AI datasets', summary: 'NIH multimodal AI-ready health datasets.', link: 'https://bridge2ai.org/datasets/', keywords: 'health multimodal nih voice', access: 'Access differs per dataset.', sensitive: true, place: true },
  { id: 'allofus', title: 'All of Us', summary: 'Health and genomic data from a large US research programme.', link: 'https://researchallofus.org/', keywords: 'genomic genetics health cohort ehr', access: 'Institutional registration.', sensitive: true, place: true },
  { id: 'hartwig', title: 'Hartwig Medical Foundation', summary: 'Cancer genome and clinical data.', link: 'https://www.hartwigmedicalfoundation.nl/en/data/database/', keywords: 'cancer genomics tumour tumor oncology', access: 'Application needed.', sensitive: true, place: true },
  { id: 'ukbiobank', title: 'UK Biobank', summary: 'Large genomic and health record resource.', link: 'https://www.ukbiobank.ac.uk/', keywords: 'genomic genetics ehr cohort imaging', access: 'Approved application, fees apply.', sensitive: true, place: true },
  { id: 'openai-health', title: 'Public data for health (OpenAI Foundation)', summary: 'A list of public health data efforts. Check the scope of each.', link: 'https://openaifoundation.org/news/public-data-for-health', keywords: 'health public', place: true },
  { id: 'kaggle', title: 'Kaggle Datasets', summary: 'Community datasets on many subjects.', link: 'https://www.kaggle.com/datasets', keywords: '', access: 'Account needed to download.', place: true },
  { id: 'physionet', title: 'PhysioNet', summary: 'Physiological signals and clinical databases.', link: 'https://physionet.org/about/database/', keywords: 'ecg signals physiology clinical icu', access: 'Some databases need credentials.', place: true },
  { id: 'datagov', title: 'data.gov', summary: 'US government open data.', link: 'https://catalog.data.gov/dataset', keywords: 'government public census economy', place: true },
  { id: 'gdsearch', title: 'Google Dataset Search', summary: 'Searches dataset pages across the web.', link: 'https://datasetsearch.research.google.com/', keywords: '', place: true }
]

export const catalogResult = (e: CatalogEntry): FinderResult => ({
  key: e.ref ?? `curated:${e.id}`,
  source: e.ref ? (e.ref.split(':')[0] as FinderResult['source']) : 'curated',
  title: e.title,
  summary: e.summary,
  link: e.link,
  trust: e.place ? 'Place to look' : 'On the NeuroTabs list',
  topic: e.place ? 'Places to search' : topicOf(e.title, `${e.summary} ${e.keywords}`),
  licence: e.licence,
  sensitive: !!e.sensitive,
  access: e.ref ? 'download' : 'link',
  how: e.access
})
