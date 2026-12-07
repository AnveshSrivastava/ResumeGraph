import React from 'react';
import {
  GitBranch,
  GitCommit,
  GitMerge,
  FileCode,
  Sparkles,
  BarChart3,
  Briefcase,
  BookOpen,
  Plus,
  ArrowRightLeft,
  ChevronDown,
  User,
  RotateCcw,
  Home,
  Sliders,
  Layers,
  Lock,
  LogOut,
  ShieldOff,
  Trash2,
  Upload,
  FilePlus2,
  Save
} from 'lucide-react';
import { ResumeBranch, ResumeVersion } from '../types/resume';
import type { ApiResumeSummary } from '../types/api';
import { MilestoneId } from '../config/milestone';

interface HeaderProps {
  userName?: string;
  userEmail?: string;
  candidateTitle?: string;
  resumes: ApiResumeSummary[];
  activeResumeId: string;
  onSelectResume: (resumeId: string) => void;
  onSaveAsNewResume: () => void;
  onImportResumeFile: (file: File) => void;
  onDeleteCurrentResume: () => void;
  onLogout: () => void;
  onLogoutAll: () => void;
  isBusy?: boolean;
  branches: ResumeBranch[];
  currentBranch: ResumeBranch;
  currentVersion: ResumeVersion;
  onOpenJdModal: () => void;
  onOpenAnalytics: () => void;
  onOpenTracker: () => void;
  onOpenResearch: () => void;
  onOpenOnboarding: () => void;
  onOpenOnboardingWizard: () => void;
  onNavigateLanding: () => void;
  activeView: 'editor' | 'preview' | 'diff' | 'tracker' | 'analytics';
  setActiveView: (view: 'editor' | 'preview' | 'diff' | 'tracker' | 'analytics') => void;
  hasUncommittedChanges: boolean;
  milestone: MilestoneId;
  onOpenMilestoneModal: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  userName = 'Candidate',
  userEmail = '',
  candidateTitle = 'Software Engineer',
  resumes,
  activeResumeId,
  onSelectResume,
  onSaveAsNewResume,
  onImportResumeFile,
  onDeleteCurrentResume,
  onLogout,
  onLogoutAll,
  isBusy = false,
  branches: _branches,
  currentBranch,
  currentVersion,
  onOpenJdModal,
  onOpenResearch,
  onOpenOnboarding,
  onOpenOnboardingWizard,
  onNavigateLanding,
  activeView,
  setActiveView,
  hasUncommittedChanges,
  milestone,
  onOpenMilestoneModal
}) => {
  const [resumeMenuOpen, setResumeMenuOpen] = React.useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  return (
    <header className="border-b border-[#121212] bg-[#F4F1EA] sticky top-0 z-40 px-4 md:px-8 py-3.5 transition-all">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
        {/* Brand & Project Identity */}
        <div className="flex items-center gap-3">
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="font-sans text-[9px] font-bold uppercase tracking-[0.3em] text-[#121212]/60">
                ARCHIVE · VOL. VIII
              </span>
              <button
                onClick={onOpenMilestoneModal}
                className="font-mono text-[9px] uppercase px-1.5 py-0.5 bg-[#264634] text-[#FAF8F5] font-semibold tracking-wider hover:bg-[#1b3225] transition-colors flex items-center gap-1 cursor-pointer"
                title="View Active Milestone Scope (Showcase 1)"
              >
                <Layers className="w-2.5 h-2.5 text-[#E5C378]" />
                <span>{milestone === 'showcase-1' ? 'Showcase 1' : 'Full Engine'}</span>
              </button>
            </div>
            <div className="flex items-baseline gap-2">
              <button
                onClick={onNavigateLanding}
                className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212] hover:opacity-80 transition-opacity text-left cursor-pointer"
                title="Return to Landing Page"
              >
                ResumeFlow
              </button>
              <span className="text-[11px] font-sans text-[#121212]/70 hidden sm:inline italic">
                / {userName}
              </span>
            </div>
          </div>

          <div className="h-6 w-[1px] bg-[#121212]/20 hidden md:block" />

          {/* User Profile & Workspace Switcher Menu */}
          <div className="relative">
            <button
              onClick={() => setProfileMenuOpen(!profileMenuOpen)}
              className="flex items-center gap-1.5 text-[10px] font-sans font-bold uppercase tracking-[0.15em] text-[#121212] bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] px-2.5 py-1.5 transition-all shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
              title="Profile & Workspace Settings"
            >
              <User className="w-3 h-3 text-[#264634]" />
              <span className="max-w-[100px] truncate">{userName}</span>
              <ChevronDown className="w-2.5 h-2.5 text-[#121212]/60" />
            </button>

            {profileMenuOpen && (
              <div
                className="absolute left-0 mt-1.5 w-64 bg-[#FAF8F5] border border-[#121212] shadow-[4px_4px_0px_0px_#121212] z-50 py-1.5 animate-fadeIn"
                onMouseLeave={() => setProfileMenuOpen(false)}
              >
                <div className="px-3 py-2 border-b border-[#121212]/10 bg-[#F4F1EA]">
                  <span className="font-sans text-[9px] font-bold uppercase tracking-[0.2em] text-[#121212]/60 block">
                    AUTHENTICATED ACCOUNT
                  </span>
                  <p className="font-serif-display font-bold italic text-sm text-[#121212]">{userName}</p>
                  {userEmail && (
                    <p className="font-mono text-[11px] text-[#121212]/70 truncate">{userEmail}</p>
                  )}
                  <p className="font-editorial-body text-xs text-[#121212]/70 italic">{candidateTitle}</p>
                </div>

                <div className="py-1">
                  <button
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onOpenOnboardingWizard();
                    }}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-[#EAE6DC] flex items-center gap-2 text-[#121212] cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-[#264634]" />
                    <span>New Resume (Setup Wizard)</span>
                  </button>

                  <button
                    onClick={() => {
                      setProfileMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-[#EAE6DC] flex items-center gap-2 text-[#121212] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#946B12]" />
                    <span>Import PDF / DOCX Resume</span>
                  </button>

                  <button
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onNavigateLanding();
                    }}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-[#EAE6DC] flex items-center gap-2 text-[#121212] cursor-pointer"
                  >
                    <Home className="w-3.5 h-3.5" />
                    <span>Landing Page</span>
                  </button>

                  <div className="my-1 border-t border-[#121212]/10" />

                  <button
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-[#EAE6DC] flex items-center gap-2 text-[#121212] font-semibold cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>

                  <button
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onLogoutAll();
                    }}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-[#FEF2F2] flex items-center gap-2 text-[#991B1B] font-semibold cursor-pointer"
                  >
                    <ShieldOff className="w-3.5 h-3.5" />
                    <span>Sign Out All Devices</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Quick Guide Trigger */}
          <button
            onClick={onOpenOnboarding}
            className="flex items-center gap-1.5 text-[10px] font-sans font-bold uppercase tracking-[0.15em] text-[#121212] bg-[#FAF8F5] hover:bg-[#121212] hover:text-[#F4F1EA] border border-[#121212] px-2.5 py-1.5 transition-all shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
            title="Open Intro Onboarding & Architecture Tour"
          >
            <Sparkles className="w-3 h-3 text-[#946B12]" />
            <span>Guide</span>
          </button>

          {/* Research Spec Trigger */}
          <button
            onClick={onOpenResearch}
            className="hidden lg:flex items-center gap-1.5 text-[10px] font-sans font-bold uppercase tracking-[0.15em] text-[#121212]/80 bg-[#FAF8F5] hover:bg-[#121212] hover:text-[#F4F1EA] border border-[#121212]/40 px-2.5 py-1.5 transition-all shadow-[2px_2px_0px_0px_#121212]"
            title="View Undergraduate Research Specification (RQ1-RQ5)"
          >
            <BookOpen className="w-3 h-3" />
            <span>Research</span>
          </button>
        </div>

        {/* Hidden PDF/DOCX File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onImportResumeFile(file);
          }}
          className="hidden"
        />

        {/* PostgreSQL Resume Switcher & Save Controls */}
        <div className="flex items-center gap-2">
          {/* Owned Resumes Dropdown */}
          <div className="relative">
            <button
              onClick={() => setResumeMenuOpen(!resumeMenuOpen)}
              className="flex items-center gap-2 px-3 py-1.5 bg-[#FAF8F5] border border-[#121212] hover:bg-[#EAE6DC] text-xs font-mono text-[#121212] transition-all shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
              title="Switch active PostgreSQL resume or create/import a new one"
            >
              <GitBranch className="w-3.5 h-3.5 text-[#121212]" />
              <span className="font-mono font-bold text-[#121212] max-w-[140px] truncate">
                {resumes.find((r) => r.id === activeResumeId)?.title || currentBranch.name}
              </span>
              <span className="text-[#121212]/60 text-[10px] font-sans hidden lg:inline uppercase tracking-wider">
                ({currentBranch.name})
              </span>
              <ChevronDown className="w-3 h-3 text-[#121212]/70 ml-0.5" />
            </button>

            {resumeMenuOpen && (
              <div
                className="absolute left-0 mt-1.5 w-72 bg-[#FAF8F5] border border-[#121212] shadow-[4px_4px_0px_0px_#121212] z-50 py-1.5 animate-fadeIn"
                onMouseLeave={() => setResumeMenuOpen(false)}
              >
                <div className="px-3 py-2 text-[10px] font-sans font-bold uppercase tracking-[0.2em] text-[#121212] border-b border-[#121212] flex justify-between items-center bg-[#F4F1EA]">
                  <span>Your Resumes ({resumes.length})</span>
                  <button
                    onClick={() => {
                      setResumeMenuOpen(false);
                      onOpenOnboardingWizard();
                    }}
                    className="text-[#121212] hover:underline flex items-center gap-1 font-sans text-[10px] font-bold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> New
                  </button>
                </div>

                <div className="max-h-60 overflow-y-auto py-1">
                  {resumes.map((r) => (
                    <button
                      key={r.id}
                      disabled={isBusy}
                      onClick={() => {
                        onSelectResume(r.id);
                        setResumeMenuOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2 flex items-center justify-between hover:bg-[#EAE6DC] transition-colors text-xs cursor-pointer ${
                        r.id === activeResumeId ? 'bg-[#121212] text-[#F4F1EA]' : 'text-[#121212]'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <p className="font-sans font-bold text-xs truncate">{r.title}</p>
                        <p
                          className={`text-[10px] font-mono ${
                            r.id === activeResumeId ? 'text-[#F4F1EA]/70' : 'text-[#121212]/60'
                          }`}
                        >
                          Updated {new Date(r.updatedAt).toLocaleDateString()}
                        </p>
                      </div>
                      {r.id === activeResumeId && (
                        <span className="text-[9px] font-mono border border-[#F4F1EA] px-1 py-0.2 tracking-wider shrink-0">
                          ACTIVE
                        </span>
                      )}
                    </button>
                  ))}
                </div>

                <div className="border-t border-[#121212]/15 pt-1 mt-1">
                  <button
                    disabled={isBusy}
                    onClick={() => {
                      setResumeMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-[#EAE6DC] flex items-center gap-2 text-[#121212] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#264634]" />
                    <span>Import PDF / DOCX Resume</span>
                  </button>
                  <button
                    disabled={isBusy || !activeResumeId}
                    onClick={() => {
                      setResumeMenuOpen(false);
                      onDeleteCurrentResume();
                    }}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-[#FEF2F2] flex items-center gap-2 text-[#991B1B] cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Current Resume</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Root Commit ID (Read-Only in Phase 3) */}
          <span
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#121212]/40 text-xs font-mono text-[#121212]/80"
            title={`Backend commit ${currentVersion.id} (Branch/commit creation arrives in Phase 4)`}
          >
            <GitCommit className="w-3.5 h-3.5 text-[#121212]/70" />
            <span className="font-bold">{currentVersion.id.slice(0, 8)}</span>
          </span>

          {/* Save as New Resume (creates an independent resume row in PostgreSQL) */}
          <button
            disabled={isBusy}
            onClick={onSaveAsNewResume}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] transition-all shadow-[2px_2px_0px_0px_#121212] cursor-pointer disabled:opacity-60 ${
              hasUncommittedChanges
                ? 'bg-[#121212] text-[#F4F1EA] hover:bg-[#2A2A2A] ring-1 ring-[#121212]'
                : 'bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212]'
            }`}
            title="Save current editor snapshot as an independent resume in PostgreSQL"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{hasUncommittedChanges ? 'Save as New Resume *' : 'Save Copy'}</span>
          </button>
        </div>

        {/* View Mode Navigation Tabs */}
        <div className="flex items-center bg-[#FAF8F5] border border-[#121212] p-0.5 shadow-[2px_2px_0px_0px_#121212]">
          <button
            onClick={() => setActiveView('editor')}
            className={`px-3 py-1.5 font-sans text-[10px] font-bold uppercase tracking-[0.15em] transition-all flex items-center gap-1.5 ${
              activeView === 'editor'
                ? 'bg-[#121212] text-[#F4F1EA]'
                : 'text-[#121212]/60 hover:text-[#121212] hover:bg-[#EAE6DC]'
            }`}
          >
            <FileCode className="w-3 h-3" />
            <span>Editor</span>
          </button>
          <button
            onClick={() => setActiveView('preview')}
            className={`px-3 py-1.5 font-sans text-[10px] font-bold uppercase tracking-[0.15em] transition-all flex items-center gap-1.5 ${
              activeView === 'preview'
                ? 'bg-[#121212] text-[#F4F1EA]'
                : 'text-[#121212]/60 hover:text-[#121212] hover:bg-[#EAE6DC]'
            }`}
          >
            <span>Preview</span>
          </button>
          <button
            onClick={() => setActiveView('diff')}
            className={`px-3 py-1.5 font-sans text-[10px] font-bold uppercase tracking-[0.15em] transition-all flex items-center gap-1.5 ${
              activeView === 'diff'
                ? 'bg-[#121212] text-[#F4F1EA]'
                : 'text-[#121212]/60 hover:text-[#121212] hover:bg-[#EAE6DC]'
            }`}
          >
            <ArrowRightLeft className="w-3 h-3" />
            <span>Diff</span>
            {milestone === 'showcase-1' && (
              <span className="text-[8px] font-mono uppercase px-1 py-0.2 bg-[#946B12]/15 text-[#946B12] font-semibold border border-[#946B12]/30">
                S2
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveView('tracker')}
            className={`px-3 py-1.5 font-sans text-[10px] font-bold uppercase tracking-[0.15em] transition-all flex items-center gap-1.5 ${
              activeView === 'tracker'
                ? 'bg-[#121212] text-[#F4F1EA]'
                : 'text-[#121212]/60 hover:text-[#121212] hover:bg-[#EAE6DC]'
            }`}
          >
            <Briefcase className="w-3 h-3" />
            <span className="hidden sm:inline">Applications</span>
            {milestone === 'showcase-1' && (
              <span className="text-[8px] font-mono uppercase px-1 py-0.2 bg-[#946B12]/15 text-[#946B12] font-semibold border border-[#946B12]/30">
                S2
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveView('analytics')}
            className={`px-3 py-1.5 font-sans text-[10px] font-bold uppercase tracking-[0.15em] transition-all flex items-center gap-1.5 ${
              activeView === 'analytics'
                ? 'bg-[#121212] text-[#F4F1EA]'
                : 'text-[#121212]/60 hover:text-[#121212] hover:bg-[#EAE6DC]'
            }`}
          >
            <BarChart3 className="w-3 h-3" />
            <span className="hidden sm:inline">Analytics</span>
            {milestone === 'showcase-1' && (
              <span className="text-[8px] font-mono uppercase px-1 py-0.2 bg-[#946B12]/15 text-[#946B12] font-semibold border border-[#946B12]/30">
                S2
              </span>
            )}
          </button>
        </div>

        {/* Action Tools: JD AI Optimization (Merge arrives in Phase 4) */}
        <div className="flex items-center gap-2">
          <button
            disabled
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5]/60 text-[#121212]/45 border border-[#121212]/30 text-xs font-sans font-bold uppercase tracking-[0.1em] cursor-not-allowed"
            title="3-Way Semantic Branch Merge is scheduled for Phase 4"
          >
            <GitMerge className="w-3.5 h-3.5" />
            <span>Merge</span>
            <span className="text-[8px] font-mono uppercase px-1 py-0.2 bg-[#121212]/10 text-[#121212]/60 border border-[#121212]/20">
              P4
            </span>
          </button>

          <button
            onClick={onOpenJdModal}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-[0.15em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] transition-all cursor-pointer"
            title="AI Job Description Parser & Incremental Optimization"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#E5C378]" />
            <span>JD Match & ATS</span>
          </button>
        </div>
      </div>
    </header>
  );
};

