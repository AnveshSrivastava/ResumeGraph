import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ResumeEditor } from './ResumeEditor';
import { API_CORE_SECTION_KEYS } from '../types/api';
import type { ResumeData } from '../types/resume';

function makeBaseUiResume(): ResumeData {
  return {
    id: 'res-ed-1',
    versionId: 'commit-1',
    branchId: 'br-1',
    schemaVersion: 2,
    profile: {
      fullName: 'Ada Lovelace',
      title: 'Engineer',
      email: 'ada@example.org',
      phone: '',
      location: 'London',
      github: 'https://github.com/ada',
    },
    links: [{ id: 'link-1', label: 'GitHub', url: 'https://github.com/ada' }],
    summary: { text: 'Initial summary' },
    experience: [
      {
        id: 'exp-1',
        company: 'Analytical Lab',
        role: 'Engineer',
        location: 'London',
        startDate: '2022-01',
        endDate: '',
        current: true,
        description: 'Built engines',
        bullets: ['First bullet', 'Second bullet'],
        techStack: ['Go'],
      },
    ],
    education: [
      {
        id: 'edu-1',
        institution: 'London University',
        degree: 'B.S.',
        fieldOfStudy: 'Mathematics',
        location: 'London',
        startDate: '2018-09',
        endDate: '2022-06',
        isCurrent: false,
        gpa: '3.9',
        honors: [],
        coursework: [],
      },
    ],
    projects: [],
    skillCategories: [
      {
        id: 'cat-1',
        categoryName: 'Languages',
        skills: [{ id: 'sk-1', name: 'TypeScript', level: 'Expert' }],
      },
    ],
    certifications: [],
    achievements: [],
    publications: [],
    customSections: [],
    sectionOrder: [...API_CORE_SECTION_KEYS],
    visibleSections: {
      summary: true,
      links: true,
      experience: true,
      education: true,
      projects: true,
      skills: true,
      certifications: true,
      achievements: true,
      publications: true,
    },
  };
}

describe('ResumeEditor canonical completeness & immutability', () => {
  it('omits phantom toneFocus and verifiedEvidence inputs', () => {
    const data = makeBaseUiResume();
    const { rerender } = render(<ResumeEditor resumeData={data} onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /Executive Summary/i }));
    expect(screen.queryByText(/Tone \/ Specialization Tag/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Skills/i }));
    expect(screen.queryByPlaceholderText(/Anchor: exp-101/i)).toBeNull();
    rerender(<ResumeEditor resumeData={data} onChange={vi.fn()} />);
  });

  it('keeps Education hyphenated YYYY-MM dates separate and uses immutable updates', () => {
    const original = makeBaseUiResume();
    const snapshotBefore = JSON.stringify(original);
    let latest = original;

    const Harness: React.FC = () => {
      const [state, setState] = React.useState(original);
      return (
        <ResumeEditor
          resumeData={state}
          onChange={(next) => {
            latest = next;
            setState(next);
          }}
        />
      );
    };

    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /^Education/i }));

    const startInput = document.getElementById('edu-start-edu-1') as HTMLInputElement;
    const endInput = document.getElementById('edu-end-edu-1') as HTMLInputElement;
    expect(startInput.value).toBe('2018-09');
    expect(endInput.value).toBe('2022-06');

    fireEvent.change(startInput, { target: { value: '2019-01' } });
    fireEvent.change(endInput, { target: { value: '2023-05' } });

    expect(latest.education[0].startDate).toBe('2019-01');
    expect(latest.education[0].endDate).toBe('2023-05');
    // Original object remained completely unmutated
    expect(JSON.stringify(original)).toBe(snapshotBefore);
  });

  it('supports custom sections, nested links, section reordering, and visibility toggles', () => {
    const original = makeBaseUiResume();
    let latest = original;

    const Harness: React.FC = () => {
      const [state, setState] = React.useState(original);
      return (
        <ResumeEditor
          resumeData={state}
          onChange={(next) => {
            latest = next;
            setState(next);
          }}
        />
      );
    };

    render(<Harness />);

    // Add Custom Section
    fireEvent.click(screen.getByRole('button', { name: /Add Custom Section/i }));
    expect(latest.customSections).toHaveLength(1);
    const customId = latest.customSections![0].id;
    expect(latest.sectionOrder).toContain(`custom:${customId}`);

    // Rename Custom Section, add entry, and add nested link
    const titleInput = document.getElementById(
      `custom-section-title-${customId}`
    ) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: 'Open Source' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Entry/i }));
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Kubernetes SIG Maintainer/i), {
      target: { value: 'Maintainer' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add Entry Link/i }));
    fireEvent.change(screen.getByPlaceholderText(/Label \(e\.g\. Slides\)/i), {
      target: { value: 'PRs' },
    });
    fireEvent.change(screen.getByPlaceholderText(/^https:\/\/\.\.\.$/i), {
      target: { value: 'https://github.com/org/repo/pulls' },
    });

    expect(latest.customSections![0].title).toBe('Open Source');
    expect(latest.customSections![0].entries[0].links[0].url).toBe(
      'https://github.com/org/repo/pulls'
    );

    // Toggle Certifications visibility off & move Summary down
    fireEvent.click(screen.getByTitle(/Hide Certifications in exports/i));
    expect(latest.visibleSections.certifications).toBe(false);

    const prevSummaryIdx = latest.sectionOrder.indexOf('summary');
    fireEvent.click(screen.getByTitle(/Move Executive Summary down/i));
    expect(latest.sectionOrder.indexOf('summary')).toBe(prevSummaryIdx + 1);
  });
});
