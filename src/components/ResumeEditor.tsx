import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Award,
  BookMarked,
  Briefcase,
  Cpu,
  Eye,
  EyeOff,
  FileText,
  FolderGit2,
  GraduationCap,
  Layers,
  Link2,
  Plus,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import { API_CORE_SECTION_KEYS, ApiCustomSection, ApiLinkItem } from '../types/api';
import type {
  ExperienceItem,
  ProjectItem,
  ResumeData,
  SkillCategory,
  SkillItem,
} from '../types/resume';
import {
  setLinksAndProjectProfile,
  updateConvenienceProfileLink,
} from '../utils/resumeAdapter';
import {
  BulletListEditor,
  CommaListInput,
  EntityCardHeader,
  createTempEntityId,
  moveArrayItem,
  removeArrayItem,
  updateArrayItem,
} from './editor/EditorPrimitives';
import { CustomSectionsEditor } from './editor/CustomSectionsEditor';
import {
  EducationEditorPanel,
  LinksEditorPanel,
  SecondarySectionsPanel,
} from './editor/LinksAndCredentialsPanels';

interface ResumeEditorProps {
  resumeData: ResumeData;
  onChange: (updated: ResumeData) => void;
  onOpenJdOptimizer?: () => void;
  hideAiOptimizer?: boolean;
}

const CORE_LABELS: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  summary: { label: 'Executive Summary', icon: FileText },
  links: { label: 'Profile Links', icon: Link2 },
  experience: { label: 'Work Experience', icon: Briefcase },
  projects: { label: 'Technical Projects', icon: FolderGit2 },
  skills: { label: 'Skills', icon: Cpu },
  education: { label: 'Education', icon: GraduationCap },
  certifications: { label: 'Certifications', icon: Award },
  achievements: { label: 'Achievements', icon: Award },
  publications: { label: 'Publications', icon: BookMarked },
};

function buildCompleteSectionOrder(resumeData: ResumeData): string[] {
  const customRefs = (resumeData.customSections ?? []).map((cs) => `custom:${cs.id}`);
  const validSet = new Set<string>([...API_CORE_SECTION_KEYS, ...customRefs]);
  const order: string[] = [];

  for (const key of resumeData.sectionOrder ?? []) {
    if (validSet.has(key) && !order.includes(key)) {
      order.push(key);
    }
  }
  for (const coreKey of API_CORE_SECTION_KEYS) {
    if (!order.includes(coreKey)) {
      order.push(coreKey);
    }
  }
  for (const cRef of customRefs) {
    if (!order.includes(cRef)) {
      order.push(cRef);
    }
  }
  return order;
}

export const ResumeEditor: React.FC<ResumeEditorProps> = ({
  resumeData,
  onChange,
  onOpenJdOptimizer,
  hideAiOptimizer = false,
}) => {
  const [activeTab, setActiveTab] = React.useState<string>('experience');

  const orderedSectionKeys = React.useMemo(
    () => buildCompleteSectionOrder(resumeData),
    [resumeData]
  );

  const customSectionsMap = React.useMemo(
    () => new Map((resumeData.customSections ?? []).map((cs) => [cs.id, cs])),
    [resumeData.customSections]
  );

  // If currently viewing a deleted custom section, fall back gracefully
  React.useEffect(() => {
    if (activeTab.startsWith('custom:')) {
      const id = activeTab.slice('custom:'.length);
      if (!customSectionsMap.has(id)) {
        setActiveTab('experience');
      }
    }
  }, [activeTab, customSectionsMap]);

  const updateSection = <K extends keyof ResumeData>(key: K, value: ResumeData[K]) => {
    onChange({
      ...resumeData,
      [key]: value,
    });
  };

  const handleMoveSectionOrder = (index: number, direction: -1 | 1) => {
    const nextOrder = moveArrayItem(orderedSectionKeys, index, direction);
    onChange({
      ...resumeData,
      sectionOrder: nextOrder,
    });
  };

  const handleToggleVisibility = (sectionKey: string) => {
    const currentlyVisible = resumeData.visibleSections?.[sectionKey] !== false;
    onChange({
      ...resumeData,
      visibleSections: {
        ...resumeData.visibleSections,
        [sectionKey]: !currentlyVisible,
      },
    });
  };

  const handleAddCustomSection = () => {
    const newId = createTempEntityId('custom');
    const ref = `custom:${newId}`;
    const newSection: ApiCustomSection = {
      id: newId,
      title: 'Custom Section',
      entries: [],
    };
    onChange({
      ...resumeData,
      customSections: [...(resumeData.customSections ?? []), newSection],
      sectionOrder: [...orderedSectionKeys, ref],
      visibleSections: {
        ...resumeData.visibleSections,
        [ref]: true,
      },
    });
    setActiveTab(ref);
  };

  const handleUpdateCustomSection = (updated: ApiCustomSection) => {
    const current = resumeData.customSections ?? [];
    onChange({
      ...resumeData,
      customSections: current.map((cs) => (cs.id === updated.id ? updated : cs)),
    });
  };

  const handleDeleteCustomSection = (sectionId: string) => {
    const ref = `custom:${sectionId}`;
    const nextCustom = (resumeData.customSections ?? []).filter((cs) => cs.id !== sectionId);
    const nextOrder = orderedSectionKeys.filter((k) => k !== ref);
    const { [ref]: _removed, ...nextVisible } = resumeData.visibleSections ?? {};
    onChange({
      ...resumeData,
      customSections: nextCustom,
      sectionOrder: nextOrder,
      visibleSections: nextVisible,
    });
    setActiveTab('experience');
  };

  const handleAuthoritativeLinksChange = (nextLinks: ApiLinkItem[]) => {
    const synced = setLinksAndProjectProfile(resumeData.profile, nextLinks);
    onChange({
      ...resumeData,
      links: synced.links,
      profile: synced.profile,
    });
  };

  const addExperience = () => {
    const newExp: ExperienceItem = {
      id: createTempEntityId('exp'),
      company: '',
      role: '',
      location: '',
      startDate: '',
      endDate: '',
      current: false,
      description: '',
      bullets: [],
      techStack: [],
    };
    updateSection('experience', [newExp, ...resumeData.experience]);
  };

  const addProject = () => {
    const newProj: ProjectItem = {
      id: createTempEntityId('proj'),
      name: '',
      tagline: '',
      role: '',
      url: '',
      githubUrl: '',
      startDate: '',
      endDate: '',
      isCurrent: false,
      description: '',
      bullets: [],
      techStack: [],
      metrics: [],
    };
    updateSection('projects', [newProj, ...resumeData.projects]);
  };

  const addSkillCategory = () => {
    const newCat: SkillCategory = {
      id: createTempEntityId('skills'),
      categoryName: '',
      skills: [],
    };
    updateSection('skillCategories', [...resumeData.skillCategories, newCat]);
  };

  const getSectionCount = (key: string): number | null => {
    if (key === 'summary') return null;
    if (key === 'links') return (resumeData.links ?? []).length;
    if (key === 'experience') return resumeData.experience.length;
    if (key === 'projects') return resumeData.projects.length;
    if (key === 'skills') {
      return resumeData.skillCategories.reduce((acc, c) => acc + c.skills.length, 0);
    }
    if (key === 'education') return resumeData.education.length;
    if (key === 'certifications') return resumeData.certifications.length;
    if (key === 'achievements') return resumeData.achievements.length;
    if (key === 'publications') return resumeData.publications.length;
    if (key.startsWith('custom:')) {
      return customSectionsMap.get(key.slice('custom:'.length))?.entries.length ?? 0;
    }
    return null;
  };

  const activeCustomSection = activeTab.startsWith('custom:')
    ? customSectionsMap.get(activeTab.slice('custom:'.length))
    : undefined;

  return (
    <div className="flex-1 flex flex-col md:flex-row overflow-hidden bg-[#F4F1EA]">
      {/* Side Navigation for Structured Sections + Ordering + Visibility */}
      <aside className="w-full md:w-80 border-r border-[#121212] bg-[#F4F1EA] p-4 space-y-2 overflow-y-auto">
        <div className="px-1 py-1 text-[9px] font-sans font-bold uppercase tracking-[0.25em] text-[#121212]/60 flex items-center justify-between">
          <span>DOCUMENT SECTIONS</span>
          <span>ORDER / VISIBILITY</span>
        </div>

        {/* Fixed Candidate Profile Header */}
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className={`w-full flex items-center justify-between px-3 py-2.5 text-xs font-sans font-bold uppercase tracking-[0.1em] transition-all border cursor-pointer ${
            activeTab === 'profile'
              ? 'bg-[#121212] text-[#F4F1EA] border-[#121212] shadow-[2px_2px_0px_0px_#121212]'
              : 'bg-[#FAF8F5] text-[#121212] border-[#121212]/30 hover:border-[#121212] hover:bg-[#EAE6DC]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <User className="w-3.5 h-3.5" />
            <span>Candidate Profile</span>
          </div>
          <span className="text-[9px] font-mono opacity-65">HEADER</span>
        </button>

        {/* Ordered & Visibility-Controlled Sections */}
        <div className="space-y-1">
          {orderedSectionKeys.map((key, idx) => {
            const isCustom = key.startsWith('custom:');
            const customSec = isCustom ? customSectionsMap.get(key.slice('custom:'.length)) : undefined;
            const meta = CORE_LABELS[key];
            const Icon = meta?.icon ?? Layers;
            const label = isCustom ? (customSec?.title || 'Custom Section') : (meta?.label ?? key);
            const count = getSectionCount(key);
            const isActive = activeTab === key;
            const isVisible = resumeData.visibleSections?.[key] !== false;

            return (
              <div
                key={key}
                className={`flex items-stretch border transition-all ${
                  isActive
                    ? 'bg-[#121212] text-[#F4F1EA] border-[#121212] shadow-[2px_2px_0px_0px_#121212]'
                    : 'bg-[#FAF8F5] text-[#121212] border-[#121212]/30 hover:border-[#121212]'
                } ${!isVisible && !isActive ? 'opacity-65' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className="flex-1 min-w-0 flex items-center justify-between px-2.5 py-2 text-xs font-sans font-bold uppercase tracking-[0.08em] text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </div>
                  {count !== null && (
                    <span
                      className={`text-[9px] font-mono font-bold px-1.5 py-0.2 border ml-1 shrink-0 ${
                        isActive
                          ? 'border-[#F4F1EA] bg-[#F4F1EA]/10 text-[#F4F1EA]'
                          : 'border-[#121212]/30 bg-[#EAE6DC] text-[#121212]'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>

                <div
                  className={`flex items-center border-l px-1 gap-0.5 ${
                    isActive ? 'border-[#F4F1EA]/25' : 'border-[#121212]/15'
                  }`}
                >
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveSectionOrder(idx, -1)}
                    className="p-1 opacity-70 hover:opacity-100 disabled:opacity-25 cursor-pointer"
                    title={`Move ${label} up`}
                    aria-label={`Move section ${idx + 1} up`}
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === orderedSectionKeys.length - 1}
                    onClick={() => handleMoveSectionOrder(idx, 1)}
                    className="p-1 opacity-70 hover:opacity-100 disabled:opacity-25 cursor-pointer"
                    title={`Move ${label} down`}
                    aria-label={`Move section ${idx + 1} down`}
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleVisibility(key)}
                    className="p-1 opacity-80 hover:opacity-100 cursor-pointer"
                    title={isVisible ? `Hide ${label} in exports` : `Show ${label} in exports`}
                    aria-label={`Toggle section ${idx + 1} visibility`}
                  >
                    {isVisible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleAddCustomSection}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] border border-dashed border-[#121212] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Custom Section</span>
        </button>

        {/* AI Job Optimizer Box (omitted when reused in ImportReviewModal) */}
        {!hideAiOptimizer && onOpenJdOptimizer && (
          <div className="pt-4 mt-4 border-t border-[#121212]">
            <div className="bg-[#121212] text-[#F4F1EA] border border-[#121212] p-4 space-y-2.5 shadow-[3px_3px_0px_0px_#121212]">
              <div className="flex items-center gap-1.5 text-xs font-sans font-bold uppercase tracking-[0.15em] text-[#F4F1EA]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Job Optimizer</span>
              </div>
              <p className="font-editorial-body text-xs text-[#F4F1EA]/80 leading-relaxed italic">
                "Tailor individual resume bullets against targeted job specifications with verified semantic grounding."
              </p>
              <button
                type="button"
                onClick={onOpenJdOptimizer}
                className="w-full py-2 px-3 bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] font-sans font-bold text-[10px] uppercase tracking-[0.15em] border border-[#121212] shadow-[2px_2px_0px_0px_#FAF8F5] transition-all cursor-pointer"
              >
                Analyze Target Job
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* Editor Content Area */}
      <main className="flex-1 overflow-y-auto p-4 md:p-8 pb-28 space-y-6 bg-[#F4F1EA]">
        {/* Candidate Profile */}
        {activeTab === 'profile' && (
          <div className="max-w-3xl space-y-6">
            <div className="border-b border-[#121212] pb-3">
              <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-1">
                CANDIDATE HEADER
              </span>
              <h3 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
                Candidate & Contact Dossier
              </h3>
              <p className="font-editorial-body text-sm text-[#121212]/70 italic mt-0.5">
                Quick-fill links synchronize directly with the authoritative Profile Links section.
              </p>
            </div>

            <div className="bg-[#FAF8F5] border border-[#121212] p-5 shadow-[3px_3px_0px_0px_#121212] grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Full Legal / Professional Name *
                </label>
                <input
                  type="text"
                  value={resumeData.profile.fullName}
                  onChange={(e) =>
                    updateSection('profile', {
                      ...resumeData.profile,
                      fullName: e.target.value,
                    })
                  }
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] focus:outline-none focus:ring-1 focus:ring-[#121212]"
                />
              </div>

              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Professional Title / Headline
                </label>
                <input
                  type="text"
                  value={resumeData.profile.title}
                  onChange={(e) =>
                    updateSection('profile', {
                      ...resumeData.profile,
                      title: e.target.value,
                    })
                  }
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] focus:outline-none focus:ring-1 focus:ring-[#121212]"
                />
              </div>

              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  value={resumeData.profile.email}
                  onChange={(e) =>
                    updateSection('profile', {
                      ...resumeData.profile,
                      email: e.target.value,
                    })
                  }
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] focus:outline-none focus:ring-1 focus:ring-[#121212]"
                />
              </div>

              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Phone Number
                </label>
                <input
                  type="text"
                  value={resumeData.profile.phone}
                  onChange={(e) =>
                    updateSection('profile', {
                      ...resumeData.profile,
                      phone: e.target.value,
                    })
                  }
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] focus:outline-none focus:ring-1 focus:ring-[#121212]"
                />
              </div>

              <div className="md:col-span-2">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Primary Location
                </label>
                <input
                  type="text"
                  value={resumeData.profile.location}
                  onChange={(e) =>
                    updateSection('profile', {
                      ...resumeData.profile,
                      location: e.target.value,
                    })
                  }
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] focus:outline-none focus:ring-1 focus:ring-[#121212]"
                />
              </div>

              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Portfolio / Website (Primary)
                </label>
                <input
                  type="url"
                  value={resumeData.profile.website || ''}
                  onChange={(e) =>
                    onChange(updateConvenienceProfileLink(resumeData, 'website', e.target.value))
                  }
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] focus:outline-none focus:ring-1 focus:ring-[#121212]"
                />
              </div>

              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  GitHub URL (Primary)
                </label>
                <input
                  type="url"
                  value={resumeData.profile.github || ''}
                  onChange={(e) =>
                    onChange(updateConvenienceProfileLink(resumeData, 'github', e.target.value))
                  }
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] focus:outline-none focus:ring-1 focus:ring-[#121212]"
                />
              </div>

              <div className="md:col-span-2 flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[200px]">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                    LinkedIn URL (Primary)
                  </label>
                  <input
                    type="url"
                    value={resumeData.profile.linkedin || ''}
                    onChange={(e) =>
                      onChange(
                        updateConvenienceProfileLink(resumeData, 'linkedin', e.target.value)
                      )
                    }
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] focus:outline-none focus:ring-1 focus:ring-[#121212]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('links')}
                  className="px-3 py-2 bg-[#F4F1EA] hover:bg-[#EAE6DC] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer"
                >
                  Manage All Links ({(resumeData.links ?? []).length}) →
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Executive Summary */}
        {activeTab === 'summary' && (
          <div className="max-w-3xl space-y-6">
            <div className="border-b border-[#121212] pb-3">
              <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-1">
                EXECUTIVE SUMMARY
              </span>
              <h3 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
                Executive Positioning Summary
              </h3>
              <p className="font-editorial-body text-sm text-[#121212]/70 italic mt-0.5">
                High-level positioning statement persisted in canonical commits.
              </p>
            </div>

            <div className="bg-[#FAF8F5] border border-[#121212] p-5 shadow-[3px_3px_0px_0px_#121212] space-y-3">
              <label
                htmlFor="resume-summary-textarea"
                className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1"
              >
                Summary Body
              </label>
              <textarea
                id="resume-summary-textarea"
                rows={6}
                value={resumeData.summary.text}
                onChange={(e) =>
                  updateSection('summary', { ...resumeData.summary, text: e.target.value })
                }
                className="w-full bg-[#FAF8F5] border border-[#121212] p-3 text-sm text-[#121212] font-editorial-body focus:outline-none focus:ring-1 focus:ring-[#121212] leading-relaxed"
              />
              <div className="flex justify-between items-center text-[10px] font-mono text-[#121212]/60">
                <span>Aim for 2–4 concise, evidence-grounded sentences.</span>
                <span>{resumeData.summary.text.split(/\s+/).filter(Boolean).length} words</span>
              </div>
            </div>
          </div>
        )}

        {/* Authoritative Profile Links */}
        {activeTab === 'links' && (
          <LinksEditorPanel
            links={resumeData.links ?? []}
            onChangeLinks={handleAuthoritativeLinksChange}
          />
        )}

        {/* Work Experience */}
        {activeTab === 'experience' && (
          <div className="max-w-4xl space-y-6">
            <div className="border-b border-[#121212] pb-3 flex justify-between items-baseline">
              <div>
                <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-1">
                  CHRONOLOGICAL EXPERIENCE
                </span>
                <h3 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
                  Work Experience
                </h3>
                <p className="font-editorial-body text-sm text-[#121212]/70 italic mt-0.5">
                  Immutable-ID entities supporting bullet reordering and tech stack tags.
                </p>
              </div>
              <button
                type="button"
                onClick={addExperience}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Position</span>
              </button>
            </div>

            <div className="space-y-5">
              {resumeData.experience.map((exp, index) => (
                <div
                  key={exp.id}
                  className="bg-[#FAF8F5] border border-[#121212] p-5 shadow-[3px_3px_0px_0px_#121212] space-y-4"
                >
                  <EntityCardHeader
                    idBadge={exp.id}
                    title={exp.company}
                    index={index}
                    total={resumeData.experience.length}
                    entityNoun="Position"
                    onMoveUp={() =>
                      updateSection('experience', moveArrayItem(resumeData.experience, index, -1))
                    }
                    onMoveDown={() =>
                      updateSection('experience', moveArrayItem(resumeData.experience, index, 1))
                    }
                    onDelete={() =>
                      updateSection('experience', removeArrayItem(resumeData.experience, index))
                    }
                  />

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                        Company / Organization *
                      </label>
                      <input
                        type="text"
                        value={exp.company}
                        onChange={(e) =>
                          updateSection(
                            'experience',
                            updateArrayItem(resumeData.experience, index, (cur) => ({
                              ...cur,
                              company: e.target.value,
                            }))
                          )
                        }
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                        Job Title / Position *
                      </label>
                      <input
                        type="text"
                        value={exp.role}
                        onChange={(e) =>
                          updateSection(
                            'experience',
                            updateArrayItem(resumeData.experience, index, (cur) => ({
                              ...cur,
                              role: e.target.value,
                            }))
                          )
                        }
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                        Location
                      </label>
                      <input
                        type="text"
                        value={exp.location}
                        onChange={(e) =>
                          updateSection(
                            'experience',
                            updateArrayItem(resumeData.experience, index, (cur) => ({
                              ...cur,
                              location: e.target.value,
                            }))
                          )
                        }
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                        Start Date
                      </label>
                      <input
                        type="text"
                        value={exp.startDate}
                        onChange={(e) =>
                          updateSection(
                            'experience',
                            updateArrayItem(resumeData.experience, index, (cur) => ({
                              ...cur,
                              startDate: e.target.value,
                            }))
                          )
                        }
                        placeholder="2023-01"
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] font-mono"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212]">
                          End Date
                        </label>
                        <label className="flex items-center gap-1 text-[10px] font-sans text-[#121212] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(exp.current)}
                            onChange={(e) =>
                              updateSection(
                                'experience',
                                updateArrayItem(resumeData.experience, index, (cur) => ({
                                  ...cur,
                                  current: e.target.checked,
                                  endDate: e.target.checked ? '' : cur.endDate,
                                }))
                              )
                            }
                          />
                          <span>Current Role</span>
                        </label>
                      </div>
                      <input
                        type="text"
                        value={exp.endDate}
                        disabled={Boolean(exp.current)}
                        onChange={(e) =>
                          updateSection(
                            'experience',
                            updateArrayItem(resumeData.experience, index, (cur) => ({
                              ...cur,
                              endDate: e.target.value,
                            }))
                          )
                        }
                        placeholder={exp.current ? 'Present' : '2025-12'}
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] font-mono disabled:bg-[#EAE6DC]"
                      />
                    </div>
                    <CommaListInput
                      label="Technologies (Comma-separated)"
                      values={exp.techStack}
                      onChange={(nextTech) =>
                        updateSection(
                          'experience',
                          updateArrayItem(resumeData.experience, index, (cur) => ({
                            ...cur,
                            techStack: nextTech,
                          }))
                        )
                      }
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                      Role Overview / Description
                    </label>
                    <textarea
                      rows={2}
                      value={exp.description || ''}
                      onChange={(e) =>
                        updateSection(
                          'experience',
                          updateArrayItem(resumeData.experience, index, (cur) => ({
                            ...cur,
                            description: e.target.value,
                          }))
                        )
                      }
                      className="w-full bg-[#FAF8F5] border border-[#121212] p-2 text-xs text-[#121212]"
                    />
                  </div>

                  <BulletListEditor
                    label="Accomplishments & Highlights"
                    addLabel="Add Bullet Point"
                    bullets={exp.bullets}
                    onChange={(nextBullets) =>
                      updateSection(
                        'experience',
                        updateArrayItem(resumeData.experience, index, (cur) => ({
                          ...cur,
                          bullets: nextBullets,
                        }))
                      )
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Technical Projects */}
        {activeTab === 'projects' && (
          <div className="max-w-4xl space-y-6">
            <div className="border-b border-[#121212] pb-3 flex justify-between items-baseline">
              <div>
                <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-1">
                  PROJECTS
                </span>
                <h3 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
                  Technical & Research Projects
                </h3>
              </div>
              <button
                type="button"
                onClick={addProject}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Project</span>
              </button>
            </div>

            <div className="space-y-5">
              {resumeData.projects.map((proj, index) => (
                <div
                  key={proj.id}
                  className="bg-[#FAF8F5] border border-[#121212] p-5 shadow-[3px_3px_0px_0px_#121212] space-y-4"
                >
                  <EntityCardHeader
                    idBadge={proj.id}
                    title={proj.name}
                    index={index}
                    total={resumeData.projects.length}
                    entityNoun="Project"
                    onMoveUp={() =>
                      updateSection('projects', moveArrayItem(resumeData.projects, index, -1))
                    }
                    onMoveDown={() =>
                      updateSection('projects', moveArrayItem(resumeData.projects, index, 1))
                    }
                    onDelete={() =>
                      updateSection('projects', removeArrayItem(resumeData.projects, index))
                    }
                  />

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                        Project Name *
                      </label>
                      <input
                        type="text"
                        value={proj.name}
                        onChange={(e) =>
                          updateSection(
                            'projects',
                            updateArrayItem(resumeData.projects, index, (cur) => ({
                              ...cur,
                              name: e.target.value,
                            }))
                          )
                        }
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                        Role
                      </label>
                      <input
                        type="text"
                        value={proj.role || ''}
                        onChange={(e) =>
                          updateSection(
                            'projects',
                            updateArrayItem(resumeData.projects, index, (cur) => ({
                              ...cur,
                              role: e.target.value,
                            }))
                          )
                        }
                        placeholder="Creator, Core Contributor..."
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                        Tagline / One-Liner
                      </label>
                      <input
                        type="text"
                        value={proj.tagline}
                        onChange={(e) =>
                          updateSection(
                            'projects',
                            updateArrayItem(resumeData.projects, index, (cur) => ({
                              ...cur,
                              tagline: e.target.value,
                            }))
                          )
                        }
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                    <div>
                      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                        Live / Project URL
                      </label>
                      <input
                        type="url"
                        value={proj.url || ''}
                        onChange={(e) =>
                          updateSection(
                            'projects',
                            updateArrayItem(resumeData.projects, index, (cur) => ({
                              ...cur,
                              url: e.target.value,
                            }))
                          )
                        }
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                        GitHub / Repo URL
                      </label>
                      <input
                        type="url"
                        value={proj.githubUrl || ''}
                        onChange={(e) =>
                          updateSection(
                            'projects',
                            updateArrayItem(resumeData.projects, index, (cur) => ({
                              ...cur,
                              githubUrl: e.target.value,
                            }))
                          )
                        }
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                        Start Date
                      </label>
                      <input
                        type="text"
                        value={proj.startDate || ''}
                        onChange={(e) =>
                          updateSection(
                            'projects',
                            updateArrayItem(resumeData.projects, index, (cur) => ({
                              ...cur,
                              startDate: e.target.value,
                            }))
                          )
                        }
                        placeholder="2024-01"
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212]"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212]">
                          End Date
                        </label>
                        <label className="flex items-center gap-1 text-[10px] font-sans text-[#121212] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(proj.isCurrent)}
                            onChange={(e) =>
                              updateSection(
                                'projects',
                                updateArrayItem(resumeData.projects, index, (cur) => ({
                                  ...cur,
                                  isCurrent: e.target.checked,
                                  endDate: e.target.checked ? '' : cur.endDate,
                                }))
                              )
                            }
                          />
                          <span>Active</span>
                        </label>
                      </div>
                      <input
                        type="text"
                        value={proj.endDate || ''}
                        disabled={Boolean(proj.isCurrent)}
                        onChange={(e) =>
                          updateSection(
                            'projects',
                            updateArrayItem(resumeData.projects, index, (cur) => ({
                              ...cur,
                              endDate: e.target.value,
                            }))
                          )
                        }
                        placeholder={proj.isCurrent ? 'Present' : '2024-06'}
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212] disabled:bg-[#EAE6DC]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                      Project Description
                    </label>
                    <textarea
                      rows={2}
                      value={proj.description || ''}
                      onChange={(e) =>
                        updateSection(
                          'projects',
                          updateArrayItem(resumeData.projects, index, (cur) => ({
                            ...cur,
                            description: e.target.value,
                          }))
                        )
                      }
                      className="w-full bg-[#FAF8F5] border border-[#121212] p-2 text-xs text-[#121212]"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <CommaListInput
                      label="Tech Stack (Comma-separated)"
                      values={proj.techStack}
                      onChange={(nextTech) =>
                        updateSection(
                          'projects',
                          updateArrayItem(resumeData.projects, index, (cur) => ({
                            ...cur,
                            techStack: nextTech,
                          }))
                        )
                      }
                    />
                    <CommaListInput
                      label="Key Metrics (Comma-separated)"
                      values={proj.metrics ?? []}
                      onChange={(nextMetrics) =>
                        updateSection(
                          'projects',
                          updateArrayItem(resumeData.projects, index, (cur) => ({
                            ...cur,
                            metrics: nextMetrics,
                          }))
                        )
                      }
                    />
                  </div>

                  <BulletListEditor
                    label="Technical Highlights"
                    addLabel="Add Highlight"
                    bullets={proj.bullets}
                    onChange={(nextBullets) =>
                      updateSection(
                        'projects',
                        updateArrayItem(resumeData.projects, index, (cur) => ({
                          ...cur,
                          bullets: nextBullets,
                        }))
                      )
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Skills & Categories */}
        {activeTab === 'skills' && (
          <div className="max-w-4xl space-y-6">
            <div className="border-b border-[#121212] pb-3 flex justify-between items-baseline">
              <div>
                <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-1">
                  SKILLS REGISTRY
                </span>
                <h3 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
                  Skill Categories & Proficiency
                </h3>
                <p className="font-editorial-body text-sm text-[#121212]/70 italic mt-0.5">
                  Organize technical competencies; set level or leave unspecified.
                </p>
              </div>
              <button
                type="button"
                onClick={addSkillCategory}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Category</span>
              </button>
            </div>

            <div className="space-y-5">
              {resumeData.skillCategories.map((cat, cIdx) => (
                <div
                  key={cat.id}
                  className="bg-[#FAF8F5] border border-[#121212] p-5 shadow-[3px_3px_0px_0px_#121212] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#121212]/30 pb-2">
                    <input
                      type="text"
                      value={cat.categoryName}
                      placeholder="Category Name *"
                      onChange={(e) =>
                        updateSection(
                          'skillCategories',
                          updateArrayItem(resumeData.skillCategories, cIdx, (cur) => ({
                            ...cur,
                            categoryName: e.target.value,
                          }))
                        )
                      }
                      className="flex-1 bg-transparent font-serif-display font-bold italic text-base text-[#121212] focus:outline-none focus:underline"
                    />
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={cIdx === 0}
                        onClick={() =>
                          updateSection(
                            'skillCategories',
                            moveArrayItem(resumeData.skillCategories, cIdx, -1)
                          )
                        }
                        className="p-1 text-[#121212]/60 hover:text-[#121212] disabled:opacity-30 cursor-pointer"
                        aria-label={`Move category ${cat.categoryName || cIdx + 1} up`}
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={cIdx === resumeData.skillCategories.length - 1}
                        onClick={() =>
                          updateSection(
                            'skillCategories',
                            moveArrayItem(resumeData.skillCategories, cIdx, 1)
                          )
                        }
                        className="p-1 text-[#121212]/60 hover:text-[#121212] disabled:opacity-30 cursor-pointer"
                        aria-label={`Move category ${cat.categoryName || cIdx + 1} down`}
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSection(
                            'skillCategories',
                            removeArrayItem(resumeData.skillCategories, cIdx)
                          )
                        }
                        className="text-[#121212]/50 hover:text-red-700 p-1 cursor-pointer"
                        aria-label={`Delete category ${cat.categoryName || cIdx + 1}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {cat.skills.map((skill, sIdx) => (
                      <div
                        key={skill.id || `${cat.id}-s-${sIdx}`}
                        className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center bg-[#F4F1EA] p-2.5 border border-[#121212]/30 text-xs"
                      >
                        <div className="md:col-span-6">
                          <input
                            type="text"
                            value={skill.name}
                            onChange={(e) =>
                              updateSection(
                                'skillCategories',
                                updateArrayItem(resumeData.skillCategories, cIdx, (cur) => ({
                                  ...cur,
                                  skills: updateArrayItem(cur.skills, sIdx, (sk) => ({
                                    ...sk,
                                    name: e.target.value,
                                  })),
                                }))
                              )
                            }
                            placeholder="Skill Name *"
                            className="w-full bg-[#FAF8F5] border border-[#121212] px-2 py-1 text-[#121212] font-mono text-xs focus:outline-none"
                          />
                        </div>

                        <div className="md:col-span-4">
                          <select
                            value={skill.level ?? ''}
                            aria-label={`Skill level for ${skill.name || `skill ${sIdx + 1}`}`}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const nextLevel: SkillItem['level'] =
                                raw === ''
                                  ? null
                                  : (raw as 'Expert' | 'Proficient' | 'Familiar');
                              updateSection(
                                'skillCategories',
                                updateArrayItem(resumeData.skillCategories, cIdx, (cur) => ({
                                  ...cur,
                                  skills: updateArrayItem(cur.skills, sIdx, (sk) => ({
                                    ...sk,
                                    level: nextLevel,
                                  })),
                                }))
                              );
                            }}
                            className="w-full bg-[#FAF8F5] border border-[#121212] px-2 py-1 text-[#121212] text-xs focus:outline-none font-sans font-medium"
                          >
                            <option value="">Unspecified</option>
                            <option value="Expert">Expert</option>
                            <option value="Proficient">Proficient</option>
                            <option value="Familiar">Familiar</option>
                          </select>
                        </div>

                        <div className="md:col-span-2 flex justify-end gap-1">
                          <button
                            type="button"
                            disabled={sIdx === 0}
                            onClick={() =>
                              updateSection(
                                'skillCategories',
                                updateArrayItem(resumeData.skillCategories, cIdx, (cur) => ({
                                  ...cur,
                                  skills: moveArrayItem(cur.skills, sIdx, -1),
                                }))
                              )
                            }
                            className="text-[#121212]/50 hover:text-[#121212] disabled:opacity-30 p-1 cursor-pointer"
                            aria-label={`Move skill ${skill.name || sIdx + 1} up`}
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={sIdx === cat.skills.length - 1}
                            onClick={() =>
                              updateSection(
                                'skillCategories',
                                updateArrayItem(resumeData.skillCategories, cIdx, (cur) => ({
                                  ...cur,
                                  skills: moveArrayItem(cur.skills, sIdx, 1),
                                }))
                              )
                            }
                            className="text-[#121212]/50 hover:text-[#121212] disabled:opacity-30 p-1 cursor-pointer"
                            aria-label={`Move skill ${skill.name || sIdx + 1} down`}
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateSection(
                                'skillCategories',
                                updateArrayItem(resumeData.skillCategories, cIdx, (cur) => ({
                                  ...cur,
                                  skills: removeArrayItem(cur.skills, sIdx),
                                }))
                              )
                            }
                            className="text-[#121212]/40 hover:text-red-700 p-1 cursor-pointer"
                            aria-label={`Delete skill ${skill.name || sIdx + 1}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}

                    <button
                      type="button"
                      onClick={() =>
                        updateSection(
                          'skillCategories',
                          updateArrayItem(resumeData.skillCategories, cIdx, (cur) => ({
                            ...cur,
                            skills: [
                              ...cur.skills,
                              { id: createTempEntityId('skill'), name: '', level: null },
                            ],
                          }))
                        )
                      }
                      className="text-xs font-sans font-bold uppercase tracking-wider text-[#121212] hover:underline flex items-center gap-1 pt-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Skill Entry
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Education */}
        {activeTab === 'education' && (
          <EducationEditorPanel
            education={resumeData.education}
            onChange={(next) => updateSection('education', next)}
          />
        )}

        {/* Certifications, Achievements & Publications */}
        {(activeTab === 'certifications' ||
          activeTab === 'achievements' ||
          activeTab === 'publications') && (
          <SecondarySectionsPanel
            activeTab={activeTab}
            certifications={resumeData.certifications}
            achievements={resumeData.achievements}
            publications={resumeData.publications}
            onChangeCertifications={(next) => updateSection('certifications', next)}
            onChangeAchievements={(next) => updateSection('achievements', next)}
            onChangePublications={(next) => updateSection('publications', next)}
          />
        )}

        {/* Active Custom Section */}
        {activeCustomSection && (
          <CustomSectionsEditor
            section={activeCustomSection}
            onUpdateSection={handleUpdateCustomSection}
            onDeleteSection={() => handleDeleteCustomSection(activeCustomSection.id)}
          />
        )}
      </main>
    </div>
  );
};
