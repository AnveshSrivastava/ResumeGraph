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
  totalCommitsCount: number;
  onSelectBranch: (branchId: string) => void;
  onOpenBranchManager: () => void;
  onOpenCommitModal: () => void;
  onOpenVersionTree: () => void;
  onOpenMergeModal: () => void;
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
  branches,
  currentBranch,
  currentVersion,
  totalCommitsCount,
  onSelectBranch,
  onOpenBranchManager,
  onOpenCommitModal,
  onOpenVersionTree,
  onOpenMergeModal,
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
  const [branchMenuOpen, setBranchMenuOpen] = React.useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  return (
    <header className="no-print print:hidden border-b border-[#121212] bg-[#F4F1EA] sticky top-0 z-40 px-4 md:px-8 py-3.5 transition-all">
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

        {/* PostgreSQL Resume Switcher, Branch Selector & Commit Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Owned Resumes Dropdown */}
          <div className="relative">
            <button
              onClick={() => setResumeMenuOpen(!resumeMenuOpen)}
              className="flex items-center gap-2 px-3 py-1.5 bg-[#FAF8F5] border border-[#121212] hover:bg-[#EAE6DC] text-xs font-mono text-[#121212] transition-all shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
              title="Switch active PostgreSQL resume or create/import a new one"
            >
              <Layers className="w-3.5 h-3.5 text-[#121212]" />
              <span className="font-mono font-bold text-[#121212] max-w-[130px] truncate">
                {resumes.find((r) => r.id === activeResumeId)?.title || currentBranch.name}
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

          {/* Active Branch Switcher */}
          <div className="relative">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setBranchMenuOpen(!branchMenuOpen)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#121212] hover:bg-[#EAE6DC] text-xs font-mono text-[#121212] transition-all shadow-[2px_2px_0px_0px_#121212] cursor-pointer disabled:opacity-60"
              title="Switch active branch or fork a new branch"
            >
              <span
                className="w-2 h-2 border border-[#121212] shrink-0"
                style={{ backgroundColor: currentBranch.color }}
              />
              <GitBranch className="w-3.5 h-3.5 text-[#121212]" />
              <span className="font-bold max-w-[110px] truncate">{currentBranch.name}</span>
              <ChevronDown className="w-3 h-3 text-[#121212]/70" />
            </button>

            {branchMenuOpen && (
              <div
                className="absolute left-0 mt-1.5 w-64 bg-[#FAF8F5] border border-[#121212] shadow-[4px_4px_0px_0px_#121212] z-50 py-1.5 animate-fadeIn"
                onMouseLeave={() => setBranchMenuOpen(false)}
              >
                <div className="px-3 py-2 text-[10px] font-sans font-bold uppercase tracking-[0.2em] text-[#121212] border-b border-[#121212] flex justify-between items-center bg-[#F4F1EA]">
                  <span>Branches ({branches.length})</span>
                  <button
                    type="button"
                    onClick={() => {
                      setBranchMenuOpen(false);
                      onOpenBranchManager();
                    }}
                    className="text-[#121212] hover:underline flex items-center gap-1 font-sans text-[10px] font-bold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Manage / Fork
                  </button>
                </div>

                <div className="max-h-52 overflow-y-auto py-1">
                  {branches.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setBranchMenuOpen(false);
                        if (b.id !== currentBranch.id) {
                          onSelectBranch(b.id);
                        }
                      }}
                      className={`w-full text-left px-3 py-2 flex items-center justify-between text-xs cursor-pointer ${
                        b.id === currentBranch.id
                          ? 'bg-[#121212] text-[#F4F1EA]'
                          : 'text-[#121212] hover:bg-[#EAE6DC]'
                      }`}
                    >
                      <span className="flex items-center gap-2 font-mono font-bold truncate">
                        <span
                          className="w-2 h-2 border border-current shrink-0"
                          style={{ backgroundColor: b.color }}
                        />
                        <span className="truncate">{b.name}</span>
                      </span>
                      {b.id === currentBranch.id && (
                        <span className="text-[9px] font-mono border border-[#F4F1EA] px-1">
                          HEAD
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* History / Version Graph Trigger */}
          <button
            type="button"
            disabled={isBusy}
            onClick={onOpenVersionTree}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-xs font-mono text-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer disabled:opacity-60"
            title={`Open Version History Graph (HEAD: ${currentVersion.id})`}
          >
            <GitCommit className="w-3.5 h-3.5 text-[#121212]" />
            <span className="font-bold">{currentVersion.id.slice(0, 8)}</span>
            <span className="text-[10px] text-[#121212]/60 hidden xl:inline">
              ({totalCommitsCount})
            </span>
          </button>

          {/* Commit Changes CTA */}
          <button
            type="button"
            disabled={isBusy}
            onClick={onOpenCommitModal}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] transition-all shadow-[2px_2px_0px_0px_#121212] cursor-pointer disabled:opacity-60 ${
              hasUncommittedChanges
                ? 'bg-[#264634] text-[#F4F1EA] hover:bg-[#1b3225]'
                : 'bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212]'
            }`}
            title="Commit working changes to current branch in PostgreSQL"
          >
            <GitCommit className="w-3.5 h-3.5" />
            <span>{hasUncommittedChanges ? 'Commit *' : 'Commit'}</span>
          </button>

          {/* Save as New Resume (explicit independent entity creation, never commits to active resume) */}
          <button
            disabled={isBusy}
            onClick={onSaveAsNewResume}
            className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] transition-all shadow-[2px_2px_0px_0px_#121212] cursor-pointer disabled:opacity-60"
            title="Create an independent new resume in PostgreSQL from current content"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save as New Resume</span>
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

        {/* Action Tools: Semantic Merge & JD AI Optimization */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenMergeModal}
            disabled={isBusy || branches.length < 2}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#121212] hover:text-[#F4F1EA] text-[#121212] border border-[#121212] text-xs font-sans font-bold uppercase tracking-[0.1em] transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            title={
              branches.length < 2
                ? 'Create at least two branches to run a 3-Way Semantic Merge'
                : '3-Way Semantic Branch Merge'
            }
          >
            <GitMerge className="w-3.5 h-3.5" />
            <span>Merge</span>
          </button>

          <button
            onClick={onOpenJdModal}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-[0.15em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] transition-all cursor-pointer"
            title="AI Job Description Alignment & Evidence-Grounded Tailoring"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#E5C378]" />
            <span>JD Alignment</span>
          </button>
        </div>
      </div>
    </header>
  );
};

