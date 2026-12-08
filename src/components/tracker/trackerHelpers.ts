import type { ApiApplicationStatus } from '../../types/api';
import type { ResumeBranch, ResumeVersion } from '../../types/resume';

export const PIPELINE_STATUS_COLUMNS: {
  key: ApiApplicationStatus;
  label: string;
  shortLabel: string;
  badgeClass: string;
}[] = [
  {
    key: 'saved',
    label: '01. Saved',
    shortLabel: 'Saved',
    badgeClass: 'bg-[#F4F1EA] text-[#121212] border-[#121212]',
  },
  {
    key: 'applied',
    label: '02. Applied',
    shortLabel: 'Applied',
    badgeClass: 'bg-[#121212] text-[#F4F1EA] border-[#121212]',
  },
  {
    key: 'screening',
    label: '03. Screening',
    shortLabel: 'Screening',
    badgeClass: 'bg-[#EFF6FF] text-[#1E3A8A] border-[#1E3A8A]',
  },
  {
    key: 'online_assessment',
    label: '04. Assessment',
    shortLabel: 'Online Assessment',
    badgeClass: 'bg-[#F5F3FF] text-[#5B21B6] border-[#5B21B6]',
  },
  {
    key: 'interview',
    label: '05. Interview',
    shortLabel: 'Interview',
    badgeClass: 'bg-[#FFFBEB] text-[#92400E] border-[#92400E]',
  },
  {
    key: 'offer',
    label: '06. Offer',
    shortLabel: 'Offer',
    badgeClass: 'bg-[#ECFDF5] text-[#264634] border-[#264634]',
  },
  {
    key: 'accepted',
    label: '07. Accepted',
    shortLabel: 'Accepted',
    badgeClass: 'bg-[#264634] text-[#F4F1EA] border-[#264634]',
  },
  {
    key: 'rejected',
    label: '08. Rejected',
    shortLabel: 'Rejected',
    badgeClass: 'bg-[#FEF2F2] text-[#991B1B] border-[#991B1B]',
  },
  {
    key: 'withdrawn',
    label: '09. Withdrawn',
    shortLabel: 'Withdrawn',
    badgeClass: 'bg-[#EAE6DC] text-[#121212]/75 border-[#121212]/60',
  },
];

export const STATUS_META_MAP = new Map(PIPELINE_STATUS_COLUMNS.map((c) => [c.key, c]));

export function formatStatusLabel(status: ApiApplicationStatus): string {
  return STATUS_META_MAP.get(status)?.shortLabel ?? status;
}

export function getTodayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Computes commits reachable backward via parentVersionIds from `branch.headVersionId`,
 * matching server-side DAG ancestry rules rather than trusting `commit.branchId`.
 * When `branchId` is null/empty (Detached Commit), all resume commits are returned.
 */
export function getReachableCommitsForBranch(
  branchId: string | null | undefined,
  branches: ResumeBranch[],
  versions: ResumeVersion[]
): ResumeVersion[] {
  if (!branchId) {
    return versions;
  }
  const branch = branches.find((b) => b.id === branchId);
  if (!branch || !branch.headVersionId) {
    return [];
  }

  const byId = new Map(versions.map((v) => [v.id, v]));
  const reachable = new Set<string>();
  const queue: string[] = [branch.headVersionId];
  reachable.add(branch.headVersionId);

  while (queue.length > 0) {
    const curId = queue.shift()!;
    const node = byId.get(curId);
    if (!node) continue;
    for (const parentId of node.parentVersionIds) {
      if (!reachable.has(parentId)) {
        reachable.add(parentId);
        queue.push(parentId);
      }
    }
  }

  return versions.filter((v) => reachable.has(v.id));
}
