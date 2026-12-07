import { createHash } from 'node:crypto';
import { IAIProvider } from './ai/ai.provider';
import { ClaudeProvider } from './ai/claude.provider';
import { JD_ALIGNMENT_SYSTEM_PROMPT, buildJdAlignmentUserPrompt } from './ai/jd.prompts';
import {
  JD_ANALYSIS_ALGORITHM_VERSION,
  JdScoreBreakdown,
  MAX_EXTRACTED_REQUIREMENTS,
  MAX_SUGGESTIONS,
  PersistedJdSuggestion,
  ProviderJdExtractionPayload,
  RequirementMatchBreakdown,
  StructuredJdRequirement,
  providerJdExtractionPayloadSchema,
} from '../schemas/jdAnalysis.schema';
import { ResumeData } from '../types/resume';
import { AppError } from '../middlewares/errorHandler';

// ============================================================================
// Canonical Snapshot Hashing
// ============================================================================

function canonicalizeValue(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (Array.isArray(val)) {
    return val.map(canonicalizeValue);
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      const v = obj[key];
      if (v !== undefined) {
        sorted[key] = canonicalizeValue(v);
      }
    }
    return sorted;
  }
  return val;
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

export function hashCanonicalSnapshot(snapshot: ResumeData): string {
  return createHash('sha256').update(canonicalJsonStringify(snapshot), 'utf8').digest('hex');
}

// ============================================================================
// Curated Synonym & Tech Registry + Token-Boundary Matching
// ============================================================================

/**
 * Curated canonical catalog of technologies & engineering terms.
 * Provider-invented synonyms are NEVER trusted blindly; only these server-audited equivalences apply.
 */
const CURATED_TECH_TERMS = [
  'C',
  'C++',
  'C#',
  'Go',
  'Python',
  'Java',
  'JavaScript',
  'TypeScript',
  'Rust',
  'SQL',
  'PostgreSQL',
  'MySQL',
  'SQLite',
  'Redis',
  'Kafka',
  'RabbitMQ',
  'Kubernetes',
  'Docker',
  'Terraform',
  'AWS',
  'GCP',
  'Azure',
  'React',
  'Vue',
  'Angular',
  'Node.js',
  'Next.js',
  'Express',
  'FastAPI',
  'Django',
  'Spring Boot',
  'GraphQL',
  'gRPC',
  'REST',
  'PyTorch',
  'TensorFlow',
  'CUDA',
  'Spark',
  'Ray',
  'Airflow',
  'Snowflake',
  'Microservices',
  'Distributed Systems',
  'Raft',
  'Paxos',
  'CI/CD',
  'GitHub Actions',
  'Prometheus',
  'Grafana',
  'Elasticsearch',
  'Linux',
  'WebSockets',
  'Tailwind CSS',
  'CSS',
  'HTML',
] as const;

const CURATED_EXACT_SYNONYMS: Record<string, string[]> = {
  go: ['golang'],
  golang: ['go'],
  kubernetes: ['k8s'],
  k8s: ['kubernetes'],
  postgresql: ['postgres', 'psql'],
  postgres: ['postgresql'],
  javascript: ['js', 'ecmascript'],
  js: ['javascript'],
  typescript: ['ts'],
  ts: ['typescript'],
  python: ['py'],
  'node.js': ['nodejs', 'node'],
  nodejs: ['node.js', 'node'],
  react: ['reactjs', 'react.js'],
  vue: ['vuejs', 'vue.js'],
  'c#': ['csharp'],
  'c++': ['cpp'],
  aws: ['amazon web services'],
  gcp: ['google cloud', 'google cloud platform'],
  'distributed systems': ['distributed architecture'],
  'ci/cd': ['continuous integration', 'continuous delivery'],
};

const CURATED_PARTIAL_RELATIONS: Record<string, string[]> = {
  sql: ['postgresql', 'mysql', 'sqlite', 'tsql', 'pl/sql'],
  cloud: ['aws', 'gcp', 'azure'],
  'container orchestration': ['kubernetes'],
  containers: ['docker', 'kubernetes'],
  nosql: ['redis', 'mongodb', 'dynamodb'],
  ml: ['pytorch', 'tensorflow'],
  'machine learning': ['pytorch', 'tensorflow'],
};

const CREDENTIAL_PATTERNS = [
  /\baws\s+certified\b/i,
  /\bcka\b/i,
  /\bckad\b/i,
  /\bcks\b/i,
  /\bpmp\b/i,
  /\bcissp\b/i,
  /\bph\.?d\.?\b/i,
  /\bdoctorate\b/i,
  /\bmaster'?s\b/i,
  /\bbachelor'?s\b/i,
  /\bm\.s\.\b/i,
  /\bb\.s\.\b/i,
  /\bm\.tech\b/i,
  /\bb\.tech\b/i,
  /\bmba\b/i,
];

const ACHIEVEMENT_PATTERNS = [
  /\bpublished\b/i,
  /\bpatent(?:ed|s)?\b/i,
  /\baward(?:ed|s)?\b/i,
  /\bpromoted\b/i,
  /\bfounded\b/i,
  /\bco-founded\b/i,
  /\bkeynote\b/i,
  /\bspeaker\b/i,
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normWhitespace(s: string): string {
  return s.trim().replace(/\s+/g, ' ');
}

function normLower(s: string): string {
  return normWhitespace(s).toLowerCase();
}

/**
 * Strict token-boundary match:
 * - "Java" never matches "JavaScript"
 * - "C" never matches "C++", "C#", "CI/CD", or "CSS"
 * - "Go" never matches "Google" or "MongoDB"
 */
export function hasTokenBoundaryMatch(haystack: string, needle: string): boolean {
  const cleanNeedle = normLower(needle);
  if (!cleanNeedle) return false;
  const cleanHaystack = normLower(haystack);
  if (!cleanHaystack) return false;

  const escaped = escapeRegex(cleanNeedle);

  if (cleanNeedle === 'c') {
    // Allow C standalone or "C/C++" (and sentence-ending "C."), disallow "C++", "C#", "CI/CD", "CSS"
    const cPattern = /(?:^|[^a-z0-9_+#.])c(?![a-z0-9_+#]|\.[a-z0-9])/i;
    return cPattern.test(cleanHaystack);
  }

  const pattern = new RegExp(
    `(?:^|[^a-z0-9_+#.])${escaped}(?![a-z0-9_+#]|\\.[a-z0-9])`,
    'i'
  );
  return pattern.test(cleanHaystack);
}

export function findCuratedTechMentions(text: string): string[] {
  const found: string[] = [];
  for (const tech of CURATED_TECH_TERMS) {
    const key = tech.toLowerCase();
    const candidates = [tech, ...(CURATED_EXACT_SYNONYMS[key] ?? [])];
    if (candidates.some((cand) => hasTokenBoundaryMatch(text, cand))) {
      found.push(tech);
    }
  }
  return found;
}

// ============================================================================
// Non-Overlapping Relevant Experience Duration Estimator
// ============================================================================

const MONTH_NAMES: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function parseDateToMonthIndex(
  rawDate: string | undefined,
  evaluatedAt: Date,
  isCurrentEnd: boolean
): number | null {
  if (isCurrentEnd) {
    return evaluatedAt.getUTCFullYear() * 12 + evaluatedAt.getUTCMonth();
  }
  if (!rawDate) return null;
  const trimmed = rawDate.trim();
  if (!trimmed) return null;
  if (/^(present|current|now|ongoing)$/i.test(trimmed)) {
    return evaluatedAt.getUTCFullYear() * 12 + evaluatedAt.getUTCMonth();
  }

  // YYYY-MM
  const ym = trimmed.match(/^(\d{4})[-/](\d{1,2})$/);
  if (ym) {
    const y = Number.parseInt(ym[1], 10);
    const m = Number.parseInt(ym[2], 10) - 1;
    if (y >= 1950 && y <= 2100 && m >= 0 && m <= 11) {
      return y * 12 + m;
    }
  }

  // YYYY
  const yOnly = trimmed.match(/^(\d{4})$/);
  if (yOnly) {
    const y = Number.parseInt(yOnly[1], 10);
    if (y >= 1950 && y <= 2100) {
      return y * 12;
    }
  }

  // Mon YYYY or Month YYYY
  const my = trimmed.match(/^([a-z]+)\.?\s+(\d{4})$/i);
  if (my) {
    const m = MONTH_NAMES[my[1].toLowerCase()];
    const y = Number.parseInt(my[2], 10);
    if (m !== undefined && y >= 1950 && y <= 2100) {
      return y * 12 + m;
    }
  }

  return null;
}

export function estimateRelevantExperienceYears(
  snapshot: ResumeData,
  terms: string[],
  evaluatedAt: Date,
  operator: 'SINGLE' | 'AND' | 'OR'
): {
  estimatedYears: number | null;
  relevantRoleCount: number;
  unparseableRelevantCount: number;
} {
  // General experience requirement if terms only describe generic years/experience
  const specificTerms = terms.filter(
    (t) =>
      !/^\d+\+?\s*(?:years?|yrs?)$/i.test(t) &&
      !/^(?:software\s+engineering|engineering|development|work\s+experience|experience)$/i.test(
        normLower(t)
      )
  );

  const relevantRoles = snapshot.experience.filter((exp) => {
    if (specificTerms.length === 0) return true;
    const roleText = [
      exp.position,
      exp.description ?? '',
      ...exp.highlights,
      ...exp.technologies,
    ].join(' ');
    const termMatches = (term: string) => {
      const candidates = [term, ...(CURATED_EXACT_SYNONYMS[normLower(term)] ?? [])];
      return candidates.some((c) => hasTokenBoundaryMatch(roleText, c));
    };
    if (operator === 'AND') {
      return specificTerms.every(termMatches);
    }
    return specificTerms.some(termMatches);
  });

  if (relevantRoles.length === 0) {
    return { estimatedYears: 0, relevantRoleCount: 0, unparseableRelevantCount: 0 };
  }

  const intervals: Array<[number, number]> = [];
  let unparseableCount = 0;

  for (const role of relevantRoles) {
    const start = parseDateToMonthIndex(role.startDate, evaluatedAt, false);
    let end = parseDateToMonthIndex(role.endDate, evaluatedAt, Boolean(role.isCurrent));
    if (start !== null && end === null && role.startDate && /^\d{4}$/.test(role.startDate.trim()) && !role.endDate) {
      // Single year without end date cannot safely imply duration
      end = null;
    }
    if (start === null || end === null || end < start) {
      unparseableCount += 1;
      continue;
    }
    // Inclusive month count (min 1 month)
    intervals.push([start, Math.max(start + 1, end)]);
  }

  if (intervals.length === 0) {
    return {
      estimatedYears: null,
      relevantRoleCount: relevantRoles.length,
      unparseableRelevantCount: unparseableCount,
    };
  }

  // Merge overlapping intervals so concurrent jobs are never double-counted
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const [s, e] of intervals) {
    if (merged.length === 0 || s > merged[merged.length - 1][1]) {
      merged.push([s, e]);
    } else {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
    }
  }

  const totalMonths = merged.reduce((sum, [s, e]) => sum + (e - s), 0);
  const roundedYears = Math.round((totalMonths / 12) * 10) / 10;

  return {
    estimatedYears: roundedYears,
    relevantRoleCount: relevantRoles.length,
    unparseableRelevantCount: unparseableCount,
  };
}

// ============================================================================
// Deterministic Scoring & Deduplication Engine
// ============================================================================

interface SnapshotCorpus {
  demonstratedEntries: Array<{ label: string; text: string }>;
  mentionedEntries: Array<{ label: string; text: string }>;
  credentialEntries: Array<{ label: string; text: string }>;
}

function buildSnapshotCorpus(snapshot: ResumeData): SnapshotCorpus {
  const demonstratedEntries: Array<{ label: string; text: string }> = [];
  const mentionedEntries: Array<{ label: string; text: string }> = [];
  const credentialEntries: Array<{ label: string; text: string }> = [];

  if (snapshot.summary) {
    mentionedEntries.push({ label: 'Summary', text: snapshot.summary });
  }
  if (snapshot.personalInfo.headline) {
    mentionedEntries.push({ label: 'Headline', text: snapshot.personalInfo.headline });
  }

  for (const exp of snapshot.experience) {
    const narrativeText = [exp.position, exp.description ?? '', ...exp.highlights].join(' ');
    if (narrativeText.trim()) {
      demonstratedEntries.push({
        label: `Experience (${exp.company} — ${exp.position})`,
        text: narrativeText,
      });
    }
    if (exp.technologies.length > 0) {
      mentionedEntries.push({
        label: `Experience Tech (${exp.company})`,
        text: exp.technologies.join(' '),
      });
    }
  }

  for (const proj of snapshot.projects) {
    const narrativeText = [proj.name, proj.tagline ?? '', proj.description ?? '', ...proj.highlights].join(' ');
    if (narrativeText.trim()) {
      demonstratedEntries.push({
        label: `Project (${proj.name})`,
        text: narrativeText,
      });
    }
    if (proj.technologies.length > 0) {
      mentionedEntries.push({
        label: `Project Tech (${proj.name})`,
        text: proj.technologies.join(' '),
      });
    }
  }

  for (const cat of snapshot.skillCategories) {
    const text = cat.skills.map((s) => s.name).join(' ');
    if (text.trim()) {
      mentionedEntries.push({ label: `Skills (${cat.category})`, text });
    }
  }

  for (const ed of snapshot.education) {
    const text = [ed.institution, ed.degree ?? '', ed.fieldOfStudy ?? '', ...(ed.coursework ?? [])].join(' ');
    if (text.trim()) {
      credentialEntries.push({ label: `Education (${ed.institution})`, text });
    }
  }

  for (const cert of snapshot.certifications) {
    const text = [cert.name, cert.issuer ?? ''].join(' ');
    if (text.trim()) {
      credentialEntries.push({ label: `Certification (${cert.name})`, text });
    }
  }

  return { demonstratedEntries, mentionedEntries, credentialEntries };
}

function evaluateSingleTerm(
  term: string,
  category: StructuredJdRequirement['category'],
  corpus: SnapshotCorpus
): {
  status: 'matched' | 'partial' | 'missing';
  strength: 'demonstrated' | 'mentioned_only' | 'not_found';
  credit: number;
  sources: string[];
} {
  const key = normLower(term);
  const exactSynonyms = [term, ...(CURATED_EXACT_SYNONYMS[key] ?? [])];
  const partialRelated = CURATED_PARTIAL_RELATIONS[key] ?? [];

  const demoSources = corpus.demonstratedEntries
    .filter((entry) => exactSynonyms.some((s) => hasTokenBoundaryMatch(entry.text, s)))
    .map((e) => e.label);

  const credSources = corpus.credentialEntries
    .filter((entry) => exactSynonyms.some((s) => hasTokenBoundaryMatch(entry.text, s)))
    .map((e) => e.label);

  const mentionSources = corpus.mentionedEntries
    .filter((entry) => exactSynonyms.some((s) => hasTokenBoundaryMatch(entry.text, s)))
    .map((e) => e.label);

  if (demoSources.length > 0) {
    return {
      status: 'matched',
      strength: 'demonstrated',
      credit: 1.0,
      sources: [...demoSources, ...credSources, ...mentionSources],
    };
  }

  if (category === 'qualification' && credSources.length > 0) {
    return {
      status: 'matched',
      strength: 'demonstrated',
      credit: 1.0,
      sources: credSources,
    };
  }

  if (mentionSources.length > 0 || credSources.length > 0) {
    return {
      status: 'partial',
      strength: 'mentioned_only',
      credit: 0.7,
      sources: [...credSources, ...mentionSources],
    };
  }

  // Check curated hierarchical/related partial terms
  const partialDemo = corpus.demonstratedEntries
    .filter((entry) => partialRelated.some((s) => hasTokenBoundaryMatch(entry.text, s)))
    .map((e) => e.label);
  const partialMention = corpus.mentionedEntries
    .filter((entry) => partialRelated.some((s) => hasTokenBoundaryMatch(entry.text, s)))
    .map((e) => e.label);

  if (partialDemo.length > 0) {
    return {
      status: 'partial',
      strength: 'demonstrated',
      credit: 0.5,
      sources: [...partialDemo, ...partialMention],
    };
  }
  if (partialMention.length > 0) {
    return {
      status: 'partial',
      strength: 'mentioned_only',
      credit: 0.4,
      sources: partialMention,
    };
  }

  return {
    status: 'missing',
    strength: 'not_found',
    credit: 0.0,
    sources: [],
  };
}

export function deduplicateRequirements(
  rawRequirements: StructuredJdRequirement[]
): StructuredJdRequirement[] {
  const map = new Map<string, StructuredJdRequirement>();
  for (const req of rawRequirements) {
    const key = `${req.kind}:${normLower(req.text)}:${req.terms.map(normLower).sort().join('|')}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        ...req,
        text: normWhitespace(req.text),
        terms: Array.from(new Set(req.terms.map(normWhitespace).filter(Boolean))),
      });
    } else if (existing.priority === 'preferred' && req.priority === 'required') {
      // Duplicate across preferred & required -> keep once at higher priority
      map.set(key, {
        ...existing,
        priority: 'required',
        minYears: existing.minYears ?? req.minYears,
      });
    }
  }
  return Array.from(map.values()).slice(0, MAX_EXTRACTED_REQUIREMENTS);
}

export function scoreRequirementsDeterministically(params: {
  requirements: StructuredJdRequirement[];
  snapshot: ResumeData;
  evaluatedAt: Date;
}): {
  requirements: StructuredJdRequirement[];
  matchingBreakdown: RequirementMatchBreakdown[];
  scoreBreakdown: JdScoreBreakdown;
  alignmentScore: number | null;
} {
  const deduped = deduplicateRequirements(params.requirements);
  const corpus = buildSnapshotCorpus(params.snapshot);

  const matchingBreakdown: RequirementMatchBreakdown[] = [];
  let weightedNumerator = 0;
  let weightedDenominator = 0;
  let requiredTotal = 0;
  let requiredMatched = 0;
  let requiredPartial = 0;
  let preferredTotal = 0;
  let preferredMatched = 0;
  let preferredPartial = 0;
  let demonstratedCount = 0;
  let mentionedOnlyCount = 0;

  for (const req of deduped) {
    const weight = req.priority === 'required' ? 2 : 1;
    if (req.priority === 'required') requiredTotal += 1;
    else preferredTotal += 1;

    const termResults = req.terms.map((t) => ({
      term: t,
      eval: evaluateSingleTerm(t, req.category, corpus),
    }));

    let status: RequirementMatchBreakdown['status'] = 'missing';
    let strength: RequirementMatchBreakdown['strength'] = 'not_found';
    let credit = 0;
    const matchedTerms: string[] = [];
    const missingTerms: string[] = [];
    const evidenceSet = new Set<string>();

    if (req.kind === 'negative') {
      const violated = termResults.filter((r) => r.eval.credit > 0);
      if (violated.length > 0) {
        status = 'missing';
        strength = 'negative_violated';
        credit = 0;
        for (const v of violated) {
          matchedTerms.push(v.term);
          v.eval.sources.forEach((s) => evidenceSet.add(s));
        }
      } else {
        status = 'matched';
        strength = 'negative_clear';
        credit = 1.0;
      }
    } else if (req.operator === 'OR') {
      let best = termResults[0];
      for (const tr of termResults) {
        if (tr.eval.credit > best.eval.credit) best = tr;
      }
      credit = best.eval.credit;
      status = best.eval.status;
      strength = best.eval.strength;
      for (const tr of termResults) {
        if (tr.eval.credit > 0) {
          matchedTerms.push(tr.term);
          tr.eval.sources.forEach((s) => evidenceSet.add(s));
        } else {
          missingTerms.push(tr.term);
        }
      }
    } else if (req.operator === 'AND') {
      const total = termResults.reduce((acc, tr) => acc + tr.eval.credit, 0);
      credit = termResults.length > 0 ? Math.round((total / termResults.length) * 100) / 100 : 0;
      for (const tr of termResults) {
        if (tr.eval.credit >= 0.7) {
          matchedTerms.push(tr.term);
          tr.eval.sources.forEach((s) => evidenceSet.add(s));
        } else if (tr.eval.credit > 0) {
          matchedTerms.push(tr.term);
          tr.eval.sources.forEach((s) => evidenceSet.add(s));
        } else {
          missingTerms.push(tr.term);
        }
      }
      if (termResults.every((tr) => tr.eval.strength === 'demonstrated' && tr.eval.credit === 1.0)) {
        status = 'matched';
        strength = 'demonstrated';
      } else if (credit > 0) {
        status = 'partial';
        strength = termResults.some((tr) => tr.eval.strength === 'demonstrated')
          ? 'demonstrated'
          : 'mentioned_only';
      } else {
        status = 'missing';
        strength = 'not_found';
      }
    } else {
      const single = termResults[0];
      credit = single.eval.credit;
      status = single.eval.status;
      strength = single.eval.strength;
      if (single.eval.credit > 0) {
        matchedTerms.push(single.term);
        single.eval.sources.forEach((s) => evidenceSet.add(s));
      } else {
        missingTerms.push(single.term);
      }
    }

    // Apply non-overlapping relevant experience duration constraint when minYears is present
    let estimatedRelevantExperienceYears: number | null = null;
    let durationNote: string | undefined;
    if (req.kind === 'positive' && typeof req.minYears === 'number' && req.minYears > 0) {
      const dur = estimateRelevantExperienceYears(
        params.snapshot,
        req.terms,
        params.evaluatedAt,
        req.operator
      );
      estimatedRelevantExperienceYears = dur.estimatedYears;
      if (dur.estimatedYears === null) {
        credit = Math.min(credit, 0.5);
        status = credit > 0 ? 'partial' : 'missing';
        durationNote =
          'Estimated relevant experience could not be calculated from employment dates (unverified duration).';
      } else if (dur.estimatedYears >= req.minYears) {
        durationNote = `Estimated ~${dur.estimatedYears} yrs in relevant non-overlapping roles (estimated relevant experience, not verified technology usage).`;
      } else if (dur.estimatedYears >= Math.max(0, req.minYears - 1)) {
        credit = Math.min(credit, 0.5);
        status = credit > 0 ? 'partial' : 'missing';
        durationNote = `Estimated ~${dur.estimatedYears} yrs in relevant roles vs ${req.minYears}+ yrs requested (estimated relevant experience, not verified technology usage).`;
      } else {
        credit = dur.estimatedYears > 0 ? Math.min(credit, 0.25) : 0;
        status = credit > 0 ? 'partial' : 'missing';
        if (credit === 0) strength = 'not_found';
        durationNote = `Estimated ~${dur.estimatedYears} yrs in relevant roles vs ${req.minYears}+ yrs requested (estimated relevant experience, not verified technology usage).`;
      }
    }

    if (req.priority === 'required') {
      if (status === 'matched') requiredMatched += 1;
      else if (status === 'partial') requiredPartial += 1;
    } else {
      if (status === 'matched') preferredMatched += 1;
      else if (status === 'partial') preferredPartial += 1;
    }

    if (strength === 'demonstrated') demonstratedCount += 1;
    else if (strength === 'mentioned_only') mentionedOnlyCount += 1;

    weightedNumerator += weight * credit;
    weightedDenominator += weight;

    matchingBreakdown.push({
      requirementId: req.id,
      text: req.text,
      priority: req.priority,
      kind: req.kind,
      operator: req.operator,
      category: req.category,
      weight,
      status,
      strength,
      credit,
      matchedTerms,
      missingTerms,
      evidenceSources: Array.from(evidenceSet),
      ...(req.minYears ? { estimatedRelevantExperienceYears, requiredYears: req.minYears, durationNote } : {}),
    });
  }

  const insufficientRequirements = deduped.length === 0 || weightedDenominator === 0;
  const alignmentScore = insufficientRequirements
    ? null
    : Math.max(0, Math.min(100, Math.round((100 * weightedNumerator) / weightedDenominator)));

  const scoreBreakdown: JdScoreBreakdown = {
    algorithmVersion: JD_ANALYSIS_ALGORITHM_VERSION,
    disclaimer:
      'Heuristic JD requirement alignment score comparing parsed JD items against resume evidence. It does not represent a commercial ATS pass rate or hiring probability.',
    insufficientRequirements,
    requiredWeight: 2,
    preferredWeight: 1,
    requiredTotal,
    requiredMatched,
    requiredPartial,
    preferredTotal,
    preferredMatched,
    preferredPartial,
    demonstratedCount,
    mentionedOnlyCount,
    weightedNumerator: Math.round(weightedNumerator * 100) / 100,
    weightedDenominator,
    overallScore: alignmentScore,
  };

  return {
    requirements: deduped,
    matchingBreakdown,
    scoreBreakdown,
    alignmentScore,
  };
}

// ============================================================================
// Grounding & Anti-Hallucination Suggestion Validator
// ============================================================================

function resolveTargetFieldOnSnapshot(
  snapshot: ResumeData,
  sectionKey: 'summary' | 'experience' | 'projects',
  entityId: string,
  fieldPath: string
): { valid: boolean; actualValue?: string | string[]; entityText?: string } {
  if (sectionKey === 'summary') {
    if (entityId !== 'summary' || fieldPath !== 'summary.text') {
      return { valid: false };
    }
    return {
      valid: true,
      actualValue: snapshot.summary,
      entityText: snapshot.summary,
    };
  }

  if (sectionKey === 'experience') {
    const exp = snapshot.experience.find((e) => e.id === entityId);
    if (!exp) return { valid: false };
    const entityText = [
      exp.company,
      exp.position,
      exp.description ?? '',
      ...exp.highlights,
      ...exp.technologies,
    ].join(' ');
    if (fieldPath === 'experience.description') {
      return { valid: true, actualValue: exp.description ?? '', entityText };
    }
    if (fieldPath === 'experience.highlights') {
      return { valid: true, actualValue: [...exp.highlights], entityText };
    }
    const idxMatch = fieldPath.match(/^experience\.highlights\[(\d+)\]$/);
    if (idxMatch) {
      const idx = Number.parseInt(idxMatch[1], 10);
      if (idx < 0 || idx >= exp.highlights.length) return { valid: false };
      return { valid: true, actualValue: exp.highlights[idx], entityText };
    }
    return { valid: false };
  }

  if (sectionKey === 'projects') {
    const proj = snapshot.projects.find((p) => p.id === entityId);
    if (!proj) return { valid: false };
    const entityText = [
      proj.name,
      proj.tagline ?? '',
      proj.description ?? '',
      ...proj.highlights,
      ...proj.technologies,
      ...proj.metrics,
    ].join(' ');
    if (fieldPath === 'projects.description') {
      return { valid: true, actualValue: proj.description ?? '', entityText };
    }
    if (fieldPath === 'projects.highlights') {
      return { valid: true, actualValue: [...proj.highlights], entityText };
    }
    const idxMatch = fieldPath.match(/^projects\.highlights\[(\d+)\]$/);
    if (idxMatch) {
      const idx = Number.parseInt(idxMatch[1], 10);
      if (idx < 0 || idx >= proj.highlights.length) return { valid: false };
      return { valid: true, actualValue: proj.highlights[idx], entityText };
    }
    return { valid: false };
  }

  return { valid: false };
}

function findEntityTextByRef(snapshot: ResumeData, sectionKey: string, entityId: string): string | null {
  switch (sectionKey) {
    case 'summary':
      return entityId === 'summary' ? snapshot.summary : null;
    case 'experience': {
      const item = snapshot.experience.find((e) => e.id === entityId);
      return item
        ? [item.company, item.position, item.description ?? '', ...item.highlights, ...item.technologies].join(' ')
        : null;
    }
    case 'projects': {
      const item = snapshot.projects.find((p) => p.id === entityId);
      return item
        ? [
            item.name,
            item.tagline ?? '',
            item.description ?? '',
            ...item.highlights,
            ...item.technologies,
            ...item.metrics,
          ].join(' ')
        : null;
    }
    case 'education': {
      const item = snapshot.education.find((ed) => ed.id === entityId);
      return item
        ? [item.institution, item.degree ?? '', item.fieldOfStudy ?? '', ...(item.coursework ?? [])].join(' ')
        : null;
    }
    case 'certifications': {
      const item = snapshot.certifications.find((c) => c.id === entityId);
      return item ? [item.name, item.issuer ?? ''].join(' ') : null;
    }
    case 'skills': {
      const item = snapshot.skillCategories.find((s) => s.id === entityId);
      return item ? [item.category, ...item.skills.map((k) => k.name)].join(' ') : null;
    }
    default:
      return null;
  }
}

function extractNumericAndDurationTokens(text: string): string[] {
  const tokens = new Set<string>();
  const metricMatches = text.match(/\$?\d+(?:[.,]\d+)?(?:\+|%|x|k|m|b|ms|s|gb|tb|rps|qps)?/gi) ?? [];
  for (const m of metricMatches) {
    tokens.add(m.toLowerCase());
  }
  const durationMatches = text.match(/\b\d+\s*\+?\s*(?:years?|yrs?|months?|mos?)\b/gi) ?? [];
  for (const d of durationMatches) {
    tokens.add(normLower(d));
  }
  return Array.from(tokens);
}

function extractMeaningfulKeywords(text: string): string[] {
  const stop = new Set([
    'with', 'that', 'this', 'from', 'into', 'across', 'using', 'built', 'worked', 'developed',
    'engineered', 'designed', 'systems', 'experience', 'summary', 'target', 'role', 'team',
  ]);
  return Array.from(
    new Set(
      normLower(text)
        .split(/[^a-z0-9_+#.]+/)
        .filter((w) => w.length >= 3 && !stop.has(w))
    )
  );
}

export function validateAndSanitizeSuggestions(
  rawSuggestions: ProviderJdExtractionPayload['suggestions'],
  snapshot: ResumeData
): PersistedJdSuggestion[] {
  const out: PersistedJdSuggestion[] = [];

  for (let idx = 0; idx < rawSuggestions.length && out.length < MAX_SUGGESTIONS; idx++) {
    const s = rawSuggestions[idx];
    const idSeed = `${s.kind}:${s.entityId ?? 'none'}:${s.fieldPath ?? 'none'}:${idx}`;
    const stableId = `sugg-${createHash('sha256').update(idSeed).digest('hex').slice(0, 10)}`;

    const isInfoKind =
      s.kind === 'missing_skill' ||
      s.kind === 'missing_qualification' ||
      s.kind === 'missing_experience';

    if (isInfoKind || !s.sectionKey || !s.entityId || !s.fieldPath || s.proposedValue === null || s.proposedValue === undefined) {
      out.push({
        id: stableId,
        applicability: 'informational_gap',
        kind: isInfoKind ? s.kind : 'missing_skill',
        sectionKey: null,
        entityId: null,
        fieldPath: null,
        expectedOriginalValue: null,
        proposedValue: null,
        supportingEvidence: s.supportingEvidence.filter((ev) => {
          const ent = findEntityTextByRef(snapshot, ev.sectionKey, ev.entityId);
          return ent !== null && normLower(ent).includes(normLower(ev.quote));
        }),
        rationale: s.rationale,
        addressedRequirements: s.addressedRequirements,
        groundingStatus: 'informational_only',
      });
      continue;
    }

    const rejectToInfo = (reason: string): void => {
      out.push({
        id: stableId,
        applicability: 'informational_gap',
        kind: 'missing_skill',
        sectionKey: null,
        entityId: null,
        fieldPath: null,
        expectedOriginalValue: null,
        proposedValue: null,
        supportingEvidence: [],
        rationale: `${s.rationale} [Blocked from direct edit: ${reason}]`,
        addressedRequirements: s.addressedRequirements,
        groundingStatus: 'rejected_to_informational',
        groundingNote: reason,
      });
    };

    // 1. Verify target entity & field exist and expectedOriginalValue matches snapshot verbatim
    const targetCheck = resolveTargetFieldOnSnapshot(snapshot, s.sectionKey, s.entityId, s.fieldPath);
    if (!targetCheck.valid || targetCheck.actualValue === undefined) {
      rejectToInfo('Target entity or fieldPath does not exist in evaluated snapshot.');
      continue;
    }

    if (Array.isArray(targetCheck.actualValue)) {
      if (
        !Array.isArray(s.expectedOriginalValue) ||
        !Array.isArray(s.proposedValue) ||
        JSON.stringify(targetCheck.actualValue) !== JSON.stringify(s.expectedOriginalValue)
      ) {
        rejectToInfo('expectedOriginalValue does not match current ordered bullets array.');
        continue;
      }
      // For reorder_bullets, proposedValue MUST be an exact permutation of expectedOriginalValue
      const expectedSorted = [...s.expectedOriginalValue].sort();
      const proposedSorted = [...s.proposedValue].sort();
      if (JSON.stringify(expectedSorted) !== JSON.stringify(proposedSorted)) {
        rejectToInfo('Bullet reordering introduced modified, added, or dropped bullet items.');
        continue;
      }
    } else {
      if (typeof s.expectedOriginalValue !== 'string' || typeof s.proposedValue !== 'string') {
        rejectToInfo('Expected string expectedOriginalValue and proposedValue for text field.');
        continue;
      }
      if (normWhitespace(targetCheck.actualValue) !== normWhitespace(s.expectedOriginalValue)) {
        rejectToInfo('expectedOriginalValue does not match evaluated snapshot field text.');
        continue;
      }
      if (normWhitespace(s.proposedValue).length === 0) {
        rejectToInfo('proposedValue cannot be blank.');
        continue;
      }
    }

    // 2. Verify supportingEvidence exists, quotes exist verbatim in cited entities, and evidence relates to the proposed change
    if (s.supportingEvidence.length === 0) {
      rejectToInfo('Missing supportingEvidence quotes.');
      continue;
    }
    const verifiedEvidence: typeof s.supportingEvidence = [];
    const evidenceTexts: string[] = [];
    let allQuotesValid = true;
    for (const ev of s.supportingEvidence) {
      const entityText = findEntityTextByRef(snapshot, ev.sectionKey, ev.entityId);
      if (!entityText || !normLower(entityText).includes(normLower(ev.quote))) {
        allQuotesValid = false;
        break;
      }
      verifiedEvidence.push(ev);
      evidenceTexts.push(ev.quote);
    }
    if (!allQuotesValid) {
      rejectToInfo('Cited supportingEvidence quote could not be verified verbatim in snapshot.');
      continue;
    }

    // 3. Factual grounding checks on string proposedValue (beyond expectedOriginalValue + supportingEvidence + target entity text)
    if (typeof s.proposedValue === 'string' && typeof s.expectedOriginalValue === 'string') {
      const baselineAllowedText = [
        s.expectedOriginalValue,
        targetCheck.entityText ?? '',
        ...evidenceTexts,
      ].join(' ');

      // 3a. Numbers, percentages, metrics & duration claims
      const origMetrics = new Set(extractNumericAndDurationTokens(baselineAllowedText));
      const newMetrics = extractNumericAndDurationTokens(s.proposedValue).filter(
        (m) => !origMetrics.has(m)
      );
      if (newMetrics.length > 0) {
        rejectToInfo(`Unsupported numeric, metric, or duration claim(s): ${newMetrics.join(', ')}`);
        continue;
      }

      // 3b. Curated technologies check (case-insensitive token boundaries!)
      const allowedTechs = new Set(findCuratedTechMentions(baselineAllowedText));
      const newTechs = findCuratedTechMentions(s.proposedValue).filter((t) => !allowedTechs.has(t));
      if (newTechs.length > 0) {
        rejectToInfo(`Unsupported technology addition(s): ${newTechs.join(', ')}`);
        continue;
      }

      // 3c. Credentials / degrees / certifications
      const badCredential = CREDENTIAL_PATTERNS.find(
        (rx) => rx.test(s.proposedValue as string) && !rx.test(baselineAllowedText)
      );
      if (badCredential) {
        rejectToInfo('Unsupported degree or credential claim introduced.');
        continue;
      }

      // 3d. Achievements / authority claims
      const badAchievement = ACHIEVEMENT_PATTERNS.find(
        (rx) => rx.test(s.proposedValue as string) && !rx.test(baselineAllowedText)
      );
      if (badAchievement) {
        rejectToInfo('Unsupported achievement or recognition claim introduced.');
        continue;
      }

      // 3e. Evidence must actually support the proposed change (non-trivial overlap with change delta or addressed reqs)
      const proposedKeywords = extractMeaningfulKeywords(s.proposedValue);
      const originalKwSet = new Set(extractMeaningfulKeywords(s.expectedOriginalValue));
      const evidenceKwSet = new Set(extractMeaningfulKeywords(evidenceTexts.join(' ')));
      const deltaKeywords = proposedKeywords.filter((k) => !originalKwSet.has(k));
      if (
        deltaKeywords.length > 0 &&
        !deltaKeywords.some((k) => evidenceKwSet.has(k)) &&
        !s.addressedRequirements.some((r) => hasTokenBoundaryMatch(evidenceTexts.join(' '), r))
      ) {
        rejectToInfo('Supporting evidence quote does not corroborate the newly introduced phrasing.');
        continue;
      }
    }

    out.push({
      id: stableId,
      applicability: 'applicable',
      kind: s.kind,
      sectionKey: s.sectionKey,
      entityId: s.entityId,
      fieldPath: s.fieldPath,
      expectedOriginalValue:
        typeof targetCheck.actualValue === 'string'
          ? targetCheck.actualValue
          : [...targetCheck.actualValue],
      proposedValue:
        typeof s.proposedValue === 'string' ? normWhitespace(s.proposedValue) : [...s.proposedValue],
      supportingEvidence: verifiedEvidence,
      rationale: s.rationale,
      addressedRequirements: s.addressedRequirements,
      groundingStatus: 'verified_quote',
    });
  }

  return out;
}

// ============================================================================
// Deterministic Fallback Extractor
// ============================================================================

export function extractDeterministicJdPayload(
  jdText: string,
  resumeSnapshot: ResumeData
): ProviderJdExtractionPayload {
  const lines = jdText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let currentPriority: 'required' | 'preferred' = 'required';
  const requirements: StructuredJdRequirement[] = [];
  const detectedTechs = new Set<string>();

  for (const line of lines) {
    if (/(?:preferred|nice to have|bonus|optional|plus)/i.test(line)) {
      currentPriority = 'preferred';
    } else if (/(?:required|requirements|minimum qualifications|must have|responsibilities)/i.test(line)) {
      currentPriority = 'required';
    }

    const techsInLine = findCuratedTechMentions(line);
    techsInLine.forEach((t) => detectedTechs.add(t));

    // Check explicit prohibited / negative clauses (exclude "no prior X required")
    const isNegative =
      /\b(?:must not|prohibited|disqualified if|cannot hold)\b/i.test(line) &&
      !/\bno\s+(?:prior\s+)?[a-z0-9+#.]+\s+(?:required|needed)\b/i.test(line);

    const yearMatch = line.match(/(\d+)\s*\+?\s*(?:years?|yrs?)/i);
    const minYears = yearMatch ? Number.parseInt(yearMatch[1], 10) : null;

    if (techsInLine.length >= 2 && /\b(?:or|\/)\b/i.test(line)) {
      requirements.push({
        id: `det-req-${requirements.length + 1}`,
        text: line.slice(0, 380),
        priority: currentPriority,
        kind: isNegative ? 'negative' : 'positive',
        operator: 'OR',
        terms: techsInLine.slice(0, 6),
        minYears,
        category: minYears ? 'experience_duration' : 'technical_skill',
      });
    } else if (techsInLine.length > 0) {
      for (const tech of techsInLine) {
        requirements.push({
          id: `det-req-${requirements.length + 1}`,
          text: minYears ? `${minYears}+ years ${tech}` : tech,
          priority: currentPriority,
          kind: isNegative ? 'negative' : 'positive',
          operator: 'SINGLE',
          terms: [tech],
          minYears,
          category: minYears ? 'experience_duration' : 'technical_skill',
        });
        if (requirements.length >= MAX_EXTRACTED_REQUIREMENTS) break;
      }
    } else if (minYears && /(?:experience|engineering|software|systems)/i.test(line)) {
      requirements.push({
        id: `det-req-${requirements.length + 1}`,
        text: `${minYears}+ years software engineering experience`,
        priority: currentPriority,
        kind: 'positive',
        operator: 'SINGLE',
        terms: ['experience'],
        minYears,
        category: 'experience_duration',
      });
    }

    if (requirements.length >= MAX_EXTRACTED_REQUIREMENTS) break;
  }

  const dedupedReqs = deduplicateRequirements(requirements);
  const suggestions: ProviderJdExtractionPayload['suggestions'] = [];

  // Grounded summary emphasis suggestion if a matched JD tech isn't yet mentioned in summary
  const allExpEvidence = resumeSnapshot.experience.flatMap((exp) =>
    findCuratedTechMentions([exp.description ?? '', ...exp.highlights, ...exp.technologies].join(' ')).map(
      (tech) => ({
        tech,
        entityId: exp.id,
        quote: exp.highlights[0] ?? exp.description ?? `${exp.position} at ${exp.company}`,
      })
    )
  );
  const jdLower = normLower(jdText);
  const matchedExpSignals = allExpEvidence.filter((ev) => hasTokenBoundaryMatch(jdLower, ev.tech));

  if (matchedExpSignals.length > 0 && resumeSnapshot.summary.trim().length > 0) {
    const firstHighlight = matchedExpSignals[0];
    if (!hasTokenBoundaryMatch(resumeSnapshot.summary, firstHighlight.tech)) {
      suggestions.push({
        kind: 'emphasis',
        sectionKey: 'summary',
        entityId: 'summary',
        fieldPath: 'summary.text',
        expectedOriginalValue: resumeSnapshot.summary,
        proposedValue: `${resumeSnapshot.summary.trim().replace(/\.$/, '')}, with verified ${firstHighlight.tech} experience.`,
        supportingEvidence: [
          {
            sectionKey: 'experience',
            entityId: firstHighlight.entityId,
            quote: firstHighlight.quote,
          },
        ],
        rationale: `Brings verified ${firstHighlight.tech} background from your experience up into the executive summary.`,
        addressedRequirements: [firstHighlight.tech],
      });
    }
  }

  // Informational gap items for any detected JD technology completely absent from snapshot
  const snapshotAllText = canonicalJsonStringify(resumeSnapshot);
  for (const req of dedupedReqs) {
    if (req.kind === 'negative') continue;
    const anyPresent = req.terms.some((t) => {
      const candidates = [t, ...(CURATED_EXACT_SYNONYMS[normLower(t)] ?? [])];
      return candidates.some((c) => hasTokenBoundaryMatch(snapshotAllText, c));
    });
    if (!anyPresent && suggestions.length < MAX_SUGGESTIONS) {
      suggestions.push({
        kind: 'missing_skill',
        sectionKey: null,
        entityId: null,
        fieldPath: null,
        expectedOriginalValue: null,
        proposedValue: null,
        supportingEvidence: [],
        rationale: `"${req.text}" was not found in the evaluated snapshot. Add concrete projects or experience only if truthful.`,
        addressedRequirements: req.terms,
      });
    }
  }

  return {
    requirements: dedupedReqs,
    keyTechnologies: Array.from(detectedTechs),
    experienceLevel: 'Unspecified',
    suggestions,
  };
}

// ============================================================================
// Service Orchestrator
// ============================================================================

export type FallbackReason =
  | 'api_key_missing'
  | 'provider_timeout'
  | 'provider_error'
  | 'invalid_provider_output';

export interface EvaluatedJdAlignmentResult {
  algorithmVersion: string;
  evaluatedAt: Date;
  evaluatedSnapshotHash: string;
  providerName: string;
  modelId: string;
  fallbackReason: FallbackReason | null;
  requirements: StructuredJdRequirement[];
  alignmentScore: number | null;
  scoreBreakdown: JdScoreBreakdown;
  matchingBreakdown: RequirementMatchBreakdown[];
  suggestions: PersistedJdSuggestion[];
}

export class JdAlignmentService {
  constructor(private readonly provider: IAIProvider = new ClaudeProvider()) {}

  private cleanJsonResponse(rawText: string): string {
    const trimmed = rawText.trim();
    const fenced = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
    return fenced && fenced[1] ? fenced[1].trim() : trimmed;
  }

  async evaluateAlignment(params: {
    company: string;
    jobTitle: string;
    jdText: string;
    snapshot: ResumeData;
    evaluatedAt?: Date;
  }): Promise<EvaluatedJdAlignmentResult> {
    const evaluatedAt = params.evaluatedAt ?? new Date();
    const evaluatedSnapshotHash = hashCanonicalSnapshot(params.snapshot);

    let extracted: ProviderJdExtractionPayload | null = null;
    let providerName = this.provider.providerName ?? 'claude';
    let modelId = this.provider.modelId ?? 'unknown';
    let fallbackReason: FallbackReason | null = null;

    const configured =
      typeof this.provider.isConfigured === 'function' ? this.provider.isConfigured() : true;

    if (!configured) {
      fallbackReason = 'api_key_missing';
    } else {
      try {
        const response = await this.provider.generateCompletion(
          JD_ALIGNMENT_SYSTEM_PROMPT,
          buildJdAlignmentUserPrompt({
            company: params.company,
            jobTitle: params.jobTitle,
            jdText: params.jdText,
            resumeSnapshot: params.snapshot,
          })
        );
        const rawJson = JSON.parse(this.cleanJsonResponse(response.rawContent));
        const parsed = providerJdExtractionPayloadSchema.safeParse(rawJson);
        if (!parsed.success) {
          fallbackReason = 'invalid_provider_output';
        } else {
          extracted = parsed.data;
        }
      } catch (err) {
        if (err instanceof AppError && err.code === 'AI_PROVIDER_UNCONFIGURED') {
          fallbackReason = 'api_key_missing';
        } else if (err instanceof AppError && err.code === 'AI_PROVIDER_TIMEOUT') {
          fallbackReason = 'provider_timeout';
        } else if (err instanceof AppError) {
          fallbackReason = 'provider_error';
        } else {
          // SyntaxError from JSON.parse or unexpected provider shape -> safe deterministic fallback
          fallbackReason = err instanceof SyntaxError ? 'invalid_provider_output' : 'provider_error';
        }
      }
    }

    if (!extracted) {
      providerName = 'deterministic';
      modelId = 'deterministic-fallback-v1';
      extracted = extractDeterministicJdPayload(params.jdText, params.snapshot);
    }

    const scored = scoreRequirementsDeterministically({
      requirements: extracted.requirements,
      snapshot: params.snapshot,
      evaluatedAt,
    });

    const sanitizedSuggestions = validateAndSanitizeSuggestions(
      extracted.suggestions,
      params.snapshot
    );

    return {
      algorithmVersion: JD_ANALYSIS_ALGORITHM_VERSION,
      evaluatedAt,
      evaluatedSnapshotHash,
      providerName,
      modelId,
      fallbackReason,
      requirements: scored.requirements,
      alignmentScore: scored.alignmentScore,
      scoreBreakdown: scored.scoreBreakdown,
      matchingBreakdown: scored.matchingBreakdown,
      suggestions: sanitizedSuggestions,
    };
  }
}
