/**
 * Browser-safe labels for taxonomy slugs (no matching rules). Kept in sync with taxonomy.ts by a
 * unit test; import this from UI code instead of taxonomy.ts.
 */
export const TECH_LABELS: Readonly<Record<string, string>> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  python: 'Python',
  java: 'Java',
  kotlin: 'Kotlin',
  go: 'Go',
  rust: 'Rust',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  dotnet: '.NET',
  php: 'PHP',
  ruby: 'Ruby',
  swift: 'Swift',
  'objective-c': 'Objective-C',
  dart: 'Dart',
  scala: 'Scala',
  elixir: 'Elixir',
  r: 'R',
  sql: 'SQL',
  react: 'React',
  'react-native': 'React Native',
  nextjs: 'Next.js',
  vue: 'Vue',
  angular: 'Angular',
  svelte: 'Svelte',
  'html-css': 'HTML/CSS',
  nodejs: 'Node.js',
  django: 'Django',
  flask: 'Flask',
  fastapi: 'FastAPI',
  rails: 'Ruby on Rails',
  laravel: 'Laravel',
  spring: 'Spring',
  flutter: 'Flutter',
  unity: 'Unity',
  aws: 'AWS',
  gcp: 'Google Cloud',
  azure: 'Azure',
  docker: 'Docker',
  kubernetes: 'Kubernetes',
  terraform: 'Terraform',
  ansible: 'Ansible',
  linux: 'Linux',
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
  mongodb: 'MongoDB',
  redis: 'Redis',
  elasticsearch: 'Elasticsearch',
  kafka: 'Kafka',
  graphql: 'GraphQL',
  spark: 'Spark',
  airflow: 'Airflow',
  dbt: 'dbt',
  snowflake: 'Snowflake',
  databricks: 'Databricks',
  'power-bi': 'Power BI',
  tableau: 'Tableau',
  pytorch: 'PyTorch',
  tensorflow: 'TensorFlow',
  'machine-learning': 'Machine learning',
  llm: 'LLMs',
  salesforce: 'Salesforce',
  sap: 'SAP',
  shopify: 'Shopify',
  wordpress: 'WordPress',
  solidity: 'Solidity',
  selenium: 'Selenium',
};
export interface RoleInfo {
  label: string;
  plural: string;
  /** engineering: developer roles; adjacent: tech-adjacent; other: not a tech role. */
  kind: 'engineering' | 'adjacent' | 'other';
}
export const ROLE_INFO: Readonly<Record<string, RoleInfo>> = {
  'solutions-engineer': {
    label: 'Solutions engineer',
    plural: 'Solutions engineers',
    kind: 'adjacent',
  },
  'sales-marketing': {
    label: 'Sales & marketing',
    plural: 'Sales & marketing roles',
    kind: 'other',
  },
  'customer-support': {
    label: 'Customer support & success',
    plural: 'Customer support roles',
    kind: 'other',
  },
  'engineering-manager': {
    label: 'Engineering manager',
    plural: 'Engineering managers',
    kind: 'engineering',
  },
  'ai-data': {
    label: 'AI training & data annotation',
    plural: 'AI trainers & annotators',
    kind: 'adjacent',
  },
  product: {
    label: 'Product & project manager',
    plural: 'Product & project managers',
    kind: 'adjacent',
  },
  designer: { label: 'Designer', plural: 'Designers', kind: 'adjacent' },
  devrel: {
    label: 'DevRel & technical writer',
    plural: 'DevRel & technical writers',
    kind: 'adjacent',
  },
  'tech-support': {
    label: 'Technical support',
    plural: 'Technical support specialists',
    kind: 'adjacent',
  },
  security: { label: 'Security engineer', plural: 'Security engineers', kind: 'engineering' },
  'ml-research': {
    label: 'AI / ML researcher',
    plural: 'AI / ML researchers',
    kind: 'engineering',
  },
  'ml-engineer': { label: 'ML / AI engineer', plural: 'ML / AI engineers', kind: 'engineering' },
  'data-engineer': { label: 'Data engineer', plural: 'Data engineers', kind: 'engineering' },
  'data-scientist': { label: 'Data scientist', plural: 'Data scientists', kind: 'engineering' },
  'data-analyst': { label: 'Data analyst', plural: 'Data analysts', kind: 'engineering' },
  database: {
    label: 'Database engineer / DBA',
    plural: 'Database engineers & DBAs',
    kind: 'engineering',
  },
  sre: {
    label: 'Site reliability engineer',
    plural: 'Site reliability engineers',
    kind: 'engineering',
  },
  devops: { label: 'DevOps engineer', plural: 'DevOps engineers', kind: 'engineering' },
  platform: { label: 'Platform engineer', plural: 'Platform engineers', kind: 'engineering' },
  qa: { label: 'QA & test engineer', plural: 'QA & test engineers', kind: 'engineering' },
  architect: { label: 'Software architect', plural: 'Software architects', kind: 'engineering' },
  'erp-crm': { label: 'ERP & CRM developer', plural: 'ERP & CRM developers', kind: 'engineering' },
  embedded: {
    label: 'Embedded & hardware engineer',
    plural: 'Embedded & hardware engineers',
    kind: 'engineering',
  },
  game: { label: 'Game developer', plural: 'Game developers', kind: 'engineering' },
  blockchain: { label: 'Blockchain engineer', plural: 'Blockchain engineers', kind: 'engineering' },
  ios: { label: 'iOS engineer', plural: 'iOS engineers', kind: 'engineering' },
  android: { label: 'Android engineer', plural: 'Android engineers', kind: 'engineering' },
  mobile: { label: 'Mobile engineer', plural: 'Mobile engineers', kind: 'engineering' },
  'full-stack': {
    label: 'Full-stack engineer',
    plural: 'Full-stack engineers',
    kind: 'engineering',
  },
  frontend: { label: 'Frontend engineer', plural: 'Frontend engineers', kind: 'engineering' },
  backend: { label: 'Backend engineer', plural: 'Backend engineers', kind: 'engineering' },
  'other-engineering': {
    label: 'Other engineering',
    plural: 'Other engineering roles',
    kind: 'other',
  },
  'software-engineer': {
    label: 'Software engineer',
    plural: 'Software engineers',
    kind: 'engineering',
  },
  business: {
    label: 'Business & operations',
    plural: 'Business & operations roles',
    kind: 'other',
  },
};
export function techLabel(slug: string): string {
  return Object.hasOwn(TECH_LABELS, slug) ? TECH_LABELS[slug] : slug;
}
/**
 * Lower-case alternative spellings of technologies (from taxonomy.ts aliases, minus slugs and
 * labels). Used to resolve what a visitor types ("golang", "k8s") to a skill slug.
 */
export const TECH_ALIASES: Readonly<Record<string, string>> = {
  ecmascript: 'javascript',
  es6: 'javascript',
  'vanilla js': 'javascript',
  python3: 'python',
  golang: 'go',
  cplusplus: 'cpp',
  'c plus plus': 'cpp',
  'c sharp': 'csharp',
  'asp.net': 'dotnet',
  '.net core': 'dotnet',
  'asp.net core': 'dotnet',
  swiftui: 'swift',
  'objective c': 'objective-c',
  objc: 'objective-c',
  'phoenix framework': 'elixir',
  't-sql': 'sql',
  'pl/sql': 'sql',
  tsql: 'sql',
  'react.js': 'react',
  reactjs: 'react',
  'react js': 'react',
  'vue.js': 'vue',
  vuejs: 'vue',
  'vue 3': 'vue',
  nuxt: 'vue',
  'nuxt.js': 'vue',
  angularjs: 'angular',
  'angular.js': 'angular',
  sveltekit: 'svelte',
  html: 'html-css',
  html5: 'html-css',
  css: 'html-css',
  css3: 'html-css',
  sass: 'html-css',
  scss: 'html-css',
  tailwind: 'html-css',
  tailwindcss: 'html-css',
  'tailwind css': 'html-css',
  'node js': 'nodejs',
  ror: 'rails',
  'spring boot': 'spring',
  springboot: 'spring',
  'spring framework': 'spring',
  'spring cloud': 'spring',
  unity3d: 'unity',
  'amazon web services': 'aws',
  'google cloud platform': 'gcp',
  k8s: 'kubernetes',
  eks: 'kubernetes',
  gke: 'kubernetes',
  aks: 'kubernetes',
  postgres: 'postgresql',
  mongo: 'mongodb',
  opensearch: 'elasticsearch',
  'apache spark': 'spark',
  pyspark: 'spark',
  'spark sql': 'spark',
  'apache airflow': 'airflow',
  powerbi: 'power-bi',
  'deep learning': 'machine-learning',
  'ml engineering': 'machine-learning',
  'large language model': 'llm',
  'large language models': 'llm',
  'generative ai': 'llm',
  genai: 'llm',
  'gen ai': 'llm',
  rag: 'llm',
  sfdc: 'salesforce',
  abap: 'sap',
  's/4hana': 'sap',
  s4hana: 'sap',
};
let techTerms: Map<string, string> | undefined;
/** Technology slug for a visitor-typed term (slug, label or alias, any case); undefined if unknown. */
export function resolveTech(term: string): string | undefined {
  if (!techTerms) {
    techTerms = new Map(Object.entries(TECH_ALIASES));
    for (const [slug, label] of Object.entries(TECH_LABELS)) {
      techTerms.set(slug, slug);
      techTerms.set(label.toLowerCase(), slug);
    }
  }
  return techTerms.get(term.trim().toLowerCase().replace(/\s+/g, ' '));
}
export function roleLabel(slug: string): string {
  return Object.hasOwn(ROLE_INFO, slug) ? ROLE_INFO[slug].label : slug;
}
/** Developer roles (the DevJobs brand); tech-adjacent and other roles return false. */
export function isEngineeringRole(slug: string | undefined): boolean {
  return Boolean(slug && Object.hasOwn(ROLE_INFO, slug) && ROLE_INFO[slug].kind === 'engineering');
}
