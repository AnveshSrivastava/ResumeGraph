import { apiClient, ApiClient } from './apiClient';
import type {
  ApiBranchEntity,
  ApiCommitEntity,
  ApiCreateBranchRequest,
  ApiCreateCommitRequest,
  ApiCreateCommitResult,
  ApiCreateResumeRequest,
  ApiExtractedDocument,
  ApiRestoreCommitRequest,
  ApiResumeData,
  ApiResumeHistoryGraph,
  ApiResumeSummary,
  ApiResumeWithGraph,
  ApiStructuralDiffResult,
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

    createResume(request: ApiCreateResumeRequest): Promise<ApiResumeWithGraph> {
      return client.post<ApiResumeWithGraph>('/api/resumes', request);
    },

    ingestResumeFile(file: File): Promise<ApiResumeWithGraph> {
      const formData = new FormData();
      formData.append('resume', file);
      return client.post<ApiResumeWithGraph>('/api/resumes/ingest', formData);
    },

    extractResumeFile(file: File): Promise<ApiExtractedDocument> {
      const formData = new FormData();
      formData.append('resume', file);
      return client.post<ApiExtractedDocument>('/api/resumes/upload', formData);
    },

    structureResumeText(text: string): Promise<ApiResumeData> {
      return client.post<ApiResumeData>('/api/resumes/structure', { text });
    },

    deleteResume(resumeId: string): Promise<void> {
      return client.del<void>(`/api/resumes/${encodeURIComponent(resumeId)}`);
    },
  };
}

export const resumeApi = createResumeApi();
