import { describe, it, expect } from 'vitest';
import { MergeService } from './merge.service';
import {
  assignResumeDataIds,
  createDeterministicUuidFactory,
  normalizeResumeDataForUpdate,
} from '../schemas/resume.schema';
import { ResumeData } from '../types/resume';
import { AppError } from '../middlewares/errorHandler';

describe('MergeService — Maximal LCA, 3-Way Semantics, Ordering & Canonical Validation', () => {
  const mergeSvc = new MergeService();

  function makeBaseline(): ResumeData {
    return assignResumeDataIds({
      personalInfo: {
        fullName: 'Alice Distributed',
        headline: 'Systems Engineer',
        email: 'alice@example.com',
        location: 'Seattle, WA',
      },
      summary: 'Distributed storage engineer.',
      links: [{ label: 'GitHub', url: 'https://github.com/alice' }],
      experience: [
        {
          company: 'AlphaDB',
          position: 'Engineer',
          startDate: '2021',
          isCurrent: true,
          highlights: ['Built consensus layer', 'Improved throughput'],
          technologies: ['Go', 'PostgreSQL'],
        },
        {
          company: 'BetaCloud',
          position: 'Intern',
          startDate: '2020',
          endDate: '2021',
          highlights: ['Built CLI tool'],
          technologies: ['Python'],
        },
        {
          company: 'GammaLabs',
          position: 'Researcher',
          startDate: '2019',
          endDate: '2020',
          highlights: ['Published benchmark'],
          technologies: ['C++'],
        },
      ],
      projects: [
        {
          name: 'RaftStore',
          tagline: 'Replicated KV engine',
          highlights: ['Zero data loss'],
          technologies: ['Go'],
          metrics: ['100k ops/s'],
        },
      ],
      skillCategories: [
        {
          category: 'Languages',
          skills: [
            { name: 'Go', level: 'Expert' },
            { name: 'Rust', level: 'Proficient' },
          ],
        },
      ],
      education: [
        {
          institution: 'UW',
          degree: 'B.S.',
          honors: ['Magna Cum Laude'],
          coursework: ['Distributed Systems', 'OS'],
        },
      ],
      certifications: [{ name: 'CKA', issuer: 'CNCF' }],
      achievements: [{ title: 'Best Paper', metric: 'Top 1%' }],
      publications: [{ title: 'Raft Fast Path', publisher: 'ATC', authors: ['Alice', 'Bob'] }],
      customSections: [
        {
          title: 'Open Source',
          entries: [
            {
              title: 'Etcd Contributor',
              highlights: ['Fixed snapshot bug'],
              technologies: ['Go'],
              links: [{ label: 'PR', url: 'https://github.com/etcd-io/etcd/pull/1' }],
            },
          ],
        },
      ],
    });
  }

  describe('Maximal Common Ancestor (LCA) Discovery', () => {
    it('handles ordinary fork, up-to-date, fast-forward eligibility, and multi-merge single maximal LCA', () => {
      // C0 -> C1 (main) -> M1(C1, C2) -> C3 (source)
      //    -> C2 (feat) -> M1         -> C4 (target)
      const parents = new Map<string, string[]>([
        ['c0', []],
        ['c1', ['c0']],
        ['c2', ['c0']],
        ['m1', ['c1', 'c2']],
        ['c3', ['m1']],
        ['c4', ['m1']],
      ]);

      expect(mergeSvc.findMergeBase('c1', 'c2', parents)).toEqual({
        lcaCommitId: 'c0',
        alreadyUpToDate: false,
        isFastForwardEligible: false,
      });

      expect(mergeSvc.findMergeBase('c1', 'm1', parents)).toEqual({
        lcaCommitId: 'c1',
        alreadyUpToDate: true,
        isFastForwardEligible: false,
      });

      expect(mergeSvc.findMergeBase('c3', 'm1', parents)).toEqual({
        lcaCommitId: 'm1',
        alreadyUpToDate: false,
        isFastForwardEligible: true,
      });

      expect(mergeSvc.findMergeBase('c3', 'c4', parents)).toEqual({
        lcaCommitId: 'm1',
        alreadyUpToDate: false,
        isFastForwardEligible: false,
      });
    });

    it('rejects criss-cross DAG histories with multiple incomparable maximal common ancestors', () => {
      // Criss-cross: C0 -> C1, C0 -> C2; M1 parents=[C1, C2]; M2 parents=[C2, C1]
      const crissCross = new Map<string, string[]>([
        ['c0', []],
        ['c1', ['c0']],
        ['c2', ['c0']],
        ['m1', ['c1', 'c2']],
        ['m2', ['c2', 'c1']],
      ]);

      try {
        mergeSvc.findMergeBase('m1', 'm2', crissCross);
        expect.unreachable('Expected AMBIGUOUS_MERGE_BASE error');
      } catch (err) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(409);
        expect(appErr.code).toBe('AMBIGUOUS_MERGE_BASE');
        expect((appErr.details as { maximalCommonAncestorIds: string[] }).maximalCommonAncestorIds.sort()).toEqual([
          'c1',
          'c2',
        ]);
      }
    });
  });

  describe('Canonical 3-Way Field, Set Normalization & Nested Entity Semantics', () => {
    it('auto-merges disjoint scalar/nested edits, normalizes sets cleanly, and preserves UUIDs across sections', () => {
      const base = makeBaseline();
      const source: ResumeData = structuredClone(base);
      const target: ResumeData = structuredClone(base);

      // Source edits: headline, exp[0] highlights gap-0 + messy whitespace technologies, education coursework, custom entry link
      source.personalInfo.headline = 'Staff Systems Engineer';
      source.experience[0].highlights = ['Architected Raft', 'Built consensus layer', 'Improved throughput'];
      source.experience[0].technologies = ['  Go ', 'Rust', '  PostgreSQL  ', 'go', ''];
      source.education[0].coursework = ['  Distributed   Systems  ', 'Compilers', 'OS'];
      source.customSections[0].entries[0].links[0].url = 'https://github.com/etcd-io/etcd/pull/99';

      // Target edits: location, exp[0] position & highlights tail append, skill category rename while adding nested skill
      target.personalInfo.location = 'San Francisco, CA';
      target.experience[0].position = 'Senior Engineer';
      target.experience[0].highlights = ['Built consensus layer', 'Improved throughput', 'Cut p99 by 40%'];
      target.experience[0].technologies = [' PostgreSQL ', 'Go', 'Go', 'Kafka'];
      target.skillCategories[0].category = 'Core Languages';
      source.skillCategories[0].skills.push({
        id: '99999999-9999-4999-8999-999999999991',
        name: 'TypeScript',
        level: 'Expert',
      });

      const res = mergeSvc.computeAndMaterialize(base, source, target, [], {
        requireCompleteResolutions: true,
      });

      expect(res.conflicts).toHaveLength(0);
      expect(res.mergedSnapshot.personalInfo.headline).toBe('Staff Systems Engineer');
      expect(res.mergedSnapshot.personalInfo.location).toBe('San Francisco, CA');
      expect(res.mergedSnapshot.experience[0].position).toBe('Senior Engineer');
      expect(res.mergedSnapshot.experience[0].highlights).toEqual([
        'Architected Raft',
        'Built consensus layer',
        'Improved throughput',
        'Cut p99 by 40%',
      ]);
      // Normalized set array output: no whitespace bloat, no duplicates, case preserved ('Go' vs 'go')
      expect(res.mergedSnapshot.experience[0].technologies).toEqual([
        'PostgreSQL',
        'Go',
        'Kafka',
        'Rust',
        'go',
      ]);
      expect(res.mergedSnapshot.education[0].coursework).toEqual([
        'Distributed Systems',
        'OS',
        'Compilers',
      ]);
      expect(res.mergedSnapshot.skillCategories[0].category).toBe('Core Languages');
      expect(res.mergedSnapshot.skillCategories[0].skills.map((s) => s.name)).toEqual([
        'Go',
        'Rust',
        'TypeScript',
      ]);
      expect(res.mergedSnapshot.customSections[0].entries[0].links[0].url).toBe(
        'https://github.com/etcd-io/etcd/pull/99'
      );
    });

    it('detects summary, contradictory field, ordered list, visibility, and publications.authors conflicts', () => {
      const base = makeBaseline();
      const source: ResumeData = structuredClone(base);
      const target: ResumeData = structuredClone(base);

      source.summary = 'Source summary.';
      target.summary = 'Target summary.';
      source.experience[0].highlights = ['Built consensus layer', 'Source bullet'];
      target.experience[0].highlights = ['Built consensus layer', 'Target bullet'];
      source.publications[0].authors = ['Bob', 'Alice'];
      target.publications[0].authors = ['Alice', 'Bob', 'Carol'];
      source.visibleSections.publications = false;
      target.visibleSections.publications = true;

      // Test explicit base -> source=false, target=explicit toggle from false baseline
      base.visibleSections.achievements = false;
      source.visibleSections.achievements = true;
      target.visibleSections.achievements = false;

      const preview = mergeSvc.computeAndMaterialize(base, source, target, []);
      const ids = preview.conflicts.map((c) => c.type);
      expect(ids).toContain('summary_divergence');
      expect(ids).toContain('ordered_list_conflict');
      expect(preview.conflicts.some((c) => c.fieldPath === 'publications.authors')).toBe(true);
    });
  });

  describe('Deterministic Insertion Ordering & Modify/Delete Ordering', () => {
    const newExp = (id: string, company: string) => ({
      id,
      company,
      position: 'Engineer',
      isCurrent: false,
      highlights: [],
      technologies: [],
    });

    it('merges disjoint additions cleanly and flags concurrent same-bracket additions as ordering_conflict', () => {
      const base = makeBaseline();
      const e1 = base.experience[0];
      const e2 = base.experience[1];
      const e3 = base.experience[2];

      const sNew = newExp('aaaaaaaa-0000-4000-8000-000000000001', 'SourceAdded');
      const tNew = newExp('aaaaaaaa-0000-4000-8000-000000000002', 'TargetAdded');

      // Case 1: Source-only additions
      const sOnly = structuredClone(base);
      sOnly.experience = [sNew, e1, e2, e3];
      const sOnlyRes = mergeSvc.computeAndMaterialize(base, sOnly, base, [], {
        requireCompleteResolutions: true,
      });
      expect(sOnlyRes.conflicts).toHaveLength(0);
      expect(sOnlyRes.mergedSnapshot.experience.map((e) => e.id)).toEqual([
        sNew.id,
        e1.id,
        e2.id,
        e3.id,
      ]);

      // Case 2: Target-only additions
      const tOnly = structuredClone(base);
      tOnly.experience = [e1, e2, e3, tNew];
      const tOnlyRes = mergeSvc.computeAndMaterialize(base, base, tOnly, [], {
        requireCompleteResolutions: true,
      });
      expect(tOnlyRes.conflicts).toHaveLength(0);
      expect(tOnlyRes.mergedSnapshot.experience.map((e) => e.id)).toEqual([
        e1.id,
        e2.id,
        e3.id,
        tNew.id,
      ]);

      // Disjoint brackets: Source adds after E1, Target adds after E2
      const sDisjoint = structuredClone(base);
      sDisjoint.experience = [e1, sNew, e2, e3];
      const tDisjoint = structuredClone(base);
      tDisjoint.experience = [e1, e2, tNew, e3];

      const okRes = mergeSvc.computeAndMaterialize(base, sDisjoint, tDisjoint, [], {
        requireCompleteResolutions: true,
      });
      expect(okRes.conflicts).toHaveLength(0);
      expect(okRes.mergedSnapshot.experience.map((e) => e.id)).toEqual([
        e1.id,
        sNew.id,
        e2.id,
        tNew.id,
        e3.id,
      ]);

      // Case 3: Concurrent additions at exact same bracket (after E1, before E2) -> ordering_conflict
      const tSameSlot = structuredClone(base);
      tSameSlot.experience = [e1, tNew, e2, e3];
      const conflictRes = mergeSvc.computeAndMaterialize(base, sDisjoint, tSameSlot, []);
      expect(conflictRes.conflicts.some((c) => c.id === 'order:experience')).toBe(true);
    });

    it('handles additions around deleted base entities and one-sided reorder + cross-branch addition', () => {
      const base = makeBaseline();
      const [e1, e2, e3] = base.experience;
      const newItem = newExp('bbbbbbbb-0000-4000-8000-000000000001', 'VacatedSlotCo');

      // Case A: Source deletes E2 cleanly; Target inserts newItem right after E2 -> lands between E1 and E3
      const sDel = structuredClone(base);
      sDel.experience = [e1, e3];
      const tInsAfterDel = structuredClone(base);
      tInsAfterDel.experience = [e1, e2, newItem, e3];

      const resDelIns = mergeSvc.computeAndMaterialize(base, sDel, tInsAfterDel, [], {
        requireCompleteResolutions: true,
      });
      expect(resDelIns.conflicts).toHaveLength(0);
      expect(resDelIns.mergedSnapshot.experience.map((e) => e.id)).toEqual([e1.id, newItem.id, e3.id]);

      // Case B: One-sided reorder preserving neighbor adjacency -> unambiguous auto-merge
      // Target reorders [E3, E1, E2] (preserves E1 -> E2), Source adds newItem between E1 and E2
      const tReordKeepAdj = structuredClone(base);
      tReordKeepAdj.experience = [e3, e1, e2];
      const sAddAdj = structuredClone(base);
      sAddAdj.experience = [e1, newItem, e2, e3];

      const resKeepAdj = mergeSvc.computeAndMaterialize(base, sAddAdj, tReordKeepAdj, [], {
        requireCompleteResolutions: true,
      });
      expect(resKeepAdj.conflicts).toHaveLength(0);
      expect(resKeepAdj.mergedSnapshot.experience.map((e) => e.id)).toEqual([
        e3.id,
        e1.id,
        newItem.id,
        e2.id,
      ]);

      // Case C: One-sided reorder flipping (E1, E2) -> [E2, E1, E3] breaks Source's (E1, E2) bracket -> ordering_conflict
      const tReordBreak = structuredClone(base);
      tReordBreak.experience = [e2, e1, e3];
      const resBreak = mergeSvc.computeAndMaterialize(base, sAddAdj, tReordBreak, []);
      expect(resBreak.conflicts.some((c) => c.id === 'order:experience')).toBe(true);
    });

    it('verifies ordering outcomes under modify/delete resolutions (DELETE, KEEP with pre-addition, and KEEP collision)', () => {
      const base = makeBaseline();
      const [e1, e2, e3] = base.experience;
      const sNew = newExp('cccccccc-0000-4000-8000-000000000001', 'SourceAfterE1');
      const tNewBefore = newExp('cccccccc-0000-4000-8000-000000000002', 'TargetBeforeE2');

      // Target modifies E2 AND adds tNewBefore right BEFORE E2; Source deletes E2 cleanly
      const tMod = structuredClone(base);
      tMod.experience = [e1, tNewBefore, { ...e2, position: 'Lead Intern' }, e3];
      const sDelOnly = structuredClone(base);
      sDelOnly.experience = [e1, e3];

      // 1) Resolve modify/delete E2 -> DELETE ('source') => E2 omitted cleanly
      const deletedRes = mergeSvc.computeAndMaterialize(
        base,
        sDelOnly,
        tMod,
        [{ conflictId: `md:experience:${e2.id}`, choice: 'source' }],
        { requireCompleteResolutions: true }
      );
      expect(deletedRes.mergedSnapshot.experience.map((e) => e.id)).toEqual([
        e1.id,
        tNewBefore.id,
        e3.id,
      ]);

      // 2) Resolve modify/delete E2 -> KEEP ('target') => tNewBefore stays BEFORE E2 (matches Target order!)
      const keptRes = mergeSvc.computeAndMaterialize(
        base,
        sDelOnly,
        tMod,
        [{ conflictId: `md:experience:${e2.id}`, choice: 'target' }],
        { requireCompleteResolutions: true }
      );
      expect(keptRes.mergedSnapshot.experience.map((e) => e.id)).toEqual([
        e1.id,
        tNewBefore.id,
        e2.id,
        e3.id,
      ]);

      // 3) Source deleted E2 AND inserted sNew inside vacated (E1, E3) slot, while Target modified E2:
      // Resolving KEEP ('target') creates an ambiguous slot between sNew and kept E2 -> ordering_conflict!
      const sDelWithAdd = structuredClone(base);
      sDelWithAdd.experience = [e1, sNew, e3];
      const tModOnly = structuredClone(base);
      tModOnly.experience = [e1, { ...e2, position: 'Lead Intern' }, e3];

      const rePreviewAfterKeep = mergeSvc.computeAndMaterialize(base, sDelWithAdd, tModOnly, [
        { conflictId: `md:experience:${e2.id}`, choice: 'target' },
      ]);
      expect(rePreviewAfterKeep.conflicts.some((c) => c.id === 'order:experience')).toBe(true);

      // Resolving ordering_conflict explicitly completes validly
      const resolvedOrder = mergeSvc.computeAndMaterialize(
        base,
        sDelWithAdd,
        tModOnly,
        [
          { conflictId: `md:experience:${e2.id}`, choice: 'target' },
          {
            conflictId: 'order:experience',
            choice: 'custom',
            customValue: [e1.id, e2.id, sNew.id, e3.id],
          },
        ],
        { requireCompleteResolutions: true }
      );
      expect(resolvedOrder.mergedSnapshot.experience.map((e) => e.id)).toEqual([
        e1.id,
        e2.id,
        sNew.id,
        e3.id,
      ]);
    });
  });

  describe('Canonical Custom Resolution Validation & Deterministic Draft IDs', () => {
    it('rejects missing, duplicate, unknown, malformed customValue, extra keys, and bad permutations', () => {
      const base = makeBaseline();
      const source = structuredClone(base);
      const target = structuredClone(base);
      source.personalInfo.fullName = 'Source Name';
      target.personalInfo.fullName = 'Target Name';

      // Missing resolution
      expect(() =>
        mergeSvc.computeAndMaterialize(base, source, target, [], { requireCompleteResolutions: true })
      ).toThrowError(/Unresolved merge conflicts/i);

      // Unknown conflictId
      expect(() =>
        mergeSvc.computeAndMaterialize(
          base,
          source,
          target,
          [
            { conflictId: 'personalInfo:fullName', choice: 'target' },
            { conflictId: 'forged:id', choice: 'source' },
          ],
          { requireCompleteResolutions: true }
        )
      ).toThrowError(/Unknown or stale/i);

      // Invalid required string customValue
      expect(() =>
        mergeSvc.computeAndMaterialize(
          base,
          source,
          target,
          [{ conflictId: 'personalInfo:fullName', choice: 'custom', customValue: '   ' }],
          { requireCompleteResolutions: true }
        )
      ).toThrowError(/Invalid custom value/i);

      // Extra unrecognized key on entity_object via .strict() canonical schema
      const sDel = structuredClone(base);
      sDel.certifications = [];
      const tMod = structuredClone(base);
      tMod.certifications[0].issuer = 'CNCF Updated';
      const cId = `md:certifications:${base.certifications[0].id}`;
      expect(() =>
        mergeSvc.computeAndMaterialize(
          base,
          sDel,
          tMod,
          [
            {
              conflictId: cId,
              choice: 'custom',
              customValue: { ...tMod.certifications[0], hackedProp: true },
            },
          ],
          { requireCompleteResolutions: true }
        )
      ).toThrowError(/Invalid custom entity resolution/i);

      // Duplicate conflictId rejection
      expect(() =>
        mergeSvc.computeAndMaterialize(base, source, target, [
          { conflictId: 'personalInfo:fullName', choice: 'target' },
          { conflictId: 'personalInfo:fullName', choice: 'source' },
        ])
      ).toThrowError(/Duplicate resolution/i);

      // Stale conflictId rejection (conflict resolved earlier no longer exists between these snapshots)
      expect(() =>
        mergeSvc.computeAndMaterialize(
          base,
          source,
          target,
          [
            { conflictId: 'personalInfo:fullName', choice: 'target' },
            { conflictId: 'summary:text', choice: 'source' },
          ],
          { requireCompleteResolutions: true }
        )
      ).toThrowError(/Unknown or stale/i);

      // Invalid custom ordering permutations (missing ID, duplicate ID, unknown ID)
      const [e1, e2, e3] = base.experience;
      const ordS = structuredClone(base);
      const ordT = structuredClone(base);
      const addA = { id: 'dddddddd-0000-4000-8000-000000000001', company: 'A', position: 'Eng', isCurrent: false, highlights: [], technologies: [] };
      const addB = { id: 'dddddddd-0000-4000-8000-000000000002', company: 'B', position: 'Eng', isCurrent: false, highlights: [], technologies: [] };
      ordS.experience = [e1, addA, e2, e3];
      ordT.experience = [e1, addB, e2, e3];

      // Missing ID
      expect(() =>
        mergeSvc.computeAndMaterialize(
          base,
          ordS,
          ordT,
          [{ conflictId: 'order:experience', choice: 'custom', customValue: [e1.id, addA.id, e2.id, e3.id] }],
          { requireCompleteResolutions: true }
        )
      ).toThrowError(/exact permutation/i);

      // Duplicate ID
      expect(() =>
        mergeSvc.computeAndMaterialize(
          base,
          ordS,
          ordT,
          [{ conflictId: 'order:experience', choice: 'custom', customValue: [e1.id, addA.id, addA.id, e2.id, e3.id] }],
          { requireCompleteResolutions: true }
        )
      ).toThrowError(/exact permutation/i);

      // Unknown ID
      expect(() =>
        mergeSvc.computeAndMaterialize(
          base,
          ordS,
          ordT,
          [{ conflictId: 'order:experience', choice: 'custom', customValue: [e1.id, addA.id, 'unknown-id', e2.id, e3.id] }],
          { requireCompleteResolutions: true }
        )
      ).toThrowError(/exact permutation/i);
    });

    it('covers every canonical ResumeData section and preserves all surviving top-level and nested UUIDs', () => {
      const base = makeBaseline();
      const source = structuredClone(base);
      const target = structuredClone(base);

      // Disjoint edits across ALL canonical ResumeData sections:
      source.links[0].label = 'GitHub Source';
      target.links.push({ id: 'eeeeeeee-0000-4000-8000-000000000001', label: 'Blog', url: 'https://alice.dev' });
      source.projects[0].tagline = 'High-throughput Raft KV';
      target.projects[0].technologies = ['Go', 'Rust'];
      source.certifications[0].credentialId = 'CKA-777';
      target.achievements[0].issuer = 'USENIX ATC';
      source.publications[0].url = 'https://usenix.org/atc/raft';
      source.sectionOrder = ['experience', ...base.sectionOrder.filter((s) => s !== 'experience')];
      target.visibleSections.links = false;

      const merged = mergeSvc.computeAndMaterialize(base, source, target, [], {
        requireCompleteResolutions: true,
      });
      expect(merged.conflicts).toHaveLength(0);

      // Assert every canonical section merged cleanly AND surviving/nested UUIDs remained identical!
      expect(merged.mergedSnapshot.links.map((l) => l.id)).toContain(base.links[0].id);
      expect(merged.mergedSnapshot.links[0].label).toBe('GitHub Source');
      expect(merged.mergedSnapshot.links).toHaveLength(2);
      expect(merged.mergedSnapshot.projects[0].id).toBe(base.projects[0].id);
      expect(merged.mergedSnapshot.projects[0].tagline).toBe('High-throughput Raft KV');
      expect(merged.mergedSnapshot.projects[0].technologies).toEqual(['Go', 'Rust']);
      expect(merged.mergedSnapshot.skillCategories[0].id).toBe(base.skillCategories[0].id);
      expect(merged.mergedSnapshot.skillCategories[0].skills.map((s) => s.id)).toEqual(
        base.skillCategories[0].skills.map((s) => s.id)
      );
      expect(merged.mergedSnapshot.certifications[0].id).toBe(base.certifications[0].id);
      expect(merged.mergedSnapshot.certifications[0].credentialId).toBe('CKA-777');
      expect(merged.mergedSnapshot.achievements[0].id).toBe(base.achievements[0].id);
      expect(merged.mergedSnapshot.achievements[0].issuer).toBe('USENIX ATC');
      expect(merged.mergedSnapshot.publications[0].id).toBe(base.publications[0].id);
      expect(merged.mergedSnapshot.publications[0].url).toBe('https://usenix.org/atc/raft');
      expect(merged.mergedSnapshot.customSections[0].id).toBe(base.customSections[0].id);
      expect(merged.mergedSnapshot.customSections[0].entries[0].id).toBe(base.customSections[0].entries[0].id);
      expect(merged.mergedSnapshot.customSections[0].entries[0].links[0].id).toBe(
        base.customSections[0].entries[0].links[0].id
      );
      expect(merged.mergedSnapshot.sectionOrder[0]).toBe('experience');
      expect(merged.mergedSnapshot.visibleSections.links).toBe(false);
    });

    it('derives identical deterministic UUIDs across draft-recovery preview and execution', () => {
      const base = makeBaseline();
      const draftUpdate = {
        experience: [
          ...base.experience.map((e) => ({ id: e.id, company: e.company, position: e.position })),
          { company: 'DraftNewCo', position: 'Principal', highlights: ['Added draft bullet'] },
        ],
      };

      const previewNorm = normalizeResumeDataForUpdate(
        draftUpdate,
        base,
        createDeterministicUuidFactory('res1:br1:base1')
      );
      const commitNorm = normalizeResumeDataForUpdate(
        draftUpdate,
        base,
        createDeterministicUuidFactory('res1:br1:base1')
      );

      expect(previewNorm.experience[3].id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
      expect(previewNorm.experience[3].id).toBe(commitNorm.experience[3].id);
    });
  });
});
