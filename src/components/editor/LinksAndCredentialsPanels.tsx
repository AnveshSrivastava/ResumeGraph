import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ApiLinkItem } from '../../types/api';
import type {
  AchievementItem,
  CertificationItem,
  EducationItem,
  PublicationItem,
} from '../../types/resume';
import {
  CommaListInput,
  EntityCardHeader,
  createTempEntityId,
  moveArrayItem,
  removeArrayItem,
  updateArrayItem,
} from './EditorPrimitives';

interface LinksEditorPanelProps {
  links: ApiLinkItem[];
  onChangeLinks: (nextLinks: ApiLinkItem[]) => void;
}

export const LinksEditorPanel: React.FC<LinksEditorPanelProps> = ({ links, onChangeLinks }) => {
  const patchLink = (idx: number, patch: Partial<ApiLinkItem>) =>
    onChangeLinks(updateArrayItem<ApiLinkItem>(links, idx, (cur) => ({ ...cur, ...patch })));
  return (
  <div className="max-w-3xl space-y-6">
    <div className="border-b border-[#121212] pb-3 flex justify-between items-baseline">
      <div>
        <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-1">
          AUTHORITATIVE LINKS COLLECTION
        </span>
        <h3 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
          Profile & Portfolio Links
        </h3>
        <p className="font-editorial-body text-sm text-[#121212]/70 italic mt-0.5">
          Add, rename, reorder, or duplicate labels (e.g. multiple GitHub or portfolio URLs).
        </p>
      </div>
      <button
        type="button"
        onClick={() =>
          onChangeLinks([
            ...links,
            { id: createTempEntityId('link'), label: '', url: '' },
          ])
        }
        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add Link</span>
      </button>
    </div>

    {links.length === 0 ? (
      <div className="bg-[#FAF8F5] border border-dashed border-[#121212]/40 p-6 text-center text-xs font-editorial-body italic text-[#121212]/70">
        No profile links recorded. Click "Add Link" to attach a GitHub, LinkedIn, website, or custom URL.
      </div>
    ) : (
      <div className="space-y-3">
        {links.map((link, idx) => (
          <div
            key={link.id}
            className="bg-[#FAF8F5] border border-[#121212] p-4 shadow-[3px_3px_0px_0px_#121212] grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-4">
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                Label *
              </label>
              <input
                type="text"
                value={link.label}
                placeholder="GitHub, Portfolio, Blog..."
                onChange={(e) => patchLink(idx, { label: e.target.value })}
                className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
              />
            </div>
            <div className="md:col-span-6">
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                URL *
              </label>
              <input
                type="url"
                value={link.url}
                placeholder="https://..."
                onChange={(e) => patchLink(idx, { url: e.target.value })}
                className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212] focus:outline-none"
              />
            </div>
            <div className="md:col-span-2 flex justify-end gap-1 pb-0.5">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => onChangeLinks(moveArrayItem(links, idx, -1))}
                className="p-1.5 text-[#121212]/70 hover:text-[#121212] hover:bg-[#EAE6DC] disabled:opacity-30 cursor-pointer"
                aria-label={`Move link ${idx + 1} up`}
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === links.length - 1}
                onClick={() => onChangeLinks(moveArrayItem(links, idx, 1))}
                className="p-1.5 text-[#121212]/70 hover:text-[#121212] hover:bg-[#EAE6DC] disabled:opacity-30 cursor-pointer"
                aria-label={`Move link ${idx + 1} down`}
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onChangeLinks(removeArrayItem(links, idx))}
                className="p-1.5 text-[#121212]/60 hover:text-red-700 hover:bg-[#EAE6DC] cursor-pointer"
                aria-label={`Delete link ${idx + 1}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    )}
  </div>
  );
};

interface EducationEditorPanelProps {
  education: EducationItem[];
  onChange: (next: EducationItem[]) => void;
}

export const EducationEditorPanel: React.FC<EducationEditorPanelProps> = ({
  education,
  onChange,
}) => {
  const patchEdu = (idx: number, patch: Partial<EducationItem>) =>
    onChange(updateArrayItem<EducationItem>(education, idx, (cur) => ({ ...cur, ...patch })));

  return (
  <div className="max-w-4xl space-y-6">
    <div className="border-b border-[#121212] pb-3 flex justify-between items-baseline">
      <div>
        <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-1">
          ACADEMIC CREDENTIALS
        </span>
        <h3 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
          Education
        </h3>
        <p className="font-editorial-body text-sm text-[#121212]/70 italic mt-0.5">
          Institutions, degrees, fields of study, honors, and coursework.
        </p>
      </div>
      <button
        type="button"
        onClick={() =>
          onChange([
            ...education,
            {
              id: createTempEntityId('edu'),
              institution: '',
              degree: '',
              fieldOfStudy: '',
              location: '',
              startDate: '',
              endDate: '',
              isCurrent: false,
              gpa: '',
              description: '',
              honors: [],
              coursework: [],
            },
          ])
        }
        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add Education</span>
      </button>
    </div>

    {education.map((edu, index) => (
      <div
        key={edu.id}
        className="bg-[#FAF8F5] border border-[#121212] p-5 shadow-[3px_3px_0px_0px_#121212] space-y-3"
      >
        <EntityCardHeader
          idBadge={edu.id}
          title={edu.institution}
          index={index}
          total={education.length}
          entityNoun="Education"
          onMoveUp={() => onChange(moveArrayItem(education, index, -1))}
          onMoveDown={() => onChange(moveArrayItem(education, index, 1))}
          onDelete={() => onChange(removeArrayItem(education, index))}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
              Academic Institution *
            </label>
            <input
              type="text"
              value={edu.institution}
              onChange={(e) => patchEdu(index, { institution: e.target.value })}
              className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
              Degree
            </label>
            <input
              type="text"
              value={edu.degree}
              onChange={(e) => patchEdu(index, { degree: e.target.value })}
              placeholder="e.g. B.S., M.S."
              className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
              Field of Study
            </label>
            <input
              type="text"
              value={edu.fieldOfStudy}
              onChange={(e) => patchEdu(index, { fieldOfStudy: e.target.value })}
              placeholder="e.g. Computer Science"
              className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
              Location
            </label>
            <input
              type="text"
              value={edu.location}
              onChange={(e) => patchEdu(index, { location: e.target.value })}
              className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
              GPA / Grade
            </label>
            <input
              type="text"
              value={edu.gpa || ''}
              onChange={(e) => patchEdu(index, { gpa: e.target.value })}
              placeholder="e.g. 3.85 / 4.00"
              className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={`edu-start-${edu.id}`}
              className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1"
            >
              Start Date
            </label>
            <input
              id={`edu-start-${edu.id}`}
              type="text"
              value={edu.startDate}
              onChange={(e) => patchEdu(index, { startDate: e.target.value })}
              placeholder="2020-09"
              className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] font-mono focus:outline-none"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor={`edu-end-${edu.id}`}
                className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212]"
              >
                End Date
              </label>
              <label className="flex items-center gap-1 text-[10px] font-sans text-[#121212] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(edu.isCurrent)}
                  onChange={(e) =>
                    patchEdu(index, {
                      isCurrent: e.target.checked,
                      endDate: e.target.checked ? '' : edu.endDate,
                    })
                  }
                />
                <span>Currently Enrolled</span>
              </label>
            </div>
            <input
              id={`edu-end-${edu.id}`}
              type="text"
              value={edu.endDate}
              disabled={Boolean(edu.isCurrent)}
              onChange={(e) => patchEdu(index, { endDate: e.target.value })}
              placeholder={edu.isCurrent ? 'Present' : '2024-05'}
              className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] font-mono disabled:bg-[#EAE6DC] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
            Description / Thesis
          </label>
          <textarea
            rows={2}
            value={edu.description || ''}
            onChange={(e) => patchEdu(index, { description: e.target.value })}
            className="w-full bg-[#FAF8F5] border border-[#121212] p-2 text-xs text-[#121212] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <CommaListInput
            label="Honors & Fellowships (Comma-separated)"
            values={edu.honors ?? []}
            onChange={(next) => patchEdu(index, { honors: next })}
          />
          <CommaListInput
            label="Relevant Coursework (Comma-separated)"
            values={edu.coursework ?? []}
            onChange={(next) => patchEdu(index, { coursework: next })}
          />
        </div>
      </div>
    ))}
  </div>
  );
};

interface SecondaryPanelsProps {
  activeTab: 'certifications' | 'achievements' | 'publications';
  certifications: CertificationItem[];
  achievements: AchievementItem[];
  publications: PublicationItem[];
  onChangeCertifications: (next: CertificationItem[]) => void;
  onChangeAchievements: (next: AchievementItem[]) => void;
  onChangePublications: (next: PublicationItem[]) => void;
}

export const SecondarySectionsPanel: React.FC<SecondaryPanelsProps> = ({
  activeTab,
  certifications,
  achievements,
  publications,
  onChangeCertifications,
  onChangeAchievements,
  onChangePublications,
}) => {
  const patchCert = (idx: number, patch: Partial<CertificationItem>) =>
    onChangeCertifications(
      updateArrayItem<CertificationItem>(certifications, idx, (cur) => ({ ...cur, ...patch }))
    );
  const patchAch = (idx: number, patch: Partial<AchievementItem>) =>
    onChangeAchievements(
      updateArrayItem<AchievementItem>(achievements, idx, (cur) => ({ ...cur, ...patch }))
    );
  const patchPub = (idx: number, patch: Partial<PublicationItem>) =>
    onChangePublications(
      updateArrayItem<PublicationItem>(publications, idx, (cur) => ({ ...cur, ...patch }))
    );

  if (activeTab === 'certifications') {
    return (
      <div className="max-w-4xl space-y-6">
        <div className="border-b border-[#121212] pb-3 flex justify-between items-baseline">
          <div>
            <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-1">
              CREDENTIALS
            </span>
            <h3 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
              Professional Certifications
            </h3>
          </div>
          <button
            type="button"
            onClick={() =>
              onChangeCertifications([
                ...certifications,
                {
                  id: createTempEntityId('cert'),
                  name: '',
                  issuer: '',
                  issueDate: '',
                  expiryDate: '',
                  credentialId: '',
                  credentialUrl: '',
                },
              ])
            }
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Certification</span>
          </button>
        </div>

        {certifications.map((cert, index) => (
          <div
            key={cert.id}
            className="bg-[#FAF8F5] border border-[#121212] p-5 shadow-[3px_3px_0px_0px_#121212] space-y-3"
          >
            <EntityCardHeader
              idBadge={cert.id}
              title={cert.name}
              index={index}
              total={certifications.length}
              entityNoun="Certification"
              onMoveUp={() => onChangeCertifications(moveArrayItem(certifications, index, -1))}
              onMoveDown={() => onChangeCertifications(moveArrayItem(certifications, index, 1))}
              onDelete={() => onChangeCertifications(removeArrayItem(certifications, index))}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Certification Name *
                </label>
                <input
                  type="text"
                  value={cert.name}
                  onChange={(e) => patchCert(index, { name: e.target.value })}
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Issuing Authority
                </label>
                <input
                  type="text"
                  value={cert.issuer}
                  onChange={(e) => patchCert(index, { issuer: e.target.value })}
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Issue Date
                </label>
                <input
                  type="text"
                  value={cert.issueDate}
                  onChange={(e) => patchCert(index, { issueDate: e.target.value })}
                  placeholder="2024-01"
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
                />
              </div>
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Expiry Date
                </label>
                <input
                  type="text"
                  value={cert.expiryDate || ''}
                  onChange={(e) => patchCert(index, { expiryDate: e.target.value })}
                  placeholder="2027-01"
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
                />
              </div>
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Credential ID
                </label>
                <input
                  type="text"
                  value={cert.credentialId || ''}
                  onChange={(e) => patchCert(index, { credentialId: e.target.value })}
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
                />
              </div>
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Verification URL
                </label>
                <input
                  type="url"
                  value={cert.credentialUrl || ''}
                  onChange={(e) => patchCert(index, { credentialUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (activeTab === 'achievements') {
    return (
      <div className="max-w-4xl space-y-6">
        <div className="border-b border-[#121212] pb-3 flex justify-between items-baseline">
          <div>
            <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-1">
              RECOGNITION
            </span>
            <h3 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
              Honors & Achievements
            </h3>
          </div>
          <button
            type="button"
            onClick={() =>
              onChangeAchievements([
                ...achievements,
                {
                  id: createTempEntityId('ach'),
                  title: '',
                  issuer: '',
                  date: '',
                  metric: '',
                  description: '',
                },
              ])
            }
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Achievement</span>
          </button>
        </div>

        {achievements.map((ach, idx) => (
          <div
            key={ach.id}
            className="bg-[#FAF8F5] border border-[#121212] p-5 shadow-[3px_3px_0px_0px_#121212] space-y-3"
          >
            <EntityCardHeader
              idBadge={ach.id}
              title={ach.title}
              index={idx}
              total={achievements.length}
              entityNoun="Achievement"
              onMoveUp={() => onChangeAchievements(moveArrayItem(achievements, idx, -1))}
              onMoveDown={() => onChangeAchievements(moveArrayItem(achievements, idx, 1))}
              onDelete={() => onChangeAchievements(removeArrayItem(achievements, idx))}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Title *
                </label>
                <input
                  type="text"
                  value={ach.title}
                  onChange={(e) => patchAch(idx, { title: e.target.value })}
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212]"
                />
              </div>
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Issuer / Organization
                </label>
                <input
                  type="text"
                  value={ach.issuer || ''}
                  onChange={(e) => patchAch(idx, { issuer: e.target.value })}
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Date
                </label>
                <input
                  type="text"
                  value={ach.date || ''}
                  onChange={(e) => patchAch(idx, { date: e.target.value })}
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
                />
              </div>
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Metric / Rank
                </label>
                <input
                  type="text"
                  value={ach.metric || ''}
                  onChange={(e) => patchAch(idx, { metric: e.target.value })}
                  placeholder="e.g. Top 1% globally"
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                Description
              </label>
              <textarea
                rows={2}
                value={ach.description}
                onChange={(e) => patchAch(idx, { description: e.target.value })}
                className="w-full bg-[#FAF8F5] border border-[#121212] p-2 text-xs text-[#121212] font-editorial-body"
              />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div className="border-b border-[#121212] pb-3 flex justify-between items-baseline">
        <div>
          <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-1">
            SCHOLARSHIP
          </span>
          <h3 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
            Publications & Proceedings
          </h3>
        </div>
        <button
          type="button"
          onClick={() =>
            onChangePublications([
              ...publications,
              {
                id: createTempEntityId('pub'),
                title: '',
                publisher: '',
                date: '',
                url: '',
                authors: [],
              },
            ])
          }
          className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Publication</span>
        </button>
      </div>

      {publications.map((pub, idx) => (
        <div
          key={pub.id}
          className="bg-[#FAF8F5] border border-[#121212] p-5 shadow-[3px_3px_0px_0px_#121212] space-y-3"
        >
          <EntityCardHeader
            idBadge={pub.id}
            title={pub.title}
            index={idx}
            total={publications.length}
            entityNoun="Publication"
            onMoveUp={() => onChangePublications(moveArrayItem(publications, idx, -1))}
            onMoveDown={() => onChangePublications(moveArrayItem(publications, idx, 1))}
            onDelete={() => onChangePublications(removeArrayItem(publications, idx))}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                Title *
              </label>
              <input
                type="text"
                value={pub.title}
                onChange={(e) => patchPub(idx, { title: e.target.value })}
                className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212]"
              />
            </div>
            <div>
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                Publisher / Venue
              </label>
              <input
                type="text"
                value={pub.publisher}
                onChange={(e) => patchPub(idx, { publisher: e.target.value })}
                className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                Publication Date
              </label>
              <input
                type="text"
                value={pub.date}
                onChange={(e) => patchPub(idx, { date: e.target.value })}
                className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
              />
            </div>
            <div>
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                Paper / DOI URL
              </label>
              <input
                type="url"
                value={pub.url || ''}
                onChange={(e) => patchPub(idx, { url: e.target.value })}
                placeholder="https://..."
                className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
              />
            </div>
          </div>

          <CommaListInput
            label="Authors (Comma-separated)"
            values={pub.authors ?? []}
            onChange={(nextAuthors) => patchPub(idx, { authors: nextAuthors })}
          />
        </div>
      ))}
    </div>
  );
};
