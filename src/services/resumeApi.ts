import { apiClient, ApiClient } from './apiClient';
import type {
  ApiBranchEntity,
  ApiCommitEntity,
  ApiCreateBranchRequest,
  ApiCreateCommitRequest,
  ApiCreateCommitResult,
  ApiCreateJdAnalysisRequest,
  ApiCreateResumeRequest,
  ApiDraftRecoveryCommitRequest,
  ApiDraftRecoveryPreviewRequest,
  ApiDraftRecoveryPreviewResult,
  ApiExtractedDocument,
  ApiJdAnalysisDetail,
  ApiJdAnalysisSummary,
  ApiMergeExecuteRequest,
  ApiMergePreviewRequest,
  ApiMergePreviewResult,
  ApiParsedResumeImport,
  ApiRestoreCommitRequest,
  ApiResumeData,
  ApiResumeHistoryGraph,
  ApiResumeSummary,
  ApiResumeWithGraph,
  ApiStructuralDiffResult,
  ApiJobApplicationSummary,
  ApiJobApplicationDetail,
  ApiCompatibleJdAnalysis,
  ApiCreateApplicationRequest,
  ApiUpdateApplicationRequest,
  ApiTransitionApplicationRequest,
  ApiResumeAnalyticsReport,
} from '../types/api';

export function createResumeApi(client: ApiClient = apiClient) {
  return {
    listResumes(options?: { signal?: AbortSignal }): Promise<ApiResumeSummary[]> {
      return client.get<ApiResumeSummary[]>('/api/resumes', { signal: options?.signal });
    },

    getResume(
      resumeId: string,
      options?: { signal?: AbortSignal; branchId?: string }
    ): Promise<ApiResumeWithGraph> {
      const query = options?.branchId
        ? `?branchId=${encodeURIComponent(options.branchId)}`
        : '';
      return client.get<ApiResumeWithGraph>(
        `/api/resumes/${encodeURIComponent(resumeId)}${query}`,
        { signal: options?.signal }
      );
    },

    getHistory(
      resumeId: string,
      options?: { signal?: AbortSignal }
    ): Promise<ApiResumeHistoryGraph> {
      return client.get<ApiResumeHistoryGraph>(
        `/api/resumes/${encodeURIComponent(resumeId)}/history`,
        { signal: options?.signal }
      );
    },

    getCommit(
      resumeId: string,
      commitId: string,
      options?: { signal?: AbortSignal }
    ): Promise<ApiCommitEntity> {
      return client.get<ApiCommitEntity>(
        `/api/resumes/${encodeURIComponent(resumeId)}/commits/${encodeURIComponent(commitId)}`,
        { signal: options?.signal }
      );
    },

    createBranch(resumeId: string, request: ApiCreateBranchRequest): Promise<ApiBranchEntity> {
      return client.post<ApiBranchEntity>(
        `/api/resumes/${encodeURIComponent(resumeId)}/branches`,
        request
      );
    },

    createCommit(
      resumeId: string,
      branchId: string,
      request: ApiCreateCommitRequest
    ): Promise<ApiCreateCommitResult> {
      return client.post<ApiCreateCommitResult>(
        `/api/resumes/${encodeURIComponent(resumeId)}/branches/${encodeURIComponent(branchId)}/commits`,
        request
      );
    },

    restoreCommit(
      resumeId: string,
      branchId: string,
      commitId: string,
      request: ApiRestoreCommitRequest
    ): Promise<ApiCreateCommitResult> {
      return client.post<ApiCreateCommitResult>(
        `/api/resumes/${encodeURIComponent(resumeId)}/branches/${encodeURIComponent(branchId)}/restore/${encodeURIComponent(commitId)}`,
        request
      );
    },

    diffCommits(
      resumeId: string,
      fromCommitId: string,
      toCommitId: string,
      options?: { signal?: AbortSignal }
    ): Promise<ApiStructuralDiffResult> {
      return client.get<ApiStructuralDiffResult>(
        `/api/resumes/${encodeURIComponent(resumeId)}/diff?from=${encodeURIComponent(fromCommitId)}&to=${encodeURIComponent(toCommitId)}`,
        { signal: options?.signal }
      );
    },

    previewMerge(
      resumeId: string,
      request: ApiMergePreviewRequest
    ): Promise<ApiMergePreviewResult> {
      return client.post<ApiMergePreviewResult>(
        `/api/resumes/${encodeURIComponent(resumeId)}/merge/preview`,
        request
      );
    },

    executeMerge(
      resumeId: string,
      request: ApiMergeExecuteRequest
    ): Promise<ApiCreateCommitResult> {
      return client.post<ApiCreateCommitResult>(
        `/api/resumes/${encodeURIComponent(resumeId)}/merge`,
        request
      );
    },

    previewDraftRecovery(
      resumeId: string,
      branchId: string,
      request: ApiDraftRecoveryPreviewRequest
    ): Promise<ApiDraftRecoveryPreviewResult> {
      return client.post<ApiDraftRecoveryPreviewResult>(
        `/api/resumes/${encodeURIComponent(resumeId)}/branches/${encodeURIComponent(branchId)}/draft-recovery/preview`,
        request
      );
    },

    commitDraftRecovery(
      resumeId: string,
      branchId: string,
      request: ApiDraftRecoveryCommitRequest
    ): Promise<ApiCreateCommitResult> {
      return client.post<ApiCreateCommitResult>(
        `/api/resumes/${encodeURIComponent(resumeId)}/branches/${encodeURIComponent(branchId)}/draft-recovery/commit`,
        request
      );
    },

    createResume(
      request: ApiCreateResumeRequest,
      options?: { idempotencyKey?: string; signal?: AbortSignal }
    ): Promise<ApiResumeWithGraph> {
      return client.post<ApiResumeWithGraph>('/api/resumes', request, {
        ...(options?.idempotencyKey
          ? { headers: { 'Idempotency-Key': options.idempotencyKey } }
          : {}),
        ...(options?.signal ? { signal: options.signal } : {}),
      });
    },

    previewResumeImport(
      file: File,
      options?: { signal?: AbortSignal }
    ): Promise<ApiParsedResumeImport> {
      const formData = new FormData();
      formData.append('resume', file);
      return client.post<ApiParsedResumeImport>('/api/resumes/import/preview', formData, {
        ...(options?.signal ? { signal: options.signal } : {}),
      });
    },

    extractResumeFile(file: File, options?: { signal?: AbortSignal }): Promise<ApiExtractedDocument> {
      const formData = new FormData();
      formData.append('resume', file);
      return client.post<ApiExtractedDocument>('/api/resumes/upload', formData, {
        ...(options?.signal ? { signal: options.signal } : {}),
      });
    },

    structureResumeText(text: string, options?: { signal?: AbortSignal }): Promise<ApiResumeData> {
      return client.post<ApiResumeData>(
        '/api/resumes/structure',
        { text },
        { ...(options?.signal ? { signal: options.signal } : {}) }
      );
    },

    deleteResume(resumeId: string): Promise<void> {
      return client.del<void>(`/api/resumes/${encodeURIComponent(resumeId)}`);
    },

    listJdAnalyses(resumeId: string): Promise<ApiJdAnalysisSummary[]> {
      return client.get<ApiJdAnalysisSummary[]>(
        `/api/resumes/${encodeURIComponent(resumeId)}/jd-analyses`
      );
    },

    getJdAnalysis(resumeId: string, analysisId: string): Promise<ApiJdAnalysisDetail> {
      return client.get<ApiJdAnalysisDetail>(
        `/api/resumes/${encodeURIComponent(resumeId)}/jd-analyses/${encodeURIComponent(analysisId)}`
      );
    },

    createJdAnalysis(
      resumeId: string,
      request: ApiCreateJdAnalysisRequest
    ): Promise<ApiJdAnalysisDetail> {
      return client.post<ApiJdAnalysisDetail>(
        `/api/resumes/${encodeURIComponent(resumeId)}/jd-analyses`,
        request
      );
    },

    deleteJdAnalysis(resumeId: string, analysisId: string): Promise<void> {
      return client.del<void>(
        `/api/resumes/${encodeURIComponent(resumeId)}/jd-analyses/${encodeURIComponent(analysisId)}`
      );
    },

    listApplications(
      resumeId: string,
      options?: { signal?: AbortSignal }
    ): Promise<ApiJobApplicationSummary[]> {
      return client.get<ApiJobApplicationSummary[]>(
        `/api/resumes/${encodeURIComponent(resumeId)}/applications`,
        { signal: options?.signal }
      );
    },

    getApplication(
      resumeId: string,
      applicationId: string,
      options?: { signal?: AbortSignal }
    ): Promise<ApiJobApplicationDetail> {
      return client.get<ApiJobApplicationDetail>(
        `/api/resumes/${encodeURIComponent(resumeId)}/applications/${encodeURIComponent(applicationId)}`,
        { signal: options?.signal }
      );
    },

    listCompatibleAnalysesForCommit(
      resumeId: string,
      commitId: string,
      options?: { signal?: AbortSignal }
    ): Promise<ApiCompatibleJdAnalysis[]> {
      return client.get<ApiCompatibleJdAnalysis[]>(
        `/api/resumes/${encodeURIComponent(resumeId)}/applications/compatible-analyses?commitId=${encodeURIComponent(commitId)}`,
        { signal: options?.signal }
      );
    },

    createApplication(
      resumeId: string,
      request: ApiCreateApplicationRequest,
      options?: { idempotencyKey?: string; signal?: AbortSignal }
    ): Promise<ApiJobApplicationDetail> {
      return client.post<ApiJobApplicationDetail>(
        `/api/resumes/${encodeURIComponent(resumeId)}/applications`,
        request,
        {
          ...(options?.idempotencyKey
            ? { headers: { 'Idempotency-Key': options.idempotencyKey } }
            : {}),
          ...(options?.signal ? { signal: options.signal } : {}),
        }
      );
    },

    updateApplication(
      resumeId: string,
      applicationId: string,
      request: ApiUpdateApplicationRequest
    ): Promise<ApiJobApplicationDetail> {
      return client.patch<ApiJobApplicationDetail>(
        `/api/resumes/${encodeURIComponent(resumeId)}/applications/${encodeURIComponent(applicationId)}`,
        request
      );
    },

    transitionApplication(
      resumeId: string,
      applicationId: string,
      request: ApiTransitionApplicationRequest
    ): Promise<ApiJobApplicationDetail> {
      return client.post<ApiJobApplicationDetail>(
        `/api/resumes/${encodeURIComponent(resumeId)}/applications/${encodeURIComponent(applicationId)}/transitions`,
        request
      );
    },

    deleteApplication(
      resumeId: string,
      applicationId: string,
      expectedVersion: number
    ): Promise<void> {
      return client.del<void>(
        `/api/resumes/${encodeURIComponent(resumeId)}/applications/${encodeURIComponent(applicationId)}?expectedVersion=${expectedVersion}`
      );
    },

    getAnalytics(
      resumeId: string,
      options?: { signal?: AbortSignal }
    ): Promise<ApiResumeAnalyticsReport> {
      return client.get<ApiResumeAnalyticsReport>(
        `/api/resumes/${encodeURIComponent(resumeId)}/analytics`,
        { signal: options?.signal }
      );
    },
  };
}

export const resumeApi = createResumeApi();
